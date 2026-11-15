// Read-only export of pilot users' data before any migration (Phase 0, item 7).
// It only READS. Nothing in the database is changed.
//
// Run (PowerShell, from the project folder), after the owner approves:
//   $env:NODE_EXTRA_CA_CERTS = "C:\ProgramData\Avast Software\Avast\wscert.pem"   # Avast HTTPS scanning on this PC
//   $env:SUPABASE_SECRET_KEY = "<Supabase > Project Settings > API Keys > secret key>"   # never commit or paste it anywhere
//   node scripts/export-pilot-data.mjs
//
// Output: backups/<timestamp>/ (git-ignored; holds personal data, keep it private)
//   progress.json, entitlements.json, payments.json   full rows
//   users.json                                         id, email, created_at, last_sign_in_at only
//   manifest.json                                      row counts + SHA-256 of every file, for later verification
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const URL_ = process.env.SUPABASE_URL || "https://hlwqsddmuoxmhvhoqrwo.supabase.co";
const KEY = process.env.SUPABASE_SECRET_KEY;
if (!KEY) {
  console.error("Set SUPABASE_SECRET_KEY first (Supabase > Project Settings > API Keys > secret key).");
  process.exit(1);
}
// New-style secret keys go in the apikey header; legacy service_role JWTs also need the Bearer header.
const headers = { apikey: KEY, ...(KEY.startsWith("eyJ") ? { Authorization: `Bearer ${KEY}` } : {}) };

async function getJSON(path) {
  const r = await fetch(URL_ + path, { headers });
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
async function table(name, order) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = await getJSON(`/rest/v1/${name}?select=*&order=${order}&limit=1000&offset=${from}`);
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
async function users() {
  const out = [];
  for (let page = 1; ; page++) {
    const r = await getJSON(`/auth/v1/admin/users?page=${page}&per_page=1000`);
    const list = r.users || [];
    out.push(...list.map(u => ({ id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at })));
    if (list.length < 1000) return out;
  }
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = join("backups", stamp);
mkdirSync(dir, { recursive: true });

const data = {
  "progress.json": await table("progress", "user_id"),
  "entitlements.json": await table("entitlements", "user_id"),
  "payments.json": await table("payments", "created_at"),
  "users.json": await users(),
};
const manifest = { exported_at: new Date().toISOString(), project: URL_, files: {} };
for (const [file, rows] of Object.entries(data)) {
  const text = JSON.stringify(rows, null, 1);
  writeFileSync(join(dir, file), text);
  manifest.files[file] = { rows: rows.length, sha256: createHash("sha256").update(text).digest("hex") };
}
writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 1));

console.log("Backup written to", dir);
for (const [f, m] of Object.entries(manifest.files)) console.log(`  ${f.padEnd(18)} ${String(m.rows).padStart(5)} rows`);
