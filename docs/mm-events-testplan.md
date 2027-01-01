# Plan testów: listonosz na zdarzeniach (do `docs/mm-events-plan.md`, wersja 6 + własny kursor)

Cel: każdy krok wdrożenia sprawdzony tak, żeby klient nie dostał maila podwójnie, nie stracił maila, żeby żaden podpisany
akcept nie został nadpisany i żeby nic nie padło po cichu. Każdy krok ma: testy automatyczne (CI), próbę na stagingu, kryteria
„idziemy dalej / cofamy” na prodzie.

## 0. Stan wyjściowy (zapisać przed PR 1)

Zrzut liczb z produ za ostatnie 7 dni i z 01.12 (do porównania po każdym kroku). Zapytania w `scripts/mm-events-checks.sql`.

| Miara | Źródło |
|---|---|
| `application_received` na godzinę (bez seedów) | `lead_events` |
| maile wysłane wg typu (Mail B, Erinnerungen, `interest_reminder`, Mail C, anreise) | `lead_events` `email_*_sent`, `scheduled_emails` |
| przebiegi batcha: 200 vs 504 na godzinę | logi bramki Supabase |
| akcepty bez potwierdzenia w MM > 15 min | `lead_application_acceptances` |
| **złoty test pokrycia**: każda Bewerbung z outboxu MM (agencja 3) dla klienta z aktywnym leadem ma `application_received` w ciągu 30 min albo została zdjęta wcześniej | `bin/db prod` (outbox) × `lead_events` |

Dziś złoty test pokazuje dziury (`pr-11137`). Po kroku 4 ma pokazywać 0 dziur — to główny dowód, że naprawa działa.

## 1. Niezmienniki (sprawdzane po każdym kroku, na stagingu i na prodzie)

Wszystkie jako zapytania SQL w `scripts/mm-events-checks.sql`, wynik ma być 0:
1. **Brak dubla Mail B:** `application_id` z więcej niż jednym `application_received` bez `seeded`.
2. **Brak dubla Mail C:** akcept (`application_id`) z więcej niż jednym wysłanym Mail C (po PR 2: `mail_c_status`; przed:
   logi bridge'a).
3. **Brak nadpisanego akceptu:** wiersz akceptu, któremu po wdrożeniu zmienił się `signed_at`, `signed_ip`, `signatur` albo
   `contract_snapshot` (porównanie ze zrzutem z kroku 0).
4. **Brak cichej utraty:** złoty test pokrycia (tabela wyżej).
5. **Brak dubla anreise:** więcej niż jeden mail o przyjeździe dla tego samego stanu (`arrival_key`).
6. **Akcepty dokończone:** wiersz akceptu bez potwierdzenia w MM starszy niż 15 min (poza świadomie wstrzymanymi).
7. **Zdrowie:** `detect_runs.last_ok_at` każdego trybu świeży (≤ 3× rytm); brak 504 w crone `detect-caregiver-events`.

## 2. Testy automatyczne (CI, blokują merge)

Lista z §12 planu. Dodatkowo przy każdym PR:
- istniejące testy bez zmian zielone (vitest, deno ×5, typecheck project 3);
- testy niezmienników na fake'ach: dwa równoległe `odswiez` tego samego leada → jeden Mail B; `application_accepted_nachgeholt`
  dwa razy → jeden Mail C; stary format body (`{}`, `{mode:"anreise"}`, `{lead_id}`) → zachowanie jak przed zmianą;
- §7 (Mail C) na nagranej odpowiedzi z produ (anonimizowanej), nie na ręcznie złożonym fake'u.

## 3. Staging — scenariusze (beta Mamamia, agencja 18, adresy `m.kepinski+<tag>@mamamia.app`)

Przygotowanie: 3 testowe leady przez Kostenrechner staging (formularz pacjenta zapisany, klient aktywny w MM). Wklejki
(Bewerbungen) i bookingi z panelu robi Michał na becie albo przez MCP Mamamii. Każdy scenariusz: oczekiwany wynik + gdzie
sprawdzić (mail w skrzynce aliasu, `lead_events`, MM).

| # | Scenariusz | Oczekiwane | Krok |
|---|---|---|---|
| S1 | Nowa Bewerbung | jeden Mail B; przy rotacji ≤ 15 min, przy zdarzeniach po 10–12 min | 4, 7 |
| S2 | Bewerbung zdjęta po 3 min | brak maila (zdarzenia); przy rotacji jak dziś (zależnie od trafienia) | 7 |
| S3 | 5 Bewerbungen na jeden job naraz | 3 maile, pozostałe 2 po ~15 min, bez dubli | 4, 7 |
| S4 | Akcept w portalu | potwierdzenie w MM, jeden Mail C z PDF, mail do zespołu; detektor nic nie dosyła | 2, 4, 7 |
| S5 | „Padnięty bridge”: wiersz akceptu bez zdarzenia (wstawiony SQL-em na stagingu) | retry robi potwierdzenie w MM, po 15 min `nachgeholt` → jeden Mail C z PDF z **oryginalnym** czasem podpisu; `signed_at` bez zmian | 4 (`MAIL_C_NACHHOLEN=an`) |
| S6 | Booking z panelu SA | jeden Mail C (poziom joba) od detektora | 4, 7 |
| S7 | Dane przyjazdu w panelu (`ANREISE_MAILS=test`) | mail testowy do zespołu po ≥ 10 min stabilności; zmiana danych → drugi mail; ten sam stan → nic | 4, 7 |
| S8 | Lead zamknięty, nowy job opublikowany (`job_offer.published`) | lead `folge_einsatz`, job w `lead_jobs`, portal pokazuje job | 6–7 |
| S9 | Zainteresowanie, potem wycofane przed przypomnieniem | mail o zainteresowaniu; przypomnienie anulowane przy wysyłce | 5 |
| S10 | Lead `nicht_interessiert` dostaje Bewerbung i dane przyjazdu | brak maila o Bewerbung; mail o przyjeździe jak dziś | 4 |
| S11 | Lead od pośrednika (Vermittler) | brak maili do klienta | 4 |
| S12 | `{lead_id}` ręcznie w trakcie przetwarzania tego leada | 409, brak dubla | 3 |
| S13 | Router: `{}`, `{mode:"anreise"}`, `{mode:"x"}` | batch, anreise, 400 | 3 |
| S14 | Alarmy: zatrzymany cron A, kursor cofnięty przed najstarszy wpis, wiersz po terminie | jeden mail alarmowy na klucz na godzinę; poranny raport pokazuje liczby | 3, 6 |
| S15 | Migracja rollback | batch i anreise wracają, `events`/`retry` znikają, brak równoległych przebiegów | 4 |
| S16 | Stary kostenrechner + `application_accepted_nachgeholt` | 400 „invalid event”, akcept nietknięty | 2 |

Staging stoi we Frankfurcie (od 2026-12-01, jak prod), więc betowy NLB go wpuszcza. Gdyby jednak nie dostał się do betowego Valkey: scenariusze zdarzeń (S1, S2, S3, S8) z wierszami wstawionymi
ręcznie do kolejki (tryb `events` nie zależy od strumienia); sam odbiór (cron A) testowany na prodzie w trybie `schatten`.

## 4. Prod — kroki, kryteria, cofanie

| Krok | Przed | Po wdrożeniu (obserwacja) | Idziemy dalej, gdy | Cofamy, gdy | Jak cofnąć |
|---|---|---|---|---|---|
| PR 1 schemat | dry-run `apply-migrations.sh` | tabele i RPC istnieją | brak błędów | błąd migracji | migracja w transakcji — nic się nie zmienia |
| PR 2 bridge | S4, S16 na stagingu zielone | 24 h: niezmienniki 1–3, każdy nowy akcept ma `mail_c_status` | 0 naruszeń, wszystkie akcepty `sent` | podwójny/brakujący Mail C, błąd 400 przy zwykłym akcepcie | revert PR (front auto) |
| PR 3 funkcja | S12, S13 na stagingu; smoke `{"mode":"events"}`/`retry` na prodzie → 200 | batch działa jak wcześniej (crony bez zmian) | `detect_runs` zapisywane, brak nowych błędów | inne odpowiedzi batcha niż przed | redeploy poprzedniej wersji funkcji z tagu |
| PR 4 crony | S1, S3–S7, S10, S11, S15 na stagingu; strażnik migracji | 2 h i 24 h: niezmienniki 1–7, złoty test = 0 dziur, liczby maili w normie vs krok 0 | wszystko 0, brak 504 | dubel, dziura, brak maili danego typu, 504 | migracja rollback (gotowa) |
| `MAIL_C_NACHHOLEN=an` | S5 na stagingu | każde `nachgeholt` sprawdzone ręcznie przez 3 dni | tylko prawdziwe przypadki | dosyłka przy akcepcie, który miał Mail C | sekret `aus` |
| PR 5 przypomnienia | S9 na stagingu | 24 h: przypomnienia ze zdjęciem, anulowania z powodem | brak maili z inicjałami tam, gdzie zdjęcie jest | wzrost błędów wysyłki | revert + redeploy funkcji |
| PR 6 odbiór (`schatten`) | hasło w Render; S14 | 7 dni porównania po kluczu (§11 planu) | 100 % par, `lag_ms` w normie, brak luk | brak par, luki | `MM_EVENTS=aus`, zmienna usunięta |
| `live` | porównanie 100 % | 24 h i 7 dni: niezmienniki, złoty test, opóźnienie Mail B (cel: 10–12 min) | wszystko w normie | dziury lub duble | `MM_EVENTS=aus` (rotacja wraca do 15 min w ≤ 15 min) |

Okno wdrożenia PR 4: dzień roboczy, rano, minuty :03–:06; ktoś (Michał) dostępny przez 2 h na obserwację.

## 5. Kto co robi

- Claude: kod, testy automatyczne, zapytania niezmienników, staging (leady, SQL, logi), porównania, raport po każdym kroku.
- Michał: wklejki i bookingi w panelu bety, merge, sekrety (Valkey, `MAIL_C_NACHHOLEN`, `MM_EVENTS`), decyzja „idziemy dalej”
  po każdym kroku na prodzie.
