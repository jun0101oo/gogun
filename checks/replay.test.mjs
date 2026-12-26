import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { compile as original, observe } from "../src/archive-v1/network.mjs";
import { createModel } from "../src/model.mjs";
import { serialize, unpack } from "../src/packed.mjs";
import { tally } from "../src/tally.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const evidence = "evidence/";
const records = (v) => JSON.parse(gunzipSync(read(evidence + v + "/frames.json.gz")));
const doc = (v) => JSON.parse(read(evidence + v + "/result.json"));

test("v1 keeps its original 375 neurons, weights and actions on all six stages", () => {
  const spec = JSON.parse(read("models/v1/weights.json")), reference = original(spec);
  const m = createModel("v1", spec), trace = records("v1");
  assert.equal(digest(read("models/v1/weights.json")), "d7b4fdb62d9f4154a47feec9d2b2dde10166442d602e55eef253647c9a31b096");
  assert.deepEqual(spec.layers.map((l) => l.length), [249, 107, 12, 5, 2]);
  assert.equal(m.panel.sparseCount, 375);
  assert.equal(m.panel.weights, 1132);
  const count = tally();
  for (const r of trace) {
    const a = m.predict(r);
    assert.deepEqual(a, reference(observe(r)));
    assert.deepEqual(a, r.slice(26, 28));
    const p = m.snapshot();
    assert.equal(p.evaluate(p.output).result, a[1]);
    assert.equal(count(r).points, r[11] ?? 0);
  }
  assert.equal(trace.at(-1)[0], 40);
  assert.deepEqual([...new Set(trace.filter((r) => r[0] === 21 && r[2] < 6).map((r) => r[2]))], [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(m.state(), []);
  assert.equal(trace.at(-1)[11], doc("v1").final_score);
});

test("packed v2 drives the real recorded actions and exposes exact input, gate and filter values", () => {
  const json = read("models/v2/weights.json");
  const spec = unpack(serialize(JSON.parse(json), digest(json)).buffer);
  assert.equal(spec.sha256, digest(json));
  assert.equal(spec.sha256, doc("v2").weights_sha256);
  const m = createModel("v2", spec), trace = records("v2");
  assert.equal(m.panel.sparseCount, 18753);
  assert.deepEqual(m.panel.banks.map((b) => b.count), [225386, 190501]);
  const count = tally();
  let scans = 0, lastState = m.state();
  for (const [index, raw] of trace.entries()) {
    const a = m.predict(raw);
    assert.deepEqual(a, raw.slice(26, 28));
    assert.deepEqual(m.state(), raw[28]);
    assert.equal(count(raw).points, raw[11] ?? 0);
    const p = m.snapshot();
    assert.equal(p.frame, index + 1);
    assert.equal(p.evaluate(p.output).result, a[1]);
    assert.deepEqual(Array.from(p.values.slice(48, 55)), lastState);
    lastState = m.state();
    if (index % 173 === 0) {
      for (const u of p.units) {
        if (!["step", "linear", "relu"].includes(u.fn)) continue;
        const { result, enabled, z } = p.evaluate(u);
        const fn = u.fn === "step" ? +(z >= 0) : u.fn === "relu" ? Math.max(0, z) : z;
        assert.equal(result, enabled ? fn : 0, u.key);
      }
    }
    const d = p.choice;
    if (d?.frame === p.frame) {
      scans++;
      const hits = [0, 0, 0];
      for (const [row, left, right] of d.intervals) {
        for (let i = left; i < right; i++) {
          for (let c = 0; c < 3; c++) hits[c] += d.image[720 * c + 60 * row + i];
        }
      }
      assert.deepEqual(hits, d.hits);
      if (d.score != null) {
        const score = hits.reduce((s, n, i) =>
          s + (n * d.weights[i] + d.gains[i] * +(n >= d.needs[i])), d.bias);
        assert.equal(score, d.score);
      }
    }
  }
  assert.ok(scans > 100);
  assert.equal(trace.at(-1)[0], 40);
  assert.equal(trace.at(-1)[11], doc("v2").final_score);
  m.reset();
  assert.equal(m.panel.choice, null);
  assert.equal(m.panel.frame, 0);
  assert.ok(m.panel.values.every((v) => !v));
});
