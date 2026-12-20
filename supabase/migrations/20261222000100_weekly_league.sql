-- Weekly league (owner 2026-12-21): students who opt in race others in a league of up to 20, by this week's study time.
-- Tiers 1..5 = Bronze, Silver, Gold, Platinum, Diamond. Each Monday: top 3 of a league (with study time) move up,
-- the bottom 3 of a league of 8 or more, and anyone with no study time last week, move down. Only real students, no bots.
-- Additive only (rule 9). Shared with the league: nickname and this week's study time. Never email, name, answers.

-- nicknames: no email addresses, no phone numbers, no common swear words (groups use the same check)
create or replace function public._nick_ok(k text) returns boolean language sql immutable as $$
  select char_length(k) between 1 and 16
     and k !~ '@' and k !~ '[0-9]{6,}'
     and lower(k) !~ '(fuck|shit|bitch|dick|porn|sex|씨발|시발|병신|좆|개새|섹스|ㅅㅂ|ㅂㅅ)'
$$;

create table if not exists public.league_members (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  nickname  text not null check (char_length(nickname) between 1 and 16),
  agreed_at timestamptz not null default now()      -- agreed to show nickname and weekly study time to the league
);
create table if not exists public.league_weeks (
  week_start date not null,                         -- Monday
  user_id    uuid not null references auth.users(id) on delete cascade,
  tier       smallint not null check (tier between 1 and 5),
  bucket     int not null,                          -- which league of that tier (20 a league)
  week_ms    int not null default 0 check (week_ms between 0 and 604800000),
  primary key (week_start, user_id)
);
create index if not exists league_weeks_board on public.league_weeks (week_start, tier, bucket);
alter table public.league_members enable row level security;
alter table public.league_weeks   enable row level security;
revoke all on public.league_members, public.league_weeks from anon, authenticated;

-- put a member into this week's league (once a week), moving up or down from last week's result
create or replace function public._league_assign(uid uuid, wk date) returns void
language plpgsql security definer set search_path = public as $$
declare pr league_weeks%rowtype; t int := 1; n int; rk int; k int;
begin
  if exists (select 1 from league_weeks where week_start = wk and user_id = uid) then return; end if;
  select * into pr from league_weeks where week_start = wk - 7 and user_id = uid;
  if found then
    t := pr.tier;
    select count(*) into n from league_weeks where week_start = pr.week_start and tier = pr.tier and bucket = pr.bucket;
    select count(*) + 1 into rk from league_weeks where week_start = pr.week_start and tier = pr.tier and bucket = pr.bucket and week_ms > pr.week_ms;
    if pr.week_ms > 0 and rk <= 3 and n >= 2 then t := least(5, t + 1);
    elsif pr.week_ms = 0 or (n >= 8 and rk > n - 3) then t := greatest(1, t - 1);
    end if;
  else
    select tier into t from league_weeks where user_id = uid order by week_start desc limit 1;   -- skipped a week: keep the tier
    t := coalesce(t, 1);
  end if;
  perform pg_advisory_xact_lock(hashtext('league:' || wk::text || ':' || t::text));
  select count(*) into k from league_weeks where week_start = wk and tier = t;
  insert into league_weeks (week_start, user_id, tier, bucket, week_ms)
  values (wk, uid, t, k / 20, coalesce((select week_ms from group_stats where user_id = uid and week_start = wk), 0))
  on conflict do nothing;
end $$;

create or replace function public.join_league(p_nick text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); k text := trim(coalesce(p_nick,''));
begin
  if uid is null then return jsonb_build_object('status','signin'); end if;
  if not _nick_ok(k) then return jsonb_build_object('status','name'); end if;
  insert into league_members (user_id, nickname) values (uid, k)
  on conflict (user_id) do update set nickname = excluded.nickname;
  return jsonb_build_object('status','ok');
end $$;

-- leaving removes the member and every league row, so nobody sees them any more
create or replace function public.leave_league() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  delete from league_weeks where user_id = auth.uid();
  delete from league_members where user_id = auth.uid();
  if not exists (select 1 from group_members where user_id = auth.uid()) then delete from group_stats where user_id = auth.uid(); end if;
  return true;
end $$;

-- my league this week: tier, place, and the other members' nicknames and study time
create or replace function public.league_board(p_week date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); me league_weeks%rowtype; nick text;
begin
  if uid is null then return jsonb_build_object('joined', false); end if;
  select nickname into nick from league_members where user_id = uid;
  if nick is null then return jsonb_build_object('joined', false); end if;
  if p_week is null or extract(isodow from p_week) <> 1 or p_week not between current_date - 8 and current_date + 1 then
    return jsonb_build_object('joined', true, 'error', 'week'); end if;
  perform _league_assign(uid, p_week);
  select * into me from league_weeks where week_start = p_week and user_id = uid;
  return jsonb_build_object('joined', true, 'nick', nick, 'tier', me.tier, 'week_start', p_week,
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('nick', m.nickname, 'me', w.user_id = uid, 'week_ms', w.week_ms)
                     order by w.week_ms desc, m.nickname), '[]'::jsonb)
             from league_weeks w join league_members m on m.user_id = w.user_id
             where w.week_start = p_week and w.tier = me.tier and w.bucket = me.bucket));
end $$;

-- publish_stats (from 20261222000000): also kept for league members, and it updates this week's league row
create or replace function public.publish_stats(p_day date, p_today_ms int, p_week_start date, p_week_ms int, p_streak int, p_learned int) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); lg boolean;
begin
  if uid is null then return false; end if;
  lg := exists (select 1 from league_members where user_id = uid);
  if not lg and not exists (select 1 from group_members where user_id = uid) then return false; end if;
  insert into group_stats (user_id, day, today_ms, week_start, week_ms, streak, learned, updated_at)
  values (uid, p_day, least(greatest(p_today_ms,0),86400000), p_week_start, least(greatest(p_week_ms,0),604800000),
          least(greatest(p_streak,0),10000), least(greatest(p_learned,0),5000), now())
  on conflict (user_id) do update set day = excluded.day, today_ms = excluded.today_ms, week_start = excluded.week_start,
    week_ms = excluded.week_ms, streak = excluded.streak, learned = excluded.learned, updated_at = now();
  if lg and extract(isodow from p_week_start) = 1 and p_week_start between current_date - 8 and current_date + 1 then
    perform _league_assign(uid, p_week_start);
    update league_weeks set week_ms = least(greatest(p_week_ms,0),604800000) where week_start = p_week_start and user_id = uid;
  end if;
  return true;
end $$;

-- groups use the same nickname check
create or replace function public.create_group(p_name text, p_nick text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g uuid; c text; n text := trim(coalesce(p_name,'')); k text := trim(coalesce(p_nick,''));
begin
  if uid is null then return jsonb_build_object('status','signin'); end if;
  if char_length(n) not between 1 and 24 or not _nick_ok(k) or not _nick_ok(left(n,16)) then return jsonb_build_object('status','name'); end if;
  if (select count(*) from group_members where user_id = uid) >= 5 then return jsonb_build_object('status','limit'); end if;
  loop
    c := _group_code();
    begin
      insert into study_groups (name, code, owner_id) values (n, c, uid) returning id into g;
      exit;
    exception when unique_violation then end;
  end loop;
  insert into group_members (group_id, user_id, nickname) values (g, uid, k);
  return jsonb_build_object('status','ok','id',g,'code',c,'name',n);
end $$;
create or replace function public.join_group(p_code text, p_nick text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g study_groups%rowtype; k text := trim(coalesce(p_nick,''));
begin
  if uid is null then return jsonb_build_object('status','signin'); end if;
  if not _nick_ok(k) then return jsonb_build_object('status','name'); end if;
  select * into g from study_groups where code = upper(trim(coalesce(p_code,'')));
  if not found then return jsonb_build_object('status','unknown'); end if;
  if exists (select 1 from group_members where group_id = g.id and user_id = uid) then
    return jsonb_build_object('status','already','id',g.id,'name',g.name,'code',g.code); end if;
  if (select count(*) from group_members where user_id = uid) >= 5 then return jsonb_build_object('status','limit'); end if;
  if (select count(*) from group_members where group_id = g.id) >= 30 then return jsonb_build_object('status','full'); end if;
  insert into group_members (group_id, user_id, nickname) values (g.id, uid, k);
  return jsonb_build_object('status','ok','id',g.id,'name',g.name,'code',g.code);
end $$;
create or replace function public.set_group_nick(p_group uuid, p_nick text) returns boolean
language plpgsql security definer set search_path = public as $$
declare k text := trim(coalesce(p_nick,''));
begin
  if not _nick_ok(k) then return false; end if;
  update group_members set nickname = k where group_id = p_group and user_id = auth.uid();
  return found;
end $$;

revoke all on function public._nick_ok(text), public._league_assign(uuid,date) from public, anon, authenticated;
revoke all on function public.join_league(text), public.leave_league(), public.league_board(date) from public, anon;
grant execute on function public.join_league(text), public.leave_league(), public.league_board(date) to authenticated;
