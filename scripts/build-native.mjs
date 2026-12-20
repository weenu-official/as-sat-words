// Builds native-www/ (the web files the iPhone and Android apps ship with) from public/.
// Usage: node scripts/build-native.mjs && npx cap sync
// - only the app and what it needs (no landing page: About and legal pages open on sat.weenu.com in the browser sheet)
// - supabase-js is bundled (no CDN), so the app starts without a network round trip to jsdelivr
// - the start page goes straight to /app/
import fs from "node:fs"; import path from "node:path"; import url from "node:url";
const root = path.dirname(path.dirname(url.fileURLToPath(import.meta.url)));
const pub = path.join(root, "public"), out = path.join(root, "native-www");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "app", "vendor"), { recursive: true });
fs.cpSync(path.join(pub, "app"), path.join(out, "app"), { recursive: true });
for (const f of ["config.js", "icon-192.png", "icon-512.png"]) fs.copyFileSync(path.join(pub, f), path.join(out, f));
fs.copyFileSync(path.join(root, "node_modules/@supabase/supabase-js/dist/umd/supabase.js"), path.join(out, "app/vendor/supabase.js"));
const appHtml = path.join(out, "app/index.html");
let html = fs.readFileSync(appHtml, "utf8");
const cdn = /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]*"><\/script>/;
if (!cdn.test(html)) throw new Error("supabase-js script tag not found");
html = html.replace(cdn, '<script src="/app/vendor/supabase.js"></script>');
html = html.replace('<link rel="manifest" href="/manifest.webmanifest">', "");   // the app is already installed
fs.writeFileSync(appHtml, html);
fs.writeFileSync(path.join(out, "index.html"), '<!doctype html><meta charset="utf-8"><script>location.replace("/app/"+location.search+location.hash)</script>');
console.log("native-www ready");
