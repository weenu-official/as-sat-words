-- Store apps (owner 2026-12-21: iPhone and Android apps). Additive only (rule 9).
-- 1) Report a nickname in a study group or the weekly league (App Store 1.2 / Google Play UGC policy: users can report
--    and block abusive content). The owner reviews reports in the dashboard; hiding (block) is kept on the device.
-- 2) A record that an account deletion was requested and done (hashed id only, no email).

create table if not exists public.ugc_reports (
  id          bigserial primary key,
  reporter    uuid references auth.users(id) on delete set null,
  target_user uuid references auth.users(id) on delete set null,
  place       text not null check (place in ('league','group')),
  nickname    text not null,
  reason      text not null check (reason in ('name','cheating','other')),
  created_at  timestamptz not null default now(),
  handled_at  timestamptz
);
alter table public.ugc_reports enable row level security;
revoke all on public.ugc_reports from anon, authenticated;

create table if not exists public.account_deletions (
  id         bigserial primary key,
  user_hash  text not null,
  deleted_at timestamptz not null default now()
);
alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from anon, authenticated;

-- report someone the caller can actually see: same league this week, or same study group
create or replace function public.report_nickname(p_place text, p_nick text, p_week date, p_group uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); me league_weeks%rowtype; tgt uuid;
begin
  if uid is null or p_reason not in ('name','cheating','other') then return false; end if;
  if (select count(*) from ugc_reports where reporter = uid and created_at > now() - interval '1 day') >= 20 then return false; end if;
  if p_place = 'league' then
    select * into me from league_weeks where week_start = p_week and user_id = uid;
    if not found then return false; end if;
    select w.user_id into tgt from league_weeks w join league_members m on m.user_id = w.user_id
      where w.week_start = p_week and w.tier = me.tier and w.bucket = me.bucket and m.nickname = p_nick and w.user_id <> uid limit 1;
  elsif p_place = 'group' then
    if not exists (select 1 from group_members where group_id = p_group and user_id = uid) then return false; end if;
    select user_id into tgt from group_members where group_id = p_group and nickname = p_nick and user_id <> uid limit 1;
  else return false; end if;
  if tgt is null then return false; end if;
  insert into ugc_reports (reporter, target_user, place, nickname, reason) values (uid, tgt, p_place, left(p_nick, 16), p_reason);
  return true;
end $$;

revoke all on function public.report_nickname(text,text,date,uuid,text) from public, anon;
grant execute on function public.report_nickname(text,text,date,uuid,text) to authenticated;
