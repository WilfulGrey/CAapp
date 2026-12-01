/*
  # ROLLBACK zu 20261201170000_detect_listonosz_crons.sql — NIE w supabase/migrations (CI by go zastosowało).
  Zdejmuje events + retry, przywraca batch co 15 min ({}) i anreise (7-59/15). Uruchamiać ręcznie przez
  Management API / SQL editor. Bez strażnika: body {} i {"mode":"anreise"} działają na starym i nowym kodzie.
*/

DO $$
DECLARE
  j text;
BEGIN
  FOREACH j IN ARRAY ARRAY['detect-caregiver-events', 'detect-caregiver-events-anreise',
                           'detect-caregiver-events-events', 'detect-caregiver-events-retry'] LOOP
    BEGIN
      PERFORM cron.unschedule(j);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
END $$;

SELECT cron.schedule(
  'detect-caregiver-events',
  '*/15 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT COALESCE(
      (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1),
      current_setting('app.settings.supabase_url', true)
    ) || '/functions/v1/detect-caregiver-events'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || COALESCE(
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_service_role_key' LIMIT 1),
        current_setting('app.settings.service_role_key', true)
      )
    ),
    body := '{}'::jsonb
  );
  $$
);

SELECT cron.schedule(
  'detect-caregiver-events-anreise',
  '7-59/15 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT COALESCE(
      (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1),
      current_setting('app.settings.supabase_url', true)
    ) || '/functions/v1/detect-caregiver-events'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || COALESCE(
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_service_role_key' LIMIT 1),
        current_setting('app.settings.service_role_key', true)
      )
    ),
    body := '{"mode":"anreise"}'::jsonb
  );
  $$
);

