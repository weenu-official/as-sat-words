-- Cheer stickers (design v11, owner 2026-12-29): "Cheer Jun on" opens a picker with three stickers that always carry text.
--   nice   = "Nice work"   (high five)
--   streak = "Keep the streak" (flame)
--   got    = "You got this"    (star)
-- The friend sees "Mia cheered you on · Keep the streak". No chat and no typed text: only these three kinds.
-- Additive only: one new column with a default (old rows read as "nice"), two new functions.
-- cheer_member(bigint) stays as it is, so app versions that do not know the kinds keep working.

alter table public.group_cheers add column if not exists kind text not null default 'nice';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'group_cheers_kind_check') then
    alter table public.group_cheers add constraint group_cheers_kind_check check (kind in ('nice','streak','got'));
  end if;
end $$;

-- send a cheer with a sticker kind; same rules as cheer_member (same group, not yourself, once a day per friend)
create or replace function public.cheer_member_kind(p_member bigint, p_kind text) returns text
language plpgsql security definer set search_path = public as $$
declare g uuid; target uuid; k text := coalesce(p_kind, 'nice');
begin
  if k not in ('nice','streak','got') then return 'bad_kind'; end if;
  select group_id, user_id into g, target from group_members where id = p_member;
  if g is null or not exists (select 1 from group_members where group_id = g and user_id = auth.uid()) then return 'unknown'; end if;
  if target = auth.uid() then return 'self'; end if;
  insert into group_cheers (group_id, from_user, to_member, kind) values (g, auth.uid(), p_member, k) on conflict do nothing;
  return case when found then 'ok' else 'already' end;
end $$;

-- the cheers I got today in one group: the sender's nickname in that group and the sticker kind (nothing else)
create or replace function public.my_cheers(p_group uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('nick', f.nickname, 'kind', c.kind) order by f.nickname), '[]'::jsonb)
  from group_members me
  join group_cheers c on c.to_member = me.id and c.day = (now() at time zone 'utc')::date
  join group_members f on f.group_id = c.group_id and f.user_id = c.from_user
  where me.group_id = p_group and me.user_id = auth.uid();
$$;

revoke all on function public.cheer_member_kind(bigint, text), public.my_cheers(uuid) from public, anon;
grant execute on function public.cheer_member_kind(bigint, text), public.my_cheers(uuid) to authenticated;
