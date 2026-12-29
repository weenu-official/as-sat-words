// Report emails (Phase 3). Called every hour by pg_cron (see migration 20261201000000_notifications.sql):
// finds families whose Friday 5 pm (weekly) or 8 pm (daily) has come in their own time zone, builds the report
// from their learning events and sends it in the parent's language through Resend.
// A signed-in user can also ask for a test email of their own report: POST {"test":"weekly"|"daily"}.
// Deploy: supabase functions deploy notify --no-verify-jwt   Secrets: RESEND_API_KEY
import { createClient } from "npm:@supabase/supabase-js@2";
import "../_shared/core.js";
import "../_shared/units.js";
import { due, reminderDue, newsDue, NEWS, localParts, PUSH_TEXT, recipient, langOf, stats, render } from "../_shared/report.mjs";
import webpush from "npm:web-push@3.6.7";

const C = (globalThis as any).ASCore;
const UNITS: string[][] = (globalThis as any).AS_UNITS;
const PROGRAM_UNITS: number = (globalThis as any).AS_PROGRAM_UNITS;
// a report counts the words this family can study: the 650-word program, or all 1,100 once Advanced 450 was bought
async function unitsFor(uid: string) {
  const { data } = await admin.from("entitlements").select("advanced_start").eq("user_id", uid).maybeSingle();
  return data?.advanced_start ? UNITS : UNITS.slice(0, PROGRAM_UNITS);
}
const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const RESEND = Deno.env.get("RESEND_API_KEY") || "";
const FROM = "A's Saturday <asat@weenu.com>";
const VPUB = Deno.env.get("VAPID_PUBLIC_KEY") || "", VPRIV = Deno.env.get("VAPID_PRIVATE_KEY") || "";
if (VPUB && VPRIV) webpush.setVapidDetails("mailto:asat@weenu.com", VPUB, VPRIV);
const SITE = "https://sat.weenu.com";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function events(uid: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from("learning_events").select("id,kind,word,correct,retry,unit_test,at,local_day,round,data")
      .eq("user_id", uid).order("at").range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

// claim the slot first (unique key = dedupe), then send; a failed send frees the slot so the next hour can retry
// p.log_user: whose log row this is (a guardian's copy of a child's report is logged on the guardian, period + child id)
async function sendOne(p: any, kind: string, day: string, period: string, logKind = kind) {
  const logUser = p.log_user || p.user_id;
  const { error: claim } = await admin.from("notification_log").insert({ user_id: logUser, channel: "email", kind: logKind, period });
  if (claim) return claim.code === "23505" ? "duplicate" : "log-error";
  try {
    const { data: u } = p.log_user ? { data: null } : await admin.auth.admin.getUserById(p.user_id);
    const to = recipient(p, u?.user?.email || "");
    if (!to) throw new Error("no address");
    const lang = langOf(p), reportKind = kind === "daily" ? "daily" : "weekly";
    const st = stats({ C, units: await unitsFor(p.user_id), rows: await events(p.user_id), tz: p.timezone || "UTC", day, kind: reportKind });
    const unsub = (k: string) => `${SITE}/unsubscribe?t=${p.unsub_token}&k=${k}`;
    const mail = render({ st, lang, name: p.student_name || "", seed: Number(day.replace(/\D/g, "")) % 7,
      links: { app: `${SITE}/app/?src=email_${reportKind}`, unsub: { weekly: unsub("weekly"), daily: unsub("daily"), all: unsub("all") } } });
    if (!RESEND) throw new Error("RESEND_API_KEY is not set");
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], subject: mail.subject, html: mail.html, text: mail.text,
        headers: { "List-Unsubscribe": `<${unsub(reportKind)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`resend ${r.status}: ${JSON.stringify(body).slice(0, 200)}`);
    await admin.from("notification_log").update({ status: "sent", provider_id: body.id ?? null, sent_at: new Date().toISOString() })
      .eq("user_id", logUser).eq("channel", "email").eq("kind", logKind).eq("period", period);
    return "sent";
  } catch (e) {
    const msg = String((e as Error).message || e).slice(0, 300);
    if (logKind === "test") await admin.from("notification_log").update({ status: "failed", error: msg })
      .eq("user_id", logUser).eq("channel", "email").eq("kind", logKind).eq("period", period);
    else await admin.from("notification_log").delete()   // free the slot: retried next hour inside the window
      .eq("user_id", logUser).eq("channel", "email").eq("kind", logKind).eq("period", period);
    console.error("notify", p.user_id, kind, msg);
    return "failed: " + msg;
  }
}

// report emails come with paid access (owner 2026-12-21): active = expires_at in the future
async function activeIds(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await admin.from("entitlements").select("user_id")
      .in("user_id", ids.slice(i, i + 500)).gt("expires_at", new Date().toISOString());
    if (error) throw new Error(error.message);
    for (const r of data ?? []) out.add(r.user_id);
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));

  // test email for the signed-in user (from the parent view)
  if (body.test === "weekly" || body.test === "daily") {
    const userClient = createClient(URL_, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "not signed in" }, 401);
    const since = new Date(Date.now() - 864e5).toISOString();
    const { count } = await admin.from("notification_log").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).eq("kind", "test").gte("created_at", since);
    if ((count ?? 0) >= 5) return json({ error: "Too many test emails today. Try again tomorrow." }, 429);
    const { data: p } = await admin.from("profiles").select("*").eq("user_id", user.id).maybeSingle();
    if (!p) return json({ error: "no profile" }, 400);
    if (!(await activeIds([user.id])).has(user.id)) return json({ error: "Report emails come with the program." }, 403);
    const day = C.localDay(Date.now(), p.timezone || "UTC");
    const r = await sendOne(p, body.test, day, "T" + new Date().toISOString().slice(0, 16), "test");
    return r === "sent" ? json({ ok: true }) : json({ error: r }, 500);
  }

  // scheduled run: only the notify-hourly cron job, which sends the Vault secret (migration 20270102000000)
  const { data: okSecret } = await admin.rpc("notify_secret_ok", { p: req.headers.get("x-cron-secret") ?? "" });
  if (okSecret !== true) return json({ error: "forbidden" }, 403);

  // scheduled run: everyone with a report turned on
  const now = Date.now(), result: Record<string, number> = {};
  const { data: list, error } = await admin.from("profiles")
    .select("user_id,timezone,student_name,report_email,report_lang,weekly_report,daily_summary,unsub_token")
    .or("weekly_report.eq.true,daily_summary.eq.true");
  if (error) return json({ error: error.message }, 500);
  let paidSet: Set<string>;
  try { paidSet = await activeIds((list ?? []).map((p) => p.user_id)); } catch (e) { return json({ error: String(e) }, 500); }
  result.unpaid_skipped = (list ?? []).filter((p) => !paidSet.has(p.user_id)).length;
  for (const p of (list ?? []).filter((p) => paidSet.has(p.user_id))) {
    for (const d of due(p, now)) {
      const r = await sendOne(p, d.kind, d.day, d.period);
      const k = r.startsWith("failed") ? "failed" : r; result[k] = (result[k] || 0) + 1;
    }
  }
  // guardian accounts (owner 2026-12-29): connected guardians get the child's report in their own language,
  // on the child's schedule and time zone, while the child has paid access. Logged on the guardian (period + child id).
  const { data: links } = await admin.from("parent_links")
    .select("parent_id,student_id,report_lang,weekly_report,daily_summary,unsub_token").or("weekly_report.eq.true,daily_summary.eq.true");
  if (links?.length) {
    let paidKids: Set<string>;
    try { paidKids = await activeIds([...new Set(links.map((l) => l.student_id))]); } catch (e) { paidKids = new Set(); }
    for (const l of links.filter((l) => paidKids.has(l.student_id))) {
      const [{ data: kid }, { data: g }] = await Promise.all([
        admin.from("profiles").select("timezone,student_name").eq("user_id", l.student_id).maybeSingle(),
        admin.auth.admin.getUserById(l.parent_id)]);
      if (!g?.user?.email) continue;
      const p = { user_id: l.student_id, log_user: l.parent_id, timezone: kid?.timezone, student_name: kid?.student_name || "",
        report_email: g.user.email, report_lang: l.report_lang, weekly_report: l.weekly_report, daily_summary: l.daily_summary, unsub_token: l.unsub_token };
      for (const d of due(p, now)) {
        const r = await sendOne(p, d.kind, d.day, d.period + ":" + l.student_id.slice(0, 8));
        const k = "guardian_" + (r.startsWith("failed") ? "failed" : r); result[k] = (result[k] || 0) + 1;
      }
    }
  }
  await admin.rpc("guardian_cleanup");   // privacy policy: old pending requests, intents and asks are deleted
  // phone reminders: families with a push subscription, at their reminder time, only if not studied yet today
  if (VPUB && VPRIV) {
    const { data: subs } = await admin.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth");
    const byUser = new Map<string, any[]>();
    (subs ?? []).forEach(s => { if (!byUser.has(s.user_id)) byUser.set(s.user_id, []); byUser.get(s.user_id)!.push(s); });
    if (byUser.size) {
      const { data: profs } = await admin.from("profiles").select("user_id,timezone,remind_time,push_reminder").in("user_id", [...byUser.keys()]);
      for (const p of profs ?? []) {
        // the one-time news push (see NEWS in _shared/report.mjs); it does not replace the daily reminder
        const nd = newsDue(p, now);
        if (nd && !(await admin.from("notification_log").insert({ user_id: p.user_id, channel: "push", kind: nd.kind, period: nd.period })).error) {
          let sent = 0, err = "";
          for (const s of byUser.get(p.user_id)!) {
            try {
              await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
                JSON.stringify({ title: NEWS.title, body: NEWS.body, url: NEWS.url, tag: "news" }), { TTL: 12 * 3600 });
              sent++;
            } catch (e: any) { err = String(e?.statusCode || e?.message || e).slice(0, 200); }
          }
          await admin.from("notification_log").update(sent ? { status: "sent", sent_at: new Date().toISOString() } : { status: "failed", error: err })
            .eq("user_id", p.user_id).eq("channel", "push").eq("kind", nd.kind).eq("period", nd.period);
          result[sent ? "news_sent" : "news_failed"] = (result[sent ? "news_sent" : "news_failed"] || 0) + 1;
        }
        const day = localParts(now, p.timezone || "UTC").day;
        const { count } = await admin.from("learning_events").select("id", { count: "exact", head: true })
          .eq("user_id", p.user_id).eq("local_day", day).in("kind", ["answer", "seen", "claim_known"]);
        const d = reminderDue(p, now, (count ?? 0) > 0);
        if (!d) continue;
        const { error: claim } = await admin.from("notification_log").insert({ user_id: p.user_id, channel: "push", kind: "reminder", period: d.period });
        if (claim) continue;   // already sent today
        let ok = 0, lastErr = "";
        for (const s of byUser.get(p.user_id)!) {
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              JSON.stringify({ ...PUSH_TEXT, url: "/app/?src=push_reminder", tag: "reminder" }), { TTL: 3 * 3600 });
            ok++; await admin.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", s.id);
          } catch (e: any) {
            lastErr = String(e?.statusCode || e?.message || e).slice(0, 200);
            if (e?.statusCode === 404 || e?.statusCode === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);   // gone for good
          }
        }
        await admin.from("notification_log").update(ok ? { status: "sent", sent_at: new Date().toISOString() } : { status: "failed", error: lastErr })
          .eq("user_id", p.user_id).eq("channel", "push").eq("kind", "reminder").eq("period", d.period);
        result[ok ? "push_sent" : "push_failed"] = (result[ok ? "push_sent" : "push_failed"] || 0) + 1;
      }
    }
  }
  console.log("notify run", JSON.stringify({ checked: list?.length ?? 0, ...result }));
  return json({ ok: true });   // anyone can call this URL; the work it does is the same as the hourly run, so it reveals nothing
});
