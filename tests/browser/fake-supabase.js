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
  window.supabase = { createClient() { return {
    from: q,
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
