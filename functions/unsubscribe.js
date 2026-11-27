// /unsubscribe?t=<token>&k=weekly|daily|all  (Cloudflare Pages Function)
// GET shows a one-button page (link scanners in mail apps must not unsubscribe anyone by just opening the link).
// POST turns the report off: from that button, or from the mail app's one-click unsubscribe (RFC 8058).
const SUPABASE = "https://hlwqsddmuoxmhvhoqrwo.supabase.co";
const KEY = "sb_publishable_uSjRP0MfZAMjJq12fYo_7g_3nVjldnz";   // public key; the database function only accepts a valid token
const TXT = {
  en: { title: "Report emails", ask: { weekly: "Stop the weekly report?", daily: "Stop the daily summary?", all: "Stop all report emails?" }, btn: "Unsubscribe",
        done: "Done. You won't get these emails anymore. You can turn them back on in the app: Settings › Parent view.", bad: "This link is not valid anymore.", back: "Open A's SAT Words" },
  ko: { title: "리포트 메일", ask: { weekly: "주간 리포트를 그만 받으시겠습니까?", daily: "일일 요약을 그만 받으시겠습니까?", all: "리포트 메일을 모두 그만 받으시겠습니까?" }, btn: "수신 거부",
        done: "처리되었습니다. 앞으로 이 메일을 보내지 않습니다. 앱의 설정 › 부모 화면에서 다시 켤 수 있습니다.", bad: "더 이상 사용할 수 없는 링크입니다.", back: "A's SAT Words 열기" },
  zh: { title: "报告邮件", ask: { weekly: "停止接收每周报告？", daily: "停止接收每日摘要？", all: "停止接收所有报告邮件？" }, btn: "退订",
        done: "已完成。您将不再收到这些邮件。可在应用的 设置 › 家长页面 中重新开启。", bad: "此链接已失效。", back: "打开 A's SAT Words" },
};
const okToken = t => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t || "");
const okKind = k => ["weekly", "daily", "all"].includes(k);
const pick = req => { const l = (req.headers.get("Accept-Language") || "").toLowerCase(); return l.startsWith("ko") ? "ko" : l.startsWith("zh") ? "zh" : "en"; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function page(lang, body) {
  const L = TXT[lang] || TXT.en;
  return new Response(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(L.title)} · A's SAT Words</title><style>body{margin:0;background:#FBF5EA;color:#1B2556;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:460px;margin:60px auto;padding:0 20px}h1{font-size:22px}button,a.b{display:inline-block;border:0;border-radius:12px;background:#1B2556;color:#fff;font:700 16px system-ui,sans-serif;padding:14px 20px;min-height:48px;cursor:pointer;text-decoration:none}</style></head>
<body><main><p style="font-weight:700;color:#5F6478;margin:0">A's SAT Words</p>${body}</main></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
export function onRequestGet({ request }) {
  const u = new URL(request.url), t = u.searchParams.get("t"), k = u.searchParams.get("k") || "all", lang = pick(request), L = TXT[lang];
  if (!okToken(t) || !okKind(k)) return page(lang, `<h1>${esc(L.bad)}</h1>`);
  return page(lang, `<h1>${esc(L.ask[k])}</h1><form method="post" action="/unsubscribe?t=${esc(t)}&k=${esc(k)}&from=page"><button type="submit">${esc(L.btn)}</button></form>`);
}
export async function onRequestPost({ request }) {
  const u = new URL(request.url), t = u.searchParams.get("t"), k = u.searchParams.get("k") || "all";
  if (!okToken(t) || !okKind(k)) return new Response("Bad request", { status: 400 });
  const r = await fetch(`${SUPABASE}/rest/v1/rpc/unsubscribe_reports`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_token: t, p_kind: k }) });
  const saved = r.ok ? await r.json().catch(() => null) : null;   // the parent's report language, or null for an unknown token
  if (u.searchParams.get("from") !== "page") return new Response(r.ok ? "ok" : "error", { status: r.ok ? 200 : 502 });   // one-click from the mail app
  const lang = TXT[saved] ? saved : pick(request), L = TXT[lang];
  return page(lang, r.ok && saved ? `<h1>${esc(L.done)}</h1><p><a class="b" href="/app/">${esc(L.back)}</a></p>` : `<h1>${esc(L.bad)}</h1>`);
}
