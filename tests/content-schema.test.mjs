// Phase 4: content/words.json is the single source; the validator guards every word; the app file is built from it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { validate, checkWord, FIELDS } from "../content/validate.mjs";
import { buildData, toFile, outputs } from "../scripts/build-content.mjs";
const require = createRequire(import.meta.url);
const words = JSON.parse(readFileSync(new URL("../content/words.json", import.meta.url), "utf8")).words;
const UNITS = require("../public/app/units.js");
const FROZEN = require("../content/word-ids.json").ids;

test("W1 the content passes the validator", () => assert.deepEqual(validate(words), []));

test("W2 one ordered list: Basic 350 (units 1-35, frozen order), then Challenge 300 (36-65), then Extra 450 (66-110)", () => {
  assert.equal(words.length, 1100);
  const by = s => words.filter(w => w.set === s);
  assert.deepEqual([by("basic").length, by("challenge").length, by("extra").length], [350, 300, 450]);
  assert.deepEqual(by("basic").sort((a, b) => a.order - b.order).map(w => w.id), UNITS.slice(0, 35).flat(), "Basic follows the frozen units");
  assert.equal(Math.min(...by("challenge").map(w => w.unit)), 36); assert.equal(Math.max(...by("challenge").map(w => w.unit)), 65);
  assert.equal(Math.max(...by("extra").map(w => w.unit)), 110);
});

test("W3 every frozen word id is in the content (ids never change)", () => {
  const ids = new Set(words.map(w => w.id));
  assert.deepEqual(FROZEN.filter(id => !ids.has(id)), []);
});

test("W4 public/app/words.js and words-adv.js are exactly what the build script makes from content/words.json", () => {
  for (const o of outputs(words, UNITS, 65))
    assert.equal(readFileSync(new URL("../" + o.file, import.meta.url), "utf8"), toFile(o.data, o.name), o.file);
});

test("W5 only reviewed words in published units reach the app", () => {
  const data = buildData(words, UNITS);
  assert.equal(data.length, UNITS.flat().length);
  const [prog, adv] = outputs(words, UNITS, 65);
  assert.equal(prog.data.length, 650, "words.js: the 1-year program");
  assert.equal(adv.data.length, 450, "words-adv.js: Advanced 450 only");
  assert.ok(adv.data.every(o => o.u > 65) && prog.data.every(o => o.u <= 65), "no level leaks into the other file");
  const draft = { ...words.find(w => w.set === "challenge"), status: "planned" };
  assert.equal(buildData([draft], [[draft.id]]).length, 0, "planned words never ship");
  const reviewed = { ...words.find(w => w.set === "extra"), id: "notinanyunit", word: "notinanyunit" };
  assert.equal(buildData([reviewed], UNITS).length, 0, "reviewed words outside the published units do not ship");
});

// a well-formed new word, for the rule tests below
const good = () => ({
  id: "lucid", app: "words", set: "challenge", order: 351, unit: 36, word: "lucid", pos: ["adj"], difficulty: 3, status: "draft",
  senses: [{ pos: "adj", def: "clear and easy to understand" }],
  examples: FIELDS.flatMap((f, k) => [0, 1].map(j => ({ field: f, sense: 0, form: "lucid",
    text: `Example ${k}${j} in ${f.toLowerCase()} shows that the lucid explanation helped every reader follow the argument about topic ${k * 2 + j} easily.` }))),
});

test("W6 new-word rules: the form appears once, 15-35 words, two per field, no near-copies", () => {
  const w = good();
  w.examples.forEach((x, i) => { x.text = ["The", "historian", "wrote", "a", "lucid", "account", "of", i % 2 ? "the treaty" : "the trade routes",
    "that", "students", "in", ["Ohio", "Texas", "Maine", "Idaho", "Utah", "Iowa", "Nevada", "Oregon", "Kansas", "Alaska"][i], "still", "read", "for", "class", "today", "."].join(" ").replace(" .", "."); });
  const p = checkWord(w);
  assert.ok(p.some(m => /too similar/.test(m)), "near-duplicate sentences are caught");
  const short = good(); short.examples[0].text = "A lucid note.";
  assert.ok(checkWord(short).some(m => /words \(must be 15-35\)/.test(m)));
  const twice = good(); twice.examples[1].text = "The lucid speaker gave a lucid talk that every student in the crowded hall understood without any trouble at all.";
  assert.ok(checkWord(twice).some(m => /exactly once/.test(m)));
  const field = good(); field.examples[0].field = "Science";
  assert.ok(checkWord(field).some(m => /needs 2 examples in History/.test(m)));
  const self = good(); self.senses[0].def = "lucid and clear";
  assert.ok(checkWord(self).some(m => /uses the word itself/.test(m)));
});

test("W7 strict mode requires roots, synonyms and a context question that does not give the answer away", () => {
  const w = good();
  assert.ok(checkWord(w, { strict: true }).some(m => /context question missing/.test(m)));
  w.roots = [{ part: "lucidus (Latin)", meaning: "bright, clear" }]; w.senses[0].synonyms = ["clear", "coherent"]; w.senses[0].antonyms = ["confusing"];
  w.context = { text: "Her ______ summary made the complex study easy to follow.", options: ["murky", "lucid", "tedious", "brief"], answer: 1, why: "A summary that makes things easy to follow is clear." };
  assert.deepEqual(checkWord(w, { strict: true }).filter(m => !/too similar/.test(m)), []);
  w.context.text = "Her lucid ______ made it easy.";
  assert.ok(checkWord(w, { strict: true }).some(m => /gives the answer away/.test(m)));
});

test("W8 reference texts (WordNet, classic sentences) cannot be copied", () => {
  const w = good();
  const ref = w.examples[3].text;
  assert.ok(checkWord(w, { reference: [ref] }).some(m => /reference text/.test(m)));
});

test("W9 synonyms and antonyms belong to each sense; look-alike context options are caught", () => {
  const w = good(); w.synonyms = ["clear"];
  assert.ok(checkWord(w).some(m => /go inside each sense/.test(m)));
  const two = good(); two.senses.push({ pos: "adj", def: "able to think clearly" });
  two.senses[0].synonyms = ["clear", "plain"]; two.senses[0].antonyms = []; two.roots = [{ part: "lucidus (Latin)", meaning: "bright" }];
  two.context = { text: "Her ______ summary made the complex study easy to follow.", options: ["murky", "lucid", "obscure", "obscured"], answer: 1, why: "It was easy to follow, so it was clear." };
  const p = checkWord(two, { strict: true });
  assert.ok(p.some(m => /sense 2 synonyms must be a list/.test(m)), "every sense needs its own synonyms in strict mode");
  assert.ok(p.some(m => /look alike/.test(m)));
});
