// Raw scalar features, one-hot movie states, and rasterized coin slots.
// The game numbers each tile's 48 coin sites in row-major order.
// The current and previous group use separate gold channels so the
// two counters in the SWF can each drive a completion-sensitive unit.
export const slots = 15,
  rows = 12,
  width = 4 * slots;
export const grid = [3, rows, width];
const range = (n) => Array.from({ length: n }, (_, i) => i);
export const names = [
  "menu",
  "live",
  "run",
  "jump",
  "rope",
  "left",
  "v",
  "y",
  "dy",
  ...range(slots).map((i) => "floor" + i),
  ...range(slots).map((i) => "pole" + i),
  "level",
  "count",
  "goldNow",
  "goldPrev",
  "tx",
  "spin",
  "shoot",
  "spinPose",
  "queueLength",
];
export function encoder() {
  const image = new Float64Array(grid[0] * rows * width),
    scalar = new Float64Array(names.length);
  const sample = { scalar, image };
  return (raw) => {
    const [frame, mode, level, count, , v, y, dy, tx, , enabled, , left] = raw;
    const queue = raw[19] ?? [],
      waiting = raw[20] ?? [],
      current = raw[21] ?? 0,
      counters = raw[22] ?? [];
    let j = 0;
    scalar[j++] = +(frame === 1);
    scalar[j++] = +(frame === 21 && enabled === true);
    scalar[j++] = +(mode === "run");
    scalar[j++] = +(mode === "jump");
    scalar[j++] = +(mode === "rope");
    scalar[j++] = left ?? 0;
    scalar[j++] = v ?? 0;
    scalar[j++] = y ?? 0;
    scalar[j++] = dy ?? 0;
    for (let i = 0; i < slots; i++) {
      const type = i < 6 ? raw[13 + i] : queue[i - 6];
      scalar[j + i] = +(type === 2 || type === 4);
      scalar[j + slots + i] = +(type === 3);
    }
    j += slots * 2;
    scalar[j++] = level ?? 0;
    scalar[j++] = count ?? 0;
    scalar[j++] = counters[current] ?? -1;
    scalar[j++] = counters[(current + 8) % 9] ?? -1;
    scalar[j++] = tx ?? 0;
    scalar[j++] = +(mode === "spin");
    scalar[j++] = +(mode === "shoot");
    scalar[j++] = +(raw[24] === 24);
    scalar[j++] = queue.length;

    image.fill(0);
    for (const b of raw[25] ?? []) {
      if (b[0] == null) continue;
      const i = Math.round((b[0] - left) / 150);
      if (i < 0 || i >= 6) continue;
      for (let k = 2; k < b.length; k += 3) {
        const row = Math.round((b[k + 1] + 480) / 37);
        if (row < 0 || row >= rows) continue;
        const col = Math.round((b[k] + 58.5) / 37.5);
        const c = b[k + 2] === 2 ? 2 : +(b[1] !== current);
        image[(c * rows + row) * width + i * 4 + col] = 1;
      }
    }
    for (let i = 0; i < waiting.length && i + 6 < slots; i++) {
      const cells = waiting[i];
      for (let k = 0; k < cells.length; k++) {
        const id = cells[k],
          c = id >= 100 ? 2 : 0,
          row = Math.floor((id % 100) / 4);
        image[(c * rows + row) * width + 24 + 4 * i + (id % 4)] = 1;
      }
    }
    return sample;
  };
}
