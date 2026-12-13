// 650-word switch (owner decisions 2026-11-28): Challenge units are appended, the 44-day promise is gone,
// access is 1 year with a 90-day plan, and every program word gets a Words in Context passage.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../public/app/core.js");
const UNITS = require("../public/app/units.js");
const DATA = require("../public/app/words.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const APP = read("public/app/index.html");
const T0 = Date.parse("2026-11-10T15:00:00Z"), DAY = 864e5;

test("S1 appending Challenge units keeps every earlier word state and unit star (rule 1)", () => {
  const old = C.createEngine({ tz: "America/New_York", units: UNITS.slice(0, 35) });
  // a pilot-style history: answers across several days, a known claim, unit tests with stars
  UNITS[0].forEach((w, k) => old.answer(w, k !== 3, T0 + k * 60e3));
  UNITS[0].forEach(w => old.answer(w, true, T0 + 2 * DAY));
  UNITS[1].slice(0, 5).forEach(w => old.answer(w, true, T0 + DAY));
  old.claimKnown(UNITS[2][0], T0 + DAY); old.answer(UNITS[2][0], true, T0 + DAY + 60e3);
  old.recordUnitTest(0, 10, T0 + 2 * DAY); old.recordUnitTest(34, 8, T0 + 3 * DAY);

  const now = C.createEngine({ tz: "America/New_York", units: UNITS, events: old.history() });
  const essential = UNITS.slice(0, 35).flat();
  assert.deepEqual(essential.map(w => now.stateOf(w)), essential.map(w => old.stateOf(w)));
  assert.deepEqual(now.counts(essential), old.counts(essential));
  for (let n = 0; n < 35; n++) assert.equal(now.unitStars(n), old.unitStars(n), "unit " + (n + 1));
  assert.equal(now.starsTotal(), old.starsTotal());
  UNITS.slice(35).flat().forEach(w => assert.equal(now.stateOf(w), "new", w + " starts new"));
});

test("S2 the first 35 units are byte-for-byte the frozen Essential units", () => {
  const ids = require("../content/word-ids.json").ids;
  assert.deepEqual(UNITS.slice(0, 35).flat(), ids.slice(0, 350));
});

test("S3 no 44-day promise or review pass is left in the app, landing page or legal pages", () => {
  for (const f of ["public/app/index.html", "public/index.html", "public/legal/terms.html", "public/legal/refund.html", "public/legal/privacy.html", "public/config.js"]) {
    const s = read(f);
    for (const bad of [/44-day/i, /44일/, /44天/, /PROMISE_/, /checkGuarantee/, /functions\.invoke\("guarantee"/, /review pass/i, /복습 연장권/, /复习延长卡/, /data-buy="extension"/, /Basic 350/, /Extra 450/])
      assert.ok(!bad.test(s), f + " still contains " + bad);
  }
  assert.ok(!fs.existsSync(path.join(ROOT, "supabase/functions/guarantee")), "guarantee function removed from the repo");
});

test("S4 the program grants 1 year in the app (demo) and in the Paddle webhook rules", () => {
  assert.match(APP, /PROGRAM_DAYS=365, PLAN_DAYS=90/);
  assert.match(APP, /\{program:365,advanced:365,bundle:730\}/, "demo purchases use the same days as _shared/access.mjs");
  assert.match(read("supabase/functions/_shared/access.mjs"), /DAYS = \{ program: 365, advanced: 365, bundle: 730, extension: 30 \}/);
  assert.match(read("supabase/functions/paddle-webhook/index.ts"), /from "\.\.\/_shared\/access\.mjs"/);
});

test("S5 the Korean price label is readable (no double-encoded text)", () => {
  const s = read("public/config.js");
  assert.match(s, /39,000원 출시가 \(정가 49,000원\)/);
  assert.ok(!/ì|ê|ë/.test(s), "no mojibake");
});

// the app's own converter, taken from index.html
const src = APP.match(/function cxQuestion\(cx\)\{[\s\S]*?why:cx\.why\|\|""\}\}/);
const cxQuestion = new Function("return " + src[0])();
test("S6 a word's context question becomes a passage question with the answer first", () => {
  const q = cxQuestion({ text: "A ______ b.", options: ["x", "y", "z", "w"], answer: 2, why: "because" });
  assert.deepEqual(q, { t: "A ______ b.", o: ["z", "x", "y", "w"], why: "because" });
  assert.equal(cxQuestion({ text: "t", options: ["a", "b"], answer: 0 }), null, "malformed questions are skipped");
  assert.equal(cxQuestion(undefined), null);
});

test("S7 every Challenge word has a usable passage question; Essential words keep their two satq.js passages", () => {
  global.window = global; require("../public/app/satq.js");
  const bank = global.SATQ;
  const essential = new Set(UNITS.slice(0, 35).flat());
  let total = 0;
  DATA.forEach(o => {
    const q = (bank[o.w] || []).concat([cxQuestion(o.cx)].filter(Boolean));
    if (essential.has(o.w)) assert.ok((bank[o.w] || []).length >= 2, o.w + " satq");
    assert.ok(q.length >= 1, o.w + " has a passage question");
    q.forEach(x => { assert.equal(x.o.length, 4, o.w); assert.equal(x.t.split("______").length, 2, o.w + " one blank"); });
    total += q.length;
  });
  assert.equal(total, 1350, "the landing page says 1,350 questions");
});
