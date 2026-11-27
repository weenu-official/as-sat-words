-- Phase 2: product measurement, one-question survey, admin-only aggregates.
-- Adds new tables only; no existing row is changed. Personal data is kept out on purpose:
-- no email, no IP, nothing the user typed except the optional survey comment.

-- 1. measurement events: anyone may insert (before sign-in too), nobody can read from the app
create table if not exists public.analytics_events (
  id bigint generated always as identity primary key,
  device_id text not null check (char_length(device_id) between 8 and 64),
  user_id uuid references auth.users (id) on delete set null,
  name text not null check (name in (
    'landing_view','landing_cta','app_open','login_view','email_sent','code_verified','home_view',
    'session_start','first_card','first_correct','session_end','screen_time','rage_tap','fast_switch',
    'back_nav','error_view','survey_shown','survey_skip','survey_answer')),
  screen text check (screen is null or char_length(screen) <= 40),
  props jsonb not null default '{}'::jsonb check (jsonb_typeof(props) = 'object' and pg_column_size(props) <= 2000),
  at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists analytics_events_name_at on public.analytics_events (name, at);
create index if not exists analytics_events_device on public.analytics_events (device_id, at);

alter table public.analytics_events enable row level security;
drop policy if exists "analytics insert" on public.analytics_events;
create policy "analytics insert" on public.analytics_events for insert to anon, authenticated
  with check ((user_id is null or user_id = auth.uid())
              and at > now() - interval '30 days' and at < now() + interval '1 day');
revoke all on public.analytics_events from anon, authenticated;
grant insert on public.analytics_events to anon, authenticated;

-- 2. one-question survey ("What was hardest?"): insert only; the app never reads answers back
create table if not exists public.survey_responses (
  id bigint generated always as identity primary key,
  device_id text not null check (char_length(device_id) between 8 and 64),
  user_id uuid references auth.users (id) on delete set null,
  trigger text not null check (trigger in ('returning','no_first_correct')),
  choice smallint check (choice between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 500),
  created_at timestamptz not null default now()
);
alter table public.survey_responses enable row level security;
drop policy if exists "survey insert" on public.survey_responses;
create policy "survey insert" on public.survey_responses for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
revoke all on public.survey_responses from anon, authenticated;
grant insert on public.survey_responses to anon, authenticated;

-- the survey is shown once per account
alter table public.profiles add column if not exists survey_at timestamptz;

-- 3. who may open /admin/
create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
insert into public.admins (email) values ('okmihoagain@gmail.com') on conflict do nothing;

-- 4. aggregates for the admin dashboard. Never returns ids or per-person rows (survey comments aside).
create or replace function public.admin_metrics(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
  v jsonb;
begin
  if v_email = '' or not exists (select 1 from public.admins a where lower(a.email) = v_email) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  with ev as (select * from public.analytics_events where at >= v_since),
  steps(ord, name) as (values (1,'landing_view'),(2,'app_open'),(3,'email_sent'),(4,'code_verified'),
                              (5,'home_view'),(6,'first_card'),(7,'first_correct')),
  reach as (select device_id, max(s.ord) as last_step from ev join steps s using (name) group by device_id)
  select jsonb_build_object(
    'since', v_since,
    'days', greatest(1, least(coalesce(p_days, 30), 365)),
    'devices', (select count(distinct device_id) from ev),
    'accounts', (select count(distinct user_id) from ev where user_id is not null),
    'funnel', (select coalesce(jsonb_agg(jsonb_build_object('step', s.name, 'devices',
                 (select count(distinct device_id) from ev where ev.name = s.name)) order by s.ord), '[]'::jsonb) from steps s),
    'stopped_at', (select coalesce(jsonb_agg(jsonb_build_object('step', s.name, 'devices', c.n) order by s.ord), '[]'::jsonb)
                   from (select last_step, count(*) as n from reach group by last_step) c join steps s on s.ord = c.last_step),
    'first_study', (select jsonb_build_object(
                     'n', count(*),
                     'median_ms', percentile_cont(0.5) within group (order by (props->>'ms')::numeric),
                     'p75_ms', percentile_cont(0.75) within group (order by (props->>'ms')::numeric),
                     'median_taps', percentile_cont(0.5) within group (order by (props->>'taps')::numeric))
                   from ev where name = 'first_correct'),
    'screens', (select coalesce(jsonb_agg(x order by (x->>'total_ms')::numeric desc), '[]'::jsonb) from (
                  select jsonb_build_object('screen', screen, 'views', count(*),
                    'median_ms', percentile_cont(0.5) within group (order by (props->>'ms')::numeric),
                    'total_ms', sum((props->>'ms')::numeric)) as x
                  from ev where name = 'screen_time' and screen is not null group by screen) t),
    'confusion', (select coalesce(jsonb_agg(x order by (x->>'count')::int desc), '[]'::jsonb) from (
                  select jsonb_build_object('signal', name, 'screen', coalesce(screen, '-'), 'count', count(*),
                    'devices', count(distinct device_id)) as x
                  from ev where name in ('rage_tap','fast_switch','back_nav','error_view') group by name, screen) t),
    'sessions', (select jsonb_build_object('count', count(*), 'accounts', count(distinct user_id),
                   'median_min', round((percentile_cont(0.5) within group (order by (props->>'ms')::numeric) / 60000)::numeric, 1),
                   'total_min', round((coalesce(sum((props->>'ms')::numeric), 0) / 60000)::numeric))
                 from ev where name = 'session_end'),
    'daily', (select coalesce(jsonb_agg(x order by x->>'day'), '[]'::jsonb) from (
                select jsonb_build_object('day', d.day,
                  'devices', count(distinct d.device_id) filter (where d.name = 'app_open'),
                  'studying', count(distinct d.user_id) filter (where d.name = 'session_start')) as x
                from (select to_char(at at time zone 'America/New_York', 'YYYY-MM-DD') as day, device_id, user_id, name from ev) d
                group by d.day) t),
    'survey', (select jsonb_build_object(
                 'shown', (select count(*) from ev where name = 'survey_shown'),
                 'choices', (select coalesce(jsonb_agg(jsonb_build_object('choice', choice, 'count', n) order by choice), '[]'::jsonb)
                             from (select choice, count(*) n from public.survey_responses where created_at >= v_since and choice is not null group by choice) c),
                 'by_trigger', (select coalesce(jsonb_object_agg(trigger, n), '{}'::jsonb)
                                from (select trigger, count(*) n from public.survey_responses where created_at >= v_since group by trigger) c),
                 'comments', (select coalesce(jsonb_agg(jsonb_build_object('at', created_at, 'choice', choice, 'trigger', trigger, 'text', comment) order by created_at desc), '[]'::jsonb)
                              from (select * from public.survey_responses where created_at >= v_since and comment is not null and comment <> ''
                                    order by created_at desc limit 50) c)))
  ) into v;
  return v;
end $$;

revoke all on function public.admin_metrics(int) from public, anon;
grant execute on function public.admin_metrics(int) to authenticated;
