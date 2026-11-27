// Product measurement (Phase 2): public/app/metrics.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../public/app/metrics.js");

function clock(t = Date.parse("2026-11-28T15:00:00Z")) { const c = () => t; c.add = ms => { t += ms; }; return c; }
function mem() { const m = {}; return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; }
const names = mt => mt.queue.map(r => r.name);

test("X1 a random device id is kept on the device; nothing personal goes into a row", () => {
  const st = mem();
  const a = M.create({ storage: st, uuid: () => "dev-1234567890" });
  const b = M.create({ storage: st, uuid: () => "dev-other-000000" });
  assert.equal(a.deviceId, "dev-1234567890");
  assert.equal(b.deviceId, "dev-1234567890", "same device, same id");
  const row = a.track("email_sent", { email: "kid@example.com", domain: "x@y", ok: true, n: 3 });
  assert.deepEqual(row.props, { ok: true, n: 3 }, "strings with @ are dropped");
  assert.equal(row.user_id, null, "no account before sign-in");
  assert.equal(a.track("not_a_real_event"), null, "unknown event names are ignored");
});

test("X2 first-run steps are counted once per device; steps after sign-in once per account", () => {
  const st = mem(), mt = M.create({ storage: st, uuid: () => "dev-1234567890" });
  mt.milestone("email_sent"); mt.milestone("email_sent");
  assert.deepEqual(names(mt), ["email_sent"]);
  assert.equal(mt.milestone("home_view", {}, true), null, "needs an account");
  mt.setUser("u1"); mt.milestone("home_view", {}, true); mt.milestone("home_view", {}, true);
  mt.setUser("u2"); mt.milestone("home_view", {}, true);
  assert.deepEqual(names(mt), ["email_sent", "home_view", "home_view"]);
  assert.deepEqual(mt.queue.slice(1).map(r => r.user_id), ["u1", "u2"]);
});

test("X3 app_open is recorded on every visit and marks the first one", () => {
  const st = mem(), mt = M.create({ storage: st, uuid: () => "dev-1234567890" });
  mt.open({ standalone: false }); mt.open({ standalone: true });
  assert.deepEqual(mt.queue.map(r => r.props.first), [true, false]);
});

test("X4 time on each screen is recorded when the screen changes or the app is hidden", () => {
  const c = clock(), mt = M.create({ storage: mem(), now: c, uuid: () => "dev-1234567890" });
  mt.setScreen("today"); c.add(5000); mt.setScreen("session"); c.add(100); mt.setScreen("today");
  c.add(2000); mt.hidden(); c.add(60000); mt.visible(); c.add(1000); mt.setScreen("progress");
  const dwell = mt.queue.filter(r => r.name === "screen_time").map(r => [r.screen, r.props.ms]);
  assert.deepEqual(dwell, [["today", 5000], ["today", 2000], ["today", 1000]], "under 300 ms is skipped; hidden time is not counted");
});

test("X5 three taps on the same thing within a second is a confusion signal", () => {
  const c = clock(), mt = M.create({ storage: mem(), now: c, uuid: () => "dev-1234567890" });
  mt.tap("btn#emGo"); c.add(300); mt.tap("btn#emGo"); c.add(300); mt.tap("btn#emGo");
  assert.deepEqual(names(mt), ["rage_tap"]);
  assert.equal(mt.queue[0].props.target, "btn#emGo");
  c.add(2000); mt.tap("a"); c.add(700); mt.tap("a"); c.add(700); mt.tap("a");   // slow taps: fine
  mt.tap("b"); mt.tap("c"); mt.tap("d");                                      // different targets: fine
  assert.deepEqual(names(mt), ["rage_tap"]);
});

test("X6 switching tabs 4 times within 6 seconds is a confusion signal", () => {
  const c = clock(), mt = M.create({ storage: mem(), now: c, uuid: () => "dev-1234567890" });
  ["words", "progress", "today"].forEach(t => { mt.tabChange(t); c.add(1000); });
  assert.deepEqual(names(mt), []);
  mt.tabChange("parent");
  assert.deepEqual(names(mt), ["fast_switch"]);
  c.add(10000); ["a", "b", "c"].forEach(t => { mt.tabChange(t); c.add(3000); });
  assert.deepEqual(names(mt), ["fast_switch"]);
});

test("X7 time and taps to the first correct answer count from the first time this device opened the app", () => {
  const c = clock(), st = mem();
  let mt = M.create({ storage: st, now: c, uuid: () => "dev-1234567890" });
  mt.open(); mt.tap("a"); mt.tap("b"); c.add(30000);
  mt = M.create({ storage: st, now: c });            // page reload: start time and taps carry over
  mt.open(); mt.setUser("u1"); mt.tap("c"); c.add(15000);
  const r = mt.firstCorrect();
  assert.deepEqual(r.props, { ms: 45000, taps: 3 });
  assert.equal(mt.firstCorrect(), null, "only the first one");
  mt.tap("d");
  assert.equal(st.m["as-sat-m:taps"], "3", "taps stop counting after the first correct answer");
});

test("X8 rows that fail to send stay queued; rows the server keeps refusing are dropped after 3 tries", async () => {
  const st = mem(); let fail = true, got = [];
  const mt = M.create({ storage: st, uuid: () => "dev-1234567890", send: async rows => { if (fail) throw new Error("offline"); got = got.concat(rows); } });
  mt.track("app_open"); mt.track("login_view");
  assert.equal(await mt.flush(), 0); assert.equal(mt.queue.length, 2, "kept after a failure");
  const again = M.create({ storage: st });            // the queue survives a reload
  assert.equal(again.queue.length, 2);
  fail = false; assert.equal(await mt.flush(), 2); assert.equal(mt.queue.length, 0);
  assert.deepEqual(got.map(r => r.name), ["app_open", "login_view"]);
  fail = true; mt.track("home_view");
  await mt.flush(); await mt.flush(); await mt.flush();
  assert.equal(mt.queue.length, 0, "dropped after 3 failed tries");
});

test("X9 rows sent to the server only carry the table's columns", () => {
  const mt = M.create({ storage: mem(), uuid: () => "dev-1234567890" });
  mt.track("app_open"); mt.queue[0].tries = 2;
  assert.deepEqual(Object.keys(mt.rows()[0]).sort(), ["at", "device_id", "name", "props", "screen", "user_id"]);
});

test("X10 the survey shows once: after 3+ days away, or for a second visit without a first correct answer", () => {
  assert.equal(M.surveyDue({ today: 100, lastStudyDay: 97, everCorrect: true, visits: 9 }), "returning");
  assert.equal(M.surveyDue({ today: 100, lastStudyDay: 98, everCorrect: true, visits: 9 }), null);
  assert.equal(M.surveyDue({ today: 100, lastStudyDay: null, everCorrect: false, visits: 2 }), "no_first_correct");
  assert.equal(M.surveyDue({ today: 100, lastStudyDay: null, everCorrect: false, visits: 1 }), null, "not on the first visit");
  assert.equal(M.surveyDue({ today: 100, lastStudyDay: 90, everCorrect: true, answered: true }), null, "never twice");
  assert.equal(M.surveyDue({ today: 100, lastStudyDay: 90, shownHere: true }), null);
});

test("X11 the funnel lists the first-run steps in order and every step is a known event", () => {
  assert.deepEqual(M.FUNNEL, ["landing_view", "app_open", "email_sent", "code_verified", "home_view", "first_card", "first_correct"]);
  M.FUNNEL.forEach(n => assert.ok(M.NAMES.includes(n), n));
});
