// Build a one-frame AVM1 movie. Gogun runs on its own level, _level1.
// The wrapper reads public display properties once per tick. Its only
// outputs to the game are mouse messages through Flash's Mouse broadcaster.
import { Buffer } from "node:buffer";

const bytes = (...parts) =>
  Buffer.concat(parts.flat(Infinity).map((p) => (Buffer.isBuffer(p) ? p : Buffer.from([p]))));
const u16 = (n) => bytes(n, n >> 8);
const u32 = (n) => bytes(u16(n), u16(n >> 16));
const str = (s) => Buffer.from(s + "\0", "utf8");
const op = (id, body) => bytes(id, u16(body.length), body);
const push = (x) => op(0x96, typeof x === "string" ? bytes(0, str(x)) : bytes(7, u32(x)));
const read = (path) => {
  const [first, ...keys] = path.split(".");
  return bytes(
    push(first),
    0x1c,
    keys.map((key) => bytes(push(key), 0x4e)),
  );
};
const call = (obj, name, ...args) =>
  bytes(args.reverse(), push(args.length), read(obj), push(name), 0x52);
const conditional = (condition, body) => bytes(condition, 0x12, op(0x9d, u16(body.length)), body);
const tag = (id, body = bytes()) => bytes(u16(id * 64 + 63), u32(body.length), body);
const local = (name, value) => bytes(push(name), value, 0x3c);
const at = (key, index) => bytes(read(key), read(index), 0x4e);
const array = (...args) => bytes(args.reverse(), push(args.length), 0x42);
const loop = (index, list, body) => {
  const more = bytes(read(index), read(list + ".length"), 0x48);
  const work = bytes(body, push(index), read(index), 0x50, 0x1d);
  const step = conditional(more, bytes(work, op(0x99, u16(-more.length - 6 - work.length - 5))));
  return bytes(local(index, push(0)), step);
};

// Read the active coin clips. Each row gives the tile x, group number
// and local (x,y,frame) triples. These are properties of the SWF itself.
const coins = bytes(
  local("boxes", read("_level1.game.coinitem.boxarr")),
  local("items", read("_level1.game.coinitem.itemarr")),
  local("rows", array()),
  loop(
    "i",
    "boxes",
    bytes(
      local("box", at("boxes", "i")),
      local("group", at("items", "i")),
      local("cells", array(read("box._x"), read("group.0.pitem"))),
      loop(
        "j",
        "group",
        bytes(
          local("cell", at("group", "j")),
          call("cells", "push", read("cell._x"), read("cell._y"), read("cell._currentframe")),
          0x17,
        ),
      ),
      call("rows", "push", read("cells")),
      0x17,
    ),
  ),
);

export const fields = [
  "_currentframe",
  "game.status",
  "game.level",
  "game.count",
  "game.way",
  "game.speed",
  "game.gogoon._y",
  "game.gogoon.dy",
  "game.rope.tx",
  "game.rope.ty",
  "game.mouse.use",
  "game.score._num",
  "game.blockarr.0._x",
  ...Array.from({ length: 6 }, (_, i) => "game.blockarr." + i + ".type"),
  "game.map",
  "game.coinitem.itemwait",
  "game.coinitem.pitem",
  "game.coinitem.parr",
  "game.gogoon.body._rotation",
  "game.gogoon._currentframe",
  "rows",
];

export function makeBridge(movieName = "Gogun.en.swf") {
  const invoke = call(
    "flash.external.ExternalInterface",
    "call",
    push("gogunTick"),
    ...fields.map((key) => read(key === "rows" ? key : "_level1." + key)),
  );
  // The separate latch records physical button state, even if the game
  // resets its internal click flag when it lands.
  const edge = bytes(
    read("this"),
    push("held"),
    read("desired"),
    0x4f,
    conditional(read("desired"), bytes(call("Mouse", "broadcastMessage", push("onMouseDown")), 0x17)),
    conditional(
      bytes(read("desired"), 0x12),
      bytes(call("Mouse", "broadcastMessage", push("onMouseUp")), 0x17),
    ),
  );
  const tick = bytes(
    coins,
    push("desired"),
    invoke,
    0x3c, // local desired = ExternalInterface.call(...)
    conditional(bytes(read("desired"), read("this.held"), 0x49, 0x12), edge),
    0,
  );
  const actions = bytes(
    0x07, // stop the wrapper timeline
    op(0x83, bytes(str(movieName), str("_level1"))),
    read("this"),
    push("held"),
    push(0),
    0x4f,
    read("this"),
    push("onEnterFrame"),
    op(0x9b, bytes(str(""), u16(0), u16(tick.length))),
    tick,
    0x4f,
    0,
  );
  const movie = bytes(
    // RECT 0..12800 x 0..9600 twips, 30 fps, one frame
    0x78,
    0,
    6,
    0x40,
    0,
    0,
    0x12,
    0xc0,
    0,
    u16(30 * 256),
    u16(1),
    tag(69, u32(1)),
    tag(9, bytes(20, 25, 35)),
    tag(12, actions),
    tag(1),
    tag(0),
  );
  return bytes(Buffer.from("FWS"), 8, u32(8 + movie.length), movie);
}
