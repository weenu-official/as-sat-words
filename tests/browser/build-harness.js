// Builds a copy of the real app that talks to fake-supabase.js instead of the production project.
// Usage: node tests/browser/build-harness.js <outDir>   then serve <outDir> and open /app/
"use strict";
const fs = require("fs"), path = require("path");
const out = process.argv[2]; if (!out) { console.error("usage: build-harness.js <outDir>"); process.exit(1); }
const root = path.join(__dirname, "../../public");
fs.mkdirSync(path.join(out, "app"), { recursive: true });
let html = fs.readFileSync(path.join(root, "app/index.html"), "utf8");
const swap = (a, b) => { if (!html.includes(a)) throw new Error("not found: " + a); html = html.replace(a, b); };
swap('<script src="/config.js"></script>', '<script>window.AS_CONFIG={supabaseUrl:"https://fake.local",supabaseAnonKey:"fake",metricsEnabled:true,vapidPublicKey:"BAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc",paddleEnv:"sandbox",reviewEmail:"appreview@weenu.com",iap:{appleKey:"appl_fake",googleKey:"goog_fake",products:{program:"asat_program_1y",advanced:"asat_advanced_1y",bundle:"asat_bundle_2y"}},paddleClientToken:"",priceProgram:"",priceExtension:"",displayPrices:{en:{},ko:{}}};</script>');
swap(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"><\/script>/.exec(html)[0], '<script src="/fake-supabase.js"></script>');
fs.writeFileSync(path.join(out, "app/index.html"), html);
["app/guardian.js", "app/core.js", "app/plan.js", "app/units.js", "app/papercut.js", "app/words.js", "app/words-adv.js", "app/satq.js", "app/metrics.js", "app/push.js", "app/native.js", "app/report.mjs", "sw.js"].forEach(f => fs.copyFileSync(path.join(root, f), path.join(out, f)));
fs.copyFileSync(path.join(__dirname, "fake-supabase.js"), path.join(out, "fake-supabase.js"));
fs.cpSync(path.join(root, "app/img"), path.join(out, "app/img"), { recursive: true });
console.log("harness written to", out);
