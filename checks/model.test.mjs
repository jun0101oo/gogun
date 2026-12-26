import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { compile } from "../src/network.mjs";
import { encoder, names, grid } from "../src/input.mjs";
import { fields, makeBridge } from "../src/bridge.mjs";
import { tally } from "../src/tally.mjs";

const url = (path) => new URL("../" + path, import.meta.url);
const file = (path) => readFileSync(url(path));
const sha = (data) => createHash("sha256").update(data).digest("hex");
const weights = file("models/v2/weights.json");
const spec = JSON.parse(weights);
const model = compile(spec),
  observe = encoder();
function first(raw) {
  model.reset();
  return model(observe(raw));
}

test("all fixed rows, masks and shifted taps are in range", () => {
  assert.equal(spec.version, 2);
  assert.deepEqual(spec.inputs, names);
  assert.deepEqual(spec.grid, grid);
  assert.equal(spec.state.length, 7);
  assert.equal(fields.length, 26);
  const swf = makeBridge();
  assert.equal(swf.readUInt32LE(4), swf.length);
  const hidden = [...spec.inputs, ...spec.state];
  const maxDelay = spec.filters.map((f) => {
    let d = 0;
    for (const k of f) {
      const b = spec.boxes[k];
      assert.ok(b.length === 5 && b[0] >= 0 && b[0] < grid[1]);
      assert.ok(b.every((v) => Number.isInteger(v) && v >= -32768 && v < 32768));
      d = Math.max(d, b[1], b[3]);
    }
    return d;
  });
  const seen = new Set();
  for (const L of spec.layers) {
    if (L.type === "sparse") {
      for (const [key, bias, ...w] of L.rows) {
        assert.ok(Number.isFinite(bias) && w.length % 2 === 0);
        for (let j = 1; j < w.length; j += 2) assert.ok(Number.isFinite(w[j]));
        hidden.push(key);
      }
      continue;
    }
    for (const e of L.experts) {
      for (const [fid, shift, mask, bias, v, link] of e.rows) {
        const t = Number(shift.slice(5));
        assert.ok(spec.masks[mask] && Number.isFinite(bias));
        assert.equal(L.values[v].length, L.names.length);
        assert.ok(t + maxDelay[fid] <= 128);
        if (link) seen.add(link.join(","));
      }
    }
    hidden.push(...L.names);
  }
  assert.equal(new Set(hidden).size, hidden.length);
  for (const item of seen) {
    const [name, dt] = item.split(",");
    const shift = Number(dt);
    for (const [id, mask] of spec.pool.groups[name]) {
      assert.ok(shift + maxDelay[id] <= 128);
      for (const w of mask) assert.ok(((w < 0 ? ~w : w) % 129) + shift <= 128);
    }
  }
});

test("changing only one coin's height changes takeoff", () => {
  const r = [
    21,
    "run",
    0,
    8,
    1230,
    15,
    365,
    null,
    null,
    null,
    true,
    0,
    -30,
    2,
    2,
    2,
    2,
    2,
    2,
    [],
    [],
    1,
    [null, 1],
    0,
    1,
    [[270, 1, 16.5, -184, 1]],
  ];
  assert.deepEqual(first(r), [0, 0]);
  r[25][0][3] = -295;
  assert.deepEqual(first(r), [0, 1]);
  assert.equal(model.state()[0], 1);
  r[11] = 90000;
  assert.deepEqual(first(r), [0, 1]);
});

test("identical clock, different terrain and button output", () => {
  const edge = [21, "run", 0, 22, 3345, 15, 365, null, null, null, true, 450, -45, 2, 2, 1, 2, 2, 2];
  assert.deepEqual(first(edge), [0, 1]);
  edge[15] = 2;
  assert.deepEqual(first(edge), [0, 0]);
  const hook = [21, "jump", 1, 13, 9534, 18, 315.5, 23, null, null, true, 1560, -84, 2, 2, 1, 1, 3, 1];
  assert.deepEqual(first(hook), [0, 1]);
  hook[17] = 1;
  assert.deepEqual(first(hook), [0, 0]);
});

test("the title pulse repeats if missed and stops on leaving the title", () => {
  model.reset();
  const pulses = [];
  for (let i = 0; i <= 90; i++) if (model(observe([1]))[0]) pulses.push(i);
  assert.deepEqual(pulses, [0, 45, 90]);
  assert.deepEqual(model(observe([40])), [0, 0]);
  assert.ok(model.state().every((x) => x === 0));
});

test("recompute every v2 output, memory cell, coin and bonus", () => {
  const prefix = "evidence/v2/";
  const result = JSON.parse(file(prefix + "result.json"));
  const trace = JSON.parse(gunzipSync(file(prefix + "frames.json.gz")));
  assert.equal(sha(weights), result.weights_sha256);
  assert.equal(trace.length, result.frames);
  assert.equal(trace.at(-1)[0], 40);
  assert.equal(trace.at(-1)[5], 0);
  assert.equal(trace.at(-1)[11], result.final_score);
  const count = tally(),
    stages = new Set();
  let total;
  model.reset();
  for (const r of trace) {
    assert.deepEqual(model(observe(r)), r.slice(26, 28));
    assert.deepEqual(model.state(), r[28]);
    total = count(r);
    if (r[0] === 21) {
      if (r[2] < 6) stages.add(r[2] + 1);
      assert.equal(r[11], total.points);
    }
  }
  assert.deepEqual([...stages], [1, 2, 3, 4, 5, 6]);
  assert.equal(total.gold + total.silver, result.coins);
  for (const key of ["gold", "silver", "bonuses"]) assert.equal(total[key], result[key]);
  assert.equal(total.points, result.final_score);
});
