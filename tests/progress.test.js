// Progress and word-state tests (Phase 1).
// Run against the new engine:            node --test tests/
// Run against the deployed (old) logic:  CORE=v0 node --test tests/progress.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = process.env.CORE === "v0" ? require("./legacy/core-v0.js") : require("../public/app/core.js");

// small fixture: 30 words in 3 units of 10
const W = Array.from({ length: 30 }, (_, i) => "w" + String(i + 1).padStart(2, "0"));
const UNITS = { 0: W.slice(0, 10), 1: W.slice(10, 20), 2: W.slice(20, 30) };
const ORDER = W.slice();
const T0 = Date.parse("2026-11-10T15:00:00Z");     // 10:00 New York, 07:00 Los Angeles, 00:00 Seoul next day
const DAY = 864e5;
const eng = (o = {}) => C.createEngine({ tz: "America/New_York", units: UNITS, order: ORDER, ...o });
const dev = (server, o = {}) => C.createDevice(server, { tz: "America/New_York", units: UNITS, order: ORDER, ...o });

// ---------------------------------------------------------------- Bug B: false completion
test("B1 Learn it (seeing the card) does not change the word state", () => {
  const e = eng(); e.see("w01", T0);
  assert.equal(e.stateOf("w01"), "new");
  assert.equal(e.learnedCount(), 0);
});

test("B2 Next and End session do not change the word state", () => {
  const e = eng(); e.see("w01", T0); e.see("w02", T0); e.endSession(T0);
  assert.deepEqual([e.stateOf("w01"), e.stateOf("w02")], ["new", "new"]);
  assert.equal(e.learnedCount(), 0);
});

test("B3 I know this alone does not promote; one correct check then counts it", () => {
  const e = eng(); e.claimKnown("w01", T0);
  assert.equal(e.stateOf("w01"), "new", "claim without an answer");
  assert.equal(e.learnedCount(), 0);
  e.answer("w01", true, T0 + 60e3);
  assert.equal(e.stateOf("w01"), "review", "claim + one correct answer");
});

test("B4 a wrong answer demotes review and mastered words to learning", () => {
  const e = eng();
  e.claimKnown("w01", T0); e.answer("w01", true, T0);             // review
  e.answer("w01", false, T0 + DAY);
  assert.equal(e.stateOf("w01"), "learning");
  const m = eng(); [0, 3, 7, 14].forEach(d => m.answer("w02", true, T0 + d * DAY));
  assert.equal(m.stateOf("w02"), "mastered");
  m.answer("w02", false, T0 + 20 * DAY);
  assert.equal(m.stateOf("w02"), "learning");
});

test("B5 time passing never promotes a word", () => {
  const e = eng(); e.see("w01", T0); e.claimKnown("w02", T0); e.answer("w03", true, T0);
  const before = ["w01", "w02", "w03"].map(w => e.stateOf(w));
  e.endSession(T0 + 90 * DAY);   // 90 days later, no answers
  assert.deepEqual(["w01", "w02", "w03"].map(w => e.stateOf(w)), before);
});

test("B6 many correct answers on one day do not make a word mastered", () => {
  const e = eng(); for (let k = 0; k < 6; k++) e.answer("w01", true, T0 + k * 60e3);
  assert.notEqual(e.stateOf("w01"), "mastered");
});

test("B7 mastered needs 4 correct days spread over at least 7 days", () => {
  const e = eng(); [0, 1, 2, 3].forEach(d => e.answer("w01", true, T0 + d * DAY));
  assert.equal(e.stateOf("w01"), "review", "4 days in a row, span 3 days");
  e.answer("w01", true, T0 + 7 * DAY);
  assert.equal(e.stateOf("w01"), "mastered");
});

test("B8 unit completion comes from the words' real states", () => {
  const e = eng(); UNITS[0].forEach(w => e.see(w, T0));
  let u = e.unitStatus(0);
  assert.equal(u.complete, false, "seen only");
  assert.equal(u.ready, false, "seen only: no unit test yet");
  UNITS[0].forEach(w => e.answer(w, true, T0 + 60e3));
  u = e.unitStatus(0);
  assert.equal(u.ready, true, "every word answered");
  assert.equal(u.complete, false, "answered once is still learning");
  UNITS[0].forEach(w => e.answer(w, true, T0 + DAY));
  assert.equal(e.unitStatus(0).complete, true, "every word in review");
});

test("B9 sync never lets an unverified record win over the real state", async () => {
  const server = C.createServer();
  const a = dev(server, { storage: {} }), b = dev(server, { storage: {} });
  await a.login("u1"); await b.login("u1");
  await a.study(e => e.see("w01", T0));
  await b.study(e => e.claimKnown("w01", T0 + 1e3));
  await a.reload(); await b.reload();
  assert.equal(a.engine.stateOf("w01"), "new");
  assert.equal(b.engine.stateOf("w01"), "new");
});

// ---------------------------------------------------------------- Bug A: lost or hidden progress
async function studied(server, storage = {}, user = "u1") {
  const d = dev(server, { storage }); await d.login(user);
  await d.study(e => { e.answer("w01", true, T0); e.answer("w02", true, T0); e.claimKnown("w03", T0); e.answer("w03", true, T0); });
  return d;
}
const snap = e => ["w01", "w02", "w03"].map(w => e.stateOf(w));

test("A1 refresh keeps progress", async () => {
  const server = C.createServer(); const d = await studied(server);
  const before = snap(d.engine); await d.reload();
  assert.deepEqual(snap(d.engine), before);
});

test("A2 next day keeps progress; only today's goal starts over", async () => {
  const server = C.createServer(); const d = await studied(server);
  const before = snap(d.engine); await d.reload();
  assert.deepEqual(snap(d.engine), before);
  assert.equal(d.engine.todayStats(T0 + DAY).answers, 0);
  assert.ok(d.engine.todayStats(T0).answers >= 3);
});

test("A3 log out and back in keeps progress", async () => {
  const server = C.createServer(); const d = await studied(server);
  const before = snap(d.engine); await d.logout(); await d.login("u1");
  assert.deepEqual(snap(d.engine), before);
});

test("A4 another device sees the same progress", async () => {
  const server = C.createServer(); const d = await studied(server);
  const other = dev(server, { storage: {} }); await other.login("u1");
  assert.deepEqual(snap(other.engine), snap(d.engine));
});

test("A5 a content update that reorders words keeps unit stars on the same words", () => {
  const e = eng(); e.recordUnitTest(0, 10, T0);
  const reordered = W.slice().reverse();
  const e2 = C.createEngine({ tz: "America/New_York", units: UNITS, order: reordered, state: e.snapshot(), events: e.history && e.history() });
  assert.equal(e2.unitStars(0), 3);
  assert.deepEqual(e2.unitWordsFor(0), UNITS[0], "unit 0 is still w01..w10 after the reorder");
});

test("A6 offline study reaches the server when back online", async () => {
  const server = C.createServer(); const d = dev(server, { storage: {} }); await d.login("u1");
  d.setOffline(true);
  await d.study(e => { e.answer("w05", true, T0); });
  d.setOffline(false); await d.syncNow();
  const other = dev(server, { storage: {} }); await other.login("u1");
  assert.equal(other.engine.stateOf("w05"), "learning");
});

test("A7 two tabs saving at the same moment lose nothing", async () => {
  const server = C.createServer(); const storage = {};
  const tab1 = dev(server, { storage }), tab2 = dev(server, { storage });
  await tab1.login("u1"); await tab2.start();
  tab1.engine.answer("w06", true, T0); tab2.engine.answer("w07", true, T0);
  const w1 = await tab1.beginSave(), w2 = await tab2.beginSave();   // both read before either writes
  await w1(); await w2();
  const fresh = dev(server, { storage: {} }); await fresh.login("u1");
  assert.equal(fresh.engine.stateOf("w06"), "learning", "tab 1's answer survives");
  assert.equal(fresh.engine.stateOf("w07"), "learning", "tab 2's answer survives");
});

test("A8 an empty localStorage never wipes the server", async () => {
  const server = C.createServer(); const d = await studied(server);
  const before = snap(d.engine);
  d.clearStorage(); await d.login("u1");
  assert.deepEqual(snap(d.engine), before);
  const other = dev(server, { storage: {} }); await other.login("u1");
  assert.deepEqual(snap(other.engine), before);
});

test("A9 Safari tab and home-screen app: no progress without login, same progress after login", async () => {
  const server = C.createServer(); const safari = await studied(server, {});
  const pwa = dev(server, { storage: {} }); await pwa.start();            // separate storage, signed out
  assert.equal(pwa.canStudyWithoutLogin, false, "studying needs a login");
  await assert.rejects(pwa.study(e => e.answer("w09", true, T0)), "anonymous study is refused");
  await pwa.login("u1");
  assert.deepEqual(snap(pwa.engine), snap(safari.engine));
});

test("A10 'today' follows the student's saved time zone (US East, US West, Seoul)", () => {
  const la = eng({ tz: "America/Los_Angeles" }), ny = eng({ tz: "America/New_York" }), seoul = eng({ tz: "Asia/Seoul" });
  const before = Date.parse("2026-11-10T07:30:00Z"), after = Date.parse("2026-11-10T08:30:00Z");   // 23:30 / 00:30 in Los Angeles
  assert.equal(la.dayOf(before), "2026-11-09");
  assert.equal(la.dayOf(after), "2026-11-10");
  assert.equal(ny.dayOf(Date.parse("2026-11-10T04:59:00Z")), "2026-11-09");   // 23:59 New York
  assert.equal(ny.dayOf(Date.parse("2026-11-10T05:01:00Z")), "2026-11-10");
  assert.equal(seoul.dayOf(Date.parse("2026-11-10T14:59:00Z")), "2026-11-10");
  assert.equal(seoul.dayOf(Date.parse("2026-11-10T15:01:00Z")), "2026-11-11");
});

test("A11 the daily goal resetting never touches word states", () => {
  const e = eng(); e.answer("w01", true, T0); e.answer("w01", true, T0 + DAY);
  const st = e.stateOf("w01");
  assert.equal(e.todayStats(T0 + 2 * DAY).answers, 0);
  assert.equal(e.stateOf("w01"), st);
});

test("A12 a new round needs two confirmations and keeps the old record", () => {
  const e = eng(); e.answer("w01", true, T0); e.answer("w01", true, T0 + DAY);
  assert.throws(() => e.newRound(T0 + 2 * DAY, true, false), "one confirmation is not enough");
  assert.equal(e.stateOf("w01"), "review");
  e.newRound(T0 + 2 * DAY, true, true);
  assert.equal(e.stateOf("w01"), "new", "fresh round");
  const old = e.history().filter(ev => ev.word === "w01");
  assert.ok(old.length >= 2, "earlier answers are still in the history");
});

test("A13 export gives every event and the current state as JSON", () => {
  const e = eng(); e.answer("w01", true, T0); e.see("w02", T0);
  const out = JSON.parse(e.exportJSON());
  assert.ok(Array.isArray(out.events) && out.events.length === 2);
  assert.equal(out.words.w01.state, "learning");
});

test("A14 a device that is not signed in cannot store progress", async () => {
  const server = C.createServer(); const d = dev(server, { storage: {} }); await d.start();
  await assert.rejects(d.study(e => e.answer("w01", true, T0)));
  assert.deepEqual(Object.keys(d.storage).filter(k => /guest/.test(k)), []);
});
