// Moves the old one-row-per-user progress (public.progress) into public.learning_events.
// Uses the same tested function as the app (public/app/core.js legacyToEvents), with the same
// deterministic ids, so the server run and the app's own on-login migration can never double up.
// Nothing is deleted or changed in public.progress.
//
//   node scripts/migrate-progress-to-events.mjs --backup backups/<dir>   plan from a local backup (no network)
//   node scripts/migrate-progress-to-events.mjs --dry-run                plan from the live database (read-only)
//   node scripts/migrate-progress-to-events.mjs --apply                  insert (needs a fresh backup first)
//   node scripts/migrate-progress-to-events.mjs --verify                 compare old rows and migrated events
//   node scripts/migrate-progress-to-events.mjs --rollback               delete ONLY the migrated rows (ids "migr1:...")
//
// Live modes need, in the same PowerShell window:
//   $env:NODE_EXTRA_CA_CERTS = "C:\ProgramData\Avast Software\Avast\wscert.pem"
//   $env:SUPABASE_SECRET_KEY = Read-Host "secret key"
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const require = createRequire(import.meta.url);
const C = require("../public/app/core.js");

const BATCH = "migr1", TZ = process.env.MIGRATION_TZ || "America/New_York";
const args = process.argv.slice(2), mode = args.find(a => a.startsWith("--")) || "--dry-run";
const URL_ = process.env.SUPABASE_URL || "https://hlwqsddmuoxmhvhoqrwo.supabase.co", KEY = process.env.SUPABASE_SECRET_KEY;
const headers = () => ({ apikey: KEY, "Content-Type": "application/json", ...(KEY && KEY.startsWith("eyJ") ? { Authorization: `Bearer ${KEY}` } : {}) });

async function http(method, path, body, extra = {}) {
  const r = await fetch(URL_ + path, { method, headers: { ...headers(), ...extra }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${(await r.text()).slice(0, 300)}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
async function all(path) { const out = []; for (let o = 0; ; o += 1000) { const p = await http("GET", `${path}&limit=1000&offset=${o}`); out.push(...p); if (p.length < 1000) return out; } }

const toRow = (user, ev) => ({ id: ev.id, user_id: user, kind: ev.kind, word: ev.word || null, correct: null, retry: false, unit_test: false,
  from_state: null, to_state: ev.kind === "migrated" ? ev.data.state : null, reason: ev.kind === "migrated" ? "migrated_" + ev.data.from + (ev.data.needsCheck ? "_needs_check" : "") : ev.kind,
  at: new Date(ev.at).toISOString(), local_day: ev.day, round: 1, session: BATCH, data: ev.data });

function plan(progressRows) {
  const at = Date.now(), rows = [], perUser = [];
  for (const p of progressRows) {
    const st = p.state || {};
    if (st.engine) { perUser.push({ user: p.user_id, skipped: "already written by the new app" }); continue; }
    const evs = C.legacyToEvents(p.user_id, st, { batch: BATCH, at, tz: TZ, from: "progress" });
    const words = evs.filter(e => e.kind === "migrated");
    perUser.push({ user: p.user_id, words: words.length, needsCheck: words.filter(e => e.data.needsCheck).length,
      states: words.reduce((m, e) => (m[e.data.state] = (m[e.data.state] || 0) + 1, m), {}), days: evs.filter(e => e.kind === "legacy_day").length,
      stars: evs.filter(e => e.kind === "legacy_stars").length, events: evs.length });
    rows.push(...evs.map(e => toRow(p.user_id, e)));
    if (st.settings) rows.profiles = (rows.profiles || []).concat({ user_id: p.user_id, minutes: [5, 10, 15, 20, 30, 45].includes(st.settings.minutes) ? st.settings.minutes : 15, student_name: st.settings.name || "", parent_pin: st.settings.pin || "" });
  }
  return { rows, perUser };
}
const short = id => id.slice(0, 8);
function report(perUser) {
  console.table(perUser.map(u => ({ user: short(u.user), ...u, user_: undefined, states: u.states ? JSON.stringify(u.states) : u.skipped })).map(({ user_, ...r }) => r));
  const t = perUser.reduce((a, u) => ({ words: a.words + (u.words || 0), check: a.check + (u.needsCheck || 0), events: a.events + (u.events || 0) }), { words: 0, check: 0, events: 0 });
  console.log(`users ${perUser.length} | words carried over ${t.words} | flagged for a check ${t.check} | events to insert ${t.events}`);
}

if (mode === "--backup") {
  const dir = args[args.indexOf("--backup") + 1];
  if (!dir || !existsSync(join(dir, "progress.json"))) { console.error("usage: --backup backups/<dir>"); process.exit(1); }
  const { perUser } = plan(JSON.parse(readFileSync(join(dir, "progress.json"), "utf8")));
  console.log(`PLAN from local backup ${dir} (nothing is sent anywhere)`); report(perUser);
  process.exit(0);
}
if (!KEY) { console.error("Set SUPABASE_SECRET_KEY first (see the top of this file)."); process.exit(1); }
const progress = await all("/rest/v1/progress?select=user_id,state&order=user_id");

if (mode === "--dry-run") { console.log("DRY RUN (read-only)"); report(plan(progress).perUser); }
else if (mode === "--apply") {
  const { rows, perUser } = plan(progress);
  for (let i = 0; i < rows.length; i += 500)
    await http("POST", "/rest/v1/learning_events?on_conflict=id", rows.slice(i, i + 500), { Prefer: "resolution=ignore-duplicates,return=minimal" });
  if (rows.profiles && rows.profiles.length)   // only creates missing profiles; existing ones are left alone
    await http("POST", "/rest/v1/profiles?on_conflict=user_id", rows.profiles, { Prefer: "resolution=ignore-duplicates,return=minimal" });
  console.log("APPLIED (existing rows were skipped)"); report(perUser);
}
else if (mode === "--verify") {
  const evs = await all(`/rest/v1/learning_events?select=id,user_id,kind,word&id=like.${BATCH}:*&order=id`);
  const bad = [];
  for (const p of progress) {
    const st = p.state || {}; if (st.engine) continue;
    const mine = evs.filter(e => e.user_id === p.user_id);
    const want = { words: Object.keys(st.srs || {}).length, days: Object.keys(st.log || {}).length, stars: Object.keys(st.units || {}).length };
    const got = { words: mine.filter(e => e.kind === "migrated").length, days: mine.filter(e => e.kind === "legacy_day").length, stars: mine.filter(e => e.kind === "legacy_stars").length };
    const ok = want.words === got.words && want.days === got.days && want.stars === got.stars;
    console.log(`${short(p.user_id)}  words ${got.words}/${want.words}  days ${got.days}/${want.days}  stars ${got.stars}/${want.stars}  ${ok ? "OK" : "MISMATCH"}`);
    if (!ok) bad.push(p.user_id);
  }
  console.log(bad.length ? `MISMATCH for ${bad.length} user(s)` : "VERIFIED: every old word, day and star has a migrated event");
  process.exitCode = bad.length ? 1 : 0;
}
else if (mode === "--rollback") {
  await http("DELETE", `/rest/v1/learning_events?id=like.${BATCH}:*`, null, { Prefer: "return=minimal" });
  console.log(`ROLLED BACK: removed migrated events (${BATCH}:*). public.progress was never changed. Redeploy the previous app version to finish the rollback.`);
}
else { console.error("unknown mode " + mode); process.exit(1); }
