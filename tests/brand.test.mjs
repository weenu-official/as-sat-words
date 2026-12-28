// Rebrand to "A's Saturday" (owner 2026-12-23, docs/brand-and-content-policy.md).
// "SAT" may appear only in the one allowed description sentence and in the College Board non-affiliation notice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const has = (p) => existsSync(new URL("../" + p, import.meta.url));

// what students, parents and stores see
const FACING = [
  "public/app/index.html", "public/index.html", "public/support.html", "public/credits.html",
  "public/legal/terms.html", "public/legal/privacy.html", "public/legal/refund.html",
  "public/manifest.webmanifest", "public/sw.js", "public/app/report.mjs", "public/app/native.js", "public/config.js",
  "supabase/templates/confirm_signup.html", "supabase/templates/magic_link.html", "supabase/functions/notify/index.ts",
  "functions/unsubscribe.js", "functions/reminder.ics.js", "functions/cal/[token].js",
  "capacitor.config.json", "android/app/src/main/res/values/strings.xml", "ios/App/App/Info.plist",
];
// the only allowed uses (English, Korean, Chinese)
const ALLOWED = [
  /SAT® is a trademark registered by the College Board, which is not affiliated with, and does not endorse, this product\./g,
  /SAT®는 College Board의 등록 상표이며, College Board는 이 서비스와 제휴하지 않았고 이 서비스를 보증하지 않습니다\./g,
  /SAT®是College Board的注册商标，College Board与本产品无关联，也不为本产品背书。/g,
  /Vocabulary practice for students preparing for the SAT® exam\./g,
  /SAT® 시험을 준비하는 학생을 위한 단어 학습입니다\./g,
  /为准备SAT®考试的学生提供的词汇练习。/g,
];
const strip = (s) => ALLOWED.reduce((t, re) => t.replace(re, ""), s);

test("B1 no SAT outside the allowed sentence and notice, in every student-, parent- or store-facing file", () => {
  for (const f of FACING) {
    const left = strip(read(f)).match(/.{0,40}\bSAT\b.{0,40}/g);
    assert.equal(left, null, `${f} still says SAT: ${left && left.slice(0, 3).join(" | ")}`);
    assert.doesNotMatch(read(f), /A's SAT|A\\'s SAT|SAT's|SAT Words/, f);
  }
});

test("B2 every page that mentions SAT® carries the non-affiliation notice", () => {
  for (const f of FACING.filter((f) => f.endsWith(".html"))) {
    const s = read(f);
    if (/SAT®/.test(strip(s)) || /preparing for the SAT® exam|SAT® 시험을 준비하는/.test(s))
      assert.match(s, /SAT® is a trademark registered by the College Board, which is not affiliated with, and does not endorse, this product\./, f);
  }
});

test("B3 the service name is A's Saturday everywhere it is shown", () => {
  const m = JSON.parse(read("public/manifest.webmanifest"));
  assert.equal(m.name, "A's Saturday"); assert.equal(m.short_name, "A's Saturday");
  assert.doesNotMatch(m.description, /SAT/); assert.match(m.description, /Vocabulary Booster/);
  for (const f of ["public/app/index.html", "public/index.html", "public/support.html", "public/credits.html", "public/legal/terms.html", "public/legal/privacy.html", "public/legal/refund.html"])
    assert.match(read(f).match(/<title>([^<]*)<\/title>/)[1], /A's Saturday/, f);
  const landing = read("public/index.html");
  assert.match(landing, /<meta property="og:title" content="A's Saturday/);
  assert.match(landing, /<meta property="og:image" content="https:\/\/sat\.weenu\.com\/og\.png"/);
  assert.match(landing, /<meta name="twitter:card"/);
  assert.match(read("public/app/index.html"), /Vocabulary Booster/);
  const cap = JSON.parse(read("capacitor.config.json"));
  assert.equal(cap.appId, "com.weenu.saturday"); assert.equal(cap.appName, "A's Saturday");
  assert.match(read("android/app/build.gradle"), /applicationId "com\.weenu\.saturday"/);
  assert.match(read("ios/App/App.xcodeproj/project.pbxproj"), /PRODUCT_BUNDLE_IDENTIFIER = com\.weenu\.saturday;/);
  assert.match(read("supabase/functions/notify/index.ts"), /const FROM = "A's Saturday <asat@weenu\.com>"/);
});

test("B4 slogan and story appear in English and Korean", () => {
  const a = read("public/app/index.html"), l = read("public/index.html");
  assert.match(a, /Learn with friends\. Cheer from parents\. Free Saturday\./);
  assert.match(l, /Learn with friends\. Cheer from parents\. Free Saturday\./);
  assert.match(l, /친구와 함께 배우고, 부모님이 응원하고, 토요일은 자유\./);
  assert.match(l, /Study on weekdays, enjoy a free Saturday\./);
  assert.match(l, /주중에 단어를 끝내고, 토요일은 마음껏\./);
  for (const f of ["public/index.html", "public/app/index.html"]) assert.doesNotMatch(read(f), /에이즈/);
});

test("B5 icons: favicons, apple-touch, PWA 192/512/maskable and og image exist and are linked", () => {
  for (const f of ["public/favicon.ico", "public/icons/favicon-16.png", "public/icons/favicon-32.png", "public/icons/favicon-48.png",
    "public/icons/apple-touch-icon.png", "public/icons/icon-192.png", "public/icons/icon-512.png", "public/icons/maskable-512.png", "public/og.png"])
    assert.ok(has(f), f);
  const m = JSON.parse(read("public/manifest.webmanifest"));
  assert.deepEqual(m.icons.map((i) => i.src), ["/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png"]);
  assert.equal(m.icons[2].purpose, "maskable");
  for (const f of ["public/index.html", "public/app/index.html"]) {
    const s = read(f);
    assert.match(s, /<link rel="icon" href="\/favicon\.ico" sizes="48x48">/, f);
    assert.match(s, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png">/, f);
  }
});

test("B6 the practice questions keep working but are no longer called SAT", () => {
  const a = read("public/app/index.html");
  assert.match(a, /sat:"Passage practice"/);          // internal type id "sat" stays (stored history), label changes
  assert.doesNotMatch(a, /Digital SAT style|SAT Word Legend|SAT Squad/);
  assert.match(read("public/app/satq.js"), /window\.SATQ = \{/);   // question data untouched
});

test("B7 storage keys are unchanged (renaming them would lose saved progress)", () => {
  const a = read("public/app/index.html");
  for (const k of ['const LS="as-sat-words-v1"', '"as-sat-ob:"', '"as-sat-survey:"', 'HIDE_KEY="as-sat-hidden"']) assert.ok(a.includes(k), k);
  assert.match(read("public/app/metrics.js"), /as-sat-m:q/);
});

test("B8 brand and content policy is written down", () => {
  const p = read("docs/brand-and-content-policy.md");
  for (const k of ["A's Saturday", "Vocabulary Booster", "문제풀이", "College Board", "KIPRIS", "변호사"]) assert.ok(p.includes(k), k);
});

test("B6 design v11: one light mode, Jost + Geist, the paper-cut character comes from the brand kit", () => {
  const a = read("public/app/index.html");
  assert.doesNotMatch(a, /prefers-color-scheme:\s*dark|data-theme="dark"\]/, "no dark mode (owner 2026-12-29)");
  assert.match(a, /family=Jost/); assert.match(a, /family=Geist/);
  assert.doesNotMatch(a, /Montserrat|Source\+Serif/);
  assert.doesNotMatch(a, /#1B2556/i, "the old navy is gone");
  assert.match(a, /<script src="\/app\/papercut\.js"><\/script>/);
  const kit = read("docs/brand/papercut-kit.js").replace(/\r/g, "");
  assert.ok(read("public/app/papercut.js").includes(kit), "papercut.js carries the current brand kit");
  const pinkish = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return r > 180 && b > g + 10 && r > b + 20; };
  for (const c of kit.match(/#[0-9A-Fa-f]{6}\b/g) || []) assert.ok(!pinkish(c), "no pink in the kit: " + c);
});

test("B7 word card v11: recall first, then meaning, two key synonyms, roots, one example; Not yet keeps the same record", () => {
  const a = read("public/app/index.html");
  assert.match(a, /id="shutter"/); assert.match(a, /id="reveal">Show meaning</);
  assert.match(a, /id="notyet">Not yet<\/button><button class="btn" id="got">Got it</);
  assert.match(a, /sy\.slice\(0,3\)\.map\(\(w,k\)=>`<span class="pill\$\{k<2\?" k":""\}/, "only the first two synonyms are highlighted");
  assert.match(a, /function hookHTML\(o,front\)\{const ro=o\.ro/, "the memory hook comes from the word's roots");
  // Not yet only moves the quick check sooner: the word's saved record is written exactly as for Got it
  assert.match(a, /ENG\.see\(w\);S\.newCount=\(S\.newCount\|\|0\)\+1;insertLater\(\{i:item\.i,t:"quiz"\},soon\?1:3\)/);
});

test("B8 tabs Today / Words / Team / Settings; Parent inside Settings; cheers are three stickers with text", () => {
  const a = read("public/app/index.html");
  const tabs = [...a.match(/<nav class="tabbar"[\s\S]*?<\/nav>/)[0].matchAll(/data-tab="(\w+)"[\s\S]*?<span>(\w+)<\/span>/g)].map((m) => m[1] + ":" + m[2]);
  assert.deepEqual(tabs, ["today:Today", "words:Words", "friends:Team", "progress:Settings"]);
  assert.match(a, /parent:"progress"/); assert.match(a, /settings:"progress"/);
  assert.match(a, /\{k:"nice",l:"Nice work",s:"high five"\},\{k:"streak",l:"Keep the streak",s:"streak"\},\{k:"got",l:"You got this",s:"star"\}/);
  assert.match(a, />Cheer \$\{who\} on</); assert.match(a, /cheered you on · /);
  assert.doesNotMatch(a, /👏|🔥|🥇|🎉/, "no emoji in the app");
  const m = read("supabase/migrations/20261229000000_cheer_kind.sql");
  assert.doesNotMatch(m, /\bdrop\b|\bdelete\b|\btruncate\b/i, "additive only");
  assert.match(m, /check \(kind in \('nice','streak','got'\)\)/);
});

test("B9 v11 screens: Today plan card and week stickers, Saturday screen, unit card, no-words screen, parent email in ink and yellow", () => {
  const a = read("public/app/index.html");
  assert.match(a, /qcard\("Today's plan"/); assert.match(a, /function weekStickers\(\)/);
  assert.match(a, /It's Saturday\.<br>Nothing due\./); assert.match(a, /tape\("Free Saturday"/);
  assert.match(a, /function unitNowHTML\(\)/); assert.match(a, /<h2>No words found<\/h2>/);
  assert.match(a, /qcard\("This week"/, "league week card"); assert.match(a, /Ranked by real study time\. Idle time does not count\./);
  assert.match(a, /body\.sess header\{display:none\}/, "study screens have no header");
  const r = read("supabase/functions/_shared/report.mjs");
  assert.match(r, /const ink = "#1C1A18"/); assert.match(r, /yel = "#F2C230"/); assert.doesNotMatch(r, /#1B2556/i);
  assert.doesNotMatch(r, /Settings › Parent view/, "the parent area is in Settings › Parent now");
});

test("B10 team weekday checks and parent cheers: additive migration, fixed stickers only, no free text", () => {
  const m = read("supabase/migrations/20261230000000_week_days_parent_cheers.sql");
  assert.doesNotMatch(m, /\bdrop\s+(table|column)|\bdelete\s+from|\btruncate\b|alter\s+column/i, "additive only");
  assert.match(m, /add column if not exists week_days/); assert.match(m, /check \(kind in \('proud','week','five'\)\)/);
  assert.match(m, /check \(sender in \('Mom','Dad','Family'\)\)/); assert.doesNotMatch(m, /message|note\s+text|body\s+text/i, "no free text");
  const a = read("public/app/index.html");
  assert.match(a, /\["M","T","W","T","F"\]/); assert.match(a, /reached the goal/);
  assert.match(a, /Proud of you/); assert.match(a, /Great week/); assert.match(a, /High five/); assert.match(a, /Sign your cheer/);
});
