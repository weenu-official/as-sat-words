/* Guardian accounts (owner 2026-12-29, mockup docs/mockups/parent-account-v1.html, design docs/design/guardian-accounts.md).
   A guardian signs in with their own email, asks to connect a child by the child's email, the child taps Allow.
   The guardian sees a summary only (server function "guardian"), sends cheers and pays for the child. No studying here.
   The student side: the Allow card on Today, Settings > Family, and "Ask a parent to unlock" (students never pay).
   Loaded after the main script: it uses the app's globals (sb, USER, PROFILE, app, render, esc, tape, qcard, stk, PC ...). */
const GUARD = (function () {
  let kids = null, pending = [], asks = [], cur = null, sum = {}, sumAt = {}, tried = {}, label = "Mom", other = "", msg = "", busy = false;
  let reqs = null, guards = null, askState = null;   // student side
  const KEY = () => "as-sat-guard:" + USER.id;          // new key: which child the guardian looked at last
  // before CFG.guardianFrom (the terms' effective date) everything works as before: no guardian accounts, students buy in the parent area
  const live = () => !CFG.guardianFrom || Date.now() >= Date.parse(CFG.guardianFrom);
  const on = () => live() && !!(PROFILE && PROFILE.role === "parent");
  const legacy = () => !live() || !!(PROFILE && PROFILE.signup_role === "parent" && PROFILE.role !== "parent");   // old family account: the parent's email, the child studies on it
  const rpc = async (n, a) => { try { const { data, error } = await sb.rpc(n, a || {}); return error ? null : data; } catch (e) { return null; } };
  const fn = async body => { try { const { data, error } = await sb.functions.invoke("guardian", { body }); return error ? null : data; } catch (e) { return null; } };
  const KINDS = { program: "all 650 words", bundle: "all 1,100 words", advanced: "Advanced 450" };

  /* ---------------- guardian side ---------------- */
  let loading = null;   // renders that start while loading wait for the same load, and see it only when it is complete
  function load() {
    if (!loading) loading = (async () => {
      const d = await rpc("my_children"), a = await rpc("my_unlock_requests");
      const k = (d && d.children) || [];
      let last = null; try { last = localStorage.getItem(KEY()); } catch (e) {}
      const c = (k.find(x => x.id === last) || k[0] || {}).id || null;
      if (c) await loadSum(c);
      pending = (d && d.pending) || []; asks = a || []; cur = c; kids = k;
    })().finally(() => { loading = null; });
    return loading;
  }
  async function loadSum(id, force) {
    if (!force && sum[id] && Date.now() - (sumAt[id] || 0) < 60000) return;
    const s = await fn({ action: "summary", student: id }); if (s && !s.error) { sum[id] = s; sumAt[id] = Date.now(); }
  }
  function tabs() {   // three tabs: the child, Plan, Settings (Words and Team are for students)
    document.body.classList.toggle("guard", on());
    const set = (t, txt) => { const b = document.querySelector(`.tabbar button[data-tab="${t}"] span`); if (b) b.textContent = txt; };
    if (on()) { const k = kids && kids.find(x => x.id === cur); set("today", k ? k.name : "Child"); set("friends", "Plan"); set("progress", "Settings"); }
    else { set("today", "Today"); set("friends", "Team"); set("progress", "Settings"); }
  }
  const head = right => `<div class="drow"><span class="lk sm" role="img" aria-label="A's Saturday"><b>A's</b><span>Saturday</span></span><span class="muted small">${right || "Parent"}</span></div>`;
  const chips = () => kids.length ? `<div class="gkids">${kids.map(k => `<button class="gkid${k.id === cur ? " on" : ""}" data-gkid="${esc(k.id)}">${esc(k.name)}</button>`).join("")}<button class="gkid add" data-gadd>+ Add a child</button></div>` : "";

  function connectHTML(first) {
    const lbl = ["Mom", "Dad"].includes(label) ? label : "Other";
    return `${first ? tape("Parent account", "g") : ""}<h1 class="dayh" style="font-size:30px">${first ? "Connect your child" : "Add a child"}</h1>
      <p class="daysub" style="font-size:15px">Type the email your child uses for A's Saturday. We'll ask them to allow it in their app.</p>
      <label class="flabel" for="gEm">Child's email</label><input id="gEm" class="field" type="email" autocomplete="off" placeholder="child@example.com">
      <label class="flabel">You are</label>
      <div class="gkids" role="group" aria-label="You are">${["Mom", "Dad", "Other"].map(x => `<button class="gkid${lbl === x ? " on" : ""}" data-glabel="${x}" aria-pressed="${lbl === x}">${x === "Other" ? "Other…" : x}</button>`).join("")}</div>
      ${lbl === "Other" ? `<input id="gOther" class="field" style="margin-top:8px" maxlength="20" placeholder="Grandma, Aunt, Tutor…" value="${esc(other)}" aria-label="Your name for your child"><p class="small muted" style="margin:4px 2px 0">Your child sees this name.</p>` : ""}
      <button class="btn wide big" id="gSend">Send request</button>
      <p class="small center" id="gMsg" aria-live="polite" style="margin-top:8px;color:var(--bad)">${esc(msg)}</p>
      <section class="card gnote"><b>Child not signed up yet?</b><p class="small muted" style="margin:4px 0 8px">Send them the app link. They sign up as a student (14+) with their own email, then allow your request.</p>
        <button class="btn ghost" id="gShare">Share the app link</button></section>`;
  }
  function pendingHTML() {
    return pending.map(p => `<section class="card gwait"><span class="dot" aria-hidden="true"></span><div><b>Waiting for your child to allow</b>
      <p class="small muted">Request sent to ${esc(p.email)}. It shows up the next time they open A's Saturday.</p>
      <button class="linkbtn" data-gcancel="${esc(p.id)}">Cancel request</button></div></section>`).join("");
  }
  function homeHTML() {
    if (!kids.some(x => x.id === cur)) cur = kids[0].id;
    const k = kids.find(x => x.id === cur), s = sum[cur], ask = asks.find(a => a.student === cur);
    const done = s && s.days ? s.days : [];
    const week = `<div class="wkst" aria-label="Last 7 days: ${done.filter(d => d.on).length} study days">${done.map(d => { const wd = "SMTWTFS"[new Date(d.day + "T00:00:00Z").getUTCDay()];
      return `<div><i>${d.on ? stk("done", 34) : ""}</i><span>${wd}</span></div>`; }).join("")}</div>`;
    const askCard = ask && !(s && s.paid) ? `<section class="card gt gask"><b>${esc(k.name)} asked you to unlock ${KINDS[ask.kind] || "more words"}</b>
      <p class="small muted" style="margin:4px 0 8px">Pick a plan in Plan. Access opens on ${esc(k.name)}'s account right away.</p><button class="btn" data-tab-go="friends">See plans</button></section>` : "";
    const cheers = `<p class="sect">Send ${esc(k.name)} a cheer</p><div class="pcheers">${PCHEERS_K.map(x => `<button class="pch" data-gcheer="${x.k}"><img src="${PC.sticker(x.s)}" alt=""><span>${x.l}</span></button>`).join("")}</div>
      <p class="small muted" id="gcMsg" aria-live="polite" style="margin-top:6px"></p>`;
    if (!s) return `${chips()}<p class="muted" style="margin-top:20px">${tried[cur] ? `Couldn't load ${esc(k.name)}'s week. <button class="linkbtn" data-gretry>Try again</button>` : `Loading ${esc(k.name)}'s week…`}</p>`;
    if (!s.paid) return `${chips()}${askCard}
      <h1 class="dayh ph1">${s.studiedToday ? `${esc(k.name)} studied today.` : `Not studied yet today.`}</h1>
      <p class="daysub">Free trial · Units 1 to 3</p>${week}${cheers}
      <section class="card" style="margin-top:16px"><b>See the full week</b><p class="small muted" style="margin:4px 0 8px">Study time, words learned, accuracy and tricky words open with a plan.</p>
      <button class="btn ghost" data-tab-go="friends">See plans</button></section>`;
    return `${chips()}${askCard}
      <h1 class="dayh ph1">${s.studyDays} day${s.studyDays === 1 ? "" : "s"} this week.</h1><p class="daysub">${s.minutes} minutes in total</p>${week}
      ${qcard("Progress", `<div class="pgrid"><div><b>${s.learned} / ${s.total}</b><span>words learned</span></div><div><b>${s.accuracy == null ? "–" : s.accuracy + "%"}</b><span>answers correct, 7 days</span></div>
        <div><b>${s.plan ? (s.plan.over ? "Done" : "Day " + s.plan.day) : "–"}</b><span>of 90-day plan</span></div><div><b>${s.streak}</b><span>day streak</span></div></div>`, { char: "cheer" })}
      ${s.missed && s.missed.length ? `<p class="sect" style="margin-top:18px">Tricky this week</p><p class="tricky">${s.missed.map(esc).join(" · ")}</p>` : ""}
      ${cheers}
      <p class="pfoot">You can see this because ${esc(k.name)} allowed it. ${esc(k.name)} can remove it any time.</p>`;
  }
  function planHTML() {
    const k = kids.find(x => x.id === cur), s = sum[cur] || {};
    if (!k) return `<h1>Plan</h1><p class="muted">Connect your child first. Plans open on your child's account.</p>`;
    const pl = kk => priceLabel(kk) ? `<em>${priceLabel(kk)}</em>` : "<em></em>";
    const status = s.paid ? `<b>${s.advanced ? "All 1,100 words active" : "650 words active"}</b><span>On ${esc(k.name)}'s account until ${dstr(s.expiresAt)}.</span>`
      : `<b>Free trial</b><span>${esc(k.name)} has Units 1 to 3 (30 words). Pick a plan to open the rest on ${esc(k.name)}'s account.</span>`;
    const opts = s.paid ? (s.advanced ? "" : `<button class="btn buyopt wait" data-gbuy="advanced"><span><b>Add Advanced 450 · +1 year</b><small>Units 66 to 110, the hardest words</small></span>${pl("advanced")}</button>`)
      : `<button class="btn buyopt wait" data-gbuy="program"><span><b>650 words · 1 year</b><small>Essential 350 + Challenge 300, 90-day plan</small></span>${pl("program")}</button>
         <button class="btn buyopt wait" data-gbuy="bundle"><span><b>All 1,100 words · 2 years</b><small>Adds Advanced 450, the hardest words</small></span>${pl("bundle")}</button>`;
    return `<h1>Plan</h1>${chips()}<section class="acct"><div class="pstatus on">${status}</div>
      ${opts ? `<div class="actions" style="flex-wrap:wrap"><label class="gcheck"><input type="checkbox" id="guardianOk"><span>I'm ${esc(k.name)}'s parent or guardian, and I'm the one paying.</span></label>${opts}
      <p class="small" id="buyMsg" style="margin:0;flex-basis:100%;color:var(--bad)" aria-live="polite"></p></div>` : ""}
      ${window.ASNative && ASNative.on ? `<p class="small muted" style="margin:12px 0 0"><b>Refunds:</b> purchases made in this app are refunded by ${ASNative.platform === "ios" ? "Apple (reportaproblem.apple.com)" : "Google Play (Order history)"}.</p>`
        : `<p class="small muted" style="margin:12px 0 0"><b>Refunds:</b> within 7 days of purchase if units beyond the free trial (Unit 4 and up) haven't been used. Email <a href="mailto:asat@weenu.com">asat@weenu.com</a> from this account's email. <a href="/legal/refund.html" target="_blank" rel="noopener">Refund policy</a></p>`}</section>`;
  }
  function settingsHTML() {
    const rep = kids.length ? kids.map(k => `<section class="card"><b>${esc(k.name)}'s report emails</b>
      <label class="opt" style="margin-top:8px"><input type="checkbox" data-grep="weekly" data-gk="${esc(k.id)}" ${k.weekly ? "checked" : ""} style="width:20px;height:20px;margin:0"> <span><b>Weekly report</b><br><span class="small muted">Fridays at 5 pm, ${esc(k.name)}'s time zone</span></span></label>
      <label class="opt"><input type="checkbox" data-grep="daily" data-gk="${esc(k.id)}" ${k.daily ? "checked" : ""} style="width:20px;height:20px;margin:0"> <span><b>Daily summary</b><br><span class="small muted">Every day at 8 pm</span></span></label>
      <select class="search" data-glang="${esc(k.id)}" aria-label="Report language" style="margin-top:6px">${[["en", "English"], ["ko", "한국어"], ["zh", "中文"]].map(l => `<option value="${l[0]}" ${k.lang === l[0] ? "selected" : ""}>${l[1]}</option>`).join("")}</select>
      <p class="small muted" style="margin:8px 0 0">Reports come with a plan. <button class="linkbtn quiet" data-gremove="${esc(k.id)}">Disconnect ${esc(k.name)}</button></p></section>`).join("") : `<p class="muted">No child connected yet.</p>`;
    return `<h1>Settings</h1><p class="sect">Reports</p>${rep}<p class="small muted" id="gsMsg" aria-live="polite"></p>
      <p class="sect">Account</p><p class="small muted" style="margin:0">Parent account: ${esc(USER.email || "")}. You can't study or change progress here.</p>
      <div class="actions"><button class="btn ghost" id="signOut">Sign out</button></div>
      <details class="danger"><summary>Delete my account</summary>
        <p class="small">This deletes your parent account and its connections. Your child's account and progress stay. Payment records are kept as the law requires, without your account.</p>
        <label class="flabel" for="delType">Type DELETE to confirm</label><input id="delType" class="field" autocomplete="off" autocapitalize="characters">
        <button class="btn danger" id="delGo" disabled>Delete my account</button><p class="small" id="delMsg" aria-live="polite"></p></details>
      <div class="setrows" style="margin-top:16px"><a class="srow" href="/"><span>About A's Saturday</span><span class="muted">›</span></a></div>`;
  }
  async function renderG() {
    if (kids == null) { app.innerHTML = `<div class="loading"><p class="muted">Loading…</p></div>`; await load(); }
    tabs(); app.classList.remove("wide");
    let adding = GUARD._adding;
    if (tab === "friends") app.innerHTML = head() + planHTML();
    else if (tab === "progress" || tab === "settings") app.innerHTML = head() + settingsHTML();
    else if (!kids.length || adding) app.innerHTML = head() + (kids.length ? chips() : "") + pendingHTML() + (pending.length && !adding && !kids.length ? `<button class="linkbtn" data-gadd style="margin-top:14px">Connect another child</button>` : connectHTML(!kids.length));
    else app.innerHTML = head() + homeHTML();
    wire();
    if (cur && !sum[cur] && tab === "today" && !tried[cur]) { tried[cur] = 1; await loadSum(cur, true); if (on() && tab === "today") renderG(); }   // one try per visit, never a loop
  }
  function wire() {
    app.querySelectorAll("[data-gkid]").forEach(b => b.onclick = async () => { cur = b.dataset.gkid; GUARD._adding = false; try { localStorage.setItem(KEY(), cur); } catch (e) {} await loadSum(cur); renderG(); });
    const rt = app.querySelector("[data-gretry]"); if (rt) rt.onclick = async () => { await loadSum(cur, true); renderG(); };
    app.querySelectorAll("[data-gadd]").forEach(b => b.onclick = () => { GUARD._adding = true; msg = ""; renderG(); });
    app.querySelectorAll("[data-glabel]").forEach(b => b.onclick = () => { const v = document.getElementById("gEm").value; label = b.dataset.glabel === "Other" ? "Other" : b.dataset.glabel; renderG().then(() => { const e = document.getElementById("gEm"); if (e) e.value = v; }); });
    const oi = document.getElementById("gOther"); if (oi) oi.oninput = () => { other = oi.value; };
    const send = document.getElementById("gSend");
    if (send) send.onclick = async () => {
      if (busy) return; const em = document.getElementById("gEm").value.trim(), m = document.getElementById("gMsg");
      const lb = label === "Other" ? other.trim() : label;
      if (!/^\S+@\S+\.\S+$/.test(em)) { m.textContent = "Type your child's email address."; return; }
      if (!lb) { m.textContent = "Type the name your child knows you by, like Grandma."; return; }
      busy = true; m.style.color = "var(--muted)"; m.textContent = "Sending…";
      const r = await rpc("request_guardian_link", { p_email: em, p_label: lb.slice(0, 20) }); busy = false;
      if (r === "sent") { fn({ action: "link_sent" }); mt("milestone", "guardian_request"); GUARD._adding = false; msg = ""; kids = null; renderG(); return; }
      m.style.color = "var(--bad)";
      m.textContent = r === "self" ? "That's your own email. Type your child's email." : r === "already" ? "You're already connected to this child." : r === "wait" ? "Too many requests today. Please try again tomorrow." : "Couldn't send. Check the email and try again.";
    };
    const sh = document.getElementById("gShare"); if (sh) sh.onclick = async () => {
      const text = "Let's try A's Saturday: 15 minutes of vocabulary a day. Sign up as a student with your own email, then allow my request.", url = location.origin + "/app/";
      try { if (navigator.share) { await navigator.share({ title: "A's Saturday", text, url }); return; } } catch (e) { return; }
      try { await navigator.clipboard.writeText(text + " " + url); sh.textContent = "Link copied"; } catch (e) { sh.textContent = url; }
    };
    app.querySelectorAll("[data-gcancel]").forEach(b => b.onclick = async () => { await rpc("cancel_guardian_request", { p_id: b.dataset.gcancel }); kids = null; renderG(); });
    app.querySelectorAll("[data-gcheer]").forEach(b => b.onclick = async () => {
      const r = await rpc("send_guardian_cheer", { p_student: cur, p_kind: b.dataset.gcheer }), m = document.getElementById("gcMsg");
      if (r === "ok") { b.classList.add("sent"); b.disabled = true; m.textContent = "Sent! It shows on your child's Today."; mt("milestone", "guardian_cheer"); }
      else m.textContent = r === "already" ? "Already sent today. Try another one, or again tomorrow." : "Couldn't send. Please try again.";
    });
    app.querySelectorAll("[data-gbuy]").forEach(b => b.onclick = () => buyFor(b.dataset.gbuy));
    app.querySelectorAll("[data-grep]").forEach(c => c.onchange = async () => { const k = kids.find(x => x.id === c.dataset.gk); k[c.dataset.grep] = c.checked;
      const ok = await rpc("set_guardian_reports", { p_student: k.id, p_weekly: k.weekly, p_daily: k.daily, p_lang: k.lang }); document.getElementById("gsMsg").textContent = ok ? "Saved." : "Couldn't save. Please try again."; });
    app.querySelectorAll("[data-glang]").forEach(sel => sel.onchange = async () => { const k = kids.find(x => x.id === sel.dataset.glang); k.lang = sel.value;
      const ok = await rpc("set_guardian_reports", { p_student: k.id, p_weekly: k.weekly, p_daily: k.daily, p_lang: k.lang }); document.getElementById("gsMsg").textContent = ok ? "Saved." : "Couldn't save. Please try again."; });
    app.querySelectorAll("[data-gremove]").forEach(b => b.onclick = async () => { const k = kids.find(x => x.id === b.dataset.gremove);
      if (!confirm(`Disconnect ${k.name}? You'll stop seeing ${k.name}'s week. ${k.name}'s progress and plan stay.`)) return;
      await rpc("remove_guardian_link", { p_other: k.id }); kids = null; renderG(); });
    if (document.getElementById("signOut") || document.getElementById("delGo")) wireAccount();
  }
  // the guardian pays; access goes to the child's account
  async function buyFor(kind) {
    const gk = document.getElementById("guardianOk"), m = document.getElementById("buyMsg");
    if (gk && !gk.checked) { m.textContent = "Please tick the box: a parent or guardian makes the purchase."; gk.focus(); return; }
    if (window.ASNative && ASNative.on) {   // store app: a gift purchase, matched to the child by the intent (revenuecat-webhook)
      if ((await rpc("start_guardian_purchase", { p_student: cur, p_kind: kind })) !== "ok") { m.textContent = "Couldn't start the purchase. Please try again."; return; }
      const r = await ASNative.buy(kind, USER.id);
      if (r.ok) { m.style.color = "var(--muted)"; m.textContent = "Thank you! Opening the words on your child's account…"; mt("milestone", "guardian_iap_done"); waitPaid(); return; }
      m.textContent = r.why === "cancelled" ? "" : r.why === "unavailable" ? "Purchases aren't available on this device right now. Please try again later." : "The purchase didn't go through. You weren't charged."; return;
    }
    const ok = await loadPaddle(); if (!ok) { alert("Checkout couldn't open. Please try again in a moment."); return; }
    const priceId = { program: CFG.priceProgram, advanced: CFG.priceAdvanced, bundle: CFG.priceBundle }[kind]; if (!priceId) { alert("This option isn't available yet."); return; }
    Paddle.Checkout.open({ items: [{ priceId, quantity: 1 }], customer: { email: USER.email }, customData: { user_id: cur, payer_id: USER.id, kind },
      ...(PROMO ? { discountCode: PROMO } : {}), settings: { displayMode: "overlay", theme: "light", locale: (navigator.language || "en").toLowerCase().startsWith("ko") ? "ko" : "en" } });
    waitPaid();
  }
  async function waitPaid() { for (let k = 0; k < 24; k++) { await new Promise(r => setTimeout(r, 2500)); await loadSum(cur, true); if (sum[cur] && sum[cur].paid) { asks = asks.filter(a => a.student !== cur); renderG(); return; } } }

  /* ---------------- student side ---------------- */
  async function loadStudent() {
    if (on() || !live()) return;
    reqs = (await rpc("my_guardian_requests")) || [];
    guards = (await rpc("my_guardians")) || [];
  }
  function requestCardHTML() {
    if (!reqs || !reqs.length) return "";
    const r = reqs[0];
    return `<section class="card gt gask" aria-label="Request from ${esc(r.label)}"><div class="ask"><img src="${PC.sticker("from parents")}" alt=""><div><b>${esc(r.label)} wants to see your progress</b>
      <p>${esc(r.email)} · ${esc(r.label)} will see your study days, minutes and tricky words, and can send cheers. ${esc(r.label)} can't study or change anything.</p></div></div>
      <div class="two"><button class="btn" data-gallow="${esc(r.id)}">Allow</button><button class="btn ghost" data-gdeny="${esc(r.id)}">Not now</button></div></section>`;
  }
  function wireStudent() {
    app.querySelectorAll("[data-gallow],[data-gdeny]").forEach(b => b.onclick = async () => {
      const allow = !!b.dataset.gallow, id = b.dataset.gallow || b.dataset.gdeny;
      if (!allow && !confirm("Not now? You can still connect later if they send a new request.")) return;
      await rpc("answer_guardian_request", { p_id: id, p_allow: allow }); mt("milestone", allow ? "guardian_allowed" : "guardian_declined");
      await loadStudent(); render();
    });
  }
  // students never pay (owner 2026-12-29): they ask a connected guardian, or invite one
  async function askParent(kind) {
    if (!guards) await loadStudent();
    if (!guards.length) { askState = "invite"; render(); return; }
    const r = await rpc("request_unlock", { p_kind: kind });
    if (r === "sent") fn({ action: "unlock_sent" });
    askState = r === "sent" || r === "already" ? "asked" : "error"; mt("milestone", "unlock_asked"); render();
  }
  function askHTML(kind) {
    const who = guards && guards.length ? guards.map(g => esc(g.label)).join(" and ") : "";
    if (askState === "asked") return `<p class="small gasked"><span aria-hidden="true">✓</span> Asked ${who || "your parent"}. It opens here as soon as they unlock it.</p>`;
    if (askState === "invite") return `<div class="ginvite"><b>Invite a parent first</b><p class="small">Your parent signs up on A's Saturday with their own email, picks "I'm a parent" and types your email. Then you tap Allow here.</p>
      <button class="btn ghost" data-ginvite>Share A's Saturday with a parent</button></div>`;
    return `<button class="btn" data-gask="${kind || "program"}">Ask ${who || "a parent"} to unlock</button>${askState === "error" ? `<p class="small" style="color:var(--bad)">Couldn't send. Please try again.</p>` : ""}`;
  }
  async function invite(b) {
    { const text = "Can you connect to my A's Saturday? Sign up with your email, pick \"I'm a parent\" and type my email: " + (USER.email || ""), url = location.origin + "/app/";
      try { if (navigator.share) { await navigator.share({ title: "A's Saturday", text, url }); return; } } catch (e) { return; }
      try { await navigator.clipboard.writeText(text + " " + url); b.textContent = "Message copied"; } catch (e) { b.textContent = url; } }
  }
  function familyHTML() {
    const g = guards || [];
    return `<button class="back" data-tab-go="progress">‹ Settings</button><h1 style="margin-top:4px">Family</h1>
      <p class="muted" style="margin:0 0 12px">These people can see your study days, minutes and tricky words, and send cheers. They can't study or change anything.</p>
      ${g.length ? `<div class="card" style="padding:4px 14px">${g.map(x => `<div class="frow"><span><b>${esc(x.label)}</b><br><em>${esc(x.email)}</em></span><button class="linkbtn quiet" data-gunlink="${esc(x.id)}">Remove</button></div>`).join("")}</div>`
        : `<p class="small muted">No one is connected. A parent can sign up with their own email, pick "I'm a parent" and type your email. You'll see an Allow card on Today.</p>`}`;
  }
  async function renderFamily() {
    if (guards == null) await loadStudent();
    app.innerHTML = familyHTML();
    app.querySelectorAll("[data-gunlink]").forEach(b => b.onclick = async () => { const x = guards.find(y => y.id === b.dataset.gunlink);
      if (!confirm(`Remove ${x.label}? They'll stop seeing your progress.`)) return;
      await rpc("remove_guardian_link", { p_other: x.id }); guards = null; renderFamily(); });
  }
  function reset() { kids = null; pending = []; asks = []; cur = null; sum = {}; tried = {}; reqs = null; guards = null; askState = null; GUARD._adding = false; tabs(); }
  return { live, on, legacy, render: renderG, loadStudent, requestCardHTML, wireStudent, askHTML, ask: askParent, invite, renderFamily, reset, tabs,
    guardianCount: () => (guards || []).length, _adding: false };
})();
