-- Registry #215: link do portalu przedłuża się, dopóki klient z niego korzysta
-- (Martin 23.12.2026: „Ja, so bauen“).
--
-- Do tej pory leads.token wygasał dokładnie 14 dni po wydaniu, nawet gdy klient
-- otwierał portal codziennie (30 dni do 23.12.: 45 klientów na stronie „Ihr Link
-- ist abgelaufen“, głównie klienci w opiece wracający po tygodniach). Teraz:
-- wizyta w portalu, każdy nasz mail, ponowne zapytanie z kalkulatora i nowy link
-- ustawiają wygaśnięcie na co najmniej teraz + 14 dni, ale najpóźniej 90 dni po
-- wydaniu TEGO tokenu (token_issued_at). Wygasły token zostaje wygasły (nic go
-- nie ożywia). Po 90 dniach jak dotąd: „Neuen Link per E-Mail erhalten“ ⇒
-- rotacja ⇒ nowy token, nowe 90 dni.
--
-- Wszystko w bazie, bo nadawców jest wielu (portal, lead-event, angebot-anfordern,
-- lead-regenerate-token, send-scheduled-emails, ręczny SQL) i każdy już zapisuje
-- zdarzenie w lead_events. Ten sam wzór co lead_alten_token_merken (#206).
-- Skaner poczty, który wykona JavaScript portalu, przedłuża link tylko o tyle, o
-- ile przedłużył go już mail, który właśnie skanuje.
--
-- Backward-compatible (Święta zasada nr 3): nowa kolumna nullable, nowe funkcje i
-- wyzwalacze; stary kod czyta i pisze token_expires_at jak dotąd.

alter table public.leads add column if not exists token_issued_at timestamptz;

comment on column public.leads.token_issued_at is
  'Kiedy wydano obecny token portalu (wyzwalacz lead_token_ausgabe_merken). '
  'Granica przedłużania: token_issued_at + 90 dni (portal_link_verlaengern). '
  'NULL przy tokenach sprzed 23.12.2026: wtedy token_expires_at - 14 dni.';

-- 1. Każdy nowy token (INSERT albo zmiana leads.token) dostaje token_issued_at = now().
create or replace function public.lead_token_ausgabe_merken()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.token is null then
    new.token_issued_at := null;
  elsif tg_op = 'INSERT' then
    new.token_issued_at := now();
  elsif new.token is distinct from old.token then
    new.token_issued_at := now();
  end if;
  return new;
end
$$;

drop trigger if exists lead_token_ausgabe_merken on public.leads;
create trigger lead_token_ausgabe_merken
  before insert or update of token on public.leads
  for each row
  execute function public.lead_token_ausgabe_merken();

-- 2. Reguła przedłużenia, w jednym miejscu. Zwraca nowe wygaśnięcie albo NULL,
--    gdy nic się nie zmieniło (brak tokenu, token wygasły, granica 90 dni
--    osiągnięta albo zysk poniżej godziny: bez zapisu przy każdym kliknięciu).
--    Przy tokenach sprzed migracji przypina token_issued_at przy pierwszym
--    przedłużeniu, zanim token_expires_at się przesunie.
create or replace function public.portal_link_verlaengern(p_lead_id uuid)
returns timestamptz
language sql
security definer
set search_path = public
as $$
  update public.leads l
     set token_issued_at = coalesce(l.token_issued_at, l.token_expires_at - interval '14 days'),
         token_expires_at = least(
           now() + interval '14 days',
           coalesce(l.token_issued_at, l.token_expires_at - interval '14 days') + interval '90 days')
   where l.id = p_lead_id
     and l.token is not null
     and l.token_expires_at > now()
     and least(
           now() + interval '14 days',
           coalesce(l.token_issued_at, l.token_expires_at - interval '14 days') + interval '90 days')
         > l.token_expires_at + interval '1 hour'
  returning l.token_expires_at;
$$;

-- Klucz anon jest publiczny (Registry #107): tylko service_role.
revoke all on function public.portal_link_verlaengern(uuid) from public, anon, authenticated;
grant execute on function public.portal_link_verlaengern(uuid) to service_role;

-- 3. Wizyta, nasz mail, ponowne zapytanie, nowy link ⇒ przedłużenie.
--    Maile z lead-event (A/B/C/D, zmiana oferty) nie mają własnego *_sent, więc
--    liczy się samo zdarzenie (CUSTOMER_MAIL_EVENTS w lead-event/route.ts).
--    Błąd przedłużenia nigdy nie blokuje zapisu zdarzenia.
create or replace function public.lead_event_link_verlaengern()
returns trigger
language plpgsql
security definer
set search_path = public
set lock_timeout = '2s'
as $$
begin
  begin
    perform public.portal_link_verlaengern(new.lead_id);
  exception when others then
    raise warning 'portal_link_verlaengern(%): %', new.lead_id, sqlerrm;
  end;
  return null;
end
$$;

drop trigger if exists lead_event_link_verlaengern on public.lead_events;
create trigger lead_event_link_verlaengern
  after insert on public.lead_events
  for each row
  when (new.lead_id is not null and (
    new.event_type in (
      'portal_opened', 'portal_reopened',
      'angebot_requested', 'angebot_requested_duplicate',
      'token_regenerated',
      'patient_data_saved', 'caregiver_interest_shown', 'application_received',
      'application_accepted_internal', 'offer_updated', 'bonus_updated')
    or new.event_type like 'email\_%\_sent'))
  execute function public.lead_event_link_verlaengern();
