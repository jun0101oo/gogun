// A lossless representation of weights.json for static hosting. Index
// columns and threshold masks are integers. Biases remain IEEE float64.
// Preparing this file requires only the frozen parameters, never a game.
const layout = "gogun.columnar.1";
const types = { Uint16Array, Int16Array, Uint32Array, Int32Array, Float64Array };
const align = (n) => Math.ceil(n / 8) * 8;
function assign(table, i, value) {
  table[i] = value;
  if (value !== table[i]) throw new RangeError("Weight cannot be stored exactly");
}
function masks(rows, ref, pattern) {
  // Pack the signed conjunctions into an inverted index by source unit.
  // Each entry masks a 32-row word if its positive or negative test fails.
  const byInput = new Map();
  for (let i = 0; i < rows.length; i++) {
    for (const key of pattern[rows[i][2]]) {
      const m = key[0] === "!" ? ~ref(key.slice(1)) : ref(key);
      if (!byInput.has(m)) byInput.set(m, new Map());
      const w = i >>> 5, vector = byInput.get(m);
      vector.set(w, (vector.get(w) ?? 0) | (1 << (i & 31)));
    }
  }
  const count = Array.from(byInput.values()).reduce((a, m) => a + m.size, 0);
  const source = new Int16Array(byInput.size), end = new Uint32Array(byInput.size);
  const word = new Uint16Array(count), flags = new Int32Array(count);
  let i = 0, j = 0;
  for (const [key, cells] of byInput) {
    assign(source, i, key);
    for (const [w, bits] of cells) {
      assign(word, j, w);
      flags[j++] = ~bits;
    }
    end[i++] = j;
  }
  return { source, end, word, flags };
}

function bank(layer, ref, maskTable) {
  const dictionary = new Map(), joins = [null];
  const experts = layer.experts.map(({ gate, rows }) => {
    const length = rows.length, mask = masks(rows, ref, maskTable);
    const filter = new Uint32Array(length), shift = new Uint16Array(length);
    const bias = new Float64Array(length), value = new Uint16Array(length), pair = new Uint16Array(length);
    for (let i = 0; i < rows.length; i++) {
      const [f, t, , b, v, join] = rows[i];
      assign(filter, i, f);
      assign(shift, i, ref(t));
      assign(bias, i, b);
      assign(value, i, v);
      if (join) {
        const key = join.join(",");
        if (!dictionary.has(key)) dictionary.set(key, joins.push(join) - 1);
        assign(pair, i, dictionary.get(key));
      }
    }
    return { gate, mask, rows: { length, filter, shift, bias, value, pair } };
  });
  return { ...layer, experts, joins };
}

function fields(boxes, filters) {
  const box = new Int16Array(boxes.length * 5);
  for (const [i, tuple] of boxes.entries())
    for (let j = 0; j < 5; j++) assign(box, 5 * i + j, tuple[j]);
  const start = new Uint32Array(filters.length + 1);
  const items = new Uint16Array(filters.reduce((a, r) => a + r.length, 0));
  let k = 0;
  for (const [i, r] of filters.entries()) {
    for (const id of r) assign(items, k++, id);
    start[i + 1] = k;
  }
  return { box, start, items };
}

function secondary(groups) {
  const out = {};
  for (const [key, rows] of Object.entries(groups)) {
    const common = (rows[0]?.[1] ?? []).filter((m) => rows.every((r) => r[1].includes(m)));
    const length = rows.length;
    const filter = new Uint32Array(length), limit = new Int16Array(length), bias = new Float64Array(length);
    const start = new Uint32Array(length + 1), rest = [];
    for (let i = 0; i < length; i++) {
      const [f, m, t, b] = rows[i];
      assign(filter, i, f);
      assign(limit, i, t);
      assign(bias, i, b);
      for (const v of m) if (!common.includes(v)) rest.push(v);
      start[i + 1] = rest.length;
    }
    const mask = new Int16Array(rest.length);
    for (let i = 0; i < rest.length; i++) assign(mask, i, rest[i]);
    out[key] = { length, common, filter, limit, bias, start, mask };
  }
  return out;
}

export function prepare(spec) {
  if (spec.layout === layout || !spec.layers.some((l) => l.type === "maxout")) return spec;
  const names = [...spec.inputs, ...spec.state, ...spec.layers.flatMap((l) => l.names ?? l.rows.map((r) => r[0]))];
  const index = new Map(names.map((k, i) => [k, i]));
  const ref = (key) => {
    if (!index.has(key)) throw Error("Unknown weight input " + key);
    return index.get(key);
  };
  const { boxes, masks, layers, filters, pool, ...base } = spec;
  return {
    ...base, layout,
    fields: fields(boxes, filters),
    pool: { ...pool, groups: secondary(pool.groups) },
    layers: layers.map((l) => l.type === "maxout" ? bank(l, ref, masks) : l),
  };
}

// Aligned arrays are views over one decompressed backing buffer. This avoids
// retaining hundreds of thousands of JavaScript objects in a visitor's tab.
export function serialize(spec, sha256) {
  const parts = [];
  let size = 0;
  const json = JSON.stringify({ ...prepare(spec), sha256 }, (key, value) => {
    if (!ArrayBuffer.isView(value)) return value;
    const info = { $array: value.constructor.name, start: size, length: value.length };
    parts.push([size, new Uint8Array(value.buffer, value.byteOffset, value.byteLength)]);
    size += align(value.byteLength);
    return info;
  });
  const header = new TextEncoder().encode(json);
  const base = align(4 + header.length);
  const bytes = new Uint8Array(base + size);
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  for (const [offset, part] of parts) bytes.set(part, base + offset);
  return bytes;
}
export function unpack(buffer) {
  const n = new DataView(buffer).getUint32(0, true);
  const start = align(4 + n);
  const header = new TextDecoder().decode(new Uint8Array(buffer, 4, n));
  const spec = JSON.parse(header, (key, value) => {
    if (!value?.$array) return value;
    if (!Object.hasOwn(types, value.$array)) throw Error("Unsupported weight format");
    return new types[value.$array](buffer, start + value.start, value.length);
  });
  if (spec.layout !== layout || spec.version !== 2) throw Error("Unexpected network file");
  return spec;
}
