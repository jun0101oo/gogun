// Display and verification only. None of these counts feed the network.
// A coin is picked up when it disappears from a tile that still exists.
// Tiles passing off the left edge disappear entirely and never count.
export function tally() {
  const totals = { gold: 0, silver: 0, bonuses: 0, points: 0 };
  let previous = new Map(),
    remaining = [],
    group;
  return (raw) => {
    if (raw[0] !== 21 || !raw[10] || !raw[5]) return totals;
    const current = new Map(),
      level = raw[2],
      counters = raw[22] ?? [];
    for (const b of raw[25]) {
      const tile = b[0] + raw[4];
      let gold = 0,
        silver = 0;
      for (let i = 4; i < b.length; i += 3) {
        if (b[i] === 1) gold++;
        if (b[i] === 2) silver++;
      }
      const old = previous.get(tile);
      if (old) {
        const dg = old[0] - gold,
          ds = old[1] - silver;
        totals.gold += dg;
        totals.silver += ds;
        totals.points += dg * (50 - 5 * level) + ds * 5;
      }
      current.set(tile, [gold, silver]);
    }
    // During the run-out, the SWF caps individual awards at 200.
    for (let i = 0; i < counters.length; i++) {
      // The movie reuses nine counter slots in a ring.
      if (i === raw[21] && i !== group) continue;
      if (level < 6 && remaining[i] > 0 && counters[i] === -1) {
        totals.bonuses++;
        totals.points += 100 + 20 * level;
      }
    }
    previous = current;
    remaining = counters;
    group = raw[21];
    return totals;
  };
}
