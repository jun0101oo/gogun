// The dev server and portable static site share this small, explicit allowlist.
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { serialize } from "./packed.mjs";
import { makeBridge } from "./bridge.mjs";
import { readGame } from "./game-file.mjs";
import { englishGame } from "./locale/english.mjs";

const root = new URL("./", import.meta.url);
const ruffle = new URL("../node_modules/@ruffle-rs/ruffle/", root);
export const mime = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".swf": "application/x-shockwave-flash",
  ".json": "application/json",
  ".gz": "application/gzip",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};
export const policy = "default-src 'self'; script-src 'self' 'unsafe-eval'; connect-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'";

export function siteFiles(source) {
  const files = new Map();
  const add = (name, url = new URL(name, root)) => files.set(name, () => readFileSync(url));
  const generated = (name, bytes) => files.set(name, () => bytes);
  for (const path of [
    "index.html", "app.mjs", "style.css", "network.mjs", "input.mjs", "tally.mjs",
    "v1-weights.json", "archive-v1/network.mjs", "locale/LICENSE_DEJAVU.txt",
    "model.mjs", "instrument.mjs", "gogun.svg", "preview.png", "circuit.mjs", "packed.mjs",
  ]) add(path);
  add("v1-weights.json", new URL("../models/v1/weights.json", root));
  for (const name of readdirSync(ruffle)) {
    if (/^(?:ruffle\.js|ruffle_web[-\w]+\.\w+\.wasm|LICENSE_(?:MIT|APACHE))$/.test(name))
      add("ruffle/" + name, new URL(name, ruffle));
  }
  generated("bridge.swf", makeBridge());
  generated("Gogun.en.swf", englishGame(readGame(source)));
  const json = readFileSync(new URL("../models/v2/weights.json", root));
  const digest = createHash("sha256").update(json).digest("hex");
  generated("parameters.bin.gz", gzipSync(serialize(JSON.parse(json), digest), { level: 6 }));
  generated("weights.json.gz", gzipSync(json, { level: 6 }));
  return files;
}
