-- Applied to production 2026-12-29 (owner approved). The app features stay off until the app deploy; terms/privacy notice 7 days before launch.
-- Guardian accounts (owner 2026-12-29, mockup docs/mockups/parent-account-v1.html):
-- a parent signs in with their OWN email, asks to connect a child by the child's email, the child taps Allow,
-- and from then on the guardian sees a read-only summary of that child, sends cheers and can pay for the child.
-- Additive only: four new tables, new columns with defaults, new functions, two widened checks, one tightened policy pair.
-- Payments (owner 2026-12-29): a student never pays. The student asks; a connected guardian pays on the web (Paddle,
-- custom_data user_id = student, payer_id = guardian) or in the store app as a gift (purchase_intents, below).
-- Nothing is deleted or rewritten. Existing study accounts (including old "parent email" accounts) are unchanged.

-- 0) who is a guardian account. profiles.role already exists ('student' default, never set to 'parent' so far).
--    The app sets role='parent' only for NEW accounts that sign up as "I'm a parent" after this release.
--    Old accounts with signup_role='parent' keep role='student' and keep studying as before.

-- 1) requests: the guardian types the child's email. We never say whether that email has an account
--    (no account lookup by email for other people). The request waits until someone with that email signs in.
create table if not exists public.guardian_requests (
  id            uuid primary key default gen_random_uuid(),
  guardian_id   uuid not null references auth.users(id) on delete cascade,
  student_email text not null check (student_email = lower(student_email) and length(student_email) between 5 and 254),
  label         text not null check (length(btrim(label)) between 1 and 20),   -- Mom / Dad / typed (Grandma, Tutor...)
  status        text not null default 'pending' check (status in ('pending','accepted','declined','canceled')),
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);
create unique index if not exists guardian_requests_one_pending
  on public.guardian_requests (guardian_id, student_email) where status = 'pending';
alter table public.guardian_requests enable row level security;
revoke all on public.guardian_requests from anon, authenticated;   -- functions only

-- 2) links: reuse parent_links (created 2026-11-29, empty, no UI ever wrote it). New columns with defaults.
alter table public.parent_links add column if not exists label         text not null default 'Family';
alter table public.parent_links add column if not exists weekly_report boolean not null default true;
alter table public.parent_links add column if not exists daily_summary boolean not null default false;
alter table public.parent_links add column if not exists report_lang   text not null default 'en' check (report_lang in ('en','ko','zh'));
alter table public.parent_links add column if not exists unsub_token   uuid not null default gen_random_uuid();
create unique index if not exists parent_links_unsub_token on public.parent_links (unsub_token);

-- 2b) tighten: the 2026-11-29 policies let a linked parent read the student's whole event log and profile.
--     Guardians get a summary from the server instead (edge function "guardian"), so these go back to "own only".
--     Policy change, no data change. The student's own access is the same.
drop policy if exists "events: read own or linked student" on public.learning_events;
create policy "events: read own" on public.learning_events for select using (auth.uid() = user_id);
drop policy if exists "profiles: read own or linked student" on public.profiles;
create policy "profiles: read own" on public.profiles for select using (auth.uid() = user_id);
revoke insert, update, delete on public.parent_links from anon, authenticated;   -- functions only; "links: read own" stays

-- 3) who paid: the entitlement belongs to the student; the guardian who paid is kept for refunds and receipts
alter table public.payments add column if not exists payer_id uuid references auth.users(id) on delete set null;

-- 4) cheers signed with the guardian's own label (widen the Mom/Dad/Family check; old rows still pass)
alter table public.parent_cheers drop constraint if exists parent_cheers_sender_check;
alter table public.parent_cheers add constraint parent_cheers_sender_check check (length(btrim(sender)) between 1 and 20);

-- ---------- guardian side ----------
create or replace function public.request_guardian_link(p_email text, p_label text) returns text
language plpgsql security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(p_email,''))); l text := btrim(coalesce(p_label,''));
begin
  if auth.uid() is null then return 'signin'; end if;
  if not exists (select 1 from profiles where user_id = auth.uid() and role = 'parent') then return 'not_guardian'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(l) not between 1 and 20 then return 'bad'; end if;
  if e = lower(auth.email()) then return 'self'; end if;
  if (select count(*) from guardian_requests where guardian_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then return 'wait'; end if;
  if exists (select 1 from parent_links l join auth.users u on u.id = l.student_id
             where l.parent_id = auth.uid() and lower(u.email) = e) then return 'already'; end if;
  insert into guardian_requests (guardian_id, student_email, label) values (auth.uid(), e, l)
    on conflict (guardian_id, student_email) where status = 'pending' do update set label = excluded.label, created_at = now();
  return 'sent';   -- same answer whether or not the email has an account
end $$;

create or replace function public.cancel_guardian_request(p_id uuid) returns boolean
language sql security definer set search_path = public as $$
  update guardian_requests set status = 'canceled', decided_at = now()
   where id = p_id and guardian_id = auth.uid() and status = 'pending' returning true;
$$;

-- the guardian's home: connected children (first name only) + pending requests (the email the guardian typed)
create or replace function public.my_children() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'children', coalesce((select jsonb_agg(jsonb_build_object('id', l.student_id, 'name', coalesce(nullif(p.student_name,''),'Your child'),
                  'label', l.label, 'weekly', l.weekly_report, 'daily', l.daily_summary, 'lang', l.report_lang) order by l.created_at)
                from parent_links l left join profiles p on p.user_id = l.student_id where l.parent_id = auth.uid()), '[]'::jsonb),
    'pending',  coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'email', r.student_email, 'at', r.created_at) order by r.created_at)
                from guardian_requests r where r.guardian_id = auth.uid() and r.status = 'pending'), '[]'::jsonb));
$$;

create or replace function public.set_guardian_reports(p_student uuid, p_weekly boolean, p_daily boolean, p_lang text) returns boolean
language sql security definer set search_path = public as $$
  update parent_links set weekly_report = coalesce(p_weekly, weekly_report), daily_summary = coalesce(p_daily, daily_summary),
         report_lang = case when p_lang in ('en','ko','zh') then p_lang else report_lang end
   where parent_id = auth.uid() and student_id = p_student returning true;
$$;

create or replace function public.send_guardian_cheer(p_student uuid, p_kind text) returns text
language plpgsql security definer set search_path = public as $$
declare l text;
begin
  select label into l from parent_links where parent_id = auth.uid() and student_id = p_student;
  if l is null then return 'unknown'; end if;
  if p_kind not in ('proud','week','five') then return 'bad'; end if;
  insert into parent_cheers (user_id, kind, sender) values (p_student, p_kind, l) on conflict do nothing;
  return case when found then 'ok' else 'already' end;
end $$;

-- ---------- student side ----------
-- requests addressed to my account email (shown once on Today)
create or replace function public.my_guardian_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label, 'email', g.email, 'at', r.created_at) order by r.created_at), '[]'::jsonb)
  from guardian_requests r join auth.users g on g.id = r.guardian_id
  where r.status = 'pending' and r.student_email = lower(auth.email());
$$;

create or replace function public.answer_guardian_request(p_id uuid, p_allow boolean) returns text
language plpgsql security definer set search_path = public as $$
declare r guardian_requests;
begin
  select * into r from guardian_requests where id = p_id and status = 'pending' and student_email = lower(auth.email()) for update;
  if not found then return 'unknown'; end if;
  if r.guardian_id = auth.uid() then return 'self'; end if;
  update guardian_requests set status = case when p_allow then 'accepted' else 'declined' end, decided_at = now() where id = p_id;
  if p_allow then
    insert into parent_links (parent_id, student_id, label) values (r.guardian_id, auth.uid(), r.label)
      on conflict (parent_id, student_id) do update set label = excluded.label;
    return 'ok';
  end if;
  return 'declined';
end $$;

-- Settings > Family on the student's side
create or replace function public.my_guardians() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.parent_id, 'label', l.label, 'email', g.email, 'since', l.created_at) order by l.created_at), '[]'::jsonb)
  from parent_links l join auth.users g on g.id = l.parent_id where l.student_id = auth.uid();
$$;

-- either side can end a link at any time
create or replace function public.remove_guardian_link(p_other uuid) returns boolean
language sql security definer set search_path = public as $$
  delete from parent_links where (student_id = auth.uid() and parent_id = p_other) or (parent_id = auth.uid() and student_id = p_other) returning true;
$$;


-- ---------- paying: the student asks, a guardian pays ----------
-- 5) the student's "Ask a parent to unlock" (one per student and kind a day; done once the student has access)
create table if not exists public.unlock_requests (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('program','bundle','advanced')),
  day        date not null default (now() at time zone 'utc')::date,
  created_at timestamptz not null default now(),
  unique (student_id, kind, day)
);
alter table public.unlock_requests enable row level security;
revoke all on public.unlock_requests from anon, authenticated;

create or replace function public.request_unlock(p_kind text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return 'signin'; end if;
  if p_kind not in ('program','bundle','advanced') then return 'bad'; end if;
  if not exists (select 1 from parent_links where student_id = auth.uid()) then return 'no_guardian'; end if;
  insert into unlock_requests (student_id, kind) values (auth.uid(), p_kind) on conflict do nothing;
  return case when found then 'sent' else 'already' end;
end $$;

-- the guardian's view of open asks from connected children (the newest per child)
create or replace function public.my_unlock_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('student', x.student_id, 'kind', x.kind, 'at', x.created_at)), '[]'::jsonb) from (
    select distinct on (r.student_id) r.student_id, r.kind, r.created_at
    from unlock_requests r join parent_links l on l.student_id = r.student_id and l.parent_id = auth.uid()
    where r.created_at > now() - interval '30 days'
    order by r.student_id, r.created_at desc) x;
$$;

-- 6) store-app gift purchase: before buying in the app, the guardian's app records who the purchase is for.
--    revenuecat-webhook (service role) reads the newest intent (1 hour) when app_user_id is a guardian account.
create table if not exists public.purchase_intents (
  id          uuid primary key default gen_random_uuid(),
  guardian_id uuid not null references auth.users(id) on delete cascade,
  student_id  uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('program','bundle','advanced')),
  created_at  timestamptz not null default now(),
  used_tx     text
);
create index if not exists purchase_intents_guardian on public.purchase_intents (guardian_id, created_at desc);
alter table public.purchase_intents enable row level security;
revoke all on public.purchase_intents from anon, authenticated;

create or replace function public.start_guardian_purchase(p_student uuid, p_kind text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if p_kind not in ('program','bundle','advanced') then return 'bad'; end if;
  if not exists (select 1 from parent_links where parent_id = auth.uid() and student_id = p_student) then return 'unknown'; end if;
  insert into purchase_intents (guardian_id, student_id, kind) values (auth.uid(), p_student, p_kind);
  return 'ok';
end $$;

-- the guardian may read the connected child's access dates (Plan tab)
create policy "entitlements: read linked student" on public.entitlements for select
  using (exists (select 1 from public.parent_links l where l.parent_id = auth.uid() and l.student_id = entitlements.user_id));

-- 7) emails: connection requests and unlock asks are logged like reports (dedupe per period)
alter table public.notification_log drop constraint if exists notification_log_kind_check;
alter table public.notification_log add constraint notification_log_kind_check
  check (kind in ('weekly','daily','milestone','reminder','test','link_request','unlock_request'));

-- 8) one-click unsubscribe also works for guardian report emails (same token idea, on the link row)
create or replace function public.unsubscribe_reports(p_token uuid, p_kind text)
returns text language plpgsql security definer set search_path = public as $$
declare v_lang text;
begin
  if p_kind not in ('weekly','daily','all') then return null; end if;
  update public.profiles
     set weekly_report = case when p_kind in ('weekly','all') then false else weekly_report end,
         daily_summary = case when p_kind in ('daily','all') then false else daily_summary end,
         updated_at = now()
   where unsub_token = p_token
  returning report_lang into v_lang;
  if v_lang is null then
    update public.parent_links
       set weekly_report = case when p_kind in ('weekly','all') then false else weekly_report end,
           daily_summary = case when p_kind in ('daily','all') then false else daily_summary end
     where unsub_token = p_token
    returning report_lang into v_lang;
  end if;
  return v_lang;   -- null when the token is unknown
end $$;

-- 9) housekeeping (privacy policy): pending requests 90 days, purchase intents and unlock asks 30 days.
--    Called by the hourly notify run with the service role.
create or replace function public.guardian_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from guardian_requests where status = 'pending' and created_at < now() - interval '90 days';
  delete from purchase_intents where created_at < now() - interval '30 days';
  delete from unlock_requests where created_at < now() - interval '30 days';
$$;
revoke all on function public.guardian_cleanup() from public, anon, authenticated;

-- 10) the guardian edge function (service role) emails a connection request only to an email that has an account
create or replace function public.account_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
$$;
revoke all on function public.account_id_by_email(text) from public, anon, authenticated;

revoke all on function public.request_guardian_link(text,text), public.cancel_guardian_request(uuid), public.my_children(),
  public.set_guardian_reports(uuid,boolean,boolean,text), public.send_guardian_cheer(uuid,text), public.my_guardian_requests(),
  public.answer_guardian_request(uuid,boolean), public.my_guardians(), public.remove_guardian_link(uuid),
  public.request_unlock(text), public.my_unlock_requests(), public.start_guardian_purchase(uuid,text) from public, anon;
grant execute on function public.request_guardian_link(text,text), public.cancel_guardian_request(uuid), public.my_children(),
  public.set_guardian_reports(uuid,boolean,boolean,text), public.send_guardian_cheer(uuid,text), public.my_guardian_requests(),
  public.answer_guardian_request(uuid,boolean), public.my_guardians(), public.remove_guardian_link(uuid),
  public.request_unlock(text), public.my_unlock_requests(), public.start_guardian_purchase(uuid,text) to authenticated;
