import { prepare } from "./packed.mjs";
// Numeric inference only. Both layer types read fixed coefficient arrays.
// The state is a vector of hidden activations. Parameters never change.
const H = (x) => +(x >= 0);
function sparse(L, ref, store) {
  const rows = L.rows;
  const units = rows.length;
  const edges = rows.reduce((s, r) => s + (r.length - 2) / 2, 0);
  const weights = new Float64Array(edges),
    sources = new Uint32Array(edges);
  const b = new Float64Array(units),
    stops = new Uint32Array(units);
  let end = 0;
  for (let k = 0; k < units; k++) {
    const r = rows[k];
    b[k] = r[1];
    for (let j = 2; j < r.length; j += 2) {
      sources[end] = ref(r[j]);
      weights[end++] = r[j + 1];
    }
    stops[k] = end;
  }
  const first = store(rows.map((r) => r[0]));
  const mode = { step: 0, linear: 1, relu: 2 }[L.fn];
  if (mode == null) throw Error(L.fn);
  return (x) => {
    let j = 0;
    for (let k = 0; k < units; k++) {
      let v = b[k];
      for (; j < stops[k]; j++) v += x[sources[j]] * weights[j];
      x[first + k] = mode === 0 ? H(v) : mode === 1 ? v : Math.max(0, v);
    }
  };
}

// A conjunction is H(sum(positive)-sum(negative)-Npos+0.5).
// Its inputs are binary, so the same calculation can use packed
// bit vectors. Each inactive literal masks out all its rows at once.
function activeRows(n, { source, end, word, flags }) {
  const words = new Uint32Array(Math.ceil(n / 32));
  return (x) => {
    words.fill(-1);
    if (n % 32) words[words.length - 1] = (1 << n % 32) - 1;
    for (let i = 0; i < source.length; i++) {
      const key = source[i];
      if (key >= 0 ? x[key] : !x[~key]) continue;
      for (let j = i ? end[i - 1] : 0; j < end[i]; j++) words[word[j]] &= flags[j];
    }
    return words;
  };
}

// An expert is a bank of shifted 1D box filters shared across channels.
// Each tap is a difference of two prefix samples. Quantized coordinates
// come from an affine shift, a fixed bias and a clipped floor. Filtering
// a binary raster this way is equivalent to summing the occupied cells
// under each filter. All gates are threshold neurons with +/-1 weights.
function maxout(L, ref, store, grid, fields, pool, report) {
  const [C, Ht, W] = grid,
    stride = Ht * (W + 1),
    pitch = L.pitch;
  const prefix = new Float64Array(C * stride);
  const start = store(L.names),
    width = L.names.length;
  const thresholds = L.thresholds.map(ref);
  const coeff = L.coeff.map(ref),
    gain = L.gain.map(ref);
  const response = new Float64Array(C),
    both = new Float64Array(C);
  const base = ref(pool.origin),
    address = pool.address.map(ref);
  const experts = L.experts.map((e) => ({
    gate: ref(e.gate), rows: e.rows, active: activeRows(e.rows.length, e.mask),
  }));
  const joins = L.joins.map((j) => j && [pool.groups[j[0]], ...j.slice(1)]);
  const { box: f, items, start: offsets } = fields;
  const sample = (v) => Math.max(0, Math.min(W, Math.floor(v / pitch)));
  function taps(x, filter, origin, out, limit = -1, cut = 0, intervals) {
    for (let k = offsets[filter]; k < offsets[filter + 1]; k++) {
      const j = 5 * items[k];
      const r = f[j] * (W + 1),
        threshold = f[j] <= limit ? cut : 0;
      const a = r + Math.max(threshold, sample(f[j + 2] + x[origin + f[j + 1]]));
      const b = r + Math.max(threshold, sample(f[j + 4] + x[origin + f[j + 3]]));
      if (intervals && a !== b) intervals.push([f[j], a - r, b - r]);
      for (let c = 0; c < C; c++) out[c] += prefix[c * stride + b] - prefix[c * stride + a];
    }
  }
  function project(x, y, bias) {
    let z = bias;
    for (let c = 0; c < C; c++) z += y[c] * x[coeff[c]] + x[gain[c]] * H(y[c] - x[thresholds[c]]);
    return z;
  }
  return (x, image) => {
    x.fill(0, start, start + width);
    let top = L.initial,
      winner = null,
      initialized = false;
    let selected, extra, tested = 0;
    for (const e of experts) {
      if (!x[e.gate]) continue;
      if (!initialized) {
        for (let r = 0; r < C * Ht; r++) {
          let sum = 0;
          for (let k = 0; k < W; k++) prefix[r * (W + 1) + k + 1] = sum += image[r * W + k];
        }
        initialized = true;
      }
      const active = e.active(x);
      for (let w = 0; w < active.length; w++)
        for (let bits = active[w]; bits; bits &= bits - 1) {
          const i = w * 32 + 31 - Math.clz32(bits & -bits);
          const filter = e.rows.filter[i], shift = e.rows.shift[i], bias = e.rows.bias[i];
          const join = joins[e.rows.pair[i]];
          let joined;
          if (report) tested++;
          response.fill(0);
          taps(x, filter, shift, response);
          let z = join?.[4] ? L.initial : project(x, response, bias);
          // This is a factored maxout layer. A primary row shares
          // a set of translated secondary fields with other rows.
          // All pair responses have the same output projection.
          if (join) {
            const [group, delta, phase, limit] = join;
            const cut = sample(pool.cut + x[base + delta + phase]);
            let enabled = true;
            for (const m of group.common)
              if (m >= 0 ? !x[address[m + delta]] : x[address[~m + delta]]) {
                enabled = false;
                break;
              }
            if (enabled)
              secondary: for (let j = 0; j < group.length; j++) {
                if (group.limit[j] < phase) continue;
                for (let k = group.start[j]; k < group.start[j + 1]; k++) {
                  const m = group.mask[k];
                  if (m >= 0 ? !x[address[m + delta]] : x[address[~m + delta]]) continue secondary;
                }
                both.set(response);
                taps(x, group.filter[j], base + delta, both, limit, cut);
                const score = project(x, both, bias + group.bias[j]);
                if (report && score > z) joined = j;
                z = Math.max(z, score);
              }
          }
          if (z > top) {
            top = z;
            winner = L.values[e.rows.value[i]];
            if (report) {
              selected = { filter, shift, bias, join };
              extra = joined === undefined ? null : { filter: join[0].filter[joined], bias: join[0].bias[joined] };
            }
          }
        }
    }
    // Argmax followed by a fixed one-hot projection.
    if (winner) x.set(winner, start);
    // The display pass only reads the selected field, after the projection.
    // Re-sampling one filter also records its exact clipped intervals.
    if (report) {
      const intervals = [];
      response.fill(0);
      if (selected) taps(x, selected.filter, selected.shift, response, -1, 0, intervals);
      if (extra) {
        const [, delta, phase, limit] = selected.join;
        const cut = sample(pool.cut + x[base + delta + phase]);
        taps(x, extra.filter, base + delta, response, limit, cut, intervals);
      }
      report({
        gate: L.gate, tested, score: winner ? top : null, intervals,
        hits: Array.from(response), weights: coeff.map((i) => x[i]),
        gains: gain.map((i) => x[i]), needs: thresholds.map((i) => x[i]),
        bias: (selected?.bias ?? 0) + (extra?.bias ?? 0),
        value: winner ? Array.from(winner) : [],
      });
    }
  };
}

export function compile(source, { inspect = false } = {}) {
  const spec = prepare(source);
  const index = new Map();
  const ref = (name) => {
    if (!index.has(name)) throw Error("Missing source " + name);
    return index.get(name);
  };
  const store = (names) => {
    const offset = index.size;
    for (const name of names) {
      if (index.has(name)) throw Error("Duplicate neuron " + name);
      index.set(name, index.size);
    }
    return offset;
  };
  store(spec.inputs);
  const hidden = store(spec.state),
    cells = spec.state.length;
  let decision;
  const report = inspect ? (d) => { decision = d; } : undefined;
  const previous = inspect && new Float64Array(cells);
  const ops = spec.layers.map((L) => {
    const enable = L.gate ? ref(L.gate) : -1;
    const from = index.size;
    const op =
      L.type === "maxout"
        ? maxout(L, ref, store, spec.grid, spec.fields, spec.pool, report)
        : sparse(L, ref, store);
    const to = index.size;
    return enable < 0
      ? op
      : (x, image) => {
          if (x[enable]) op(x, image);
          else x.fill(0, from, to);
        };
  });
  const x = new Float64Array(index.size);
  const state = spec.next.map(ref),
    outputs = spec.outputs.map(ref);
  const run = ({ scalar, image }) => {
    if (scalar.length !== hidden) throw Error("Incorrect input dimension");
    if (inspect) {
      decision = null;
      previous.set(x.subarray(hidden, hidden + cells));
    }
    x.set(scalar, 0);
    for (let i = 0; i < ops.length; i++) ops[i](x, image);
    for (let k = 0; k < cells; k++) x[hidden + k] = x[state[k]];
    return outputs.map((i) => x[i]);
  };
  run.reset = () => x.fill(0);
  run.state = () => Array.from(x.subarray(hidden, hidden + cells));
  if (inspect) {
    run.read = (name) => x[ref(name)];
    run.decision = () => decision;
    run.size = index.size;
    // Inputs to a recurrent row are the values from *before* this tick.
    // Expose a copy, never the writable inference buffer.
    run.snapshot = (dest = new Float64Array(index.size)) => {
      dest.set(x);
      dest.set(previous, hidden);
      return dest;
    };
  }
  return run;
}
