# A's Saturday (formerly A's SAT Words) — project brief for Claude Code

## 절대 규칙 (Absolute rules) — 모든 작업에 적용, 다른 규칙보다 우선
Recorded 2026-11-15 by the owner after the US parent pilot. Where the current code breaks a rule, the gap is tracked in `AUDIT.md` until fixed.

1. 사용자의 학습 진행도는 어떤 배포, 콘텐츠 업데이트, 코드 변경으로도 삭제·초기화되면 안 된다.
2. 진행도의 단일 진실 원천은 Supabase DB다. localStorage는 오프라인 캐시로만 쓰고, 빈 로컬 상태가 서버 데이터를 덮어쓰면 안 된다.
3. 진행도 초기화는 사용자의 명시적 이중 확인 후 '새 라운드 시작'으로만 가능하며 이전 기록은 보관한다.
4. 단어 학습 상태는 사용자의 명시적 응답으로만 변한다. Skip, Next, 화면 이동, 시간 경과, 진행 인덱스 이동은 단어를 '완료/숙달'로 만들지 않는다.
5. 단어 상태 전이는 하나의 상태 머신으로 정의하고(new → learning → review → mastered, 오답 시 강등) 모든 전이를 사유와 함께 이벤트 로그에 기록한다. `STATE_MACHINE.md`로 문서화한다.
6. 유닛/레슨 완료 판정은 소속 단어의 실제 상태에서 계산한다. 진행 위치나 날짜로 추론하지 않는다.
7. '오늘'의 판정은 사용자의 저장된 IANA 시간대 기준이다. 일일 목표 리셋이 학습 진행도에 영향을 주면 안 된다.
8. 사용자 식별은 정식 로그인(이메일/매직링크)이다. 익명 세션에 진행도를 저장하지 않는다.
9. DB 스키마 변경은 마이그레이션 파일로만 하고 데이터 손실이 없어야 한다.
10. 콘텐츠(단어, 정의, 예문)는 자체 작성물만 사용한다. 외부 단어장이나 기출 문구를 복사하지 않는다.
11. 기능 구현 후 반드시 테스트를 작성·실행하고 결과를 보고한다. 테스트 없이 '완료'라고 말하지 않는다.
12. 불확실한 점은 추측하지 말고 가정을 명시하거나 질문한다.

Working agreement for the stabilization work (Phases 0–4): finish one phase, report (changed files, test results, remaining risks, next plan) and stop until the owner says "계속". Any change to pilot users' data needs the owner's approval first. No native app (web/PWA only). Payments are out of scope.

## What this is
A paid web app (PWA) for Digital SAT vocabulary: 350 "Basic" words, 15 minutes a day, parent report in Settings › Parent.
Brand (owner 2026-12-23): **A's Saturday** · Vocabulary Booster. Rules for the name, slogan and the only allowed SAT® wording are in `docs/brand-and-content-policy.md` (checked by `tests/brand.test.mjs`). Vocabulary only: no SAT question practice. Seller of record in Korea: 주식회사 위누 (Weenu Co., Ltd.), contact **asat@weenu.com** (owner 2026-11-28: one address for everything A's SAT: contact, admin, report sender, sign-in emails).
Story: built by two students, Aina and Evon, with their mom and AI (owner 2026-12-23: these first names may be used; never a surname, school, age or photo).

## Stack
- `public/` static site, no build step. `index.html` = landing (EN / 한국어 / 中文), `app/index.html` = the app (all 350 words embedded as JSON).
- Progress (Phase 1, 2026-11-28): append-only event log `public.learning_events`; word states are computed by `public/app/core.js` (one state machine, see `STATE_MACHINE.md`). Unit membership is frozen in `public/app/units.js`, word IDs in `content/word-ids.json` (append-only). The app also writes a computed copy into `public.progress` for rollback.
- Tests: `npm test` (Node built-in runner, no dependencies). `BUGFIX.md` has the results.
- E2E: `npm run e2e` (Playwright, Chromium + WebKit at 375px) runs the real app against `tests/browser/fake-supabase.js`, never production.
- Measurement (Phase 2): `public/app/metrics.js` → `public.analytics_events` (insert-only, device id + account id, no email/typed text/IP) and `public.survey_responses`. Switch: `metricsEnabled` + `metricsFrom` in `public/config.js` (privacy policy update posted 2026-11-28, effective and measurement starts 2026-12-05 KST). Admin dashboard `/admin/` calls `admin_metrics()`; admins are listed in `public.admins` (okmihoagain@gmail.com, asat@weenu.com).
- Product family (owner, 2026-11-28; SAT-named subject apps and question practice are out of scope since 2026-12-23, see docs/brand-and-content-policy.md): one app per subject, not one app with a subject menu. "A's SAT Words" (this app, /app/) now; later "A's SAT Reading", "A's SAT Grammar", "A's SAT Math", each its own simple PWA under sat.weenu.com/<subject>/ with the same 3 tabs. Shared: one Supabase project, one account (same origin, so one sign-in), one brand. Each learning/payment/measurement record must say which app it belongs to (add this in Phase 4 schema work; Words-only data needs no change today). Parent weekly email combines all apps into one report.
- UI principle (owner, 2026-11-28): used every day, so it must stay simple and never look childish. Mascot only on sign-in and "goal done"; one flat primary button per screen; no highlighter marks or playful decorations.
- Level names shown to users (owner, 2026-11-28): **Essential 350 · Challenge 300 · Advanced 450** (never "Basic" in user-facing text; internal set ids stay basic/challenge/extra). Program = Essential + Challenge; advanced course = Advanced 450.
- Brand (owner, 2026-12-23, replaces the 2026-11-28 "A's SAT Words" name and "Your Saturday Boost" catchphrase): name "A's Saturday", slogan "Learn with friends. Cheer from parents. Free Saturday." Bundle ID com.weenu.saturday. Storage keys (`as-sat-*`) and the internal question type `sat` keep their names so saved progress survives. Mascot "A" art: `G:\공유 드라이브\2. 프로젝트\[AsSAT]\SAT 마스코트 A` (PNG). Colors navy #1B2556, gold #F2B630, cream #FBF5EA.
- `public/config.js` = runtime settings. Empty `supabaseUrl` => local demo mode (purchases simulated in localStorage).
- Supabase: email link + 6-digit code auth, tables `learning_events`, `profiles`, `parent_links`, `progress` (legacy copy), `entitlements`, `payments` (migrations in `supabase/migrations/`, RLS on).
- Supabase Edge Functions: `paddle-webhook` (verifies Paddle signature, grants/revokes access) and `guarantee` (44-day promise).
- Paddle Billing (merchant of record): Paddle.js v2 overlay checkout, `customData.user_id` links the purchase to the Supabase user.

## Business rules (do not change without asking)
- Free trial: Units 1–3 (first 30 words). Units 4–35 locked until paid.
- 3-month program: +90 days access (stacks on top of an active period). Launch price $29 / 39,000원, regular $39 / 49,000원.
- Review pass: +30 days, $7.99 / 9,900원. One-time payments only. No subscriptions.
- Plan: the 15-minute plan is 10 new words a day (one unit a day), so 350 words take 35 days (changed from 8 words / 44 days on 2026-10-03 by the owner).
- 44-day promise: after day 44 from `program_start`, if not all 350 words started AND study days (days with answers or new words) in that window >= 35 (raised from 30 on 2026-10-03) => +30 days, once. Decided server-side only.
- Entitlements are written ONLY by the two edge functions (service role). Clients can read their own row, never write it.
- Refund policy shown to users: within 7 days if units beyond the trial were not used.
- **Owner decisions 2026-11-28 (apply when the Challenge 300 content ships; until then the rules above stay live):**
  - 3-month program = **650 words** (Basic 350 + Challenge 300, units 1–65), still 10 new words a day: 65 study days, about 81 days with rest days, inside the 90-day access.
  - **Access = 1 year** (was 90 days) with an in-app **90-day study plan** for commitment (day N of 90, expected finish date, streak, Friday parent report).
  - **No conditional promise** any more (the 44-day promise and the later "650 in 90 days" idea are both dropped; remove the guarantee logic, texts and terms when switching).
  - **Advanced course (replaces the review pass)**: opens Extra 450 (units 66–110) for good, and if less than 3 months of access remain, extends access to 3 months from the purchase date. Price **$29 / 39,000원** (owner changed from $39 the same day).
  - **Bundle** program + advanced course sold from the start: **$59 / 79,000원**.
  - Content production (owner 2026-11-28): path B — the owner generates drafts in Claude chat with the prompts, saves them to `G:\공유 드라이브\2. 프로젝트\[AsSAT]\content-drafts\`, cross-reviews with two other AIs; Claude runs the checks, fixes and merges. Prompts for owner-run generation live in `docs/content-review/prompts/`.
  - Paddle vendor account approved 2026-11-28. Order (owner): finish the 650-word switch first, THEN ask the owner again before the Paddle live cutover (branch `go-live`). Never cut over without that second confirmation.
  - No real buyers yet (pilot used test cards only), so no grandfathering is needed.

## Content rules
- Word content lives in `content/words.json` (Phase 4, one entry per word: id, app, set, order, unit, pos, senses, examples, difficulty, roots, synonyms, antonyms, context, status). Run `node scripts/build-content.mjs` to validate it and regenerate `public/app/words.js` (never edit words.js by hand). Rules are in `content/validate.mjs`. Do not edit definitions or example sentences without being asked.
- Keep the license notices: NAWL (CC BY-SA 4.0), WordNet 3.0 © Princeton (full notice in the app's "Sources and licenses"), and the College Board non-affiliation line in the landing footer.
- Use "A's Saturday" instead of "we/저희/我们" in marketing copy. The mom's letter stays first person.
- Word list (owner, 2026-11-28, then narrowed the same day): one ordered list; the program teaches the first 650 (Basic then Challenge), Extra 450 follows as the advanced course. Originally "one list of 1,100 words", source = `G:\공유 드라이브\2. 프로젝트\[AsSAT]\SAT_Vocabulary_Master_List_v0.3.xlsx` (Word List sheet; Basic 350 there is identical to the app). Basic keeps the app's current definitions and sentences.
- Phase 4 content job (owner, 2026-11-28): first the 300 Challenge words (program), the 450 Extra words before the advanced course opens. Claude writes, for each word, an original learner definition per sense and **10 original example sentences per word** (2 each in History, Science, Literature, Social science, Current affairs), using the Basic pipeline: automated checks (word present once, 15–35 words, no near-duplicates, no 7-word overlap with outside texts), a separate grading pass, and a 5–10% human sample review. WordNet definitions and classic sentences in that workbook are reference only and must not be copied (rule 10).

## Secrets
- `config.js` may contain only public values: Supabase URL, anon key, Paddle client-side token, price IDs.
- Never put the Supabase service-role key or the Paddle webhook secret in `public/` or in git. They live in Supabase function secrets.

## Launch plan (work through in order, confirm with the owner at each step)
1. Supabase: create or pick the project, apply `supabase/schema.sql` as a migration, deploy both functions
   (`paddle-webhook` with JWT verification OFF, `guarantee` with it ON). Put URL + anon key into `config.js`.
2. Auth: Site URL = production domain; Redirect URLs include `http://localhost:3000/app/` and `https://<domain>/app/`.
   Brand the magic-link email as "A's Saturday".
3. Local test: `npx serve public -l 3000`, sign in, study, confirm a row appears in `progress`.
4. Paddle sandbox (owner creates the account at sandbox-vendors.paddle.com): two products/prices with KRW overrides,
   client-side token, notification destination -> `https://<ref>.supabase.co/functions/v1/paddle-webhook`
   for `transaction.completed`, `adjustment.created`, `adjustment.updated`. Set function secrets
   `PADDLE_WEBHOOK_SECRET`, `PADDLE_PRICE_PROGRAM`, `PADDLE_PRICE_EXTENSION`.
5. End-to-end sandbox tests: buy program -> units unlock; buy review pass -> +30 days; approved refund -> access reduced;
   promise: set `program_start` 45 days back on a test user and call `guarantee`.
6. Deploy `public/` (Vercel or Cloudflare Pages), connect domain, approve the domain in Paddle, update Supabase auth URLs.
7. Before going live: replace `public/legal/*` with reviewed documents, native-speaker check of Chinese copy,
   switch `paddleEnv` to "production" with production token and price IDs.
