-- Import iCal planifié : appelle l'Edge Function ical-import toutes les 30 minutes
-- (même schéma que le rapport mensuel : pg_cron -> fonction privée -> pg_net).
-- Prérequis : déployer la fonction avant d'appliquer cette migration :
--   supabase functions deploy ical-import --no-verify-jwt

create or replace function private.ical_import_call()
returns void
language plpgsql security definer set search_path = public
as $$
declare v_cfg push_config;
begin
  select * into v_cfg from push_config where id = 1;
  if v_cfg is null then return; end if;
  perform net.http_post(
    url := replace(v_cfg.function_url, 'send-push', 'ical-import'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_cfg.hook_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
end;
$$;

revoke execute on function private.ical_import_call() from public, anon, authenticated;

-- Toutes les 30 minutes (les plateformes rafraîchissent leurs iCal à ce rythme)
select cron.schedule('riaddesk-ical-import', '*/30 * * * *', 'select private.ical_import_call()');
