/*
  # Listonosz: crony events + retry zamiast batcha i anreise (docs/mm-events-plan.md §11 krok 4, Registry #178)

  Dodaje `detect-caregiver-events-events` (co minutę, {"mode":"events"}) i
  `detect-caregiver-events-retry` (co 5 min, {"mode":"retry"}); zdejmuje batch co 15 min
  ({}) i `detect-caregiver-events-anreise` (anreise robi teraz `odswiez` per lead).

  Strażnik: stary kod traktuje nieznane body jak batch (gotcha #16) — crony co minutę
  na starym kodzie = batch co minutę. Dowód nowego kodu: batch nowej funkcji zapisuje
  `detect_runs('batch').last_started_at` (nie `last_ok_at` — stary batch ginie przed końcem).
  Aplikować w minutach :03–:06 (po starcie batcha, przed anreise :07).
  timeout 150 s: przebieg events trwa do ~100 s; przy domyślnych 5 s pg_net zapisuje „timed out”, choć
  funkcja kończy poprawnie (staging 2026-12-01) — z limitem statusy w net._http_response są prawdziwe.
  Wycofanie: supabase/rollback/20261201170000_detect_listonosz_crons_rollback.sql.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.detect_runs
    WHERE mode = 'batch' AND last_started_at > now() - interval '30 minutes'
  ) THEN
    RAISE EXCEPTION 'detect: brak detect_runs(batch).last_started_at z ostatnich 30 min — najpierw wdroz nowa funkcje detect-caregiver-events';
  END IF;
END $$;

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
  'detect-caregiver-events-events',
  '* * * * *',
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
    body := '{"mode":"events"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);

SELECT cron.schedule(
  'detect-caregiver-events-retry',
  '*/5 * * * *',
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
    body := '{"mode":"retry"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
