/*
  # Porządki w cronach: nocny VACUUM tabeli pg_net, dwa crony co 5 minut (Registry #203)

  ## 1. VACUUM net._http_response

  pg_net zapisuje odpowiedź każdego `net.http_post` do `net._http_response` i sam kasuje wiersze
  starsze niż 6 h. Na prodzie (pg_net 0.19.5) proces pg_net nie zgłasza bazie statystyk tabeli,
  dopóki żyje: `pg_stat_all_tables` pokazywało same zera, więc autovacuum tabeli nie ruszał.
  Po 10 dniach od restartu (03.–14.12.2026) tabela miała 55 MB przy 1030 wierszach i 106 kB danych,
  a sprzątanie pg_net przechodziło średnio przez 3290 stron co 24 s — 46 216 s z 68 159 s całego
  czasu zapytań. Na instancji z 406 MB RAM skończyło się to trzema nocnymi zastojami (11., 13.,
  14.12.). Staging (pg_net 0.20.3) tego błędu nie ma: autovacuum przeszedł tam 1649 razy,
  tabela ma 1,9 MB po 281 tys. wstawień.

  Do czasu, aż prod dostanie nowsze pg_net, odkurzamy tabelę sami raz na dobę. Zwykły VACUUM:
  bez blokady, miejsce po skasowanych wierszach wraca do użycia, plik przestaje rosnąć.
  Sprawdzone na stagingu 14.12.2026 (cron jako `postgres`, 0,02 s). Pora 03:27 UTC: po kopii
  zapasowej (ok. 01:35) i po `cron-protokoll-aufraeumen` (03:17).

  ## 2. portal-abholer i meta-leads co 5 minut

  Oba chodziły co minutę (decyzja Michała 14.12.2026: wystarczy co 5 minut). Przesunięte względem
  siebie i względem cronów z pełnych pięciu minut (`send-scheduled-emails`,
  `detect-caregiver-events-retry`), żeby nie startowały razem. Zmieniamy tylko harmonogram
  istniejących jobów — komenda zostaje ta sama.

  Migracja jest powtarzalna: `cron.schedule` z tą samą nazwą zastępuje job, `cron.alter_job`
  ustawia ten sam harmonogram.
*/

SELECT cron.schedule(
  'pg-net-vacuum',
  '27 3 * * *',
  $$VACUUM net._http_response$$
);

DO $$
DECLARE
  j record;
BEGIN
  FOR j IN
    SELECT c.jobid, v.plan
    FROM cron.job c
    JOIN (VALUES
      ('portal-abholer', '1-59/5 * * * *'),
      ('meta-leads',     '3-59/5 * * * *')
    ) AS v(name, plan) ON v.name = c.jobname
  LOOP
    PERFORM cron.alter_job(j.jobid, schedule := j.plan);
  END LOOP;
END $$;
