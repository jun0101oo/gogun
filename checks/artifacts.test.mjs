import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url));

test("both weight tables and standalone ONNX models match their published SHA-256", () => {
  const files = new Set(["v1", "v2"].flatMap(version => ["weights.json", "model.onnx"]
    .map(name => "models/" + version + "/" + name)));
  for (const line of read("models/SHA256SUMS").toString().trim().split(/\r?\n/)) {
    const [hash, file] = line.split("  ");
    assert.ok(files.delete(file), file);
    assert.equal(createHash("sha256").update(read(file)).digest("hex"), hash, file);
  }
  assert.equal(files.size, 0);
});

test("benchmark summary compares only the same courses both models finished", () => {
  const [head, ...rows] = read("evidence/benchmark.csv").toString().trim().split(/\r?\n/);
  const keys = head.split(",");
  const courses = rows.map(line => {
    const fields = line.split(",");
    assert.equal(fields.length, keys.length);
    return Object.fromEntries(keys.map((key, i) => [key, fields[i]]));
  });
  assert.deepEqual(courses.map(c => Number(c.course)), Array.from({length: 1000}, (_, i) => 2501+i));
  const clears = who => courses.filter(c => c[who + "_result"] === "clear");
  assert.equal(clears("original").length, 994);
  assert.equal(clears("collector").length, 1000);
  const matched = clears("original").filter(c => c.collector_result === "clear");
  const average = key => (matched.reduce((s, c) => s + Number(c[key]), 0) / matched.length).toFixed(2);
  for (const [metric, v1, v2] of [["coins", "2496.93", "3461.11"], ["score", "47705.53", "82356.96"]]) {
    assert.equal(average("original_" + metric), v1);
    assert.equal(average("collector_" + metric), v2);
    assert.ok(matched.every(c => +c["collector_" + metric] > +c["original_" + metric]));
  }
});
