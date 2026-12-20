// In-browser fake of the parts of supabase-js the app uses, backed by localStorage["__fakedb"].
// Lets the real app run end to end without touching the production project.
(function () {
  const load = () => { try { return JSON.parse(localStorage.getItem("__fakedb")) || {}; } catch (e) { return {}; } };
  const save = db => localStorage.setItem("__fakedb", JSON.stringify(db));
  const listeners = [];
  const sessionKey = "__fakesession";
  window.__fake = { load, save, offline: false, calls: [] };
  function q(table) {
    const st = { table, filters: [], order: null, range: null, single: false, op: "select", payload: null, opts: {} };
    const run = async () => {
      window.__fake.calls.push(st.op + " " + table);
      if (window.__fake.offline) return { data: null, error: { message: "offline" } };
      const db = load(); const rows = db[table] || (db[table] = []);
      const match = r => st.filters.every(([c, v]) => r[c] === v);
      if (st.op === "select") {
        let out = rows.filter(match);
        if (st.order) out = out.slice().sort((a, b) => String(a[st.order]).localeCompare(String(b[st.order])));
        if (st.range) out = out.slice(st.range[0], st.range[1] + 1);
        return st.single ? { data: out[0] || null, error: null } : { data: out, error: null };
      }
      if (st.op === "upsert" || st.op === "insert") {
        const list = Array.isArray(st.payload) ? st.payload : [st.payload];
        const key = (st.opts && st.opts.onConflict) || (table === "learning_events" ? "id" : "user_id");
        list.forEach(r => { const i = rows.findIndex(x => x[key] === r[key]);
          if (i < 0) rows.push(Object.assign({}, r));
          else if (table === "learning_events" && st.op === "upsert" && st.opts.ignoreDuplicates) {}   // append-only
          else if (table === "learning_events") return;                                                 // no overwrite, ever
          else if (st.op === "upsert") rows[i] = Object.assign({}, rows[i], r); });
        save(db); return { data: st.single ? list[0] : list, error: null };
      }
      if (st.op === "delete") { db[table] = rows.filter(r => !match(r)); save(db); return { data: null, error: null }; }
      if (st.op === "update") { rows.forEach(r => { if (match(r)) Object.assign(r, st.payload); }); save(db); return { data: null, error: null }; }
    };
    const b = {
      select() { return b; }, eq(c, v) { st.filters.push([c, v]); return b; }, order(c) { st.order = c; return b; },
      range(a, z) { st.range = [a, z]; return b; }, maybeSingle() { st.single = true; return b; },
      upsert(p, o) { st.op = "upsert"; st.payload = p; st.opts = o || {}; return b; },
      insert(p) { st.op = "insert"; st.payload = p; return b; },
      update(p) { st.op = "update"; st.payload = p; return b; },
      delete() { st.op = "delete"; return b; },
      then(res, rej) { return run().then(res, rej); },
    };
    return b;
  }
  // REST inserts the app sends directly (measurement rows, survey answers): stored in the same fake db
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, init) => {
    const m = /^https:\/\/fake\.local\/rest\/v1\/(\w+)/.exec(String(url));
    if (!m) return realFetch(url, init);
    window.__fake.calls.push("rest " + m[1]);
    if (window.__fake.offline) throw new TypeError("Failed to fetch");
    const db = load(); const rows = db[m[1]] || (db[m[1]] = []);
    const body = JSON.parse((init && init.body) || "[]"); (Array.isArray(body) ? body : [body]).forEach(r => rows.push(r));
    save(db); return new Response(null, { status: 201 });
  };
  const getSession = () => { try { return JSON.parse(localStorage.getItem(sessionKey)); } catch (e) { return null; } };
  // the invite functions of migration 20261220000000_goal_invites.sql, with the same rules
  const me = () => (getSession() || {}).user;
  async function rpc(name, args) {
    window.__fake.calls.push("rpc " + name);
    if (window.__fake.offline) return { data: null, error: { message: "offline" } };
    const db = load(), u = me(); if (!u) return { data: null, error: { message: "not signed in" } };
    const codes = db.invite_codes || (db.invite_codes = []), refs = db.referrals || (db.referrals = []);
    if (name === "my_invite_code") {
      let c = codes.find(r => r.user_id === u.id);
      if (!c) { c = { user_id: u.id, code: ("ABCDEFGH" + u.id.replace(/[^A-Z2-9]/gi, "").toUpperCase()).replace(/[01IO]/g, "Z").slice(-6) }; codes.push(c); save(db); }
      return { data: c.code, error: null };
    }
    if (name === "claim_invite") {
      if (refs.some(r => r.invitee_id === u.id)) return { data: "already", error: null };
      const c = codes.find(r => r.code === String(args.p_code || "").trim().toUpperCase());
      if (!c) return { data: "unknown", error: null };
      if (c.user_id === u.id) return { data: "self", error: null };
      if ((db.old_accounts || []).includes(u.id)) return { data: "old", error: null };
      refs.push({ invitee_id: u.id, inviter_id: c.user_id }); save(db); return { data: "ok", error: null };
    }
    if (name === "redeem_promo") {   // migration 20261221000000_promo_access.sql, same rules
      const pcs = db.promo_codes || [], reds = db.promo_redemptions || (db.promo_redemptions = []);
      if (reds.some(r => r.user_id === u.id)) return { data: { status: "already" }, error: null };
      const c = String(args.p_code || "").trim().toUpperCase(), pc = pcs.find(r => r.code === c);
      if (!pc) return { data: { status: "unknown" }, error: null };
      if (pc.valid_until && Date.parse(pc.valid_until) < Date.now()) return { data: { status: "expired" }, error: null };
      if ((pc.used || 0) >= (pc.max_uses || 1)) return { data: { status: "full" }, error: null };
      const ents = db.entitlements || (db.entitlements = []), e = ents.find(r => r.user_id === u.id) || {};
      const now = Date.now(), active = e.expires_at && Date.parse(e.expires_at) > now;
      const exp = new Date((active ? Date.parse(e.expires_at) : now) + (pc.days || 365) * 864e5).toISOString();
      const row = { user_id: u.id, program_start: active && e.program_start ? e.program_start : new Date(now).toISOString(), expires_at: exp,
        advanced_start: (active && e.advanced_start) || (pc.kind === "bundle" ? new Date(now).toISOString() : null) };
      const i = ents.findIndex(r => r.user_id === u.id); if (i < 0) ents.push(row); else ents[i] = Object.assign({}, ents[i], row);
      pc.used = (pc.used || 0) + 1; reds.push({ user_id: u.id, code: c }); save(db);
      return { data: { status: "ok", kind: pc.kind, expires_at: exp }, error: null };
    }
    if (name === "my_invites") return { data: { friends: refs.filter(r => r.inviter_id === u.id).length, joined: refs.some(r => r.invitee_id === u.id) }, error: null };
    return { data: null, error: { message: "unknown function " + name } };
  }
  window.supabase = { createClient() { return {
    from: q, rpc,
    functions: { invoke: async () => ({ data: {}, error: null }) },
    auth: {
      onAuthStateChange(cb) { listeners.push(cb); const s = getSession(); setTimeout(() => cb("INITIAL_SESSION", s), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      async getSession() { return { data: { session: getSession() } }; },
      async signInWithOtp() { return { error: null }; },
      async verifyOtp({ email, token }) {
        if (token !== "123456") return { error: { message: "bad code" } };
        const id = "user-" + email.replace(/[^a-z0-9]/gi, "");
        const s = { user: { id, email } }; localStorage.setItem(sessionKey, JSON.stringify(s));
        listeners.forEach(cb => cb("SIGNED_IN", s)); return { data: s, error: null };
      },
      async signOut() { localStorage.removeItem(sessionKey); listeners.forEach(cb => cb("SIGNED_OUT", null)); return { error: null }; },
    },
  }; } };
})();
