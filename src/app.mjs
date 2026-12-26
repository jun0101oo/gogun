import { tally } from "./tally.mjs";

const $ = (id) => document.getElementById(id);
const q = (s) => document.querySelector(s);
const number = new Intl.NumberFormat("en-US");
const maxBlocks = [50, 100, 150, 200, 250, 300];
const actions = { run: "Run", jump: "Jump", shoot: "Shoot", rope: "Swing", spin: "Spin" };
const names = { user: "User Play", v1: "AI Play v1", v2: "AI Play v2" };
const params = new URLSearchParams(location.search);
const initial = Object.hasOwn(names, params.get("mode")) ? params.get("mode") : "user";
const rates = Array.from($("rate").options, (o) => Number(o.value));
let rate = rates.includes(Number(params.get("rate"))) ? Number(params.get("rate")) : 1;
let aiRate = rate, userRate = initial === "user" ? rate : 1;
let muted = true, game, pending = false, resumeAfterDialog = false;
const paint = window.requestAnimationFrame.bind(window);
// User Play does not need either the evaluator or the graph inspector.
let view;
async function prepareAI(mode) {
  const [{ loadModel }, { circuit }] = await Promise.all([import("./model.mjs"), import("./circuit.mjs")]);
  view ??= circuit(openDialog);
  return loadModel(mode);
}
const put = (el, value) => {
  const text = String(value);
  if (el.textContent !== text) el.textContent = text;
};

// Scale only elapsed movie time. Every input still goes through a Flash
// tick. A step uses short clock increments until the first tick is observed.
let lastTime, movieTime;
window.requestAnimationFrame = (callback) => paint((time) => {
  if (lastTime == null) movieTime ??= time;
  else if (time > lastTime) {
    const delta = game?.stepping ? 1000 / 120 : game?.paused ? 0 : Math.min(100, time - lastTime) * rate;
    movieTime += delta;
  }
  lastTime = time;
  callback(movieTime);
});

function updateURL(mode) {
  const url = new URL(location.href);
  url.searchParams.set("mode", mode);
  url.searchParams.set("rate", rate);
  history.replaceState(null, "", url);
}
function status(text, state = "") {
  put($("status"), text);
  if ($("status").dataset.state !== state) $("status").dataset.state = state;
}
function icon(id, name, text) {
  const use = $(id).querySelector("use"), href = "#i-" + name;
  if (use.getAttribute("href") !== href) use.setAttribute("href", href);
  if (text) put($(id).querySelector("span"), text);
}
function schedule() {
  if (pending) return;
  pending = true;
  paint(() => { pending = false; render(); });
}
function render() {
  const g = game;
  if (!g) return;
  const [frame, move, level, count, , speed, , , , , , score] = g.raw;
  const title = frame === 1, help = frame === 11, playing = frame === 21;
  const ready = g.human && (title || help);
  const running = playing && !g.ended && !g.paused && !g.stepping;
  // Keep repeated ticks off the controls' attribute and layout paths.
  const controls = [g.error, g.ended, g.paused, g.stepping, g.loaded, frame,
    speed === 0, g.rankVisible, !!g.model].join("|");
  if (controls !== g.controls) {
    g.controls = controls;
    renderControls(g, ready, running, title, help, playing, speed);
  }
  const stage = ready ? 0 : level ?? 0;
  const progress = ready ? 0 : stage >= 6 ? 100 : (100 * (stage + (count ?? 0) / maxBlocks[stage])) / 6;
  if (progress !== g.progress) {
    g.progress = progress;
    $("progress").value = Number.isFinite(progress) ? progress : 0;
  }
  put($("stage"), Math.min(6, stage + 1));
  put($("score"), number.format(ready ? 0 : score ?? 0));
  put($("total"), number.format(g.picked.gold + g.picked.silver));
  for (const key of ["gold", "silver", "bonuses"]) put($(key), number.format(g.picked[key]));
  put($("speed"), ready ? 0 : speed ?? 0);
  put($("action"), g.ended === "clear" ? "Finished" : g.ended ? "Fell" :
    ready ? help ? "Tutorial" : "Ready" : actions[move] ?? "—");
  if (g.lastButton !== g.down) {
    g.lastButton = g.down;
    put(q("#button span"), g.down ? "Down" : "Up");
    $("button").dataset.down = String(!!g.down);
  }
  if (g.model) {
    const panel = g.model.snapshot();
    panel.animate = !g.paused && !g.ended;
    panel.rate = rate;
    view.render();
  }
}
function renderControls(g, ready, running, title, help, playing, speed) {
  if (g.error) status("Load failed", "error");
  else if (g.ended === "clear") status("All clear", "clear");
  else if (g.ended) status("Game over", "error");
  else if (g.paused) status("Paused", "paused");
  else if (playing) status(speed === 0 ? "Finishing" : "Playing");
  else if (ready) status(help ? "Tutorial" : "Ready");
  else status(g.loaded ? "Starting" : "Loading", "loading");
  $("loading").hidden = g.loaded && !g.error;
  $("playfield").hidden = !(g.human && running);
  $("game").classList.toggle("interactive", g.human && !g.paused && (title || help || g.ended === "fall"));
  $("ranking").hidden = !(g.human && g.rankVisible && g.ended === "fall");
  $("pause").disabled = !g.error && (!g.loaded || g.stepping || (!ready && !playing && !g.ended));
  $("pause").setAttribute("aria-pressed", String(g.paused));
  const canStart = ready || (g.human && !g.loaded);
  const playIcon = g.error || canStart || g.ended || g.paused;
  icon("pause", playIcon ? "play" : "pause",
    g.error ? "Retry" : g.ended ? "Play again" : canStart ? "Start" : g.paused ? "Resume" : "Pause");
  const secondary = g.ended ? "Scores" : "Restart";
  icon("restart", g.ended ? "trophy" : "restart", secondary);
  $("restart").setAttribute("aria-label", secondary);
  $("restart").title = g.ended ? "Personal bests" : secondary;
  $("step").hidden = !g.paused || !playing || g.human || !!g.ended;
  $("step").disabled = g.stepping;
  $("freeze").disabled = !!g.ended || !playing || g.stepping;
  $("advance").disabled = !!g.ended || !playing || g.stepping;
  icon("freeze", g.paused ? "play" : "pause", g.paused ? "Resume" : "Pause");
  $("freeze").setAttribute("aria-label", g.paused ? "Resume" : "Pause");
  $("inspect").disabled = !g.model || !g.loaded;
  $("traceRoof").hidden = !g.model || !g.loaded;
}

// A start signal clicks the real Flash button. Gameplay uses the separate
// AVM1 mouse broadcaster in bridge.mjs so inputs can land between paints.
function clickStart(g) {
  if (game !== g || !g.player || g.paused) return;
  // The help clip's Flash button only accepts native pointer interaction.
  // The external Start control and Space go through a fresh title instead.
  if (g.raw[0] === 11 && g.human) return launch("user", true);
  const canvas = g.player.shadowRoot?.querySelector("canvas");
  if (!canvas) return;
  const box = canvas.getBoundingClientRect();
  const [x, y] = [415, 370];
  for (const type of ["pointermove", "pointerdown", "pointerup"]) {
    canvas.dispatchEvent(new PointerEvent(type, {
      bubbles: true, composed: true, cancelable: true, view: window,
      clientX: box.left + box.width * x / 640, clientY: box.top + box.height * y / 480,
      pointerType: "mouse", pointerId: 1, isPrimary: true, button: 0, buttons: +(type === "pointerdown"),
    }));
  }
}
// Freezing the movie clock keeps the exact frame visible and allows stepping
// without suspending and resuming a Web Audio context on every single tick.
function pause(value) {
  const g = game;
  if (!g?.player || g.ended || g.stepping || !g.loaded || value === g.paused) return;
  g.paused = value;
  if (value) releaseAll();
  volume();
  render();
}
function step() {
  const g = game;
  if (!g?.player || g.human || g.ended || g.stepping || g.raw[0] !== 21) return;
  if (!g.paused) pause(true);
  g.stepping = true;
  render();
}
function openDialog(el) {
  if (el.open) return;
  resumeAfterDialog = el !== $("scope") && game.loaded && !game.paused && !game.ended;
  if (resumeAfterDialog) pause(true);
  el.showModal();
  el.querySelector(".dialog-content").scrollTop = 0;
}
for (const el of document.querySelectorAll("dialog")) {
  el.querySelector(".close").onclick = () => el.close();
  el.addEventListener("click", (e) => {
    if (e.target !== el) return;
    const r = el.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) el.close();
  });
  el.addEventListener("close", () => {
    if (resumeAfterDialog) pause(false);
    resumeAfterDialog = false;
  });
}
$("guide").onclick = () => openDialog($("about"));
$("traceRoof").onclick = () => {
  resumeAfterDialog = false;
  $("about").close();
  view.trace("R0.pastHeel1");
};
const exampleBits = Array.from(document.querySelectorAll("#exampleBits button"));
function demo() {
  const x = exampleBits.map((b) => +(b.getAttribute("aria-pressed") === "true"));
  const z = x.reduce((a, b) => a + b, -1.5);
  put($("exampleMath"), x.join(" + ") + " − 1.5 = " + String(z).replace("-", "−"));
  put($("exampleOut"), z >= 0 ? "1 · Mouse down" : "0 · Mouse up");
}
for (const bit of exampleBits) bit.onclick = () => {
  bit.setAttribute("aria-pressed", String(bit.getAttribute("aria-pressed") !== "true"));
  demo();
};
demo();

// Local scores are presentation data only. The original online rank service
// is unavailable, so its fish button opens per-mode bests in this browser.
const scores = {};
for (const key in names) {
  try { scores[key] = JSON.parse(localStorage.getItem("gogun.best." + key)); } catch {}
}
function record(g) {
  const [,, level,,,,,,,,, score] = g.raw;
  if (score == null || (scores[g.mode]?.score ?? -1) >= score) return;
  const item = { score, coins: g.picked.gold + g.picked.silver, stage: Math.min(level + 1, 6) };
  scores[g.mode] = item;
  try { localStorage.setItem("gogun.best." + g.mode, JSON.stringify(item)); } catch {}
}
function showScores() {
  $("bests").replaceChildren();
  for (const key in names) {
    const row = $("bests").insertRow(), s = scores[key];
    row.insertCell().textContent = names[key];
    for (const stat of ["stage", "coins", "score"])
      row.insertCell().textContent = Number.isFinite(s?.[stat]) ? number.format(s[stat]) : "—";
  }
  openDialog($("records"));
}
$("ranking").onclick = showScores;

// Buffer both edges of even a very short tap. Only human mode consumes this
// queue. Keeping keyboard and pointer sources separate avoids sticky presses.
const held = new Set(), edges = [];
function press(key) {
  if (held.has(key)) return;
  if (!held.size) edges.push(1);
  held.add(key);
}
function release(key) {
  if (held.delete(key) && !held.size) edges.push(0);
}
function releaseAll() {
  held.clear();
  edges.length = 0;
  if (game?.human && game.down) edges.push(0);
}
$("playfield").onpointerdown = (e) => {
  if (e.button !== 0 || !e.isPrimary) return;
  e.preventDefault();
  $("playfield").setPointerCapture(e.pointerId);
  press(e.pointerId);
};
for (const event of ["pointerup", "lostpointercapture", "pointercancel"]) {
  $("playfield").addEventListener(event, (e) => release(e.pointerId));
}
window.addEventListener("blur", releaseAll);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && game?.raw[0] === 21) pause(true);
  lastTime = undefined;
});
window.addEventListener("keydown", (e) => {
  const g = game;
  if (e.code !== "Space" || !g?.human || q("dialog[open]") || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target.closest("select,button:not(#playfield)") && !e.target.matches("[data-play=user]")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat || !g.loaded) return;
  if (g.ended) launch(g.mode, true);
  else if (g.paused) pause(false);
  else if ([1, 11].includes(g.raw[0])) clickStart(g);
  else if (g.raw[0] === 21) press("space");
}, true);
window.addEventListener("keyup", (e) => {
  if (e.code !== "Space" || !held.has("space")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  release("space");
}, true);

$("pause").onclick = () => {
  if (game.error) launch(game.mode);
  else if (game.ended) launch(game.mode, true);
  else if (game.human && [1, 11].includes(game.raw[0])) clickStart(game);
  else pause(!game.paused);
  if (game.human) $("pause").blur();
};
$("restart").onclick = () => {
  if (game.ended) return showScores();
  const auto = game.human && game.raw[0] === 21;
  launch(game.mode, auto);
  $("restart").blur();
};
$("step").onclick = $("advance").onclick = step;
$("freeze").onclick = () => pause(!game.paused);
$("rate").onchange = () => {
  rate = Number($("rate").value);
  if (game.human) userRate = rate;
  else aiRate = rate;
  updateURL(game.mode);
  $("rate").blur();
};
function volume() {
  if (game?.player) game.player.volume = muted || game.paused ? 0 : .55;
  icon("mute", muted ? "mute" : "volume");
  $("mute").title = muted ? "Unmute" : "Mute";
  $("mute").setAttribute("aria-pressed", String(muted));
}
$("mute").onclick = () => {
  muted = !muted;
  volume();
  if (!muted) game.player?.shadowRoot.getElementById("container")?.click();
  $("mute").blur();
};

function tick(g, raw) {
  if (g !== game) return 0;
  const frame = raw[0];
  if (!frame) return 0;
  if (g.ended && frame === 21 && raw[10] && g.human) {
    g.ended = "";
    g.rankVisible = false;
    g.count = tally();
    releaseAll();
  }
  if (g.ended && frame === 11 && g.human) {
    g.ended = "";
    g.rankVisible = false;
    g.count = tally();
    releaseAll();
  }
  if (g.ended) return 0;
  g.raw = raw;
  g.loaded = true;
  g.picked = g.count(raw);
  let start = 0, down = 0;
  if (g.model) [start, down] = g.model.predict(raw);
  else if (frame === 21 && raw[10]) down = edges.length ? edges.shift() : g.down;
  else if (frame === 1 && g.autoStart) { start = 1; g.autoStart = false; }
  if (start && !g.start) queueMicrotask(() => clickStart(g));
  g.start = start;
  g.down = down;
  if (frame === 40) g.ended = "clear";
  if (frame === 21 && !raw[10] && raw[5] > 0) g.ended = "fall";
  if (g.ended) {
    record(g);
    releaseAll();
    if (g.ended === "fall" && g.human) setTimeout(() => {
      if (g === game && g.ended === "fall") { g.rankVisible = true; schedule(); }
    }, 680 / rate);
  }
  window.dispatchEvent(new CustomEvent("gogun:frame", { detail: [...raw, start, down, g.model?.state() ?? []] }));
  if (g.stepping) {
    g.stepping = false;
    if (g.ended) {
      g.paused = false;
      queueMicrotask(volume);
    }
  }
  if ($("about").open && !g.paused && !g.ended) {
    resumeAfterDialog = true;
    queueMicrotask(() => pause(true));
  }
  schedule();
  return down;
}

for (const el of document.querySelectorAll("[data-play]")) el.onclick = () => {
  if (el.dataset.play !== game.mode) {
    launch(el.dataset.play);
    updateURL(el.dataset.play);
  }
};
async function launch(mode, autoStart = false) {
  const old = game;
  const g = game = {
    mode, human: mode === "user", raw: [], picked: { gold: 0, silver: 0, bonuses: 0 },
    down: 0, start: 0, paused: false, stepping: false, loaded: false, autoStart, count: tally(),
  };
  window.gogunTick = () => 0;
  old?.player?.remove();
  releaseAll();
  rate = g.human ? userRate : aiRate;
  $("rate").value = String(rate);
  document.body.dataset.mode = mode;
  for (const el of document.querySelectorAll("[data-play]"))
    el.setAttribute("aria-pressed", String(el.dataset.play === mode));
  $("model").hidden = g.human;
  $("manual").hidden = !g.human;
  if (!g.human) {
    put($("strategy"), mode === "v2" ? "Coin collector · v2" : "Stage clearer · v1");
    put($("tick"), "Frame 0");
    put($("sum"), 0);
    put($("bias"), "—");
    put($("out"), 0);
    $("out").classList.remove("on");
  }
  put($("loadText"), "Loading Gogun…");
  view?.connect(null);
  render();
  try {
    // Fetch the model in parallel with Ruffle. The bridge waits at the
    // title until the first complete observation can reach the model.
    const modelReady = g.human ? null : prepareAI(mode);
    const player = g.player = window.RufflePlayer.newest().createPlayer();
    $("game").append(player);
    player.volume = 0;
    const movieReady = player.ruffle().load({
      url: new URL("bridge.swf", document.baseURI).href,
      allowScriptAccess: true, openUrlMode: "deny", autoplay: "on",
      unmuteOverlay: "hidden", splashScreen: false, forceScale: true,
      scale: "showAll", contextMenu: "off", logLevel: "error",
    });
    const [model] = await Promise.all([modelReady, movieReady]);
    if (g !== game) return;
    g.model = model;
    model?.reset();
    view?.connect(model?.panel);
    window.gogunTick = (...raw) => tick(g, raw);
    volume();
  } catch (error) {
    if (g !== game) return;
    g.player?.remove();
    g.player = null;
    console.error(error);
    g.error = true;
    put($("loadText"), "Unable to load Gogun. Try Restart.");
    render();
  }
}
launch(initial);
