// Display-only localization for the supplied edition of Gogun. Keep the parent
// clip IDs, button hit areas and timeline actions. No gameplay writes here.
import { inflateSync, deflateSync } from "node:zlib";
import { Label, gradient, bitmap, measure, tag, dword } from "./vector.mjs";
import { wordmark } from "./wordmark.mjs";

function button(str, width) {
  const p = new Label();
  const size = width < 50 ? 17 : 19;
  const type = (base, ink, stroke) =>
    p.text(str, -1.5, base, size, width, ink, 0.21, stroke);
  type(7.7, "ffe681", [0.8, "ffec9eaa"]);
  type(6.3, gradient(-8, 15, "883f08", "471907", "873e09"), [0.7, "471b07"]);
  return p;
}
function paw(help) {
  const p = new Label(help ? 87.5 : 86.5, help ? 82 : 81);
  const x = help ? 87.5 : 86.5, y = help ? 82 : 80.5;
  // Keep the chiselled figures and inset. Blend the face of the stone
  // between the toe pads and the counter, then cut the lettering into it.
  p.box(x-35, y-9.5, 70, 19, 4, gradient(y-9.5, 19,
    "708c99", "7f9fac", "839faa", "7795a0"));
  const label = help ? "HOW TO PLAY" : "BEST SCORE";
  const width = help ? 86 : 82;
  p.text(label, x-0.9, y+6.4, 15, width, "abd0d8", 0.14, [0.45,"acd0db"]);
  p.text(label, x-0.9, y+5.1, 15, width, gradient(y-6,11,"0d2b37","1a4254","325b69"), 0.14);
  return p;
}
const cyan = (str) => [str, "67f6ee"];
const white = (str) => [str, "fffefe"];
function tutorial(w, height, lines, portrait = false) {
  const p = new Label();
  const pitch = height / lines.length;
  for (const [i, line] of lines.entries()) {
    const face = !i && portrait;
    const runs = line.map((v) => typeof v === "string" ? [v,"ffda3e"] : v);
    const str = runs.map(([s]) => s).join("");
    const size = Math.min(pitch-3, 19.5), y = pitch*(i+0.5) + size*0.33;
    const advance = measure(str);
    const width = Math.min(w-(face ? 55 : 5), advance*size);
    const center = (w+(face ? 31 : 0))/2;
    let x = center-width/2;
    if (face) p.box(x-32,y-20,29,28,6,bitmap(344,x-112,y-22));
    p.text(str, center, y+1, size, width, "051529", 0, [5.8,"07152ae6"]);
    for (const [text, color] of runs) {
      const span = width*measure(text)/advance;
      p.text(text, x+span/2, y, size, span, color);
      x += span;
    }
  }
  return p;
}
function studio(p, x, y, scale) {
  for (const [str, dx, width, inks] of [
    ["Hangame", -19, 55, ["fcffab","e7e900","b4b000"]],
    ["Flash", 28, 34, ["fff499","ffcb24","f0800c"]],
  ]) {
    const center = x+dx*scale;
    p.text(str, center, y+0.8, 15*scale, width*scale, "4c240a", 0.12, [3*scale,"331908b0"]);
    p.text(str, center, y, 15*scale, width*scale, gradient(y-11*scale, 12*scale, ...inks),
      0.12, [0.5*scale,"fff19488"]);
  }
}
function creditLine(p, paper) {
  // The fine-print copyright and its divider belong to the original scene.
  const x = paper ? 288 : 285, y = paper ? 466 : 444;
  if (paper) {
    p.path(gradient(451, 20, "f7efca", "f5e9b9", "e9c88f"), [
      ["M",220,459], ["Q",220,450,231,450], ["L",277,450], ["Q",291,451,291,459],
      ["L",289,466], ["L",268,467], ["L",262,472], ["L",228,471], ["Z"],
    ]);
  } else p.box(x-68, y-14.5, 70, 20, 7, bitmap(383, 20, 24));
  studio(p, x-45, y, 1);
}
function title() {
  const p = new Label(320, 240);
  p.box(253, 94, 54, 24, 9, gradient(94, 24, "112732", "132e39"));
  p.text("Meow!", 279, 109, 14.8, 50, "a7c7cd", 0.06, undefined, 0.025);

  // The JPEG includes the old lettering. Follow its silhouette and leave
  // the moon, clouds, roofs and character on the original background layer.
  const sky = gradient(148, 178, "093245", "0a3649", "0b3e4f", "0c4252",
    "0c4655", "0c4d58", "0f565b", "125a5a", "19615c");
  p.path(sky, [
    ["M",357,149], ["Q",427,144,477,149], ["L",477,158],
    ["L",557,158], ["L",556,197], ["Q",587,193,596,211],
    ["L",601,253], ["Q",624,258,620,281], ["L",576,291],
    ["L",565,326], ["Q",493,328,398,324], ["L",385,318],
    ["L",345,313], ["Q",296,312,300,286], ["L",327,269],
    ["L",326,263], ["Q",298,258,301,242], ["Q",315,218,361,220],
    ["L",367,208], ["L",372,197], ["Q",356,182,357,149], ["Z"],
  ]);
  for (const [str, cx, base, size, width, slope] of [
    ["Go!", 393, 179, 32, 47, -0.06],
    ["Go!", 442, 179, 28, 40, 0.035],
    ["Gogun!", 503, 178, 21, 69, -0.04],
  ]) {
    const ink = gradient(base-size*0.72, size*0.72, "179e9a", "92cd58", "f8df2d");
    p.text(str, cx-1, base+2.5, size, width, "0a1830", 0.23, [2.6, "07192f6b"], slope);
    p.text(str, cx-1, base, size, width, ink, 0.23, undefined, slope);
  }
  // Teardrop quotes around the chant.
  for (const [x, y, s] of [[357,153,1], [366,152,1], [547,166,-0.72], [553,165,-0.72]]) {
    p.path("209f99", [
      ["M",x,y], ["Q",x-9*s,y+7*s,x-5*s,y+10*s], ["Q",x+s,y+13*s,x+s,y+7*s],
      ["L",x-s,y+5*s], ["Z"],
    ], [1,"0a3147"]);
  }
  wordmark(p, 305, 185);
  creditLine(p, false);
  return p;
}
function ending() {
  const p = new Label(320, 240);
  // Keep the paper, its pin and the perspective on the tiny machine notice.
  p.path(gradient(226,45,"ffdfa7","f3d19e","c39766"), [
    ["M",345,236], ["L",353,231], ["Q",358,234,363,226],
    ["L",369,222], ["L",371,259], ["L",348,273], ["Z"],
  ]);
  for (const [str, y, size] of [["LUCKY",244,6.5], ["777",256,11]])
    p.text(str, 358, y, size, 20, "825328", 0, undefined, -0.54);

  // Use the same fish texture as the original game buttons, underneath the
  // translated print. Its silhouette and shadow are part of the illustration.
  p.box(478,124,42,19,4,bitmap(205,463,108,0.78));
  p.text("CREDITS", 499, 138.8, 14, 52, "ffe897", 0.18, [0.6,"ffcc5e"]);
  p.text("CREDITS", 499, 137.4, 14, 52, "632a08", 0.18, [0.55,"5b2007"]);
  const paper = ["f9f0dc","fffcf4","fff9f0","fdfbf5","fdf7ef","f8f0e4","fef6df","f7edc8"];
  // Feather the replacement ink area into the existing parchment and
  // preserve the fish shadow at the top and the stone ear at the bottom.
  for (const spread of [10, 7, 4, 2, 0]) {
    const edging = paper.map((c) => c + (spread ? "47" : "ff"));
    p.path(gradient(157,250,...edging), [
      ["M",450-spread,182], ["Q",450-spread,160,473,160],
      ["L",526,160], ["Q",550+spread,160,550+spread,182],
      ["L",555+spread,378], ["L",548,385], ["L",545,398],
      ["Q",545,406,530,406], ["L",473,406], ["Q",450-spread,405,450-spread,381], ["Z"],
    ]);
  }
  for (const [role, names, y] of [
    ["DESIGN", ["Ryu Jae-gyu"], 174],
    ["ART", ["Cha Yong-jun", "Jeong Hyeok-jun"], 206],
    ["PROGRAMMING", ["Park Jang-hui"], 254],
    ["SOUND", ["Kim Jong-ri", "Kim Byeong-ju"], 287],
  ]) {
    p.text(role, 499, y, 11.7, 120, "63432b");
    for (const [i, name] of names.entries()) {
      const base = y+15+i*14;
      p.text(name, 499, base+1, 13.6, 135, "fffefa", 0, [1.3,"fffef6"]);
      p.text(name, 499, base, 13.6, 135, "9d6340");
    }
  }
  p.text("Go! Go! Gogun!", 499, 338, 11, 88, gradient(330, 8, "176965", "8d7415"), 0.20);
  wordmark(p, 449, 343, 0.33);
  studio(p, 498, 399, 0.74);
  creditLine(p, true);
  return p;
}

// IDs identify the one-frame containers, not the JPEG or bitmap IDs.
// true retains the original scenery below the English interface.
function labels() {
  return new Map([
    [190, [button("HELP", 44)]],
    [193, [button("RANK", 45)]],
    [196, [button("RETRY", 56)]],
    [343, [ending(), true]],
    [346, [tutorial(362, 60, [
      ["Can ", cyan("Gogun"), " reach the slot machine?"],
      [cyan("His fate is in "), white("your hands!")],
    ], true)]],
    [349, [tutorial(224, 52, [
      ["Gogun lands ", cyan("on his own!")],
      ["Get ready to jump again!"],
    ])]],
    [352, [tutorial(342, 60, [
      [cyan("Hold"), " the mouse button to ", white("climb.")],
      [cyan("Release"), " to let the rope out."],
      ["Swing across the gap!"],
    ])]],
    [355, [tutorial(318, 62, [
      ["That plunger is a ", cyan("grappling hook!")],
      [cyan("Click again"), " in midair"],
      ["to swing from a tower!"],
    ])]],
    [358, [tutorial(290, 55, [
      ["Nice jump!"],
      [cyan("Click again"), " in ", white("midair!")],
    ])]],
    [361, [tutorial(379, 66, [
      ["All you need is ", cyan("one button!")],
      ["Swing over gaps like a hero."],
      [cyan("Left-click"), " to ", white("jump!")],
    ])]],
    [364, [button("PLAY", 52)]],
    [373, [paw(true), true]],
    [376, [paw(false), true]],
    [379, [button("HELP", 52)]],
    [382, [button("START", 55)]],
    [385, [title(), true]],
  ]);
}
const messages = [
  ["테스트(맵) 적용", "Map test enabled"],
  ["테스트(아이템) 적용", "Item test enabled"],
  ["엔딩", "Ending"], ["게임오버", "Game over"],
  ["[플래시=>서버]", "[Flash to server]"], ["카운터", "Counter"],
];

export function englishGame(source) {
  if (source.toString("ascii", 0, 3) !== "CWS" || source[3] !== 8)
    throw Error("Expected the compressed Flash 8 edition");
  const body = inflateSync(source.subarray(8));
  const clips = labels();
  // Keep AVM1 bytecode offsets fixed when translating the six trace strings.
  for (const [original, english] of messages) {
    const old = Buffer.from(original + "\0"), at = body.indexOf(old);
    if (at < 0 || english.length >= old.length || body.indexOf(old, at + 1) !== -1)
      throw Error("Unexpected message in the supplied edition");
    body.write(english.padEnd(old.length - 1), at, "ascii");
  }
  let i = Math.ceil((5 + (body[0] >> 3) * 4) / 8) + 4, next = 600;
  const parts = [body.subarray(0, i)];
  while (i < body.length) {
    const begin = i, header = body.readUInt16LE(i);
    i += 2;
    let size = header & 63;
    if (size === 63) {
      size = body.readUInt32LE(i);
      i += 4;
    }
    const data = body.subarray(i, i + size);
    i += size;
    const id = header >> 6 === 39 ? data.readUInt16LE() : -1;
    if (!clips.has(id)) {
      parts.push(body.subarray(begin, i));
      continue;
    }
    if (data.length !== 22 || data.readUInt16LE(2) !== 1 || data.readUInt16LE(18) !== 64)
      throw Error("Unexpected symbol layout " + id);
    const [label, keepArt] = clips.get(id);
    const { definitions, children } = label.assemble(next);
    next += definitions.length;
    parts.push(...definitions, tag(39, Buffer.concat([
      data.subarray(0, keepArt ? 18 : 10), ...children, data.subarray(18),
    ])));
    clips.delete(id);
  }
  if (clips.size) throw Error("Missing symbols in source file");
  const output = Buffer.concat(parts);
  return Buffer.concat([source.subarray(0, 4), dword(output.length + 8), deflateSync(output)]);
}
