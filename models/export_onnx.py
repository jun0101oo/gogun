"""Export and verify both one-tick policies with standard ONNX operators."""
import argparse
import gzip
import json
from pathlib import Path
import numpy as np
from onnx import TensorProto as T, checker, helper, numpy_helper, save

ROOT = Path(__file__).resolve().parent
ARTIFACTS = {v: (ROOT / v / "weights.json", ROOT / v / "model.onnx") for v in ("v1", "v2")}
TRACES = {v: ROOT.parent / "evidence" / v / "frames.json.gz" for v in ARTIFACTS}
I, D = np.int32, np.float64


def port(name, dims):
    return helper.make_tensor_value_info(name, T.DOUBLE, dims)


class Graph:
    """The integer tensors hold sparse indices, tap positions and binary masks."""

    def __init__(self, spec):
        self.spec = spec
        self.init, self.nodes, self.idx = [], [], {}
        self.counter = 0
        self.register(spec["inputs"] + spec["state"])
        self.zero = self.const(0., D)
        self.one = self.const([1], I)
        self.zeros = self.const(0, I)
        self.groups = {}
        self.tables()

    def register(self, names):
        for name in names:
            assert name not in self.idx, name
            self.idx[name] = len(self.idx)

    def name(self, stem):
        self.counter += 1
        return f"{stem}_{self.counter}"

    def const(self, array, dtype=np.int64, title="k"):
        key = self.name(title)
        self.init.append(numpy_helper.from_array(np.asarray(array, dtype=dtype), key))
        return key

    def op(self, kind, *src, output=None, **attrs):
        dst = output or self.name(kind)
        self.nodes.append(helper.make_node(kind, list(src), [dst], **attrs))
        return dst

    def cast(self, val, dtype=T.INT32):
        return self.op("Cast", val, to=dtype)

    def gather(self, src, cols, axis=0, output=None):
        if not isinstance(cols, str):
            cols = self.const(cols, I)
        return self.op("Gather", src, cols, axis=axis, output=output)

    def take(self, x, keys):
        return self.gather(x, [self.idx[k] for k in keys])

    def expand(self, node, *axes):
        return self.op("Unsqueeze", node, self.const(axes))

    def active(self, mask):
        return self.gather(self.op("NonZero", mask), 0)

    def cat(self, *args, axis=0):
        return self.op("Concat", *args, axis=axis)

    def tables(self):
        """All experts share one bank of signed, time-shifted prefix taps."""
        all_filters = self.spec["filters"]
        assert len(self.spec["boxes"]) <= 65536
        ntaps = max(map(len, all_filters))
        table = np.zeros((len(all_filters), ntaps), np.uint16)
        for j, f in enumerate(all_filters):
            table[j, :len(f)] = f
        self.kernels = self.const(table, np.uint16, "prefix_taps")
        self.boxes = self.const(self.spec["boxes"], I, "intervals")

        # Relative sparse columns for a second, translated receptive field.
        pool = self.spec["pool"]
        groups = pool["groups"]
        count = len(pool["address"])
        size = 1 + len(groups)
        width = max(map(len, groups.values()))
        depth = max(len(m) for rows in groups.values() for _, m, _, _ in rows)
        predicates = np.full((size, width, depth), 2*count, np.int16)
        limits = np.full((size, width), -1, I)
        ids = np.zeros((size, width), I)
        bias = np.zeros((size, width), D)
        # An inert connection keeps the joint tensor nonempty even if
        # every real secondary field is masked out.
        limits[0, 0], bias[0, 0] = 0, -1e6
        for g, (key, edges) in enumerate(groups.items(), 1):
            self.groups[key] = g
            for j, (fid, mask, bound, b) in enumerate(edges):
                ids[g, j] = fid
                limits[g, j], bias[g, j] = bound, b
                predicates[g, j, :len(mask)] = [m if m >= 0 else count+(~m) for m in mask]
        self.relative = self.const(predicates, np.int16, "shared_mask")
        self.limits = self.const(limits, I, "shared_limits")
        self.joint_ids = self.const(ids, I, "shared_filters")
        self.joint_bias = self.const(bias, D, "shared_bias")
        self.joint_width = width

    def sparse(self, x, layer):
        op = self.op
        rows = layer["rows"]
        width = max(1, max((len(r)-2)//2 for r in rows))
        cols = np.zeros((len(rows), width), I)
        mat = np.zeros_like(cols, dtype=D)
        bias = np.zeros(len(rows), D)
        for i, r in enumerate(rows):
            bias[i] = r[1]
            for k, (name, weight) in enumerate(zip(r[2::2], r[3::2])):
                cols[i, k], mat[i, k] = self.idx[name], weight
        vals = self.gather(x, self.const(cols, I, "columns"))
        prod = op("Mul", vals, self.const(mat, D, "weights"))
        z = op("Add", op("ReduceSum", prod, self.const([1]), keepdims=0),
               self.const(bias, D, "bias"))
        if layer["fn"] == "relu":
            return op("Relu", z)
        if layer["fn"] == "step":
            return self.cast(op("GreaterOrEqual", z, self.zero), T.DOUBLE)
        return z

    def candidates(self, x, bits, layer):
        """Select the active expert and apply all signed conjunctions in parallel."""
        op, gather = self.op, self.gather
        experts = layer["experts"]
        n = len(self.idx)
        rows = sum(len(e["rows"])+1 for e in experts)
        assert n < 32768
        m = 1 + max(len(self.spec["masks"][r[2]]) for e in experts for r in e["rows"])
        masks = np.full((rows, m), 2*n, np.uint16)
        dest = np.zeros((rows, 4), I)
        links = {(0,0,0,0,0): 0, (-1,0,0,0,0): 1}
        bias = np.full(rows, layer["initial"], D)
        values = [np.zeros(len(layer["names"]), D), *layer["values"]]
        offsets, j = [], 0
        pool = self.spec["pool"]
        for e in experts:
            offsets.append(j)
            dest[j, 3] = 0  # dummy
            j += 1
            for fid, shift, mask, b, v, *link in e["rows"]:
                predicates = [e["gate"], *self.spec["masks"][mask]]
                masks[j, :len(predicates)] = [
                    self.idx[key] if not key.startswith("!") else n+self.idx[key[1:]]
                    for key in predicates]
                bias[j] = b
                dest[j] = [fid, self.idx[shift], 1+v, 1]
                if link:
                    key, offset, phase, last, required = link[0]
                    code = (self.groups[key], offset, phase, last, required)
                    dest[j, 3] = links.setdefault(code, len(links))
                j += 1
        offsets.append(j)
        gates = self.take(x, [e["gate"] for e in experts])
        idx = op("ArgMax", gates, axis=0, keepdims=1)
        begin = gather(self.const(offsets[:-1], I), idx)
        end = gather(self.const(offsets[1:], I), idx)
        cols = self.cast(op("Slice", self.const(masks, np.uint16, "mask"), begin, end))
        both = self.cat(bits, op("Sub", self.one, bits), self.one)
        flags = op("ReduceMin", gather(both, cols), self.const([1]), keepdims=0)
        active = op("Add", begin, self.cast(self.active(flags)))
        meta = gather(self.const(dest, I, "projection_indices"), active)
        values = self.const(np.asarray(values, D), D, "actions_and_timers")
        details = gather(self.const(list(links), I, "connections"), gather(meta, 3, 1))
        columns = [gather(meta, i, 1) for i in range(3)] + [gather(details, i, 1) for i in range(5)]
        return columns, gather(self.const(bias, D), active), values

    def maxout(self, x, layer):
        op, c, gather = self.op, self.const, self.gather
        pool = self.spec["pool"]
        C, H, W = self.spec["grid"]
        coords = self.cast(x)
        meta, bias, values = self.candidates(x, coords, layer)
        fid, shift, target, groups, offset, phase, last, required = meta
        prefix = op("CumSum", self.cast("coins"), c(2))
        prefix = self.cat(c(np.zeros((C, H, 1)), I), prefix, axis=2)
        prefix = op("Transpose", op("Reshape", prefix, c([C, -1])), perm=[1, 0])
        pitch, limit = c(layer["pitch"], I), c(W*layer["pitch"], I)

        def quantize(v):
            return op("Div", op("Clip", v, self.zeros, limit), pitch)

        def conv(filters, origin, minrow=None, cut=None):
            taps = gather(self.boxes, self.cast(gather(self.kernels, filters)))
            row, a, b, d, e = [gather(taps, k, 2) for k in range(5)]
            start = self.expand(origin, 1)
            lo = quantize(op("Add", b, gather(coords, op("Add", a, start))))
            hi = quantize(op("Add", e, gather(coords, op("Add", d, start))))
            if cut is not None:
                band = op("LessOrEqual", row, self.expand(minrow, 1))
                bound = op("Where", band, self.expand(cut, 1), self.zeros)
                lo, hi = op("Max", lo, bound), op("Max", hi, bound)
            base = op("Mul", row, c(W+1, I))
            hits = op("Sub", gather(prefix, op("Add", base, hi)), gather(prefix, op("Add", base, lo)))
            return self.cast(op("ReduceSum", hits, c([1]), keepdims=0), T.DOUBLE)

        coeff = self.take(x, layer["coeff"])
        gains = self.take(x, layer["gain"])
        thresholds = self.take(x, layer["thresholds"])

        def project(hits, b):
            flags = self.cast(op("GreaterOrEqual", hits, thresholds), T.DOUBLE)
            terms = op("Add", op("Mul", hits, coeff), op("Mul", gains, flags))
            # Retain the browser's addition order, including exact ties.
            for channel in range(C):
                b = op("Add", b, gather(terms, channel, 1))
            return b

        response = conv(fid, shift)
        single = project(response, bias)
        single = op("Where", op("Greater", required, self.zeros), c(layer["initial"], D), single)

        # Combine primary fields with a shared second bank. Only the
        # nonzero entries of the binary connection matrix need evaluation.
        join = self.active(op("GreaterOrEqual", groups, self.zeros))
        g = gather(groups, join)
        delta = gather(offset, join)
        dt = gather(phase, join)
        pred = self.cast(gather(self.relative, g))
        pred = op("Add", pred, self.expand(delta, 1, 2))
        pivots = self.take(coords, pool["address"])
        both = self.cat(pivots, op("Sub", self.one, pivots), c(np.ones(256), I))
        connections = op("ReduceMin", gather(both, pred), c([2]), keepdims=0)
        enough = op("GreaterOrEqual", gather(self.limits, g), self.expand(dt, 1))
        pairs = op("NonZero", op("And", self.cast(connections, T.BOOL), enough))
        parent, member = gather(pairs, 0), self.cast(gather(pairs, 1))
        p = gather(join, parent)
        k = op("Add", op("Mul", gather(g, parent), c(self.joint_width, I)), member)
        ids = gather(op("Reshape", self.joint_ids, c([-1])), k)
        extra = gather(op("Reshape", self.joint_bias, c([-1])), k)
        second = op("Add", c(self.idx[pool["origin"]], I), gather(offset, p))
        edge = gather(coords, op("Add", second, gather(phase, p)))
        bound = quantize(op("Add", edge, c(pool["cut"], I)))
        more = conv(ids, second, gather(last, p), bound)
        joint = project(op("Add", gather(response, p), more), op("Add", gather(bias, p), extra))
        scores = op("ScatterElements", single, p, joint, axis=0, reduction="max")
        best = op("ArgMax", scores, axis=0, keepdims=0, select_last_index=0)
        return gather(values, gather(target, best))

    def build(self):
        layers = self.spec["layers"]
        x = self.cat("observation", "state")
        i = 0
        while i < len(layers):
            gate = layers[i].get("gate")
            if gate:
                cond = self.cast(self.gather(x, self.idx[gate]), T.BOOL)
                outer, self.nodes = self.nodes, []
            src, start, pieces = x, len(self.idx), []
            while i < len(layers) and layers[i].get("gate") == gate:
                layer = layers[i]
                if layer["type"] == "sparse":
                    values = self.sparse(src, layer)
                    self.register([r[0] for r in layer["rows"]])
                else:
                    values = self.maxout(src, layer)
                    self.register(layer["names"])
                pieces.append(values)
                i += 1
                if i < len(layers) and layers[i].get("gate") == gate:
                    src = self.cat(src, values)
            block = self.cat(*pieces) if len(pieces) > 1 else pieces[0]
            if gate:
                length = len(self.idx)-start
                yes = helper.make_graph(self.nodes, self.name("active"), [], [port(block, [length])])
                self.nodes = []
                z = self.op("Identity", self.const(np.zeros(length), D))
                no = helper.make_graph(self.nodes, self.name("inactive"), [], [port(z, [length])])
                self.nodes = outer
                block = self.op("If", cond, then_branch=yes, else_branch=no)
            x = self.cat(x, block)
        self.gather(x, [self.idx[n] for n in self.spec["outputs"]], output="actions")
        self.gather(x, [self.idx[n] for n in self.spec["next"]], output="state_out")
        n = len(self.spec["state"])
        graph = helper.make_graph(self.nodes, "Gogun",
            [port("observation", [len(self.spec["inputs"])]), port("coins", self.spec["grid"]),
             port("state", [n])],
            [port("actions", [len(self.spec["outputs"])]), port("state_out", [n])], self.init)
        model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 18)], ir_version=9)
        helper.set_model_props(model, {
            "input_names": ",".join(self.spec["inputs"]),
            "channels": "goldNow,goldPrev,silver",
            "state_names": ",".join(self.spec["state"]),
            "output_names": ",".join(self.spec["outputs"]),
            "construction": "Direct sparse thresholds, shifted convolutions and maxout"})
        checker.check_model(model)
        return model


def feedforward(spec):
    """Build v1 directly from the five sparse threshold matrices."""
    assert spec["activation"] == "step_ge_zero"
    nodes, tensors, names = [], [], spec["inputs"]
    tensors.append(numpy_helper.from_array(np.array(0., D), "zero"))
    x = "observation"
    for i, rows in enumerate(spec["layers"], 1):
        weights = np.zeros((len(names), len(rows)), D)
        for j, row in enumerate(rows):
            for name, value in row["w"].items():
                weights[names.index(name), j] = value
        bias = np.array([r["bias"] for r in rows], D)
        names = [r["name"] for r in rows]
        w, b = f"W{i}", f"b{i}"
        tensors += [numpy_helper.from_array(weights, w), numpy_helper.from_array(bias, b)]
        out = "actions" if i == len(spec["layers"]) else f"h{i}"
        nodes += [
            helper.make_node("MatMul", [x, w], [f"dot{i}"]),
            helper.make_node("Add", [f"dot{i}", b], [f"z{i}"]),
            helper.make_node("GreaterOrEqual", [f"z{i}", "zero"], [f"bit{i}"]),
            helper.make_node("Cast", [f"bit{i}"], [out], to=T.DOUBLE),
        ]
        x = out
    assert names == ["start", "button"]
    graph = helper.make_graph(nodes, "Gogun-v1",
                              [port("observation", [len(spec["inputs"])])],
                              [port("actions", [len(names)])], tensors)
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 18)], ir_version=9)
    helper.set_model_props(model, {"input_names": ",".join(spec["inputs"]),
                                   "output_names": ",".join(names),
                                   "construction": "Five hand-programmed threshold layers"})
    checker.check_model(model)
    return model


def export(version):
    table, dest = ARTIFACTS[version]
    spec = json.loads(table.read_text(encoding="utf-8"))
    model = feedforward(spec) if version == "v1" else Graph(spec).build()
    save(model, dest)
    print(f"Wrote {version} ({dest.stat().st_size:,} bytes)", flush=True)


def encode_v1(r):
    frame, mode = r[:2]
    speed, y, dy = r[5:8]
    values = [frame == 1, frame == 21 and r[10] is True, mode == "run",
              mode == "jump", mode == "rope", r[12] or 0, speed or 0, y or 0, dy or 0,
              *(t == 2 for t in r[13:19]), *(t == 3 for t in r[13:19])]
    return {"observation": np.asarray(values, D)}


def encode(r):
    """Independent Python implementation of the player's input tensor layout."""
    frame, mode, level, count, _, speed, y, dy, tx, _, enabled, _, left = r[:13]
    future, queued, current, counters = r[19] or [], r[20] or [], r[21] or 0, r[22] or []
    def remaining(i):
        return counters[i] if i < len(counters) and counters[i] is not None else -1
    tiles = (r[13:19] + future + [0]*9)[:15]
    x = np.array([frame == 1, frame == 21 and enabled is True, mode == "run",
                  mode == "jump", mode == "rope", left or 0, speed or 0, y or 0, dy or 0,
                  *(t in (2, 4) for t in tiles), *(t == 3 for t in tiles),
                  level or 0, count or 0, remaining(current), remaining((current+8)%9),
                  tx or 0, mode == "spin", mode == "shoot", r[24] == 24, len(future)], D)
    image = np.zeros((3, 12, 60), D)
    for b in r[25] or []:
        if b[0] is None:
            continue
        tile = round((b[0]-(left or 0))/150)
        if 0 <= tile < 6:
            for cx, cy, typ in zip(b[2::3], b[3::3], b[4::3]):
                row = round((cy+480)/37)
                if 0 <= row < 12:
                    ch = 2 if typ == 2 else int(b[1] != current)
                    image[ch, row, tile*4+round((cx+58.5)/37.5)] = 1
    for tile, cells in enumerate(queued[:9], 6):
        for key in cells:
            image[2 if key >= 100 else 0, key%100//4, 4*tile+key%4] = 1
    return {"observation": x, "coins": image}


def session(version):
    import onnxruntime as ort
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = opts.inter_op_num_threads = 1
    file = ARTIFACTS[version][1]
    checker.check_model(str(file))
    return ort.InferenceSession(str(file), sess_options=opts, providers=["CPUExecutionProvider"])


def verify_trace(runtime, path, version):
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        trace = json.load(stream)
    state = np.zeros(7, D)
    for i, row in enumerate(trace, 1):
        if version == "v1":
            actions, = runtime.run(None, encode_v1(row))
        else:
            actions, state = runtime.run(None, dict(**encode(row), state=state))
            np.testing.assert_array_equal(state, row[28], err_msg=f"State on tick {i}")
        np.testing.assert_array_equal(actions, row[26:28], err_msg=f"Action on tick {i}")
    stages = {row[2] for row in trace if row[0] == 21 and row[2] < 6}
    if stages != set(range(6)) or trace[-1][0] != 40 or trace[-1][5] != 0:
        raise ValueError("Expected a trace that finishes all six stages")
    print(f"{version} matched {len(trace):,} ticks, score {trace[-1][11]:,}.", flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--check-only", action="store_true", help="Verify the existing models without overwriting them")
    cli.add_argument("--version", choices=["v1", "v2"], help="Select one model. Defaults to both.")
    cli.add_argument("traces", nargs="*", type=Path, help="Complete recordings for the selected version")
    args = cli.parse_args()
    versions = [args.version] if args.version else (["v2"] if args.traces else list(ARTIFACTS))
    for version in versions:
        if not args.check_only:
            export(version)
        runtime = session(version)
        for path in args.traces or [TRACES[version]]:
            verify_trace(runtime, path, version)
