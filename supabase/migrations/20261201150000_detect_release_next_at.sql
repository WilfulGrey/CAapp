/*
  # Listonosz: poprawka detect_release (docs/mm-events-plan.md §2, PR 3)

  W wersji z 20261201120000 zwolnienie bez p_next_at zostawiało next_at bez zmian —
  lead wzięty przez detect_claim (claim nie przesuwa terminu) byłby brany w kółko.
  Teraz po wizycie termin liczy się sam:
    'ok'        → now() + interwal_min
    'fehler'    → now() + min(interwal_min, 5 min · 2^fehler_n)   (szybka ponowna próba, rosnąca)
    'odroczone' → bez zmian (lead nie był odwiedzony: termin, blokada z retry/batcha)
  p_next_at, gdy podany, wygrywa, ale nigdy nie jest później niż wyliczony termin.
  Funkcji nikt jeszcze nie woła (kod przychodzi w tym samym PR).
*/

create or replace function public.detect_release(
  p_lead_id uuid,
  p_token uuid,
  p_wynik text,
  p_next_at timestamptz default null,
  p_interwal_min integer default null
)
returns boolean
language sql
volatile
set search_path = ''
as $$
  update public.detect_lead_state s
  set locked_until = null,
      lock_token   = null,
      ok_at        = case when p_wynik = 'ok' then now() else s.ok_at end,
      fehler_n     = case when p_wynik = 'ok' then 0
                          when p_wynik = 'fehler' then s.fehler_n + 1
                          else s.fehler_n end,
      interwal_min = coalesce(p_interwal_min, s.interwal_min),
      next_at      = case
        when p_wynik = 'odroczone' then coalesce(p_next_at, s.next_at)
        else least(
          coalesce(p_next_at, 'infinity'::timestamptz),
          case when p_wynik = 'ok'
               then now() + make_interval(mins => coalesce(p_interwal_min, s.interwal_min))
               else now() + make_interval(mins => least(coalesce(p_interwal_min, s.interwal_min),
                                                        (5 * power(2, least(s.fehler_n, 10)))::integer))
          end)
      end,
      updated_at   = now()
  where s.lead_id = p_lead_id and s.lock_token = p_token
  returning true;
$$;

revoke all on function public.detect_release(uuid, uuid, text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.detect_release(uuid, uuid, text, timestamptz, integer) to service_role;
