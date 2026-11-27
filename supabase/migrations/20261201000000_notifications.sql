-- Phase 3: report emails (weekly Friday 5 pm, optional daily 8 pm, the family's time zone), send log with dedupe,
-- one-click unsubscribe, and the hourly schedule. Adds columns and tables only; existing rows keep their values.
-- Reports start OFF for everyone (owner decision 2026-11-28: turn on at the final release, with the notice email).

alter table public.profiles
  add column if not exists report_email text check (report_email is null or (char_length(report_email) <= 254 and report_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')),
  add column if not exists report_lang text not null default 'en' check (report_lang in ('en','ko','zh')),
  add column if not exists weekly_report boolean not null default false,
  add column if not exists daily_summary boolean not null default false,
  add column if not exists unsub_token uuid not null default gen_random_uuid();
create unique index if not exists profiles_unsub_token on public.profiles (unsub_token);

-- every notification attempt; the unique key is the dedupe: one email per family, kind and period
create table if not exists public.notification_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  channel text not null check (channel in ('email','push')),
  kind text not null check (kind in ('weekly','daily','milestone','reminder','test')),
  period text not null check (char_length(period) <= 40),
  status text not null default 'sending' check (status in ('sending','sent','failed','skipped')),
  provider_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (user_id, channel, kind, period)
);
create index if not exists notification_log_created on public.notification_log (created_at);
alter table public.notification_log enable row level security;
revoke all on public.notification_log from anon, authenticated;   -- written by the Edge Function (service role) only

-- one-click unsubscribe from an email link (no sign-in): token -> turn the report(s) off
create or replace function public.unsubscribe_reports(p_token uuid, p_kind text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare v_lang text;
begin
  if p_kind not in ('weekly','daily','all') then return null; end if;
  update public.profiles
     set weekly_report = case when p_kind in ('weekly','all') then false else weekly_report end,
         daily_summary = case when p_kind in ('daily','all') then false else daily_summary end,
         updated_at = now()
   where unsub_token = p_token
  returning report_lang into v_lang;
  return v_lang;   -- null when the token is unknown
end $$;
revoke all on function public.unsubscribe_reports(uuid, text) from public;
grant execute on function public.unsubscribe_reports(uuid, text) to anon, authenticated;

-- measurement and report logs are kept 1 year (privacy policy); unsubscribe tokens stay valid
create or replace function public.purge_old_records()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.analytics_events where created_at < now() - interval '1 year';
  delete from public.survey_responses where created_at < now() - interval '1 year';
  delete from public.notification_log where created_at < now() - interval '1 year';
$$;
revoke all on function public.purge_old_records() from public, anon, authenticated;

-- schedule: the notify function every hour at :05 (it decides who is due in their own time zone; dedupe makes
-- extra calls harmless), and the 1-year purge every night
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('notify-hourly','purge-nightly');
end $$;
select cron.schedule('notify-hourly', '5 * * * *', $job$
  select net.http_post(
    url := 'https://hlwqsddmuoxmhvhoqrwo.supabase.co/functions/v1/notify',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"run":"scheduled"}'::jsonb,
    timeout_milliseconds := 55000);
$job$);
select cron.schedule('purge-nightly', '17 3 * * *', $job$ select public.purge_old_records(); $job$);

-- owner 2026-11-28: asat@weenu.com is the one address for A's SAT (contact, admin, report sender)
insert into public.admins (email) values ('asat@weenu.com') on conflict do nothing;
