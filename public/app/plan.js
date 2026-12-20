// Goal date -> new words per day, and how long a day takes with reviews (renewal, owner 2026-12-20).
// Pure functions on day numbers (days since 1970-01-01 in the student's time zone), shared by the app and the tests.
// Display only: the goal never changes progress, unlocks or access (CLAUDE.md rules 6 and 7).
(function (root) {
  "use strict";
  const MIN_DAILY = 3, MAX_DAILY = 30, REST_EVERY = 7;   // one rest day a week, like the streak rule
  // A word answered right every time comes back 1, 3 and 7 days after it is introduced (it is mastered on day 7,
  // core.js RULES), then every 30 days. Wrong answers add more; MIN_REVIEW covers that with a 15% margin.
  const REVIEW_AFTER = [1, 3, 7, 37, 67, 97, 127, 157, 187, 217, 247, 277, 307, 337];
  const MIN_NEW = 0.6, MIN_REVIEW = 0.2 * 1.15;           // minutes per new word and per review (same as the Today screen)

  // study days from today to the goal day, both included, with one rest day in every 7
  function studyDays(today, goal) {
    const n = goal - today + 1;
    if (n <= 0) return 0;
    return n - Math.floor(n / REST_EVERY);
  }
  const isRest = (today, d) => (d - today + 1) % REST_EVERY === 0;   // every 7th day from today is a rest day

  // new words per day so that `left` unseen words are all met by the goal day
  function dailyFor(left, today, goal) {
    const sd = studyDays(today, goal);
    if (!sd) return { ok: false, reason: "past", studyDays: 0 };
    if (!left) return { ok: true, daily: 0, need: 0, studyDays: sd, done: true };
    const need = Math.ceil(left / sd);
    return { ok: need <= MAX_DAILY, reason: need > MAX_DAILY ? "tight" : null, need,
      daily: Math.max(MIN_DAILY, Math.min(MAX_DAILY, need)), studyDays: sd, roomy: need < MIN_DAILY };
  }

  // the first goal day that needs no more than MAX_DAILY new words a day
  function earliestGoal(left, today) {
    let g = today;
    while (dailyFor(left, today, g).need > MAX_DAILY) g++;
    return g;
  }

  // Simulate the days ahead: `daily` new words on study days until `left` runs out, plus the reviews already
  // scheduled (`scheduled`: {dayNumber: count}). Reviews that fall on a rest day move to the next day.
  // Returns minutes per study day: average and busiest, until every word is met (at least 14 days).
  function estimate({ daily, left, today, scheduled = {}, horizon }) {
    const reviews = {};
    Object.keys(scheduled).forEach(d => { const k = Math.max(today, +d); reviews[k] = (reviews[k] || 0) + scheduled[d]; });
    let remaining = left, last = today, mins = [];
    const end = horizon || today + 400;
    for (let d = today; d <= end; d++) {
      let r = reviews[d] || 0;
      if (isRest(today, d)) { reviews[d + 1] = (reviews[d + 1] || 0) + r; continue; }
      const n = Math.min(daily, remaining); remaining -= n;
      n && REVIEW_AFTER.forEach(o => { reviews[d + o] = (reviews[d + o] || 0) + n; });
      mins.push({ day: d, n, r, m: n * MIN_NEW + r * MIN_REVIEW });
      if (n) last = d;
      if (!remaining && d >= Math.max(last, today + 13)) break;
    }
    const span = mins.filter(x => x.day <= Math.max(last, today + 13));
    const avg = span.reduce((a, x) => a + x.m, 0) / Math.max(1, span.length);
    const peak = span.reduce((a, x) => Math.max(a, x.m), 0);
    return { avg: Math.max(1, Math.round(avg)), peak: Math.max(1, Math.round(peak)), finish: last, days: span };
  }

  // minutes-per-day choice the rest of the app understands (reminders, Today goal bar): nearest option at or above
  function minutesFor(avg, opts) { return opts.find(m => m >= avg) || opts[opts.length - 1]; }

  const api = { MIN_DAILY, MAX_DAILY, REST_EVERY, REVIEW_AFTER, studyDays, dailyFor, earliestGoal, estimate, minutesFor };
  root.ASPlan = api;
  if (typeof module === "object") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
