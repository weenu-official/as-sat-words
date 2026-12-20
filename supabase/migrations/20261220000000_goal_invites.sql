-- Renewal (2026-12-20): goal date, student self sign-up (14+), friend invites. Additive only (rule 9).
-- Existing rows keep every value; new columns start empty.

-- 1) goal date and who signed up (a student aged 14 or older, or a parent), with when the age was confirmed
alter table public.profiles
  add column if not exists target_date date,
  add column if not exists signup_role text check (signup_role in ('student','parent')),
  add column if not exists age_confirmed_at timestamptz;

-- 2) invite codes: one per account, made on first use. Clients cannot read or write these tables directly;
--    the functions below are the only way in, so nobody can see who else joined or claim someone else's invite.
create table if not exists public.invite_codes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  created_at timestamptz not null default now()
);
create table if not exists public.referrals (
  invitee_id uuid primary key references auth.users(id) on delete cascade,   -- one inviter per account, ever
  inviter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (invitee_id <> inviter_id)
);
create index if not exists referrals_inviter on public.referrals (inviter_id);
alter table public.invite_codes enable row level security;
alter table public.referrals    enable row level security;
revoke all on public.invite_codes, public.referrals from anon, authenticated;

-- my code (made the first time it is asked for)
create or replace function public.my_invite_code() returns text
language plpgsql security definer set search_path = public as $$
declare c text; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if auth.uid() is null then return null; end if;
  select code into c from invite_codes where user_id = auth.uid();
  if c is not null then return c; end if;
  loop
    c := '';
    for i in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1); end loop;
    begin
      insert into invite_codes (user_id, code) values (auth.uid(), c);
      return c;
    exception when unique_violation then
      select code into c from invite_codes where user_id = auth.uid();   -- another tab won the race
      if c is not null then return c; end if;                           -- otherwise the code was taken: try again
    end;
  end loop;
end $$;

-- join through a friend's code: only a new account (made in the last 7 days), only once, never your own code.
-- Returns 'ok', 'already', 'self', 'old' or 'unknown'. Badges only: no access time or money depends on it.
create or replace function public.claim_invite(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare inv uuid; made timestamptz;
begin
  if auth.uid() is null then return 'unknown'; end if;
  if exists (select 1 from referrals where invitee_id = auth.uid()) then return 'already'; end if;
  select user_id into inv from invite_codes where code = upper(trim(p_code));
  if inv is null then return 'unknown'; end if;
  if inv = auth.uid() then return 'self'; end if;
  select created_at into made from auth.users where id = auth.uid();
  if made < now() - interval '7 days' then return 'old'; end if;
  insert into referrals (invitee_id, inviter_id) values (auth.uid(), inv) on conflict do nothing;
  return 'ok';
end $$;

-- my invite numbers: friends who joined with my code, and whether I joined through someone's
create or replace function public.my_invites() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'friends', (select count(*) from referrals where inviter_id = auth.uid()),
    'joined',  exists (select 1 from referrals where invitee_id = auth.uid()))
$$;

revoke all on function public.my_invite_code(), public.claim_invite(text), public.my_invites() from public, anon;
grant execute on function public.my_invite_code(), public.claim_invite(text), public.my_invites() to authenticated;
