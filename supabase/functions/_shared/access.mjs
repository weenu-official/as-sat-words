// What a purchase or a refund does to an account's access (stage B, owner 2026-12-13). Pure functions, so the
// Paddle webhook and the tests use exactly the same rules.
//   program  : 650 words. Active account: +1 year on top. Ended or new: 1 year from today; Advanced closes
//              (it was tied to the access that ended).
//   advanced : all 1,100 words. Active account: +1 year on top of the current end date. Ended: 1 year from today.
//   bundle   : all 1,100 words for 2 years (on top of the current end date if still active).
//   extension: the old 30-day review pass (no longer sold; kept so old payments still refund correctly).
export const DAYS = { program: 365, advanced: 365, bundle: 730, extension: 30 };
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

export function kindOf(priceIds, prices) {
  for (const k of ["bundle", "advanced", "program", "extension"]) if (prices[k] && priceIds.includes(prices[k])) return k;
  return null;
}

// ent: the current entitlements row or null. Returns the fields to write (user_id and updated_at are added by the caller).
export function grant(ent, kind, nowMs) {
  const end = ent && ent.expires_at ? Date.parse(ent.expires_at) : 0;
  const active = end > nowMs;
  const base = active ? end : nowMs;
  const keep = (k) => (active && ent && ent[k]) ? ent[k] : null;
  const row = {
    program_start: keep("program_start") ?? iso(nowMs),
    expires_at: iso(base + DAYS[kind] * DAY),
    advanced_start: keep("advanced_start"),
    guarantee_status: (ent && ent.guarantee_status) ?? null,
  };
  if (kind === "advanced" || kind === "bundle") row.advanced_start = row.advanced_start ?? iso(nowMs);
  if (kind === "extension") { row.program_start = (ent && ent.program_start) ?? null; row.advanced_start = (ent && ent.advanced_start) ?? null; }
  return row;
}

// an approved full refund takes back the time that purchase added (never below today) and, for Advanced, closes it
export function refund(ent, kind, nowMs) {
  const out = {};
  if (ent && ent.expires_at) out.expires_at = iso(Math.max(nowMs, Date.parse(ent.expires_at) - (DAYS[kind] || 0) * DAY));
  if (kind === "advanced" || kind === "bundle") out.advanced_start = null;
  return out;
}
