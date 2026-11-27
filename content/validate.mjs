// Content validator (Phase 4). One rule set for every word, used by the build script, the tests and the
// content workflow. Returns a list of problems; an empty list means the content may ship.
//   validate(words, { strict }) : strict also requires roots, synonyms/antonyms for every sense and a context question
//   checkWord(entry, opts)      : the same checks for one word (used while writing new content)

export const FIELDS = ["History", "Science", "Literature", "Social science", "Current affairs"];
export const SETS = ["basic", "challenge", "extra"];
export const POS = ["adj", "noun", "verb", "adv"];
export const LEN = { min: 15, max: 35 };          // words per example sentence
const STATUSES = ["planned", "draft", "reviewed"];

const words = t => (t.match(/[A-Za-z0-9'’-]+/g) || []);
const norm = t => t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// the target form appears as a whole word exactly `n` times
export const countForm = (text, form) => (text.match(new RegExp("(?<![A-Za-z])" + reEsc(form) + "(?![A-Za-z])", "gi")) || []).length;
function jaccard(a, b) { const A = new Set(norm(a).split(" ")), B = new Set(norm(b).split(" ")); let i = 0; A.forEach(x => { if (B.has(x)) i++; }); return i / (A.size + B.size - i); }
// shared run of 7+ words between two texts (near-copy check)
function sharedRun(a, b, n = 7) {
  const A = norm(a).split(" "), grams = new Set();
  for (let i = 0; i + n <= A.length; i++) grams.add(A.slice(i, i + n).join(" "));
  const B = norm(b).split(" ");
  for (let i = 0; i + n <= B.length; i++) if (grams.has(B.slice(i, i + n).join(" "))) return true;
  return false;
}

export function checkWord(w, opts = {}) {
  const p = [], id = w && w.id || "?", add = m => p.push(`${id}: ${m}`);
  if (!w || typeof w !== "object") return ["entry is not an object"];
  if (!/^[a-z][a-z-]*$/.test(w.id || "")) add("id must be the lowercase word");
  if (w.word !== w.id) add("word must equal id");
  if (w.app !== "words") add("app must be 'words'");
  if (!SETS.includes(w.set)) add("set must be basic, challenge or extra");
  if (!Number.isInteger(w.order) || w.order < 1) add("order must be a positive integer");
  if (w.unit !== Math.ceil(w.order / 10)) add(`unit must be ${Math.ceil(w.order / 10)} (10 words per unit)`);
  if (!Array.isArray(w.pos) || !w.pos.length || w.pos.some(x => !POS.includes(x))) add("pos must list adj/noun/verb/adv");
  if (!Number.isInteger(w.difficulty) || w.difficulty < 1 || w.difficulty > 5) add("difficulty must be 1-5");
  if (!STATUSES.includes(w.status)) add("status must be planned, draft or reviewed");
  if (w.status === "planned") return p;

  // senses: learner definitions
  if (!Array.isArray(w.senses) || !w.senses.length) add("needs at least one sense");
  (w.senses || []).forEach((s, i) => {
    if (!POS.includes(s.pos)) add(`sense ${i + 1}: bad pos`);
    if (!s.def || s.def.length < 8 || s.def.length > 160) add(`sense ${i + 1}: definition must be 8-160 characters`);
    // a phrase label like "dispense with: ..." may name the word; the definition after it may not
    const body = s.def ? s.def.replace(/^[^:]{1,40}:\s*/, m => (countForm(m, w.word) ? "" : m)) : "";
    if (s.def && countForm(body, w.word) > 0) add(`sense ${i + 1}: definition uses the word itself`);
  });
  // examples: 10, two per field, word form exactly once, 15-35 words, no near-duplicates
  const ex = w.examples || [];
  if (ex.length !== 10) add(`needs 10 examples (has ${ex.length})`);
  FIELDS.forEach(f => { const n = ex.filter(x => x.field === f).length; if (n !== 2) add(`needs 2 examples in ${f} (has ${n})`); });
  ex.forEach((x, i) => {
    const tag = `example ${i + 1}`;
    if (!FIELDS.includes(x.field)) add(`${tag}: unknown field`);
    if (!Number.isInteger(x.sense) || x.sense < 0 || x.sense >= (w.senses || []).length) add(`${tag}: sense index out of range`);
    if (!x.form || countForm(x.text || "", x.form) !== 1) add(`${tag}: the form "${x.form}" must appear exactly once`);
    if (x.form && !x.form.toLowerCase().startsWith(w.word.slice(0, Math.max(3, w.word.length - 3)).toLowerCase())) add(`${tag}: form "${x.form}" does not look like a form of ${w.word}`);
    const n = words(x.text || "").length;
    if (n < LEN.min || n > LEN.max) add(`${tag}: ${n} words (must be ${LEN.min}-${LEN.max})`);
    if (/\s{2,}|^\s|\s$/.test(x.text || "")) add(`${tag}: extra spaces`);
    if (!/[.!?]["”’)]?$/.test(x.text || "")) add(`${tag}: must end with . ! or ?`);
  });
  for (let i = 0; i < ex.length; i++) for (let j = i + 1; j < ex.length; j++) {
    if (jaccard(ex[i].text, ex[j].text) > 0.6 || sharedRun(ex[i].text, ex[j].text)) add(`examples ${i + 1} and ${j + 1} are too similar`);
  }
  // reference texts (WordNet glosses, classic sentences) must not be copied
  (opts.reference || []).forEach(ref => {
    ex.forEach((x, i) => { if (sharedRun(x.text, ref)) add(`example ${i + 1} shares 7+ words with a reference text`); });
    (w.senses || []).forEach((s, i) => { if (norm(s.def) === norm(ref)) add(`sense ${i + 1} copies a reference definition`); });
  });

  // word-study fields (required once the strict content job is done)
  const strict = !!opts.strict;
  const arr = (k, min) => { const v = w[k]; if (v == null && !strict) return; if (!Array.isArray(v)) return add(`${k} must be a list`); if (strict && v.length < min) add(`${k}: needs at least ${min}`);
    v.forEach(x => { if (typeof x !== "string" || !/^[a-z][a-z -]*$/.test(x)) add(`${k}: "${x}" must be a lowercase word`); if (x === w.word) add(`${k}: lists the word itself`); }); };
  if (w.synonyms != null || w.antonyms != null) add("synonyms/antonyms go inside each sense (senses[i].synonyms / senses[i].antonyms)");
  (w.senses || []).forEach((s, i) => {
    const list = (k, min) => { const v = s[k]; if (v == null && !strict) return; if (!Array.isArray(v)) return add(`sense ${i + 1} ${k} must be a list`);
      if (strict && v.length < min) add(`sense ${i + 1} ${k}: needs at least ${min}`);
      v.forEach(x => { if (typeof x !== "string" || !/^[a-z][a-z -]*$/.test(x)) add(`sense ${i + 1} ${k}: "${x}" must be a lowercase word`); if (x === w.word) add(`sense ${i + 1} ${k}: lists the word itself`); }); };
    list("synonyms", 2); list("antonyms", 0);
  });
  // context question options: four different words, none a near-copy of another (owner reviewers: no two look-alike distractors)
  if (w.context && Array.isArray(w.context.options)) {
    const o = w.context.options.map(x => String(x).toLowerCase());
    for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) if (o[i].slice(0, 5) === o[j].slice(0, 5)) add(`context: options "${o[i]}" and "${o[j]}" look alike`);
  }
  if (w.roots != null || strict) {
    if (!Array.isArray(w.roots)) add("roots must be a list");
    else { if (strict && !w.roots.length) add("roots: needs at least one part");
      w.roots.forEach((r, i) => { if (!r || !r.part || !r.meaning) add(`roots ${i + 1}: needs part and meaning`); }); }
  }
  if (w.context != null || strict) {
    const c = w.context;
    if (!c || typeof c !== "object") add("context question missing");
    else {
      if ((c.text || "").split("______").length !== 2) add("context: text needs exactly one ______ blank");
      if (!Array.isArray(c.options) || c.options.length !== 4 || new Set(c.options.map(o => o.toLowerCase())).size !== 4) add("context: needs 4 different options");
      else if (c.options[c.answer] == null) add("context: answer must point to an option");
      else if (!c.options[c.answer].toLowerCase().startsWith(w.word.slice(0, Math.max(3, w.word.length - 3)))) add("context: the answer must be a form of the word");
      if (!c.why || c.why.length < 10) add("context: needs a short why");
      if (countForm(c.text || "", w.word) > 0) add("context: the text gives the answer away");
    }
  }
  return p;
}

export function validate(list, opts = {}) {
  const p = [];
  if (!Array.isArray(list)) return ["content must be a list"];
  const ids = new Set(), orders = new Set();
  list.forEach(w => {
    if (ids.has(w.id)) p.push(`${w.id}: duplicate id`); ids.add(w.id);
    if (orders.has(w.order)) p.push(`${w.id}: duplicate order ${w.order}`); orders.add(w.order);
    p.push(...checkWord(w, opts));
  });
  for (let i = 1; i <= list.length; i++) if (!orders.has(i)) { p.push(`order ${i} is missing (orders must run 1..${list.length})`); break; }
  // sets come in order: basic, then challenge, then extra
  const firstOf = s => Math.min(...list.filter(w => w.set === s).map(w => w.order)), lastOf = s => Math.max(...list.filter(w => w.set === s).map(w => w.order));
  if (lastOf("basic") > firstOf("challenge") || lastOf("challenge") > firstOf("extra")) p.push("sets must be ordered basic, challenge, extra");
  return p;
}
