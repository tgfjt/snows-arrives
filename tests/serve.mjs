// dist/client をそのまま配る小さなサーバー（検証用）
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { BASE } from "../scripts/base.ts";
const root = path.resolve(import.meta.dirname, "../dist/client");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};
export const serve = (port = 4173, dir = root) =>
  new Promise((ok) => {
    const s = http.createServer((q, r) => {
      const at = decodeURIComponent(new URL(q.url, "http://x").pathname);
      // GitHub Pages と同じく、サイトのパスの外は 404 にする
      let f = path.join(dir, at.startsWith(BASE) ? at.slice(BASE.length - 1) : "/404");
      if (f.endsWith("/")) {
        f += "index.html";
      }
      if (!path.extname(f)) {
        f += ".html";
      }
      if (!f.startsWith(dir) || !fs.existsSync(f)) {
        r.writeHead(404, { "content-type": types[".html"] });
        return fs.createReadStream(path.join(dir, "404.html")).pipe(r);
      }
      r.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" });
      fs.createReadStream(f).pipe(r);
    });
    s.listen(port, () => ok(s));
  });
if (process.argv[1] === import.meta.filename) {
  await serve(Number(process.argv[2] ?? 4173)).then(() => console.log(`http://localhost:4173${BASE}`));
}
