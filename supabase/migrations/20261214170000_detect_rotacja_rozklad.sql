/*
  # Listonosz: rotacja co 120 min przy zdrowym odbiorze zdarzeń — rozkład terminów (Registry #205)

  docs/mm-events-plan.md §2, §8, §10. Interwał active-setu wybiera funkcja
  `detect-caregiver-events` (`aktivInterwal` w listonosz.ts: 120 min tylko przy
  `MM_EVENTS=live` i zdrowym odbiorze, inaczej 15) i podaje go tu jako p_aktiv_min.
  Ta migracja zmienia tylko to, GDZIE ląduje termin `next_at`, gdy interwał
  leada się zmienia:

    dłuższy (15 → 120, aktywny → discovery)  ostatnia udana wizyta + losowo 0..interwał.
        Terminy rozkładają się na całe okno zamiast wracać jedną serią (14.12.2026:
        ok. 330 leadów w 6 minut, potem 10 minut ciszy), a lead dawno nieodwiedzany
        dostaje termin od razu — wielokrotne przełączanie nikogo nie zagłodzi.
        Lead po błędzie (fehler_n > 0) zachowuje swój termin szybkiej ponownej próby.
    krótszy (120 → 15, discovery → aktywny)   najpóźniej za losowe 0..min(interwał, 15) minut.
        Odbiór zachorował albo lead wrócił do active-setu: nikt nie czeka pełnego okna.
    bez zmiany                                 jak dotąd: nigdy dalej niż now() + interwał.

  Wstecznie zgodne (Święta zasada 3): ta sama sygnatura i ten sam wynik; stary
  kod woła detect_sync_state(15, true) i przy stałym interwale nic się dla niego
  nie zmienia. Kolejność: migracja przed funkcją.

  Na końcu jednorazowe rozłożenie istniejących terminów w oknie ich interwału
  (leady z jobem `gebucht` zostają przy 15 min i same by się nie rozłożyły).
*/

create or replace function public.detect_sync_state(p_aktiv_min integer, p_discovery boolean)
returns table (dodane integer, usuniete integer, przyciete integer)
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_dodane integer; v_usuniete integer; v_przyciete integer;
  v_heute date := (now() at time zone 'Europe/Berlin')::date;
begin
  create temporary table _soll on commit drop as
  with mitglied as (
    select l.id as lead_id, 15 as interwal_min
    from public.leads l
    where l.token is not null
      and exists (
        select 1 from public.lead_jobs j
        where j.lead_id = l.id and j.status = 'gebucht' and j.anreise >= v_heute - 30
      )
    union all
    select l.id, p_aktiv_min
    from public.leads l
    where l.mamamia_job_offer_id is not null
      and l.token is not null
      and ((l.token_expires_at > now()
            and l.status not in ('vertrag_abgeschlossen', 'betreuung_beauftragt', 'nicht_interessiert'))
           or l.status = 'folge_einsatz')
    union all
    select l.id, 360
    from public.leads l
    where p_discovery
      and l.mamamia_customer_id is not null
      and l.mamamia_job_offer_id is not null
      and l.token is not null
      and l.status not in ('nicht_interessiert', 'folge_einsatz')
      and (l.status in ('vertrag_abgeschlossen', 'betreuung_beauftragt') or l.token_expires_at <= now())
  )
  select m.lead_id, min(m.interwal_min) as interwal_min
  from mitglied m
  group by m.lead_id;

  insert into public.detect_lead_state (lead_id, next_at, interwal_min)
  select s.lead_id, now(), s.interwal_min
  from _soll s
  on conflict (lead_id) do nothing;
  get diagnostics v_dodane = row_count;

  delete from public.detect_lead_state d
  where not exists (select 1 from _soll s where s.lead_id = d.lead_id)
    and (d.locked_until is null or d.locked_until < now());
  get diagnostics v_usuniete = row_count;

  update public.detect_lead_state d
  set interwal_min = s.interwal_min,
      next_at      = case
        when s.interwal_min > d.interwal_min and d.fehler_n = 0
          then d.ok_at + random() * make_interval(mins => s.interwal_min)
        when s.interwal_min < d.interwal_min
          then least(d.next_at, now() + random() * make_interval(mins => least(s.interwal_min, 15)))
        else least(d.next_at, now() + make_interval(mins => s.interwal_min))
      end,
      updated_at   = now()
  from _soll s
  where s.lead_id = d.lead_id
    and (d.interwal_min <> s.interwal_min
         or d.next_at > now() + make_interval(mins => s.interwal_min));
  get diagnostics v_przyciete = row_count;

  return query select v_dodane, v_usuniete, v_przyciete;
end;
$$;

revoke all on function public.detect_sync_state(integer, boolean) from public, anon, authenticated;
grant execute on function public.detect_sync_state(integer, boolean) to service_role;

-- Jednorazowo: terminy niezablokowanych leadów bez błędów równomiernie w oknie ich interwału.
update public.detect_lead_state
set next_at = now() + random() * make_interval(mins => interwal_min)
where fehler_n = 0
  and (locked_until is null or locked_until < now());
