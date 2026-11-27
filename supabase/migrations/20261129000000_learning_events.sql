-- Phase 1: progress becomes an append-only event log. Adds tables only; nothing existing is changed or dropped.
-- The old public.progress row stays and keeps receiving a computed copy from the app, so rolling back
-- to the previous app version still shows progress.

-- 1) Every learning action, in order. Word states are computed from these rows (STATE_MACHINE.md).
create table if not exists public.learning_events (
  id          text primary key,                       -- made by the device (uuid); "migr1:<user>:<key>" for migrated rows
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('seen','claim_known','answer','unit_test','session_done','round_start',
                                            'migrated','legacy_day','legacy_stars','legacy_stats')),
  word        text,                                   -- stable word id (content/word-ids.json)
  correct     boolean,
  retry       boolean not null default false,
  unit_test   boolean not null default false,
  from_state  text check (from_state in ('new','learning','review','mastered')),
  to_state    text check (to_state   in ('new','learning','review','mastered')),
  reason      text,                                   -- why the state did or did not change
  at          timestamptz not null,                   -- when it happened on the device
  local_day   date not null,                          -- that moment's date in the student's time zone
  round       int  not null default 1,
  session     text,
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists learning_events_user_at on public.learning_events (user_id, at);

-- 2) Per-student settings that are not progress.
create table if not exists public.profiles (
  user_id      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  timezone     text,                                  -- IANA name, e.g. America/Los_Angeles
  minutes      int  not null default 15,
  student_name text not null default '',
  parent_pin   text not null default '',               -- carried over from the old progress row; Phase 2 moves parents to their own accounts
  role         text not null default 'student' check (role in ('student','parent')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- 3) Parent accounts that may read a student's progress. Linking UI comes in Phase 2.
create table if not exists public.parent_links (
  parent_id  uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (parent_id, student_id)
);

alter table public.learning_events enable row level security;
alter table public.profiles        enable row level security;
alter table public.parent_links    enable row level security;

-- learning_events: append-only for users. No update or delete policy exists, and the privileges are revoked too.
create policy "events: read own or linked student" on public.learning_events for select
  using (auth.uid() = user_id
         or exists (select 1 from public.parent_links l where l.parent_id = auth.uid() and l.student_id = learning_events.user_id));
create policy "events: add own" on public.learning_events for insert with check (auth.uid() = user_id);
revoke update, delete on public.learning_events from anon, authenticated;

create policy "profiles: read own or linked student" on public.profiles for select
  using (auth.uid() = user_id
         or exists (select 1 from public.parent_links l where l.parent_id = auth.uid() and l.student_id = profiles.user_id));
create policy "profiles: insert own" on public.profiles for insert with check (auth.uid() = user_id);
create policy "profiles: update own" on public.profiles for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "links: read own" on public.parent_links for select using (auth.uid() = parent_id or auth.uid() = student_id);
