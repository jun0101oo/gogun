// The diagrams sample activations. They have no callbacks into the policy.
const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat("en-US");
const n = (x) => x === 0 ? "0" : fmt.format(x).replace("-", "−");
const mint = "#71e7c3", gold = "#ffce65", coral = "#ff927a", blue = "#90baff";
const faint = "#95abc6", white = "#edf6ff";
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
const setText = (element, text) => {
  const s = String(text);
  if (s !== element.textContent) element.textContent = s;
};

function surface(canvas) {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  if (w < 1 || h < 1) return null;
  const dpr = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
  const width = Math.round(w * dpr), height = Math.round(h * dpr);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(width / w, 0, 0, height / h, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}
function circle(ctx, x, y, r, fill, stroke, line = 1) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = line; ctx.strokeStyle = stroke; ctx.stroke(); }
}

class Diagram {
  constructor(canvas, large) {
    this.canvas = canvas;
    this.large = large;
    this.coords = [];
  }
  hit(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    let best = Infinity, closest;
    for (const pt of this.coords) {
      const distance = Math.hypot(pt.x - x, pt.y - y);
      if (distance < best && distance < this.target) { best = distance; closest = pt; }
    }
    return closest;
  }
  draw(panel, selected, hover) {
    const frame = surface(this.canvas);
    if (!frame) return;
    const { ctx, w, h } = frame;
    const large = this.large, v2 = panel.version === "v2";
    const motion = panel.animate && !reduced.matches;
    const decay = Math.max(9, Math.round(12 * (panel.rate || 1)));
    const trail = (part) => motion && !large && part.last > 0
      ? Math.max(0, 1 - (panel.frame - part.last) / decay) : 0;
    const gap = w / 6;
    const top = large ? 23 : 15, bottom = h - (large ? 42 : 29);
    const mid = (top + bottom) / 2, span = bottom - top;
    const r = Math.max(1.8, Math.min(large ? 6.5 : 3.65, span / 25, gap / 12));
    this.target = large ? 23 : 13;
    this.coords.length = 0;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = (large && w > 470 ? "600 13px" : w < 310 ? "10px" : "11px") + " Segoe UI, system-ui, sans-serif";
    for (const [i, col] of panel.cols.entries()) {
      const x = (i + 0.5) * gap;
      ctx.fillStyle = selected?.group.col === i ? mint : faint;
      ctx.fillText(panel.headings[i], x, h - (large ? 6 : 7), gap - 3);
      const dy = Math.min(span / Math.max(1, col.length - 1), span * (col.length <= 3 ? .30 : .22));
      for (const [j, g] of col.entries()) {
        this.coords[g.id] = { group: g, x, y: mid + (j - (col.length - 1) * 0.5) * dy };
      }
    }
    // Connections with the same endpoints are one bundle. Draw skip links
    // behind adjacent layers, and incoming links of the selected group last.
    const selectedGroup = hover?.group ?? selected?.group;
    const passFor = (e) => {
      if (e.kind === "feedback") return 3;
      if (selectedGroup === e.to || selectedGroup === e.from) return 2;
      return e.on || trail(e) ? 1 : 0;
    };
    for (let pass = 0; pass < 4; pass++) {
      for (const e of panel.edges) {
        if (passFor(e) !== pass) continue;
        const a = this.coords[e.from.id], b = this.coords[e.to.id];
        const dx = b.x - a.x, long = Math.abs(e.from.col - e.to.col) > 1;
        const after = trail(e);
        if (!large && (dx === 0 || (long && !e.on && !after && pass !== 3))) continue;
        const color = pass === 3 ? blue : e.on || after ? (e.sign < 0 ? coral : mint) : "#516e8d";
        const focused = pass === 2;
        let alpha = e.on ? focused ? .96 : long ? .22 : .64 : focused ? .7 : long ? .10 : .43;
        if (!e.on && after) alpha = (long ? .05 : .11) + after * (long ? .18 : .42);
        if (e.kind === "filter" && !e.on) alpha *= .7;
        if (pass === 3) alpha = e.on ? .71 : .28;
        ctx.strokeStyle = color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = (large ? 1.2 : .96) * (focused ? 1.45 : e.on ? 1.12 : .88);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        if (pass === 3 && v2) {
          const base = bottom + (large ? 12 : 6) + (e.to.title === "Timers" ? 0 : -3);
          ctx.bezierCurveTo(a.x + gap * .4, a.y, a.x + gap * .35, base, a.x - 6, base);
          ctx.lineTo(b.x + 6, base);
          ctx.bezierCurveTo(b.x - gap * .33, base, b.x - gap * .33, b.y, b.x, b.y);
          ctx.setLineDash([3, 3]);
        } else if (dx === 0) {
          ctx.bezierCurveTo(a.x + gap * .23, a.y, b.x + gap * .23, b.y, b.x, b.y);
        } else {
          const bend = long ? -Math.sign(mid - (a.y + b.y) / 2 || 1) * span * .14 : 0;
          ctx.bezierCurveTo(a.x + dx * .42, a.y + bend, b.x - dx * .42, b.y + bend, b.x, b.y);
        }
        ctx.stroke();
        if (pass === 3) ctx.setLineDash([]);
        // Mark a change in the number of conducting connections. The
        // position follows that bundle's cubic path over subsequent frames.
        const t = (panel.frame - e.changed) / Math.max(5, decay * .62);
        if (motion && !long && dx > 0 && t > 0 && t < 1 && (e.on || after)) {
          const k = 1 - t;
          const sx = a.x + dx * (3 * k * k * t * .42 + 3 * k * t * t * .58 + t ** 3);
          const sy = a.y + (b.y - a.y) * (3 * k * t * t + t ** 3);
          ctx.globalAlpha = .92;
          circle(ctx, sx, sy, large ? 2.15 : 1.45, color);
        }
      }
    }
    ctx.globalAlpha = 1;
    for (const { group: g, x, y } of this.coords) {
      const isOut = g === panel.output.group;
      const ratio = Math.sqrt(g.count / g.members.length);
      const radius = r * (isOut ? 1.35 : 1);
      const color = isOut ? gold : g.col === 0 || g.title === "Next memory" ? blue : mint;
      if (g.count) {
        ctx.globalAlpha = .07 + .14 * ratio;
        circle(ctx, x, y, radius * 1.85, color);
        ctx.globalAlpha = 1;
        circle(ctx, x, y, radius, "#153544", color, large ? 1.35 : .9);
        circle(ctx, x, y, radius * (.44 + ratio * .56), color);
      } else {
        circle(ctx, x, y, radius, "#142436", isOut ? "#b79554" : "#54708c", large ? 1.4 : 1);
        const strength = trail(g);
        if (strength) {
          ctx.globalAlpha = strength * .58;
          circle(ctx, x, y, radius, color);
          ctx.globalAlpha = 1;
        }
      }
      if (selectedGroup === g || isOut)
        circle(ctx, x, y, radius + (large ? 3.3 : 2.6), null,
          selectedGroup === g ? white : g.count ? gold : "#655639", large ? 1.3 : .9);
    }
  }
}

// Show the actual sampled field, with a highlighted cell for each covered
// column. A paired filter can cover a second part of the route.
function coinMap(panel) {
  const snapshot = panel.choice;
  const image = snapshot?.image ?? panel.image;
  const canvas = $("field"), frame = surface(canvas);
  if (!frame || !image) return;
  const { ctx, w, h } = frame;
  const dx = w / 60, dy = h / 12, r = Math.min(dx, dy) * .38;
  const used = new Uint8Array(720);
  for (const [row, a, b] of snapshot?.intervals ?? []) used.fill(1, row * 60 + a, row * 60 + b);
  ctx.fillStyle = "#0d1f30";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 720; i++) {
    const x = (i % 60) * dx, y = Math.floor(i / 60) * dy;
    ctx.fillStyle = used[i] ? "#245b55" : i % 4 === 0 ? "#23384b" : "#172b3e";
    ctx.fillRect(x, y, dx - .7, dy - .7);
    const g = image[i] || image[i + 720], s = image[i + 1440];
    if (g || s) {
      circle(ctx, x + dx / 2, y + dy / 2, r, g ? gold : "#c5d5e8", used[i] ? "#fff" : null, .7);
    }
  }
  const label = snapshot?.gate === "scanAir" ? "Air" : "Ground";
  setText($("fieldTitle"), "Latest coin scan");
  setText($("fieldFrame"), snapshot ? label + " · " + n(snapshot.frame) : "Waiting");
  if (!snapshot) {
    $("fieldStats").replaceChildren();
    setText($("fieldNote"), "Gold and silver dots show the coin grid. The next scan will highlight the selected path.");
    return;
  }
  const { hits, weights, gains, needs, score, tested } = snapshot;
  const g = hits[0] + hits[1], s = hits[2];
  const reward = hits.reduce((a, c, i) => a + c * Math.floor(weights[i]) + (c >= needs[i] ? gains[i] : 0), 0);
  const gv = Math.floor(weights[0]), sv = Math.floor(weights[2]);
  const bonus = reward - g * gv - s * sv;
  const summary = [n(g) + " gold × " + gv, n(s) + " silver × " + sv, score == null ? "Recovery" : "+" + n(reward) + " pts"];
  stats(summary);
  const note = score == null ? "No movement won this scan. The clearance path is available."
    : score >= 100000 ? "A safe landing takes priority here. The network can choose the next jump after landing."
    : "Mint cells show which coins the chosen move could reach." +
      (bonus ? " The estimate includes " + n(bonus) + " bonus points for gold groups." : "");
  setText($("fieldNote"), n(tested) + " candidate " + (tested === 1 ? "move checked. " : "moves checked. ") + note);
  canvas.setAttribute("aria-label", "Last scanned coin grid, 60 by 12. Projected " + summary.join(", "));
}
function stats(fields) {
  const el = $("fieldStats");
  if (el.children.length !== fields.length) el.replaceChildren(...fields.map(() => document.createElement("span")));
  fields.forEach((text, i) => setText(el.children[i], text));
}
function tiles(panel) {
  const canvas = $("field"), frame = surface(canvas);
  if (!frame) return;
  const { ctx, w, h } = frame;
  const v = (key) => panel.values[panel.byName.get(key).id];
  const tile = w / 6;
  const labels = [];
  for (let i = 0; i < 6; i++) {
    const x = tile * i, roof = v("floor" + i), pole = v("pole" + i);
    ctx.fillStyle = "#15273b";
    ctx.fillRect(x + 1, 0, tile - 2, h);
    if (roof) {
      ctx.fillStyle = "#357b71";
      ctx.fillRect(x + 1, h * .77, tile - 2, h * .23);
      ctx.fillStyle = mint;
      ctx.fillRect(x + 1, h * .77, tile - 2, 2);
    }
    if (pole) {
      ctx.fillStyle = "#a6884e";
      ctx.fillRect(x + tile * .49, h * .2, 2, h * .8);
      circle(ctx, x + tile / 2, h * .2, 4.5, gold);
    }
    labels.push(roof ? "roof" : pole ? "anchor" : "gap");
  }
  const px = (200 - v("left") + 75) / 150 * tile;
  circle(ctx, px, Math.max(7, h * v("y") / 480 - 6), 5.2, white, blue);
  setText($("fieldTitle"), "Terrain input");
  setText($("fieldFrame"), "6 tile slots");
  stats(["x₀ " + n(v("left")), "y " + n(v("y")), "Δy " + n(v("dy")), n(v("v")) + " px/frame"]);
  setText($("fieldNote"), "Mint bars are roofs. Gold dots are anchors. The white dot marks Gogun. The v1 network reads 21 values and has no coin input or memory.");
  canvas.setAttribute("aria-label", "Terrain from left to right. " + labels.join(", "));
}

const option = (value, text) => new Option(text, String(value));
function signed(x) { return (x > 0 ? "+" : "") + n(x); }
function explain(u) {
  if (u.fn === "input") return "This value comes directly from the game or a one-hot encoding of its state.";
  if (u.fn === "pixel") return "A coin occupies this grid cell when its value is 1. Rows increase downwards and columns increase to the right.";
  if (u.fn === "memory") return "This is the value entering the network from the previous frame. Choose Next memory to see how the next frame is computed.";
  if (u.fn === "maxout") return "The highest-scoring legal filter selects an output vector. This signal is one coordinate of that vector, and is zero when this bank is idle.";
  return "";
}

export function circuit(openDialog) {
  const mini = new Diagram($("network"), false), wide = new Diagram($("wide"), true);
  const groupSelect = $("group"), signalSelect = $("neuron");
  let panel, selected, tableRows = [], hover, single = false, targets = [];
  const tip = $("tip");
  const scope = $("scope");

  function populateSignal(u) {
    const members = u.group.members, size = 128;
    const start = Math.floor(members.indexOf(u) / size) * size;
    const end = Math.min(members.length, start + size);
    const choices = members.slice(start, end).map((item) => option(item.id, item.name));
    if (start > 0) choices.unshift(option(members[start - 1].id, "‹ Earlier signals"));
    if (end < members.length) choices.push(option(members[end].id, "More signals ›"));
    signalSelect.replaceChildren(...choices);
    signalSelect.value = String(u.id);
    signalSelect.title = u.name + " · " + (members.indexOf(u) + 1) + " of " + n(members.length);
  }
  function pick(u) {
    selected = u;
    groupSelect.value = String(u.group.id);
    populateSignal(u);
    $("unitHint").hidden = !!u.links.length;
    $("weights").hidden = !u.links.length;
    setText($("unitHint"), explain(u));
    const body = $("weights").tBodies[0];
    body.replaceChildren();
    tableRows = u.links.map(([id, weight]) => {
      const source = panel.units[id], row = body.insertRow();
      const key = document.createElement("button");
      key.textContent = source.name;
      key.title = "Trace " + source.name;
      key.onclick = () => { pick(source); signalSelect.focus({ preventScroll: true }); };
      row.insertCell().append(key);
      const x = row.insertCell(), w = row.insertCell(), p = row.insertCell();
      w.textContent = signed(weight);
      w.title = String(weight);
      return { row, x, p, id, weight };
    });
    $("weights").parentElement.scrollTop = 0;
    detail();
  }
  function switchView(show) {
    single = show;
    hover = null;
    setTip(null);
    $("layersView").setAttribute("aria-pressed", String(!single));
    $("unitView").setAttribute("aria-pressed", String(single));
    $("legend").hidden = single;
    $("unitLegend").hidden = !single;
    setText($("hint"), single
      ? "Input × weight, plus bias. Select an input to trace its source."
      : "Each circle groups related signals. Select one to inspect its values.");
    detail();
  }
  function detail() {
    if (!panel || !selected || !scope.open) return;
    const u = selected, { sum, z, enabled, result } = panel.evaluate(u);
    const activation = { step: "Step", linear: "Linear", relu: "ReLU", memory: "Previous value",
      input: "Game input", pixel: "Coin cell", maxout: "Maxout" }[u.fn];
    const expression = n(sum) + (u.bias < 0 ? " − " : " + ") + n(Math.abs(u.bias));
    const description = !enabled ? "Gate off · " + u.gate
      : u.links.length ? activation + "(" + expression + ")" : activation;
    setText($("activation"), description);
    $("activation").title = u.links.length ? "Weighted sum " + sum + ", bias " + u.bias + ", total " + z : activation;
    setText($("activationResult"), "→ " + n(result));
    let range = 1;
    for (const { id, weight } of tableRows) range = Math.max(range, Math.abs(panel.values[id] * weight));
    for (const { row, x, p, id, weight } of tableRows) {
      const v = panel.values[id], product = v * weight;
      setText(x, n(v));
      setText(p, signed(product));
      const sign = product === 0 ? "" : product > 0 ? "positive" : "negative";
      if (row.dataset.sign !== sign) row.dataset.sign = sign;
      p.style.setProperty("--portion", Math.round(Math.abs(product) / range * 100) + "%");
    }
    setText($("scopeFrame"), $("action").textContent + " · Mouse " + $("button").textContent.toLowerCase() + " · Frame " + n(panel.frame));
    if (single) targets = drawUnit(wide.canvas, panel, u);
    else wide.draw(panel, u, hover);
    const tooltip = u.name + " = " + n(result) + ". " + description;
    wide.canvas.setAttribute("aria-label", single ? tooltip : "Network activity. Selected " + tooltip);
    if (hover) setTip(hover);
    if (panel.version === "v2") coinMap(panel);
    else tiles(panel);
  }
  let miniVisible = true;
  const visibility = new IntersectionObserver(([entry]) => {
    miniVisible = entry.isIntersecting;
    if (miniVisible && panel && !scope.open) mini.draw(panel);
  });
  visibility.observe(mini.canvas);
  function render() {
    if (!panel) return;
    if (miniVisible && !scope.open) mini.draw(panel);
    const { sum, result } = panel.evaluate(panel.output);
    setText($("tick"), "Frame " + n(panel.frame));
    setText($("sum"), n(sum));
    setText($("bias"), n(panel.output.bias));
    setText($("out"), n(result));
    $("out").classList.toggle("on", !!result);
    detail();
  }
  function open(group, show = false) {
    if (!panel) return;
    openDialog(scope);
    pick(group ? group.members[0] : panel.output);
    switchView(show);
  }
  function setTip(pt) {
    tip.hidden = !pt;
    if (!pt) return;
    const g = pt.group;
    setText(tip, g.title + " · " + n(g.count) + " / " + n(g.members.length) + " active");
    const safe = tip.offsetWidth / 2 + 5;
    tip.style.left = Math.max(safe, Math.min(pt.x, wide.canvas.clientWidth - safe)) + "px";
    tip.style.top = (pt.y < 40 ? pt.y + 42 : pt.y - 12) + "px";
  }
  $("inspect").onclick = () => open();
  $("mouseUnit").onclick = () => pick(panel.output);
  $("layersView").onclick = () => switchView(false);
  $("unitView").onclick = () => switchView(true);
  $("mouseMath").onclick = () => open(null, true);
  mini.canvas.onclick = (e) => open(mini.hit(e)?.group);
  wide.canvas.onclick = (e) => {
    if (single) {
      const t = targets.find((a) => e.offsetX >= a.x1 && e.offsetX <= a.x2 && e.offsetY >= a.y1 && e.offsetY <= a.y2);
      if (t) pick(t.unit);
      return;
    }
    const pt = wide.hit(e);
    if (pt) pick(pt.group.members.find((u) => panel.values[u.id]) ?? pt.group.members[0]);
    setTip(null);
  };
  wide.canvas.onpointermove = (e) => {
    if (e.pointerType !== "mouse" || single) return;
    hover = wide.hit(e);
    setTip(hover);
    detail();
  };
  wide.canvas.onpointerleave = () => { hover = null; setTip(null); detail(); };
  groupSelect.onchange = () => pick(panel.groups[+groupSelect.value].members[0]);
  signalSelect.onchange = () => pick(panel.units[+signalSelect.value]);
  scope.addEventListener("close", () => { hover = null; setTip(null); render(); });
  const resize = new ResizeObserver(() => render());
  for (const canvas of [mini.canvas, wide.canvas, $("field")]) resize.observe(canvas);
  return {
    connect(source) {
      panel = source;
      selected = null;
      $("inspect").disabled = !panel;
      $("mouseMath").disabled = !panel;
      if (!panel) {
        surface(mini.canvas);
        return;
      }
      const v2 = panel.version === "v2";
      const name = v2 ? "Coin collector" : "Stage clearer";
      setText($("strategy"), name + " · " + panel.version);
      setText($("scopeModel"), "AI " + panel.version + " · " + name);
      setText($("architecture"), v2
        ? "48 inputs + coin grid · " + n(panel.sparseCount) + " units · 2 filter banks · 7 memory cells"
        : "21 inputs · 249 → 107 → 12 → 5 → 2 · " + n(panel.weights) + " connections");
      $("loopLegend").hidden = !v2;
      groupSelect.replaceChildren(...panel.cols.map((col, i) => {
        const opt = document.createElement("optgroup");
        opt.label = panel.headings[i];
        opt.append(...col.map((g) => option(g.id, g.title + " (" + n(g.members.length) + ")")));
        return opt;
      }));
      render();
    },
    render,
    trace(key) {
      if (!panel?.byName.has(key)) return;
      openDialog(scope);
      pick(panel.byName.get(key));
      switchView(true);
    },
  };
}

// A second projection expands precisely one affine row. The diagram keeps
// every input when it fits, and explicitly totals any remaining products.
function drawUnit(canvas, panel, u) {
  const frame = surface(canvas);
  if (!frame) return [];
  const { ctx, w, h } = frame;
  const small = w < 520;
  const { enabled, z, result } = panel.evaluate(u);
  const targets = [];
  const write = (text, x, y, color, max, size = 13, align = "center", mono = false) => {
    ctx.font = "600 " + size + "px " + (mono ? "Consolas, monospace" : "Segoe UI, system-ui, sans-serif");
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, max);
  };
  const line = (x1, y1, x2, y2, color, amount = 1) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = amount;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.bezierCurveTo(x1 + (x2 - x1) * .44, y1, x2 - (x2 - x1) * .44, y2, x2, y2);
    ctx.stroke();
  };
  const mid = h * .51;
  if (!u.links.length) {
    const grid = u.fn === "maxout";
    const type = grid ? (u.gate === "scan" ? "Ground bank" : "Air bank")
      : u.fn === "pixel" ? "Coin grid" : u.fn === "memory" ? "Previous tick" : "Game state";
    const bank = panel.banks.find((l) => l.gate === u.gate);
    const description = grid ? n(bank.count) + " rows" : "Input";
    write(type, w * .24, mid - 11, mint, w * .38, small ? 14 : 18);
    write(description, w * .24, mid + 13, faint, w * .38);
    line(w * .44, mid, w * .69, mid, result ? mint : faint, 1.5);
    write(!enabled ? "Idle" : grid ? "Max" : "Read", w * .56, mid - 13, faint, w * .22, 12);
    const radius = Math.min(w * .10, 38);
    circle(ctx, w * .78, mid, radius, "#163246", result ? mint : faint, 2);
    write(n(result), w * .78, mid, white, radius * 1.65, 20, "center", true);
    write(u.name, w * .78, mid + radius + 16, white, w * .37, small ? 11 : 13);
    return targets;
  }
  let rows = u.links.map(([id, weight]) => {
    const source = panel.units[id], value = panel.values[id];
    return { source, label: source.name, math: n(value) + " × " + signed(weight), product: value * weight };
  });
  if (rows.length > 6) {
    const tail = rows.slice(5);
    const product = tail.reduce((s, r) => s + r.product, 0);
    rows = rows.slice(0, 5);
    rows.push({ label: "+" + tail.length + " more", math: "Σ " + n(product), product });
  }
  rows.push({ label: "Bias", math: signed(u.bias), product: u.bias });
  const mx = w * .645, ox = w * .885;
  const start = small ? 8 : 20, stop = w * (small ? .48 : .395);
  const dy = Math.min(39, (h - 14) / rows.length);
  const rh = Math.min(32, dy - 4);
  const radius = Math.min(h * .155, w * .078, 34);
  const outColor = enabled && result ? gold : faint;
  line(mx, mid, ox, mid, outColor, 2);
  for (const [index, row] of rows.entries()) {
    const y = mid + dy * (index - (rows.length - 1) * .5);
    const c = !row.product ? faint : row.product > 0 ? mint : coral;
    line(stop, y, mx, mid, row.product ? c : "#30475f", row.product ? 1.8 : 1.2);
    ctx.fillStyle = row.product ? (row.product > 0 ? "#143733" : "#38272a") : "#14243a";
    ctx.beginPath();
    ctx.roundRect(start, y - rh / 2, stop - start, rh, 6);
    ctx.fill();
    const width = stop - start, pad = small ? 5 : 10;
    write(row.label, start + pad, y, white, width * .51 - pad, small ? 10.5 : 13, "left");
    write(row.math, stop - pad, y, c, width * .48 - pad, small ? 11 : 14, "right", true);
    if (!small) write(signed(row.product), stop + 10, y - 7, c, w * .13, 11, "left", true);
    if (row.source) targets.push({ x1: start, x2: stop, y1: y - dy / 2, y2: y + dy / 2, unit: row.source });
  }
  circle(ctx, mx, mid, radius, "#13283b", enabled ? z >= 0 ? mint : coral : faint, 1.5);
  circle(ctx, ox, mid, radius, result ? "#46351c" : "#14243a", outColor, 2);
  write(n(z), mx, mid, white, radius * 1.72, small ? 14 : 18, "center", true);
  write(n(result), ox, mid, result ? gold : white, radius * 1.72, small ? 17 : 22, "center", true);
  write("Sum", mx, mid - radius - 14, faint, w * .16, small ? 11 : 13);
  write(enabled ? { step: "Step", linear: "Linear", relu: "ReLU" }[u.fn] : "Gate off",
    ox, mid - radius - 14, faint, w * .19, small ? 11 : 13);
  write(u.name, ox, mid + radius + 15, white, w * .217, small ? 11 : 13);
  return targets;
}
