// Web push decisions (Phase 3): iPhone fallback, permission only from a tap, re-subscribe after expiry, 404/410 cleanup
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../public/app/push.js");
const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const android = "Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const full = { hasSW: true, hasPush: true, hasNotification: true };

test("U1 iPhone Safari tab gets the Add to Home Screen guide; the installed app can subscribe", () => {
  assert.equal(P.support({ ua: iphone, standalone: false, ...full }), "install");
  assert.equal(P.support({ ua: iphone, standalone: false, hasSW: true }), "install", "even where Safari hides the push API in tabs");
  assert.equal(P.support({ ua: iphone, standalone: true, ...full }), "ok");
});

test("U2 iPad that reports itself as a Mac is treated as iPad", () => {
  assert.equal(P.support({ ua: ipad, platform: "MacIntel", maxTouchPoints: 5, standalone: false, ...full }), "install");
  assert.equal(P.support({ ua: ipad, platform: "MacIntel", maxTouchPoints: 0, standalone: false, ...full }), "ok", "a real Mac");
});

test("U3 Android Chrome can subscribe; browsers without the push API are told so", () => {
  assert.equal(P.support({ ua: android, standalone: false, ...full }), "ok");
  assert.equal(P.support({ ua: android, standalone: false, hasSW: true, hasPush: false, hasNotification: true }), "unsupported");
});

test("U4 permission is never asked on its own; an expired subscription is renewed when the app opens", () => {
  assert.equal(P.plan({ wanted: false, permission: "granted", hasSub: true }), "none");
  assert.equal(P.plan({ wanted: true, permission: "default", hasSub: false }), "ask", "ask = show the button, not a prompt");
  assert.equal(P.plan({ wanted: true, permission: "denied", hasSub: false }), "blocked");
  assert.equal(P.plan({ wanted: true, permission: "granted", hasSub: false }), "subscribe", "subscription expired or cleared");
  assert.equal(P.plan({ wanted: true, permission: "granted", hasSub: true }), "save");
});

test("U5 404 and 410 from the push service mean delete the subscription; other errors keep it", () => {
  assert.equal(P.gone(410), true); assert.equal(P.gone(404), true);
  assert.equal(P.gone(500), false); assert.equal(P.gone(429), false);
});

test("U6 the public key decodes to the 65-byte P-256 point the browser expects", () => {
  const raw = Buffer.alloc(65, 7); raw[0] = 4;
  const b64url = raw.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const bytes = P.keyBytes(b64url);
  assert.equal(bytes.length, 65); assert.equal(bytes[0], 4);
});
