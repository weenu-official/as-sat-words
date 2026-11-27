// Checks drafted word content against the content rules before it is merged.
// Usage: node scripts/check-draft.mjs <draft.json> [--basic-extras]
//   draft.json: a list of entries { id, senses, examples, roots, synonyms, antonyms, context } (any subset of fields);
//   missing fields are taken from content/words.json. Prints "OK <id>" or the problems for each word.
//   --basic-extras: only roots / synonyms / antonyms / context are drafted (Basic words keep their sentences).
import { readFileSync } from "node:fs";
import { checkWord } from "../content/validate.mjs";
const file = process.argv[2];
if (!file) { console.error("usage: node scripts/check-draft.mjs <draft.json> [--basic-extras]"); process.exit(2); }
const base = new Map(JSON.parse(readFileSync("content/words.json", "utf8")).words.map(w => [w.id, w]));
const ref = JSON.parse(readFileSync("content/source/reference.json", "utf8")).ref;
let draft = JSON.parse(readFileSync(file, "utf8")); if (!Array.isArray(draft)) draft = draft.words || [draft];
let bad = 0;
for (const d of draft) {
  const b = base.get(d.id);
  if (!b) { console.log(`?? ${d.id}: not in content/words.json`); bad++; continue; }
  const merged = { ...b, ...d, status: "draft" };
  // Essential/Basic extras: drafted senses only add synonyms/antonyms to the existing definitions, by position
  if (Array.isArray(d.senses) && d.senses.every(s => s.def == null)) merged.senses = b.senses.map((s, i) => ({ ...s, ...(d.senses[i] || {}) }));
  const p = checkWord(merged, { strict: true, reference: ref[d.id] || [] });
  if (p.length) { bad++; console.log(p.map(x => "FAIL " + x).join("\n")); } else console.log("OK " + d.id);
}
console.log(bad ? `${bad} word(s) need fixes` : "all words pass");
process.exit(bad ? 1 : 0);
