// Independent evaluation. This program never writes weights or supplies
// observations to the browser. Only the numerical checks use test courses.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { compile } from "../src/network.mjs";
import { encoder } from "../src/input.mjs";
import { inputs, layers } from "../models/v2/reflex.mjs";
import { tables } from "./layouts.mjs";
import { randomCourse, captured, simulate } from "./physics.mjs";

// Compile the original 21-input controller independently. Both policies
// use the same simulated timing, terrain, coin placements and hit boxes.
function clearance() {
  let columns = inputs;
  const ops = layers.map((layer) => {
    const rows = layer.map(({ bias, w }) => [
      bias,
      Object.entries(w).map(([k, v]) => [columns.indexOf(k), v]),
    ]);
    columns = layer.map((r) => r.name);
    const x = new Float64Array(rows.length);
    return (src) => {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        let z = row[0];
        for (const [j, w] of row[1]) z += src[j] * w;
        x[i] = +(z >= 0);
      }
      return x;
    };
  });
  return (r) => {
    const mode = r[1],
      tiles = r.slice(13, 19);
    let x = [
      +(r[0] === 1),
      +(r[0] === 21 && r[10]),
      +(mode === "run"),
      +(mode === "jump"),
      +(mode === "rope"),
      r[12],
      r[5],
      r[6],
      r[7] ?? 0,
      ...tiles.map((t) => +(t === 2)),
      ...tiles.map((t) => +(t === 3)),
    ];
    for (const op of ops) x = op(x);
    return x[1];
  };
}

const model = compile(JSON.parse(readFileSync(new URL("../models/v2/weights.json", import.meta.url))));
const observe = encoder(),
  old = clearance();
const strategy = (row) => model(observe(row))[1];
function result(c) {
  return [c.fail ?? "clear", c.score, c.g, c.s, c.g + c.s, c.b];
}
function compare(key, course, trace) {
  const reference = simulate(course, old);
  model.reset();
  const observed = trace?.filter((r) => r[0] === 21 && r[10] && r[5]);
  const current = simulate(
    course,
    strategy,
    trace
      ? (s, down, k) => {
          const row = observed[k - 1];
          for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 21, 23, 24]) {
            assert.ok(
              s[i] === row[i] || Math.abs(s[i] - row[i]) < 0.002,
              "Trace " + key + ", tick " + k + ", column " + i + " disagrees",
            );
          }
          assert.equal(down, row[27], "Different action on tick " + k);
        }
      : null,
  );
  if (trace) {
    assert.equal(current.fail, null);
    assert.equal(trace.at(-1)[0], 40);
    assert.equal(current.score, trace.at(-1)[11]);
    assert.equal(current.x, trace.at(-1)[4]);
  }
  console.log([key, ...result(reference), ...result(current)].join(","));
}

const fields = ["result", "score", "gold", "silver", "coins", "bonuses"];
console.log(
  ["course", ...["original", "collector"].flatMap((label) => fields.map((k) => label + "_" + k))].join(
    ",",
  ),
);
if (process.argv[2] === "--random") {
  const [n = 10, first = 1, file] = process.argv.slice(3);
  const data = tables(file);
  for (let k = 0; k < Number(n); k++) compare(Number(first) + k, randomCourse(data, Number(first) + k));
} else {
  const files = process.argv.slice(2);
  if (!files.length) files.push("v2");
  for (const key of files) {
    const file = key.endsWith(".gz")
      ? key
      : new URL(
          "../evidence/" + key + "/frames.json.gz",
          import.meta.url,
        );
    const trace = JSON.parse(gunzipSync(readFileSync(file)));
    compare(key, captured(trace), trace);
  }
}
