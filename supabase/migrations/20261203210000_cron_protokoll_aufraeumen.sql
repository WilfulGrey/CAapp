/*
  # Cron-Protokoll klein halten (Registry #186)

  pg_cron schreibt jeden Lauf nach cron.job_run_details und löscht nie. Mit vier Jobs je Minute
  wuchs die Tabelle von März bis 03.12.2026 auf 259.000 Zeilen und 274 MB — mehr als die Hälfte
  der Datenbank (490 MB). Am 03.12.2026 war Prod von ca. 17:30 bis 21:12 Uhr so ausgebremst, dass
  PostgREST seinen Schema-Cache nicht mehr laden konnte (503 PGRST002); ein Neustart half. Danach
  einmalig: Zeilen älter als 14 Tage gelöscht, VACUUM FULL ⇒ 31 MB, Datenbank 109 MB.

  Dieser Job löscht jede Nacht, was älter als 14 Tage ist. Kein Code liest ältere Läufe (nur
  einmalige Analysen); 14 Tage reichen zum Nachsehen. Der freie Platz wird von neuen Zeilen
  wiederverwendet, die Datei wächst nicht weiter.

  cron.schedule mit demselben Namen ersetzt einen vorhandenen Job — die Migration ist wiederholbar.
*/

SELECT cron.schedule(
  'cron-protokoll-aufraeumen',
  '17 3 * * *',
  $$DELETE FROM cron.job_run_details WHERE start_time < now() - interval '14 days'$$
);
