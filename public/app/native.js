/* A's SAT Words: the iPhone / Android app shell (Capacitor). On the web this file does nothing (ASNative.on === false).
   In the store apps:
   - purchases go through Apple / Google in-app purchase via RevenueCat (store rules: no outside checkout inside the app).
     RevenueCat's appUserID is the Supabase user id, and the revenuecat-webhook edge function grants access from that.
   - no web prices, no web checkout links, no free-code box (codes are redeemed on sat.weenu.com; access then shows in the app).
   - daily reminder = a local notification on the device (no server, no push token).
   - outside pages (About, terms) open in the system browser sheet; Android's back button goes back a screen. */
window.ASNative = (function () {
  const C = window.Capacitor;
  const on = !!(C && typeof C.isNativePlatform === "function" && C.isNativePlatform());
  const platform = on ? C.getPlatform() : "web";            // "ios" | "android" | "web"
  const P = (on && C.Plugins) || {};
  const CFG = window.AS_CONFIG || {};
  const IAP = CFG.iap || {};                                  // { appleKey, googleKey, products: { program, advanced, bundle } }
  let ready = null, products = {};

  function setup(userId) {
    if (!on || !P.Purchases || !userId) return Promise.resolve(false);
    if (ready) return ready;
    const apiKey = platform === "ios" ? IAP.appleKey : IAP.googleKey;
    if (!apiKey) return (ready = Promise.resolve(false));
    ready = P.Purchases.configure({ apiKey, appUserID: userId })
      .then(() => loadProducts()).then(() => true).catch(() => false);
    return ready;
  }
  async function loadProducts() {
    const ids = Object.values(IAP.products || {}).filter(Boolean);
    if (!ids.length) return;
    try {
      const r = await P.Purchases.getProducts({ productIdentifiers: ids, type: "NON_SUBSCRIPTION" });
      (r.products || []).forEach(p => { products[p.identifier] = p; });
    } catch (e) {}
  }
  const productFor = kind => products[(IAP.products || {})[kind]] || null;
  // the store's own price in the buyer's currency, e.g. "₩39,000" or "$29.99"
  const price = kind => { const p = productFor(kind); return p ? p.priceString : ""; };
  async function buy(kind, userId) {
    if (!(await setup(userId))) return { ok: false, why: "unavailable" };
    const p = productFor(kind);
    if (!p) return { ok: false, why: "unavailable" };
    try { await P.Purchases.purchaseStoreProduct({ product: p }); return { ok: true }; }
    catch (e) { return { ok: false, why: e && (e.userCancelled || e.code === "1" || /cancel/i.test(e.message || "")) ? "cancelled" : "error" }; }
  }
  // Apple requires a way to restore purchases made with the same store account
  async function restore(userId) {
    if (!(await setup(userId))) return false;
    try { await P.Purchases.restorePurchases(); return true; } catch (e) { return false; }
  }
  function logout() { if (on && P.Purchases && ready) { P.Purchases.logOut().catch(() => {}); ready = null; products = {}; } }

  function openExternal(url) {
    if (on && P.Browser) { P.Browser.open({ url }); return true; }
    return false;
  }
  // one notification a day at hh:mm, replacing any earlier schedule
  async function remind(onOff, hhmm, text) {
    if (!on || !P.LocalNotifications) return false;
    const LN = P.LocalNotifications;
    try {
      await LN.cancel({ notifications: [{ id: 1 }] });
      if (!onOff) return true;
      const perm = await LN.requestPermissions();
      if (perm.display !== "granted") return false;
      const [hour, minute] = String(hhmm || "19:00").split(":").map(Number);
      await LN.schedule({ notifications: [{ id: 1, title: "A's SAT Words", body: text || "Your 15 minutes are waiting. Keep the streak going!",
        schedule: { on: { hour, minute }, allowWhileIdle: true } }] });
      return true;
    } catch (e) { return false; }
  }
  function tap() { if (on && P.Haptics) P.Haptics.impact({ style: "LIGHT" }).catch(() => {}); }

  if (on) {
    document.documentElement.classList.add("native", "native-" + platform);
    try { P.StatusBar && P.StatusBar.setStyle({ style: "LIGHT" }); } catch (e) {}
    window.addEventListener("load", () => { try { P.SplashScreen && P.SplashScreen.hide(); } catch (e) {} });
    // links to other pages of the site open in the browser sheet, so the app never turns into a website
    document.addEventListener("click", e => {
      const a = e.target.closest && e.target.closest("a[href]");
      if (!a) return;
      const u = new URL(a.getAttribute("href"), "https://sat.weenu.com/app/");
      if (u.pathname.startsWith("/app/") && !a.target) return;
      if (u.protocol === "mailto:") return;
      e.preventDefault();
      openExternal(u.origin === location.origin ? "https://sat.weenu.com" + u.pathname + u.search + u.hash : u.href);
    }, true);
    if (P.App) P.App.addListener("backButton", () => { if (typeof window.ASNativeBack === "function" && window.ASNativeBack()) return; P.App.minimizeApp(); });
  }
  return { on, platform, setup, price, buy, restore, logout, openExternal, remind, tap };
})();
