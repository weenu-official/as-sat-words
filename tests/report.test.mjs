// Parent reports (Phase 3): timing per time zone, numbers, coaching line, emails in en / ko / zh.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { due, reminderDue, newsDue, NEWS, localParts, recipient, langOf, stats, render, coachLine, T, LANGS } from "../supabase/functions/_shared/report.mjs";
const require = createRequire(import.meta.url);
const C = require("../public/app/core.js");
const W = Array.from({ length: 30 }, (_, i) => "w" + String(i + 1).padStart(2, "0"));
const UNITS = [W.slice(0, 10), W.slice(10, 20), W.slice(20, 30)];

const prof = o => ({ weekly_report: true, daily_summary: false, timezone: "America/New_York", ...o });
const at = s => Date.parse(s);

test("R1 weekly report is due at Friday 5 pm in each family's own time zone", () => {
  // Friday 2026-12-04, 17:00 in New York = 22:00 UTC
  assert.deepEqual(due(prof(), at("2026-12-04T22:00:00Z")), [{ kind: "weekly", period: "W2026-12-04", day: "2026-12-04" }]);
  assert.deepEqual(due(prof(), at("2026-12-04T21:59:00Z")), [], "16:59 in New York: not yet");
  assert.deepEqual(due(prof({ timezone: "America/Los_Angeles" }), at("2026-12-04T22:00:00Z")), [], "14:00 in Los Angeles");
  assert.equal(due(prof({ timezone: "America/Los_Angeles" }), at("2026-12-05T01:00:00Z"))[0].period, "W2026-12-04", "17:00 Friday in LA is Saturday in UTC");
  assert.equal(due(prof({ timezone: "Asia/Seoul" }), at("2026-12-04T08:00:00Z"))[0].period, "W2026-12-04", "17:00 Friday in Seoul");
});

test("R2 a missed run still sends later that evening, but never on another day", () => {
  assert.equal(due(prof(), at("2026-12-05T02:00:00Z"))[0].period, "W2026-12-04", "21:00 Friday NY: catch-up");
  assert.deepEqual(due(prof(), at("2026-12-05T04:00:00Z")), [], "23:00 Friday NY: window closed");
  assert.deepEqual(due(prof(), at("2026-12-03T22:00:00Z")), [], "Thursday");
});

test("R3 daily summary at 8 pm, only when turned on; the same period key all evening (one email a day)", () => {
  const p = prof({ weekly_report: false, daily_summary: true });
  assert.deepEqual(due(p, at("2026-12-02T00:59:00Z")), [], "19:59 NY");
  const a = due(p, at("2026-12-02T01:00:00Z")), b = due(p, at("2026-12-02T03:30:00Z"));
  assert.equal(a[0].period, "D2026-12-01"); assert.equal(b[0].period, a[0].period);
  assert.deepEqual(due(prof({ weekly_report: false }), at("2026-12-02T01:00:00Z")), [], "both off: nothing");
});

test("R4 report address: the parent's address if set, otherwise the account email", () => {
  assert.equal(recipient({ report_email: "mom@example.com" }, "kid@example.com"), "mom@example.com");
  assert.equal(recipient({ report_email: "" }, "kid@example.com"), "kid@example.com");
  assert.equal(recipient({ report_email: "not an email" }, "kid@example.com"), "kid@example.com");
  assert.equal(langOf({ report_lang: "zh" }), "zh"); assert.equal(langOf({ report_lang: "fr" }), "en");
});

// a week of study: answers on Mon..Fri (2026-11-30 .. 12-04), New York time
function week() {
  const e = C.createEngine({ tz: "America/New_York", units: UNITS });
  const days = ["2026-11-24", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  days.forEach((d, k) => { const t = at(d + "T20:00:00Z");
    W.slice(0, 10).forEach((w, i) => e.answer(w, !(w === "w03" && k > 1), t + i * 30000)); });
  e.recordUnitTest(0, 10, at("2026-12-04T21:00:00Z"));
  return e.history().map(ev => ({ id: ev.id, kind: ev.kind, word: ev.word, correct: ev.correct, retry: !!ev.retry, unit_test: !!ev.unitTest,
    at: new Date(ev.at).toISOString(), local_day: ev.day, round: ev.round || 1, data: ev.data || {} }));
}

test("R5 weekly numbers: study days, minutes, learned, accuracy, missed words and milestones", () => {
  const st = stats({ C, units: UNITS, rows: week(), tz: "America/New_York", day: "2026-12-04", kind: "weekly" });
  assert.equal(st.studyDays, 5);
  assert.deepEqual(st.days.map(d => d.on), [false, false, true, true, true, true, true]);
  assert.ok(st.minutes >= 20 && st.minutes <= 30, "about 5 min a day: " + st.minutes);
  assert.equal(st.answers, 50);
  assert.equal(st.missed[0], "w03");
  assert.ok(st.learned >= 9, "answered right on 2+ days: " + st.learned);
  assert.ok(st.milestones.some(m => m.type === "unit" && m.n === 1), "unit 1 test passed this week");
  assert.ok(st.milestones.some(m => m.type === "streak" && m.n === 3));
});

test("R6 the coaching line follows the week and is written in the parent's language", () => {
  const base = { studyDays: 0 };
  assert.match(coachLine(base, "en", "Sam"), /No study|quiet week/);
  assert.match(coachLine({ studyDays: 7 }, "ko", "민지"), /민지/);
  assert.match(coachLine({ studyDays: 5 }, "zh", "小明"), /小明/);
  assert.match(coachLine({ studyDays: 3 }, "ko", "민지"), /3일/);
});

test("R7b Korean phrases never put a particle right after the name (이/가, 은/는, 을/를, 와/과 depend on the name)", () => {
  Object.values(T.ko.coach).flat().forEach(ph => assert.ok(!/\{n\}(이|가|은|는|을|를|와|과)/.test(ph), ph));
  [T.ko.weeklySubject, T.ko.dailySubject, T.ko.weekTitle, T.ko.dailyTitle].forEach(ph => assert.ok(!/\{n\}(이|가|은|는|을|를|와|과)/.test(ph), ph));
});

test("R7 every language has every phrase", () => {
  const keys = o => Object.keys(o).sort();
  LANGS.forEach(l => { assert.deepEqual(keys(T[l]), keys(T.en), l);
    assert.deepEqual(keys(T[l].coach), keys(T.en.coach), l + " coach");
    Object.values(T[l].coach).forEach(v => assert.equal(v.length, 2)); });
});

const links = { app: "https://sat.weenu.com/app/?src=email_weekly", unsub: { weekly: "https://sat.weenu.com/unsubscribe?t=TOK&k=weekly", daily: "https://sat.weenu.com/unsubscribe?t=TOK&k=daily", all: "https://sat.weenu.com/unsubscribe?t=TOK&k=all" } };

test("R8 the email is in the chosen language, has the unsubscribe links and a postal address", () => {
  const st = stats({ C, units: UNITS, rows: week(), tz: "America/New_York", day: "2026-12-04", kind: "weekly" });
  const en = render({ st, lang: "en", name: "Sam", links }), ko = render({ st, lang: "ko", name: "민지", links }), zh = render({ st, lang: "zh", name: "", links });
  assert.equal(en.subject, `Sam's week: 5 of 7 days, ${st.minutes} min`);
  assert.equal(ko.subject, `민지의 이번 주: 7일 중 5일, ${st.minutes}분`);
  assert.match(zh.subject, /^孩子本周/);
  [en, ko, zh].forEach(m => { assert.ok(m.html.includes("k=weekly") && m.html.includes("k=all")); });
  assert.ok(en.text.includes("Weenu Co., Ltd.") && zh.text.includes("Weenu Co., Ltd."));
  assert.ok(ko.text.includes("주식회사 위누") && ko.html.includes("서울특별시 성동구 성덕정길 87"), "Korean email: 주식회사 위누");
  assert.ok(ko.html.includes("주간 리포트 그만 받기"));
});

test("R9 names are escaped in the email", () => {
  const st = stats({ C, units: UNITS, rows: [], tz: "UTC", day: "2026-12-04", kind: "weekly" });
  const m = render({ st, lang: "en", name: "<b>x</b>", links });
  assert.ok(!m.html.includes("<b>x</b>")); assert.ok(m.html.includes("&lt;b&gt;x&lt;/b&gt;"));
  assert.equal(st.studyDays, 0); assert.equal(st.accuracy, null);
});

test("R10 daily summary: today's numbers only", () => {
  const st = stats({ C, units: UNITS, rows: week(), tz: "America/New_York", day: "2026-12-03", kind: "daily" });
  assert.equal(st.answers, 10);
  const m = render({ st, lang: "en", name: "Sam", links });
  assert.match(m.subject, /^Sam today: studied \d+ min$/);
  assert.ok(m.html.includes("k=daily"));
  const none = stats({ C, units: UNITS, rows: week(), tz: "America/New_York", day: "2026-11-29", kind: "daily" });
  assert.equal(render({ st: none, lang: "ko", name: "민지", links }).subject, "민지의 오늘: 아직 학습 전");
});

test("R11 local time parts follow the zone (DST-safe through Intl)", () => {
  assert.deepEqual(localParts(at("2026-12-04T22:00:00Z"), "America/New_York"), { day: "2026-12-04", weekday: 5, hour: 17, minute: 0 });
  assert.deepEqual(localParts(at("2026-07-03T21:00:00Z"), "America/New_York"), { day: "2026-07-03", weekday: 5, hour: 17, minute: 0 }, "summer time");
});

test("R12 push reminder: at the chosen local time, once a day, skipped when the student already studied", () => {
  const p = { push_reminder: true, remind_time: "20:30", timezone: "America/Los_Angeles" };
  assert.equal(reminderDue(p, at("2026-12-02T04:29:00Z"), false), null, "20:29 LA");
  assert.deepEqual(reminderDue(p, at("2026-12-02T04:30:00Z"), false), { kind: "reminder", period: "R2026-12-01", day: "2026-12-01" });
  assert.equal(reminderDue(p, at("2026-12-02T06:00:00Z"), false).period, "R2026-12-01", "22:00: still inside the 2-hour window");
  assert.equal(reminderDue(p, at("2026-12-02T06:31:00Z"), false), null, "22:31: window closed");
  assert.equal(reminderDue(p, at("2026-12-02T04:45:00Z"), true), null, "already studied today");
  assert.equal(reminderDue({ ...p, push_reminder: false }, at("2026-12-02T04:45:00Z"), false), null, "turned off");
  assert.equal(reminderDue({ ...p, timezone: "Asia/Seoul" }, at("2026-12-01T11:30:00Z"), false).period, "R2026-12-01", "20:30 in Seoul");
});

test("R13 the student's name, English words, brand and catchphrase are marked so mail apps never translate them", () => {
  const st = stats({ C, units: UNITS, rows: week(), tz: "America/New_York", day: "2026-12-04", kind: "weekly" });
  const ko = render({ st, lang: "ko", name: "Evon", links });
  const nt = x => `<span translate="no" class="notranslate">${x}</span>`;
  assert.ok(ko.html.includes(nt("Evon") + "의 이번 주"), "name in the title");
  assert.ok(ko.html.includes(nt("w03")), "missed words stay English");
  assert.ok(ko.html.includes(nt("A&#39;s Saturday") + " 열기"), "button keeps the brand");
  assert.ok(ko.html.includes(nt("Learn with friends. Cheer from parents. Free Saturday.")), "slogan stays English");
  assert.ok(!ko.html.includes("Weenu Co., Ltd."));
});

test("R20 news push: once per account, 16:00 to 19:59 local, only between the from and until days, only with reminders on", () => {
  const p = { push_reminder: true, timezone: "Asia/Seoul" };
  assert.deepEqual(newsDue(p, at("2026-12-30T07:00:00Z")), { kind: "milestone", period: NEWS.id }, "16:00 Seoul on the first day");
  assert.equal(newsDue(p, at("2026-12-30T06:59:00Z")), null, "15:59: too early");
  assert.equal(newsDue(p, at("2026-12-30T11:00:00Z")), null, "20:00: the reminder's hour, not the news");
  assert.equal(newsDue(p, at("2026-12-29T08:00:00Z")), null, "before the from day");
  assert.equal(newsDue(p, at("2027-01-07T08:00:00Z")), null, "after the until day");
  assert.equal(newsDue({ ...p, push_reminder: false }, at("2026-12-30T08:00:00Z")), null, "reminders turned off: no news push");
  assert.ok(!/SAT®|에이/.test(NEWS.title + NEWS.body) && NEWS.title.length <= 40, "short, plain text");
});
