/* A's Saturday service worker: shows web push reminders and opens the app when one is tapped.
   It does not cache anything (the app always loads fresh), so it can never serve an old version. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "A's Saturday", {
    body: d.body || "", icon: "/icons/icon-192.png", badge: "/icons/favicon-48.png", tag: d.tag || "asat", data: { url: d.url || "/app/?src=push" } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/app/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    for (const w of ws) if (w.url.indexOf("/app/") >= 0 && "focus" in w) { if ("navigate" in w) w.navigate(url); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
