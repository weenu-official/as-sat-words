-- Promotional free access (owner 2026-12-21): the company invites students and parents to use the program without paying.
-- Additive only (rule 9). Existing rows keep every value.
--
-- How the owner makes a code (Supabase dashboard > SQL Editor):
--   insert into public.promo_codes (code, kind, days, max_uses, note)
--   values ('WINTER-FRIENDS', 'program', 365, 20, 'winter pilot invites');
-- Then share https://sat.weenu.com/app/?gift=WINTER-FRIENDS
--   kind 'program' = the 650 words, 'bundle' = all 1,100 words. days = access length. max_uses = how many accounts.

create table if not exists public.promo_codes (
  code        text primary key check (code ~ '^[A-Z0-9-]{6,32}$'),
  kind        text not null check (kind in ('program','bundle')),
  days        int  not null default 365 check (days between 1 and 1095),
  max_uses    int  not null default 1 check (max_uses >= 1),
  used        int  not null default 0,
  valid_until timestamptz,                       -- null = no deadline to redeem
  note        text,
  created_at  timestamptz not null default now()
);
-- one free-access code per account, ever; also the record of what each code gave
create table if not exists public.promo_redemptions (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  code           text not null references public.promo_codes(code),
  kind           text not null,
  days           int  not null,
  expires_before timestamptz,
  expires_after  timestamptz not null,
  redeemed_at    timestamptz not null default now()
);
-- wrong guesses, so codes cannot be found by trying many
create table if not exists public.promo_attempts (
  id      bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists promo_attempts_user_at on public.promo_attempts (user_id, at);
alter table public.promo_codes       enable row level security;
alter table public.promo_redemptions enable row level security;
alter table public.promo_attempts    enable row level security;
revoke all on public.promo_codes, public.promo_redemptions, public.promo_attempts from anon, authenticated;

-- Redeem a code for the signed-in account. Same access rule as a purchase (paddle-webhook grant()):
-- active access gets the days added to its end; otherwise access starts today. 'bundle' also opens Advanced 450.
-- Returns {status: ok|already|unknown|expired|full|wait|signin, kind?, expires_at?}
create or replace function public.redeem_promo(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c text := upper(trim(coalesce(p_code, ''))); pc promo_codes%rowtype; e entitlements%rowtype;
        active boolean; new_exp timestamptz; ps timestamptz; adv timestamptz; prev timestamptz;
begin
  if uid is null then return jsonb_build_object('status', 'signin'); end if;
  if exists (select 1 from promo_redemptions where user_id = uid) then
    return jsonb_build_object('status', 'already');
  end if;
  if (select count(*) from promo_attempts where user_id = uid and at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('status', 'wait');
  end if;
  select * into pc from promo_codes where code = c for update;
  if not found then
    insert into promo_attempts (user_id) values (uid);
    return jsonb_build_object('status', 'unknown');
  end if;
  if pc.valid_until is not null and pc.valid_until < now() then return jsonb_build_object('status', 'expired'); end if;
  if pc.used >= pc.max_uses then return jsonb_build_object('status', 'full'); end if;

  select * into e from entitlements where user_id = uid for update;
  prev := e.expires_at;
  active := prev is not null and prev > now();
  new_exp := (case when active then prev else now() end) + make_interval(days => pc.days);
  ps  := case when active and e.program_start is not null then e.program_start else now() end;
  adv := case when active then e.advanced_start else null end;
  if pc.kind = 'bundle' then adv := coalesce(adv, now()); end if;

  insert into entitlements (user_id, program_start, expires_at, advanced_start, updated_at)
  values (uid, ps, new_exp, adv, now())
  on conflict (user_id) do update
    set program_start = excluded.program_start, expires_at = excluded.expires_at,
        advanced_start = excluded.advanced_start, updated_at = now();
  update promo_codes set used = used + 1 where code = c;
  insert into promo_redemptions (user_id, code, kind, days, expires_before, expires_after)
  values (uid, c, pc.kind, pc.days, prev, new_exp);
  return jsonb_build_object('status', 'ok', 'kind', pc.kind, 'expires_at', new_exp);
end $$;

revoke all on function public.redeem_promo(text) from public, anon;
grant execute on function public.redeem_promo(text) to authenticated;
