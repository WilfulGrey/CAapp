-- Niezmienniki wdrożenia „listonosz na zdarzeniach” (docs/mm-events-testplan.md §1).
-- Każde zapytanie ma zwrócić 0 wierszy (albo liczbę 0). Okno: ostatnie 24 h, zmień `interval` w razie potrzeby.
-- Uruchamianie: Management API (`/v1/projects/<ref>/database/query`) albo SQL editor. Tylko odczyt.

-- 1. Dubel Mail B: ta sama Bewerbung zgłoszona klientowi więcej niż raz.
select metadata->>'application_id' as application_id, lead_id, count(*) as n
from lead_events
where event_type = 'application_received'
  and coalesce(metadata->>'seeded', 'false') <> 'true'
  and metadata ? 'application_id'
  and created_at > now() - interval '24 hours'
group by 1, 2
having count(*) > 1;

-- 2. Dubel Mail C: więcej niż jedno zdarzenie akceptu dla tej samej Bewerbung.
select lead_id, metadata->>'application_id' as application_id, count(*) as n
from lead_events
where event_type = 'application_accepted_internal'
  and metadata ? 'application_id'
  and created_at > now() - interval '24 hours'
group by 1, 2
having count(*) > 1;

-- 3. Odcisk akceptów (porównać z odciskiem z dnia 0; różnica = nadpisany akcept).
select lead_id, application_id,
       md5(coalesce(signed_at::text, '') || coalesce(signed_ip, '') || coalesce(signatur, '') ||
           coalesce(contract_snapshot::text, '')) as odcisk
from lead_application_acceptances
order by lead_id, application_id;

-- 5. Dubel maila o przyjeździe: ten sam stan zgłoszony więcej niż raz.
select lead_id, mamamia_job_offer_id, metadata->>'confirmation_id' as confirmation_id,
       metadata->>'arrival_key' as arrival_key, coalesce(metadata->>'test', 'false') as test, count(*) as n
from lead_events
where event_type = 'caregiver_arrival_scheduled'
  and created_at > now() - interval '24 hours'
group by 1, 2, 3, 4, 5
having count(*) > 1;

-- 6. Akcepty bez potwierdzenia w Mamamii dłużej niż 15 min (z ostatnich 30 dni).
select lead_id, application_id, accepted_at, mamamia_sync_alerted_at
from lead_application_acceptances
where signatur is not null
  and mamamia_confirmed_at is null
  and accepted_at < now() - interval '15 minutes'
  and accepted_at > now() - interval '30 days';

-- 7a. Zdrowie (przed PR 3): odpowiedzi crona detect z pg_net (trzymane ~6 h).
select status_code, count(*) as n
from net._http_response
where created > now() - interval '6 hours'
  and content::text like '%"mode"%'
group by 1;
