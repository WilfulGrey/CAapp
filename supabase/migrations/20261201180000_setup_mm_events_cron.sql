/*
  # Cron A: odbiór strumienia Mamamii ev:domain (docs/mm-events-plan.md §6, Registry #178)

  Co minutę POST na kostenrechner /api/mm-events (Bearer service_role, wzorzec portal-abholer).
  Kostenrechner bez MM_EVENTS_REDIS_URL odpowiada {dormant:true} — cron może stać przed
  konfiguracją. Wymaga trasy /api/mm-events na danym środowisku (najpierw merge), inaczej 404.
*/

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
BEGIN
  PERFORM cron.unschedule('mm-events');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule(
  'mm-events',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT COALESCE(
      (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'kostenrechner_url' LIMIT 1),
      current_setting('app.settings.kostenrechner_url', true)
    ) || '/api/mm-events'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || COALESCE(
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_service_role_key' LIMIT 1),
        current_setting('app.settings.service_role_key', true)
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
