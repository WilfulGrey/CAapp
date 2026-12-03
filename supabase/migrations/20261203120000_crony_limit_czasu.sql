/*
  # Crony bez limitu czasu dostają limit; openai-conversions zdjęty (Registry #184)

  pg_net bez `timeout_milliseconds` czeka 5 s. Te crony przekraczały go ok. 45 razy na godzinę
  (prod 03.12.2026), coraz częściej już na rozwiązywaniu nazwy — wtedy żądanie w ogóle nie wychodzi
  i przebieg przepada (następny nadrabia). Dłuższy limit niczego nie zmienia w samych funkcjach.

  Zmieniamy TYLKO istniejące joby (cron.alter_job, wyszukiwanie po nazwie): staging nie ma
  `daily-analytics-report` ani `upload-offline-conversions` i nie może ich dostać (raport poszedłby
  do prawdziwych odbiorców). Komenda każdego joba zostaje ta sama, dochodzi tylko limit.

  `openai-conversions` biegł co 15 min z `dryRun: true` (kampanie ChatGPT wstrzymane) — nic nie
  wgrywał. Przy wznowieniu kampanii: cron z migracji 20260911123000 (bez dryRun).
*/

DO $$
DECLARE
  j record;
  nowa text;
BEGIN
  FOR j IN
    SELECT c.jobid, c.jobname, c.command, v.ms
    FROM cron.job c
    JOIN (VALUES
      ('send-scheduled-emails', 150000),
      ('daily-analytics-report', 150000),
      ('upload-offline-conversions', 150000),
      ('portal-abholer', 60000)
    ) AS v(name, ms) ON v.name = c.jobname
    WHERE c.command NOT LIKE '%timeout_milliseconds%'
  LOOP
    nowa := replace(j.command, 'body := ''{}''::jsonb', 'body := ''{}''::jsonb, timeout_milliseconds := ' || j.ms);
    IF nowa = j.command THEN
      RAISE EXCEPTION 'cron %: nie znaleziono "body := ''{}''::jsonb" w komendzie', j.jobname;
    END IF;
    PERFORM cron.alter_job(j.jobid, command := nowa);
  END LOOP;
END $$;

DO $$
BEGIN
  PERFORM cron.unschedule('openai-conversions');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
