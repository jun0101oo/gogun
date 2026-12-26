// The English title uses the striped, baked-gold lettering of the supplied
// movie. The same outlines appear on the small stamp in the end credits.
import { bitmap, gradient } from "./vector.mjs";

// Absolute M/L/Q/Z contours in the 310 x 130 title coordinate system.
function contour(s) {
  const tokens = s.split(/\s+/);
  const path = [];
  for (let i = 0; i < tokens.length;) {
    const op = tokens[i++];
    const count = { M: 2, L: 2, Q: 4, Z: 0 }[op];
    if (count === undefined) throw Error("Unexpected contour: " + op);
    path.push([op, ...tokens.slice(i, i + count).map(Number)]);
    i += count;
  }
  return path;
}

const G = {
  face: "M 55 10 Q 60 18 52 23 Q 49 24 43 21 Q 31 13 23 24 Q 16 34 22 45 Q 28 56 40 49 L 41 41 Q 27 43 29 34 Q 30 27 52 27 Q 60 27 59 35 L 56 56 Q 55 63 46 66 Q 24 75 10 61 Q -3 49 1 30 Q 4 10 23 3 Q 44 -5 55 10 Z",
  stripe: "M 19 5 Q 21 10 25 12 L 25 3 Z M 32 1 Q 33 8 37 12 L 41 1 Z M 15 65 Q 16 61 15 56 L 23 68 Z M 30 69 L 35 61 L 38 68 Z",
  gloss: "M 5 30 Q 8 14 21 10 Q 11 19 10 27 Q 8 32 5 30 Z M 32 32 Q 38 29 51 30 Q 38 33 32 35 Z",
};
const O = {
  face: "M 3 3 Q 5 -2 11 2 Q 20 6 27 15 Q 39 13 48 16 Q 58 5 66 2 Q 72 -1 72 7 Q 76 32 72 52 Q 68 81 38 82 Q 8 82 3 57 Q -2 36 3 3 Z",
  stripe: "M 2 24 Q 8 27 15 31 L 1 33 Z M 2 39 Q 8 43 16 43 L 2 49 Z M 4 56 L 16 54 L 7 64 Z M 73 24 L 62 31 L 74 33 Z M 74 39 Q 68 43 60 43 L 73 49 Z M 72 56 L 60 54 L 69 65 Z M 30 15 L 36 22 L 40 14 Z",
  gloss: "M 6 21 Q 4 8 8 6 Q 16 10 19 16 Q 10 9 9 19 Z M 51 19 Q 59 9 67 7 Q 59 13 56 21 Z M 11 63 Q 17 73 29 75 Q 14 76 11 63 Z",
};
const U = {
  face: "M 5 6 Q 8 -2 18 1 Q 26 3 24 13 L 21 37 Q 19 52 29 52 Q 38 52 39 38 L 42 10 Q 43 1 52 2 Q 63 2 61 15 L 57 43 Q 53 72 25 70 Q -2 68 1 40 Z",
  stripe: "M 3 19 L 15 24 L 3 28 Z M 2 34 L 10 39 L 1 42 Z M 59 24 L 47 30 L 58 32 Z M 57 38 L 48 44 L 56 46 Z M 19 69 L 23 60 L 27 70 Z M 32 70 L 36 60 L 40 68 Z",
  gloss: "M 8 17 Q 7 3 18 5 Q 12 8 12 15 Z M 45 22 Q 44 4 54 6 Q 50 8 48 21 Z",
};
const N = {
  face: "M 1 56 L 6 11 Q 7 2 16 2 Q 24 2 27 10 L 41 39 L 44 10 Q 45 -2 55 0 Q 65 2 62 15 L 56 61 Q 55 70 46 69 Q 37 69 34 62 L 20 34 L 18 58 Q 17 70 7 68 Q -2 67 1 56 Z",
  stripe: "M 5 17 L 15 22 L 4 25 Z M 4 31 L 12 35 L 3 39 Z M 61 22 L 50 28 L 60 30 Z M 59 37 L 49 42 L 58 45 Z M 21 3 L 20 13 L 26 8 Z",
  gloss: "M 9 15 Q 9 3 19 6 Q 14 7 13 15 Z M 47 19 Q 46 2 56 4 Q 51 7 51 17 Z",
};
const tail = {
  face: "M 9 113 Q 36 95 113 95 Q 183 93 237 100 Q 275 104 301 98 Q 309 97 305 102 Q 290 118 249 117 Q 195 110 123 110 Q 49 110 14 120 Q 1 123 9 113 Z",
  stripe: "M 41 102 L 49 109 L 51 100 Z M 57 99 L 66 106 L 68 98 Z M 239 100 L 243 109 L 249 101 Z M 256 102 L 263 111 L 266 102 Z M 273 102 L 279 109 L 282 101 Z",
  gloss: "M 76 100 Q 146 92 225 102 Q 146 99 76 103 Z M 12 115 Q 30 104 37 106 Q 21 111 12 115 Z",
};
const letters = [
  [tail, 0, 0, 0], [G, 0, 25, -0.085], [G, 128, 17, -0.035],
  [U, 189, 18, 0.035], [N, 247, 24, 0.075], [O, 58, 3, 0],
];

function point(x, y, w, h, angle) {
  const coords = [[0,-h], [1,-1], [w,0], [1,1], [0,h], [-1,1], [-w,0], [-1,-1]];
  const c = Math.cos(angle), s = Math.sin(angle);
  return coords.map(([a,b], i) => [i ? "L" : "M", x + a*c - b*s, y + a*s + b*c]).concat([["Z"]]);
}

export function wordmark(p, x, y, scale = 1) {
  const X = (n) => x + n * scale, Y = (n) => y + n * scale;
  const cast = [], edge = [], faces = [];
  for (const [glyph, left, top, turn] of letters) {
    function place(path, offset = 0) {
      return contour(path).map(([op, ...v]) => {
        for (let i = 0; i < v.length; i += 2) {
          const u = v[i], w = v[i+1];
          v[i] = X(left + u - turn * (w - 35));
          v[i+1] = Y(top + w + turn * (u - 30) + offset);
        }
        return [op, ...v];
      });
    }
    const face = place(glyph.face);
    const band = glyph === tail ? [96, 21] : [top, glyph === O ? 82 : 70];
    const paint = (...colors) => gradient(Y(band[0]), band[1]*scale, ...colors);
    // Split into depth passes so the counters stay open where letters touch.
    cast.push([place(glyph.face, 6), "07181db0", 13], [place(glyph.face, 4), "562511", 10]);
    edge.push([face, "7d340f", 10], [face, "b85812", 5]);
    faces.push([face, paint("ec8a10", "ffcc48", "ffb511", "fca40e", "df730d")],
      [place(glyph.stripe), paint("9d4716e8", "b05419c9", "803011c8")],
      [place(glyph.gloss), "fff4a9b9"]);
  }
  for (const [path, color, width] of [...cast, ...edge, ...faces])
    p.path(color, path, width ? [width*scale, color] : undefined);

  // The silver coin in the O comes from the title's original cat emblem.
  const cx = X(95.5), cy = Y(50);
  const disc = (r, color) => p.box(cx-r*scale, cy-r*scale, 2*r*scale, 2*r*scale, r*scale, color);
  disc(23, "a65d12");
  disc(21.6, "ffe16d");
  disc(20, "304751");
  if (scale === 1) disc(19.5, bitmap(383, cx-477, cy-228));
  else {
    disc(17, gradient(cy-17*scale, 34*scale, "cee9ff", "476274", "b7ccda"));
    p.box(cx-5*scale, cy-5*scale, 10*scale, 10*scale, 0, "1e3037");
  }
  for (const [u,v,r] of [[80,60,16], [107,37,15], [111,61,8], [42,31,7], [297,31,8]]) {
    const star = point(X(u), Y(v), r*scale, (r+4)*scale, -0.7);
    p.path("ffef9840", star, [4*scale, "fff9d324"]);
    p.path("fffef0", star);
  }
}
