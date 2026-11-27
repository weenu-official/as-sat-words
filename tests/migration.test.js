// Moving the old one-row-per-user progress into events (Phase 1, item 3).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../public/app/core.js");

const AT = Date.parse("2026-11-29T15:00:00Z");
// shapes taken from the pilot backup (values made up)
const legacy = {
  srs: {
    clicked:   { b: 0, d: 20000, r: 0, w: 0 },          // "Learn it" only
    claimed:   { b: 4, d: 20007, r: 0, w: 0, k: 1 },    // "I know this" only
    claimedOk: { b: 5, d: 20030, r: 1, w: 0, k: 1 },    // "I know this" + one correct = old "mastered"
    claimedNo: { b: 0, d: 20001, r: 0, w: 1, k: 1 },    // "I know this" then wrong
    learning:  { b: 2, d: 20002, r: 2, w: 1 },
    review:    { b: 3, d: 20004, r: 3, w: 0 },
    mastered:  { b: 5, d: 20030, r: 5, w: 0 },
  },
  log: { "2026-10-05": { a: 12, c: 10, n: 10, q: 12 }, "2026-10-06": { a: 0, c: 0, n: 5 }, "2026-10-07": { a: 0, c: 0, n: 0 } },
  units: { "basic:0": { stars: 2, at: 20003 } },
  stats: { perfect: 1 },
  settings: { minutes: 15 },
};
const migrate = (st = legacy, o = {}) => C.legacyToEvents("user-1", st, { at: AT, tz: "America/New_York", ...o });

test("M1 every word is carried over, none is deleted", () => {
  const evs = migrate();
  const words = evs.filter(e => e.kind === "migrated").map(e => e.word).sort();
  assert.deepEqual(words, Object.keys(legacy.srs).sort());
});

test("M2 states follow the answer history; unverified words are flagged, not removed", () => {
  const e = C.createEngine({ tz: "America/New_York", events: migrate() });
  const got = w => [e.stateOf(w), e.word(w).needsCheck];
  assert.deepEqual(got("clicked"), ["new", true]);
  assert.deepEqual(got("claimed"), ["new", true]);
  assert.deepEqual(got("claimedOk"), ["review", true], "old 'mastered' via I know this becomes review + check");
  assert.deepEqual(got("claimedNo"), ["learning", false]);
  assert.deepEqual(got("learning"), ["learning", false]);
  assert.deepEqual(got("review"), ["review", false]);
  assert.deepEqual(got("mastered"), ["mastered", false]);
  assert.equal(e.counts().needsCheck, 3);
});

test("M3 flagged words come back as checks today and a correct answer clears the flag", () => {
  const e = C.createEngine({ tz: "America/New_York", events: migrate() });
  const due = e.due(AT);
  ["clicked", "claimed", "claimedOk"].forEach(w => assert.ok(due.includes(w), w + " is due for a check"));
  e.answer("claimedOk", true, AT + 1000);
  assert.equal(e.word("claimedOk").needsCheck, false);
  assert.equal(e.stateOf("claimedOk"), "review");
  e.answer("claimed", true, AT + 2000);
  assert.equal(e.stateOf("claimed"), "review", "a claimed word is accepted after one correct check");
  e.answer("clicked", true, AT + 3000);
  assert.equal(e.stateOf("clicked"), "learning");
});

test("M4 study days, unit stars and perfect runs are kept", () => {
  const e = C.createEngine({ tz: "America/New_York", events: migrate() });
  assert.deepEqual(e.studyDays(), ["2026-10-05", "2026-10-06"]);
  assert.equal(e.dayStats("2026-10-05").answers, 12);
  assert.equal(e.unitStars(0), 2);
  assert.equal(e.perfectRuns(), 1);
});

test("M5 running the migration twice adds nothing (same ids)", () => {
  const a = migrate(), b = migrate(legacy, { at: AT + 9e6 });
  assert.deepEqual(a.map(x => x.id), b.map(x => x.id));
  const e = C.createEngine({ tz: "America/New_York", events: a });
  assert.equal(e.merge(b), 0);
});

test("M6 migrating through the server twice stores each event once", async () => {
  const server = C.createServer();
  await server.insert("user-1", migrate()); await server.insert("user-1", migrate());
  assert.equal((await server.list("user-1")).length, migrate().length);
});

test("M7 progress kept on a device without login is imported once, all flagged for a check", () => {
  const evs = C.legacyToEvents("user-1", legacy, { at: AT, tz: "UTC", batch: "guest1", from: "guest" });
  const e = C.createEngine({ tz: "UTC", events: evs });
  assert.equal(e.counts().needsCheck, Object.keys(legacy.srs).length);
});

test("M8 the legacy copy written for rollback still lists every answered word", () => {
  const e = C.createEngine({ tz: "America/New_York", events: migrate() });
  e.answer("review", true, AT + 1000);
  const snap = e.snapshot();
  ["claimedOk", "claimedNo", "learning", "review", "mastered"].forEach(w => assert.ok(snap.srs[w], w));
  assert.equal(snap.srs.clicked, undefined, "never-answered words are not shown as learned after a rollback");
  assert.equal(snap.units["basic:0"].stars, 2);
});

test("M9 an empty or missing old row migrates to nothing", () => {
  assert.deepEqual(C.legacyToEvents("u", null, { at: AT }), []);
  assert.deepEqual(C.legacyToEvents("u", { srs: {}, log: {} }, { at: AT }), []);
});
