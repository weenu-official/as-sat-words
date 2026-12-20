-- Study groups (owner 2026-12-21): friends see each other's progress, rank by this week's study time, cheer each other.
-- Additive only (rule 9). Existing rows keep every value. Nothing is shared until a member joins a group and agrees.
-- Shared with the group: nickname, studied today and minutes today, this week's minutes, streak, words learned, cheers.
-- Never shared: email, real name, answers, missed words, accuracy.

create table if not exists public.study_groups (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 24),
  code       text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  owner_id   uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.group_members (
  id         bigserial primary key,                          -- what other members see instead of the account id
  group_id   uuid not null references public.study_groups(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  nickname   text not null check (char_length(nickname) between 1 and 16),
  agreed_at  timestamptz not null default now(),            -- agreed to share the items above with this group
  joined_at  timestamptz not null default now(),
  unique (group_id, user_id)
);
create index if not exists group_members_user on public.group_members (user_id);
-- the numbers the app publishes for its own account (only while it is in a group)
create table if not exists public.group_stats (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  day        date not null,          -- the student's local day these numbers are for
  today_ms   int  not null default 0 check (today_ms between 0 and 86400000),
  week_start date not null,          -- Monday of that week
  week_ms    int  not null default 0 check (week_ms between 0 and 604800000),
  streak     int  not null default 0 check (streak between 0 and 10000),
  learned    int  not null default 0 check (learned between 0 and 5000),
  updated_at timestamptz not null default now()
);
create table if not exists public.group_cheers (
  group_id  uuid not null references public.study_groups(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_member bigint not null references public.group_members(id) on delete cascade,
  day       date not null default (now() at time zone 'utc')::date,
  primary key (from_user, to_member, day)
);
alter table public.study_groups  enable row level security;
alter table public.group_members enable row level security;
alter table public.group_stats   enable row level security;
alter table public.group_cheers  enable row level security;
revoke all on public.study_groups, public.group_members, public.group_stats, public.group_cheers from anon, authenticated;

create or replace function public._group_code() returns text language plpgsql as $$
declare c text := ''; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin for i in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1); end loop; return c; end $$;

-- make a group and join it (a member can be in up to 5 groups)
create or replace function public.create_group(p_name text, p_nick text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g uuid; c text; n text := trim(coalesce(p_name,'')); k text := trim(coalesce(p_nick,''));
begin
  if uid is null then return jsonb_build_object('status','signin'); end if;
  if char_length(n) not between 1 and 24 or char_length(k) not between 1 and 16 then return jsonb_build_object('status','name'); end if;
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

-- join with a group code (up to 30 members a group)
create or replace function public.join_group(p_code text, p_nick text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g study_groups%rowtype; k text := trim(coalesce(p_nick,''));
begin
  if uid is null then return jsonb_build_object('status','signin'); end if;
  if char_length(k) not between 1 and 16 then return jsonb_build_object('status','name'); end if;
  select * into g from study_groups where code = upper(trim(coalesce(p_code,'')));
  if not found then return jsonb_build_object('status','unknown'); end if;
  if exists (select 1 from group_members where group_id = g.id and user_id = uid) then
    return jsonb_build_object('status','already','id',g.id,'name',g.name,'code',g.code); end if;
  if (select count(*) from group_members where user_id = uid) >= 5 then return jsonb_build_object('status','limit'); end if;
  if (select count(*) from group_members where group_id = g.id) >= 30 then return jsonb_build_object('status','full'); end if;
  insert into group_members (group_id, user_id, nickname) values (g.id, uid, k);
  return jsonb_build_object('status','ok','id',g.id,'name',g.name,'code',g.code);
end $$;

-- look up a group's name before joining (so the join screen can say which group)
create or replace function public.group_name(p_code text) returns text
language sql stable security definer set search_path = public as $$
  select name from study_groups where code = upper(trim(coalesce(p_code,'')))
$$;

create or replace function public.leave_group(p_group uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  delete from group_members where group_id = p_group and user_id = auth.uid();
  if not exists (select 1 from group_members where user_id = auth.uid()) then delete from group_stats where user_id = auth.uid(); end if;
  return true;
end $$;

create or replace function public.set_group_nick(p_group uuid, p_nick text) returns boolean
language plpgsql security definer set search_path = public as $$
declare k text := trim(coalesce(p_nick,''));
begin
  if char_length(k) not between 1 and 16 then return false; end if;
  update group_members set nickname = k where group_id = p_group and user_id = auth.uid();
  return found;
end $$;

create or replace function public.my_groups() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'code',g.code,'nick',m.nickname,
           'members',(select count(*) from group_members x where x.group_id = g.id)) order by m.joined_at), '[]'::jsonb)
  from group_members m join study_groups g on g.id = m.group_id where m.user_id = auth.uid()
$$;

-- publish my own numbers (only stored while I'm in at least one group)
create or replace function public.publish_stats(p_day date, p_today_ms int, p_week_start date, p_week_ms int, p_streak int, p_learned int) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from group_members where user_id = uid) then return false; end if;
  insert into group_stats (user_id, day, today_ms, week_start, week_ms, streak, learned, updated_at)
  values (uid, p_day, least(greatest(p_today_ms,0),86400000), p_week_start, least(greatest(p_week_ms,0),604800000),
          least(greatest(p_streak,0),10000), least(greatest(p_learned,0),5000), now())
  on conflict (user_id) do update set day = excluded.day, today_ms = excluded.today_ms, week_start = excluded.week_start,
    week_ms = excluded.week_ms, streak = excluded.streak, learned = excluded.learned, updated_at = now();
  return true;
end $$;

-- the board: members of a group I belong to, with numbers that are still current in each member's own time zone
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
    'streak',   case when r.day >= r.local_today - 2 then r.streak else 0 end,
    'learned',  coalesce(r.learned, 0),
    'cheers',   (select count(*) from group_cheers c where c.to_member = r.id and c.day = (now() at time zone 'utc')::date),
    'cheered',  exists (select 1 from group_cheers c where c.to_member = r.id and c.from_user = auth.uid() and c.day = (now() at time zone 'utc')::date)
  )), '[]'::jsonb) from rows r
$$;

-- one cheer a day from me to each member of a group I'm in
create or replace function public.cheer_member(p_member bigint) returns text
language plpgsql security definer set search_path = public as $$
declare g uuid; target uuid;
begin
  select group_id, user_id into g, target from group_members where id = p_member;
  if g is null or not exists (select 1 from group_members where group_id = g and user_id = auth.uid()) then return 'unknown'; end if;
  if target = auth.uid() then return 'self'; end if;
  insert into group_cheers (group_id, from_user, to_member) values (g, auth.uid(), p_member) on conflict do nothing;
  return case when found then 'ok' else 'already' end;
end $$;

revoke all on function public._group_code() from public, anon, authenticated;
revoke all on function public.create_group(text,text), public.join_group(text,text), public.group_name(text), public.leave_group(uuid),
  public.set_group_nick(uuid,text), public.my_groups(), public.publish_stats(date,int,date,int,int,int), public.group_board(uuid),
  public.cheer_member(bigint) from public, anon;
grant execute on function public.create_group(text,text), public.join_group(text,text), public.group_name(text), public.leave_group(uuid),
  public.set_group_nick(uuid,text), public.my_groups(), public.publish_stats(date,int,date,int,int,int), public.group_board(uuid),
  public.cheer_member(bigint) to authenticated;
