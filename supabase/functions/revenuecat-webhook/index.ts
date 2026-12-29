// RevenueCat webhook (App Store / Google Play in-app purchases) -> grants access in public.entitlements.
// Deploy: supabase functions deploy revenuecat-webhook --no-verify-jwt
// Secrets: RC_WEBHOOK_AUTH (the Authorization header value set in RevenueCat > Integrations > Webhooks),
//          RC_PRODUCT_PROGRAM, RC_PRODUCT_ADVANCED, RC_PRODUCT_BUNDLE (store product ids, same on both stores),
//          RC_ALLOW_SANDBOX ("true" while testing and during App Review: reviewers buy in the sandbox).
// Rules live in ../_shared/iap.mjs (which event does what) and ../_shared/access.mjs (how long), both unit-tested.
import { createClient } from "npm:@supabase/supabase-js@2";
import { grant, refund } from "../_shared/access.mjs";
import { rcDecision, pickIntent } from "../_shared/iap.mjs";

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
    // a guardian account bought a gift for a connected child: give it to the child of the newest intent (see iap.mjs)
    let target = d.userId, payerId: string | null = null;
    const { data: prof } = await admin.from("profiles").select("role").eq("user_id", d.userId).maybeSingle();
    if (prof?.role === "parent") {
      payerId = d.userId;
      const { data: intents } = await admin.from("purchase_intents").select("*").eq("guardian_id", d.userId)
        .gte("created_at", new Date(Date.now() - 3600e3).toISOString());
      const it = pickIntent(intents ?? [], d.kind, Date.now());
      const { data: link } = it ? await admin.from("parent_links").select("student_id").eq("parent_id", d.userId).eq("student_id", it.student_id).maybeSingle() : { data: null };
      if (!it || !link) {   // nothing to give it to: record the payment, grant nothing, the owner checks it in RevenueCat
        await admin.from("payments").insert({ transaction_id: d.txId, user_id: null, payer_id: payerId, kind: d.kind, currency: d.currency, total: d.total, status: "unmatched", raw: body });
        return new Response("gift without intent", { status: 200 });
      }
      target = it.student_id;
      await admin.from("purchase_intents").update({ used_tx: d.txId }).eq("id", it.id);
    }
    const { data: ent } = await admin.from("entitlements").select("*").eq("user_id", target).maybeSingle();
    const now = new Date();
    const { error } = await admin.from("entitlements").upsert({ user_id: target, ...grant(ent, d.kind, now.getTime()), updated_at: now.toISOString() });
    if (error) return new Response("db error", { status: 500 });   // RevenueCat retries on non-2xx
    await admin.from("payments").insert({ transaction_id: d.txId, user_id: target, kind: d.kind, currency: d.currency, total: d.total, raw: body, ...(payerId ? { payer_id: payerId } : {}) });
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
