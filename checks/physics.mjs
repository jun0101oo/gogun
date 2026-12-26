// Numerical check only. No player imports this file, and the local server
// does not expose it. A course fixes the terrain and all coin tiles before
// either policy runs. Each observation exposes only the game's current slots
// and its already generated queue. Ticks follow the SWF's order of operations.
const speeds = [15, 18, 21, 23, 25, 27, 27],
  counts = [50, 150, 300, 500, 750, 1050, 1100];
const probs = [75, 50, 40, 10, 30, 0];

export function buildCourse(parts) {
  const tile = Array(6).fill(2),
    groups = Array(6).fill(0),
    ends = Array(6).fill(6);
  const drops = Array.from({ length: 6 }, () => []),
    total = [0],
    start = [];
  for (const [map, patt] of parts) {
    const group = total.length;
    start.push(tile.length);
    total.push(0);
    const end = tile.length + map.length;
    for (let k = 0; k < map.length; k++) {
      tile.push(+map[k]);
      groups.push(group);
      ends.push(end);
      drops.push(
        patt[k].map((cell) => {
          if (cell < 100) total[group]++;
          return cell;
        }),
      );
    }
  }
  const goal = tile.length + 10;
  for (let k = 0; k < 17; k++) {
    tile.push(k === 10 ? 4 : 2);
    groups.push(0);
    ends.push(goal + 7);
    drops.push([]);
  }
  return { tile, groups, ends, drops, total, goal, start, parts };
}
export function randomCourse({ maps, items }, seed = 1) {
  let x = seed + 543221;
  const pick = (n) => {
    x |= 0;
    x = (x ^ (x << 13)) | 0;
    x = (x ^ (x >>> 17)) | 0;
    x = (x ^ (x << 5)) | 0;
    return Math.floor(((x >>> 0) / 4294967296) * n);
  };
  const list = (a) => a[pick(a.length)];
  const parts = [];
  let n = 0;
  for (let level = 0; level < 6; level++) {
    while (n < counts[level]) {
      const m = list(maps[pick(100) < probs[level] ? 0 : level + 1]);
      parts.push([m, list(items[m])]);
      n += m.length;
    }
  }
  return buildCourse(parts);
}
export function captured(rows) {
  let j = 0,
    parts = [];
  for (const r of rows) {
    if (r[0] !== 21 || r[21] === j) continue;
    j = r[21];
    const first = r[25].find((b) => b[0] === r[12] + 750);
    const col = [];
    for (let i = 2; first && i < first.length; i += 3)
      col.push((first[i] + 58.5) / 37.5 + ((first[i + 1] + 480) * 4) / 37 + (first[i + 2] - 1) * 100);
    // A new coin group can begin on the tick that appends the finish
    // tiles. Only tiles with matching item slots belong to that group.
    parts.push([[r[18], ...r[19].slice(0, r[20].length)].join(""), [col, ...r[20]]]);
  }
  return buildCourse(parts);
}

export function simulate(course, action, record = null) {
  const { tile, groups, ends, drops, total, goal, start } = course;
  const gold = total.slice(),
    cases = total.map(() => [0, 0, 0, 0]);
  const coins = drops.map((cells) => cells.slice());
  const totals = Array.from({ length: 7 }, () => ({
    score: 0,
    g: 0,
    s: 0,
    b: 0,
    ag: 0,
    as: 0,
    ab: 0,
    j: 0,
    f: 0,
    h: 0,
  }));
  let x = 0,
    lev = 0,
    v = speeds[0],
    j = 0,
    count = 0,
    y = 365,
    dy = null,
    tx = null,
    ty = null,
    rot = 0,
    frame = 1,
    s = "run",
    g = 3.5;
  let held = 0,
    score = 0,
    id = 0,
    fail = null,
    parr = [],
    tick = 0;
  const raw = [
    21,
    s,
    lev,
    count,
    x,
    v,
    y,
    dy,
    tx,
    ty,
    true,
    score,
    0,
    2,
    2,
    2,
    2,
    2,
    2,
    [],
    [],
    0,
    [],
    0,
    1,
    [],
  ];
  function spin() {
    s = "spin";
    frame = 24;
    dy = 45;
    g = 5.25;
    rot = 0;
  }
  function see() {
    raw[1] = s;
    raw[2] = lev;
    raw[3] = count;
    raw[4] = x;
    raw[5] = v;
    raw[6] = y;
    raw[7] = dy;
    raw[8] = tx;
    raw[9] = ty;
    raw[11] = score;
    raw[12] = j * 150 - x;
    for (let k = 0; k < 6; k++) raw[13 + k] = tile[j + k];
    raw[19] = tile.slice(j + 6, lev === 6 ? tile.length : ends[j + 5]);
    raw[20] = drops.slice(j + 6, ends[j + 5]);
    raw[21] = id % 9;
    raw[22] = parr;
    raw[23] = rot;
    raw[24] = frame;
    const boxes = raw[25];
    boxes.length = 0;
    for (let n = Math.max(j - 1, 6); n < j + 6; n++) {
      if (drops[n].length === 0) continue;
      const b = [n * 150 - x, groups[n] % 9];
      for (const pos of coins[n])
        b.push(-58.5 + (pos % 4) * 37.5, -480 + Math.floor((pos % 100) / 4) * 37, 1 + (pos >= 100));
      boxes.push(b);
    }
  }
  function support() {
    for (let n = j + 1; n <= j + 3; n++)
      if (tile[n] === 2 && n * 150 - x >= 98 && n * 150 - x <= 302) return true;
    return false;
  }
  function shootable() {
    if (ty < 85 || ty > 135) return false;
    for (let n = j + 1; n <= j + 5; n++)
      if (tile[n] === 3 && tx >= n * 150 - x - 110 && tx <= n * 150 - x + 100) return true;
    return false;
  }
  function pickup() {
    let hx = 180.75,
      hy = y - 34.7,
      w = 25,
      h = 30;
    if (frame === 6 || frame === 12) {
      hx = 180.5;
      hy = y - 34.05;
    } else if (frame === 24) {
      hx = 191.55;
      hy = y - 40.1;
    } else if (frame === 18) {
      const a = (rot * Math.PI) / 180,
        c = Math.cos(a),
        r = Math.sin(a);
      hx = 214.3 - 24 * c - 30.5 * r;
      hy = y - 55.95 - 24 * r + 30.5 * c;
      w = 25 * Math.abs(c) + 30 * Math.abs(r);
      h = 30 * Math.abs(c) + 25 * Math.abs(r);
    }
    let gain = 0;
    for (let k = j; k <= j + 3; k++) {
      const dx = k * 150 - x - 58.5 - hx,
        ci = coins[k],
        gr = groups[k];
      if (dx > 65 || dx + 112.5 < -65) continue;
      for (let n = ci.length - 1; n >= 0; n--) {
        const pos = ci[n],
          isg = pos < 100,
          X = dx + (pos % 4) * 37.5,
          Y = 40 + 37 * Math.floor((pos % 100) / 4) - hy;
        if (
          X < -w - (isg ? 20.4 : 21.1) ||
          X > w + (isg ? 20.35 : 19.8) ||
          Y < -h - (isg ? 20.9 : 19.85) - 1e-6 ||
          Y > h + (isg ? 19.85 : 20.35)
        )
          continue;
        ci.splice(n, 1);
        if (isg) {
          gain += 50 - lev * 5;
          totals[lev].g++;
          cases[gr][0]++;
          gold[gr]--;
          parr[gr % 9] = gold[gr] || -1;
          if (gold[gr] === 0 && lev < 6) {
            gain += 100 + lev * 20;
            totals[lev].b++;
          }
        } else {
          gain += 5;
          totals[lev].s++;
          cases[gr][1]++;
        }
      }
    }
    score += gain;
    totals[lev].score += gain;
  }
  for (tick = 0; tick < 8500; tick++) {
    // First visible tick in Ruffle follows one scroll.
    if (tick) {
      see();
      const act = action(raw, tick);
      if (record) record(raw, act, tick);
      if (act && !held) {
        if (s === "run") {
          s = "jump";
          frame = 6;
          dy = 30;
          g = 3.5;
          totals[lev].j++;
        } else if (s === "jump") {
          s = "shoot";
          frame = 12;
          tx = 212.5;
          ty = y - 54.4;
          totals[lev].f++;
        }
      }
      held = act;
      if (s === "run") {
        if (!support()) {
          fail = "edge";
          break;
        }
      } else if (s === "rope") {
        if (y > 550) {
          fail = "low swing";
          break;
        }
        tx -= v;
        rot = (Math.atan2(180.95 - y, tx - 214.3) * 180) / Math.PI + 70;
        if (rot > 180) rot -= 360;
        if (held) {
          if (dy > -30) dy -= 3.5;
          if (y < 175) spin();
        } else if (dy < 30) dy += 3.5;
        y += dy;
        if (rot < -70 || tx < 70) spin();
      } else {
        if (dy > -20) dy -= g;
        y -= dy;
        if (dy < 0) {
          if (s !== "shoot") s = "jump";
          if (y >= 365 && y <= 405.25 && support()) {
            s = "run";
            frame = 1;
            y = 365;
          }
          if (y > 470) {
            fail = "fall";
            break;
          }
        }
        if (s === "shoot") {
          if (ty > 0) {
            tx += 45;
            ty -= 35;
            if (shootable()) {
              s = "rope";
              dy = 15;
              frame = 18;
              rot = 45;
              if (ty < 125) tx -= 120 - ty;
              ty = 125;
              totals[lev].h++;
            }
          } else s = "jump";
        }
      }
    }
    x += v;
    if (x >= (j + 1) * 150) {
      j++;
      count++;
      const n = j + 5;
      if (n === goal) break;
      if (j === counts[lev]) {
        lev++;
        v = speeds[lev];
        count = 0;
      }
      if (groups[n] !== 0 && groups[n] !== id) {
        id = groups[n];
        parr[id % 9] = gold[id] || -1;
        if (gold[id]) totals[lev].ab++;
      }
      for (const c of drops[n]) {
        if (c < 100) {
          totals[lev].ag++;
          cases[id][2]++;
        } else {
          totals[lev].as++;
          cases[id][3]++;
        }
      }
    }
    pickup();
  }
  const sum = (key) => totals.reduce((m, t) => m + t[key], 0);
  return {
    fail,
    x,
    tick,
    lev,
    score,
    g: sum("g"),
    s: sum("s"),
    b: sum("b"),
    j: sum("j"),
    f: sum("f"),
    h: sum("h"),
    totals,
    cases,
  };
}
