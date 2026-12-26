// Offline benchmark input only. Extract the literal array tables from the
// supplied SWF, without executing the movie or shipping its level tables.
import { inflateSync } from "node:zlib";
import { readGame } from "../src/game-file.mjs";

function literals(code, accept) {
  let strings = [],
    stack = [];
  for (let pos = 2; pos < code.length; ) {
    const op = code[pos++];
    let size = 0;
    if (op >= 128) {
      size = code.readUInt16LE(pos);
      pos += 2;
    }
    const stop = pos + size;
    if (op === 0x88) strings = code.toString("utf8", pos + 2, stop).split("\0");
    else if (op === 0x96) {
      let i = pos;
      while (i < stop) {
        const type = code[i++];
        if (type === 7) {
          stack.push(code.readInt32LE(i));
          i += 4;
        } else if (type === 8) stack.push(strings[code[i++]]);
        else if (type === 4) {
          stack.push(null);
          i++;
        } else if (type === 6) {
          const n = Buffer.concat([code.subarray(i + 4, i + 8), code.subarray(i, i + 4)]);
          stack.push(n.readDoubleLE());
          i += 8;
        } else {
          stack = [];
          break;
        }
      }
    } else if (op === 0x42) {
      const count = stack.pop();
      if (Number.isInteger(count) && count >= 0 && count <= stack.length)
        stack.push(stack.splice(stack.length - count, count).reverse());
      else stack = [];
    } else {
      if (
        op === 0x4e &&
        stack.length === 4 &&
        Array.isArray(stack[0]) &&
        stack[1] === 1 &&
        stack[2] === null &&
        strings[1] &&
        strings.includes("push")
      )
        accept(stack[3], stack[0]);
      stack = [];
    }
    pos = stop;
  }
}

export function tables(file) {
  const swf = readGame(file);
  const body = inflateSync(swf.subarray(8));
  const maps = Array.from({ length: 7 }, () => []),
    items = {};
  let i = Math.ceil((5 + 4 * (body[0] >> 3)) / 8) + 4;
  while (i < body.length) {
    const tag = body.readUInt16LE(i);
    i += 2;
    let len = tag & 63;
    if (len === 63) {
      len = body.readUInt32LE(i);
      i += 4;
    }
    const data = body.subarray(i, i + len);
    i += len;
    if (tag >> 6 !== 59 || data[2] !== 0x88) continue;
    const type = data.toString("utf8", 7, 40).split("\0")[1];
    if (type !== "MapData" && type !== "ItemData") continue;
    literals(data, (property, array) => {
      if (type === "MapData" && /^level[0-6]$/.test(property))
        maps[Number(property.at(-1))].push(array.join(""));
      if (type === "ItemData" && property === "item") {
        const [key, ...cells] = array;
        (items[key.join("")] ??= []).push(cells);
      }
    });
  }
  if (Object.keys(items).length !== 17 || !maps.flat().every((m) => items[m]?.length))
    throw Error("Incomplete course tables");
  return { maps, items };
}
