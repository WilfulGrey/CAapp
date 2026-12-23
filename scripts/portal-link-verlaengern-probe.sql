-- Registry #215: Probe der Link-Verlängerung (portal_link_verlaengern + Wyzwalacze).
-- NUR auf Staging (taggpiwpwthgpcmaiqjw) und erst NACH der Migration
-- 20261223130000_portal_link_verlaengern.sql. Alles läuft in EINEM DO-Block, der am
-- Ende absichtlich mit „PROBE-ERGEBNIS: T1 … T11“ abbricht: Probe-Lead und Ereignisse
-- werden dabei vollständig zurückgerollt. Jeder andere Fehler nennt den Fall (T1–T11).
--
--   supabase db query --linked -f scripts/portal-link-verlaengern-probe.sql
--   (Arbeitsordner mit `supabase link --project-ref taggpiwpwthgpcmaiqjw`)
--
-- T11 auf Staging: der anon-Eintrag in lead_events scheitert dort schon ohne diese
-- Migration an RLS (42501). Auf Prod darf anon eintragen; diesen Weg hat eine
-- Staging-Probe mit einer zurückgerollten anon-Policy geprüft (Eintrag ok, verlängert).
do $probe$
declare
  a uuid;
  r record;
  ok text := '';
  n int;
begin
  -- 1. Neuer Lead: Ausgabezeit wird gesetzt
  insert into public.leads (email, status, token, token_expires_at)
  values ('probe@example.invalid', 'angebot_requested', 'probe-' || gen_random_uuid(), now() + interval '14 days')
  returning id into a;
  select * into r from public.leads where id = a;
  if r.token_issued_at is distinct from now() then raise exception 'T1 Ausgabezeit fehlt: %', r.token_issued_at; end if;
  ok := ok || 'T1 ';

  -- 2. Besuch verlängert (Token 9 Tage alt, läuft in 5 Tagen ab)
  update public.leads set token_issued_at = now() - interval '9 days', token_expires_at = now() + interval '5 days' where id = a;
  insert into public.lead_events (lead_id, event_type) values (a, 'portal_reopened');
  select * into r from public.leads where id = a;
  if r.token_expires_at <> now() + interval '14 days' then raise exception 'T2 erwartet +14 Tage, ist %', r.token_expires_at; end if;
  ok := ok || 'T2 ';

  -- 3. Ereignis außerhalb der Liste ändert nichts
  update public.leads set token_expires_at = now() + interval '5 days' where id = a;
  insert into public.lead_events (lead_id, event_type) values (a, 'portal_verlassen');
  select * into r from public.leads where id = a;
  if r.token_expires_at <> now() + interval '5 days' then raise exception 'T3 unerwartet geändert: %', r.token_expires_at; end if;
  ok := ok || 'T3 ';

  -- 4. Mail verlängert, aber nur bis 90 Tage nach Ausgabe
  update public.leads set token_issued_at = now() - interval '80 days', token_expires_at = now() + interval '2 days' where id = a;
  insert into public.lead_events (lead_id, event_type) values (a, 'email_nachfass_2_sent');
  select * into r from public.leads where id = a;
  if r.token_expires_at <> now() - interval '80 days' + interval '90 days' then raise exception 'T4 Grenze falsch: %', r.token_expires_at; end if;
  ok := ok || 'T4 ';

  -- 5. An der Grenze: kein weiterer Schritt
  insert into public.lead_events (lead_id, event_type) values (a, 'portal_reopened');
  select * into r from public.leads where id = a;
  if r.token_expires_at <> now() + interval '10 days' then raise exception 'T5 über die Grenze: %', r.token_expires_at; end if;
  ok := ok || 'T5 ';

  -- 6. Abgelaufen bleibt abgelaufen
  update public.leads set token_issued_at = now() - interval '20 days', token_expires_at = now() - interval '1 hour' where id = a;
  insert into public.lead_events (lead_id, event_type) values (a, 'portal_opened');
  insert into public.lead_events (lead_id, event_type) values (a, 'email_application_erinnerung_1_sent');
  select * into r from public.leads where id = a;
  if r.token_expires_at <> now() - interval '1 hour' then raise exception 'T6 wiederbelebt: %', r.token_expires_at; end if;
  ok := ok || 'T6 ';

  -- 7. Neuer Token ⇒ neue Ausgabezeit, alter Token in lead_alte_tokens
  update public.leads set token = 'probe2-' || gen_random_uuid(), token_expires_at = now() + interval '14 days' where id = a;
  select * into r from public.leads where id = a;
  if r.token_issued_at <> now() then raise exception 'T7 Ausgabezeit nicht neu: %', r.token_issued_at; end if;
  select count(*) into n from public.lead_alte_tokens where lead_id = a;
  if n <> 1 then raise exception 'T7 alter Token nicht gemerkt: %', n; end if;
  ok := ok || 'T7 ';

  -- 8. Alter Token ohne Ausgabezeit: wird beim ersten Mal aus Ablauf − 14 Tage gepinnt
  update public.leads set token_issued_at = null, token_expires_at = now() + interval '3 days' where id = a;
  insert into public.lead_events (lead_id, event_type) values (a, 'application_received');
  select * into r from public.leads where id = a;
  if r.token_issued_at <> now() - interval '11 days' or r.token_expires_at <> now() + interval '14 days' then
    raise exception 'T8 alt: Ausgabe % Ablauf %', r.token_issued_at, r.token_expires_at; end if;
  ok := ok || 'T8 ';

  -- 9. Unter einer Stunde Gewinn: kein Schreiben
  update public.leads set token_expires_at = now() + interval '14 days' - interval '30 minutes' where id = a;
  insert into public.lead_events (lead_id, event_type) values (a, 'token_regenerated');
  select * into r from public.leads where id = a;
  if r.token_expires_at <> now() + interval '14 days' - interval '30 minutes' then raise exception 'T9 geschrieben: %', r.token_expires_at; end if;
  ok := ok || 'T9 ';

  -- 10. Rechte: anon/authenticated dürfen die Regel nicht aufrufen, service_role schon
  if has_function_privilege('anon', 'public.portal_link_verlaengern(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.portal_link_verlaengern(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.portal_link_verlaengern(uuid)', 'execute') then
    raise exception 'T10 Rechte falsch'; end if;
  ok := ok || 'T10 ';

  -- 11. Ereignis als service_role und als anon eintragen: Auslöser läuft, Eintrag bleibt
  update public.leads set token_issued_at = now() - interval '9 days', token_expires_at = now() + interval '5 days' where id = a;
  set local role service_role;
  insert into public.lead_events (lead_id, event_type) values (a, 'email_profil_nudge_1_sent');
  reset role;
  select * into r from public.leads where id = a;
  if r.token_expires_at <> now() + interval '14 days' then raise exception 'T11 service_role: %', r.token_expires_at; end if;
  update public.leads set token_expires_at = now() + interval '5 days' where id = a;
  begin
    set local role anon;
    insert into public.lead_events (lead_id, event_type) values (a, 'portal_reopened');
    reset role;
    select * into r from public.leads where id = a;
    ok := ok || 'T11(anon:' || case when r.token_expires_at = now() + interval '14 days' then 'verlängert' else 'nicht' end || ') ';
  exception when others then
    reset role;
    ok := ok || 'T11(anon-Eintrag verweigert: ' || sqlstate || ') ';
  end;

  raise exception 'PROBE-ERGEBNIS: % — alles zurückgerollt', ok;
end

$probe$;
