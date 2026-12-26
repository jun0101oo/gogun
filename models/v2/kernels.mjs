// Design-time geometry for the spatial weights. No recordings, random
// courses, score examples or optimizer are read. All units are SWF pixels.
// These formulas are used to write coefficients, never during inference.
export const speeds = [15, 18, 21, 23, 25, 27];
export const range = (n) => Array.from({ length: n }, (_, i) => i);

export function flight(velocity, acceleration, t) {
  const k = Math.min(t, Math.ceil((velocity + 20) / acceleration));
  return (acceleration * k * (k + 1)) / 2 - k * velocity + (t - k) * (k * acceleration - velocity);
}
const jumpY = (t) => 365 + flight(30, 3.5, t);
export const spinY = (t) => flight(45, 5.25, t);
export function hooks(y) {
  const options = [];
  for (let n = 1; n <= 6; n++) {
    const height = y - 54.4 - 35 * n;
    if (height < 85 || height > 135) continue;
    const tip = 212.5 + 45 * n;
    options.push({ n, x: tip - (height < 125 ? 120 - height : 0), earlier: options.map((h) => h.n) });
  }
  return options;
}

// A body's rotated item_pos rectangle projected onto the coin lattice.
const run = [180.75, 330.3, 25, 30];
const leap = (y) => [180.5, y - 34.05, 25, 30];
export const whirl = (y) => [191.55, y - 40.1, 25, 30];
export function swing(y, degrees) {
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [
    214.3 - 24 * c - 30.5 * s,
    y - 55.95 - 24 * s + 30.5 * c,
    25 * Math.abs(c) + 30 * Math.abs(s),
    30 * Math.abs(c) + 25 * Math.abs(s),
  ];
}

// Measure each horizontal interval once, even if successive poses
// overlap. Two signed prefix taps per interval avoid counting a coin
// twice. All filters assume steady running before and after the jump.
export function filter(v, poses, { before = true, after = true, tail = 0 } = {}) {
  const f = [];
  for (let row = 0; row < 12; row++) {
    const cy = 40 + 37 * row,
      segments = [];
    const add = ([x, y, w, h], tick, min, max) => {
      if (cy < y - h - 20.90001 || cy > y + h + 19.85001) return;
      segments.push([(min ?? x - w - 20.4) + v * tick, (max ?? x + w + 20.35) + v * tick, tick, tick]);
    };
    if (before) add(run, 0, -4000);
    for (let i = 0; i < poses.length; i++) add(poses[i], i + 1);
    if (after) add(run, poses.length + 1 + tail, null, 4000);
    segments.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [lo, hi, a, b] of segments) {
      const last = merged.at(-1);
      if (last && lo <= last[1] + 0.001) {
        if (hi > last[1]) {
          last[1] = hi;
          last[3] = b;
        }
      } else merged.push([lo, hi, a, b]);
    }
    for (const [lo, hi, a, b] of merged) {
      // Coin centers are -117 + 75*j in half-pixel units.
      // Each endpoint receives its own scroll translation so a
      // change of speed during the crossing moves the right taps.
      f.push(
        row,
        a,
        Math.ceil((lo - v * a) * 2 - 0.00002) + 191,
        b,
        Math.floor((hi - v * b) * 2 + 0.00002) + 192,
      );
    }
  }
  return f;
}

// Project a pull, a release interval and another pull onto the rope
// arc. The initial downward speed is 15. A held button subtracts 3.5
// per tick, a release adds 3.5. The rope turns into a spin either at
// the angle limit, the left limit or the top of the swing.
export function arc(v, tx, y, from, length, slow = 100) {
  const poses = [swing(y, 45)];
  let dy = 15;
  for (let t = 1; t < 25; t++) {
    if (y > 550) return null;
    const x = tx - v * t - Math.max(0, t - slow) * (v === 27 ? 0 : v < 21 ? 3 : 2);
    let angle = 70 + (Math.atan2(180.95 - y, x - 214.3) * 180) / Math.PI;
    if (angle > 180) angle -= 360;
    const released = t > from && t <= from + length;
    const top = y < 175 && !released;
    if (top) dy = 45;
    else if (released) {
      if (dy < 30) dy += 3.5;
    } else if (dy > -30) dy -= 3.5;
    y += dy;
    if (top || angle < -70 || x < 70) {
      poses.push(whirl(y));
      return { poses, y, spin: t };
    }
    poses.push(swing(y, angle));
  }
  return null;
}

// One release window, in ticks after the catch. Early releases change
// the height most, so cover every start and length in the first 4x4
// square as well as longer drops and late one-tick corrections.
const mainBands = [
  [0, 0],
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [0, 5],
  [0, 7],
  [2, 1],
  [2, 2],
  [2, 3],
  [2, 5],
  [3, 8],
  [4, 1],
  [4, 2],
  [4, 4],
  [5, 6],
  [6, 2],
  [6, 4],
  [7, 1],
  [8, 4],
];
export const bands = [
  ...mainBands,
  [0, 6],
  [1, 1],
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 4],
  [3, 1],
  [3, 2],
  [3, 3],
  [3, 4],
  [4, 3],
  [5, 1],
  [5, 2],
  [6, 1],
  [8, 1],
  [9, 1],
  [10, 1],
];

// Share a filter among speed-change offsets with identical end phase.
// The constant-speed case is the last interval, unbounded on the right.
function* transitions(v, x, y, from, length, base) {
  const run = (slow) => arc(v, x, y, from, length, slow);
  const end = v === 27 ? 0 : 24;
  for (let lo = 0; lo <= end; ) {
    const a = run(lo);
    let hi = lo;
    while (hi < end) {
      const b = run(hi + 1);
      if (a?.spin !== b?.spin || a?.y !== b?.y) break;
      hi++;
    }
    if ((base || hi === end) && a && a.y < 535 && from < a.spin) {
      const middle = hi === end ? hi : (lo + hi) >> 1;
      yield { result: run(middle), lo, hi: hi === end ? null : hi };
    }
    lo = hi + 1;
  }
}

export function* touchdowns(poses, spinHeight, base = 0) {
  const air = poses.slice();
  let prior = 0;
  for (let k = 1; k <= 30; k++) {
    const y = spinHeight + spinY(k);
    if (k >= 9 && y > 405.25) break;
    if (k >= 9 && y >= 365) {
      const land = base + air.length + 1;
      yield { poses: air.slice(), land, prior };
      prior = land;
    }
    air.push(whirl(y));
  }
}

// Hand off a chain to the next decision at terminal fall speed.
// A low spin can start its descent one to four rows further down.
// The next bank shares weights across those translated phases.
function* completions(prefix, swing, v, first = false) {
  const path = [...prefix, ...swing.poses];
  yield* touchdowns(path, swing.y);
  if ((v >= 25 || (first && v === 23)) && swing.y < 397.9) {
    let k = 13;
    while (swing.y + spinY(k) < 174.4) k++;
    const pass = path.length + k;
    const poses = [...path, ...range(k).map((i) => whirl(swing.y + spinY(i + 1)))];
    const arrival = swing.y + spinY(k);
    const phase = Math.floor((arrival - 174.4) / 23.25);
    yield { pass, poses, phase, arrival };
  }
}

export function* chains(v, y) {
  for (let f = 0; f <= 7; f++) {
    for (const { n, x, earlier } of hooks(y + 23.25 * f)) {
      const yc = y + 23.25 * (f + n);
      if (yc > 470) continue;
      const up = range(f + n - 1).map((i) => (i < f ? whirl : leap)(y + 23.25 * (i + 1)));
      for (const [i, [from, length]] of bands.entries()) {
        if (v === 23 && (from > 4 || length > 4)) continue;
        for (const { result, lo, hi } of transitions(
          v,
          x,
          yc,
          from,
          length,
          v !== 23 && i < mainBands.length,
        )) {
          for (const touch of completions(up, result, v))
            yield { ...touch, f, n, earlier, from, length, lo, hi };
        }
      }
    }
  }
}

export function* crossings(v) {
  // Plain jump can touch down at 17 or 18 ticks.
  for (const land of [17, 18])
    yield {
      poses: range(land - 1).map((i) => leap(jumpY(i + 1))),
      land,
      prior: land === 17 ? 0 : 17,
      f: 0,
      n: 0,
      earlier: [],
      from: 0,
      length: 0,
    };
  if (v === 15) return;
  for (let f = 2; f <= 16; f++) {
    for (const { n, x, earlier } of hooks(jumpY(f))) {
      if (f + n > 21) continue;
      const up = range(f + n - 1).map((i) => leap(jumpY(i + 1)));
      for (const [i, [from, length]] of bands.entries()) {
        for (const { result, lo, hi } of transitions(
          v,
          x,
          jumpY(f + n),
          from,
          length,
          i < mainBands.length,
        ))
          for (const touch of completions(up, result, v, true))
            yield { ...touch, f, n, earlier, from, length, lo, hi };
      }
    }
  }
}
