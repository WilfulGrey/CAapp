-- Registry #217: Geheimwort der Tally-Unterschrift aus dem Vault (Eintrag `bewerbung_tally_secret`), Muster wie
-- get_smtp_config. Nur service_role. Fehlt der Eintrag, liefert die Funktion null und der Empfang bleibt zu (503).
create or replace function public.bewerbung_tally_geheim()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'bewerbung_tally_secret' limit 1
$$;
revoke all on function public.bewerbung_tally_geheim() from public, anon, authenticated;
grant execute on function public.bewerbung_tally_geheim() to service_role;
