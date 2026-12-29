// Guardian accounts (owner 2026-12-29). A signed-in caller asks for one of:
//   {action:"summary", student}  guardian -> the connected child's summary (numbers only, never answer-by-answer records)
//   {action:"link_sent"}         guardian -> emails the child about new connection requests (only if that email has an account)
//   {action:"unlock_sent"}       student  -> emails each connected guardian that the child asked to unlock words
// The database decides who is connected (parent_links); this function only reads with the service role after checking that.
// Deploy: supabase functions deploy guardian   Secrets: RESEND_API_KEY (already set for notify)
import { createClient } from "npm:@supabase/supabase-js@2";
import "../_shared/core.js";
import "../_shared/units.js";
import { stats, summaryOf, mailText } from "../_shared/report.mjs";


const C = (globalThis as any).ASCore;
const UNITS: string[][] = (globalThis as any).AS_UNITS;
const PROGRAM_UNITS: number = (globalThis as any).AS_PROGRAM_UNITS;
const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const RESEND = Deno.env.get("RESEND_API_KEY") || "";
const FROM = "A's Saturday <asat@weenu.com>";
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

// one email per (recipient, kind, period); the unique key in notification_log is the dedupe
async function mail(userId: string, kind: string, period: string, to: string, m: { subject: string; text: string; html: string }) {
  const { error: claim } = await admin.from("notification_log").insert({ user_id: userId, channel: "email", kind, period });
  if (claim) return "duplicate";
  if (!RESEND) return "no-resend";
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject: m.subject, html: m.html, text: m.text }) });
  await admin.from("notification_log").update({ status: r.ok ? "sent" : "failed", sent_at: new Date().toISOString() })
    .eq("user_id", userId).eq("channel", "email").eq("kind", kind).eq("period", period);
  return r.ok ? "sent" : "failed";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));
  const userClient = createClient(URL_, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "not signed in" }, 401);
  const today = new Date().toISOString().slice(0, 10);

  if (body.action === "summary") {
    const sid = String(body.student || "");
    const { data: link } = await admin.from("parent_links").select("label").eq("parent_id", user.id).eq("student_id", sid).maybeSingle();
    if (!link) return json({ error: "not connected" }, 403);
    const [{ data: p }, { data: ent }] = await Promise.all([
      admin.from("profiles").select("timezone,student_name").eq("user_id", sid).maybeSingle(),
      admin.from("entitlements").select("program_start,expires_at,advanced_start").eq("user_id", sid).maybeSingle()]);
    const tz = p?.timezone || "UTC", day = C.localDay(Date.now(), tz);
    const units = ent?.advanced_start ? UNITS : UNITS.slice(0, PROGRAM_UNITS);
    const st = stats({ C, units, rows: await events(sid), tz, day, kind: "weekly" });
    return json(summaryOf({ st, ent, name: p?.student_name || "", day, now: Date.now(), dayIndex: C.dayIndex, localDay: (t: number) => C.localDay(t, tz) }));
  }

  if (body.action === "link_sent") {   // the guardian just sent a request: tell the child by email, if that email has an account
    const { data: reqs } = await admin.from("guardian_requests").select("id,student_email,label").eq("guardian_id", user.id).eq("status", "pending")
      .gte("created_at", new Date(Date.now() - 10 * 60e3).toISOString());
    let sent = 0;
    for (const r of reqs ?? []) {
      const { data: sid } = await admin.rpc("account_id_by_email", { p_email: r.student_email });
      if (!sid) continue;   // no account yet: the card shows when they sign up; nothing is sent to strangers
      const out = await mail(sid, "link_request", "L" + today + ":" + r.id.slice(0, 8), r.student_email,
        mailText("link", "en", { label: r.label, link: `${SITE}/app/?src=email_link` }));
      if (out === "sent") sent++;
    }
    return json({ ok: true, sent });
  }

  if (body.action === "unlock_sent") {   // the child asked to unlock: email each connected guardian (once a day each)
    const { data: links } = await admin.from("parent_links").select("parent_id,report_lang").eq("student_id", user.id);
    const { data: p } = await admin.from("profiles").select("student_name").eq("user_id", user.id).maybeSingle();
    let sent = 0;
    for (const l of links ?? []) {
      const { data: g } = await admin.auth.admin.getUserById(l.parent_id);
      const to = g?.user?.email; if (!to) continue;
      const out = await mail(l.parent_id, "unlock_request", "U" + today + ":" + user.id.slice(0, 8), to,
        mailText("unlock", l.report_lang || "en", { name: p?.student_name || "", link: `${SITE}/app/?src=email_unlock` }));
      if (out === "sent") sent++;
    }
    return json({ ok: true, sent });
  }
  return json({ error: "unknown action" }, 400);
});
