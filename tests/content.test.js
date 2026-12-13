// Content tests: word IDs never disappear, unit membership is fixed, no copied text (rule 10).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadData } = require("./helpers/content.js");
const FROZEN = require("../content/word-ids.json").ids;
const UNITS = require("../public/app/units.js");
const DATA = loadData();
const words = new Set(DATA.map(o => o.w));

test("C1 every frozen word ID still exists in the content", () => {
  const missing = FROZEN.filter(id => !words.has(id));
  assert.deepEqual(missing, []);
});

test("C2 every word belongs to exactly one fixed unit, and every unit word exists", () => {
  const seen = new Map();
  UNITS.forEach((u, n) => u.forEach(w => { assert.ok(words.has(w), w + " in unit " + n + " is not in the content"); seen.set(w, (seen.get(w) || 0) + 1); }));
  assert.deepEqual([...seen.values()].filter(c => c !== 1), [], "no word in two units");
  assert.deepEqual(DATA.map(o => o.w).filter(w => !seen.has(w)), [], "no word without a unit");
});

test("C3 the frozen units are the first 35 units (append-only)", () => {
  assert.ok(UNITS.length >= 35);
  assert.equal(UNITS.slice(0, 35).flat().length, 350);
});

// 650-word switch (owner 2026-11-28): Essential 350 (units 1-35) + Challenge 300 (units 36-65); Advanced 450 is not published yet
const WORDS = require("../content/words.json").words;
const setOf = new Map(WORDS.map(w => [w.id, w]));
test("C6 the program is 65 units: units 1-35 are Essential, units 36-65 are Challenge, in content order", () => {
  assert.equal(UNITS.length, 65);
  assert.equal(UNITS.flat().length, 650);
  UNITS.forEach((u, n) => { assert.equal(u.length, 10, "unit " + (n + 1)); u.forEach(id => {
    const w = setOf.get(id); assert.ok(w, id);
    assert.equal(w.set, n < 35 ? "basic" : "challenge", id + " level"); assert.equal(w.unit, n + 1, id + " unit"); }); });
  const ch = WORDS.filter(w => w.set === "challenge").sort((a, b) => a.order - b.order).map(w => w.id);
  assert.deepEqual(UNITS.slice(35).flat(), ch);
});
test("C7 the app data has all 650 program words, all reviewed, and no Advanced word", () => {
  assert.equal(DATA.length, 650);
  assert.ok(DATA.every(o => setOf.get(o.w).status === "reviewed"));
  assert.deepEqual(DATA.filter(o => setOf.get(o.w).set === "extra").map(o => o.w), []);
  assert.ok(DATA.every(o => o.x.length === 10), "ten examples per word");
});
test("C8 every program word has a Words in Context question the app can use (4 options, one blank, answer in range)", () => {
  const bad = DATA.filter(o => { const c = o.cx; return !c || c.options.length !== 4 || !(c.answer >= 0 && c.answer < 4)
    || c.text.split("______").length !== 2 || new Set(c.options).size !== 4; }).map(o => o.w);
  assert.deepEqual(bad, []);
});

test("C4 no quoted public-domain sentences remain (rule 10)", () => {
  const classic = DATA.reduce((a, o) => a + o.x.filter(x => x.src === "classic").length, 0);
  assert.equal(classic, 0);
});

test("C5 every remaining example sentence contains its word", () => {
  const bad = [];
  DATA.forEach(o => o.x.forEach(x => { const c = (x.c || o.w).toLowerCase(); if (!x.e.toLowerCase().includes(c)) bad.push(o.w); }));
  assert.deepEqual(bad, []);
});
