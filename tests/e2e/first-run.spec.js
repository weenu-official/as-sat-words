// Phase 2 end-to-end: sign up -> first study -> come back and the progress is still there,
// plus the measurement rows and the one-question survey. Runs against the fake backend only.
const { test, expect } = require("@playwright/test");

async function signIn(page, email) {
  await page.goto("/app/");
  await expect(page.getByRole("heading", { name: /A's Saturday/ })).toBeVisible();
  await page.waitForTimeout(400);                    // stay on the login screen long enough for its screen time to count
  await page.click('[data-role="student"]'); await page.check("#ageOk");   // a studying account (from 2026-12-29 "parent" makes a guardian account)
  await page.fill("#em", email);
  await page.click("#emGo");
  await page.fill("#otp", "123456");               // the 6th digit signs in by itself: no extra tap
  await expect(page.locator("#go")).toBeVisible();
}
// the parent tab: a paid account opens the parent view right away; before payment it shows the sample and Plan,
// and "Family settings" opens the rest. There is no parent PIN anywhere (owner 2026-12-31).
async function openFamily(page) {
  await expect(page.locator("#pin")).toHaveCount(0);
  if (await page.locator("#famOpen").count()) await page.click("#famOpen");
  await expect(page.locator("#exitP")).toBeVisible();
  await expect(page.locator("#pin")).toHaveCount(0);
}
// Parent lives inside the Me tab (tabs Today / Words / Team / Me, owner 2026-12-29)
async function openParent(page) {
  await page.click('.tabbar button[data-tab="progress"]'); await page.click('.setrows [data-tab-go="parent"]');
}
// Settings, all units and stats are one tap inside their tabs (design v11)
async function openSettings(page) { await page.click('.tabbar button[data-tab="progress"]'); await page.click('.setrows [data-tab-go="settings"]'); }
async function openUnits(page) { await page.click('.tabbar button[data-tab="words"]'); await page.click('[data-tab-go="units"]'); }
async function openStats(page) { await page.click('.tabbar button[data-tab="progress"]'); await page.click('.setrows [data-tab-go="stats"]'); }
// answer the current card the right way, through the real buttons
async function step(page) {
  const st = await page.evaluate(() => {
    if (!S) return { none: true };
    if (S.pos >= S.q.length) return { end: true };
    const it = S.q[S.pos];
    if (it.t === "learn") return { learn: true };
    if (S.answered) return { answered: true };
    return { type: it.type, key: it.type === "sat" ? 0 : it.i, word: DATA[it.i].w };
  });
  if (st.none) return "none";
  if (st.end) { await page.click("#home"); return "end"; }
  if (st.learn) { if (await page.locator("#reveal").count()) await page.click("#reveal"); await page.click("#got"); return "learn"; }
  if (st.answered) { await page.click("#nx"); return "next"; }
  if (st.type === "spell") { await page.fill("#sp", st.word); await page.click("#chk"); }
  else await page.click(`.opt[data-k="${st.key}"]`);
  return "answered";
}
const rowsOf = (page, table) => page.evaluate(t => (window.__fake.load()[t] || []), table);
const flushed = page => page.evaluate(async () => { await mt("flush"); return outbox().length; });

test("sign up, first study, come back: progress is kept and every first-run step is measured", async ({ page }) => {
  await signIn(page, "new.student@example.com");
  await page.click("#go");
  let answered = 0;
  for (let k = 0; k < 60 && answered < 3; k++) { const r = await step(page); if (r === "answered") answered++; if (r === "none" || r === "end") break; }
  expect(answered).toBeGreaterThanOrEqual(3);
  await page.click("#quit");                       // leave mid-session: answers so far must be kept

  const before = await page.evaluate(() => ({ started: ENG.counts().started, history: ENG.history().filter(e => e.kind === "answer").length }));
  expect(before.history).toBeGreaterThanOrEqual(3);
  await expect.poll(() => flushed(page)).toBe(0);  // outbox sent to the (fake) server

  await page.reload();                             // come back
  await expect(page.locator("#go")).toBeVisible();
  const after = await page.evaluate(() => ({ started: ENG.counts().started, history: ENG.history().filter(e => e.kind === "answer").length }));
  expect(after).toEqual(before);

  await page.evaluate(() => mt("flush"));
  const rows = await rowsOf(page, "analytics_events");
  const order = [];
  rows.forEach(r => { if (!order.includes(r.name)) order.push(r.name); });
  const funnel = ["app_open", "login_view", "email_sent", "code_verified", "home_view", "session_start", "first_card", "first_correct", "session_end"];
  expect(order.filter(n => funnel.includes(n))).toEqual(funnel);
  expect(JSON.stringify(rows)).not.toContain("@");                    // no email anywhere
  const fc = rows.find(r => r.name === "first_correct");
  expect(fc.props.taps).toBeGreaterThan(3);
  expect(fc.props.ms).toBeGreaterThan(0);
  expect(rows.filter(r => r.name === "first_correct").length).toBe(1);
  expect(rows.some(r => r.name === "screen_time" && r.screen === "login" && r.props.ms > 0)).toBe(true);
  expect(rows.filter(r => r.user_id).every(r => r.user_id === "user-newstudentexamplecom")).toBe(true);
});

test("repeated taps on the same button are recorded as a confusion signal", async ({ page }) => {
  await page.goto("/app/");
  await page.click("#emGo"); await page.click("#emGo"); await page.click("#emGo");   // empty email: nothing happens
  await page.evaluate(() => mt("flush"));
  const rows = await rowsOf(page, "analytics_events");
  const rage = rows.filter(r => r.name === "rage_tap");
  expect(rage.length).toBe(1);
  expect(rage[0].props.target).toBe("button#emGo");
  expect(rage[0].screen).toBe("login");
});

test("survey: shown once on the second visit without a first correct answer, and the answer is saved", async ({ page }) => {
  await signIn(page, "stuck.student@example.com");
  await expect(page.locator(".svsheet")).toHaveCount(0);                 // first visit: no survey
  await page.reload();
  await expect(page.locator(".svsheet")).toBeVisible();
  await expect(page.getByText("What was hardest?")).toBeVisible();
  await page.getByLabel("Knowing what to tap").check();
  await page.fill("#svC", "the start button");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".svsheet")).toHaveCount(0);
  const sv = await rowsOf(page, "survey_responses");
  expect(sv).toHaveLength(1);
  expect(sv[0]).toMatchObject({ trigger: "no_first_correct", choice: 2, comment: "the start button", user_id: "user-stuckstudentexamplecom" });
  const prof = (await rowsOf(page, "profiles")).find(p => p.user_id === "user-stuckstudentexamplecom");
  expect(prof.survey_at).toBeTruthy();
  await page.reload();
  await expect(page.locator("#go")).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator(".svsheet")).toHaveCount(0);                 // never twice
});

test("every main screen fits a 375px phone without sideways scrolling, and the first word is 2 taps after the code", async ({ page }) => {
  await signIn(page, "phone.student@example.com");   // tap 1: Send code (the code signs in by itself)
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await over()).toBeLessThanOrEqual(0);
  await page.click("#go");                            // tap 2: START
  await expect(page.locator(".card.learn .head")).toBeVisible();   // first new word card: the word, meaning hidden (recall first)
  await expect(page.locator("#reveal")).toHaveText("Show meaning");
  expect(await over()).toBeLessThanOrEqual(0);
  await page.click("#reveal");                        // the back: meaning, key synonyms, roots, one example
  await expect(page.locator("#got")).toHaveText("Got it");
  await expect(page.locator("#notyet")).toHaveText("Not yet");
  await expect(page.locator(".card.learn .def").first()).toBeVisible();
  expect(await over()).toBeLessThanOrEqual(0);
  await page.click("#quit");
  for (const t of ["words", "friends", "progress"]) { await page.click(`.tabbar button[data-tab="${t}"]`); expect(await over()).toBeLessThanOrEqual(0); }
  await openParent(page); expect(await over()).toBeLessThanOrEqual(0);
  await openSettings(page); expect(await over()).toBeLessThanOrEqual(0);
  await page.click('.tabbar button[data-tab="words"]'); await page.click("#wbGo");
  await expect(page.getByRole("heading", { name: "All words" })).toBeVisible();
  expect(await over()).toBeLessThanOrEqual(0);
});

test("parent view: before purchase only a sample report and the purchase options; after purchase the real report", async ({ page }) => {
  await signIn(page, "preview@example.com");
  await openParent(page);
  await openFamily(page);
  await expect(page.locator(".ppreview")).toContainText("The parent report");
  await expect(page.locator(".ppreview .psample")).toContainText("212 / 650");
  await expect(page.locator(".psum")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Report emails" })).toHaveCount(0);
  await expect(page.locator('[data-buy="program"]')).toBeVisible();
  await page.evaluate(() => { const db = __fake.load(), d = 864e5;
    db.entitlements = [{ user_id: USER.id, program_start: new Date().toISOString(), expires_at: new Date(Date.now() + 365 * d).toISOString() }]; __fake.save(db); });
  await page.reload(); await openParent(page);
  await openFamily(page);
  await expect(page.locator(".psum")).toBeVisible(); await expect(page.locator(".ppreview")).toHaveCount(0);
});

test("parent view: report email settings are saved; a blank address falls back to the account email", async ({ page }) => {
  await signIn(page, "family@example.com");
  await page.evaluate(() => { const db = __fake.load(), d = 864e5;   // the report opens once a parent has paid
    db.entitlements = [{ user_id: USER.id, program_start: new Date().toISOString(), expires_at: new Date(Date.now() + 365 * d).toISOString() }]; __fake.save(db); });
  await page.reload(); await expect(page.locator("#go")).toBeVisible();
  await openParent(page);
  await openFamily(page);
  await expect(page.getByRole("heading", { name: "Report emails" })).toBeVisible();
  await expect(page.getByText("Leave blank to use family@example.com.")).toBeVisible();
  await page.fill("#rpE", "not-an-email"); await page.click("#rpSave");
  await expect(page.locator("#rpMsg")).toHaveText("Check the email address.");
  await page.check("#rpW"); await page.fill("#rpE", "mom@example.com"); await page.selectOption("#rpL", "ko");
  await page.click("#rpSave");
  await expect(page.locator("#rpMsg")).toHaveText("Saved.");
  let prof = (await rowsOf(page, "profiles")).find(p => p.user_id === "user-familyexamplecom");
  expect(prof).toMatchObject({ weekly_report: true, daily_summary: false, report_email: "mom@example.com", report_lang: "ko" });
  await page.evaluate(() => render());
  await expect(page.locator(".coach")).toHaveText(/[가-힣]/);            // the coaching line follows the parent's language
  await page.fill("#rpE", ""); await page.click("#rpSave");
  await expect(page.locator("#rpMsg")).toHaveText("Saved.");
  prof = (await rowsOf(page, "profiles")).find(p => p.user_id === "user-familyexamplecom");
  expect(prof.report_email).toBeNull();
  await page.click("#rpTest");
  await expect(page.locator("#rpMsg")).toHaveText(/Test report sent/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("reminders: one time saved to the account, calendar subscription links, notification button", async ({ page, browserName }) => {
  // headless browsers always report "denied": stand in for the permission API and count prompts
  await page.addInitScript(() => { if (!window.Notification) return; let perm = "default"; window.__asked = 0;
    Object.defineProperty(Notification, "permission", { get: () => perm });
    Notification.requestPermission = async () => { window.__asked++; perm = "denied"; return perm; }; });
  await signIn(page, "remind@example.com");
  await page.evaluate(() => { PROFILE.cal_token = "3f2a1b4c-1111-4222-8333-944455556666"; });
  await openSettings(page);
  await expect(page.getByRole("heading", { name: "Reminders", exact: true })).toBeVisible();
  await page.fill("#remTime", "07:30"); await page.locator("#remTime").dispatchEvent("change");
  await expect.poll(async () => ((await rowsOf(page, "profiles")).find(p => p.user_id === "user-remindexamplecom") || {}).remind_time).toBe("07:30");
  const cal = page.locator("a[data-cal]").first();
  await expect(cal).toHaveAttribute("href", /^webcal:\/\/localhost:\d+\/cal\/3f2a1b4c-1111-4222-8333-944455556666\.ics$/);
  await expect(page.locator("a[data-cal]").nth(1)).toHaveAttribute("href", /calendar\.google\.com\/calendar\/r\?cid=webcal/);
  if (browserName === "chromium") {
    await expect(page.locator("[data-push-on]")).toHaveText("Turn on notifications");
    expect(await page.evaluate(() => window.__asked)).toBe(0);           // never asked on its own
    await page.click("[data-push-on]");
    expect(await page.evaluate(() => window.__asked)).toBe(1);           // asked once, from the tap
    await expect(page.getByText("Notifications are blocked for this site")).toBeVisible();
  }
});

test.describe("iPhone Safari tab", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1" });
  test("shows the Add to Home Screen steps instead of a notification button", async ({ page }) => {
    await signIn(page, "iphone@example.com");
    await openSettings(page);
    await expect(page.getByText("On iPhone and iPad, add the app to your Home Screen first")).toBeVisible();
    await expect(page.locator("[data-push-on]")).toHaveCount(0);
    await expect(page.getByText("Tap Add to Home Screen")).toBeVisible();
  });
});

test("650-word program: the trial shows 65 units with Challenge locked; a paid account gets 1 year and the 90-day plan, no promise", async ({ page }) => {
  await signIn(page, "program650@example.com");
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await openUnits(page);
  await expect(page.locator(".ulab").first()).toHaveText(/Essential\s*Units 1–35/);
  await expect(page.locator(".ulab").nth(1)).toHaveText(/Challenge\s*Units 36–65/);
  await expect(page.locator(".units .unit")).toHaveCount(110);                // 65 program units + 45 Advanced, shown locked
  await expect(page.locator('[aria-label="Unit 36, locked"]')).toBeVisible();
  await expect(page.locator('[aria-label="Unit 66, Advanced 450, locked"]')).toBeVisible();
  await openStats(page);                                                       // details are in Settings › Stats, units on Words
  await expect(page.getByText("650 words learned", { exact: false }).first()).toBeVisible();
  expect(await over()).toBeLessThanOrEqual(0);
  // every Challenge word has a Words in Context passage, with its answer first (the app shuffles the choices)
  const q = await page.evaluate(() => { const i = DATA.findIndex(o => o.w === "zealous"); return satQ(i); });
  expect(q.length).toBe(1); expect(q[0].o[0]).toBe("zealous"); expect(q[0].o).toHaveLength(4);

  // bought 9 days ago (as the Paddle webhook would record it): 1 year of access
  await page.evaluate(() => { const db = __fake.load(); const d = 864e5;
    db.entitlements = [{ user_id: USER.id, program_start: new Date(Date.now() - 9 * d).toISOString(), expires_at: new Date(Date.now() + 356 * d).toISOString() }];
    __fake.save(db); });
  await page.reload();
  await expect(page.locator("#go")).toBeVisible();
  await expect(page.getByText(/90-day plan · Day 10 · /)).toBeVisible();
  await openStats(page);
  await expect(page.locator(".proad .pday")).toHaveText(/Day\s*10\s*\/\s*90/);
  await expect(page.locator(".proad .road img.a")).toBeVisible();          // mascot A walks the 90-day road
  await expect(page.locator(".proad .pmsg")).toHaveText("Next stop: Day 30.");
  await expect(page.locator('[aria-label="Unit 36, locked"]')).toHaveCount(0);
  await openParent(page);
  await openFamily(page);
  await expect(page.getByText(/650 words: 35\d days left/)).toBeVisible();
  await expect(page.locator("[data-buy]")).toHaveCount(1);
  await expect(page.locator('[data-buy="advanced"]')).toContainText("Add Advanced 450 · +1 year");
  const body = await page.evaluate(() => document.body.innerText);
  expect(body).not.toMatch(/promise|review pass/i);
  expect(await over()).toBeLessThanOrEqual(0);
});

test("Advanced 450: trial sees program + bundle; a program owner sees Advanced locked; an Advanced owner gets 1,100 words and the 60-day road", async ({ page }) => {
  await signIn(page, "advanced450@example.com");
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const seed = ent => page.evaluate(e => { const db = __fake.load(), d = 864e5, t = n => new Date(Date.now() + n * d).toISOString();
    db.entitlements = [{ user_id: USER.id, program_start: t(e.start), expires_at: t(e.end), advanced_start: e.adv == null ? null : t(e.adv) }];
    db.survey_responses = [{ user_id: USER.id, answer: "skip" }]; __fake.save(db); }, ent);
  const parent = async () => { await openParent(page);
    await openFamily(page); };

  // free trial: the parent can buy the program or the 2-year bundle, nothing else
  await parent();
  await expect(page.locator('[data-buy="program"]')).toBeVisible();
  await expect(page.locator('[data-buy="bundle"]')).toContainText("All 1,100 words · 2 years");
  await expect(page.locator("[data-buy]")).toHaveCount(2);

  // program owner: Advanced units are locked; tapping one explains the add-on
  await seed({ start: -20, end: 345, adv: null });
  await page.reload(); await expect(page.locator("#go")).toBeVisible();
  await openUnits(page);
  await page.click('[aria-label="Unit 70, Advanced 450, locked"]');
  await expect(page.locator(".sheet")).toContainText("Add Advanced 450");
  await expect(page.locator(".sheet")).toContainText("one more year of access to all 1,100 words");
  expect(await page.evaluate(() => typeof window.AS_DATA_ADV)).toBe("undefined");   // Advanced words are not downloaded

  // Advanced owner (add-on bought today on top of the program): the device loads words-adv.js once and opens everything
  await seed({ start: -20, end: 345 + 365, adv: 0 });
  await page.reload();
  await expect(page.locator("#go")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window.AS_DATA_ADV || []).length)).toBe(450);
  await expect(page.locator(".levelup.adv")).toContainText("Advanced 450: unlocked.");
  await page.click("#lvlGo");
  await expect(page.locator(".levelup.adv")).toHaveCount(0);
  await page.click('.tabbar button[data-tab="words"]');                       // the progress card is on top of Words
  await expect(page.getByText("of 1,100 words")).toBeVisible();
  await openUnits(page);
  await expect(page.locator(".ulab.adv")).toHaveText(/Advanced\s*Units 66–110/);
  await expect(page.locator(".unit.advl")).toHaveCount(0);
  await expect(page.locator(".units .unit")).toHaveCount(110);
  await openStats(page);
  await expect(page.locator(".proad .ptop b")).toHaveText("90-day plan");            // the 650 come first
  // the first Advanced word studied starts the 60-day Advanced road
  await page.evaluate(() => { ENG.see(DATA[ADV_IDX[0]].w); render(); });
  await expect(page.locator(".proad.adv .ptop b")).toHaveText("Advanced · 60-day plan");
  await expect(page.locator(".proad.adv .pday")).toHaveText(/Day\s*1\s*\/\s*60/);
  await expect(page.locator(".proad.adv .stop span").nth(1)).toHaveText("Day 20");
  // an Advanced word has a Words in Context question built from its own passage
  const q = await page.evaluate(() => satQ(ADV_IDX[5]));
  expect(q.length).toBeGreaterThanOrEqual(1); expect(q[q.length - 1].o).toHaveLength(4);
  await parent();
  await expect(page.getByText(/All 1,100 words active/)).toBeVisible();
  await expect(page.getByText(/Program \+ Advanced 450: \d+ days left/)).toBeVisible();
  await expect(page.locator("[data-buy]")).toHaveCount(0);
  expect(await over()).toBeLessThanOrEqual(0);
});

test("renewal: a goal date sets new words a day and minutes with reviews; the Today line follows it", async ({ page }) => {
  await signIn(page, "goal@example.com");
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await openSettings(page);
  await expect(page.locator(".goalcard .gdate")).toHaveText("When do you want to finish?");
  await page.click('.gchip:has-text("90 days")');
  await expect(page.locator(".goalcard .gdate")).toContainText("Finish by");
  await expect(page.locator(".goalcard .dd")).toHaveText("D-90");
  const daily = +(await page.locator(".gstats div").first().locator("b").textContent());
  expect(daily).toBeGreaterThanOrEqual(3); expect(daily).toBeLessThanOrEqual(30);
  await expect(page.locator(".gstats div").nth(1)).toContainText("reviews included");
  // saved to the profile, with minutes for reminders
  const prof = await page.evaluate(() => __fake.load().profiles.find(p => p.user_id === USER.id));
  expect(prof.target_date).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect([5, 10, 15, 20, 30, 45]).toContain(prof.minutes);
  // a goal that is too close: warned, with a suggestion
  const soon = await page.evaluate(() => dayISO(dayNum() + 10));
  await page.fill("#goalDate", soon); await page.locator("#goalDate").dispatchEvent("change");
  await expect(page.locator(".gnote.warn")).toContainText("more than the 30 we recommend");
  await page.click(".gnote.warn [data-goal]");
  await expect(page.locator(".gnote.warn")).toHaveCount(0);
  expect(await over()).toBeLessThanOrEqual(0);
  // Today shows the goal and uses its daily number
  await page.click('.tabbar button[data-tab="today"]');
  await expect(page.getByText(/^Goal .* · D-\d+ · \d+ new words a day/)).toBeVisible();
  // choosing minutes removes the goal
  await openSettings(page);
  await page.click(".manual summary");
  await page.click('[data-min="20"]');
  await expect(page.locator(".goalcard .gdate")).toHaveText("When do you want to finish?");
});

test("renewal: a student invites a friend; the friend signs up as a 14+ student and both get the Study buddy badge", async ({ page, context }) => {
  await signIn(page, "inviter@example.com");
  await page.click('.tabbar button[data-tab="friends"]');
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await page.evaluate(() => { delete navigator.share; });
  await page.click("#inviteGo");
  await expect(page.locator("#inviteOut")).toContainText("/app/?ref=");
  const link = (await page.locator("#inviteOut").textContent()).match(/https?:\S+/)[0];
  await openSettings(page); await page.click("#signOut");

  // the friend opens the link: invited header, must choose student and confirm 14+
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await expect(page.getByRole("heading", { name: "A friend invited you" })).toBeVisible();
  expect(page.url()).not.toContain("ref=");                       // the code is kept, the address is cleaned
  await page.fill("#em", "friend@example.com"); await page.click("#emGo");
  await expect(page.locator("#emMsg")).toHaveText("First choose: student or parent.");
  await page.click('[data-role="student"]');
  await page.click("#emGo");
  await expect(page.locator("#emMsg")).toContainText("14 or older");
  await page.check("#ageOk"); await page.click("#emGo");
  await page.fill("#otp", "123456");
  await expect(page.locator("#go")).toBeVisible();
  await expect(page.locator(".levelup")).toContainText("You joined with a friend's invite.");
  const prof = await page.evaluate(() => __fake.load().profiles.find(p => p.user_id === USER.id));
  expect(prof.signup_role).toBe("student"); expect(prof.age_confirmed_at).toBeTruthy();
  await page.click("#friendGo");
  await openStats(page);
  await expect(page.locator(".badge.on", { hasText: "Study buddy" })).toBeVisible();

  // the inviter sees the celebration and the badge
  await openSettings(page); await page.click("#signOut");
  await page.evaluate(() => localStorage.setItem("as-sat-survey:user-inviterexamplecom", "1"));   // the survey has its own test
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();   // this device signed in before: email only
  await page.fill("#em", "inviter@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await expect(page.locator(".levelup")).toContainText("A friend joined with your link!");
  await page.click("#friendGo");
  await expect(page.locator(".levelup")).toHaveCount(0);
  await page.click('.tabbar button[data-tab="friends"]');
  await expect(page.locator(".invite .icount")).toHaveText("1 friend joined");
});

test("renewal: buying needs the parent or guardian box", async ({ page }) => {
  await signIn(page, "guardian@example.com");
  await openParent(page);
  await openFamily(page);
  await page.click('[data-buy="program"]');
  await expect(page.locator("#buyMsg")).toContainText("parent or guardian");
});

test("free access code: a gift link opens the program after sign-in, no payment; a code can also be typed in Settings", async ({ page }) => {
  await page.goto("/app/");
  await page.evaluate(() => { const db = __fake.load(); db.promo_codes = [
    { code: "WINTER-FRIENDS", kind: "program", days: 365, max_uses: 5, used: 0 },
    { code: "ONE-SEAT", kind: "program", days: 365, max_uses: 1, used: 1 },
    { code: "TYPED-CODE", kind: "program", days: 180, max_uses: 2, used: 0 }]; __fake.save(db); });

  // the link: invited header, code kept, address cleaned
  await page.goto("/app/?gift=winter-friends");
  await expect(page.getByRole("heading", { name: "You're invited" })).toBeVisible();
  await expect(page.locator(".invited")).toContainText("WINTER-FRIENDS");
  expect(page.url()).not.toContain("gift=");
  await page.click('[data-role="student"]'); await page.check("#ageOk"); await page.fill("#em", "gift.family@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await expect(page.locator(".levelup")).toContainText("Free access unlocked!");
  await expect(page.locator(".levelup")).toContainText("650 words");
  expect(await page.evaluate(() => paid())).toBe(true);
  const ent = await page.evaluate(() => __fake.load().entitlements.find(e => e.user_id === USER.id));
  expect(Math.round((Date.parse(ent.expires_at) - Date.now()) / 864e5)).toBe(365);
  await page.click("[data-gift-ok]");
  await expect(page.locator(".levelup")).toHaveCount(0);
  await openSettings(page);
  await expect(page.locator(".giftform")).toHaveCount(0);           // paid: nothing to enter
  await page.click("#signOut");

  // typing a code in Settings: used-up code, then a good one
  await page.evaluate(() => localStorage.setItem("as-sat-survey:user-typedexamplecom", "1"));
  await page.click("#toNew");                                       // a new account on a device that signed in before
  await page.click('[data-role="student"]'); await page.check("#ageOk"); await page.fill("#em", "typed@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await expect(page.locator("#go")).toBeVisible();
  await openSettings(page);
  await page.click(".giftform summary");
  await page.fill(".giftIn", "ONE-SEAT"); await page.click("[data-gift-go]");
  await expect(page.locator(".giftMsg")).toHaveText("This code has already been used up.");
  await page.fill(".giftIn", "typed-code"); await page.click("[data-gift-go]");
  await expect(page.locator(".levelup")).toContainText("Free access unlocked!");
  expect(await page.evaluate(() => paid())).toBe(true);
  expect(await page.evaluate(() => __fake.load().promo_codes.find(c => c.code === "TYPED-CODE").used)).toBe(1);
});

test("easy to find: Today shows unlock and free code; tabs are Today, Words, Team, Me; Parent is inside Me; no PIN anywhere", async ({ page }) => {
  await page.goto("/app/");
  await page.evaluate(() => { const db = __fake.load(); db.promo_codes = [{ code: "TODAY-CODE", kind: "program", days: 365, max_uses: 1, used: 0 }]; __fake.save(db); });
  await signIn(page, "easy@example.com");
  await expect(page.locator(".unlockbar")).toContainText("Free trial");
  await expect(page.locator(".tabbar button")).toHaveText(["Today", "Words", "Team", "Settings"]);
  // unlock -> parent tab: sample report and purchase right away, no PIN
  await page.click('.unlockbar [data-tab-go="parent"]');
  await expect(page.locator(".ppreview .psample")).toBeVisible();
  await expect(page.locator('[data-buy="program"]')).toBeVisible();
  await expect(page.locator("#pin")).toHaveCount(0);
  await expect(page.locator("#famOpen")).toHaveText(/^Family settings/);
  await page.click("#famOpen"); await expect(page.locator("#pin")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Student" })).toBeVisible();      // family settings open with one tap
  await expect(page.locator(".psum")).toHaveCount(0);                                // still no report numbers before purchase
  await page.click("#exitP"); await expect(page.locator(".setrows")).toBeVisible();  // Exit goes back to Settings
  // friends tab
  await page.click('.tabbar button[data-tab="friends"]');
  await expect(page.getByRole("heading", { name: "Team", exact: true })).toBeVisible();
  await expect(page.locator("#inviteGo")).toBeVisible(); await expect(page.locator("#gName")).toBeVisible();
  // a free code typed on Today
  await page.click('.tabbar button[data-tab="today"]');
  await page.click(".unlockbar .giftform summary");
  await page.fill(".unlockbar .giftIn", "today-code"); await page.click(".unlockbar [data-gift-go]");
  await expect(page.locator(".levelup")).toContainText("Free access unlocked!");
  await expect(page.locator(".unlockbar")).toHaveCount(0);
});

test("study group: create, a friend joins by link, both see the ranking with today's study, and cheer each other", async ({ page, context }) => {
  await signIn(page, "mia@example.com");
  await page.click('.tabbar button[data-tab="friends"]');
  await expect(page.locator(".gintro")).toContainText("Start a study group");
  await page.evaluate(() => { delete navigator.share; });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await page.fill("#gName", "SAT Squad"); await page.fill("#gNickC", "Mia");
  await page.click("[data-g-create]");
  await expect(page.locator(".group .qtab")).toContainText("SAT Squad");
  await expect(page.locator(".group .ilink")).toContainText("/app/?group=");
  const link = (await page.locator(".group .ilink").textContent()).match(/https?:\S+/)[0];
  expect(link).toContain("ref=");                                        // a group link also counts as a friend invite
  // Mia studies a little; her numbers are published when the session ends
  await page.click('.tabbar button[data-tab="today"]'); await page.click("#go");
  let answered = 0;
  for (let k = 0; k < 40 && answered < 3; k++) { const r = await step(page); if (r === "answered") answered++; if (r === "none" || r === "end") break; }
  await page.evaluate(() => { S.ms = 120000; });
  await page.click("#quit");
  await page.click('.tabbar button[data-tab="friends"]');
  await expect(page.locator(".group .qtab")).toContainText("SAT Squad");
  // design v11 team card: M T W T F with a check on each day studied; Mia studied today
  const di = await page.evaluate(() => (dowOf(dayNum()) + 6) % 7);
  if (di < 5) await expect(page.locator(".tgrid li.me > i").nth(di).locator('img[alt="studied"]')).toBeVisible();
  expect((await rowsOf(page, "group_stats"))[0].week_days & (1 << di)).toBeTruthy();   // published for the team
  await openSettings(page); await page.click("#signOut");

  // Leo opens the group link, signs up as a 14+ student, lands on the join card
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await expect(page.getByRole("heading", { name: "Your friends are waiting" })).toBeVisible();
  await page.click('[data-role="student"]'); await page.check("#ageOk");
  await page.fill("#em", "leo@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await expect(page.locator(".gpend")).toContainText("SAT Squad");
  await expect(page.locator(".gpend")).toContainText("never your email".replace("never", "Never"));
  await page.fill("#gNickP", "Leo"); await page.click("[data-g-pjoin]");
  await expect(page.locator(".board li")).toHaveCount(2);
  await expect(page.locator(".board li").first()).toContainText("Mia");      // Mia studied, so she leads
  await expect(page.locator(".board li").first()).toHaveAttribute("aria-label", /studied today/);
  await expect(page.locator(".board li.me")).toContainText("Leo (you)");
  await expect(page.locator(".board li.me")).toHaveAttribute("aria-label", /not yet today/);
  await expect(page.locator(".cheerlist li").first()).toContainText("1 day this week");
  // Cheer Mia on: pick one of three stickers with text, then send (no chat, no typing)
  await page.click(".cheerlist [data-g-cheer]");
  await expect(page.locator(".cpsheet h2")).toHaveText("Cheer Mia on");
  await expect(page.locator(".cpopt")).toHaveText(["Nice work", "Keep the streak", "You got this"].map(s => new RegExp(s)));
  await expect(page.locator("#cheerSend")).toBeDisabled();
  await page.click('[data-cp-kind="streak"]');
  await expect(page.locator(".cpsheet")).toContainText("Mia will see: Leo cheered you on · Keep the streak");
  await page.click("#cheerSend");
  await expect(page.locator(".cpick")).toHaveCount(0);
  await expect(page.locator(".cheerlist [data-g-cheer]")).toBeDisabled();
  await expect(page.locator(".cheerlist [data-g-cheer]")).toContainText("Cheered 1");
  expect((await rowsOf(page, "group_cheers")).map(c => c.kind)).toEqual(["streak"]);
  // the badge for joining with a friend's link came along
  await openStats(page);
  await expect(page.locator(".badge.on", { hasText: "Study buddy" })).toBeVisible();
  // leave the group: the board is gone
  await page.click('.tabbar button[data-tab="friends"]');
  page.once("dialog", d => d.accept());
  await page.click(".gmore summary >> text=Group options"); await page.click("[data-g-leave]");
  await expect(page.locator(".board")).toHaveCount(0);
  await expect(page.locator(".gintro")).toBeVisible();
});

test("race and league: this week vs last week in Settings › Stats, join the weekly league, ranking, move up after a top-3 week", async ({ page }) => {
  await signIn(page, "racer@example.com");
  // a little study so the race card has a week to show
  await page.click("#go");
  let answered = 0;
  for (let k = 0; k < 40 && answered < 3; k++) { const r = await step(page); if (r === "answered") answered++; if (r === "none" || r === "end") break; }
  await page.click("#quit");
  await openStats(page);
  await expect(page.locator(".race")).toContainText("This week's race");
  await expect(page.locator(".race")).toContainText("Your first week here");
  await expect(page.locator(".race .pace")).toContainText("after two study days");
  // two students already race this week in Bronze; last week Racer won a Bronze league of 2, so Racer moves up to Silver
  await page.evaluate(() => { const db = __fake.load(), wk = dayKey(weekStartDay(dayNum())), prev = dayKey(weekStartDay(dayNum()) - 7), m = 60000;
    db.league_members = [{ user_id: "u-leo", nickname: "Leo" }, { user_id: "u-yuna", nickname: "Yuna" }, { user_id: "u-old", nickname: "Old" }];
    db.league_weeks = [{ week_start: wk, user_id: "u-leo", tier: 2, bucket: 0, week_ms: 50 * m }, { week_start: wk, user_id: "u-yuna", tier: 1, bucket: 0, week_ms: 20 * m },
      { week_start: prev, user_id: USER.id, tier: 1, bucket: 0, week_ms: 30 * m }, { week_start: prev, user_id: "u-old", tier: 1, bucket: 0, week_ms: 10 * m }];
    __fake.save(db); });
  await page.click(".race [data-l-open]");
  await expect(page.locator('.seg [data-ftab="league"]')).toHaveAttribute("aria-selected", "true");
  await page.fill("#lNick", "me@mail.com"); await page.click("[data-l-join]");
  await expect(page.locator(".gmsg")).toContainText("no email");
  await page.fill("#lNick", "Racer"); await page.click("[data-l-join]");
  await expect(page.locator(".group .tier")).toHaveText("Silver");
  await expect(page.locator(".board li")).toHaveCount(2);                       // Leo is in Silver too
  await expect(page.locator(".board li").first()).toContainText("Leo");
  await expect(page.locator(".board li.me")).toContainText("Racer");
  await openStats(page);
  await expect(page.locator(".race .raceleague")).toContainText("#2 of 2");
  // leave: nobody sees Racer any more
  await page.click(".race [data-l-open]");
  page.once("dialog", d => d.accept());
  await page.click(".gmore summary"); await page.click("[data-l-leave]");
  await expect(page.locator("[data-l-join]")).toBeVisible();
  expect(await page.evaluate(() => __fake.load().league_weeks.filter(r => r.user_id === USER.id).length)).toBe(0);
});

// a stand-in for the iPhone app shell (Capacitor + RevenueCat + notifications), so the app's native mode runs in the browser
const FAKE_NATIVE = () => {
  window.__nat = { scheduled: [], opened: [], purchased: [] };
  const products = [{ identifier: "asat_program_1y", priceString: "₩39,000" }, { identifier: "asat_bundle_2y", priceString: "₩79,000" }, { identifier: "asat_advanced_1y", priceString: "₩39,000" }];
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: {
    Purchases: {
      configure: async () => {}, getProducts: async () => ({ products }), logOut: async () => {}, restorePurchases: async () => ({}),
      purchaseStoreProduct: async ({ product }) => {   // the store charges, RevenueCat calls revenuecat-webhook, the webhook writes entitlements
        __nat.purchased.push(product.identifier);
        const db = JSON.parse(localStorage.getItem("__fakedb") || "{}"), s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /session/i.test(k))) || "null");
        const uid = s && s.user && s.user.id, now = Date.now();
        db.entitlements = (db.entitlements || []).filter(r => r.user_id !== uid).concat([{ user_id: uid, program_start: new Date(now).toISOString(), expires_at: new Date(now + 365 * 864e5).toISOString(), advanced_start: null }]);
        localStorage.setItem("__fakedb", JSON.stringify(db)); return {};
      } },
    LocalNotifications: { cancel: async () => {}, requestPermissions: async () => ({ display: "granted" }), schedule: async o => { __nat.scheduled.push(o); } },
    Browser: { open: async o => { __nat.opened.push(o.url); } },
    App: { addListener: () => {} }, StatusBar: { setStyle: () => {} }, SplashScreen: { hide: () => {} },
  } };
};

test("iPhone app: store prices, no web checkout or code box, in-app purchase opens the words, daily notification, restore", async ({ page }) => {
  await page.addInitScript(FAKE_NATIVE);
  await signIn(page, "app@example.com");
  expect(await page.evaluate(() => document.documentElement.classList.contains("native-ios"))).toBe(true);
  await expect(page.locator("header .about")).toBeHidden();
  await expect(page.locator(".unlockbar")).toContainText("₩39,000");
  await expect(page.locator(".unlockbar")).not.toContainText("free access code");
  await expect(page.locator(".unlockbar .giftform")).toHaveCount(0);
  await openParent(page);
  await expect(page.locator(".acct")).toContainText("Apple");                 // refunds go through Apple in the app
  await expect(page.locator("[data-restore]")).toBeVisible();
  // owner 2026-12-29: a student never pays in the app; the student asks a parent (a guardian account pays for them)
  await expect(page.locator("[data-buy]")).toHaveCount(0);
  await expect(page.locator(".acct [data-gask]")).toBeVisible();
  // an old family account (made with the parent's email before guardian accounts) still buys here, as before
  await page.evaluate(() => { const db = __fake.load(); db.profiles.find(p => p.user_id === USER.id).signup_role = "parent"; __fake.save(db); });
  await page.reload(); await openParent(page);
  await page.check("#guardianOk");
  await page.click('[data-buy="program"]');
  await expect(page.locator(".psum")).toBeVisible({ timeout: 15000 });   // paid: the parent view opens right away, no PIN
  await expect(page.locator("#pin")).toHaveCount(0);
  expect(await page.evaluate(() => paid())).toBe(true);
  expect(await page.evaluate(() => __nat.purchased)).toEqual(["asat_program_1y"]);
  expect(await page.evaluate(() => typeof Paddle)).toBe("undefined");      // the web checkout never loaded
  // daily notification on the device
  await openSettings(page);
  await page.click("[data-natrem='1']");
  await expect(page.locator("[data-natrem='0']")).toBeVisible();
  const sch = await page.evaluate(() => __nat.scheduled[0].notifications[0].schedule.on);
  expect(typeof sch.hour).toBe("number");
});

test("delete my account: typed DELETE and a confirm, then the account's data is gone and payments stay without the user", async ({ page }) => {
  await signIn(page, "bye@example.com");
  await page.click("#go"); for (let k = 0; k < 6; k++) { const r = await step(page); if (r === "none" || r === "end") break; } await page.click("#quit");
  await page.evaluate(() => { const db = __fake.load(); (db.payments || (db.payments = [])).push({ transaction_id: "t1", user_id: USER.id, kind: "program" }); __fake.save(db); });
  await openSettings(page);
  await page.click("details.danger summary");
  await expect(page.locator("#delGo")).toBeDisabled();
  await page.fill("#delType", "delete");
  await expect(page.locator("#delGo")).toBeEnabled();
  page.on("dialog", d => d.accept());
  const uid = await page.evaluate(() => USER.id);
  await page.click("#delGo");
  await expect(page.locator("#emGo")).toBeVisible({ timeout: 15000 });     // back on the sign-in screen
  const db = await page.evaluate(() => __fake.load());
  expect((db.learning_events || []).filter(r => r.user_id === uid).length).toBe(0);
  expect(db.payments.find(r => r.transaction_id === "t1").user_id).toBe(null);
});

test("report and hide a nickname in the weekly league", async ({ page }) => {
  await signIn(page, "fair@example.com");
  await page.evaluate(() => { const db = __fake.load(), wk = dayKey(weekStartDay(dayNum()));
    db.league_members = [{ user_id: "u-x", nickname: "BadName" }]; db.league_weeks = [{ week_start: wk, user_id: "u-x", tier: 1, bucket: 0, week_ms: 60000 }]; __fake.save(db); });
  await page.click('.tabbar button[data-tab="friends"]'); await page.click('[data-ftab="league"]');
  await page.fill("#lNick", "Fair"); await page.click("[data-l-join]");
  await expect(page.locator(".board li")).toHaveCount(2);
  page.on("dialog", d => d.accept());
  await page.click('.board [data-rep][data-nick="BadName"]');
  await expect(page.locator(".board")).toContainText("Hidden student");
  await expect(page.locator(".board")).not.toContainText("BadName");
  const r = await page.evaluate(() => __fake.load().ugc_reports);
  expect(r[0]).toMatchObject({ place: "league", nickname: "BadName" });
});

test("app-store reviewer: the review email asks for a password instead of a code; other emails still get a code", async ({ page }) => {
  await page.goto("/app/");
  await page.click('[data-role="parent"]');
  await page.fill("#em", "AppReview@weenu.com");
  await page.click("#emGo");
  await expect(page.getByRole("heading", { name: "Review account" })).toBeVisible();
  await expect(page.locator("#otp")).toHaveCount(0);
  await page.fill("#pw", "wrong");
  await page.click("#pwGo");
  await expect(page.locator("#pwMsg")).toHaveText(/didn't work/);
  await page.click("#other");
  await page.fill("#em", "someone@example.com");
  await page.click("#emGo");
  await expect(page.locator("#otp")).toBeVisible();
  await page.click("#other");
  await page.fill("#em", "appreview@weenu.com");
  await page.click("#emGo");
  await page.fill("#pw", "review-pass");
  await page.click("#pwGo");
  await expect(page.locator("#go")).toBeVisible();
});

test("parent cheers: the parent view sends one of three stickers, signed once; the student sees it on Today with the time", async ({ page }) => {
  await signIn(page, "cheer@example.com");
  await page.evaluate(() => { const db = __fake.load(); const d = 864e5;
    db.entitlements = [{ user_id: USER.id, program_start: new Date(Date.now() - 9 * d).toISOString(), expires_at: new Date(Date.now() + 356 * d).toISOString() }]; __fake.save(db); });
  await page.reload(); await expect(page.locator("#go")).toBeVisible();
  await openParent(page); await openFamily(page);
  await expect(page.locator(".pch")).toHaveText([/Proud of you/, /Great week/, /High five/]);
  await page.click('[data-pcheer="proud"]');
  await expect(page.locator(".cpsheet h2")).toHaveText("Sign your cheer");
  await page.click('[data-psender="Mom"]');
  await expect(page.locator('[data-pcheer="proud"]')).toBeDisabled();
  await expect(page.locator('[data-pcheer="proud"] [aria-label="Sent"]')).toBeVisible();
  await page.click('[data-pcheer="five"]');                                  // signed once: no second ask
  await expect(page.locator('[data-pcheer="five"]')).toBeDisabled();
  expect((await rowsOf(page, "parent_cheers")).map(c => c.kind + ":" + c.sender).sort()).toEqual(["five:Mom", "proud:Mom"]);
  await page.click("#exitP");
  await page.click('.tabbar button[data-tab="today"]');
  await expect(page.locator(".cheersT .mych")).toHaveCount(2);
  await expect(page.locator(".cheersT .mych").first()).toContainText("Mom");
  await expect(page.locator(".cheersT .mych").first()).toHaveAttribute("title", "Proud of you");
  await expect(page.locator(".cheersT .mych time").first()).toHaveText(/\d{1,2}:\d{2} [AP]M/);
});

test("typing practice: on by default under the word card, off with one tap, back on from Settings", async ({ page }) => {
  await signIn(page, "typer@example.com");
  await page.click("#go"); await page.click("#reveal");
  await expect(page.locator("#ty")).toBeVisible();
  await page.fill("#ty", (await page.locator("#ty").getAttribute("placeholder")));
  await expect(page.locator("#tyN")).toContainText("Typed 1");
  await page.click("#tyOff");
  await expect(page.locator("#ty")).toHaveCount(0);
  await expect(page.locator("#tyMsg")).toContainText("Typing is off");
  await page.click("#got");
  await page.click("#reveal");                                         // the next new word: no typing box
  await expect(page.locator("#got")).toBeVisible();
  await expect(page.locator("#ty")).toHaveCount(0);
  await page.click("#quit");
  await openSettings(page);
  await expect(page.locator("#tyOpt")).not.toBeChecked();
  await page.check("#tyOpt");
  expect(await page.evaluate(() => localStorage.getItem(LS + ":typeit"))).toBe("on");
});

test("news: a returning student sees the A's Saturday notice once; a new student never does", async ({ page }) => {
  await signIn(page, "news.student@example.com");
  await expect(page.locator(".qc.news")).toHaveCount(0);           // brand new: nothing to explain
  await page.click("#go");
  let answered = 0;
  for (let k = 0; k < 60 && answered < 2; k++) { const r = await step(page); if (r === "answered") answered++; if (r === "none" || r === "end") break; }
  await page.click("#quit");
  await expect.poll(() => flushed(page)).toBe(0);
  await page.reload(); await expect(page.locator("#go")).toBeVisible();
  const news = page.locator(".qc.news");
  await expect(news).toContainText("We have a new name: A's Saturday");
  await expect(news).toContainText("Turn it off in Settings");
  await expect(news).toContainText("Remove it and add the app again");
  await news.getByRole("button", { name: "Got it" }).click();
  await expect(news).toHaveCount(0);
  await page.reload(); await expect(page.locator("#go")).toBeVisible();
  await expect(page.locator(".qc.news")).toHaveCount(0);           // once only
});

test("tablet: a paid student's Today keeps the plan card at 900px and wider", async ({ page }) => {
  await page.setViewportSize({ width: 1032, height: 1376 });
  await signIn(page, "tablet.paid@example.com");
  await page.evaluate(() => { const db = __fake.load(), d = 864e5;
    db.entitlements = [{ user_id: USER.id, program_start: new Date(Date.now() - 3 * d).toISOString(), expires_at: new Date(Date.now() + 360 * d).toISOString() }]; __fake.save(db); });
  await page.reload();
  await expect(page.locator("#go")).toBeVisible();                 // before the fix, the whole page below the day heading was lost
  await expect(page.getByText("Today's plan", { exact: false }).first()).toBeVisible();
});

// owner 2026-12-29: after deleting and reinstalling the web app, getting back into the old account must be obvious
test("returning user: 'Already have an account?' signs in with the old email, no role step, and never creates an account", async ({ page }) => {
  await signIn(page, "old.family@example.com");
  await page.evaluate(() => sb.auth.signOut());
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();   // this device signed in before
  await page.evaluate(() => Object.keys(localStorage).filter(k => k !== "__fakedb").forEach(k => localStorage.removeItem(k)));
  await page.reload();                                                                // like a reinstall: nothing of the app on the device
  await expect(page.locator("#toBack")).toBeVisible();
  await page.click("#toBack");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.locator("[data-role]")).toHaveCount(0);
  await page.fill("#em", "typo.family@example.com"); await page.click("#emGo");      // a typo: no empty second account
  await expect(page.locator("#emMsg")).toContainText("No account uses");
  await page.fill("#em", "old.family@example.com"); await page.click("#emGo");
  await page.fill("#otp", "123456");
  await expect(page.locator("#go")).toBeVisible();
});

test("free access code: a wide code box and a small Apply button", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, "code.box@example.com");
  await page.click(".unlockbar .giftform summary");
  const inp = await page.locator(".unlockbar .giftIn").boundingBox(), btn = await page.locator(".unlockbar [data-gift-go]").boundingBox();
  expect(inp.width).toBeGreaterThan(btn.width * 1.8);
  expect(btn.width).toBeLessThan(120);
});

test("parent sample report is drawn with the current app parts, not a picture", async ({ page }) => {
  await signIn(page, "sample.look@example.com");
  await openParent(page);
  await expect(page.locator(".psample .wkst")).toBeVisible();
  await expect(page.locator(".psample .qc")).toContainText("Day 23");
  await expect(page.locator(".ppreview img[src*='parent-preview']")).toHaveCount(0);
});

// owner 2026-12-29 (mockup docs/mockups/parent-account-v1.html): guardian accounts
test("guardian account: parent signs up with their own email, child allows, parent sees a summary only, cheers, can't study; child asks to unlock and can remove", async ({ page }) => {
  // the child studies a little first
  await signIn(page, "mia@example.com");
  await page.click("#go"); for (let k = 0; k < 8; k++) { const r = await step(page); if (r === "none" || r === "end") break; } await page.click("#quit").catch(() => {});
  await openSettings(page); await page.click("#signOut");

  // the parent: Start free -> I'm a parent -> own email
  await page.click("#toNew");
  await page.click('[data-role="parent"]');
  await expect(page.locator("#app")).toContainText("your own email");
  await page.fill("#em", "grandma@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await expect(page.getByRole("heading", { name: "Connect your child" })).toBeVisible();
  await expect(page.locator("#pin")).toHaveCount(0);                                 // guardian accounts never had a PIN
  await expect(page.locator('.tabbar button[data-tab="words"]')).toBeHidden();      // no studying in a guardian account
  await expect(page.locator("#go")).toHaveCount(0);
  await page.fill("#gEm", "mia@example.com");
  await page.click('[data-glabel="Other"]'); await page.fill("#gOther", "Grandma");
  await page.click("#gSend");
  await expect(page.locator(".gwait")).toContainText("mia@example.com");
  expect(await page.evaluate(() => __fake.calls.includes("guardian link_sent"))).toBe(true);
  await page.click('.tabbar button[data-tab="progress"]'); await page.click("#signOut");

  // the child: Welcome back -> Allow card on Today -> Allow -> Family lists Grandma
  await page.fill("#em", "mia@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await expect(page.locator(".gask")).toContainText("Grandma wants to see your progress");
  await page.click("[data-gallow]");
  await expect(page.locator(".gask")).toHaveCount(0);
  // students never pay: they ask
  await page.click(".unlockbar [data-gask]");
  await expect(page.locator(".unlockbar")).toContainText("Asked Grandma");
  expect(await page.evaluate(() => __fake.load().unlock_requests.length)).toBe(1);
  await page.click('.tabbar button[data-tab="progress"]'); await page.click('.setrows [data-tab-go="family"]');
  await expect(page.locator(".frow")).toContainText("Grandma");
  await openSettings(page); await page.click("#signOut");

  // the guardian again: summary (free trial: only today), the child's ask, a cheer signed Grandma, plans for the child
  await page.fill("#em", "grandma@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await expect(page.locator("#app")).toContainText("studied today");
  await expect(page.locator(".gask")).toContainText("asked you to unlock");
  await page.click('[data-gcheer="proud"]');
  await expect(page.locator("#gcMsg")).toContainText("Sent");
  expect(await page.evaluate(() => __fake.load().parent_cheers.map(c => c.sender))).toEqual(["Grandma"]);
  await page.click('.tabbar button[data-tab="friends"]');
  await expect(page.locator('[data-gbuy="program"]')).toBeVisible();
  // paid (the webhook gives the access to the child): the guardian sees the numbers
  await page.evaluate(() => { const db = __fake.load(), kid = db.parent_links[0].student_id, d = 864e5;
    db.entitlements = [{ user_id: kid, program_start: new Date().toISOString(), expires_at: new Date(Date.now() + 365 * d).toISOString() }]; __fake.save(db); });
  await page.reload();
  await expect(page.locator(".pgrid")).toContainText("words learned");
  await expect(page.locator(".pgrid")).toContainText("Day 1");
  await page.click('.tabbar button[data-tab="progress"]'); await page.click("#signOut");

  // the child removes Grandma; the guardian no longer sees the child
  await page.fill("#em", "mia@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await page.click('.tabbar button[data-tab="progress"]'); await page.click('.setrows [data-tab-go="family"]');
  page.once("dialog", d => d.accept());
  await page.click("[data-gunlink]");
  await expect(page.locator(".frow")).toHaveCount(0);
  expect(await page.evaluate(() => __fake.load().parent_links.length)).toBe(0);
});

test("guardian request to an email without an account says sent, and a student account can't send requests", async ({ page }) => {
  await signIn(page, "kid.only@example.com");
  expect(await page.evaluate(async () => (await sb.rpc("request_guardian_link", { p_email: "x@example.com", p_label: "Mom" })).data)).toBe("not_guardian");
  await openSettings(page); await page.click("#signOut");
  await page.click("#toNew"); await page.click('[data-role="parent"]');
  await page.fill("#em", "dad@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await page.fill("#gEm", "nobody.here@example.com"); await page.click("#gSend");
  await expect(page.locator(".gwait")).toContainText("nobody.here@example.com");
});

test("before the terms' effective date (CFG.guardianFrom) nothing changes: 'I'm a parent' makes a study account, students buy as before, no Family row", async ({ page }) => {
  await page.addInitScript(() => { let v; Object.defineProperty(window, "AS_CONFIG", { configurable: true, get: () => v, set: x => { v = Object.assign(x, { guardianFrom: "2099-01-01T00:00:00Z" }); } }); });
  await page.goto("/app/");
  await expect(page.locator('[data-role="parent"]')).toContainText("for my child");
  await page.click('[data-role="parent"]');
  await expect(page.locator("#app")).not.toContainText("your own email");
  await page.fill("#em", "early.parent@example.com"); await page.click("#emGo"); await page.fill("#otp", "123456");
  await expect(page.locator("#go")).toBeVisible();                       // a study account, as before
  expect(await page.evaluate(() => __fake.load().profiles.find(p => p.user_id === USER.id).role || null)).not.toBe("parent");
  await expect(page.locator(".unlockbar [data-gask]")).toHaveCount(0);
  await expect(page.locator('.unlockbar [data-tab-go="parent"]')).toBeVisible();
  await page.click('.tabbar button[data-tab="progress"]');
  await expect(page.locator('.setrows [data-tab-go="family"]')).toHaveCount(0);
});

test("no parent PIN: accounts with and without an old PIN open the parent view the same way; records, access and settings stay as they were", async ({ page }) => {
  await signIn(page, "pinless@example.com");
  await page.click("#go"); for (let k = 0; k < 6; k++) { const r = await step(page); if (r === "none" || r === "end") break; } await page.click("#quit").catch(() => {});
  const snap = () => page.evaluate(() => { const db = __fake.load(), id = USER.id, p = db.profiles.find(x => x.user_id === id) || {};
    return { events: (db.learning_events || []).filter(e => e.user_id === id).length, ent: JSON.stringify((db.entitlements || []).filter(e => e.user_id === id)),
      pin: p.parent_pin, name: p.student_name, minutes: p.minutes, weekly: p.weekly_report, email: p.report_email, lang: p.report_lang }; });
  for (const pin of ["4321", ""]) {
    await page.evaluate(pin => { const db = __fake.load(), d = 864e5, id = USER.id, p = db.profiles.find(x => x.user_id === id);
      Object.assign(p, { parent_pin: pin, student_name: "Rio", weekly_report: true, report_email: "home@example.com", report_lang: "ko" });
      db.entitlements = [{ user_id: id, program_start: new Date(Date.now() - 5 * d).toISOString(), expires_at: new Date(Date.now() + 360 * d).toISOString() }]; __fake.save(db); }, pin);
    await page.reload(); await expect(page.locator("#go")).toBeVisible();
    await page.waitForTimeout(1600);                    // let any pending events reach the fake server first
    const before = await snap();
    expect(await page.evaluate(() => "parent_pin" in (PROFILE || {}))).toBe(false);   // the app never holds the old PIN
    await openParent(page);
    await expect(page.locator(".psum")).toBeVisible(); await expect(page.locator("#pin")).toHaveCount(0);
    await expect(page.locator("#pinReset")).toHaveCount(0);
    await expect(page.locator("#rpE")).toHaveValue("home@example.com");
    await page.click("#nmGo");                           // saving the name must not write the PIN column
    await page.click("#exitP"); await expect(page.locator(".setrows")).toBeVisible();
    await page.waitForTimeout(300);
    expect(await snap()).toEqual(before);
  }
});

test("no parent PIN: a free account sees the sample and Plan, opens Family settings in one tap, and sees no report numbers", async ({ page }) => {
  await signIn(page, "freefam@example.com");
  await page.evaluate(() => { const db = __fake.load(); db.profiles.find(x => x.user_id === USER.id).parent_pin = "9999"; __fake.save(db); });
  await page.reload(); await expect(page.locator("#go")).toBeVisible();
  await openParent(page);
  await expect(page.locator("#pin")).toHaveCount(0);
  await expect(page.locator(".ppreview .psample")).toBeVisible();
  await expect(page.locator("#guardianOk")).toBeVisible();          // the parent-or-guardian box before paying stays
  await page.click("#famOpen");
  await expect(page.locator(".psum")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Report emails" })).toHaveCount(0);
  await expect(page.locator(".ppreview")).toBeVisible();
  expect(await page.evaluate(() => __fake.load().profiles.find(x => x.user_id === USER.id).parent_pin)).toBe("9999");   // old value kept in the DB
});

test("before the PIN switch date (CFG.pinFreeFrom) the parent PIN works as before: set it, enter it, Change PIN", async ({ page }) => {
  await page.addInitScript(() => { let v; Object.defineProperty(window, "AS_CONFIG", { configurable: true, get: () => v, set: x => { v = Object.assign(x, { pinFreeFrom: "2099-01-01T00:00:00Z" }); } }); });
  await signIn(page, "oldpin@example.com");
  await page.evaluate(() => { const db = __fake.load(), d = 864e5;
    db.entitlements = [{ user_id: USER.id, program_start: new Date().toISOString(), expires_at: new Date(Date.now() + 365 * d).toISOString() }]; __fake.save(db); });
  await page.reload(); await expect(page.locator("#go")).toBeVisible();
  await openParent(page);
  await expect(page.locator("#pin")).toBeVisible(); await expect(page.locator(".psum")).toHaveCount(0);
  await page.fill("#pin", "2580"); await page.click("#pinGo");
  await expect(page.locator(".psum")).toBeVisible(); await expect(page.locator("#pinReset")).toBeVisible();
  expect(await page.evaluate(() => __fake.load().profiles.find(x => x.user_id === USER.id).parent_pin)).toBe("2580");
  await page.click("#exitP"); await openParent(page);
  await page.fill("#pin", "1111"); await page.click("#pinGo");
  await expect(page.locator("#pinMsg")).toHaveText("That PIN doesn't match.");
  await page.fill("#pin", "2580"); await page.click("#pinGo"); await expect(page.locator(".psum")).toBeVisible();
});
