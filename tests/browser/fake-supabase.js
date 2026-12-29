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
    // study groups: migration 20261222000000_study_groups.sql, same rules (time zones simplified)
    const G = db.study_groups || (db.study_groups = []), M = db.group_members || (db.group_members = []),
      ST = db.group_stats || (db.group_stats = []), CH = db.group_cheers || (db.group_cheers = []);
    const ok = d => ({ data: d, error: null }), today = new Date().toISOString().slice(0, 10);
    const nickOk = k => k.length >= 1 && k.length <= 16 && !/@/.test(k) && !/\d{6,}/.test(k) && !/(fuck|shit|bitch|dick|porn|sex|씨발|시발|병신|좆|개새|섹스|ㅅㅂ|ㅂㅅ)/i.test(k);
    // weekly league: migration 20261222000100_weekly_league.sql, same rules
    const LM = db.league_members || (db.league_members = []), LW = db.league_weeks || (db.league_weeks = []);
    const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    const assign = (uid, wk) => {
      if (LW.some(r => r.week_start === wk && r.user_id === uid)) return;
      const pr = LW.find(r => r.week_start === addDays(wk, -7) && r.user_id === uid); let t = 1;
      if (pr) { t = pr.tier; const same = LW.filter(r => r.week_start === pr.week_start && r.tier === pr.tier && r.bucket === pr.bucket);
        const n = same.length, rk = same.filter(r => r.week_ms > pr.week_ms).length + 1;
        if (pr.week_ms > 0 && rk <= 3 && n >= 2) t = Math.min(5, t + 1); else if (pr.week_ms === 0 || (n >= 8 && rk > n - 3)) t = Math.max(1, t - 1); }
      else { const old = LW.filter(r => r.user_id === uid).sort((a, b) => b.week_start.localeCompare(a.week_start))[0]; if (old) t = old.tier; }
      const k = LW.filter(r => r.week_start === wk && r.tier === t).length, st = (db.group_stats || []).find(s => s.user_id === uid && s.week_start === wk);
      LW.push({ week_start: wk, user_id: uid, tier: t, bucket: Math.floor(k / 20), week_ms: st ? st.week_ms : 0 });
    };
    if (name === "join_league") { const k = String(args.p_nick || "").trim(); if (!nickOk(k)) return { data: { status: "name" }, error: null };
      const m = LM.find(x => x.user_id === u.id); if (m) m.nickname = k; else LM.push({ user_id: u.id, nickname: k }); save(db); return { data: { status: "ok" }, error: null }; }
    if (name === "leave_league") { db.league_weeks = LW.filter(r => r.user_id !== u.id); db.league_members = LM.filter(r => r.user_id !== u.id); save(db); return { data: true, error: null }; }
    if (name === "league_board") { const m = LM.find(x => x.user_id === u.id); if (!m) return { data: { joined: false }, error: null };
      assign(u.id, args.p_week); save(db); const me = LW.find(r => r.week_start === args.p_week && r.user_id === u.id);
      const rows = LW.filter(r => r.week_start === args.p_week && r.tier === me.tier && r.bucket === me.bucket)
        .map(r => ({ nick: (LM.find(x => x.user_id === r.user_id) || {}).nickname, me: r.user_id === u.id, week_ms: r.week_ms })).sort((a, b) => b.week_ms - a.week_ms);
      return { data: { joined: true, nick: m.nickname, tier: me.tier, week_start: args.p_week, rows }, error: null }; }
    if (name === "create_group") {
      const n = String(args.p_name || "").trim(), k = String(args.p_nick || "").trim();
      if (!n || n.length > 24 || !nickOk(k)) return ok({ status: "name" });
      if (M.filter(m => m.user_id === u.id).length >= 5) return ok({ status: "limit" });
      const g = { id: "g" + (G.length + 1) + "-" + Date.now(), name: n, code: ("GRP" + (G.length + 101)).replace(/[01IO]/g, "Z").slice(0, 6).toUpperCase(), owner_id: u.id };
      G.push(g); M.push({ id: M.length + 1, group_id: g.id, user_id: u.id, nickname: k, joined_at: Date.now() }); save(db);
      return ok({ status: "ok", id: g.id, code: g.code, name: g.name });
    }
    if (name === "join_group") {
      const k = String(args.p_nick || "").trim(); if (!nickOk(k)) return ok({ status: "name" });
      const g = G.find(x => x.code === String(args.p_code || "").trim().toUpperCase()); if (!g) return ok({ status: "unknown" });
      if (M.some(m => m.group_id === g.id && m.user_id === u.id)) return ok({ status: "already", id: g.id, name: g.name, code: g.code });
      if (M.filter(m => m.user_id === u.id).length >= 5) return ok({ status: "limit" });
      if (M.filter(m => m.group_id === g.id).length >= 30) return ok({ status: "full" });
      M.push({ id: M.length + 1, group_id: g.id, user_id: u.id, nickname: k, joined_at: Date.now() }); save(db);
      return ok({ status: "ok", id: g.id, name: g.name, code: g.code });
    }
    if (name === "group_name") { const g = G.find(x => x.code === String(args.p_code || "").toUpperCase()); return ok(g ? g.name : null); }
    if (name === "leave_group") { db.group_members = M.filter(m => !(m.group_id === args.p_group && m.user_id === u.id)); save(db); return ok(true); }
    if (name === "set_group_nick") { const m = M.find(x => x.group_id === args.p_group && x.user_id === u.id); if (m) m.nickname = args.p_nick; save(db); return ok(!!m); }
    if (name === "my_groups") return ok(M.filter(m => m.user_id === u.id).map(m => { const g = G.find(x => x.id === m.group_id);
      return { id: g.id, name: g.name, code: g.code, nick: m.nickname, members: M.filter(x => x.group_id === g.id).length }; }));
    if (name === "publish_stats") {
      const inLeague = LM.some(m => m.user_id === u.id);
      if (!M.some(m => m.user_id === u.id) && !inLeague) return ok(false);
      if (inLeague) { assign(u.id, args.p_week_start); const w = LW.find(r => r.week_start === args.p_week_start && r.user_id === u.id); if (w) w.week_ms = args.p_week_ms; }
      const r = { user_id: u.id, day: args.p_day, today_ms: args.p_today_ms, week_start: args.p_week_start, week_ms: args.p_week_ms, streak: args.p_streak, learned: args.p_learned };
      const i = ST.findIndex(s => s.user_id === u.id); if (i >= 0 && ST[i].week_start === r.week_start) r.week_days = ST[i].week_days || 0;
      if (i < 0) ST.push(r); else ST[i] = r; save(db); return ok(true);
    }
    if (name === "publish_week_days") {   // migration 20261230000000_week_days_parent_cheers.sql
      const s = ST.find(x => x.user_id === u.id && x.week_start === args.p_week_start); if (!s) return ok(false);
      s.week_days = Math.max(0, Math.min(127, args.p_days | 0)); save(db); return ok(true);
    }
    if (name === "send_parent_cheer") {
      if (!["proud", "week", "five"].includes(args.p_kind) || !["Mom", "Dad", "Family"].includes(args.p_sender)) return ok("bad");
      const PC = db.parent_cheers || (db.parent_cheers = []);
      if (PC.some(c => c.user_id === u.id && c.day === today && c.kind === args.p_kind)) return ok("already");
      PC.push({ user_id: u.id, day: today, kind: args.p_kind, sender: args.p_sender, sent_at: new Date().toISOString() }); save(db); return ok("ok");
    }
    if (name === "my_parent_cheers") return ok((db.parent_cheers || []).filter(c => c.user_id === u.id && c.day === today).map(c => ({ kind: c.kind, sender: c.sender, at: c.sent_at })));
    if (name === "group_board") {
      if (!M.some(m => m.group_id === args.p_group && m.user_id === u.id)) return ok([]);
      return ok(M.filter(m => m.group_id === args.p_group).map(m => { const s = ST.find(x => x.user_id === m.user_id) || {};
        return { member: m.id, nick: m.nickname, me: m.user_id === u.id, today_ms: s.today_ms || 0, week_ms: s.week_ms || 0, week_days: s.week_days || 0, streak: s.streak || 0, learned: s.learned || 0,
          cheers: CH.filter(c => c.to_member === m.id && c.day === today).length, cheered: CH.some(c => c.to_member === m.id && c.from_user === u.id && c.day === today) }; }));
    }
    if (name === "cheer_member") {
      const m = M.find(x => x.id === args.p_member); if (!m || !M.some(x => x.group_id === m.group_id && x.user_id === u.id)) return ok("unknown");
      if (m.user_id === u.id) return ok("self");
      if (CH.some(c => c.to_member === m.id && c.from_user === u.id && c.day === today)) return ok("already");
      CH.push({ group_id: m.group_id, from_user: u.id, to_member: m.id, day: today }); save(db); return ok("ok");
    }
    if (name === "cheer_member_kind") {   // migration 20261229000000_cheer_kind.sql
      if (!["nice", "streak", "got"].includes(args.p_kind)) return ok("bad_kind");
      const m = M.find(x => x.id === args.p_member); if (!m || !M.some(x => x.group_id === m.group_id && x.user_id === u.id)) return ok("unknown");
      if (m.user_id === u.id) return ok("self");
      if (CH.some(c => c.to_member === m.id && c.from_user === u.id && c.day === today)) return ok("already");
      CH.push({ group_id: m.group_id, from_user: u.id, to_member: m.id, day: today, kind: args.p_kind, sent_at: new Date().toISOString() }); save(db); return ok("ok");
    }
    if (name === "my_cheers") {
      const me = M.find(x => x.group_id === args.p_group && x.user_id === u.id); if (!me) return ok([]);
      return ok(CH.filter(c => c.to_member === me.id && c.day === today).map(c => ({ nick: (M.find(x => x.group_id === c.group_id && x.user_id === c.from_user) || {}).nickname, kind: c.kind || "nice", at: c.sent_at || null })));
    }
    if (name === "report_nickname") {   // migration 20261223000000_app_store.sql
      (db.ugc_reports || (db.ugc_reports = [])).push({ reporter: u.id, place: args.p_place, nickname: args.p_nick, reason: args.p_reason }); save(db); return { data: true, error: null }; }
    if (name === "my_invites") return { data: { friends: refs.filter(r => r.inviter_id === u.id).length, joined: refs.some(r => r.invitee_id === u.id) }, error: null };
    return { data: null, error: { message: "unknown function " + name } };
  }
  window.supabase = { createClient() { return {
    from: q, rpc,
    functions: { invoke: async (fn, opts) => {
      if (fn !== "delete-account") return { data: {}, error: null };
      const s = getSession(); if (!s) return { data: null, error: { message: "signin" } };
      if (!opts || !opts.body || opts.body.confirm !== "DELETE") return { data: { ok: false }, error: { message: "confirm" } };
      const db = load(), id = s.user.id;
      for (const t of Object.keys(db)) if (Array.isArray(db[t])) {
        if (t === "payments") db[t].forEach(r => { if (r.user_id === id) r.user_id = null; });
        else db[t] = db[t].filter(r => r.user_id !== id && r.inviter_id !== id && r.invitee_id !== id);
      }
      (db.deleted_users || (db.deleted_users = [])).push(id); save(db); return { data: { ok: true }, error: null };
    } },
    auth: {
      onAuthStateChange(cb) { listeners.push(cb); const s = getSession(); setTimeout(() => cb("INITIAL_SESSION", s), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      async getSession() { return { data: { session: getSession() } }; },
      async signInWithOtp({ email, options }) {   // like Supabase: shouldCreateUser:false refuses an email with no account
        if (options && options.shouldCreateUser === false) {
          const id = "user-" + email.replace(/[^a-z0-9]/gi, ""), db = load();
          if (!(db.profiles || []).some(r => r.user_id === id)) return { error: { code: "otp_disabled", message: "Signups not allowed for otp" } };
        }
        return { error: null };
      },
      async signInWithPassword({ email, password }) {
        if (password !== "review-pass") return { error: { message: "Invalid login credentials" } };
        const id = "user-" + email.replace(/[^a-z0-9]/gi, "");
        const s = { user: { id, email } }; localStorage.setItem(sessionKey, JSON.stringify(s));
        listeners.forEach(cb => cb("SIGNED_IN", s)); return { data: s, error: null };
      },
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
