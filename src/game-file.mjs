import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const expected = "4a04650b3afcf3fd47038f302d821231b4e4b7b0bed2859e170afa92c27bf741";

export function readGame(path) {
  const file = path || process.env.GOGUN_SWF || new URL("../Gogun.swf", import.meta.url);
  if (!existsSync(file)) throw new Error("Supply your own Gogun.swf at the project root or set GOGUN_SWF.");
  const bytes = readFileSync(file);
  if (createHash("sha256").update(bytes).digest("hex") !== expected) {
    throw new Error("The supplied SWF has a different SHA-256. See README.md for the supported edition.");
  }
  return bytes;
}
