// In-app purchases (iPhone / Android apps) through RevenueCat. Pure function, so the webhook and the tests share it.
// The app logs in to RevenueCat with appUserID = the Supabase user id, so app_user_id says whose access to change.
// Products are one-time (non-renewing) purchases that map to the same kinds as the website: program, advanced, bundle.
//   NON_RENEWING_PURCHASE / INITIAL_PURCHASE -> grant (same rules as Paddle, ../_shared/access.mjs)
//   CANCELLATION of a purchase we recorded   -> refund (RevenueCat sends this when Apple or Google refunds it)
// Assumption (state it, don't guess): RevenueCat reports refunds of non-renewing purchases as CANCELLATION with the
// original transaction id; anything else is ignored and stays visible in RevenueCat for the owner to handle by hand.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rcDecision(body, products) {
  const ev = body && body.event;
  if (!ev || typeof ev !== "object") return { action: "ignore", why: "no event" };
  const userId = [ev.app_user_id, ev.original_app_user_id, ...(ev.aliases || [])].find((x) => typeof x === "string" && UUID.test(x));
  const kind = Object.keys(products).find((k) => products[k] && products[k] === ev.product_id) || null;
  const txId = ev.transaction_id ? "rc:" + ev.transaction_id : null;
  if (ev.type === "TEST") return { action: "ignore", why: "test" };
  if (!userId) return { action: "ignore", why: "no user" };
  if (!kind) return { action: "ignore", why: "unknown product" };
  if (!txId) return { action: "ignore", why: "no transaction" };
  if (ev.type === "NON_RENEWING_PURCHASE" || ev.type === "INITIAL_PURCHASE")
    return { action: "grant", userId, kind, txId, store: ev.store || null, sandbox: ev.environment === "SANDBOX",
      currency: ev.currency || null, total: ev.price_in_purchased_currency != null ? String(ev.price_in_purchased_currency) : null };
  if (ev.type === "CANCELLATION") return { action: "refund", userId, kind, txId };
  return { action: "ignore", why: "event " + ev.type };
}
