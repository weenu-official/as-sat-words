// Builds the test copy of the app (fake Supabase, no production data) and serves it for Playwright.
// Usage: node tests/e2e/server.js [port]
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const port = +(process.argv[2] || process.env.E2E_PORT || 4173);
const dir = path.join(__dirname, ".harness");
fs.rmSync(dir, { recursive: true, force: true });
execFileSync(process.execPath, [path.join(__dirname, "../browser/build-harness.js"), dir], { stdio: "inherit" });
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json", ".png": "image/png" };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(dir, path.normalize(p));
  if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(f).pipe(res);
}).listen(port, () => console.log("e2e harness on http://localhost:" + port));
