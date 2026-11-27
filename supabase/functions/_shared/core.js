/* A's SAT Words: learning core (Phase 1).
   Progress is an append-only log of events. Every word state is computed by replaying the log
   through one state machine (see STATE_MACHINE.md). Nothing is ever overwritten, so an empty
   or stale device cannot erase progress, and only an explicit answer can change a word's state.
   Runs in the browser (window.ASCore) and in Node tests (module.exports). No dependencies. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ASCore = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const VERSION = "v1";
  const DAY = 864e5;
  const STATES = ["new", "learning", "review", "mastered"];
  const RULES = { reviewDays: 2, masteredDays: 4, masteredSpan: 7 };   // approved 2026-11-28

  /* ---------------- days in the student's own time zone ---------------- */
  const fmtCache = {};
  function localDay(at, tz) {
    const f = fmtCache[tz] || (fmtCache[tz] = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }));
    const p = {}; f.formatToParts(new Date(at)).forEach(x => { p[x.type] = x.value; });
    return p.year + "-" + p.month + "-" + p.day;
  }
  const dayIndex = d => Math.round(Date.parse(d + "T00:00:00Z") / DAY);
  const dayFromIndex = n => new Date(n * DAY).toISOString().slice(0, 10);
  function validTz(tz) { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch (e) { return false; } }

  let seq = 0;
  function newId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    seq++; return "id-" + Date.now().toString(36) + "-" + seq.toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }
  const clone = o => JSON.parse(JSON.stringify(o));
  const byTime = (a, b) => (a.at - b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  /* ---------------- the state machine ---------------- */
  function blankWord() { return { state: "new", seen: false, claimed: false, needsCheck: false, right: 0, wrong: 0, correctDays: [], lastDay: null, firstDay: null, due: null }; }

  // returns {from, to, reason} and mutates the word record; the only place states change
  function transition(rec, ev) {
    const from = rec.state, d = ev.day, di = dayIndex(d);
    if (rec.firstDay === null && (ev.kind === "seen" || ev.kind === "claim_known" || ev.kind === "answer")) rec.firstDay = d;
    switch (ev.kind) {
      case "seen":
        rec.seen = true; if (rec.state === "new" && rec.due === null) rec.due = di;
        return { from, to: rec.state, reason: "seen_no_answer" };
      case "claim_known":
        if (rec.state === "new") { rec.claimed = true; rec.due = di; }
        return { from, to: rec.state, reason: "claimed_known_unverified" };
      case "answer": {
        rec.lastDay = d;
        if (!ev.correct) {
          rec.wrong++; rec.correctDays = []; rec.claimed = false; rec.needsCheck = false;
          rec.state = "learning"; rec.due = di + 1;
          return { from, to: "learning", reason: from === "new" ? "first_answer_wrong" : "wrong_answer_demotes" };
        }
        rec.right++;
        if (rec.correctDays[rec.correctDays.length - 1] !== d) rec.correctDays.push(d);
        let reason = "correct";
        const wasCheck = rec.needsCheck; rec.needsCheck = false;
        if (rec.state === "new") {
          if (rec.claimed || ev.unitTestNew) { rec.state = "review"; reason = rec.claimed ? "claim_verified" : "known_in_unit_test"; }
          else { rec.state = "learning"; reason = "first_correct"; }
          rec.claimed = false;
        } else if (rec.state === "learning") {
          if (rec.correctDays.length >= RULES.reviewDays) { rec.state = "review"; reason = "correct_on_" + RULES.reviewDays + "_days"; }
        } else if (rec.state === "review") {
          const span = dayIndex(rec.correctDays[rec.correctDays.length - 1]) - dayIndex(rec.correctDays[0]);
          if (rec.correctDays.length >= RULES.masteredDays && span >= RULES.masteredSpan) { rec.state = "mastered"; reason = "correct_on_" + RULES.masteredDays + "_days_over_" + RULES.masteredSpan; }
        }
        if (wasCheck && rec.state === from) reason = "check_passed";
        const n = rec.correctDays.length;
        rec.due = di + (rec.state === "mastered" ? 30 : rec.state === "review" ? (n >= 4 ? 7 : n >= 3 ? 4 : 2) : 1);
        return { from, to: rec.state, reason };
      }
      case "migrated": {
        const m = ev.data || {};
        rec.state = STATES.includes(m.state) ? m.state : "new";
        rec.claimed = !!m.claimed; rec.needsCheck = !!m.needsCheck; rec.seen = rec.seen || !!m.seen;
        rec.right = m.right || 0; rec.wrong = m.wrong || 0;
        rec.correctDays = rec.state === "review" ? [d, d] : rec.state === "mastered" ? [d, d, d, d] : rec.state === "learning" && rec.right ? [d] : [];
        rec.due = rec.needsCheck || rec.claimed || (rec.state === "new" && rec.seen) ? di : di + (rec.state === "mastered" ? 30 : rec.state === "review" ? 2 : 1);
        if (rec.firstDay === null) rec.firstDay = d;
        return { from, to: rec.state, reason: "migrated_" + (m.from || "legacy") + (rec.needsCheck ? "_needs_check" : "") };
      }
      default:
        return null;
    }
  }

  /* ---------------- replay ---------------- */
  function emptyDerived() { return { words: {}, days: {}, units: {}, perfect: 0, round: 1, roundStartAt: null, lastAt: 0, firstSeenDay: {} }; }
  function dayRec(D, d) { return D.days[d] || (D.days[d] = { answers: 0, correct: 0, questions: 0, newWords: 0 }); }

  function applyEvent(D, ev) {
    if (ev.at > D.lastAt) D.lastAt = ev.at;
    if (ev.kind === "round_start") { D.words = {}; D.units = {}; D.round += 1; D.roundStartAt = ev.at; return { from: null, to: null, reason: "new_round" }; }
    if (ev.kind === "legacy_day") { const r = dayRec(D, ev.day), x = ev.data || {}; r.answers += x.a || 0; r.correct += x.c || 0; r.questions += x.q || x.a || 0; r.newWords += x.n || 0; return null; }
    if (ev.kind === "legacy_stars" || ev.kind === "unit_test") {
      const u = String(ev.data.unit), s = ev.data.stars || 0;
      if (s > 0 && (!D.units[u] || D.units[u].stars < s)) D.units[u] = { stars: s, day: ev.day };
      return null;
    }
    if (ev.kind === "legacy_stats") { D.perfect += (ev.data && ev.data.perfect) || 0; return null; }
    if (ev.kind === "session_done") { if (ev.data && ev.data.first >= 10 && ev.data.firstOk === ev.data.first) D.perfect++; return null; }
    if (!ev.word) return null;
    const rec = D.words[ev.word] || (D.words[ev.word] = blankWord());
    const firstEver = !D.firstSeenDay[ev.word] && (ev.kind === "seen" || ev.kind === "claim_known" || ev.kind === "answer");
    if (firstEver) { D.firstSeenDay[ev.word] = ev.day; dayRec(D, ev.day).newWords++; }
    if (ev.kind === "migrated") D.firstSeenDay[ev.word] = D.firstSeenDay[ev.word] || ev.day;
    if (ev.kind === "answer") { const r = dayRec(D, ev.day); r.answers++; if (ev.correct) r.correct++; if (!ev.retry) r.questions++; }
    return transition(rec, ev);
  }

  function replay(events) { const D = emptyDerived(); events.slice().sort(byTime).forEach(ev => applyEvent(D, ev)); return D; }

  /* ---------------- engine: one student's view ---------------- */
  function createEngine(opts = {}) {
    const tz = opts.tz && validTz(opts.tz) ? opts.tz : "UTC";
    const unitList = normUnits(opts.units);
    let events = (opts.events || []).slice().sort(byTime);
    let D = replay(events);
    const onEvent = opts.onEvent || null;
    const session = opts.session || newId();

    function record(kind, fields, at) {
      // events from this device are strictly ordered: a new event is never earlier than the last one,
      // so replaying the log always gives the same result (e.g. "I know this" then its check answer)
      let t0 = at == null ? Date.now() : at; if (t0 <= D.lastAt) t0 = D.lastAt + 1;
      const ev = Object.assign({ id: newId(), kind, at: t0, round: D.round, session }, fields);
      ev.day = ev.day || localDay(ev.at, tz);
      const t = applyEvent(D, ev); if (t) Object.assign(ev, { from: t.from, to: t.to, reason: t.reason }); events.push(ev);
      if (onEvent) onEvent(ev);
      return ev;
    }
    const W = w => D.words[w] || blankWord();

    const api = {
      tz, session,
      // ----- actions (only answers change states) -----
      see(w, at) { return record("seen", { word: w }, at); },
      claimKnown(w, at) { return record("claim_known", { word: w }, at); },
      answer(w, correct, at, o = {}) {
        const f = { word: w, correct: !!correct };
        if (o.retry) f.retry = true;
        if (o.unitTest) { f.unitTest = true; if (W(w).state === "new" && !W(w).seen && !W(w).claimed) f.unitTestNew = true; }
        return record("answer", f, at);
      },
      endSession(at, info) { if (info) record("session_done", { data: info }, at); },
      recordUnitTest(id, score, at) { const stars = score >= 10 ? 3 : score >= 9 ? 2 : score >= 8 ? 1 : 0; return record("unit_test", { data: { unit: String(id), score, stars } }, at); },
      newRound(at, confirmed, confirmedAgain) {
        if (!(confirmed === true && confirmedAgain === true)) throw new Error("A new round needs two confirmations.");
        return record("round_start", { data: { confirmed: true } }, at);
      },
      // ----- reads -----
      stateOf(w) { return W(w).state; },
      word(w) { return Object.assign({}, W(w)); },
      counts(list) {
        const ws = list || Object.keys(D.words); const c = { new: 0, learning: 0, review: 0, mastered: 0, started: 0, needsCheck: 0 };
        ws.forEach(w => { const r = W(w); c[r.state]++; if (r.right + r.wrong > 0) c.started++; if (r.needsCheck) c.needsCheck++; });
        return c;
      },
      learnedCount(list) { const c = api.counts(list); return c.review + c.mastered; },
      unitWordsFor(id) { return (unitList[id] || []).slice(); },
      unitStatus(id) {
        const ws = unitList[id] || []; let started = 0, done = 0;
        ws.forEach(w => { const r = W(w); if (r.right + r.wrong > 0 || r.state !== "new") started++; if (r.state === "review" || r.state === "mastered") done++; });
        return { total: ws.length, started, done, ready: ws.length > 0 && started === ws.length, complete: ws.length > 0 && done === ws.length };
      },
      unitStars(id) { const u = D.units[String(id)]; return u ? u.stars : 0; },
      starsTotal() { return Object.values(D.units).reduce((a, u) => a + u.stars, 0); },
      dayOf(at) { return localDay(at == null ? Date.now() : at, tz); },
      todayIndex(at) { return dayIndex(localDay(at == null ? Date.now() : at, tz)); },
      todayStats(at) { const r = D.days[localDay(at == null ? Date.now() : at, tz)]; return r ? Object.assign({}, r) : { answers: 0, correct: 0, questions: 0, newWords: 0 }; },
      dayStats(d) { return D.days[d] ? Object.assign({}, D.days[d]) : { answers: 0, correct: 0, questions: 0, newWords: 0 }; },
      studyDays() { return Object.keys(D.days).filter(d => D.days[d].answers > 0 || D.days[d].newWords > 0).sort(); },
      due(at) {   // words to quiz now: due by schedule, or seen/claimed/flagged but not yet confirmed
        const t = api.todayIndex(at); return Object.keys(D.words).filter(w => { const r = D.words[w]; return r.due !== null && r.due <= t; })
          .sort((a, b) => D.words[a].due - D.words[b].due);
      },
      isUnseen(w) { const r = D.words[w]; return !r || (!r.seen && !r.claimed && r.right + r.wrong === 0 && r.state === "new"); },
      perfectRuns() { return D.perfect; },
      round() { return D.round; },
      history() { return events.slice(); },
      lastAt() { return D.lastAt; },
      exportJSON() {
        return JSON.stringify({ app: "A's SAT Words", exported_at: new Date().toISOString(), engine: VERSION, tz, round: D.round,
          words: Object.fromEntries(Object.entries(D.words).map(([w, r]) => [w, { state: r.state, right: r.right, wrong: r.wrong, needsCheck: r.needsCheck, claimed: r.claimed, correctDays: r.correctDays }])),
          days: D.days, units: D.units, events }, null, 1);
      },
      // legacy-format copy kept in the old `progress` row so a rollback still shows progress
      snapshot() { return toLegacy(D); },
      // add events that came from the server or another tab (idempotent by id)
      merge(more) {
        const have = new Set(events.map(e => e.id)); let added = 0;
        more.forEach(e => { if (!have.has(e.id)) { events.push(e); have.add(e.id); added++; } });
        if (added) { events.sort(byTime); D = replay(events); }
        return added;
      },
    };
    return api;
  }

  function normUnits(u) {
    if (!u) return {};
    if (Array.isArray(u)) { const o = {}; u.forEach((ws, i) => { o[i] = ws; }); return o; }
    return u;
  }

  function toLegacy(D) {
    const map = { learning: 1, review: 3, mastered: 5 };
    const srs = {}; Object.entries(D.words).forEach(([w, r]) => {
      if (r.right + r.wrong === 0 && r.state === "new") return;   // never answered: not "learned" in the old app either
      srs[w] = { b: map[r.state] || 0, d: r.due || 0, r: r.right, w: r.wrong };
    });
    const log = {}; Object.entries(D.days).forEach(([d, x]) => { log[d] = { a: x.answers, c: x.correct, n: x.newWords, q: x.questions }; });
    const units = {}; Object.entries(D.units).forEach(([u, x]) => { units["basic:" + u] = { stars: x.stars, at: x.day ? dayIndex(x.day) : 0 }; });
    return { srs, log, units, stats: { perfect: D.perfect }, updatedAt: D.lastAt, engine: VERSION };
  }

  /* ---------------- moving old snapshot progress into events ---------------- */
  // Deterministic ids, so running it twice (server script, then the app) inserts nothing new.
  // Nothing is deleted: answered words keep a state that matches their answer history; words that were
  // only clicked through, or were "mastered" through "I know this", are flagged needsCheck (rule: verify, don't delete).
  function legacyToEvents(userId, st, o = {}) {
    const batch = o.batch || "migr1", at = o.at || Date.now(), tz = o.tz || "UTC", from = o.from || "progress";
    const day = o.day || localDay(at, tz);
    const out = [], id = k => batch + ":" + userId + ":" + k;
    const ev = (k, f) => Object.assign({ id: id(k), kind: f.kind, at, day, round: 1, session: batch, data: Object.assign({ batch }, f.data || {}) }, f.word ? { word: f.word } : {}, f.day ? { day: f.day } : {});
    const srs = (st && st.srs) || {};
    Object.keys(srs).sort().forEach(w => {
      const r = srs[w] || {}, answered = (r.r || 0) + (r.w || 0) > 0, b = r.b || 0, k = !!r.k;
      let state, needsCheck = false, claimed = false, seen = false;
      if (!answered) { state = "new"; needsCheck = true; claimed = k; seen = !k; }
      else if (k) { state = b === 0 ? "learning" : "review"; needsCheck = b > 0; }
      else if (b >= 5) state = "mastered";
      else if (b >= 3) state = "review";
      else state = "learning";
      if (from === "guest") needsCheck = true;
      out.push(ev("w:" + w, { kind: "migrated", word: w, data: { state, needsCheck, claimed, seen, right: r.r || 0, wrong: r.w || 0, legacy: { b, k: k ? 1 : 0 }, from } }));
    });
    Object.keys((st && st.log) || {}).sort().forEach(d => { const L = st.log[d] || {};
      out.push(ev("d:" + d, { kind: "legacy_day", day: d, data: { a: L.a || 0, c: L.c || 0, n: L.n || 0, q: L.q || 0 } })); });
    Object.keys((st && st.units) || {}).sort().forEach(u => { const x = st.units[u] || {};
      out.push(ev("u:" + u, { kind: "legacy_stars", data: { unit: String(u).replace(/^basic:/, ""), stars: x.stars || 0 } })); });
    if (st && st.stats && st.stats.perfect) out.push(ev("s", { kind: "legacy_stats", data: { perfect: st.stats.perfect } }));
    // legacy_day rows already count answers and new words for those days; mark migrated words so they are not counted again
    out.forEach(e => { if (e.kind === "migrated") e.data.countedInLegacyDays = true; });
    return out;
  }

  /* ---------------- sync (used by the app and by the tests' simulated devices) ---------------- */
  // server: { insert(user, events) -> inserted ids, list(user) -> events }
  function createServer() {
    const db = {};
    return {
      kind: "v1", db,
      async insert(user, evs) { const t = db[user] || (db[user] = new Map()); const ids = []; evs.forEach(e => { if (!t.has(e.id)) { t.set(e.id, clone(e)); } ids.push(e.id); }); return ids; },
      async list(user) { return db[user] ? [...db[user].values()].map(clone) : []; },
      wordsFor(user) { return db[user] ? [...new Set([...db[user].values()].filter(e => e.word).map(e => e.word))] : []; },
    };
  }

  // storage: a localStorage-like object (or plain object). One key per pending event, so two tabs never overwrite each other.
  function createDevice(server, opts = {}) {
    const storage = opts.storage || {};
    const S = {
      get: k => (typeof storage.getItem === "function" ? storage.getItem(k) : (k in storage ? storage[k] : null)),
      set: (k, v) => { if (typeof storage.setItem === "function") storage.setItem(k, v); else storage[k] = v; },
      del: k => { if (typeof storage.removeItem === "function") storage.removeItem(k); else delete storage[k]; },
      keys: () => (typeof storage.getItem === "function" ? Object.keys(storage) : Object.keys(storage)),
    };
    const SESSION = "as-sat-session", cacheKey = u => "as-sat-cache:" + u, obPrefix = u => "as-sat-ob:" + u + ":";
    let user = S.get(SESSION), offline = false, engine = null;
    const engineOpts = () => ({ tz: opts.tz, units: opts.units, onEvent: ev => { if (user) S.set(obPrefix(user) + ev.id, JSON.stringify(ev)); } });
    const outbox = () => user ? S.keys().filter(k => k.indexOf(obPrefix(user)) === 0).map(k => { try { return JSON.parse(S.get(k)); } catch (e) { return null; } }).filter(Boolean) : [];
    const cached = () => { if (!user) return []; try { return JSON.parse(S.get(cacheKey(user)) || "[]"); } catch (e) { return []; } };

    async function push() {
      if (!user || offline) return 0;
      const pending = outbox(); if (!pending.length) return 0;
      const ids = await server.insert(user, pending);
      const cache = cached(), have = new Set(cache.map(e => e.id));
      pending.forEach(e => { if (!have.has(e.id)) cache.push(e); });
      S.set(cacheKey(user), JSON.stringify(cache));
      ids.forEach(id => S.del(obPrefix(user) + id));
      return ids.length;
    }
    async function boot() {
      if (!user) { engine = createEngine({ tz: opts.tz, units: opts.units }); return; }
      let base = cached();
      if (!offline) { const remote = await server.list(user); const have = new Set(remote.map(e => e.id)); base = remote.concat(base.filter(e => !have.has(e.id))); S.set(cacheKey(user), JSON.stringify(base)); }
      const have = new Set(base.map(e => e.id));
      engine = createEngine(Object.assign(engineOpts(), { events: base.concat(outbox().filter(e => !have.has(e.id))) }));
      await push();
    }
    const dev = {
      storage, canStudyWithoutLogin: false,
      get user() { return user; },
      get engine() { return engine; },
      get pending() { return outbox().length; },
      async start() { user = S.get(SESSION); await boot(); },   // the page reads the saved session on every start
      async login(u) { user = u; S.set(SESSION, u); await boot(); },
      async logout() { await push(); user = null; S.del(SESSION); await boot(); },
      async study(fn) { if (!user) throw new Error("Sign in to save progress."); fn(engine); await push(); },
      async beginSave() { const pending = outbox(); return async () => { if (!offline) { await server.insert(user, pending); pending.forEach(e => S.del(obPrefix(user) + e.id)); } }; },
      async reload() { user = S.get(SESSION); await boot(); },
      clearStorage() { S.keys().forEach(k => S.del(k)); user = null; },
      setOffline(v) { offline = !!v; },
      async syncNow() { await push(); if (!offline && user) { const remote = await server.list(user); engine.merge(remote); } },
    };
    return dev;
  }

  return { version: VERSION, STATES, RULES, localDay, dayIndex, dayFromIndex, validTz, newId, replay, createEngine, legacyToEvents, toLegacy, createServer, createDevice };
});
