// Guardian accounts (owner 2026-12-29): docs/design/guardian-accounts.md
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { summaryOf, mailText, stats } from "../supabase/functions/_shared/report.mjs";
import { pickIntent } from "../supabase/functions/_shared/iap.mjs";
const require = createRequire(import.meta.url);
const C = require("../public/app/core.js");
const read = f => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const SQL = read("supabase/migrations/20270101000000_guardian_accounts.sql");
const HTML = read("public/app/index.html"), G = read("public/app/guardian.js");

const st = { days: [{ day: "2027-01-04", on: false }, { day: "2027-01-05", on: true }], studyDays: 1, minutes: 12, learned: 40, total: 650, accuracy: 80, missed: ["candid"], streak: 1 };
const NOW = Date.parse("2027-01-05T12:00:00Z"), di = C.dayIndex, ld = t => C.localDay(t, "UTC");

test("G1 free trial: the guardian sees only the name, studied today and the week dots; no numbers", () => {
  const s = summaryOf({ st, ent: null, name: "Mia", day: "2027-01-05", now: NOW, dayIndex: di, localDay: ld });
  assert.equal(s.paid, false); assert.equal(s.studiedToday, true);
  for (const k of ["minutes", "learned", "accuracy", "missed", "streak", "studyDays", "plan"]) assert.ok(!(k in s), k + " must not be sent in the free trial");
});
test("G2 paid: numbers and the 90-day plan day come from program_start", () => {
  const ent = { program_start: "2027-01-01T09:00:00Z", expires_at: "2028-01-01T09:00:00Z" };
  const s = summaryOf({ st, ent, name: "Mia", day: "2027-01-05", now: NOW, dayIndex: di, localDay: ld });
  assert.equal(s.paid, true); assert.equal(s.learned, 40); assert.deepEqual(s.plan, { day: 5, over: false });
  const late = summaryOf({ st, ent, name: "Mia", day: "2027-04-15", now: NOW, dayIndex: di, localDay: ld });
  assert.equal(late.plan.over, true);
  const expired = summaryOf({ st, ent: { ...ent, expires_at: "2027-01-02T00:00:00Z" }, name: "Mia", day: "2027-01-05", now: NOW, dayIndex: di, localDay: ld });
  assert.equal(expired.paid, false); assert.ok(!("learned" in expired));
});
test("G3 the summary works on a real log (stats -> summaryOf)", () => {
  const units = [["a", "b"]], rows = [{ id: "1", kind: "answer", word: "a", correct: true, at: "2027-01-05T10:00:00Z", local_day: "2027-01-05", data: {} }];
  const s = summaryOf({ st: stats({ C, units, rows, tz: "UTC", day: "2027-01-05", kind: "weekly" }), ent: null, name: "", day: "2027-01-05", now: NOW, dayIndex: di, localDay: ld });
  assert.equal(s.days.length, 7); assert.equal(s.studiedToday, true);
});
test("G4 emails: no prices, no checkout links, the button only opens the app; names are escaped", () => {
  for (const [kind, langs] of [["link", ["en"]], ["unlock", ["en", "ko", "zh"]]]) for (const lang of langs) {
    const m = mailText(kind, lang, { label: "<b>Grandma</b>", name: "Mia", link: "https://sat.weenu.com/app/?src=" + kind });
    assert.doesNotMatch(m.text + m.html, /[$₩¥€]|\d+[,.]\d{3}|price|paddle|checkout|buy|원|元/i, kind + "/" + lang);
    assert.doesNotMatch(m.html, /<b>Grandma/); assert.match(m.html, /Open A's Saturday/);
    assert.doesNotMatch(m.subject + m.text, /SAT(?! ?urday)|에이즈/);
  }
});
test("G5 gift purchase: the newest unused intent of the same kind within the hour", () => {
  const t = s => new Date(NOW - s * 1000).toISOString();
  const I = [{ kind: "program", created_at: t(3000), student_id: "a" }, { kind: "program", created_at: t(60), student_id: "b" }, { kind: "bundle", created_at: t(10), student_id: "c" },
    { kind: "program", created_at: t(5), student_id: "d", used_tx: "tx1" }, { kind: "program", created_at: t(4000), student_id: "e" }];
  assert.equal(pickIntent(I, "program", NOW).student_id, "b");
  assert.equal(pickIntent(I, "advanced", NOW), null);
  assert.equal(pickIntent(I.slice(4), "program", NOW), null);   // too old: no grant, payment kept unmatched
});
test("G6 migration: additive, RLS on new tables, linked parents lose raw event access, client writes go through functions", () => {
  assert.doesNotMatch(SQL, /drop\s+table|drop\s+column|truncate|delete\s+from\s+public\.(learning_events|profiles|progress|entitlements|payments)\b/i);
  for (const t of ["guardian_requests", "unlock_requests", "purchase_intents"]) assert.match(SQL, new RegExp(`alter table public\\.${t} enable row level security`, "i"));
  assert.match(SQL, /drop policy if exists "events: read own or linked student"/i);
  assert.doesNotMatch(SQL, /create policy[^;]*on public\.learning_events[^;]*parent_links/is);
  assert.match(SQL, /revoke insert, update, delete on public\.parent_links from (anon, )?authenticated/i);
  assert.match(SQL, /'not_guardian'/); assert.match(SQL, /'no_guardian'/);
  assert.match(SQL, /revoke[^;]*account_id_by_email[^;]*from[^;]*authenticated/i);
});
test("G7 app: students never see a buy button in the store app; guardian accounts can't study", () => {
  assert.match(HTML, /actions&&window\.ASNative&&ASNative\.on&&!GUARD\.legacy\(\)/);
  assert.match(HTML, /if\(GUARD\.on\(\)\)\{GUARD\.render\(\);return\}/);
  assert.match(G, /customData: \{ user_id: cur, payer_id: USER\.id, kind \}/);
  assert.match(G, /start_guardian_purchase/);
  assert.doesNotMatch(G, /startSession|onEvent\(|learning_events/);   // a guardian never writes progress
  assert.doesNotMatch(HTML + G, /에이즈/);
});
test("G8 legal pages: guardian accounts posted and effective 2026-12-29 (owner chose same day), students don't pay, in all three languages", () => {
  const t = read("public/legal/terms.html"), p = read("public/legal/privacy.html"), r = read("public/legal/refund.html");
  assert.match(r, /Effective December 29, 2026 \(posted December 29, 2026/); assert.match(r, /2026년 12월 29일 \(게시일: 2026년 12월 29일/); assert.match(r, /自?2026年12月29日/);
  // terms and privacy were re-posted 2026-12-31 for the PIN removal; the guardian change stays listed as the earlier change
  for (const x of [t, p]) { assert.match(x, /Earlier change \(December 29, 2026\):<\/b>/); assert.match(x, /이전 变更|이전 변경 안내\(2026년 12월 29일 게시·시행\)/); assert.match(x, /此前的变更（2026年12月29日）/); }
  assert.match(t, /Students don't pay\./); assert.match(t, /학생은 결제하지 않습니다\./); assert.match(t, /学生无需付款。/);
  assert.match(p, /Guardian connection \(optional\)/); assert.match(p, /보호자 연결\(선택\)/); assert.match(p, /监护人关联（可选）/);
  assert.match(p, /pending requests are deleted after 90 days/); assert.match(p, /잠금 해제 요청과 앱 결제 시작 기록: 30일/);
  assert.match(p, /리포트 메일, 보호자 연결 안내 메일, 잠금 해제 요청 메일 발송/);
  assert.doesNotMatch(t + p + r, /에이즈/);
});
test("G9 notify: the scheduled run needs the cron secret from Vault; the secret is made in the database, never written in git", () => {
  const m = read("supabase/migrations/20270102000000_notify_cron_secret.sql"), n = read("supabase/functions/notify/index.ts");
  assert.match(m, /vault\.create_secret\(replace\(gen_random_uuid\(\)/);
  assert.match(m, /'x-cron-secret', \(select decrypted_secret from vault\.decrypted_secrets where name = 'notify_cron_secret'\)/);
  assert.match(m, /revoke all on function public\.notify_secret_ok\(text\) from public, anon, authenticated/);
  assert.doesNotMatch(m, /[0-9a-f]{32}/i, "no literal secret");
  const gate = n.indexOf('admin.rpc("notify_secret_ok"'), run = n.indexOf('from("profiles")\n    .select("user_id,timezone');
  assert.ok(gate > 0 && run > gate, "secret check comes before the scheduled run");
  assert.match(n, /if \(okSecret !== true\) return json\(\{ error: "forbidden" \}, 403\)/);
});
test("G10 guardian accounts open on the date in config (the terms' effective date), and the app checks it everywhere it matters", () => {
  assert.match(read("public/config.js"), /guardianFrom: "2026-12-29T00:00:00\+09:00"/);
  assert.match(G, /const live = \(\) => !CFG\.guardianFrom \|\| Date\.now\(\) >= Date\.parse\(CFG\.guardianFrom\)/);
  assert.match(G, /const on = \(\) => live\(\) &&/); assert.match(G, /const legacy = \(\) => !live\(\) \|\|/);
  assert.match(HTML, /s\.role==="parent"&&GUARD\.live\(\)\?\{role:"parent"\}/);
  assert.match(HTML, /\$\{GUARD\.live\(\)\?`<button class="srow" data-tab-go="family">/);
});
