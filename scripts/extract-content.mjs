// One-time move (Phase 4-1): the word data embedded in public/app/index.html + the master list metadata
// -> content/words.json, the single source of truth for word content. Basic 350 keeps its ids, definitions
// and sentences exactly; Challenge 300 and Extra 450 are listed as "planned" until their content is written.
// Usage: node scripts/extract-content.mjs   (refuses to overwrite an existing content/words.json)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
if (existsSync("content/words.json")) { console.error("content/words.json exists; not overwriting"); process.exit(1); }

const html = readFileSync("public/app/index.html", "utf8");
const line = html.split("\n").find(l => l.startsWith("const DATA=["));
const DATA = JSON.parse(line.replace(/^const DATA=/, "").replace(/;\s*$/, ""));
const UNITS = require("../public/app/units.js");
const master = JSON.parse(readFileSync("content/source/master-list.json", "utf8")).words;
const meta = new Map(master.map(m => [m.word, m]));
const difficulty = z => (z >= 4 ? 1 : z >= 3.5 ? 2 : z >= 3 ? 3 : z >= 2.5 ? 4 : 5);
const POSMAP = { adj: "adj", noun: "noun", verb: "verb", adv: "adv", n: "noun", v: "verb" };

const out = [];
const byWord = new Map(DATA.map(o => [o.w, o]));
UNITS.flat().forEach((w, i) => {            // Basic: the frozen unit order
  const o = byWord.get(w), m = meta.get(w) || {};
  out.push({
    id: w, app: "words", set: "basic", order: i + 1, unit: Math.floor(i / 10) + 1, word: w,
    pos: [...new Set(o.s.map(s => POSMAP[s.p] || s.p))],
    senses: o.s.map(s => ({ pos: POSMAP[s.p] || s.p, def: s.d })),
    examples: o.x.map(x => ({ text: x.e, form: x.c, sense: x.s == null ? 0 : x.s, field: x.f })),
    difficulty: difficulty(m.zipf ?? 3), status: "reviewed",
    meta: { appRank: o.r, overallRank: m.overallRank ?? null, zipf: m.zipf ?? null, satSignal: m.satSignal ?? null, nawl: !!m.nawl },
  });
});
for (const set of ["challenge", "extra"]) {
  master.filter(m => m.set === set).sort((a, b) => a.rankInSet - b.rankInSet).forEach(m => {
    const order = out.length + 1;
    out.push({ id: m.word, app: "words", set, order, unit: Math.ceil(order / 10), word: m.word, pos: [POSMAP[m.pos] || m.pos],
      senses: [], examples: [], difficulty: difficulty(m.zipf), status: "planned",
      meta: { overallRank: m.overallRank, zipf: m.zipf, satSignal: m.satSignal, nawl: m.nawl } });
  });
}
writeFileSync("content/words.json", JSON.stringify({ version: 1, note: "Single source of word content. Edit here, then run: node scripts/build-content.mjs", words: out }, null, 1) + "\n");
console.log("wrote", out.length, "words:", out.filter(w => w.status === "reviewed").length, "reviewed");
