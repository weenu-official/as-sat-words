// Renewal (owner 2026-12-20): goal date -> new words a day and minutes with reviews; friend invites; student sign-up 14+.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const P = require("../public/app/plan.js");
const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const T = 20442;   // 2025-12-20 as a day number; any day works

test("R1 study days: both ends included, one rest day in every 7", () => {
  assert.equal(P.studyDays(T, T), 1);
  assert.equal(P.studyDays(T, T + 6), 6);
  assert.equal(P.studyDays(T, T + 13), 12);
  assert.equal(P.studyDays(T, T + 89), 78);
  assert.equal(P.studyDays(T, T - 1), 0, "a past goal has no study days");
});

test("R2 new words a day: enough to meet every word by the goal, kept between 3 and 30", () => {
  const r = P.dailyFor(650, T, T + 89);
  assert.equal(r.daily, 9); assert.ok(r.daily * r.studyDays >= 650); assert.ok(r.ok);
  const tight = P.dailyFor(650, T, T + 10);
  assert.equal(tight.reason, "tight"); assert.equal(tight.daily, 30); assert.ok(tight.need > 30);
  const roomy = P.dailyFor(20, T, T + 300);
  assert.ok(roomy.roomy); assert.equal(roomy.daily, 3);
  assert.deepEqual(P.dailyFor(0, T, T + 5).done, true);
  assert.equal(P.dailyFor(100, T, T - 3).reason, "past");
});

test("R3 the earliest goal that fits 30 words a day really fits, and the day before does not", () => {
  for (const left of [30, 350, 650, 1100]) {
    const g = P.earliestGoal(left, T);
    assert.ok(P.dailyFor(left, T, g).need <= 30, left + " fits");
    if (g > T) assert.ok(P.dailyFor(left, T, g - 1).need > 30, left + " one day earlier does not");
  }
});

test("R4 time estimate counts reviews: more than new words alone, busiest day at least the average", () => {
  const e = P.estimate({ daily: 10, left: 650, today: T });
  assert.ok(e.avg > Math.round(10 * 0.6), "reviews add time to the 6 minutes of new words");
  assert.ok(e.peak >= e.avg);
  assert.ok(e.avg >= 10 && e.avg <= 25, "10 a day lands near the 15-minute plan (" + e.avg + ")");
  // every word is met: 650 words at 10 a day, 6 study days a week
  assert.equal(e.days.reduce((a, d) => a + d.n, 0), 650);
  assert.ok(e.days.every(d => (d.day - T + 1) % 7 !== 0), "no study on rest days");
  // reviews already scheduled are included; ones on a rest day move to the next day
  const withBacklog = P.estimate({ daily: 10, left: 100, today: T, scheduled: { [T]: 40, [T + 6]: 30 } });
  const plain = P.estimate({ daily: 10, left: 100, today: T });
  assert.ok(withBacklog.days[0].r === plain.days[0].r + 40);
  assert.ok(withBacklog.days.find(d => d.day === T + 7).r >= 30);
});

test("R5 minutes for reminders: the nearest option at or above the estimate", () => {
  const O = [5, 10, 15, 20, 30, 45];
  assert.equal(P.minutesFor(13, O), 15); assert.equal(P.minutesFor(15, O), 15); assert.equal(P.minutesFor(80, O), 45);
});

test("R6 the migration only adds; invite tables are closed to clients and checked by the functions", () => {
  const sql = read("supabase/migrations/20261220000000_goal_invites.sql");
  assert.ok(!/drop column|drop table|delete from|truncate|update public\./i.test(sql), "nothing destructive");
  assert.match(sql, /add column if not exists target_date date/);
  assert.match(sql, /revoke all on public\.invite_codes, public\.referrals from anon, authenticated/);
  assert.match(sql, /check \(invitee_id <> inviter_id\)/);
  assert.match(sql, /interval '7 days'/, "only new accounts can join through an invite");
  assert.match(sql, /grant execute on function public\.my_invite_code\(\), public\.claim_invite\(text\), public\.my_invites\(\) to authenticated/);
});

test("R7 sign-up asks student or parent; students confirm 14+; purchases need the guardian box", () => {
  const app = read("public/app/index.html");
  assert.match(app, /data-role="student"/); assert.match(app, /data-role="parent"/);
  assert.match(app, /if\(mode==="new"&&signupRole==="student"&&!ageOk\)/);
  // returning users (owner 2026-12-29): "Welcome back" asks only the email and never creates an account
  assert.match(app, /Already have an account\?/); assert.match(app, /shouldCreateUser:mode==="new"/);
  assert.match(app, /id="guardianOk"/);
  assert.match(app, /const gk=document\.getElementById\("guardianOk"\);if\(gk&&!gk\.checked\)/);
  assert.ok(!/navigator\.contacts|contacts\.select\(/.test(app), "the app never reads the address book");
});

test("R8 landing is about the product (no family story); credits page has roles, period and verification, initials only", () => {
  const land = read("public/index.html");
  assert.ok(!/her daughter|my daughter|딸|女儿|id="story"/.test(land), "no family story on the landing page");
  assert.match(land, /<h1><span lang="en">Learn with friends\. Cheer from parents\. <span class="hl">Free Saturday\.<\/span>/);   // 2026-12-29 landing renewal: the slogan is the headline
  assert.match(land, /id="features"/); assert.match(land, /href="\/credits\.html"/);
  const cr = read("public/credits.html");
  for (const s of ["September to December 2026", "2026년 9월~12월", "Pilot testing", "Feature design", "asat@weenu.com"]) assert.ok(cr.includes(s), s);
  // owner 2026-12-23: the students' first names are shown on the credits page; never a surname
  assert.match(cr, /Aina and Evon wanted to study every day/); assert.match(cr, /Aina와 Evon이 엄마와 함께/);
  assert.ok(!/Aina|Evon/.test(land), "the landing page stays about the product");
  assert.ok(!/Evon Go|Aina Go|\b(Go|고)\s*(Aina|Evon)/.test(cr + read("docs/credits-record.md")), "no surname");
});

test("R9 terms and privacy: students 14+ may sign up, guardians pay, invites are badges only; 7 days' notice", () => {
  const t = read("public/legal/terms.html"), p = read("public/legal/privacy.html");
  assert.match(t, /만 14세 이상인 학생 본인/); assert.match(t, /유료 이용권은 부모 또는 법정대리인이 구매합니다/);
  assert.match(t, /금전이나 이용 기간을 주지 않습니다/); assert.match(t, /students? aged 14 or older/i);
  assert.match(t, /시행일: 2027년 1월 7일 \(게시일: 2026년 12월 31일/);   // parent PIN removed: posted 12-31, effective 7 days later
  assert.match(t, /리포트 이메일\(주간·일일\)은 학생 계정의 유료 이용 기간 중에 제공/); assert.match(t, /report emails are available while the student's account has paid access/);
  assert.match(p, /시행일: 2027년 1월 7일 \(게시일: 2026년 12월 31일/);
  assert.match(p, /초대한 계정과 초대받은 계정의 연결/); assert.match(p, /Sign-up and invites:/);
});

test("R10 parent report is paid: emails only for active entitlements; landing and parent area show a sample that leads to purchase", () => {
  const n = read("supabase/functions/notify/index.ts");
  assert.match(n, /from\("entitlements"\)\.select\("user_id"\)[\s\S]*?\.gt\("expires_at"/);
  assert.match(n, /filter\(\(p\) => paidSet\.has\(p\.user_id\)\)/, "scheduled run skips unpaid accounts");
  assert.match(n, /Report emails come with the program\./, "test email refused without paid access");
  const land = read("public/index.html");
  assert.ok(!/class="brand"[^>]*>A's SAT Words <span>650/.test(land), "no 650 next to the brand");
  assert.match(land, /보호자가 프로그램을 결제하면 열려요[\s\S]*?보호자 결제하고 부모 화면 열기[\s\S]*?\/img\/site\/parent\.webp/);   // parent row: real screen, paid note, purchase link
  const app = read("public/app/index.html");
  assert.match(app, /:parentPreviewHTML\(\)\}/); assert.match(app, /Unlock it in Plan below\./);
  const rp = app.indexOf("${reportsHTML()}"), gate = app.lastIndexOf("${paid()?", rp);
  assert.ok(gate > 0 && rp - gate < 600, "report-email settings sit inside the paid block");
});

test("R11 free access codes: additive migration, one per account, same access rule as a purchase, guessing limited", () => {
  const m = read("supabase/migrations/20261221000000_promo_access.sql");
  assert.ok(!/\b(drop table|drop column|delete from|truncate)\b/i.test(m), "additive only");
  assert.match(m, /revoke all on public\.promo_codes, public\.promo_redemptions, public\.promo_attempts from anon, authenticated/);
  assert.match(m, /if exists \(select 1 from promo_redemptions where user_id = uid\)/, "one code per account");
  assert.match(m, /interval '1 hour'\) >= 10/, "at most 10 wrong tries an hour");
  assert.match(m, /case when active then prev else now\(\) end\) \+ make_interval\(days => pc\.days\)/, "adds to active access, else from today");
  assert.match(m, /if pc\.kind = 'bundle' then adv := coalesce\(adv, now\(\)\)/);
  assert.match(m, /grant execute on function public\.redeem_promo\(text\) to authenticated/);
  const app = read("public/app/index.html");
  assert.match(app, /get\("gift"\)/); assert.match(app, /sb\.rpc\("redeem_promo"/); assert.match(app, /function giftFormHTML\(\)\{if\(paid\(\)\|\|DEMO\|\|\(window\.ASNative&&ASNative\.on\)\)return ""/);
  const t = read("public/legal/terms.html");
  assert.match(t, /무료 이용 코드는 계정당 1번만/); assert.match(t, /One free access code per account/);
});

test("R12 Paddle is live: production token and the live price IDs", () => {
  const c = read("public/config.js");
  assert.match(c, /paddleEnv: "production"/); assert.match(c, /paddleClientToken: "live_/);
  for (const id of ["pri_01m3tdc83rxaf13ma9dnqvgzka", "pri_01m9ph1d1h9dz4krk2bhvdd96c", "pri_01m9ph474m546n7ejsf12xv91v"]) assert.ok(c.includes(id), id);
  assert.ok(!/test_|pri_01m9pf/.test(c), "no sandbox values left");
});

test("R13 study groups: additive migration, members only, nothing shared before joining, no emails or answers, legal text", () => {
  const m = read("supabase/migrations/20261222000000_study_groups.sql");
  assert.ok(!/\b(drop table|drop column|truncate)\b/i.test(m), "additive only");
  assert.match(m, /revoke all on public\.study_groups, public\.group_members, public\.group_stats, public\.group_cheers from anon, authenticated/);
  assert.match(m, /where m\.group_id = p_group and exists \(select 1 from me\)/, "board only for members of that group");
  assert.match(m, /not exists \(select 1 from group_members where user_id = uid\) then return false/, "stats stored only while in a group");
  const board = m.slice(m.indexOf("function public.group_board"), m.indexOf("function public.cheer_member"));
  assert.ok(!/email|user_id'|answers|missed/.test(board), "the board never returns emails, account ids or answers");
  assert.match(m, />= 30 then return jsonb_build_object\('status','full'\)/); assert.match(m, />= 5 then return jsonb_build_object\('status','limit'\)/);
  const app = read("public/app/index.html");
  assert.match(app, /Never your email, answers or missed words\. You can leave anytime\./, "the join screen says what is shared");
  const t = read("public/legal/terms.html"), p = read("public/legal/privacy.html");
  assert.match(t, /스터디 그룹을 만들거나/); assert.match(t, /create a study group/);
  assert.match(p, /스터디 그룹\(선택\)/); assert.match(p, /Study groups \(optional\)/);
});

test("R14 weekly league: additive, opt-in, real members only, nickname filter, leave deletes, legal text", () => {
  const m = read("supabase/migrations/20261222000100_weekly_league.sql");
  assert.ok(!/\b(drop table|drop column|truncate)\b/i.test(m), "additive only");
  assert.match(m, /revoke all on public\.league_members, public\.league_weeks from anon, authenticated/);
  assert.match(m, /if nick is null then return jsonb_build_object\('joined', false\)/, "only members who joined see a league");
  assert.match(m, /if pr\.week_ms > 0 and rk <= 3 and n >= 2 then t := least\(5, t \+ 1\)/, "top 3 move up");
  assert.match(m, /elsif pr\.week_ms = 0 or \(n >= 8 and rk > n - 3\) then t := greatest\(1, t - 1\)/, "bottom 3 or no study move down");
  assert.match(m, /bucket, week_ms\)\s+values \(wk, uid, t, k \/ 20/, "20 a league");
  assert.match(m, /delete from league_weeks where user_id = auth\.uid\(\);\s+delete from league_members where user_id = auth\.uid\(\)/, "leaving deletes the records");
  assert.match(m, /k !~ '@' and k !~ '\[0-9\]\{6,\}'/, "no email or phone in nicknames");
  assert.ok(!/insert into league_members[^;]*'bot|fake/i.test(m), "no bots");
  const app = read("public/app/index.html");
  assert.match(app, /function raceHTML\(\)/); assert.match(app, /function paceLine\(\)/); assert.match(app, /Never your email, name, answers or missed words\. You can leave anytime\./);
  const t = read("public/legal/terms.html"), p = read("public/legal/privacy.html");
  assert.match(t, /주간 리그에 참여할 수 있습니다/); assert.match(t, /join the weekly league/);
  assert.match(p, /주간 리그\(선택\)/); assert.match(p, /Weekly league \(optional\)/);
});

test("R15 store apps: in-app purchase rules, webhook auth, account deletion, report, store rules in the app", async () => {
  const { rcDecision } = await import("../supabase/functions/_shared/iap.mjs");
  const P = { program: "asat_program_1y", advanced: "asat_advanced_1y", bundle: "asat_bundle_2y" };
  const uid = "0b6f1a2e-3c4d-4e5f-8a9b-0c1d2e3f4a5b";
  const ev = e => ({ event: { app_user_id: uid, product_id: "asat_program_1y", transaction_id: "1000", environment: "PRODUCTION", ...e } });
  assert.deepEqual(rcDecision(ev({ type: "NON_RENEWING_PURCHASE" }), P).action, "grant");
  assert.equal(rcDecision(ev({ type: "NON_RENEWING_PURCHASE" }), P).kind, "program");
  assert.equal(rcDecision(ev({ type: "NON_RENEWING_PURCHASE", product_id: "asat_bundle_2y" }), P).kind, "bundle");
  assert.equal(rcDecision(ev({ type: "NON_RENEWING_PURCHASE" }), P).txId, "rc:1000");
  assert.equal(rcDecision(ev({ type: "CANCELLATION" }), P).action, "refund");
  assert.equal(rcDecision(ev({ type: "NON_RENEWING_PURCHASE", product_id: "other" }), P).action, "ignore");
  assert.equal(rcDecision(ev({ type: "NON_RENEWING_PURCHASE", app_user_id: "$RCAnonymousID:abc", aliases: [] }), P).action, "ignore", "anonymous buyers never get access");
  assert.equal(rcDecision(ev({ type: "NON_RENEWING_PURCHASE", app_user_id: "$RCAnonymousID:abc", aliases: [uid] }), P).userId, uid);
  assert.equal(rcDecision(ev({ type: "TEST" }), P).action, "ignore");
  assert.equal(rcDecision(ev({ type: "NON_RENEWING_PURCHASE", environment: "SANDBOX" }), P).sandbox, true);
  const wh = read("supabase/functions/revenuecat-webhook/index.ts");
  assert.match(wh, /if \(!AUTH \|\| !same\(req\.headers\.get\("authorization"\)/, "webhook needs the shared secret");
  assert.match(wh, /eq\("transaction_id", d\.txId\)\.maybeSingle\(\);\s+if \(seen\) return/, "a purchase grants once");
  assert.match(wh, /grant\(ent, d\.kind/, "same access rules as the website");
  const del = read("supabase/functions/delete-account/index.ts");
  assert.match(del, /if \(body\?\.confirm !== "DELETE"\)/); assert.match(del, /auth\.admin\.deleteUser\(uid\)/); assert.match(del, /if \(!uid\) return/);
  const mig = read("supabase/migrations/20261223000000_app_store.sql");
  assert.ok(!/\b(drop table|drop column|truncate)\b/i.test(mig), "additive only");
  assert.match(mig, /revoke all on public\.ugc_reports from anon, authenticated/);
  const app = read("public/app/index.html"), nat = read("public/app/native.js");
  assert.match(app, /<script src="\/app\/native\.js"><\/script>/);
  assert.match(app, /if\(window\.ASNative&&ASNative\.on\)\{const m=document\.getElementById\("buyMsg"\),r=await ASNative\.buy/, "the apps buy through the store, never the web checkout");
  assert.match(app, /Delete my account/); assert.match(app, /Restore purchases/);
  assert.match(nat, /appUserID: userId/, "purchases are tied to the signed-in account");
  assert.ok(!/paddle/i.test(nat));
});

test("R16 legal text for the store apps: in-app purchase, RevenueCat, report, delete in Settings, store refunds", () => {
  const t = read("public/legal/terms.html"), p = read("public/legal/privacy.html"), r = read("public/legal/refund.html");
  assert.match(t, /앱 내 결제로 이용권을 살 수 있습니다/); assert.match(t, /in-app purchase/);
  assert.match(t, /계정 삭제\(Delete my account\)에서 직접 계정을 삭제/); assert.match(t, /Settings &gt; Delete my account/);
  assert.match(t, /닉네임을 신고하고 자기 기기에서 숨길 수/);
  assert.match(p, /RevenueCat, Inc\. \(미국\)/); assert.match(p, /<b>RevenueCat, Inc\.<\/b>/);
  assert.match(p, /<td>신고<\/td>/); assert.match(p, /계정 삭제 기록/);
  assert.match(r, /reportaproblem\.apple\.com/); assert.match(r, /6\. 앱에서 산 이용권/);
  for (const d of [t, p, r]) assert.match(d, /2026년 12월 2[89]일/);   // 12-28 store-app version, later re-posted (12-29 guardian, 12-31 PIN)
});

test("R17 store prep: reviewer password sign-in only for the configured review email; support page explains deletion", () => {
  const a = read("public/app/index.html"), c = read("public/config.js"), s = read("public/support.html");
  assert.match(c, /reviewEmail: "appreview@weenu\.com"/);
  assert.equal((a.match(/signInWithPassword/g) || []).length, 1);
  assert.match(a, /CFG\.reviewEmail&&v\.toLowerCase\(\)===CFG\.reviewEmail\.toLowerCase\(\)/);
  assert.match(s, /id="delete"/); assert.match(s, /Delete my account/); assert.match(s, /asat@weenu\.com/);
  assert.match(read("public/index.html"), /href="\/support\.html"/);
});

test("R18 review account grant: only appreview@weenu.com, all 1,100 words for 730 days, never overwrites", async () => {
  const { planReviewGrant } = await import("../scripts/grant-review-access.mjs");
  const now = Date.parse("2026-12-21T00:00:00Z"), U = [{ id: "u1", email: "kid@example.com" }, { id: "u2", email: "AppReview@weenu.com" }];
  const p = planReviewGrant(U, null, now);
  assert.equal(p.ok, true); assert.equal(p.userId, "u2"); assert.equal(p.row.user_id, "u2");
  assert.equal(p.row.expires_at, "2028-12-20T00:00:00.000Z");   // 730 days (2028 is a leap year) assert.ok(p.row.advanced_start); assert.ok(p.row.program_start);
  assert.equal(planReviewGrant([U[0]], null, now).ok, false);
  assert.equal(planReviewGrant(U, { expires_at: "2027-01-01" }, now).ok, false);
  assert.equal(planReviewGrant([...U, { id: "u3", email: "appreview@weenu.com" }], null, now).ok, false);
  const src = read("scripts/grant-review-access.mjs");
  assert.doesNotMatch(src, /\.upsert\(|\.delete\(|learning_events|console\.log\([^)]*key/);
});
