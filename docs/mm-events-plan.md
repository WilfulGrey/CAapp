# Plan: listonosz na zdarzeniach Mamamii (`ev:domain`)

Stan: wersja 6, 2026-12-01. Pętla krytyka: 7 → 5 → 2 → 2 → 0 poważnych (runda 5: „BRAK POWAŻNYCH PROBLEMÓW”); uwagi
średnie i drobne z rundy 5 wpisane. Nic z tego nie jest zbudowane.
Zdarzenie `job_offer.published` buduje MM (T-3507, lokalnie `mm-monolith` gałąź `feat/t-3507-job-offer-published-event`):
aktor `service_agency`, w `data`: `job_offer` (+`visibility`), `customer`, `service_agency`, `visible_caregiver_agencies`;
emitowane kolejką 5 s po otwarciu, nie w transakcji.

## Stan 2026-12-01 (PR #859)

Zmiana kolejności względem §11 (decyzja Michała: „podpiąć się pod strumień poprawnie”): PR 3, odbiór strumienia (PR 6)
i crony (PR 4) idą jednym PR-em, przetestowane na becie przed prodem. Odstępstwa od planu: mini-klient RESP zamiast
paczki `redis`; luka po `max-deleted-entry-id` zamiast `first-entry`; §5 pkt 5–6 (pomijanie Bewerbungen z wierszy
nie-due, wiersze `rotacja`) i interwał 120 min odłożone; crony z `timeout_milliseconds := 150000`. Wyniki testów na becie:
CLAUDE.md Registry #178.

## Stan 2026-12-14 (Registry #205)

Zbudowane §9 (przypomnienia biorą zdjęcie i stan z MM przy wysyłce, także `interest_reminder`; `refreshReminderPhotos`
usunięte z `detect`) i interwał 120 min z §2, §8, §10. Odstępstwa od planu:
- zdrowie odbioru liczy funkcja (`aktivInterwal` w `listonosz.ts`), nie SQL: `MM_EVENTS=live`, `last_ok_at` ≤ 10 min,
  `lag_ms` ≤ 5 min, `luka_at` starsza niż 60 min; RPC `detect_sync_state` dostaje gotową liczbę;
- zamiast `detect_spread` (ściągałby też leady discovery) terminy rozkłada sam `detect_sync_state` przy zmianie
  interwału: dłuższy ⇒ `ok_at + losowo 0..interwał`, krótszy ⇒ najpóźniej za losowe 0..15 min; zmianę widać w najbliższej
  minucie, bo każdy interwał ma własny lease synchronizacji (`sync`, `sync_120`);
- alarm „lead nie jest sprawdzany” (§8): po błędach `now − ok_at > 2 × interwal`, bez błędów `now − next_at > interwal`
  (+5 min zapasu) — przy stałym interwale ten sam próg, a skrócenie 120 → 15 nie alarmuje o leadach z nowym terminem.

Nadal otwarte: §5 pkt 5–6, sprzątanie z §11 pkt 8 (kod batcha i `anreise` w routerze, discovery po `job_offer.published`).

## 1. Cel i zasada

Dziś `detect-caregiver-events` co 15 min odpytuje GraphQL o wszystkich aktywnych klientów po kolei (281 leadów, ~0,7 s na
lead). Od 29.11 każdy przebieg kończy się 504 po 150 s; w dzień obsługuje 168–211 leadów. Retry akceptów, alarm i discovery
(za pętlą, `index.ts:356-389`) nie działają wcale (incydent `pr-12009`, 30.11). Szkoda w 14 dniach: klient `pr-11137` —
3 otwarte Bewerbungen bez maila (17023, 17026, 17063), 5 innych bez maila przed bookingiem przez zespół.

Po zmianie jest **jedna funkcja `odswiez(lead)`** (dzisiejszy `detect(lead)` + anreise + discovery dla leadów spoza
active-setu, prawda zawsze z GraphQL) i **dwa wyzwalacze**: wiersz kolejki zdarzeń z `ev:domain` (~1 min od zmiany) i rotacja
(rekonsyliacja, według terminu następnej wizyty per lead). Batch co 15 min, discovery w batchu, cron `anreise` i
`refreshReminderPhotos` znikają.

Fakty z produ Mamamii (`bin/db prod`, agencja 3, 14 dni): każda Bewerbung (157/157) i booking (23/23) złapany przez batch ma
zdarzenie w `outbox_events`; 940/940 klientów ma `customer_id = pr-<Customer.id>`; `AUTO_REJECT_ENABLED = false` (dry-run).

## 2. Stan per lead `detect_lead_state` (rotacja + blokada)

`lead_id` PK (FK `ON DELETE CASCADE`), `next_at`, `interwal`, `ok_at` (DEFAULT `now()`), `fehler_n`, `locked_until`,
`lock_token`. RLS bez polityk (na `leads` anon ma `UPDATE USING(true)`).

- **Interwał** (zapisany w wierszu) liczony po kroku 5 `odswiez`, gdy lustro `lead_jobs` jest świeże — minimum z przynależności:
  job `gebucht` z anreise ≥ dziś−30 → 15 min; active-set → 15 min przed włączeniem zdarzeń, 120 min po; kandydat discovery
  (filtr `index.ts:1722-1735`) → 6 h, po wydaniu `job_offer.published` — brak; nic → wiersz usuwany. Po wizycie
  `next_at = now() + interwal`.
- **Synchronizacja zbioru:** jedno RPC w SQL (`INSERT … SELECT` brakujących z `next_at = now()`, `DELETE` zbędnych poza
  zablokowanymi — nie przez PostgREST, który tnie wynik na 1000), w trybie `events` pod lease co 15 min. W tym samym RPC
  `next_at = LEAST(next_at, now() + nowy_interwal)`, więc lead przeniesiony do active-setu (odnowienie tokenu w portalu,
  ponowny submit, admin) nie czeka do 6 h. Zmiana `MM_EVENTS` albo spadek zdrowia crona A → `next_at = LEAST(next_at,
  now() + random(0..15 min))` dla wszystkich.
- **„Odśwież szybko”** = `next_at = LEAST(next_at, X)`: cap odłożył Bewerbungi → `now() + 15 min`; anreise „świeże” →
  `updated_at + 11 min`; reaktywacja `folge_einsatz` → `now()`.
- **RPC:** `detect_claim()` — `FOR UPDATE SKIP LOCKED` na **jednym** leadzie z najmniejszym `next_at <= now()` i
  `locked_until IS NULL OR < now()`, ustawia blokadę (5 min, `lock_token`); `detect_lock(lead_id)` — to samo dla konkretnego
  leada (upsert, gdy wiersza brak); `detect_release(lead_id, token, wynik)`: `ok` → `ok_at = now()`, `fehler_n = 0`;
  `fehler` → `fehler_n + 1`; `odroczone` (termin, akcept < 15 min) → bez zmian liczników. TTL 5 min > 150 s (gateway ubija
  workera razem z 504 — zmierzone 30.11). Kilka leadów z tym samym `mamamia_customer_id` — każdy osobno.

## 3. Kolejka zdarzeń `detect_queue`

Zdarzenia Mamamii (+ wiersze `source='rotacja'`, §5 pkt 6). `source`, `event_id` (UNIQUE razem), `type`, `entity_id`,
`customer_pk`, `job_offer_id`, `occurred_at`, `received_at`, `due_at`, `processed_at`, `attempts`, `last_error`. Bez payloadu.
Lead rozwiązywany przy przetwarzaniu. Retencja: przetworzone > 30 dni kasowane raz na dobę (tryb `events`).

| Zdarzenie | `due_at` |
|---|---|
| `application.created`, `application.reapplied`, `interest.created` | +10 min (rekruterzy zdejmują pomyłki w 1–8 min — 11 z 23 nie zamailowanych w 14 dniach) |
| `application.rejected`, `confirmation.created`, `confirmation.rejected`, `job_offer.published` | od razu |
| `confirmation.dates_changed`, `confirmation.travel_info_changed` | +10 min (Registry #119) |

Agencja: `job_offer.published` z `data.service_agency`, pozostałe z `actors.service_agency.agency.id`; brak aktora → wiersz
zostaje (filtrem jest istnienie leada). Klient bez leada → wiersz zamknięty, zbiorczo. Duplikat ze sweepa odbija UNIQUE.

## 4. Tryby i crony (każdy tryb = własny wpis pg_cron, gotcha #16)

Sekrety nieustawione = `aus` (`MM_EVENTS`, `MAIL_C_NACHHOLEN`; wzorzec `anreiseModus`, `anreise.ts:148-151`).

Tryby `events` i `retry`: lease „jeden przebieg trybu naraz” (`detect_runs(mode PK, running_until, last_ok_at)` przez RPC;
zajęte → 200 `{busy: true}`); termin `deadline = start + 100 s` przekazywany obiektem przez całą ścieżkę. **Odczyty** (GraphQL,
storage, `contract-pdf`) dostają `signal` z `min(20 s, deadline − now)` (nowy opcjonalny parametr `mamamiaRequest`; onboard
i proxy bez zmian). **Mutacje nigdy nie są przerywane w locie** (abort mutacji = ślepe ponowienie `StoreConfirmation`,
`acceptanceSync.ts:816-822`) — przed każdą (także każdą próbą w pętli) sprawdzenie „zostało ≥ 30 s”, inaczej
`deferred_deadline` (bez alarmu). Nowego leada nie bierze się przy < 30 s. Alarmy na końcu przebiegu (§8). `last_ok_at` na końcu.

| Tryb | Cron | Co robi |
|---|---|---|
| `events` | co minutę | wiersze kolejki due (po kliencie, `detect_lock`), potem rotacja (`detect_claim` w pętli), sync zbioru co 15 min |
| `retry` | co 5 min | `retryAcceptanceSyncs` w kolejności „bez potwierdzenia, najnowsze”; co 5 min wszystkie wiersze pending młodsze niż 1 h (i starsze niż 7 min — łańcuch `sync-acceptance`), starsze raz na godzinę; blokada leada |
| `{}` (batch) | `*/15` do PR 4 | bez zmian w logice (bez lease i terminu), ale `detect_lock` per lead; pisze `detect_runs('batch')` |
| cron A (Render) | co minutę | odbiór strumienia (§6) + krzyżowy watchdog (§8) |

Router: `{}`/puste (batch) i `{mode:"anreise"}` zostają aż do PR 7 (potrzebne migracji rollback); dalej `events`, `retry`,
`{lead_id}`; inne → 400. `{lead_id}` przy zajętej blokadzie → 409.

## 5. `odswiez(lead, wiersze)`

1. Blokada (z `detect_claim` albo `detect_lock`); zajęta → nic. Wiersze leada czytane **pod blokadą**.
2. Lead spoza active-setu: discovery 1:1 jak `discoverFolgeEinsaetze` (`index.ts:455-467`): zawsze `upsertLeadJobs` +
   `stampLeadJobsChecked`; job `geplant` → `folge_einsatz` + `folge_einsatz_detected`.
3. **Anreise z danych:** dla każdego jobu `gebucht` leada z anreise ≥ dziś−30 (z lustra świeżego po kroku 2/5, bez filtra
   statusu — także `nicht_interessiert`, jak dziś `index.ts:1940-1953`), gdy lead ma token — logika `meldeAnreisen` 1:1 z
   `ANREISE_MAILS` aus/test/live i osobnym stanem test/live (`index.ts:513-533`). „Świeże” (`anreise.ts:122`) →
   `next_at = LEAST(next_at, updated_at + 11 min)`.
4. `nicht_interessiert` → stop (wiersze due zamknięte).
5. `detect(lead)`, jeśli lead jest (już) w active-secie. Pomija `application_id`/`interest_id` z wierszy nie-due — poza
   przebiegiem seedującym (pierwszy skan joba `gebucht`, Registry #25: tam seed zostaje seedem).
6. W `live` Bewerbunga/zainteresowanie z `notify=true`, nieznane i bez wiersza w kolejce (rotacja wyprzedziła zdarzenie)
   nie dostaje maila od razu: powstaje wiersz `source='rotacja'`, `due_at = now() + 10 min`.
7. `detect` zwraca `kompletny`: `false` przy degradacji `Customer.job_offers` (`index.ts:921-924`), `job_scan_errors`,
   `bridge_errors`, błędzie Annahme lub anreise, przerwanym odczycie; **nie** przy `skipped_no_caregiver_data` (trwałe
   pominięcie, log raz). Cap 3 maili/job: `notifyBudget--` dopiero po udanym POST; odłożone → ich wiersz `due_at = now() +
   15 min` bez `attempts`, lead `next_at = LEAST(…, now() + 15 min)`. Przerwany odczyt liczników Bewerbungen
   (`leadJobsSync.ts:144-150`) → bez upsertu kolumny `bewerbungen`.
8. Sukces → zamknięte tylko **due** wiersze wczytane pod blokadą (nie-due tylko do odczytu); `release(ok)`.
   Porażka → due wiersze `attempts + 1`, `due_at = now() + 2^attempts min`; `attempts >= 6` → zamknięty z `last_error`;
   `release(fehler)`. Wiersz `application.created` zamyka się też, gdy job poza skanem albo Bewerbung bez `caregiver_id`.

## 6. Cron A — odbiór (prodowy kostenrechner, Render Frankfurt, ten sam workspace co `mm-mailer`)

pg_cron co minutę → `POST /api/mm-events` (Bearer service-role, `timingSafeEqual`, guard `laeuft`), wzorzec `portal-abholen`.
- Klient `redis` v5, `rediss://` z `MM_EVENTS_REDIS_URL`; `client.on('error')`, `reconnectStrategy: false`, timeouty 5/10 s,
  `destroy()` w `finally`. Brak zmiennej = 200 `{dormant: true}`.
- **Bez grupy konsumentów — własny kursor** (decyzja 2026-12-01). Konto tylko do odczytu `~ev:domain`
  (`xread xrange xinfo`); nic w strumieniu nie zmieniamy, MM niczego nie zakłada.
- Kursor = `detect_queue_status.cursor_id` (ID ostatniego przepisanego wpisu). Pierwszy start: kursor = ostatnie ID strumienia
  (`XINFO STREAM`), czyli czytamy tylko nowe; zaległe nadrabia rotacja.
- Przebieg: `XREAD COUNT 200 STREAMS ev:domain <cursor>` w pętli do pustego wyniku albo 20 s. Każda porcja: `routeEvent`
  (czysta, nigdy nie rzuca) → upsert wierszy do kolejki → dopiero potem przesunięcie kursora na ostatnie ID porcji (jedna
  transakcja RPC). Padnięcie między zapisem a kursorem = ponowny odczyt tej porcji, duplikaty odbija UNIQUE
  `(source, event_id)`. Błąd zapisu = kursor stoi, następny przebieg czyta to samo. Wpis z pustymi polami → pominięty + licznik.
- **Wykrywanie utraty:** przed odczytem `XINFO STREAM`: jeśli `first-entry` strumienia jest nowszy niż kursor, wpisy między
  nimi przycięto (`MAXLEN ~20000`) — alarm „luka w zdarzeniach” i kursor przeskakuje na `first-entry` (rotacja nadrabia).
- `detect_queue_status`: `cursor_id`, `last_run_at`, `last_ok_at` (udany przebieg do pustego wyniku), `lag_ms` (czas
  ostatniego ID strumienia minus czas kursora — ID Redisa zawiera milisekundy), `luka_at`, licznik pustych wpisów,
  `last_error`.

## 7. Mail C bez dubla i bez dziury

Dziś bridge przy akcepcie z portalu: upsert → `sync-acceptance` (do 25 s, `StoreConfirmation`) → insert
`application_accepted_internal` → maile (fire-and-forget, `route.ts:1547-1590`). W oknie przychodzą `confirmation.created`
i `application.rejected` innych Bewerbungen, a Annahme-Detektor (`index.ts:1062-1117`) wysłałby drugi Mail C. Gdy bridge
padnie po upsercie (30.11) albo między insertem a wysyłką — Mail C nie wychodzi nigdy, bez śladu.

- **Bridge (PR 2, wdrażany pierwszy):**
  - kolumny `mail_c_status` (`sending` | `sent` | `failed` | `skipped_vermittler` | `no_email`), `mail_c_at`,
    `mail_c_versuche` na `lead_application_acceptances`; zapis `job_id` akceptu (kolumna istnieje; mapowanie job →
    `lead_jobs.id` jak `route.ts:572-587`);
  - przed wysyłką Mail C (obie ścieżki) **claim**: `UPDATE … SET mail_c_status='sending', mail_c_at=now(),
    mail_c_versuche = mail_c_versuche + 1 WHERE … AND (mail_c_status IS NULL OR mail_c_status='failed') RETURNING`;
    brak wiersza = ktoś już wysyła/wysłał → bez maila; po wysyłce `sent`/`failed`;
  - `application_accepted_internal` z liczbowym `application_id`, bez `signatur` i `contract` → 400, nigdy upsert;
  - **osobny typ zdarzenia `application_accepted_nachgeholt`** (stary bridge odpowie „invalid event”, `route.ts:873`, zamiast
    nadpisać akcept): bez bloku upsert/sync, metadane z wiersza (`contract_patient`, `contract_contact`, `contract_snapshot` →
    `contract`, `signatur`, `job_id`), PDF kanoniczny z bucketu albo jeden render z `signed_at` wiersza
    (`getOrCreateCanonicalContract`), **synchroniczny insert `lead_events`** (z `application_id`) przed 200, claim, Mail C
    i mail do zespołu z oznaczeniem „nachgeholt”;
  - błąd insertu `lead_events` przy `application_accepted_internal` **i** `application_received` (`route.ts:1251` dziś go
    ignoruje, a to jedyna kotwica dedupe) → jedna powtórka; dalej błąd → maile mimo to, 200, alarm.
- **Detect (za `MAIL_C_NACHHOLEN=an`, włączanym po wdrożeniu frontu):**
  - akcepty portalowe zaakceptowane po wdrożeniu frontu (próg w kodzie) klasyfikowane **przed** Guardem 1 Annahme-Detektora
    (`index.ts:1072`), per wiersz akceptu (dedupe po `application_id`, nie po (job, opiekunka)):
    `sent`/`skipped_*`/`no_email` → nic; `NULL` i < 15 min → `odroczone`; `NULL` i ≥ 15 min albo `failed` z
    `mail_c_versuche < 3` → `application_accepted_nachgeholt`; `failed` ≥ 3 albo `sending` starszy niż 15 min → tylko alarm
    (wynik nieznany, bez ponownej wysyłki);
  - przypisanie `final_confirmation` do akceptu: osobny odczyt `final_confirmation.application_id` tylko w detect (pole
    sprawdzone w `SYNC_CUSTOMER_QUERY`, `acceptanceSync.ts:190`; nie w `GET_CUSTOMER_JOB_OFFERS`, gotcha #16) +
    wyeksportowany `gehoertZurRow` (`acceptanceSync.ts:678-682`); job wiersza z `row.job_id` (także w kopii w `sync-acceptance`
    zamiast `fetchAcceptanceJobOfferId`, który po crashu nie ma czego czytać);
  - dane opiekunki do Mail C: osobny odczyt (imię, zdjęcie, stopień); brak imienia → `fehler`, nie trwałe pominięcie.
- **Runbook:** przed każdym rollbackiem kostenrechnera `MAIL_C_NACHHOLEN=aus`.

## 8. Alarmy i widoczność

- Kanał w Edge: SMTP z Vaulta (`npm:nodemailer@6.9.10` + RPC `get_smtp_config`, jak `daily-analytics-report`) z timeoutami
  ≤ 10 s; adresaci z `DETECT_ALARM_RECIPIENTS` przez `Deno.env.get` (brak = tylko log; bez zaszytych adresów zapasowych; do 04.12.2026 `DAILY_REPORT_RECIPIENTS`).
  `detect_alarme(klucz PK, gesendet_at)`: klucz przejmowany „raz na godzinę”, zwalniany przy błędzie wysyłki. Alarmy per lead
  = jeden digest na godzinę (top-N z `fehler_n`); lead z `fehler_n ≥ 12` raz jako „kwarantanna” i poza licznikiem głównym.
- Klucze: liczba leadów (bez kwarantanny) z `now − ok_at > 2 × interwal` (interwał z wiersza) plus leady w kwarantannie > 0 (Registry #188); odbiór: `lag_ms` > 15 min
  albo nowa `luka_at`; `last_run_at` crona A > 10 min (przy
  `MM_EVENTS ≠ aus`); wiersze > 15 min po `due_at`; w `live`: wiersz `rotacja` bez wiersza MM po 15 min; `mail_c_status`
  `failed` po 3 próbach albo `sending` > 15 min. Wyciszenie wyłącznie przy `MM_EVENTS=aus`.
- **Watchdogi:** od 04.12.2026 (Registry #192) proces kostenrechnera na Renderze co 5 min czyta `detect_runs` przez PostgREST
  (service key z env Rendera, `instrumentation-node.ts` → `lib/wachhund.ts`) i alarmuje przez SMTP kostenrechnera — niezależnie
  od pg_cron, pg_net i Vaulta. Harmonogram GitHub Actions (`detect-watchdog.yml`) w forku nie startuje, plik zostaje do testów ręcznych.
- Poranny raport: zawsze linia z powyższymi liczbami (wzorzec Registry #82/#129).
- Interwał 120 min tylko gdy `MM_EVENTS=live`, `lag_ms` w normie, brak luki w ostatniej godzinie i cron A świeży;
  inaczej 15 min.

## 9. Przypomnienia bez `refreshReminderPhotos`

Osobny PR przed przejściem na 120 min. Wysyłka bierze świeże dane z MM (URL-e żyją 30 min): Bewerbung — `bewerbungStand.ts`
dostaje zdjęcie (promo → retouched → avatar, jak `index.ts:1602`); `interest_reminder` — odczyt `JobOffer.interests`:
zainteresowanie nadal istnieje (inaczej anuluj — `Interest::destroy` nie ma zdarzenia, klasa Registry #124) i świeże zdjęcie.

## 10. Wyłącznik `MM_EVENTS = aus | schatten | live`

Sekret Supabase, czytany przy każdym wywołaniu; brak = `aus`. `aus`: tryb `events` tylko rotacja (interwał 15).
`schatten`: wiersze kolejki zamykane bez pracy. `live`: pełne przetwarzanie; interwał 120 tylko przy zdrowym cronie A.

## 11. Wdrożenie

1. **PR 1 — schemat:** `detect_lead_state`, `detect_runs`, `detect_alarme`, `detect_queue`, `detect_queue_status`, RPC
   (claim, lock, release, sync zbioru, lease, alarm), kolumny `mail_c_*` na `lead_application_acceptances`. Addytywne.
   Staging przez CI, prod `apply-migrations.sh`.
2. **PR 2 — bridge (§7, część bridge):** merge = front na prod. Wstecznie zgodny (stary detect nie wysyła nowego typu).
   Zapisać czas wdrożenia frontu (próg samoleczenia).
3. **PR 3 — funkcja:** router, tryby `events`/`retry`, `odswiez`, blokady (także w batchu `{}`), lease, terminy (także w
   `acceptanceSync`, bez abortu mutacji), `kompletny`, anreise z danych, discovery w `odswiez`, alarmy, watchdog GitHub Actions.
   `MM_EVENTS=aus`, `MAIL_C_NACHHOLEN` nieustawiony. Edge fn na prod (git fetch + diff, jak w CLAUDE.md). Smoke ręczny:
   `{"mode":"events"}` i `{"mode":"retry"}` → 200, `detect_runs.last_ok_at` świeże.
4. **PR 4 — crony, tego samego dnia:** jedna migracja: dodaj `events` (co minutę) i `retry` (co 5 min), usuń cron batcha
   `*/15` i cron `anreise`. Migracja ma strażnika: `RAISE EXCEPTION`, jeśli brak `detect_runs('batch').last_started_at` z ostatnich
   30 min (nie `last_ok_at`: stary batch ginie na 150 s przed `runEnd`) (dowód, że na prodzie jest nowy kod — inaczej stary kod potraktowałby nowe body jak batch co minutę). Aplikować
   w minutach :03–:06 (po zakończonym batchu). Przygotowana migracja rollback (jedna: zdejmuje `events`+`retry`, przywraca
   batch+`anreise`, ten sam strażnik). **To kończy incydent:** każdy lead co 15 min, bez 504, retry i alarmy działają.
   Test przed: „lead aktywny z jobem `gebucht` dostaje anreise przy `MM_EVENTS=aus`”. Potem `MAIL_C_NACHHOLEN=an`.
5. **PR 5 — przypomnienia (§9).**
6. **PR 6 — cron A + trasa w kostenrechnerze**, `MM_EVENTS=schatten`: porównanie po kluczu (`application_id` ↔ `entity_id`,
   (job, opiekunka) dla zainteresowań, `confirmation_id`), nie po czasie: każde
   `application_received`/`caregiver_interest_shown`/`application_accepted_internal` z detect ma parę w kolejce. Wykluczenia:
   seedy, „Vertrag nachträglich”, rekordy sprzed pierwszego startu kursora. 7 dni; `caregiver_arrival_scheduled` liczone dłużej.
7. **Przełączenie:** `MM_EVENTS=live`. Discovery (interwał 6 h) usunięte dopiero po wydaniu `job_offer.published` na prod.
8. **PR 7 — sprzątanie** po 2 tygodniach: kod batcha i `anreise` w routerze, `refreshReminderPhotos`, poller anreise,
   discovery w batchu.

Staging: wiersze kolejki można wstrzyknąć ręcznie; rotacja działa bez strumienia.

## 12. Testy

- Vitest: `routeEvent` (kształty z `mail-events.md` i z T-3507), konsument z fałszywym Redisem (kursor przesuwany dopiero po
  zapisie; błąd zapisu = kursor stoi; ponowny odczyt porcji nie dubluje wierszy; pierwszy start od końca strumienia; luka:
  `first-entry` nowszy niż kursor → alarm + przeskok; pusty wpis; `lag_ms`), watchdog, bridge (`application_accepted_nachgeholt`: bez upsertu, metadane
  i PDF z wiersza, insert przed 200; claim `sending` — drugi równoległy nie wysyła; hardening 400; błąd insertu → maile +
  200 + alarm, także dla `application_received`).
- Deno: router (`{}`, `anreise` zostają; `{mode:"x"}` → 400), `detect_claim` (SKIP LOCKED, blokada logiczna, najmniejszy
  `next_at`, `release` z wynikami), sync zbioru (`LEAST` przy skróceniu interwału, nie kasuje zablokowanych), lease, termin
  (signal w odczytach, mutacje nieprzerywane, brak mutacji < 30 s, `deferred_deadline` bez alarmu), `kompletny`, cap, backoff,
  zamykanie tylko due, wiersz `rotacja` tylko przy `notify=true`, seed nie zamienia się w mail, anreise z danych (lead aktywny
  z jobem `gebucht`; `nicht_interessiert` z jobem `gebucht`; tryby `ANREISE_MAILS`; „świeże” → `next_at`), discovery w
  `odswiez` (upsert lustra zawsze), §7 na **nagranej odpowiedzi z produ** (portal-akcept + `application.rejected` w oknie →
  jeden Mail C; bridge padł przed insertem → `nachgeholt` po 15 min → Mail C z PDF; padł po insercie bez maila → `nachgeholt`;
  `sending` > 15 min → tylko alarm; druga opiekunka na tym samym jobie; próg daty), alarm „liczba leadów ponad próg” vs jeden
  lead w kwarantannie.

## 13. Dokumentacja

CLAUDE.md: gotcha #16, Registry, „Kluczowe pliki”; `docs/customer-portal-flow.md`; `docs/vertrag-flow.md`
(`application_accepted_nachgeholt`, `mail_c_status`); ONBOARDING (`MM_EVENTS_REDIS_URL`, `MM_EVENTS`, `MAIL_C_NACHHOLEN`,
sekrety watchdoga w GitHub Actions).

## 14. Poza zakresem (świadomie)

- Istniejący dubel Mail C przy „Vertrag nachträglich” (zdarzenie detektora bez `application_id`) — osobny fix.
- Auto-reject 72 h w dry-runie; przy włączeniu precyzja = interwał rotacji.
- Wiek Bewerbung przez `created_at` w zapytaniu list — nie dodajemy (lekcja 11.07); zostaje okno z kolejki i wiersze `rotacja`.
- Akcepty sprzed wdrożenia bez Mail C — nie leczymy automatycznie (próg daty); przypadek 30.11 naprawiony ręcznie.

## 15. Pytania do MM

1. Konto tylko do odczytu `ev:domain` (prod, beta) — hasło jest (Michał, 2026-12-01); trafia jako `MM_EVENTS_REDIS_URL`
   do Render dopiero w PR 6. Grupa konsumentów niepotrzebna (własny kursor).
2. ~~Czy betowy NLB wpuści `kostenrechner-staging` (Oregon)?~~ Rozwiązane 2026-12-01: staging przeniesiony do Frankfurtu (`srv-dc7dms6k1f9s73dfjnpg`).
