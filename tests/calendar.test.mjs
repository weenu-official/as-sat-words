// Calendar subscription feed (Phase 3)
import test from "node:test";
import assert from "node:assert/strict";
import { buildCalendar } from "../functions/cal/[token].js";

const token = "3f2a1b4c-1111-4222-8333-944455556666";

test("K1 one repeating daily event at the chosen time, with an alert and a link back to the app", () => {
  const ics = buildCalendar({ token, time: "19:45", now: Date.parse("2026-12-01T10:00:00Z") });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.trimEnd().endsWith("END:VCALENDAR"));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(ics, /\r\nDTSTART:20261201T194500\r\n/, "floating local time: 7:45 pm wherever the phone is");
  assert.match(ics, /\r\nRRULE:FREQ=DAILY\r\n/);
  assert.match(ics, /BEGIN:VALARM[\s\S]*TRIGGER:PT0M[\s\S]*END:VALARM/);
  assert.match(ics, /src=calendar/);
});

test("K2 the event keeps the same UID when the time changes, so the calendar moves it instead of adding a second one", () => {
  const a = buildCalendar({ token, time: "20:00" }), b = buildCalendar({ token, time: "07:30" });
  const uid = s => /UID:(.+)\r\n/.exec(s)[1];
  assert.equal(uid(a), uid(b));
  assert.ok(!uid(a).includes(token), "the full secret token is not repeated inside the file");
});
