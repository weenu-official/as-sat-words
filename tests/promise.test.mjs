// 44-day promise decided from events (guarantee Edge Function logic).
import test from "node:test";
import assert from "node:assert/strict";
import { judgePromise } from "../supabase/functions/_shared/promise.mjs";

const start = "2026-10-01T00:00:00Z";
const day = n => new Date(Date.parse(start) + n * 864e5).toISOString().slice(0, 10);
const words = Array.from({ length: 20 }, (_, i) => "w" + i);

test("P1 seeing cards or 'I know this' alone does not count as starting a word", () => {
  const events = words.flatMap((w, i) => [{ kind: "seen", word: w, local_day: day(0) }, { kind: "claim_known", word: w, local_day: day(0) }]);
  const r = judgePromise({ events, programStart: start, words });
  assert.equal(r.started, 0);
  assert.notEqual(r.status, "completed");
});

test("P2 35 study days inside the 44-day window earns the extension", () => {
  const events = Array.from({ length: 35 }, (_, i) => ({ kind: "answer", word: "w0", correct: true, local_day: day(i) }));
  assert.equal(judgePromise({ events, programStart: start, words }).status, "extended");
  assert.equal(judgePromise({ events: events.slice(0, 34), programStart: start, words }).status, "not_eligible");
});

test("P3 answering every word means the program is completed", () => {
  const events = words.map(w => ({ kind: "answer", word: w, correct: false, local_day: day(1) }));
  assert.equal(judgePromise({ events, programStart: start, words }).status, "completed");
});

test("P4 migrated history counts: legacy study days and answered words", () => {
  const events = [
    ...Array.from({ length: 35 }, (_, i) => ({ kind: "legacy_day", local_day: day(i), data: { a: 3, n: 1 } })),
    { kind: "migrated", word: "w1", local_day: day(40), data: { right: 2, wrong: 0 } },
    { kind: "migrated", word: "w2", local_day: day(40), data: { right: 0, wrong: 0 } },
  ];
  const r = judgePromise({ events, programStart: start, words });
  assert.equal(r.studyDays, 35); assert.equal(r.started, 1); assert.equal(r.status, "extended");
});

test("P5 users not migrated yet fall back to the old row, counting answered words only", () => {
  const legacy = { srs: { w1: { r: 1, w: 0 }, w2: { r: 0, w: 0, k: 1 } }, log: { [day(1)]: { a: 2, n: 2 } } };
  const r = judgePromise({ events: [], legacy, programStart: start, words });
  assert.equal(r.started, 1); assert.equal(r.studyDays, 1);
});

test("P6 days outside the window do not count", () => {
  const events = Array.from({ length: 35 }, (_, i) => ({ kind: "answer", word: "w0", correct: true, local_day: day(i + 30) }));
  assert.equal(judgePromise({ events, programStart: start, words }).studyDays, 15);
});
