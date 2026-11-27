/* A's SAT Words: web push decisions (Phase 3). Pure helpers, used by the app (window.ASPush) and Node tests.
   iPhone/iPad: web push works only in the app added to the Home Screen (iOS 16.4+), so Safari tabs get the
   3-step "Add to Home Screen" guide instead of a button. Permission is only ever asked from a button tap. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ASPush = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  function isIOS(env) {
    return /iPad|iPhone|iPod/.test(env.ua || "") || (env.platform === "MacIntel" && (env.maxTouchPoints || 0) > 1);
  }
  // "ok": can subscribe here · "install": iPhone/iPad Safari tab, add to Home Screen first · "unsupported"
  function support(env) {
    const api = !!(env.hasSW && env.hasPush && env.hasNotification);
    if (isIOS(env) && !env.standalone) return "install";
    return api ? "ok" : "unsupported";
  }
  // what to do when the app opens (or after the button): keep the server in step with this browser
  //   wanted: the user turned reminders on for this account on this device
  function plan(s) {
    if (!s.wanted) return "none";
    if (s.permission === "denied") return "blocked";
    if (s.permission !== "granted") return "ask";            // only from a button tap
    return s.hasSub ? "save" : "subscribe";                   // no subscription any more (expired or cleared): subscribe again
  }
  // server answer to a push: 404 / 410 mean the subscription is gone for good and should be deleted
  const gone = status => status === 404 || status === 410;
  function keyBytes(b64url) {
    const pad = "=".repeat((4 - (b64url.length % 4)) % 4), b64 = (b64url + pad).replace(/-/g, "+").replace(/_/g, "/");
    const raw = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
    const out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out;
  }
  return { isIOS, support, plan, gone, keyBytes };
});
