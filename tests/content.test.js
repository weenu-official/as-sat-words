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

test("C4 no quoted public-domain sentences remain (rule 10)", () => {
  const classic = DATA.reduce((a, o) => a + o.x.filter(x => x.src === "classic").length, 0);
  assert.equal(classic, 0);
});

test("C5 every remaining example sentence contains its word", () => {
  const bad = [];
  DATA.forEach(o => o.x.forEach(x => { const c = (x.c || o.w).toLowerCase(); if (!x.e.toLowerCase().includes(c)) bad.push(o.w); }));
  assert.deepEqual(bad, []);
});
