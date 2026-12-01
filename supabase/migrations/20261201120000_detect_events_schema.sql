/*
  # Listonosz na zdarzeniach — schemat (docs/mm-events-plan.md §2–§8, PR 1)

  Tylko dodaje: nowe tabele, nowe kolumny (nullable / z DEFAULT) i funkcje.
  Działający kod niczego z tego nie używa, dopóki nie wejdzie PR 3 (funkcja)
  i PR 4 (crony) — Święta zasada 3.

  - detect_lead_state   termin następnej wizyty + blokada per lead (rotacja)
  - detect_queue        zdarzenia Mamamii ze strumienia ev:domain (bez payloadu)
  - detect_queue_status jeden wiersz: kursor odbioru i jego zdrowie
  - detect_runs         lease „jeden przebieg trybu naraz” + ostatni udany przebieg
  - detect_alarme       „ten alarm najwyżej raz na godzinę”
  - lead_application_acceptances.mail_c_*  wynik wysyłki Mail C

  Wszystkie tabele: RLS włączone, bez polityk — tylko service_role
  (na `leads` anon ma UPDATE, dlatego blokada nie siedzi w `leads`).
*/

-- ─── Tabele ─────────────────────────────────────────────────────────────────

create table if not exists public.detect_lead_state (
  lead_id      uuid primary key references public.leads(id) on delete cascade,
  next_at      timestamptz not null default now(),
  interwal_min integer     not null default 15,
  ok_at        timestamptz not null default now(),
  fehler_n     integer     not null default 0,
  locked_until timestamptz,
  lock_token   uuid,
  updated_at   timestamptz not null default now()
);
create index if not exists detect_lead_state_next_at_idx on public.detect_lead_state (next_at);

create table if not exists public.detect_queue (
  id           bigserial primary key,
  source       text        not null,
  event_id     text        not null,
  type         text        not null,
  entity_id    bigint,
  customer_pk  bigint,
  job_offer_id bigint,
  occurred_at  timestamptz,
  received_at  timestamptz not null default now(),
  due_at       timestamptz not null,
  processed_at timestamptz,
  attempts     integer     not null default 0,
  last_error   text,
  unique (source, event_id)
);
create index if not exists detect_queue_due_idx on public.detect_queue (due_at) where processed_at is null;
create index if not exists detect_queue_customer_idx on public.detect_queue (customer_pk) where processed_at is null;

create table if not exists public.detect_queue_status (
  id              integer primary key default 1 check (id = 1),
  cursor_id       text,
  last_run_at     timestamptz,
  last_ok_at      timestamptz,
  lag_ms          bigint,
  luka_at         timestamptz,
  leere_eintraege integer not null default 0,
  last_error      text,
  updated_at      timestamptz not null default now()
);
insert into public.detect_queue_status (id) values (1) on conflict (id) do nothing;

create table if not exists public.detect_runs (
  mode            text primary key,
  running_until   timestamptz,
  run_token       uuid,
  last_started_at timestamptz,
  last_ok_at      timestamptz
);

create table if not exists public.detect_alarme (
  klucz       text primary key,
  gesendet_at timestamptz not null
);

alter table public.lead_application_acceptances
  add column if not exists mail_c_status   text,
  add column if not exists mail_c_at       timestamptz,
  add column if not exists mail_c_versuche integer not null default 0;

do $$
begin
  alter table public.lead_application_acceptances
    add constraint lead_application_acceptances_mail_c_status_check
    check (mail_c_status is null or mail_c_status in ('sending', 'sent', 'failed', 'skipped_vermittler', 'no_email'));
exception when duplicate_object then null;
end $$;

alter table public.detect_lead_state   enable row level security;
alter table public.detect_queue        enable row level security;
alter table public.detect_queue_status enable row level security;
alter table public.detect_runs         enable row level security;
alter table public.detect_alarme       enable row level security;

revoke all on public.detect_lead_state, public.detect_queue, public.detect_queue_status,
              public.detect_runs, public.detect_alarme from anon, authenticated;

-- ─── Rotacja i blokada per lead ─────────────────────────────────────────────

-- Jeden lead do odwiedzenia: najstarszy termin, niezablokowany. SKIP LOCKED chroni
-- przed równoległym claimem, warunek na locked_until przed blokadą z detect_lock.
create or replace function public.detect_claim()
returns table (lead_id uuid, lock_token uuid)
language sql
volatile
set search_path = ''
as $$
  with c as (
    select s.lead_id
    from public.detect_lead_state s
    where s.next_at <= now()
      and (s.locked_until is null or s.locked_until < now())
    order by s.next_at
    limit 1
    for update skip locked
  )
  update public.detect_lead_state s
  set locked_until = now() + interval '5 minutes',
      lock_token   = gen_random_uuid(),
      updated_at   = now()
  from c
  where s.lead_id = c.lead_id
  returning s.lead_id, s.lock_token;
$$;

-- Blokada konkretnego leada (zdarzenia, {lead_id}, retry akceptów, stary batch).
-- Zwraca token albo NULL, gdy lead jest zajęty.
create or replace function public.detect_lock(p_lead_id uuid)
returns uuid
language sql
volatile
set search_path = ''
as $$
  insert into public.detect_lead_state as s (lead_id, locked_until, lock_token)
  values (p_lead_id, now() + interval '5 minutes', gen_random_uuid())
  on conflict (lead_id) do update
    set locked_until = excluded.locked_until,
        lock_token   = excluded.lock_token,
        updated_at   = now()
    where s.locked_until is null or s.locked_until < now()
  returning s.lock_token;
$$;

-- Zwolnienie tylko z tokenem. p_wynik: 'ok' | 'fehler' | 'odroczone'.
-- p_next_at / p_interwal_min: nowy termin i interwał (NULL = bez zmiany).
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
  update public.detect_lead_state
  set locked_until = null,
      lock_token   = null,
      ok_at        = case when p_wynik = 'ok' then now() else ok_at end,
      fehler_n     = case when p_wynik = 'ok' then 0
                          when p_wynik = 'fehler' then fehler_n + 1
                          else fehler_n end,
      next_at      = coalesce(p_next_at, next_at),
      interwal_min = coalesce(p_interwal_min, interwal_min),
      updated_at   = now()
  where lead_id = p_lead_id and lock_token = p_token
  returning true;
$$;

-- „Odśwież szybko”: termin nie później niż p_at (wiersz powstaje, gdy brak).
create or replace function public.detect_bump(p_lead_id uuid, p_at timestamptz)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into public.detect_lead_state as s (lead_id, next_at)
  values (p_lead_id, p_at)
  on conflict (lead_id) do update
    set next_at = least(s.next_at, excluded.next_at), updated_at = now();
$$;

-- Zbiór leadów do rotacji, liczony w SQL (bez limitu 1000 PostgREST).
-- Interwał = minimum z przynależności:
--   job gebucht z anreise >= dziś-30 (Berlin)          → 15 min
--   active-set (ten sam filtr co fetchActiveLeads)       → p_aktiv_min
--   kandydat discovery (filtr fetchDiscoveryLeads)       → 360 min, tylko gdy p_discovery
-- Brakujące wiersze dochodzą z next_at = now(); zbędne (i niezablokowane) znikają;
-- next_at nigdy nie zostaje dalej niż now() + nowy interwał.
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
      next_at      = least(d.next_at, now() + make_interval(mins => s.interwal_min)),
      updated_at   = now()
  from _soll s
  where s.lead_id = d.lead_id
    and (d.interwal_min <> s.interwal_min
         or d.next_at > now() + make_interval(mins => s.interwal_min));
  get diagnostics v_przyciete = row_count;

  return query select v_dodane, v_usuniete, v_przyciete;
end;
$$;

-- Wszystkie terminy najpóźniej za p_max_min minut, rozrzucone losowo
-- (zmiana MM_EVENTS, spadek zdrowia odbioru).
create or replace function public.detect_spread(p_max_min integer)
returns integer
language sql
volatile
set search_path = ''
as $$
  with u as (
    update public.detect_lead_state
    set next_at = least(next_at, now() + random() * make_interval(mins => p_max_min)),
        updated_at = now()
    where next_at > now() + make_interval(mins => p_max_min)
    returning 1
  )
  select count(*)::integer from u;
$$;

-- ─── Lease trybów i alarmy ──────────────────────────────────────────────────

-- Start przebiegu trybu: token albo NULL, gdy poprzedni przebieg jeszcze trwa.
create or replace function public.detect_run_start(p_mode text, p_seconds integer)
returns uuid
language sql
volatile
set search_path = ''
as $$
  insert into public.detect_runs as r (mode, running_until, run_token, last_started_at)
  values (p_mode, now() + make_interval(secs => p_seconds), gen_random_uuid(), now())
  on conflict (mode) do update
    set running_until = excluded.running_until,
        run_token = excluded.run_token,
        last_started_at = excluded.last_started_at
    where r.running_until is null or r.running_until < now()
  returning r.run_token;
$$;

create or replace function public.detect_run_end(p_mode text, p_token uuid, p_ok boolean)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.detect_runs
  set running_until = null,
      run_token = null,
      last_ok_at = case when p_ok then now() else last_ok_at end
  where mode = p_mode and run_token = p_token;
$$;

-- Alarm wolno wysłać, gdy ten klucz nie poszedł w ostatnich p_minuten minut.
-- Przy nieudanej wysyłce klucz zwalnia detect_alarm_release.
create or replace function public.detect_alarm_claim(p_klucz text, p_minuten integer)
returns boolean
language sql
volatile
set search_path = ''
as $$
  with u as (
    insert into public.detect_alarme as a (klucz, gesendet_at)
    values (p_klucz, now())
    on conflict (klucz) do update set gesendet_at = excluded.gesendet_at
      where a.gesendet_at < now() - make_interval(mins => p_minuten)
    returning 1
  )
  select exists (select 1 from u);
$$;

create or replace function public.detect_alarm_release(p_klucz text)
returns void
language sql
volatile
set search_path = ''
as $$
  delete from public.detect_alarme where klucz = p_klucz;
$$;

-- ─── Odbiór strumienia: porcja wierszy + kursor w jednej transakcji ────────

-- p_rows: [{source, event_id, type, entity_id, customer_pk, job_offer_id, occurred_at, due_at}]
-- Duplikaty (ten sam source+event_id, np. sweep MM po godzinie) są pomijane.
create or replace function public.detect_queue_ingest(
  p_rows jsonb,
  p_cursor text,
  p_lag_ms bigint,
  p_leere integer
)
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare v_n integer;
begin
  insert into public.detect_queue (source, event_id, type, entity_id, customer_pk, job_offer_id, occurred_at, due_at)
  select r->>'source', r->>'event_id', r->>'type',
         nullif(r->>'entity_id', '')::bigint, nullif(r->>'customer_pk', '')::bigint,
         nullif(r->>'job_offer_id', '')::bigint, nullif(r->>'occurred_at', '')::timestamptz,
         (r->>'due_at')::timestamptz
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  on conflict (source, event_id) do nothing;
  get diagnostics v_n = row_count;

  update public.detect_queue_status
  set cursor_id = coalesce(p_cursor, cursor_id),
      lag_ms = p_lag_ms,
      leere_eintraege = leere_eintraege + coalesce(p_leere, 0),
      last_run_at = now(),
      updated_at = now()
  where id = 1;

  return v_n;
end;
$$;

-- ─── Mail C: rezerwacja wysyłki i wynik ─────────────────────────────────────

-- Rezerwacja przed wysyłką Mail C: tylko gdy jeszcze nie wysłany (NULL) albo
-- poprzednia próba padła ('failed'). false = ktoś już wysyła / wysłał → bez maila.
create or replace function public.mail_c_claim(p_lead_id uuid, p_application_id bigint)
returns boolean
language sql
volatile
set search_path = ''
as $$
  with u as (
    update public.lead_application_acceptances
    set mail_c_status = 'sending', mail_c_at = now(), mail_c_versuche = mail_c_versuche + 1
    where lead_id = p_lead_id and application_id = p_application_id
      and (mail_c_status is null or mail_c_status = 'failed')
    returning 1
  )
  select exists (select 1 from u);
$$;

-- Wynik: 'sent' | 'failed' po wysyłce; 'skipped_vermittler' | 'no_email' bez wysyłki
-- (ustawiane tylko, gdy jeszcze nic nie zapisano albo z 'sending').
create or replace function public.mail_c_finish(p_lead_id uuid, p_application_id bigint, p_status text)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.lead_application_acceptances
  set mail_c_status = p_status, mail_c_at = now()
  where lead_id = p_lead_id and application_id = p_application_id
    and (mail_c_status is null or mail_c_status = 'sending'
         or (mail_c_status = 'failed' and p_status <> 'failed'));
$$;

-- ─── Uprawnienia: tylko service_role ────────────────────────────────────────

do $$
declare f text;
begin
  foreach f in array array[
    'public.detect_claim()',
    'public.detect_lock(uuid)',
    'public.detect_release(uuid, uuid, text, timestamptz, integer)',
    'public.detect_bump(uuid, timestamptz)',
    'public.detect_sync_state(integer, boolean)',
    'public.detect_spread(integer)',
    'public.detect_run_start(text, integer)',
    'public.detect_run_end(text, uuid, boolean)',
    'public.detect_alarm_claim(text, integer)',
    'public.detect_alarm_release(text)',
    'public.detect_queue_ingest(jsonb, text, bigint, integer)',
    'public.mail_c_claim(uuid, bigint)',
    'public.mail_c_finish(uuid, bigint, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
