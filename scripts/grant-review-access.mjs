// Gives the app-store review account free access to all 1,100 words (Units 1-110) for 2 years.
// Touches exactly one row: entitlements for the user whose email is REVIEW_EMAIL. Nothing else is read for writing,
// no learning data is touched, and no payment row is created (nothing was paid).
//
// Run by the owner in their own terminal (the service role key is typed into Read-Host, never printed):
//   $k = Read-Host "service role key" -AsSecureString
//   $env:SUPABASE_SERVICE_ROLE_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($k))
//   node scripts/grant-review-access.mjs            # dry run: shows what it would do
//   node scripts/grant-review-access.mjs --apply    # writes the one row
//   Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY
import { grant } from "../supabase/functions/_shared/access.mjs";

export const REVIEW_EMAIL = "appreview@weenu.com";

// Pure decision, tested in tests/renewal.test.mjs. Refuses to change an account that already has access.
export function planReviewGrant(users, ent, nowMs) {
  const hits = users.filter(u => (u.email || "").toLowerCase() === REVIEW_EMAIL);
  if (hits.length === 0) return { ok: false, why: `No account for ${REVIEW_EMAIL} yet. Create it first in Supabase (Authentication > Add user).` };
  if (hits.length > 1) return { ok: false, why: `More than one account matches ${REVIEW_EMAIL}; nothing changed.` };
  if (ent) return { ok: false, why: `This account already has an entitlements row (expires ${ent.expires_at}); nothing changed.` };
  const row = grant(null, "bundle", nowMs);   // bundle = all 1,100 words, 730 days
  return { ok: true, userId: hits[0].id, row: { user_id: hits[0].id, ...row, updated_at: new Date(nowMs).toISOString() } };
}

async function main() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY, apply = process.argv.includes("--apply");
  if (!key) { console.error("Set SUPABASE_SERVICE_ROLE_KEY first (Read-Host, see the top of this file)."); process.exit(1); }
  const cfg = await import("node:fs").then(fs => fs.readFileSync(new URL("../public/config.js", import.meta.url), "utf8"));
  const url = (cfg.match(/supabaseUrl:\s*"([^"]+)"/) || [])[1];
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("listUsers: " + error.message);
    users.push(...data.users); if (data.users.length < 1000) break;
  }
  const hit = users.find(u => (u.email || "").toLowerCase() === REVIEW_EMAIL);
  let ent = null;
  if (hit) { const r = await sb.from("entitlements").select("*").eq("user_id", hit.id).maybeSingle(); if (r.error) throw new Error(r.error.message); ent = r.data; }
  const plan = planReviewGrant(users, ent, Date.now());
  if (!plan.ok) { console.log(plan.why); process.exit(plan.why.startsWith("No account") ? 2 : 3); }
  const r = plan.row;
  console.log(`Account: ${REVIEW_EMAIL} (user ${plan.userId.slice(0, 8)}…)`);
  console.log(`Opens:   650-word program + Advanced 450 (Units 1-110, 1,100 words)`);
  console.log(`From:    ${r.program_start.slice(0, 10)}   Expires: ${r.expires_at.slice(0, 10)} (730 days)`);
  if (!apply) { console.log("Dry run. Nothing written. Run again with --apply."); return; }
  const { error } = await sb.from("entitlements").insert(r);   // insert, not upsert: never overwrites an existing row
  if (error) throw new Error("insert: " + error.message);
  const chk = await sb.from("entitlements").select("expires_at,advanced_start").eq("user_id", plan.userId).single();
  console.log(`Written. Check: expires ${chk.data.expires_at.slice(0, 10)}, Advanced open since ${chk.data.advanced_start.slice(0, 10)}.`);
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1].endsWith("grant-review-access.mjs")) main().catch(e => { console.error(e.message); process.exit(1); });
