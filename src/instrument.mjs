// Read-only diagram and unit inspector. Each circle groups a named subset
// of the loaded graph. The sparse links come from its actual nonzero entries.
const pretty = (s) => s.replace(/^R(\d)\./, (_, n) => "L" + (+n + 1) + " · ");
const plain = (s) => s.replace(/^R\d\./, "");
const inputGroups = [
  ["Title", /^menu$/], ["Game live", /^live$/], ["Running", /^run$/],
  ["Jumping", /^jump$/], ["Swinging", /^rope$/], ["Horizontal", /^(left|v)$/],
  ["Vertical", /^(y|dy)$/], ["Roof tiles", /^floor/], ["Anchors", /^pole/],
];
const clearance = [
  [["State", /^(menu|live|run|jump|rope)$/], ["Floor flags", /^floor/], ["Anchor flags", /^pole/],
   ["Motion", /^(fast|spinFall|high|afterRelease)/], ["Hook height", /^(above|below)/],
   ["Roof height", /^(atRoof|notBelow)/], ["Support edges", /^(past|before|ahead)/],
   ["Hook reach", /^tip/], ["Landing edges", /^(heel|toe)/]],
  [["State", /^(menu|live|run|jump|rope)$/], ["Roof support", /^support/], ["Delay a shot", /^defer/],
   ["Hook contacts", /^shot/], ["Safe landings", /^land/]],
  [["Title", /^menu/], ["Game live", /^live/], ["Jumping", /^jump/], ["Swinging", /^rope/],
   ["Jump needed", /^takeoff/], ["Landing available", /^landing/], ["Aim", /^aim/]],
  [["Title", /^menu/], ["Game live", /^live/], ["Swinging", /^rope/], ["Take off", /^takeoff/], ["Fire hook", /^fire/]],
  [["Start game", /^start$/], ["Mouse button", /^button$/]],
];

const groupName = (rules, key) => {
  const rule = rules.find(([, match]) => match.test(key));
  if (!rule) throw Error("Unassigned unit " + key);
  return rule[0];
};
function bucket(version, layer, name) {
  if (version === "v1") {
    return layer < 0 ? [0, groupName(inputGroups, name)]
      : [layer + 1, groupName(clearance[layer], plain(name))];
  }
  if (layer === -3) return [0, "Coin grid"];
  if (layer === -2) return [0, name.endsWith("T") ? "Timers" : "Memory flags"];
  if (layer === -1) return [0, groupName([
    ["Game state", /^(menu|live|run|jump|rope|spin|shoot)/],
    ["Horizontal", /^(left|v|tx)$/], ["Vertical", /^(y|dy)$/],
    ["Roof tiles", /^floor/], ["Anchors", /^pole/], ["Course & gold", /.*/],
  ], name)];
  if (layer < 5) return [1, "v1 clearance"];
  if (layer === 5) return [1, groupName([
    ["Clock checks", /^(waiting|fire|begin|end)/], ["Speed", /^(low|high)/], ["Position checks", /.*/],
  ], name)];
  if (layer === 6) return [1, "Release & wait"];
  if (layer === 7) return [1, /^v\d/.test(name) ? "Speed" : "Flight state"];
  if (layer <= 9) return [1, "Scan triggers"];
  if (layer <= 11) return [2, "Local origin"];
  if (layer <= 13) return [2, "Scroll projection"];
  if (layer <= 18) return [2, ["Tile boundaries", "Contacts", "Reach", "Legal windows", "Filter shifts"][layer - 14]];
  if (layer === 19) {
    if (name === "take") return [4, "Take off"];
    return [3, groupName([["Ground choice", /^(chosen|transfer)$/], ["Shot timing", /^fire/],
      ["Release window", /^release/], ["Wait time", /^idle/]], name)];
  }
  if (layer <= 22) return [2, "Air position"];
  if (layer === 23) return [3, /^(chain|shot|continue)$/.test(name) ? "Air choice" : "Air timing"];
  if (name === "button") return [5, "Mouse button"];
  if (name === "start") return [5, "Start game"];
  if (name.startsWith("next.")) return [5, "Next memory"];
  if (layer === 25) return [4, "Countdown"];
  return [4, groupName([["Fire hook", /^fire$/], ["Keep pulling", /^pull$/], ["Fire again", /^now$/],
    ["Recovery", /^recover$/]], name)];
}

export function instrument(spec, version, size) {
  const v2 = version === "v2";
  const headings = v2 ? ["Input", "Gates", "Map", "Choice", "Moves", "Out"]
    : ["Input", "Edges", "Checks", "Aim", "Moves", "Out"];
  const cols = headings.map(() => []);
  const units = [], groups = [], edges = [], byName = new Map(), byPair = new Map();
  const gridSize = v2 ? spec.grid.reduce((a, b) => a * b, 1) : 0;
  const values = new Float64Array(size + gridSize);
  function add(layer, key, fn, bias, links = [], gate) {
    const [col, title] = bucket(version, layer, key);
    let group = cols[col].find((g) => g.title === title);
    if (!group) {
      group = { id: groups.length, title, col, members: [], count: 0, energy: 0 };
      groups.push(group);
      cols[col].push(group);
    }
    const unit = { id: units.length, key, name: pretty(key), layer, fn, bias, group, gate, links };
    byName.set(key, unit);
    group.members.push(unit);
    units.push(unit);
    return unit;
  }
  function connect(a, b, kind = "sparse") {
    if (a === b) return;
    const key = a.id + "/" + b.id + "/" + kind;
    let e = byPair.get(key);
    if (!e) {
      e = { from: a, to: b, kind, pairs: [], on: 0, sign: 1 };
      edges.push(e);
      byPair.set(key, e);
    }
    return e;
  }
  for (const key of spec.inputs) add(-1, key, "input");
  for (const key of spec.state) add(-2, key, "memory");
  const banks = [];
  let sparseCount = 0, candidates = 0, weights = 0;
  for (const [i, l] of spec.layers.entries()) {
    if (l.type === "maxout") {
      const count = l.experts.reduce((s, e) => s + e.rows.length, 0);
      candidates += count;
      banks.push({
        gate: l.gate, count,
        units: l.names.map((k) => add(i, k, "maxout", 0, [], l.gate)),
      });
      continue;
    }
    sparseCount += l.rows.length;
    for (const [key, bias, ...w] of l.rows) {
      const out = add(i, key, l.fn, bias, [], l.gate);
      for (let j = 0; j < w.length; j += 2) {
        const input = byName.get(w[j]), weight = w[j + 1];
        out.links.push([input.id, weight]);
        weights++;
        const e = connect(input.group, out.group);
        if (e) e.pairs.push(input.id, weight, l.gate ? byName.get(l.gate).id : -1);
      }
    }
  }
  if (units.length !== size) throw Error("Inspection order does not match the network");
  for (let i = 0; i < gridSize; i++) {
    const plane = ["Gold", "Prior gold", "Silver"][Math.floor(i / 720)];
    add(-3, plane + " [" + Math.floor((i % 720) / 60) + ", " + (i % 60) + "]", "pixel");
  }
  for (const e of edges) e.pairs = Float64Array.from(e.pairs);
  for (const bank of banks) {
    // Dense filter paths are bundled by operation. These are the actual
    // sources of the banks, including the coin grid and the scan enable.
    const src = [byName.get(bank.gate), byName.get("shift0"), byName.get("land0"),
      units[size], byName.get(bank.gate === "scan" ? "wait0" : "y698L")];
    for (const a of src) for (const b of bank.units) {
      const e = connect(a.group, b.group, "filter");
      if (e) e.gate = byName.get(bank.gate).id;
    }
  }
  spec.state.forEach((key, i) => {
    const a = byName.get(spec.next[i]), b = byName.get(key);
    connect(a.group, b.group, "feedback").pairs.push(a.id, 1, -1);
  });
  const output = byName.get(spec.outputs[1]);
  // Present the mouse output in the middle of the output column for v2.
  cols[5].sort((a, b) => ["Start game", "Mouse button", "Next memory"].indexOf(a.title)
    - ["Start game", "Mouse button", "Next memory"].indexOf(b.title));
  const panel = {
    version, values, byName, units, cols, headings, groups, edges, output,
    sparseCount, candidates, weights, banks, frame: 0, image: null, choice: null,
    update() {
      if (this.image) values.set(this.image, size);
      else values.fill(0, size);
      for (const g of groups) {
        let count = 0, total = 0;
        for (const u of g.members) {
          const v = values[u.id];
          if (v) count++;
          total += Math.abs(v);
        }
        if (this.frame === 0) g.last = g.changed = -100;
        if (count > 0) {
          g.last = this.frame;
          if (g.count !== count) g.changed = this.frame;
        }
        g.count = count;
        g.energy = total;
      }
      for (const e of edges) {
        if (this.frame === 0) e.last = e.changed = -100;
        const previous = e.on;
        if (e.kind === "filter") {
          e.on = values[e.gate] && e.from.count && e.to.count ? 1 : 0;
        } else {
          const w = e.pairs;
          let plus = 0, minus = 0;
          for (let j = 0; j < w.length; j += 3) {
            const input = values[w[j]], gate = w[j + 2];
            if (!input || (gate >= 0 && !values[gate])) continue;
            if (input * w[j + 1] < 0) minus++;
            else plus++;
          }
          e.on = plus + minus;
          if (e.on) e.sign = minus > plus ? -1 : 1;
        }
        if (e.on) {
          e.last = this.frame;
          if (e.on !== previous) e.changed = this.frame;
        }
      }
    },
    evaluate(u) {
      const enabled = !u.gate || !!values[byName.get(u.gate).id];
      const sum = u.links.reduce((v, [i, w]) => v + values[i] * w, 0);
      const z = u.links.reduce((v, [i, w]) => v + values[i] * w, u.bias ?? 0);
      return { enabled, sum, z, result: values[u.id] };
    },
  };
  return panel;
}
