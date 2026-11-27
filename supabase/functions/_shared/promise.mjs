// 44-day completion promise, decided from learning events (or the old progress row for users not migrated yet).
// Shared by the guarantee Edge Function (Deno) and the Node tests.
export const PROMISE_DAYS = 44, MIN_STUDY_DAYS = 35, EXTRA_DAYS = 30, TOTAL_WORDS = 350;
const DAY = 86_400_000;

// events: rows from public.learning_events (kind, word, correct, local_day, data)
// legacy: the old progress.state (only used when there are no events)
export function judgePromise({ events = [], legacy = null, programStart, words }) {
  const start = new Date(programStart), end = new Date(start.getTime() + PROMISE_DAYS * DAY);
  // study days are the student's local dates; allow one day of time-zone slack at each end
  const from = new Date(start.getTime() - DAY).toISOString().slice(0, 10);
  const to = new Date(end.getTime() + DAY).toISOString().slice(0, 10);
  const inWindow = d => d >= from && d < to;
  const wordSet = words ? new Set(words) : null;
  const studied = new Set(), started = new Set(), firstSeen = new Set();

  if (events.length) {
    for (const e of [...events].sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")))) {
      const d = String(e.local_day || e.day || "").slice(0, 10);
      if (e.kind === "answer") { if (e.word) started.add(e.word); if (inWindow(d)) studied.add(d); }
      if ((e.kind === "seen" || e.kind === "claim_known" || e.kind === "answer") && e.word && !firstSeen.has(e.word)) { firstSeen.add(e.word); if (inWindow(d)) studied.add(d); }
      if (e.kind === "migrated" && e.word) { firstSeen.add(e.word); const x = e.data || {}; if ((x.right || 0) + (x.wrong || 0) > 0) started.add(e.word); }
      if (e.kind === "legacy_day" && inWindow(d)) { const x = e.data || {}; if ((x.a || 0) > 0 || (x.n || 0) > 0) studied.add(d); }
    }
  } else if (legacy) {
    for (const [w, r] of Object.entries(legacy.srs || {})) if ((r.r || 0) + (r.w || 0) > 0) started.add(w);   // answered at least once
    for (const [d, L] of Object.entries(legacy.log || {})) if (inWindow(d) && ((L.a || 0) > 0 || (L.n || 0) > 0)) studied.add(d);
  }
  const startedCount = [...started].filter(w => !wordSet || wordSet.has(w)).length;
  const status = startedCount >= (wordSet ? wordSet.size : TOTAL_WORDS) ? "completed" : studied.size >= MIN_STUDY_DAYS ? "extended" : "not_eligible";
  return { status, studyDays: studied.size, started: startedCount, endsAt: end.toISOString() };
}
