// Parent reports (Phase 3): when each family is due, the numbers, the coaching line and the email itself.
// Pure functions: the Edge Function `notify` and the Node tests both use this file.
// Everything a parent reads is in the language the parent chose in the app (en / ko / zh).

export const LANGS = ["en", "ko", "zh"];
export const WEEKLY = { weekday: 5, hour: 17 };   // Friday 5 pm, the family's own time zone ("for a happy Saturday")
export const DAILY = { hour: 20 };                // 8 pm
const CATCH_UP_HOURS = 6;                         // if a run is missed, still send within this many hours
const DAY = 864e5;

/* ---------------------------------------------------------------- time in the family's zone */
export function localParts(now, tz) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz || "UTC", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" });
  const p = {}; f.formatToParts(new Date(now)).forEach(x => { p[x.type] = x.value; });
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { day: `${p.year}-${p.month}-${p.day}`, weekday: wd, hour: +p.hour % 24, minute: +p.minute };
}
const addDays = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

// Which reports are due for this family right now. `period` is the dedupe key: one report per period.
export function due(profile, now) {
  const tz = profile.timezone || "UTC", out = [];
  const t = localParts(now, tz);
  if (profile.weekly_report) {
    // Friday 17:00-22:59, or the first hours of Saturday if the Friday runs were missed
    const fri = t.weekday === WEEKLY.weekday && t.hour >= WEEKLY.hour && t.hour < WEEKLY.hour + CATCH_UP_HOURS ? t.day : null;
    if (fri) out.push({ kind: "weekly", period: "W" + fri, day: fri });
  }
  if (profile.daily_summary && t.hour >= DAILY.hour && t.hour < Math.min(24, DAILY.hour + CATCH_UP_HOURS)) out.push({ kind: "daily", period: "D" + t.day, day: t.day });
  return out;
}

// daily study reminder (web push): at the chosen local time, within 2 hours, once a day, only if not studied yet today
export function reminderDue(profile, now, studiedToday) {
  if (!profile.push_reminder || studiedToday) return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(profile.remind_time || "20:00"); if (!m) return null;
  const t = localParts(now, profile.timezone || "UTC"), at = +m[1] * 60 + +m[2], cur = t.hour * 60 + t.minute;
  return cur >= at && cur < at + 120 ? { kind: "reminder", period: "R" + t.day, day: t.day } : null;
}
export const PUSH_TEXT = { title: "A's Saturday", body: "Today's words are ready. 5 minutes counts." };

// One-time news push to devices that turned on reminders: once per account, in the late afternoon of the
// student's own day (16:00 to 19:59, before the usual 20:00 reminder), only between the from and until days.
export const NEWS = { id: "news-2026-12-saturday", from: "2026-12-30", until: "2027-01-06",
  title: "A new name: A's Saturday", body: "Same words, same progress. New look, weekday checks for your team, and cheers from parents.",
  url: "/app/?src=push_news" };
export function newsDue(profile, now, news = NEWS) {
  if (!profile.push_reminder || !news) return null;
  const t = localParts(now, profile.timezone || "UTC");
  if (t.day < news.from || t.day > news.until || t.hour < 16 || t.hour >= 20) return null;
  return { kind: "milestone", period: news.id };   // notification_log allows these kinds; the period makes it once per account
}

export const recipient = (profile, accountEmail) => {
  const e = (profile.report_email || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : accountEmail;
};
export const langOf = p => (LANGS.includes(p && p.report_lang) ? p.report_lang : "en");

/* ---------------------------------------------------------------- numbers */
// database row -> engine event (same mapping as the app)
export const fromRow = r => ({ id: r.id, kind: r.kind, word: r.word || undefined, correct: r.correct, retry: r.retry, unitTest: r.unit_test,
  unitTestNew: !!(r.data && r.data.unitTestNew), from: r.from_state, to: r.to_state, reason: r.reason, at: Date.parse(r.at),
  day: String(r.local_day).slice(0, 10), round: r.round, session: r.session, data: r.data || {} });

// study time: gaps between cards and answers on the same day, each gap capped at 2 minutes (same rule as the app)
export function studyMs(events, fromDay, toDay) {
  const evs = events.filter(e => (e.kind === "answer" || e.kind === "seen" || e.kind === "claim_known") && e.day >= fromDay && e.day <= toDay).sort((a, b) => a.at - b.at);
  let ms = 0;
  for (let k = 0; k < evs.length; k++) { const gap = k ? evs[k].at - evs[k - 1].at : 0; ms += (k && evs[k].day === evs[k - 1].day && gap <= 120000) ? gap : 20000; }
  return ms;
}
const LEARNED_MARKS = [50, 100, 175, 250, 350, 500, 650, 800, 950, 1100], STREAK_MARKS = [3, 7, 14, 30];

export function stats({ C, units, rows, tz, day, kind }) {
  const events = rows.map(fromRow);
  const words = units.flat();
  const from = kind === "daily" ? day : addDays(day, -6);
  const eng = C.createEngine({ tz, units, events });
  const before = C.createEngine({ tz, units, events: events.filter(e => e.day < from) });
  const now = eng.counts(words), was = before.counts(words);
  const learned = now.review + now.mastered, learnedBefore = was.review + was.mastered;
  const inWin = events.filter(e => e.day >= from && e.day <= day);
  const answers = inWin.filter(e => e.kind === "answer"), correct = answers.filter(e => e.correct).length;
  const studied = new Set(eng.studyDays().filter(d => d >= from && d <= day));
  const days = []; for (let k = 6; k >= 0; k--) { const d = addDays(day, -k); days.push({ day: d, on: studied.has(d) }); }
  // streak ending today (or yesterday), no rest-day allowance: kept simple for a report
  const all = new Set(eng.studyDays()); let streak = 0, d = all.has(day) ? day : addDays(day, -1);
  while (all.has(d)) { streak++; d = addDays(d, -1); }
  let streakBefore = 0; d = addDays(from, -1); while (all.has(d)) { streakBefore++; d = addDays(d, -1); }
  const wrong = {}; answers.filter(e => !e.correct).forEach(e => { wrong[e.word] = (wrong[e.word] || 0) + 1; });
  const missed = Object.keys(wrong).filter(w => eng.stateOf(w) !== "mastered").sort((a, b) => wrong[b] - wrong[a] || a.localeCompare(b)).slice(0, 3);
  const milestones = [];
  LEARNED_MARKS.forEach(m => { if (learnedBefore < m && learned >= m) milestones.push({ type: "learned", n: m }); });
  // a streak mark counts for the week it was crossed in (the streak before the window was still below it)
  STREAK_MARKS.forEach(m => { if (streak >= m && streakBefore < m) milestones.push({ type: "streak", n: m }); });
  inWin.filter(e => e.kind === "unit_test" && e.data && e.data.stars > 0).forEach(e => {
    const u = (e.data.unit | 0) + 1; if (!milestones.some(x => x.type === "unit" && x.n === u)) milestones.push({ type: "unit", n: u }); });
  return {
    kind, from, to: day, days, studyDays: studied.size, minutes: Math.round(studyMs(events, from, day) / 60000),
    answers: answers.length, correct, accuracy: answers.length ? Math.round(correct / answers.length * 100) : null,
    newWords: inWin.filter(e => e.kind === "seen" || e.kind === "claim_known").length,
    learned, learnedBefore, mastered: now.mastered, total: words.length, missed, streak, milestones,
  };
}

/* ---------------------------------------------------------------- words a parent reads */
export const T = {
  en: {
    student: "Your student", weeklySubject: "{n}'s week: {d} of 7 days, {m} min", dailySubject: "{n} today: {s}",
    studiedToday: "studied {m} min", notToday: "no study yet",
    weekTitle: "{n}'s week", dailyTitle: "{n} today",
    days: "Study days", time: "Time studied", progress: "Words learned", acc: "Accuracy", missed: "Often missed this week",
    answers: "Questions answered", newWords: "New words", none: "No study yet",
    milestones: "This week's milestones", mLearned: "{n} words learned", mStreak: "{n}-day streak", mUnit: "Unit {n} test passed",
    open: "Open A's Saturday", minutes: "{m} min", of: "{a} of {b}",
    footer: "You get this email because reports are on in A's Saturday (Settings › Parent).",
    unsubWeekly: "Stop weekly reports", unsubDaily: "Stop daily summaries", unsubAll: "Stop all report emails",
    tag: "Learn with friends. Cheer from parents. Free Saturday.",
    company: "Weenu Co., Ltd. · 2F, 87 Seongdeokjeong-gil, Seongdong-gu, Seoul, Korea",
    weekdays: ["S", "M", "T", "W", "T", "F", "S"],
    coach: {
      zero: ["No study yet this week. Five minutes tomorrow morning is a good restart for {n}.", "A quiet week. Ask {n} to pick one time tomorrow for a 5-minute session."],
      low: ["{d} study day this week. A short session tomorrow keeps {n} moving.", "{n} got started this week. Saturday is a good day to add one more session."],
      mid: ["{d} study days this week. Ask {n} which word was the hardest.", "Solid week: {d} days. Ask {n} to use one new word at dinner."],
      high: ["{d} study days this week. Tell {n} you noticed the effort, not just the score.", "{n} studied on {d} days. A steady habit like this is what moves the score."],
      full: ["Every day this week. Tell {n} you noticed the effort.", "Seven days in a row. That's a real habit; let {n} know you're proud."],
    },
  },
  ko: {
    student: "학생", weeklySubject: "{n}의 이번 주: 7일 중 {d}일, {m}분", dailySubject: "{n}의 오늘: {s}",
    studiedToday: "{m}분 학습", notToday: "아직 학습 전",
    weekTitle: "{n}의 이번 주", dailyTitle: "{n}의 오늘",
    days: "학습한 날", time: "학습 시간", progress: "익힌 단어", acc: "정답률", missed: "이번 주 자주 틀린 단어",
    answers: "푼 문제", newWords: "새 단어", none: "아직 학습 기록이 없습니다",
    milestones: "이번 주에 이룬 것", mLearned: "단어 {n}개 익힘", mStreak: "{n}일 연속 학습", mUnit: "유닛 {n} 테스트 통과",
    open: "A's Saturday 열기", minutes: "{m}분", of: "{b}개 중 {a}개",
    footer: "A's Saturday에서 리포트 받기를 설정하셔서 보내 드리는 메일입니다 (Settings › Parent).",
    unsubWeekly: "주간 리포트 그만 받기", unsubDaily: "일일 요약 그만 받기", unsubAll: "리포트 메일 모두 그만 받기",
    tag: "Learn with friends. Cheer from parents. Free Saturday.",
    company: "주식회사 위누 · 서울특별시 성동구 성덕정길 87, 2층",
    weekdays: ["일", "월", "화", "수", "목", "금", "토"],
    coach: {
      zero: ["이번 주에는 아직 학습 기록이 없습니다. 내일 5분만이라도 시작할 수 있도록 {n}에게 응원의 한마디를 건네 주세요.", "이번 주는 학습을 쉬어 갔습니다. 내일 5분 학습할 시간을 함께 정해 보시길 권합니다."],
      low: ["이번 주 학습일은 {d}일입니다. 내일 5분만이라도 이어서 공부할 수 있도록 {n}에게 응원의 한마디를 건네 주세요.", "이번 주 {d}일 학습했습니다. 주말에 한 번 더 학습하면 흐름을 이어 갈 수 있습니다."],
      mid: ["이번 주 학습일은 {d}일입니다. 가장 어려웠던 단어가 무엇이었는지 {n}에게 물어봐 주세요.", "이번 주 {d}일 학습했습니다. 저녁 식사 때 새로 배운 단어를 하나 써 보자고 {n}에게 제안해 보세요."],
      high: ["이번 주 학습일은 {d}일입니다. 점수보다 꾸준히 노력한 점을 {n}에게 칭찬해 주세요.", "이번 주 {d}일 학습했습니다. 이런 꾸준함이 실제 점수를 바꿉니다."],
      full: ["이번 주 {d}일 모두 학습했습니다. 매일 이어 온 노력을 {n}에게 꼭 칭찬해 주세요.", "{d}일 연속 학습입니다. 학습 습관이 자리를 잡았습니다. 자랑스럽다고 {n}에게 말해 주세요."],
    },
  },
  zh: {
    student: "孩子", weeklySubject: "{n}本周：7天中学习{d}天，{m}分钟", dailySubject: "{n}今天：{s}",
    studiedToday: "学习了{m}分钟", notToday: "还没有学习",
    weekTitle: "{n}本周学习情况", dailyTitle: "{n}今天的学习",
    days: "学习天数", time: "学习时间", progress: "已掌握单词", acc: "正确率", missed: "本周常错单词",
    answers: "答题数", newWords: "新单词", none: "还没有学习记录",
    milestones: "本周达成", mLearned: "已掌握{n}个单词", mStreak: "连续学习{n}天", mUnit: "通过第{n}单元测试",
    open: "打开 A's Saturday", minutes: "{m}分钟", of: "{b}个中的{a}个",
    footer: "您收到此邮件，是因为在 A's Saturday 中开启了学习报告（Settings › Parent）。",
    unsubWeekly: "停止接收每周报告", unsubDaily: "停止接收每日摘要", unsubAll: "停止接收所有报告邮件",
    tag: "Learn with friends. Cheer from parents. Free Saturday.",
    company: "Weenu Co., Ltd. · 2F, 87 Seongdeokjeong-gil, Seongdong-gu, Seoul, Korea",
    weekdays: ["日", "一", "二", "三", "四", "五", "六"],
    coach: {
      zero: ["本周还没有学习记录。明天早上花5分钟，帮{n}重新开始吧。", "这一周比较安静。和{n}一起定一个明天学习5分钟的时间吧。"],
      low: ["本周学习了{d}天。明天再学一小会儿，就能保持节奏。", "{n}本周已经开始学习了。周六可以鼓励{n}再学一次。"],
      mid: ["本周学习了{d}天。问问{n}哪个单词最难。", "不错的一周（{d}天）。晚饭时请{n}用一个新单词说句话。"],
      high: ["本周学习了{d}天。告诉{n}，您看到了努力，而不只是分数。", "{n}学习了{d}天。这样的坚持才会真正提高分数。"],
      full: ["本周每天都学习了。告诉{n}您看到了这份努力。", "连续学习7天，已经养成了习惯。告诉{n}您为他骄傲。"],
    },
  },
};
const fill = (s, v) => s.replace(/\{(\w)\}/g, (_, k) => (v[k] != null ? v[k] : ""));
const KEEP = ["Learn with friends. Cheer from parents. Free Saturday.", "A&#39;s Saturday"];
const nt = h => `<span translate="no" class="notranslate">${h}</span>`;
// escape, then mark the brand and catchphrase (and the name, when given) so mail apps never translate them
function safe(text, name) {
  let h = esc(text);
  const marks = [];
  const mark = x => { marks.push(nt(x)); return "\u0000" + (marks.length - 1) + "\u0000"; };
  if (name) { const en = esc(name); h = h.split(en).join(mark(en)); }
  KEEP.forEach(k => { h = h.split(k).join(mark(k)); });
  return h.replace(/\u0000(\d+)\u0000/g, (_, i) => marks[+i]);
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function coachLine(st, lang, name, seed = 0) {
  const L = T[LANGS.includes(lang) ? lang : "en"], d = st.studyDays;
  const key = d === 0 ? "zero" : d <= 2 ? "low" : d <= 4 ? "mid" : d <= 6 ? "high" : "full";
  const list = L.coach[key];
  return fill(list[Math.abs(seed) % list.length], { n: name, d });
}
const milestoneText = (m, L) => fill(m.type === "learned" ? L.mLearned : m.type === "streak" ? L.mStreak : L.mUnit, { n: m.n });

// links: { app, unsub: { weekly, daily, all } }
export function render({ st, lang, name, links, seed = 0 }) {
  const L = T[LANGS.includes(lang) ? lang : "en"];
  const n = (name || "").trim() || L.student;
  const weekly = st.kind === "weekly";
  const subject = weekly ? fill(L.weeklySubject, { n, d: st.studyDays, m: st.minutes })
    : fill(L.dailySubject, { n, s: st.answers || st.newWords ? fill(L.studiedToday, { m: st.minutes }) : L.notToday });
  const coach = weekly ? coachLine(st, lang, n, seed) : "";
  const rows = weekly
    ? [[L.days, `${st.studyDays} / 7`], [L.time, fill(L.minutes, { m: st.minutes })], [L.progress, fill(L.of, { a: st.learned, b: st.total })], [L.acc, st.accuracy == null ? "–" : st.accuracy + "%"]]
    : [[L.time, fill(L.minutes, { m: st.minutes })], [L.answers, String(st.answers)], [L.newWords, String(st.newWords)], [L.acc, st.accuracy == null ? "–" : st.accuracy + "%"]];
  const unsub = weekly ? [[L.unsubWeekly, links.unsub.weekly]] : [[L.unsubDaily, links.unsub.daily]];
  unsub.push([L.unsubAll, links.unsub.all]);
  const ink = "#1C1A18", muted = "#6E6862", rule = "#EEE8DC", yel = "#F2C230", bg = "#F4EFE4";   // design v11: ink and yellow
  const dayCells = weekly ? st.days.map(x => {
    const wd = L.weekdays[new Date(x.day + "T00:00:00Z").getUTCDay()];
    return `<td align="center" style="padding:0 3px"><div style="width:30px;height:30px;line-height:30px;border-radius:8px;background:${x.on ? yel : "#EFE8DA"};color:${ink};font-weight:800;font-size:14px">${x.on ? "&#10003;" : "&nbsp;"}</div><div style="font-size:11px;color:${muted};margin-top:3px">${esc(wd)}</div></td>`; }).join("") : "";
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;background:${bg};font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${ink}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td align="left"><span style="display:inline-block;background:${yel};color:${ink};font-size:12px;font-weight:700;letter-spacing:.08em;padding:8px 14px 6px;border-radius:10px 10px 0 0">${weekly ? "WEEKLY" : "TODAY"}</span></td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-top:5px solid ${yel};border-radius:0 16px 16px 16px">
<tr><td style="padding:20px 22px 6px"><div style="font-size:13px"><span style="display:inline-block;background:${yel};color:${ink};font-weight:800;padding:3px 6px;border-radius:3px 0 0 3px">${nt("A's")}</span><span style="display:inline-block;background:#FFFDF8;color:${ink};padding:3px 7px;border-left:2px solid ${yel}">${nt("Saturday")}</span></div>
<h1 style="margin:10px 0 0;font-size:22px;line-height:1.3;color:${ink}">${safe(fill(weekly ? L.weekTitle : L.dailyTitle, { n }), n)}</h1></td></tr>
${weekly ? `<tr><td style="padding:14px 19px 4px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${dayCells}</tr></table></td></tr>` : ""}
<tr><td style="padding:10px 22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows.map(r => `<tr><td style="padding:8px 0;border-bottom:1px solid ${rule};font-size:14px;color:${muted}">${esc(r[0])}</td><td align="right" style="padding:8px 0;border-bottom:1px solid ${rule};font-size:15px;font-weight:700">${esc(r[1])}</td></tr>`).join("")}
</table></td></tr>
${st.milestones.length && weekly ? `<tr><td style="padding:6px 22px"><div style="font-size:13px;font-weight:700">${esc(L.milestones)}</div><div style="font-size:14px;margin-top:4px">${st.milestones.map(m => esc(milestoneText(m, L))).join(" · ")}</div></td></tr>` : ""}
${st.missed.length ? `<tr><td style="padding:6px 22px"><div style="font-size:13px;font-weight:700">${esc(L.missed)}</div><div style="font-size:15px;font-weight:700;margin-top:4px">${nt(st.missed.map(esc).join(", "))}</div></td></tr>` : ""}
${coach ? `<tr><td style="padding:10px 22px"><div style="border-top:1px solid ${rule};padding-top:12px;font-size:14px;line-height:1.5">${safe(coach, n)}</div></td></tr>` : ""}
<tr><td style="padding:10px 22px 22px"><a href="${esc(links.app)}" style="display:inline-block;background:${ink};color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 18px;border-radius:12px">${safe(L.open)} &rarr;</a></td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td style="padding:14px 8px;font-size:12px;line-height:1.6;color:${muted}">
${nt(esc(L.tag))}<br>${safe(L.footer)}<br>${unsub.map(u => `<a href="${esc(u[1])}" style="color:${muted}">${esc(u[0])}</a>`).join(" · ")}<br>
${esc(L.company)} · asat@weenu.com
</td></tr></table></td></tr></table></body></html>`;
  const text = [fill(weekly ? L.weekTitle : L.dailyTitle, { n }), "", ...rows.map(r => `${r[0]}: ${r[1]}`),
    ...(st.milestones.length && weekly ? ["", L.milestones + ": " + st.milestones.map(m => milestoneText(m, L)).join(", ")] : []),
    ...(st.missed.length ? ["", L.missed + ": " + st.missed.join(", ")] : []), ...(coach ? ["", coach] : []),
    "", L.open + ": " + links.app, "", L.footer, ...unsub.map(u => `${u[0]}: ${u[1]}`), L.company + " · asat@weenu.com"].join("\n");
  return { subject, html, text };
}

/* ---------------------------------------------------------------- guardian accounts (owner 2026-12-29) */
// What a connected guardian sees: numbers only, never answer-by-answer records. Same stats() as the report emails.
export function summaryOf({ st, ent, name, day, now, dayIndex, localDay, planDays = 90 }) {
  const paid = !!(ent && ent.expires_at && Date.parse(ent.expires_at) > now);
  let plan = null;
  if (paid && ent.program_start) {
    const d = dayIndex(day) - dayIndex(localDay(Date.parse(ent.program_start))) + 1;
    plan = { day: Math.max(1, d), over: d > planDays };
  }
  const base = { name: name || "", paid, expiresAt: (ent && ent.expires_at) || null, advanced: !!(ent && ent.advanced_start),
    studiedToday: !!(st.days.length && st.days[st.days.length - 1].on), days: st.days };
  if (!paid) return base;   // free trial: the guardian sees only whether the child studied today (owner default 2026-12-29)
  return { ...base, studyDays: st.studyDays, minutes: st.minutes, learned: st.learned, total: st.total,
    accuracy: st.accuracy, missed: st.missed, streak: st.streak, plan };
}

// Two short emails. No prices and no payment links (store rules): they only say to open the app.
const GM = {
  link: {
    en: v => ({ s: `${v.label} wants to see your progress`, b: `${v.label} asked to connect to your A's Saturday account. They would see your study days, minutes and tricky words, and could send cheers. They can't study or change anything.\n\nOpen A's Saturday to allow it or say not now.` }),
  },
  unlock: {
    en: v => ({ s: `${v.name || "Your child"} asked you to unlock A's Saturday`, b: `${v.name || "Your child"} asked you to unlock more words on A's Saturday.\n\nOpen A's Saturday and sign in with this email to see the request.` }),
    ko: v => ({ s: `${v.name || "자녀"}가 A's Saturday 잠금 해제를 부탁했어요`, b: `${v.name || "자녀"}가 A's Saturday에서 단어를 더 열어 달라고 부탁했어요.\n\nA's Saturday를 열고 이 이메일로 로그인하면 요청을 볼 수 있어요.` }),
    zh: v => ({ s: `${v.name || "您的孩子"}请您解锁 A's Saturday`, b: `${v.name || "您的孩子"}请您在 A's Saturday 上解锁更多单词。\n\n打开 A's Saturday，用这个邮箱登录即可查看请求。` }),
  },
};
export function mailText(kind, lang, v) {
  const set = GM[kind] || GM.unlock, f = set[lang] || set.en, m = f(v);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const html = `<!doctype html><html><body style="margin:0;background:#F4EFE4;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1C1A18">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-top:5px solid #F2C230;border-radius:16px">
<tr><td style="padding:22px"><h1 style="margin:0 0 12px;font-size:20px">${esc(m.s)}</h1>${m.b.split("\n\n").map(p => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${esc(p)}</p>`).join("")}
<a href="${esc(v.link)}" style="display:inline-block;background:#1C1A18;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 18px;border-radius:12px">Open A's Saturday &rarr;</a></td></tr></table>
<p style="font-size:12px;color:#6E6862">Weenu Co., Ltd. · asat@weenu.com</p></td></tr></table></body></html>`;
  return { subject: m.s, text: m.b + "\n\n" + v.link, html };
}
