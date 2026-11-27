/* A's SAT Words: product measurement (Phase 2).
   What it records: which steps of the first run a device reaches, time on each screen, confusion signals
   (repeated taps, fast tab switching, back navigation, error screens), and time/taps to the first correct answer.
   What it never records: email, names, anything typed, IP. Before sign-in a random device id is the only key;
   after sign-in the account id is attached. Rows go to public.analytics_events (insert-only, no client reads).
   Works in the browser (window.ASMetrics) and in Node tests (module.exports). */
(function (root, factory) {
  const M = factory();
  if (typeof module === "object" && module.exports) module.exports = M;
  else root.ASMetrics = M;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const NAMES = ["landing_view", "landing_cta", "app_open", "login_view", "email_sent", "code_verified", "home_view",
    "session_start", "first_card", "first_correct", "session_end", "screen_time", "rage_tap", "fast_switch",
    "back_nav", "error_view", "survey_shown", "survey_skip", "survey_answer"];
  // first-run funnel, in order (the admin dashboard uses the same list)
  const FUNNEL = ["landing_view", "app_open", "email_sent", "code_verified", "home_view", "first_card", "first_correct"];
  const RAGE = { taps: 3, ms: 1000 }, SWITCH = { changes: 4, ms: 6000 }, QMAX = 300, DWELL_MIN = 300, DWELL_MAX = 30 * 60e3;
  const K = { did: "as-sat-did", ms: "as-sat-m:ms", t0: "as-sat-m:t0", taps: "as-sat-m:taps", q: "as-sat-m:q" };

  // props: small, flat, and never personal. Strings with "@" (emails) are dropped; long strings are cut.
  function clean(p) {
    const out = {};
    if (!p || typeof p !== "object") return out;
    Object.keys(p).slice(0, 12).forEach(k => {
      const v = p[k];
      if (typeof v === "number" && isFinite(v)) out[k] = Math.round(v * 100) / 100;
      else if (typeof v === "boolean") out[k] = v;
      else if (typeof v === "string" && v.indexOf("@") < 0) out[k] = v.slice(0, 60);
    });
    return out;
  }
  function memStorage() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; }
  function defaultUuid() {
    try { if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return "d-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }

  function create(opts) {
    opts = opts || {};
    const now = opts.now || (() => Date.now());
    const st = opts.storage || memStorage();
    const send = opts.send || (async () => {});
    const get = k => { try { return st.getItem(k); } catch (e) { return null; } };
    const set = (k, v) => { try { st.setItem(k, v); } catch (e) {} };
    const json = (k, d) => { try { const v = JSON.parse(get(k)); return v == null ? d : v; } catch (e) { return d; } };

    let did = get(K.did);
    if (!did || did.length < 8) { did = (opts.uuid || defaultUuid)(); set(K.did, did); }
    const QK = opts.queueKey || K.q;   // the landing page keeps its own queue so two pages never send the same rows
    let user = null, screen = null, screenAt = 0, queue = json(QK, []), sending = false;
    let taps = [], switches = [];
    if (!Array.isArray(queue)) queue = [];

    function persist() { set(QK, JSON.stringify(queue.slice(-QMAX))); }
    function track(name, props, scr) {
      if (NAMES.indexOf(name) < 0) return null;
      const row = { device_id: did, user_id: user, name, screen: (scr !== undefined ? scr : screen) || null, props: clean(props), at: new Date(now()).toISOString() };
      queue.push(row); if (queue.length > QMAX) queue = queue.slice(-QMAX); persist();
      return row;
    }
    // milestones: once per device (before sign-in steps) or once per device + account (after sign-in steps)
    function milestone(name, props, perUser) {
      const done = json(K.ms, {}), key = perUser ? name + ":" + (user || "-") : name;
      if (done[key]) return null;
      if (perUser && !user) return null;
      done[key] = now(); set(K.ms, JSON.stringify(done));
      return track(name, props);
    }
    function reached(name, perUser) { return !!json(K.ms, {})[perUser ? name + ":" + (user || "-") : name]; }

    // screen dwell time: emitted when the screen changes or the page is hidden
    function leave() {
      if (screen && screenAt) {
        const ms = Math.min(DWELL_MAX, now() - screenAt);
        if (ms >= DWELL_MIN) track("screen_time", { ms }, screen);
      }
      screenAt = 0;
    }
    function setScreen(name) {
      if (name === screen && screenAt) return;
      leave(); screen = name || null; screenAt = now();
    }
    function hidden() { leave(); }
    function visible() { if (screen && !screenAt) screenAt = now(); }

    // a tap anywhere: counts toward "taps to first study" and catches repeated taps on the same thing
    function tap(target) {
      const t = now();
      if (!reached("first_correct", true)) set(K.taps, String((+get(K.taps) || 0) + 1));
      taps = taps.filter(x => t - x.t < RAGE.ms);
      taps.push({ t, target: String(target || "?").slice(0, 40) });
      const same = taps.filter(x => x.target === taps[taps.length - 1].target);
      if (same.length >= RAGE.taps) { track("rage_tap", { target: same[0].target, taps: same.length }); taps = []; }
    }
    function tabChange(name) {
      const t = now(); switches = switches.filter(x => t - x < SWITCH.ms); switches.push(t);
      if (switches.length >= SWITCH.changes) { track("fast_switch", { changes: switches.length, to: name }); switches = []; }
    }
    function open(props) {
      if (!get(K.t0)) set(K.t0, String(now()));
      const first = !reached("app_open"); milestoneMark("app_open");
      return track("app_open", Object.assign({ first }, props || {}));
    }
    function milestoneMark(name) { const d = json(K.ms, {}); if (!d[name]) { d[name] = now(); set(K.ms, JSON.stringify(d)); } return true; }
    // first correct answer of a new learner: time and taps since this device first opened the app
    function firstCorrect() {
      const t0 = +get(K.t0) || now();
      return milestone("first_correct", { ms: now() - t0, taps: +get(K.taps) || 0 }, true);
    }

    async function flush() {
      if (sending || !queue.length) return 0;
      sending = true;
      const batch = queue.slice(0, 100);
      try {
        await send(rows(batch));
        queue = queue.slice(batch.length); persist();
        return batch.length;
      } catch (e) {
        batch.forEach(r => { r.tries = (r.tries || 0) + 1; });
        queue = queue.filter(r => (r.tries || 0) < 3); persist();   // give up on rows the server keeps refusing
        return 0;
      } finally { sending = false; }
    }
    // rows as they go to the server (no local bookkeeping fields)
    function rows(list) { return (list || queue).map(r => ({ device_id: r.device_id, user_id: r.user_id, name: r.name, screen: r.screen, props: r.props, at: r.at })); }

    return {
      get deviceId() { return did; }, get user() { return user; }, get screen() { return screen; }, get queue() { return queue; },
      setUser(id) { user = id || null; }, track, milestone, reached, setScreen, hidden, visible, tap, tabChange, open, firstCorrect, flush, rows,
    };
  }

  // one-question survey: once per account, for people who come back after 3+ days away
  // or who signed in but never got to a first correct answer by their second visit
  function surveyDue(s) {
    if (!s || s.answered || s.shownHere) return null;
    if (s.lastStudyDay != null && s.today - s.lastStudyDay >= 3) return "returning";
    if (!s.everCorrect && (s.visits || 0) >= 2) return "no_first_correct";
    return null;
  }

  // sends rows straight to the REST endpoint (works while the page is closing: keepalive)
  function restSender(base, key, getToken, table) {
    return async function (rows) {
      const h = { "Content-Type": "application/json", apikey: key, Prefer: "return=minimal" };
      const tok = getToken && getToken(); if (tok) h.Authorization = "Bearer " + tok;
      const r = await fetch(base + "/rest/v1/" + (table || "analytics_events"), { method: "POST", headers: h, body: JSON.stringify(rows), keepalive: true });
      if (!r.ok) throw new Error("http " + r.status);
    };
  }

  return { NAMES, FUNNEL, RAGE, SWITCH, create, surveyDue, clean, restSender, keys: K };
});
