import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { readGame } from "../src/game-file.mjs";
import { siteFiles } from "../src/public.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const assets = siteFiles();
const response = (path) => assets.get(path)();
const evidence = "evidence/";
const doc = (v) => JSON.parse(read(evidence + v + "/result.json"));

function tags(movie) {
  const buf = inflateSync(movie.subarray(8));
  assert.equal(buf.length + 8, movie.readUInt32LE(4));
  const entries = [];
  let i = Math.ceil((5 + 4 * (buf[0] >>> 3)) / 8) + 4;
  while (i < buf.length) {
    const start = i, header = buf.readUInt16LE(i);
    let len = header & 63;
    i += 2;
    if (len === 63) {
      len = buf.readUInt32LE(i);
      i += 4;
    }
    const payload = buf.subarray(i, i + len);
    assert.equal(payload.length, len);
    i += len;
    entries.push({ type: header >>> 6, payload, bytes: buf.subarray(start, i) });
  }
  assert.equal(entries.at(-1).type, 0);
  return entries;
}
test("English SWF edits only 16 label clips and six diagnostic messages", () => {
  const originalMovie = readGame(), game = response("Gogun.en.swf");
  for (const version of ["v1", "v2"]) assert.equal(digest(game), doc(version).game_sha256);
  assert.equal(digest(originalMovie), "4a04650b3afcf3fd47038f302d821231b4e4b7b0bed2859e170afa92c27bf741");
  const before = tags(originalMovie), after = tags(game);
  const existing = after.filter((e) => e.type !== 32 || e.payload.readUInt16LE() < 600);
  const shapes = after.filter((e) => e.type === 32 && e.payload.readUInt16LE() >= 600);
  const ids = new Set(shapes.map((e) => e.payload.readUInt16LE()));
  assert.equal(ids.size, shapes.length);
  assert.equal(existing.length, before.length);
  const sprites = [], messages = [];
  for (let i = 0; i < before.length; i++) {
    const a = before[i], b = existing[i];
    if (a.bytes.equals(b.bytes)) continue;
    assert.equal(b.type, a.type);
    if (a.type === 39) {
      const id = a.payload.readUInt16LE();
      const keep = [343, 373, 376, 385].includes(id) ? 18 : 10;
      assert.ok(a.payload.subarray(0, keep).equals(b.payload.subarray(0, keep)));
      assert.ok(a.payload.subarray(-4).equals(b.payload.subarray(-4)));
      // New children must be passive PlaceObject2 records with identity
      // transforms. Every new Shape3 must occur exactly once.
      assert.equal((b.payload.length - keep - 4) % 8, 0);
      let depth = 3;
      for (let j = keep; j < b.payload.length - 4; j += 8) {
        assert.equal(b.payload.readUInt16LE(j), (26 << 6) + 6);
        assert.equal(b.payload[j + 2], 6);
        assert.equal(b.payload.readUInt16LE(j + 3), depth++);
        assert.ok(ids.delete(b.payload.readUInt16LE(j + 5)));
        assert.equal(b.payload[j + 7], 0);
      }
      sprites.push(id);
      continue;
    }
    assert.ok(a.type === 59 || a.type === 12);
    const strings = a.payload.toString("latin1").split("\0");
    const translated = b.payload.toString("latin1").split("\0");
    assert.equal(strings.length, translated.length);
    for (let j = 0; j < strings.length; j++) {
      if (strings[j] === translated[j]) continue;
      assert.equal(strings[j].length, translated[j].length);
      const old = Buffer.from(strings[j], "latin1").toString("utf8");
      assert.match(old, /[가-힣]/);
      assert.match(translated[j], /^[ -~]+$/);
      messages.push(old);
    }
  }
  assert.deepEqual(sprites, [190, 193, 196, 343, 346, 349, 352, 355, 358, 361, 364, 373, 376, 379, 382, 385]);
  assert.equal(ids.size, 0);
  assert.equal(messages.length, 6);
  assert.ok(response("bridge.swf").includes(Buffer.from("Gogun.en.swf\0")));
});

test("site assets are local and the public links point to the project", () => {
  const html = response("index.html").toString();
  assert.match(html, /<body data-mode="user">/);
  assert.match(html, /data-play="user" aria-pressed="true"/);
  assert.doesNotMatch(html, /data-play="v[12]" aria-pressed="true"/);
  assert.doesNotMatch(html, /src=["'](?:\/|https?:)/);
  assert.match(html, /href="https:\/\/github\.com\/jun0101oo\/gogun"/);
  assert.match(html, /property="og:image" content="https:\/\/gogun\.run\/preview\.png"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  for (const [, uri] of html.matchAll(/(?:href|src)="\.\/([^"]+)"/g)) assert.ok(assets.has(uri), uri);
  assert.doesNotMatch(html, /[가-힣]/);
  assert.ok([...assets.keys()].every((k) => !/^\.|^evidence|^checks|^Gogun\.swf$/.test(k)));
  for (const [path, get] of assets) assert.ok(get().byteLength > 0, path);
});
