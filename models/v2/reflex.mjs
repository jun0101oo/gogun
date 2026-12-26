// Direct construction of a feed-forward threshold network. This file runs
// once to write weights.json. It takes no game traces, examples or seeds.
// The columns of every row below are weights from the preceding layer.
// Unspecified weights are zero. Every activation is H(Wx + b), H(0) = 1.

const slots = [0, 1, 2, 3, 4, 5];
const flight = [1, 2, 3, 4, 5];
const fall = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const inputs = [
  "menu",
  "live",
  "run",
  "jump",
  "rope",
  "left",
  "v",
  "y",
  "dy",
  ...slots.map((i) => "floor" + i),
  ...slots.map((i) => "pole" + i),
];
const layers = [];
let previous = inputs;
function layer() {
  if (layers.length) previous = layers.at(-1).map((row) => row.name);
  layers.push([]);
}
function row(name, bias, weights) {
  const w = {};
  for (const [key, value] of Object.entries(weights)) {
    if (!previous.includes(key)) throw new Error("No such column: " + key);
    if (value !== 0) w[key] = value;
  }
  if (layers.at(-1).some((r) => r.name === name)) throw new Error("Duplicate row " + name);
  layers.at(-1).push({ name, bias, w });
}
function copy(...names) {
  for (const name of names) row(name, -0.5, { [name]: 1 });
}
const ones = (keys) => Object.fromEntries(keys.map((k) => [k, 1]));
const solid = slots.map((i) => "floor" + i);
const poles = slots.map((i) => "pole" + i);
const through = ["menu", "live", "run", "jump", "rope"];
const landings = [];
const supports = [];

// Layer 1. The six tile centers are left + 150*i. Positive vertical
// velocity points up in the game's jumping state. These half-spaces
// factor the two axes of every collision box into separate neurons.
layer();
copy(...through, ...solid, ...poles);
row("afterRelease", 26.4, { dy: -1 }); // first jump tick has dy = 26.5
row("spinFall", -23, { dy: -1 }); // -23.25 after a swing, -22.5 on a plain jump
row("fast", -24, { v: 1 });
row("high", 279.39, { y: -1 });
for (const n of flight) {
  // Launch at (212.5, y-54.4). Each tick moves (+45,-35).
  row("aboveHook" + n, -139.4 - 35 * n, { y: 1 });
  row("belowHook" + n, 189.4 + 35 * n, { y: -1 });
}
for (const n of fall) {
  row("atRoof" + n, 23.25 * n - 365, { y: 1 });
  row("notBelow" + n, 405 - 23.25 * n, { y: -1 });
}
for (const i of slots) {
  const x = 150 * i;
  row("pastHeel" + i, x - 100, { left: 1, v: -1 });
  row("beforeToe" + i, 302 - x, { left: -1, v: 1 });
  row("ahead" + i, x - 225, { left: 1 });
  for (const n of flight) {
    const j = i + "." + n,
      tip = 212.5 + 45 * n;
    // The hook is tested before that tick's horizontal scroll.
    // Leave a pixel inside both edges of the hit rectangle.
    row("tipLeft" + j, x - tip + 99, { left: 1, v: 1 - n });
    row("tipRight" + j, tip + 109 - x, { left: -1, v: n - 1 });
  }
  for (const n of fall) {
    const j = i + "." + n;
    row("heel" + j, x - 98, { left: 1, v: 1 - n });
    row("toe" + j, 302 - x, { left: -1, v: n - 1 });
  }
}

// Layer 2. For binary inputs a threshold k - 0.5 requires k coincidences.
layer();
copy(...through);
for (const i of slots) {
  supports.push("support" + i);
  row("support" + i, -2.5, { ["floor" + i]: 1, ["pastHeel" + i]: 1, ["beforeToe" + i]: 1 });
  // In fast chains, delay a high catch on the forward pole if a second
  // pole follows two slots later, or is still beyond the visible slots.
  // The next shot then covers more of the gap after the pair.
  row("defer" + i, i < 4 ? -4.5 : -3.5, {
    spinFall: 1,
    fast: 1,
    high: 1,
    ["ahead" + i]: 1,
    ...(i < 4 ? { ["pole" + (i + 2)]: 1 } : {}),
  });
  for (const n of flight) {
    const j = i + "." + n;
    row("shot" + j, -5.5, {
      ["pole" + i]: 1,
      afterRelease: 1,
      ["aboveHook" + n]: 1,
      ["belowHook" + n]: 1,
      ["tipLeft" + j]: 1,
      ["tipRight" + j]: 1,
    });
  }
  for (const n of fall) {
    const j = i + "." + n;
    landings.push("land" + j);
    row("land" + j, -5.5, {
      spinFall: 1,
      ["floor" + i]: 1,
      ["atRoof" + n]: 1,
      ["notBelow" + n]: 1,
      ["heel" + j]: 1,
      ["toe" + j]: 1,
    });
  }
}

// Layers 3-5. Pool the slots. Inhibit a new shot when a landing is
// available. Releasing during the projectile's flight preserves the
// next button edge if the character lands before the rope catches.
layer();
copy("menu", "live", "jump", "rope");
row("takeoff", -0.5, { run: 1, ...Object.fromEntries(supports.map((k) => [k, -1])) });
row("landing", -0.5, ones(landings));
for (const i of slots) {
  row("aim" + i, -0.5, { ...ones(flight.map((n) => "shot" + i + "." + n)), ["defer" + i]: -5 });
}
layer();
copy("menu", "live", "rope", "takeoff");
row("fire", -6.5, { jump: 6, landing: -6, ...ones(slots.map((i) => "aim" + i)) });
layer();
row("start", -0.5, { menu: 1 });
row("button", -1.5, { live: 1, rope: 1, takeoff: 1, fire: 1 });

export { inputs, layers };
