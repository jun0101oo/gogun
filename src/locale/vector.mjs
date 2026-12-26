// Native SWF vector lettering. Coordinates are in pixels in the symbol's own
// coordinate system, converted to signed twips only when serializing the tag.
import { readFileSync } from "node:fs";
const { em, letters } = JSON.parse(readFileSync(new URL("letters.json", import.meta.url)));

export function word(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
}
export function dword(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
}
const concat = (...parts) => Buffer.concat(parts);
const bytes = (...ns) => Buffer.from(ns);
export function tag(type, data) {
  return data.length >= 63
    ? concat(word(type * 64 + 63), dword(data.length), data)
    : concat(word(type * 64 + data.length), data);
}

const width = (...values) =>
  Math.max(1, ...values.map((v) => 33 - Math.clz32(v < 0 ? ~v : v)));
class Bits {
  data = [];
  cursor = 0;
  push(value, n) {
    if (n < 0 || n > 31) throw Error("Invalid bit count");
    for (let k = n - 1; k >= 0; k--) {
      if (!(this.cursor % 8)) this.data.push(0);
      this.data[this.cursor >> 3] |= ((value >> k) & 1) << (7 - (this.cursor % 8));
      this.cursor++;
    }
    return this;
  }
  point(...coords) {
    const n = width(...coords);
    this.push(n, 5);
    for (const c of coords) this.push(c, n);
    return this;
  }
  done() {
    return Buffer.from(this.data);
  }
}

const rgba = (s) => Buffer.from(s.length === 6 ? s + "ff" : s, "hex");
export const gradient = (y, height, ...colors) => ({ y, height, colors });
// Use existing Flash artwork as a fill, in the local pixel space of a label.
export const bitmap = (id, x, y, sx = 1, sy = sx) => ({ id, x, y, sx, sy });
function fill(paint, ox, oy) {
  if (typeof paint === "string") return concat(bytes(0), rgba(paint));
  if (paint.id) {
    const scale = (n) => Math.round(65536 * 20 * n);
    const matrix = new Bits().push(1, 1).point(scale(paint.sx), scale(paint.sy))
      .push(0, 1).point(Math.round((paint.x - ox) * 20), Math.round((paint.y - oy) * 20)).done();
    return concat(bytes(0x41), word(paint.id), matrix);
  }
  // The SWF linear gradient spans (-16384, 0) .. (16384, 0) in gradient space.
  const scale = Math.round(paint.height * 40);
  const matrix = new Bits().push(1, 1).point(0, 0).push(1, 1).point(scale, -6554)
    .point(0, Math.round((paint.y + paint.height / 2 - oy) * 20)).done();
  const colors = paint.colors.map((s, i, a) =>
    concat(bytes(Math.round((255 * i) / (a.length - 1))), rgba(s)));
  return concat(bytes(16), matrix, bytes(colors.length), ...colors);
}

function shape(id, commands, color, ox, oy, stroke) {
  const p = new Bits();
  let x = 0, y = 0, x0, y0, xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  const point = (u, v) => {
    const a = Math.round((u - ox) * 20), b = Math.round((v - oy) * 20);
    xmin = Math.min(a, xmin);
    xmax = Math.max(a, xmax);
    ymin = Math.min(b, ymin);
    ymax = Math.max(b, ymax);
    return [a, b];
  };
  function edge(a, b, c, d) {
    if (a === x && b === y && c === undefined) return;
    const delta = c === undefined
      ? [a - x, b - y]
      : [a - x, b - y, c - a, d - b];
    const n = Math.max(2, width(...delta));
    if (n > 17) throw Error("Edge out of range");
    p.push(c === undefined ? 3 : 2, 2).push(n - 2, 4);
    if (c === undefined) p.push(1, 1);
    for (const value of delta) p.push(value, n);
    x = c ?? a;
    y = d ?? b;
  }
  for (const [op, u, v, s, t] of commands) {
    switch (op) {
      case "M":
        [x, y] = point(u, v);
        x0 = x;
        y0 = y;
        p.push(stroke ? 13 : 5, 6).point(x, y).push(1, 1);
        if (stroke) p.push(1, 1);
        break;
      case "L": edge(...point(u, v)); break;
      case "Q": edge(...point(u, v), ...point(s, t)); break;
      case "Z": edge(x0, y0); break;
    }
  }
  const line = stroke ? Math.round(stroke[0] * 20) : 0;
  const pad = Math.ceil(line / 2);
  const rect = new Bits().point(xmin - pad, xmax + pad, ymin - pad, ymax + pad).done();
  const styles = stroke ? concat(bytes(1), word(line), rgba(stroke[1]), bytes(17)) : bytes(0, 16);
  return tag(32, concat(word(id), rect, bytes(1), fill(color, ox, oy), styles, p.push(0, 6).done()));
}

export function measure(str) {
  return Array.from(str).reduce((n, c) => n + letters[c][0], 0) / em;
}

// A label is a small display list. Its parent already owns all timeline,
// mouse and animation logic. Every new child here is a passive shape.
export class Label {
  constructor(ox = 0, oy = 0) {
    this.layers = [];
    this.ox = ox;
    this.oy = oy;
  }
  path(paint, commands, stroke) {
    if (commands.length) this.layers.push({ paint, commands, stroke });
  }
  box(x, y, w, h, r, paint) {
    this.path(paint, [
      ["M", x + r, y], ["L", x + w - r, y], ["Q", x + w, y, x + w, y + r],
      ["L", x + w, y + h - r], ["Q", x + w, y + h, x + w - r, y + h],
      ["L", x + r, y + h], ["Q", x, y + h, x, y + h - r],
      ["L", x, y + r], ["Q", x, y, x + r, y], ["Z"],
    ]);
  }
  text(str, cx, baseline, size, maxWidth, color, tilt = 0, stroke, slope = 0) {
    const parts = Array.from(str, (c) => {
      if (!letters[c]) throw Error("No glyph for " + c);
      return letters[c];
    });
    const advance = parts.reduce((s, [width]) => s + width, 0);
    const sy = size / em, sx = Math.min(sy, maxWidth / advance);
    let left = cx - (advance * sx) / 2;
    const path = [];
    for (const [width, glyph] of parts) {
      for (const [op, ...coords] of glyph) {
        for (let i = 0; i < coords.length; i += 2) {
          coords[i] = left + coords[i] * sx + tilt * coords[i + 1] * sy;
          coords[i + 1] = baseline - coords[i + 1] * sy + (coords[i] - cx) * slope;
        }
        path.push([op, ...coords]);
      }
      left += width * sx;
    }
    this.path(color, path, stroke);
  }
  assemble(first) {
    const definitions = [], children = [];
    for (const [i, layer] of this.layers.entries()) {
      definitions.push(shape(first + i, layer.commands, layer.paint, this.ox, this.oy, layer.stroke));
      children.push(tag(26, concat(bytes(6), word(3 + i), word(first + i), bytes(0))));
    }
    return { definitions, children };
  }
}
