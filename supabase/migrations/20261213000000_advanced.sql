-- Stage B (2026-12-13): Advanced 450 and the 1,100-word bundle.
-- Additive only (rule 9: no data loss). Existing rows keep every value; the new column starts empty (null).
--   advanced_start: when Advanced 450 was bought (add-on or bundle). Null = no Advanced.
--   Access to every unlocked word still ends at expires_at (one date for the whole account).
alter table public.entitlements add column if not exists advanced_start timestamptz;
comment on column public.entitlements.program_start  is 'start of the 1-year program (drives the 90-day study plan display)';
comment on column public.entitlements.advanced_start is 'Advanced 450 bought at (add-on +1 year, or the 2-year bundle); null = not owned';
comment on column public.entitlements.guarantee_status is 'unused since 2026-12-13 (the 44-day promise was removed); kept, not dropped';

-- the payment ledger learns the two new kinds; old rows (program, extension) stay valid
alter table public.payments drop constraint if exists payments_kind_check;
alter table public.payments add constraint payments_kind_check check (kind in ('program','extension','advanced','bundle'));
