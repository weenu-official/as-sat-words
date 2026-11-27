// core-v0: the learning and sync logic of the app as deployed at 285b21a (2026-10-04),
// ported behind the same interface as public/app/core.js so the same tests can run
// against both. Used only to show that the tests fail on the old behaviour.
// Ported from public/app/index.html: learnDone, grade, status, counts, unitState,
// mergeState, flush/loadRemote, lsKey/guest, dayNum/dayKey.
"use strict";
const INT = [0, 1, 2, 4, 7, 15, 30, 60], MASTER = 5;

// legacy day: the device's own clock and offset, never a stored time zone
const dayNum = at => { const d = new Date(at); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); };
const dayKey = n => new Date(n * 86400000).toISOString().slice(0, 10);

function blank() { return { srs: {}, log: {}, units: {}, stats: { perfect: 0 }, updatedAt: 0 }; }
const clone = o => JSON.parse(JSON.stringify(o));

function createEngine(opts = {}) {
  let s = opts.state ? clone(opts.state) : blank();
  const unitWords = opts.units || {};            // legacy: units are positions in the content order
  const order = opts.order || [];                 // content order (unit n = words n*10..n*10+9)
  const bump = at => { const k = dayKey(dayNum(at)); return s.log[k] || (s.log[k] = { a: 0, c: 0, n: 0 }); };
  const touch = at => { s.updatedAt = at; };
  const api = {
    see(w, at) { if (!s.srs[w]) { bump(at).n++; s.srs[w] = { b: 0, d: dayNum(at), r: 0, w: 0 }; } touch(at); },   // Learn it
    claimKnown(w, at) { if (!s.srs[w]) bump(at).n++; s.srs[w] = { b: 4, d: dayNum(at) + INT[4], r: 0, w: 0, k: 1 }; touch(at); },
    answer(w, correct, at, o = {}) {
      const t = dayNum(at), L = bump(at); L.a++; if (correct) L.c++;
      if (o.unitTest) { const r = s.srs[w];
        if (!r) { if (correct) s.srs[w] = { b: 4, d: t + INT[4], r: 1, w: 0, k: 1 }; }
        else if (correct) { r.b = Math.min(r.b + 1, INT.length - 1); r.d = t + INT[r.b]; r.r++; }
        else { r.w++; r.b = 0; r.d = t + 1; }
      } else { const r = s.srs[w] || { b: 0, d: t, r: 0, w: 0 };
        if (correct) { r.b = Math.min(r.b + 1, INT.length - 1); r.d = t + INT[r.b]; r.r++; } else { r.w++; r.b = 0; r.d = t + 1; }
        s.srs[w] = r; }
      touch(at);
    },
    endSession() {},
    stateOf(w) { const r = s.srs[w]; if (!r) return "new"; return r.b >= MASTER ? "mastered" : "learning"; },
    learnedCount() { return Object.keys(s.srs).length; },          // legacy "words learned" = any record
    unitStatus(id) { const ws = order.length ? order.slice(id * 10, id * 10 + 10) : unitWords[id] || [];
      const learned = ws.filter(w => s.srs[w]).length; return { total: ws.length, done: learned, ready: learned === ws.length, complete: learned === ws.length }; },
    recordUnitTest(id, score, at) { const stars = score === 10 ? 3 : score >= 9 ? 2 : score >= 8 ? 1 : 0; const k = "basic:" + id;
      if (stars && (!s.units[k] || s.units[k].stars < stars)) s.units[k] = { stars, at: dayNum(at) }; touch(at); },
    unitStars(id) { const u = s.units["basic:" + id]; return u ? u.stars : 0; },
    // legacy units are keyed by position; give back the words a star is attached to under the CURRENT order
    unitWordsFor(id) { return order.slice(id * 10, id * 10 + 10); },
    dayOf(at) { return dayKey(dayNum(at)); },
    todayStats(at) { const L = s.log[dayKey(dayNum(at))] || {}; return { answers: L.a || 0, newWords: L.n || 0 }; },
    newRound() { throw new Error("not supported in v0"); },
    exportJSON() { throw new Error("not supported in v0"); },
    snapshot() { return clone(s); },
  };
  return api;
}

function mergeState(a, b) {
  a = a || blank(); b = b || blank(); const m = clone((b.updatedAt || 0) > (a.updatedAt || 0) ? b : a);
  const seen = r => r ? (r.r || 0) + (r.w || 0) : -1;
  m.srs = {}; new Set([...Object.keys(a.srs), ...Object.keys(b.srs)]).forEach(w => { const x = a.srs[w], y = b.srs[w];
    m.srs[w] = !x ? y : !y ? x : (seen(y) > seen(x) || (seen(y) === seen(x) && (y.d || 0) > (x.d || 0))) ? y : x; });
  m.log = {}; new Set([...Object.keys(a.log), ...Object.keys(b.log)]).forEach(d => { const x = a.log[d] || {}, y = b.log[d] || {}, o = {};
    new Set([...Object.keys(x), ...Object.keys(y)]).forEach(k => o[k] = Math.max(x[k] || 0, y[k] || 0)); m.log[d] = o; });
  m.units = {}; new Set([...Object.keys(a.units), ...Object.keys(b.units)]).forEach(u => { const x = a.units[u], y = b.units[u];
    m.units[u] = !x ? y : !y ? x : ((y.stars || 0) > (x.stars || 0) ? y : x); });
  m.updatedAt = Math.max(a.updatedAt || 0, b.updatedAt || 0); return m;
}

// ---- sync: one JSON row per user on the server, a cached copy per device ----
function createServer() {
  const rows = {};
  return { kind: "v0", rows,
    read: async u => rows[u] ? clone(rows[u]) : null,
    write: async (u, st) => { rows[u] = clone(st); },
    wordsFor: u => rows[u] ? Object.keys(rows[u].srs) : [],
  };
}

function createDevice(server, opts = {}) {
  const storage = opts.storage || {};   // this device's localStorage (Safari tab and home-screen app get different ones)
  let user = storage.session || null, offline = false, engine = null, pending = false;
  const key = () => "as-sat-words-v1:" + (user || "guest");
  const order = opts.order || [];
  const load = () => { engine = createEngine({ state: storage[key()] ? JSON.parse(storage[key()]) : null, order }); };
  const saveLocal = () => { storage[key()] = JSON.stringify(engine.snapshot()); };
  async function flush() {   // read-merge-write (10/4 version)
    if (!user || offline) { pending = true; return; }
    const remote = await server.read(user); const merged = remote ? mergeState(remote, engine.snapshot()) : engine.snapshot();
    await server.write(user, merged); engine = createEngine({ state: merged, order }); saveLocal(); pending = false;
  }
  async function boot() {
    load();
    if (user && !offline) { const remote = await server.read(user); if (remote) { engine = createEngine({ state: mergeState(remote, engine.snapshot()), order }); saveLocal(); } await flush(); }
  }
  const dev = {
    storage,
    get user() { return user; },
    get engine() { return engine; },
    async login(u) { user = u; storage.session = u; await boot(); },
    async logout() { await flush(); user = null; delete storage.session; await boot(); },
    async start() { await boot(); },
    async study(fn) { fn(engine); saveLocal(); await flush(); },
    // two-step save used to reproduce a race between two tabs: read now, write later
    async beginSave() { const remote = await server.read(user); return async () => { const merged = remote ? mergeState(remote, engine.snapshot()) : engine.snapshot(); await server.write(user, merged); }; },
    async reload() { await boot(); },
    clearStorage() { for (const k of Object.keys(storage)) delete storage[k]; user = null; },
    setOffline(v) { offline = v; },
    async syncNow() { if (pending) await flush(); },
    canStudyWithoutLogin: true,
  };
  return dev;
}

module.exports = { version: "v0", createEngine, createServer, createDevice, mergeState };
