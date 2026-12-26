// Both controllers run through one numeric evaluator. Namespacing v1's
// repeated labels makes every intermediate result independently addressable.
import { compile } from "./network.mjs";
import { encoder } from "./input.mjs";
import { observe as v1Inputs } from "./archive-v1/network.mjs";
import { instrument } from "./instrument.mjs";
import { unpack } from "./packed.mjs";

export function normalizeV1(source) {
  if (source.activation !== "step_ge_zero") throw Error("Unexpected v1 activation");
  const name = (depth, key) => depth < 0 ? key : "R" + depth + "." + key;
  return {
    inputs: source.inputs, state: [], next: [], grid: [], filters: [], pool: { groups: {} },
    layers: source.layers.map((layer, i) => ({
      type: "sparse", fn: "step",
      rows: layer.map((r) => [
        name(i, r.name), r.bias,
        ...Object.entries(r.w).flatMap(([k, w]) => [name(i - 1, k), w]),
      ]),
    })),
    outputs: ["R4.start", "R4.button"],
  };
}

export function createModel(version, data) {
  const v2 = version === "v2";
  const spec = v2 ? data : normalizeV1(data);
  const network = compile(spec, { inspect: true });
  const encode = v2 ? encoder() : (raw) => ({ scalar: v1Inputs(raw) });
  const panel = instrument(spec, version, network.size);
  let lastPaint = -1, previousButton = 0;
  const takeSnapshot = () => {
    if (lastPaint === panel.frame) return panel;
    network.snapshot(panel.values);
    panel.update();
    lastPaint = panel.frame;
    return panel;
  };
  const model = {
    panel,
    reset() {
      network.reset();
      lastPaint = -1;
      previousButton = 0;
      panel.frame = 0;
      panel.choice = null;
      panel.image = null;
      takeSnapshot();
    },
    predict(raw) {
      const sample = encode(raw);
      const action = network(sample);
      // Capture after the outputs are fixed. A maxout scan can occur between
      // two screen paints at 6x, so save its raster on that same Flash tick.
      panel.frame++;
      panel.image = sample.image;
      const decision = network.decision();
      if (decision) panel.choice = { ...decision, frame: panel.frame, image: sample.image.slice() };
      // A brief press or bank activation might otherwise fall entirely
      // between two repaints. Its footprint fades on the compact diagram.
      if (decision || action[1] !== previousButton) takeSnapshot();
      previousButton = action[1];
      return action;
    },
    state: network.state,
    snapshot: takeSnapshot,
  };
  model.reset();
  return model;
}

async function loadWeights(version) {
  const uri = version === "v1" ? "v1-weights.json" : "parameters.bin.gz";
  const response = await fetch(new URL(uri, import.meta.url));
  if (!response.ok) throw Error("Failed to load " + uri + " (" + response.status + ")");
  if (version === "v1") return response.json();
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Accept both opaque .gz assets and hosts that decompress the response.
  if (bytes[0] !== 31 || bytes[1] !== 139) return unpack(bytes.buffer);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return unpack(await new Response(stream).arrayBuffer());
}

const cache = new Map();
export async function loadModel(version) {
  if (version === "user") return null;
  if (!cache.has(version)) {
    const result = loadWeights(version).then((data) => createModel(version, data));
    cache.set(version, result);
    result.catch(() => cache.delete(version));
  }
  return cache.get(version);
}
