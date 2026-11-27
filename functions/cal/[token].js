// GET /cal/<token>.ics : subscribable daily study reminder (Cloudflare Pages Function).
// The token is a secret per account (profiles.cal_token). The feed holds one repeating event at the reminder time
// chosen in the app, so changing the time in the app updates the calendar on its next refresh.
// The time is "floating" (no time zone): 8 pm means 8 pm wherever the phone is.
const SUPABASE = "https://hlwqsddmuoxmhvhoqrwo.supabase.co";
const KEY = "sb_publishable_uSjRP0MfZAMjJq12fYo_7g_3nVjldnz";   // public key; the database function needs the secret token

export function buildCalendar({ token, time, now = Date.now(), origin = "https://sat.weenu.com" }) {
  const [h, m] = time.split(":");
  const d = new Date(now), p = n => String(n).padStart(2, "0");
  const day = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
  const stamp = d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//A's SAT Words//Daily reminder//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:A's SAT Words", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
    "BEGIN:VEVENT", `UID:daily-${token.slice(0, 8)}@sat.weenu.com`, `DTSTAMP:${stamp}`, `DTSTART:${day}T${h}${m}00`, "DURATION:PT15M",
    "RRULE:FREQ=DAILY", "SUMMARY:A's SAT Words: today's words", `DESCRIPTION:5 minutes counts. ${origin}/app/?src=calendar`,
    `URL:${origin}/app/?src=calendar`, "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Today's words are ready", "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}

export async function onRequestGet({ request, params }) {
  const token = String(params.token || "").replace(/\.ics$/i, "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return new Response("Not found", { status: 404 });
  const r = await fetch(`${SUPABASE}/rest/v1/rpc/calendar_feed`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_token: token }) });
  const rows = r.ok ? await r.json().catch(() => []) : [];
  if (!r.ok) return new Response("Try again later", { status: 503 });
  if (!rows.length) return new Response("Not found", { status: 404 });
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(rows[0].remind_time) ? rows[0].remind_time : "20:00";
  return new Response(buildCalendar({ token, time, origin: new URL(request.url).origin }), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store", "Content-Disposition": 'inline; filename="as-sat-words.ics"' } });
}
