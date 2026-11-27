// Merges checked and cross-reviewed drafts into content/words.json and marks those words "reviewed".
// Usage: node scripts/merge-drafts.mjs content/drafts/<file>.json [more files...]
// Every merged word must pass the strict checks; nothing is written if any word fails.
import { readFileSync, writeFileSync } from "node:fs";
import { checkWord, validate } from "../content/validate.mjs";
const files = process.argv.slice(2);
if (!files.length) { console.error("usage: node scripts/merge-drafts.mjs <draft.json> ..."); process.exit(2); }
const doc = JSON.parse(readFileSync("content/words.json", "utf8"));
const byId = new Map(doc.words.map(w => [w.id, w]));
const ref = JSON.parse(readFileSync("content/source/reference.json", "utf8")).ref;
const problems = [], merged = [];
for (const f of files) {
  for (const d of JSON.parse(readFileSync(f, "utf8"))) {
    const w = byId.get(d.id);
    if (!w) { problems.push(`${d.id}: not in content/words.json`); continue; }
    const next = { ...w };
    // Essential/Basic extras keep their definitions and sentences: only add synonyms/antonyms per sense, roots, context
    if (Array.isArray(d.senses) && d.senses.every(s => s.def == null)) next.senses = w.senses.map((s, i) => ({ ...s, ...(d.senses[i] || {}) }));
    else if (d.senses) next.senses = d.senses;
    for (const k of ["examples", "roots", "context"]) if (d[k]) next[k] = d[k];
    next.status = "reviewed";
    const p = checkWord(next, { strict: true, reference: ref[d.id] || [] });
    if (p.length) problems.push(...p); else { byId.set(d.id, next); merged.push(d.id); }
  }
}
if (problems.length) { console.error(problems.join("\n")); console.error(`${problems.length} problem(s); nothing written`); process.exit(1); }
doc.words = doc.words.map(w => byId.get(w.id));
const all = validate(doc.words);
if (all.length) { console.error(all.slice(0, 20).join("\n")); process.exit(1); }
writeFileSync("content/words.json", JSON.stringify(doc, null, 1) + "\n");
console.log(`merged ${merged.length} words as reviewed: ${merged.join(", ")}`);
