// Delete my account (Settings > Delete my account). Required by the App Store and Google Play, and a privacy right.
// Deploy: supabase functions deploy delete-account   (JWT verified: only the signed-in user can delete themselves)
// Only ever runs on the user's own explicit request: typed DELETE + a confirm dialog in the app, and {confirm:"DELETE"} here.
// Deleting the auth user removes the account's rows through "on delete cascade" (progress, groups, league, links...).
// Payment records are kept as tax law requires: payments.user_id is "on delete set null", so they lose the link to the person.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json" } });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(token);
  const uid = who?.user?.id;
  if (!uid) return json({ ok: false, error: "signin" }, 401);
  const body = await req.json().catch(() => ({}));
  if (body?.confirm !== "DELETE") return json({ ok: false, error: "confirm" }, 400);
  // a record that the request happened (no email, no name), kept for disputes
  await admin.from("account_deletions").insert({ user_hash: await hash(uid) });
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) return json({ ok: false, error: "failed" }, 500);
  return json({ ok: true });
});

async function hash(s: string) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("as-sat-del:" + s)));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
