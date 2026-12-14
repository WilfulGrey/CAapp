/*
  # Meta (Facebook + Instagram): Profil-Signal an Meta zurück (Registry #202)

  Martin 12./13.12.2026: „Ja, mach das für Facebook und Instagram“ — Meta soll wie
  Google lernen, welche Leads bis zum Kostenrechner und zum gespeicherten
  Patientenprofil kommen. Endziel ist das Profil; Buchungen zählen hier nicht.

  Alles rein additiv (Święta zasada nr 3), alter Code liest nichts davon.

  1. `leads.meta_fbc`, `leads.meta_fbp`, `leads.meta_ua` (nullable): Metas eigene
     Cookies `_fbc` (Anzeigenklick) und `_fbp` (Browser) plus der User-Agent der
     Anfrage. Der Rechner liest die Cookies NUR mit Marketing-Einwilligung (ohne
     sie lädt der Pixel nicht und die Cookies gibt es gar nicht). Nur die Edge
     Function `meta-conversions` liest die Spalten.

  2. `meta_conversion_uploads`: was an Meta gemeldet wurde (oder endgültig
     scheiterte), je Schlüssel und Ereignis — nie doppelt. Schlüssel =
     `fb:<Meta-Lead-ID>` für Formular-Leads, sonst die leads.id.

  3. `get_meta_capi_secrets()`: Zugang für die Conversions API aus dem Vault
     (`meta_capi_token`; Wert wird operativ eingespielt, NIE über Migrationen).
     Fehlt er, bleibt die Function inert (200 {skipped}).

  4. Cron `meta-conversions` alle 30 Minuten — NUR auf Prod (Ziel-URL im Vault
     zeigt auf ycdwtrklpoqprabtwahi). Staging hat die Function nicht und keinen
     Zugang; dort würde der Cron nur ins Leere rufen.

  Abschalten: select cron.unschedule('meta-conversions');
*/

ALTER TABLE leads ADD COLUMN IF NOT EXISTS meta_fbc text;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS meta_fbp text;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS meta_ua text;

COMMENT ON COLUMN leads.meta_fbc IS
  'Meta-Klick-Cookie _fbc (nur mit Marketing-Einwilligung). Nur für die Edge Function meta-conversions. Registry #202.';
COMMENT ON COLUMN leads.meta_fbp IS
  'Meta-Browser-Cookie _fbp (nur mit Marketing-Einwilligung). Nur für die Edge Function meta-conversions. Registry #202.';
COMMENT ON COLUMN leads.meta_ua IS
  'User-Agent der Anfrage, nur gespeichert, wenn _fbc oder _fbp da ist (Pflichtfeld der Conversions API). Registry #202.';

CREATE TABLE IF NOT EXISTS public.meta_conversion_uploads (
  schluessel  text        NOT NULL,
  ereignis    text        NOT NULL,
  status      text        NOT NULL CHECK (status IN ('uploaded', 'permanent_failure')),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (schluessel, ereignis)
);

ALTER TABLE public.meta_conversion_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.meta_conversion_uploads FROM anon, authenticated;
-- Keine Policies: nur service_role (Edge Function meta-conversions).

CREATE OR REPLACE FUNCTION get_meta_capi_secrets()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN jsonb_build_object(
    'capiToken', coalesce((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'meta_capi_token' LIMIT 1), '')
  );
END;
$$;

REVOKE ALL ON FUNCTION get_meta_capi_secrets() FROM public;
REVOKE ALL ON FUNCTION get_meta_capi_secrets() FROM anon;
REVOKE ALL ON FUNCTION get_meta_capi_secrets() FROM authenticated;
GRANT EXECUTE ON FUNCTION get_meta_capi_secrets() TO service_role;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
BEGIN
  PERFORM cron.unschedule('meta-conversions');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  IF coalesce((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1), '')
     LIKE '%ycdwtrklpoqprabtwahi%' THEN
    PERFORM cron.schedule(
      'meta-conversions',
      '7,37 * * * *',
      $cmd$
      SELECT net.http_post(
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1)
               || '/functions/v1/meta-conversions',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_service_role_key' LIMIT 1)
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      );
      $cmd$
    );
  END IF;
END $$;
