-- Phase 3 (part 2): daily reminder time shared by the calendar feed and web push, push subscriptions,
-- calendar feed lookup, per-channel numbers for the admin dashboard. New columns and tables only.

alter table public.profiles
  add column if not exists remind_time text not null default '20:00' check (remind_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column if not exists push_reminder boolean not null default true,
  add column if not exists cal_token uuid not null default gen_random_uuid();
create unique index if not exists profiles_cal_token on public.profiles (cal_token);

-- one row per browser/device that allowed notifications
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1000 and endpoint like 'https://%'),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  user_agent text check (user_agent is null or char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push own select" on public.push_subscriptions;
drop policy if exists "push own insert" on public.push_subscriptions;
drop policy if exists "push own update" on public.push_subscriptions;
drop policy if exists "push own delete" on public.push_subscriptions;
create policy "push own select" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy "push own insert" on public.push_subscriptions for insert to authenticated with check (user_id = auth.uid());
create policy "push own update" on public.push_subscriptions for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "push own delete" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- calendar feed: the secret token in the subscription URL -> reminder time (no sign-in; nothing personal returned)
create or replace function public.calendar_feed(p_token uuid)
returns table (remind_time text)
language sql
stable
security definer
set search_path = public
as $$ select p.remind_time from public.profiles p where p.cal_token = p_token $$;
revoke all on function public.calendar_feed(uuid) from public;
grant execute on function public.calendar_feed(uuid) to anon, authenticated;

-- run the notify function every 15 minutes so reminders land close to the chosen minute
-- (reports keep their own windows; the dedupe key makes extra runs harmless)
do $$ begin perform cron.unschedule(jobid) from cron.job where jobname = 'notify-hourly'; end $$;
select cron.schedule('notify-hourly', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://hlwqsddmuoxmhvhoqrwo.supabase.co/functions/v1/notify',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"run":"scheduled"}'::jsonb,
    timeout_milliseconds := 55000);
$job$);

-- admin dashboard: what each channel sent, and how many visits came from it (src=... on the link)
create or replace function public.admin_channels(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if v_email = '' or not exists (select 1 from public.admins a where lower(a.email) = v_email) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sent', (select coalesce(jsonb_agg(jsonb_build_object('channel', channel, 'kind', kind, 'status', status, 'count', n) order by channel, kind, status), '[]'::jsonb)
             from (select channel, kind, status, count(*) n from public.notification_log where created_at >= v_since group by 1, 2, 3) t),
    'opened', (select coalesce(jsonb_agg(jsonb_build_object('src', src, 'opens', n, 'devices', d, 'studied', s) order by n desc), '[]'::jsonb)
               from (select o.props->>'src' as src, count(*) n, count(distinct o.device_id) d,
                       count(distinct o.device_id) filter (where exists (
                         select 1 from public.analytics_events s where s.device_id = o.device_id and s.name = 'session_start'
                           and s.at between o.at and o.at + interval '2 hours')) s
                     from public.analytics_events o
                     where o.name = 'app_open' and o.at >= v_since and coalesce(o.props->>'src', '') <> ''
                     group by 1) t),
    'push_devices', (select count(*) from public.push_subscriptions),
    'reports_on', (select jsonb_build_object('weekly', count(*) filter (where weekly_report), 'daily', count(*) filter (where daily_summary)) from public.profiles)
  );
end $$;
revoke all on function public.admin_channels(int) from public, anon;
grant execute on function public.admin_channels(int) to authenticated;
