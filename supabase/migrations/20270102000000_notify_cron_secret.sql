-- notify (deployed --no-verify-jwt) ran a full scheduled pass for anyone who called its URL (owner 2026-12-29: add a secret check).
-- The secret is made here, inside the database, and kept in Supabase Vault: it is never printed, typed or stored in git.
-- The cron job reads it from Vault and sends it as x-cron-secret; the function asks notify_secret_ok() whether it matches.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'notify_cron_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'notify_cron_secret', 'shared secret: notify-hourly cron -> notify function');
  end if;
end $$;

create or replace function public.notify_secret_ok(p text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(length(p) >= 32, false)
     and exists (select 1 from vault.decrypted_secrets where name = 'notify_cron_secret' and decrypted_secret = p);
$$;
revoke all on function public.notify_secret_ok(text) from public, anon, authenticated;
grant execute on function public.notify_secret_ok(text) to service_role;

-- same schedule and body as 20261202000000_reminders.sql, now with the secret header
do $$ begin perform cron.unschedule(jobid) from cron.job where jobname = 'notify-hourly'; end $$;
select cron.schedule('notify-hourly', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://hlwqsddmuoxmhvhoqrwo.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notify_cron_secret')),
    body := '{"run":"scheduled"}'::jsonb,
    timeout_milliseconds := 55000);
$job$);
