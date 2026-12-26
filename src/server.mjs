import { createServer } from "node:http";
import { extname } from "node:path";
import { siteFiles, mime, policy } from "./public.mjs";

const files = siteFiles(process.argv[2]);
const port = Number(process.env.PORT || 8076);
const server = createServer((req, res) => {
  try {
    const name = req.url.split("?")[0].slice(1) || "index.html";
    if (!files.has(name)) return res.writeHead(404).end();
    const data = files.get(name)();
    res.writeHead(200, {
      "Content-Type": mime[extname(name)] || "text/plain",
      "Content-Length": data.length,
      "Cache-Control": /\.wasm$|\.gz$|^ruffle\//.test(name) ? "private, max-age=3600" : "no-cache",
      "Content-Security-Policy": policy,
    });
    res.end(data);
  } catch (e) {
    console.error(e);
    res.writeHead(500).end();
  }
});
server.listen(port, "127.0.0.1", () => {
  const url = "http://127.0.0.1:" + server.address().port + "/";
  console.log("Gogun   " + url + "\nKeep this window open for playback. Press Ctrl+C to stop.");
});
