-- Design v11 (owner 2026-12-29): the team card shows who studied on each weekday (M T W T F),
-- and the parent view can send the student one of three cheer stickers (Proud of you / Great week / High five).
-- Additive only: new columns with defaults, one new table, new functions; group_board and my_cheers gain keys
-- (old app versions ignore them). Nothing is deleted or rewritten.

-- 1) weekday checks: bit k (0 = Monday ... 6 = Sunday) is set when the student studied that day of week_start's week
alter table public.group_stats add column if not exists week_days smallint not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'group_stats_week_days_check') then
    alter table public.group_stats add constraint group_stats_week_days_check check (week_days between 0 and 127);
  end if;
end $$;

-- the app calls this right after publish_stats; it only touches the caller's own row for the same week
create or replace function public.publish_week_days(p_week_start date, p_days int) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update group_stats set week_days = least(greatest(coalesce(p_days,0),0),127)
   where user_id = auth.uid() and week_start = p_week_start;
  return found;
end $$;

-- the board, as before, plus week_days (0 when the stored week is not the member's current week)
create or replace function public.group_board(p_group uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select 1 from group_members where group_id = p_group and user_id = auth.uid()),
  rows as (
    select m.id, m.nickname, m.user_id = auth.uid() as me, s.*,
           (now() at time zone coalesce(nullif(p.timezone,''),'UTC'))::date as local_today
    from group_members m
    left join group_stats s on s.user_id = m.user_id
    left join profiles p on p.user_id = m.user_id
    where m.group_id = p_group and exists (select 1 from me))
  select coalesce(jsonb_agg(jsonb_build_object(
    'member', r.id, 'nick', r.nickname, 'me', r.me,
    'today_ms', case when r.day = r.local_today then r.today_ms else 0 end,
    'week_ms',  case when r.week_start = r.local_today - ((extract(isodow from r.local_today)::int + 6) % 7) then r.week_ms else 0 end,
    'week_days',case when r.week_start = r.local_today - ((extract(isodow from r.local_today)::int + 6) % 7) then coalesce(r.week_days,0) else 0 end,
    'streak',   case when r.day >= r.local_today - 2 then r.streak else 0 end,
    'learned',  coalesce(r.learned, 0),
    'cheers',   (select count(*) from group_cheers c where c.to_member = r.id and c.day = (now() at time zone 'utc')::date),
    'cheered',  exists (select 1 from group_cheers c where c.to_member = r.id and c.from_user = auth.uid() and c.day = (now() at time zone 'utc')::date)
  )), '[]'::jsonb) from rows r
$$;

-- 2) when a friend's cheer was sent, so Today can show the time (old rows get the time of this migration)
alter table public.group_cheers add column if not exists sent_at timestamptz not null default now();

create or replace function public.my_cheers(p_group uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('nick', f.nickname, 'kind', c.kind, 'at', c.sent_at) order by c.sent_at desc), '[]'::jsonb)
  from group_members me
  join group_cheers c on c.to_member = me.id and c.day = (now() at time zone 'utc')::date
  join group_members f on f.group_id = c.group_id and f.user_id = c.from_user
  where me.group_id = p_group and me.user_id = auth.uid();
$$;

-- 3) parent cheers. The parent view lives in the student's own account (behind the parent PIN),
-- so a parent cheer is stored on the student's account: one of three stickers, signed Mom / Dad / Family,
-- each sticker at most once a day. No free text.
create table if not exists public.parent_cheers (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null default (now() at time zone 'utc')::date,
  kind    text not null check (kind in ('proud','week','five')),
  sender  text not null check (sender in ('Mom','Dad','Family')),
  sent_at timestamptz not null default now(),
  primary key (user_id, day, kind)
);
alter table public.parent_cheers enable row level security;
revoke all on public.parent_cheers from anon, authenticated;

create or replace function public.send_parent_cheer(p_kind text, p_sender text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return 'unknown'; end if;
  if p_kind not in ('proud','week','five') or p_sender not in ('Mom','Dad','Family') then return 'bad'; end if;
  insert into parent_cheers (user_id, kind, sender) values (auth.uid(), p_kind, p_sender) on conflict do nothing;
  return case when found then 'ok' else 'already' end;
end $$;

-- today's parent cheers on my own account
create or replace function public.my_parent_cheers() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'sender', sender, 'at', sent_at) order by sent_at desc), '[]'::jsonb)
  from parent_cheers where user_id = auth.uid() and day = (now() at time zone 'utc')::date;
$$;

revoke all on function public.publish_week_days(date,int), public.send_parent_cheer(text,text), public.my_parent_cheers() from public, anon;
grant execute on function public.publish_week_days(date,int), public.send_parent_cheer(text,text), public.my_parent_cheers() to authenticated;
