// Compile numerical weights. This script has no game data or training inputs.
import { writeFileSync, renameSync } from "node:fs";
import { names, grid, slots } from "../../src/input.mjs";
import { layers as reflex } from "./reflex.mjs";
import { range, speeds, filter, crossings, chains } from "./kernels.mjs";

const layers = [];
const state = ["engaged", "fireT", "beginT", "endT", "waitT", "handoff", "rolled"];
const next = state.map((s) => "next." + s);
const outputs = ["start", "button"];
const block = (fn, gate) => {
  const rows = [];
  layers.push({ type: "sparse", fn, gate, rows });
  return rows;
};
const step = (gate) => block("step", gate);
const row = (rows, name, b, weights = {}) => {
  rows.push([name, b, ...Object.entries(weights).flat()]);
  return name;
};
const sum = (keys) => Object.fromEntries(keys.map((k) => [k, 1]));
function conjunction(rows, name, keys) {
  const w = {};
  let b = 0.5;
  for (const k of keys) {
    if (k[0] === "!") w[k.slice(1)] = -1;
    else {
      w[k] = 1;
      b--;
    }
  }
  return row(rows, name, b, w);
}

// The original clearance neurons stay active as a safety path whenever
// the new filter bank has no supported crossing in its field of view.
for (let i = 0; i < reflex.length; i++) {
  const units = step();
  for (const n of reflex[i])
    row(
      units,
      "R" + i + "." + n.name,
      n.bias,
      Object.fromEntries(Object.entries(n.w).map(([k, v]) => [i ? "R" + (i - 1) + "." + k : k, v])),
    );
}

let U = step();
row(U, "waiting", -0.5, { waitT: 1 });
row(U, "fireSoon", 1.5, { fireT: -1 });
row(U, "firePending", -0.5, { fireT: 1 });
row(U, "beginDue", 1.5, { beginT: -1 });
row(U, "endPending", -1.5, { endT: 1 });
row(U, "terminal", -23, { dy: -1 });
row(U, "upEdge", -174.4, { y: 1 });
row(U, "downEdge", 197.64, { y: -1 });
for (let k = 1; k <= 4; k++) row(U, "phase" + k, -174.4 - 23.25 * k, { y: 1 });
row(U, "newTile", 0.1, { left: 1, v: 1 });
for (const v of speeds) {
  row(U, "low" + v, 0.25 - v, { v: 1 });
  row(U, "high" + v, v + 0.25, { v: -1 });
}
U = step();
conjunction(U, "rest", ["waiting", "run", "!newTile", "live"]);
conjunction(U, "release", ["beginDue", "endPending"]);
conjunction(U, "reopen", ["jump", "spinPose", "terminal", "upEdge", "handoff", "rolled", "live"]);
conjunction(U, "airPose", ["jump", "spinPose", "low25", "upEdge", "downEdge", "live"]);
U = step();
conjunction(U, "scan", ["live", "run", "!rest"]);
conjunction(U, "activeFlight", ["engaged", "!run", "!reopen", "live"]);
conjunction(U, "seek", ["airPose", "terminal", "!engaged"]);
conjunction(U, "premature", ["airPose", "!terminal"]);
for (const v of speeds) conjunction(U, "v" + v, ["low" + v, "high" + v]);
row(step(), "scanAir", -0.5, { reopen: 1, seek: 1 });
row(step(), "evaluate", -0.5, { scan: 1, scanAir: 1 });

// A vertical translation of 23.25 and a horizontal translation of
// v pixels are one tick of terminal descent. Normalize both axes so
// five adjacent phases can use one set of spatial weights.
const translated = step("scanAir");
const offsets = {},
  delays = {};
for (let k = 1; k <= 4; k++)
  for (const v of [23, 25, 27]) {
    const key = conjunction(translated, "later" + k + "v" + v, ["phase" + k, "v" + v]);
    offsets[key] = v;
    delays[key] = 1;
  }
const origin = block("linear", "evaluate");
row(origin, "offset", 0, delays);
row(origin, "x0", 0, { left: 1, ...offsets });
row(origin, "y0", 0, { y: 1, ...Object.fromEntries(Object.keys(delays).map((k) => [k, -23.25])) });

// Physical time gates. t is the number of scroll steps that have
// already elapsed when Flash tests the character or the flying hook.
const horizon = 128,
  waits = 19;
// The next stage starts when a multiple of 50*(level+1) tiles has
// passed. Accumulated threshold bits integrate the +3 or +2 speed
// increments, including jumps that span two stages.
const clock = step("evaluate");
const projected = block("linear", "evaluate");
const changes = {};
for (let t = 0; t <= horizon; t++) {
  const d = { level: -7500, count: 150, x0: -1, v: t };
  row(clock, "late" + t, -7499.9, { ...d, v27: -4000 });
  row(clock, "third" + t, -7499.9, { ...d, low21: -4000 });
  row(projected, "position" + t, 0, { x0: 1, v: -t, ...changes });
  changes["late" + t] = -2;
  changes["third" + t] = -1;
}
const plane = step("evaluate");
const cells = step("evaluate");
const pooled = step("evaluate");
const legal = step("evaluate");
const coords = block("linear", "evaluate");
row(plane, "finished", -5.5, { level: 1 });
row(plane, "emptyNow", -0.5, { goldNow: -1 });
row(plane, "emptyPrev", -0.5, { goldPrev: -1 });
function rangeUnit(name, t, kind, min, max) {
  const inside = [];
  for (let i = 1; i < slots; i++) {
    const id = name + "_" + i;
    // A unit is omitted only if its receptive field cannot intersect
    // the tile at any supported speed or horizontal phase.
    if (150 * i + 108 - 15 * t < min || 150 * i - 150 - 27 * t > max) continue;
    row(plane, id + "a", 150 * i - min, { ["position" + t]: 1 });
    row(plane, id + "b", max - 150 * i, { ["position" + t]: -1 });
    inside.push(conjunction(cells, id, [kind + i, id + "a", id + "b"]));
  }
  row(pooled, name, -0.5, sum(inside));
}
for (let t = 0; t <= horizon; t++) {
  rangeUnit("land" + t, t, "floor", 98.1, 301.9);
  if (t >= 12) {
    rangeUnit("reach" + t, t, "pole", 158, 750);
    rangeUnit("lowReach" + t, t, "pole", 302, 695);
    // The first unknown tile is at left + 150*(6+queueLength).
    // A new chunk here leaves at least one roof or hook in range.
    row(plane, "newLeft" + t, 1000, { ["position" + t]: 1, queueLength: 150 });
    row(plane, "newRight" + t, 445 - 900, { ["position" + t]: -1, queueLength: -150 });
    row(plane, "lowLeft" + t, 890, { ["position" + t]: 1, queueLength: 150 });
    row(plane, "lowRight" + t, 347 - 900, { ["position" + t]: -1, queueLength: -150 });
    conjunction(cells, "next" + t, ["newLeft" + t, "newRight" + t]);
    conjunction(cells, "lowNext" + t, ["lowLeft" + t, "lowRight" + t]);
    row(legal, "pass" + t, -0.5, { ["next" + t]: 1, ["reach" + t]: 1 });
    row(legal, "lowPass" + t, -0.5, { ["lowNext" + t]: 1, ["lowReach" + t]: 1 });
  }
}
for (let n = 1; n <= 6; n++)
  for (let t = 0; t <= 92; t++) {
    const tip = 212.5 + 45 * n;
    rangeUnit("hook" + t + "." + n, t, "pole", tip - 100, tip + 110);
  }
for (let d = 0; d <= waits; d++)
  conjunction(
    legal,
    "wait" + d,
    range(d).map((t) => "land" + t),
  );
for (let d = 0; d <= horizon; d++) row(coords, "shift" + d, 0, { ["position" + d]: -2 });
// One game point dominates any coin-count tie. One coin dominates
// all landing and duration ties. Binary fractions keep ties exact.
const coin = 1 / 1024,
  direct = 1 / 4096,
  tick = 1 / 1048576;
row(coords, "goldValue", 50 + coin, { level: -5 });
row(coords, "silverValue", 5 + coin);
row(coords, "completion", 100, { level: 20, finished: -220 });
row(coords, "needNow", 0, { goldNow: 1, emptyNow: 1000 });
row(coords, "needPrev", 0, { goldPrev: 1, emptyPrev: 1000 });
row(coords, "zero", 0);
// Shared convolution columns. Adjacent indices are adjacent frames.
// Each translated mask is another threshold with fixed +/-1 weights.
const address = [];
for (const group of ["land", "pass", "lowPass", "late", 1, 2, 3, 4, 5, 6]) {
  for (let i = 0; i <= horizon; i++) {
    if (typeof group === "number") address.push(i <= 92 ? "hook" + i + "." + group : "zero");
    else address.push(i < 12 && group.endsWith("ass") ? "zero" : group + i);
  }
}
const column = new Map(address.map((s, i) => [s, i]));
const signed = (key) => {
  const neg = key.startsWith("!");
  const i = column.get(neg ? key.slice(1) : key);
  if (i === undefined) throw Error("Missing column " + key);
  return neg ? ~i : i;
};
const pool = { address, origin: "shift0", cut: 665, groups: {} };
// These are connectivity indices and clipping biases for paired fields.
// A shared secondary filter starts at a translated phase. Its left
// boundary excludes the last sweep of the first field on overlapping rows.
function pair(v, t, phase, arrival) {
  const iy = Math.round((arrival - phase * 23.25) * 4);
  return [
    "y" + iy + "v" + v,
    t - phase,
    phase,
    Math.floor((arrival - 40.1 + 30 + 19.85 - 40) / 37),
    +(v === 23),
  ];
}
function bank(gate, names) {
  const L = {
    type: "maxout",
    gate,
    names,
    initial: -100000,
    pitch: 75,
    thresholds: ["needNow", "needPrev", "zero"],
    coeff: ["goldValue", "goldValue", "silverValue"],
    gain: ["completion", "completion", "zero"],
    experts: [],
  };
  layers.push(L);
  return L;
}

// A maxout expert compares legal takeoff times. The shift input moves
// each receptive field across the three coin rasters. A value vector
// projects the winning neuron to button and recurrent-state channels.
const launch = bank("scan", [
  "chosen",
  "take",
  "fireDelay",
  "releaseFrom",
  "releaseTo",
  "idle",
  "transfer",
]);
for (const v of speeds) {
  const filters = [],
    values = [],
    rows = [];
  const val = (...a) => values.push(a) - 1;
  const coast = filters.push(filter(v, [])) - 1;
  // With clear ground ahead, the new-tile neuron wakes this unit
  // at the next observation change (at most ten ticks away).
  rows.push([coast, "shift0", ["wait17"], direct, val(1, 0, 0, 0, 0, 10, 0)]);
  const deferred = range(waits + 1).map((d) => val(1, 0, 0, 0, 0, Math.max(0, d - 1), 0));
  for (const {
    f,
    n,
    poses,
    earlier,
    land,
    prior,
    from,
    length,
    pass,
    phase,
    arrival,
    lo,
    hi,
  } of crossings(v)) {
    if (v === 23 && pass && hi !== null) continue;
    const id = filters.push(filter(v, poses, { after: !pass })) - 1;
    const release = f + n + from;
    const action = val(1, 1, f, release, release + length, 0, +!!pass);
    for (let d = 0; d <= waits; d++) {
      const t = d + (pass || land - 1);
      const mask = ["wait" + d, (pass ? (phase >= 2 ? "lowPass" : "pass") : "land") + t];
      if (hi != null) mask.unshift("late" + (d + f + n + hi));
      if (lo) mask.push("!late" + (d + f + n + lo - 1));
      if (prior) mask.push("!land" + (d + prior - 1));
      if (f) {
        mask.push("hook" + (d + f + n - 1) + "." + n);
        if (f + n >= 17) mask.push("!land" + (d + 16));
        if (f + n >= 18) mask.push("!land" + (d + 17));
        for (const m of earlier) mask.push("!hook" + (d + f + m - 1) + "." + m);
      }
      // Break exact ties in favor of an earlier free landing.
      const r = [id, "shift" + d, mask, (pass ? -2 * direct : 0) - tick * t, d ? deferred[d] : action];
      if (pass && hi === null) r.push(pair(v, t, phase, arrival));
      rows.push(r);
    }
  }
  launch.experts.push({ gate: "v" + v, filters, values, rows });
}

// An airborne decision uses the first sample at terminal descent.
// Height specialists share the same shifted spatial pooling layer.
const height = step("scanAir"),
  levels = step("scanAir"),
  airGates = step("scanAir");
const air = bank("scanAir", ["chain", "shot", "cf", "ca", "cb", "continue"]);
for (let iy = 698; iy <= 790; iy++) {
  const y = iy / 4;
  const bin = "y" + iy;
  row(height, bin + "L", 0.1 - y, { y0: 1 });
  row(height, bin + "R", 0.1 + y, { y0: -1 });
  const onFloor = range(11).filter((t) => y + 23.25 * (t + 1) >= 365 && y + 23.25 * (t + 1) <= 405.25);
  row(levels, bin + "land", -0.5, sum(onFloor.map((t) => "land" + t)));
  for (const v of [23, 25, 27]) {
    const filters = [],
      values = [],
      rows = [];
    const gate = conjunction(airGates, bin + "v" + v, [bin + "L", bin + "R", "v" + v]);
    // When a direct landing is available, leave the next takeoff
    // to the ground bank. Its bonus filters see the whole runway.
    filters.push([]);
    values.push([1, 0, 0, 0, 0, 0]);
    rows.push([0, "shift0", [bin + "land"], 1e5, 0]);
    const links = (pool.groups[gate] = []);
    for (const {
      f,
      n,
      poses,
      earlier,
      land,
      prior,
      from,
      length,
      pass,
      phase,
      arrival,
      lo,
      hi,
    } of chains(v, y)) {
      const t = pass || land - 1;
      const mask = [
        (pass ? (phase >= 2 ? "lowPass" : "pass") : "land") + t,
        "hook" + (f + n - 1) + "." + n,
      ];
      if (f < 4) mask.push("!phase" + (f + 1));
      if (hi != null) mask.unshift("late" + (f + n + hi));
      if (lo) mask.push("!late" + (f + n + lo - 1));
      if (prior) mask.push("!land" + (prior - 1));
      for (const m of earlier) mask.push("!hook" + (f + m - 1) + "." + m);
      const id = filters.push(filter(v, poses, { before: false, after: !pass })) - 1;
      const k = values.push([1, 1, f, f + n + from, f + n + from + length, +!!pass]) - 1;
      const r = [id, "shift0", mask, (pass ? -2 * direct : 0) - tick * t, k];
      if (pass && hi === null) r.push(pair(v, t, phase, arrival));
      rows.push(r);
      if (hi === null && (from === 0 || from === 2) && length <= 3) {
        const m = mask.filter((s) => !s.includes("phase") && !s.includes("late"));
        m.push("!late" + t, ...onFloor.map((i) => "!land" + i));
        links.push([id, m.map(signed), f, (pass ? 0 : direct) - tick * t]);
      }
    }
    air.experts.push({ gate, filters, values, rows });
  }
}

// Recurrent timing uses four rectified countdown cells. Releasing
// during flight makes the next mouse-down an independent edge.
U = step();
row(U, "now", -9.5, { shot: 10, cf: -1, offset: 1 });
conjunction(U, "fire", ["activeFlight", "jump", "fireSoon", "firePending"]);
conjunction(U, "pull", ["activeFlight", "rope", "!release"]);
conjunction(U, "recover", ["R4.button", "!activeFlight", "!chosen", "!rest", "!chain", "!premature"]);
row(U, "next.engaged", -0.5, { activeFlight: 1, take: 1, chain: 1 });
row(U, "next.handoff", -1.5, { activeFlight: 1, handoff: 1, transfer: 2, continue: 2 });
row(U, "next.rolled", -2.5, { activeFlight: 2, spin: 1, rolled: 1 });
// Repeat the title pulse if the first browser paint missed the click.
// The same countdown serves the idle gate during play.
conjunction(U, "start", ["R4.start", "!waiting"]);
const dec = block("relu");
for (const key of ["cf", "ca", "cb"]) row(dec, "delay." + key, 0, { [key]: 1, offset: -1 });
for (const key of ["fireT", "beginT", "endT"])
  row(dec, "dec." + key, -101, { [key]: 1, activeFlight: 100 });
row(dec, "dec.waitT", -101, { waitT: 1, rest: 100, "R4.start": 100 });
const out = block("linear");
for (const [key, name, other] of [
  ["fireT", "fireDelay", "delay.cf"],
  ["beginT", "releaseFrom", "delay.ca"],
  ["endT", "releaseTo", "delay.cb"],
  ["waitT", "idle", "zero"],
])
  row(out, "next." + key, 0, {
    ["dec." + key]: 1,
    [name]: 1,
    [other]: 1,
    ...(key === "waitT" ? { start: 44 } : {}),
  });
row(step(), "button", -0.5, { fire: 1, pull: 1, take: 1, recover: 1, now: 1 });

// Exact sharing of repeated rows. This changes only the representation
// of the fixed tensors and uses no observations or game results.
function dictionary() {
  const rows = [],
    seen = new Map();
  return {
    rows,
    id(vec) {
      const key = vec.join(",");
      if (!seen.has(key)) {
        seen.set(key, rows.length);
        rows.push(vec);
      }
      return seen.get(key);
    },
  };
}
const boxes = dictionary(),
  kernels = dictionary(),
  masks = dictionary();
boxes.id([0, 0, 0, 0, 0]);
kernels.id([]);
for (const layer of [launch, air]) {
  const values = dictionary();
  for (const e of layer.experts) {
    const fi = e.filters.map((f) => {
      const codes = [];
      for (let j = 0; j < f.length; j += 5) codes.push(boxes.id(f.slice(j, j + 5)));
      return kernels.id(codes);
    });
    const vi = e.values.map((v) => values.id(v));
    for (const r of e.rows) {
      r[0] = fi[r[0]];
      r[2] = masks.id(r[2]);
      r[4] = vi[r[4]];
    }
    for (const r of pool.groups[e.gate] ?? []) r[0] = fi[r[0]];
    delete e.filters;
    delete e.values;
  }
  layer.values = values.rows;
}
const model = {
  version: 2,
  inputs: names,
  grid,
  state,
  layers,
  next,
  outputs,
  pool,
  boxes: boxes.rows,
  filters: kernels.rows,
  masks: masks.rows,
};
const temp = new URL("./weights.json.tmp", import.meta.url);
writeFileSync(temp, JSON.stringify(model).replaceAll("],[", "],\n[") + "\n");
renameSync(temp, new URL("./weights.json", import.meta.url));
console.log(
  "Units",
  layers.reduce((a, l) => a + (l.rows?.length ?? 0), 0),
  "candidates",
  layers.flatMap((l) => l.experts ?? []).reduce((a, b) => a + b.rows.length, 0),
);
