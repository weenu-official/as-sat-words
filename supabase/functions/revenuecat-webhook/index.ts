// RevenueCat webhook (App Store / Google Play in-app purchases) -> grants access in public.entitlements.
// Deploy: supabase functions deploy revenuecat-webhook --no-verify-jwt
// Secrets: RC_WEBHOOK_AUTH (the Authorization header value set in RevenueCat > Integrations > Webhooks),
//          RC_PRODUCT_PROGRAM, RC_PRODUCT_ADVANCED, RC_PRODUCT_BUNDLE (store product ids, same on both stores),
//          RC_ALLOW_SANDBOX ("true" while testing and during App Review: reviewers buy in the sandbox).
// Rules live in ../_shared/iap.mjs (which event does what) and ../_shared/access.mjs (how long), both unit-tested.
import { createClient } from "npm:@supabase/supabase-js@2";
import { grant, refund } from "../_shared/access.mjs";
import { rcDecision } from "../_shared/iap.mjs";

const AUTH = Deno.env.get("RC_WEBHOOK_AUTH") ?? "";
const PRODUCTS = {
  program: Deno.env.get("RC_PRODUCT_PROGRAM") ?? "",
  advanced: Deno.env.get("RC_PRODUCT_ADVANCED") ?? "",
  bundle: Deno.env.get("RC_PRODUCT_BUNDLE") ?? "",
};
const SANDBOX_OK = (Deno.env.get("RC_ALLOW_SANDBOX") ?? "true") === "true";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function same(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (!AUTH || !same(req.headers.get("authorization") ?? "", AUTH)) return new Response("unauthorized", { status: 401 });
  const body = await req.json().catch(() => null);
  const d = rcDecision(body, PRODUCTS);
  if (d.action === "ignore") return new Response("ignored: " + d.why, { status: 200 });

  if (d.action === "grant") {
    if (d.sandbox && !SANDBOX_OK) return new Response("sandbox ignored", { status: 200 });
    const { data: seen } = await admin.from("payments").select("transaction_id").eq("transaction_id", d.txId).maybeSingle();
    if (seen) return new Response("duplicate", { status: 200 });
    const { data: user } = await admin.auth.admin.getUserById(d.userId);
    if (!user?.user) return new Response("no such user", { status: 200 });
    const { data: ent } = await admin.from("entitlements").select("*").eq("user_id", d.userId).maybeSingle();
    const now = new Date();
    const { error } = await admin.from("entitlements").upsert({ user_id: d.userId, ...grant(ent, d.kind, now.getTime()), updated_at: now.toISOString() });
    if (error) return new Response("db error", { status: 500 });   // RevenueCat retries on non-2xx
    await admin.from("payments").insert({ transaction_id: d.txId, user_id: d.userId, kind: d.kind, currency: d.currency, total: d.total, raw: body });
  }

  if (d.action === "refund") {
    const { data: pay } = await admin.from("payments").select("*").eq("transaction_id", d.txId).maybeSingle();
    if (pay && pay.status !== "refunded") {
      const { data: ent } = await admin.from("entitlements").select("*").eq("user_id", pay.user_id).maybeSingle();
      if (ent) await admin.from("entitlements").update({ ...refund(ent, pay.kind, Date.now()), updated_at: new Date().toISOString() }).eq("user_id", pay.user_id);
      await admin.from("payments").update({ status: "refunded" }).eq("transaction_id", pay.transaction_id);
    }
  }
  return new Response("ok", { status: 200 });
});
