/*
  # Google: Profil-Signal schneller und vollständiger (Registry #200)

  Martin 12.12.2026: Eine der beiden Suchkampagnen bietet auf das gespeicherte
  Patientenprofil („Qualifizierter Lead“), die andere auf die Anfrage. Das Profil
  ist das Endziel; die Profil-Kampagne braucht das Signal schnell und vollständig.

  1. `leads.gclid_cookie` (nullable, Święta zasada nr 3): gclid aus Googles eigenem
     Klick-Cookie `_gcl_aw`, vom Rechner nur gelesen, wenn die Sitzung selbst keine
     Klick-ID trägt UND der Besucher Marketing erlaubt hat. Eigene Spalte statt
     `gclid`, damit die Kanal-Zählung (gclid = Sitzung kam aus der Anzeige) gleich
     bleibt. Nur `upload-offline-conversions` und sein Wächter im Morgenbericht
     lesen sie.

  2. Cron `upload-offline-conversions` alle 3 Stunden (xx:20 UTC) statt täglich
     06:20 UTC. Nur der Zeitplan ändert sich — das Kommando (samt
     timeout_milliseconds aus 20261203120000) bleibt, darum `cron.alter_job`
     statt neu anlegen. Ohne den Job (frisches Projekt) tut der Block nichts.
*/

ALTER TABLE leads ADD COLUMN IF NOT EXISTS gclid_cookie text;

COMMENT ON COLUMN leads.gclid_cookie IS
  'gclid aus dem Google-Klick-Cookie _gcl_aw (nur mit Marketing-Einwilligung, nur wenn die Anfrage selbst keine Klick-ID trug). Ersatz-Klick-ID für upload-offline-conversions; nicht für die Kanal-Zählung. Registry #200.';

DO $$
DECLARE
  j bigint;
BEGIN
  SELECT jobid INTO j FROM cron.job WHERE jobname = 'upload-offline-conversions';
  IF j IS NOT NULL THEN
    PERFORM cron.alter_job(j, schedule := '20 */3 * * *');
  END IF;
END $$;
