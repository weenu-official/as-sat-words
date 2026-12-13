// Stage B (owner 2026-12-13): Advanced 450 add-on (+1 year on top), 1,100-word bundle (2 years), program 1 year.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { grant, refund, kindOf, DAYS } from "../supabase/functions/_shared/access.mjs";
const require = createRequire(import.meta.url);
const C = require("../public/app/core.js");
const UNITS = require("../public/app/units.js");
const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const DAY = 864e5, NOW = Date.parse("2026-12-13T03:00:00Z");
const at = d => new Date(NOW + d * DAY).toISOString();
const days = iso => Math.round((Date.parse(iso) - NOW) / DAY);

test("A1 new buyers: program = 650 words for 1 year, bundle = Advanced too for 2 years", () => {
  const p = grant(null, "program", NOW);
  assert.equal(days(p.expires_at), 365); assert.equal(p.program_start, at(0)); assert.equal(p.advanced_start, null);
  const b = grant(null, "bundle", NOW);
  assert.equal(days(b.expires_at), 730); assert.equal(b.advanced_start, at(0)); assert.equal(b.program_start, at(0));
});

test("A2 Advanced on an active program adds 1 year on top of the current end date and keeps the program start", () => {
  const ent = { program_start: at(-100), expires_at: at(265), advanced_start: null, guarantee_status: null };
  const g = grant(ent, "advanced", NOW);
  assert.equal(days(g.expires_at), 265 + 365);
  assert.equal(g.program_start, at(-100), "the 90-day plan keeps its start");
  assert.equal(g.advanced_start, at(0));
});

test("A3 Advanced after access ended: all 1,100 words for 1 year from today", () => {
  const g = grant({ program_start: at(-400), expires_at: at(-35), advanced_start: null }, "advanced", NOW);
  assert.equal(days(g.expires_at), 365); assert.equal(g.advanced_start, at(0)); assert.equal(g.program_start, at(0));
});

test("A4 rebuying only the program after access ended does not reopen Advanced", () => {
  const g = grant({ program_start: at(-800), expires_at: at(-5), advanced_start: at(-700) }, "program", NOW);
  assert.equal(days(g.expires_at), 365); assert.equal(g.advanced_start, null);
});

test("A5 an active Advanced owner keeps Advanced and its start when time is added", () => {
  const ent = { program_start: at(-30), expires_at: at(700), advanced_start: at(-30) };
  assert.equal(grant(ent, "program", NOW).advanced_start, at(-30));
  assert.equal(days(grant(ent, "bundle", NOW).expires_at), 700 + 730);
});

test("A6 refunds take back exactly what the purchase added and close Advanced; never below today", () => {
  const before = { program_start: at(-3), expires_at: at(362), advanced_start: null };
  const after = { ...before, ...grant(before, "advanced", NOW) };
  const r = refund(after, "advanced", NOW);
  assert.equal(r.expires_at, before.expires_at); assert.equal(r.advanced_start, null);
  const b = { ...grant(null, "bundle", NOW) };
  const rb = refund(b, "bundle", NOW + 2 * DAY);
  assert.equal(rb.advanced_start, null); assert.equal(Date.parse(rb.expires_at), NOW + 2 * DAY, "ends now, not in the past");
  assert.deepEqual(Object.keys(refund({ expires_at: at(100) }, "program", NOW)), ["expires_at"], "a program refund leaves Advanced alone");
});

test("A7 the webhook recognises each price; bundle wins if a cart somehow has two", () => {
  const P = { program: "pri_p", advanced: "pri_a", bundle: "pri_b", extension: "pri_x" };
  assert.equal(kindOf(["pri_p"], P), "program"); assert.equal(kindOf(["pri_a"], P), "advanced");
  assert.equal(kindOf(["pri_b"], P), "bundle"); assert.equal(kindOf(["pri_x"], P), "extension");
  assert.equal(kindOf(["pri_a", "pri_b"], P), "bundle"); assert.equal(kindOf(["pri_zzz"], P), null);
  assert.equal(kindOf(["pri_a"], { ...P, advanced: "" }), null, "an unset secret never matches");
  assert.deepEqual(DAYS, { program: 365, advanced: 365, bundle: 730, extension: 30 });
});

test("A8 appending Advanced units keeps every program word state and star (rule 1)", () => {
  const T0 = Date.parse("2026-11-10T15:00:00Z");
  const old = C.createEngine({ tz: "Asia/Seoul", units: UNITS.slice(0, 65) });
  UNITS[0].forEach(w => old.answer(w, true, T0)); UNITS[0].forEach(w => old.answer(w, true, T0 + 2 * DAY));
  UNITS[40].slice(0, 4).forEach(w => old.answer(w, true, T0 + DAY));
  old.recordUnitTest(0, 9, T0 + 2 * DAY); old.recordUnitTest(64, 10, T0 + 3 * DAY);
  const now = C.createEngine({ tz: "Asia/Seoul", units: UNITS, events: old.history() });
  const prog = UNITS.slice(0, 65).flat();
  assert.deepEqual(prog.map(w => now.stateOf(w)), prog.map(w => old.stateOf(w)));
  for (let n = 0; n < 65; n++) assert.equal(now.unitStars(n), old.unitStars(n));
  assert.equal(now.starsTotal(), old.starsTotal());
  UNITS.slice(65).flat().forEach(w => assert.equal(now.stateOf(w), "new"));
});

test("A9 the migration only adds (rule 9) and the ledger accepts the new kinds", () => {
  const sql = read("supabase/migrations/20261213000000_advanced.sql");
  assert.match(sql, /add column if not exists advanced_start timestamptz/);
  assert.match(sql, /'program','extension','advanced','bundle'/);
  assert.ok(!/drop column|drop table|delete from|truncate|update public\./i.test(sql), "no destructive statement");
});

test("A10 reports count 1,100 words only for Advanced owners; the app loads Advanced words only for them", () => {
  const n = read("supabase/functions/notify/index.ts");
  assert.match(n, /data\?\.advanced_start \? UNITS : UNITS\.slice\(0, PROGRAM_UNITS\)/);
  const app = read("public/app/index.html");
  assert.match(app, /localStorage\.getItem\("as-sat-words-v1:adv"\)==="1"\)document\.write\('<script src="\/app\/words-adv\.js">/);
  assert.match(app, /const LS="as-sat-words-v1"/, "the loader uses the same storage key as the app");
  const cfg = read("public/config.js");
  assert.match(cfg, /priceAdvanced: "pri_/); assert.match(cfg, /priceBundle: "pri_/);
  assert.match(cfg, /advanced: "39,000원", bundle: "79,000원"/);
});

test("A11 landing and legal pages sell Advanced as it really works (no 'coming soon', bundle 2 years, add-on +1 year)", () => {
  const land = read("public/index.html");
  assert.ok(!/Advanced course · coming soon|출시 예정|即将推出|Notify%20me/.test(land), "no coming-soon Advanced left");
  assert.match(land, /1,100-word bundle/); assert.match(land, /79,000원/); assert.match(land, /2 years · one-time payment/);
  const terms = read("public/legal/terms.html");
  for (const s of ["730일", "Advanced 450 추가", "60일 동안의 Advanced 학습 계획", "2 years (730 days)", "adds 1 year (365 days) to the end of your current period"])
    assert.ok(terms.includes(s), "terms: " + s);
  const refund = read("public/legal/refund.html");
  assert.match(refund, /Advanced 유닛\(66유닛 이상\)/); assert.match(refund, /Unit 66 and up/);
});
