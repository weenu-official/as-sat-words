// Writes sample report emails (weekly, en/ko/zh) to docs/report-samples/ from a made-up week, for review.
// Usage: node scripts/report-samples.mjs
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { stats, render } from "../supabase/functions/_shared/report.mjs";
const require = createRequire(import.meta.url);
const C = require("../public/app/core.js"), UNITS = require("../public/app/units.js");
const e = C.createEngine({ tz: "America/New_York", units: UNITS });
const words = UNITS[0], at = d => Date.parse(d + "T20:00:00Z");
["2026-11-24", "2026-12-01", "2026-12-02", "2026-12-04"].forEach((d, k) =>
  words.forEach((w, i) => e.answer(w, !(["tedious", "lucrative"].includes(w) && k > 0), at(d) + i * 40000)));
const rows = e.history().map(ev => ({ id: ev.id, kind: ev.kind, word: ev.word, correct: ev.correct, at: new Date(ev.at).toISOString(), local_day: ev.day, data: ev.data || {} }));
const st = stats({ C, units: UNITS, rows, tz: "America/New_York", day: "2026-12-04", kind: "weekly" });
const links = { app: "https://sat.weenu.com/app/?src=email_weekly", unsub: { weekly: "#", daily: "#", all: "#" } };
mkdirSync("docs/report-samples", { recursive: true });
for (const lang of ["ko", "en", "zh"]) {
  const m = render({ st, lang, name: "Evon Go", links, seed: 1 });
  writeFileSync(`docs/report-samples/weekly-${lang}.html`, m.html);
  console.log(lang, "|", m.subject);
}
