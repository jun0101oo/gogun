// A directory of static files can be hosted at any URL prefix.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { siteFiles, policy } from "./public.mjs";

const root = new URL("../dist/", import.meta.url);
const files = siteFiles(process.argv[2]);
let size = 0;
for (const [name, read] of files) {
  const path = fileURLToPath(new URL(name, root));
  mkdirSync(dirname(path), { recursive: true });
  let data = read();
  if (name === "index.html") {
    // frame-ancestors is an HTTP-header-only directive.
    const csp = policy.split("; frame-ancestors")[0];
    const meta = '<meta http-equiv="Content-Security-Policy" content="' + csp + '">';
    data = Buffer.from(data.toString().replace("<head>", "<head>\n  " + meta));
  }
  writeFileSync(path, data);
  size += data.length;
}
// Cloudflare Pages reads this static configuration at deploy time. Only
// content-hashed runtime assets receive a long-lived immutable cache.
writeFileSync(new URL("_headers", root), [
  "/*",
  "  Content-Security-Policy: " + policy,
  "  Referrer-Policy: no-referrer",
  "  X-Content-Type-Options: nosniff",
  "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
  "/ruffle/*.wasm",
  "  Cache-Control: public, max-age=31536000, immutable",
  "  Content-Type: application/wasm",
  "/*.mjs",
  "  Content-Type: text/javascript; charset=utf-8",
  "/Gogun.en.swf",
  "  Cache-Control: public, max-age=3600, must-revalidate",
  "/parameters.bin.gz",
  "  Cache-Control: public, max-age=3600, must-revalidate",
  "",
].join("\n"));
console.log("Built " + files.size + " static files (" + (size / 1e6).toFixed(1) + " MB) in dist/");
