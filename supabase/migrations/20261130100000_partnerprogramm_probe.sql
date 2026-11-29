-- Partnerprogramm (Registry #176), Nachbesserung: Probe-Anfrage aus „Link testen“.
--
-- Martin (29.11.): Partner sollen „testen können, sehen, dass die Anfragen der Kunden reingehen und
-- denen zugeordnet wird. Status des Kunden sehen.“ Eine Probe-Anfrage ist eine Zeile in
-- partner_referrals mit test = true und OHNE Lead: kein Eintrag in leads, keine Kunden- oder
-- Team-Mail, nie eine Prämie. Sie erscheint in der Liste des Partners als „Test-Anfrage“.
--
-- Rückwärtskompatibel (Święta zasada 3): neue Spalte mit DEFAULT false, der bisherige Code schreibt
-- sie nicht und liest sie nicht; die CHECK-Regel für ausschluss_grund wird nur erweitert ('test').
-- Bestehende Zeilen erfüllen alle neuen Regeln (test = false). Idempotent.

alter table public.partner_referrals
  add column if not exists test boolean not null default false;

-- 'test' als Grund (praemie_moeglich = false verlangt einen Grund, partner_referrals_grund_passt).
alter table public.partner_referrals drop constraint if exists partner_referrals_grund_check;
alter table public.partner_referrals add constraint partner_referrals_grund_check
  check (ausschluss_grund is null or ausschluss_grund in ('schon_bekannt', 'bestandskunde', 'selbst', 'team', 'test'));

-- Probe-Zeile: nie mit Lead, nie mit Prämie; der Grund 'test' nur für Probe-Zeilen.
alter table public.partner_referrals drop constraint if exists partner_referrals_test_passt;
alter table public.partner_referrals add constraint partner_referrals_test_passt
  check (
    (test and lead_id is null and not praemie_moeglich and ausschluss_grund = 'test')
    or (not test and ausschluss_grund is distinct from 'test')
  );

-- Grenze „höchstens 10 Probe-Anfragen je Partner und Tag“ (lib/partner-server.ts probeAnlegen).
create index if not exists partner_referrals_partner_test_zeit
  on public.partner_referrals (partner_id, test, erstellt_am desc);

-- Klicks zählen statt laden (Zählabfrage je Partner und Test-Kennzeichen, Grenze je Stunde).
create index if not exists partner_clicks_partner_test_zeit
  on public.partner_clicks (partner_id, test, at desc);

-- Keine Prämie für eine Probe-Anfrage, auch nicht von Hand in der Datenbank.
create or replace function public.partner_payout_nicht_fuer_probe()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.partner_referrals r where r.id = new.referral_id and r.test) then
    raise exception 'Keine Prämie für eine Probe-Anfrage (partner_referrals.test)';
  end if;
  return new;
end;
$$;

drop trigger if exists partner_payouts_nicht_fuer_probe on public.partner_payouts;
create trigger partner_payouts_nicht_fuer_probe
  before insert or update on public.partner_payouts
  for each row execute function public.partner_payout_nicht_fuer_probe();
