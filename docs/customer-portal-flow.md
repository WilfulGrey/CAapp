# Customer portal flow — kostenrechner → CAapp → mamamia

Dokument referencyjny: dokładny przepływ danych od momentu, w którym klient
otwiera kalkulator Primundus, do momentu w którym CAapp zaproszenie pielęgniarki
trafia do mamamii. Jeden source of truth — jeśli kod się rozjedzie z tym
dokumentem, dokument do aktualizacji.

Stan kodu: `integration/mamamia-onboarding`, ostatnie sweepy K1–K7 (kwiecień–maj 2026).

---

## Spis treści

1. [Architektura — schemat blokowy](#architektura--schemat-blokowy)
2. [Stage A: kostenrechner (`project 3/`)](#stage-a-kostenrechner-project-3)
3. [Wiersz `leads` po Stage A](#wiersz-leads-po-stage-a)
4. [Stage B: CAapp boot (`src/`)](#stage-b-caapp-boot-src)
5. [Edge Function `onboard-to-mamamia`](#edge-function-onboard-to-mamamia)
6. [Edge Function `mamamia-proxy` — wszystkie akcje](#edge-function-mamamia-proxy--wszystkie-akcje)
7. [Round-tripy do mamamii — sumarycznie](#round-tripy-do-mamamii--sumarycznie)
8. [Security boundaries](#security-boundaries)
9. [Powiązane dokumenty](#powiązane-dokumenty)

---

## Architektura — schemat blokowy

```
┌────────────────────────────────────────────────────────────────────────────────┐
│   USER (browser)                                                               │
└──┬─────────────────────────────────────────────────────────────────────────────┘
   │ 1. wypełnia 10 pytań
   ▼
┌─────────────────────────────┐
│  KOSTENRECHNER              │
│  kostenrechner-beta         │
│  (Next.js, project 3/)      │
└──┬──────────────────────────┘
   │ 2. POST /api/angebot-anfordern
   │    { vorname, email, telefon, kalkulation { formularDaten {...} } }
   ├─► Supabase: INSERT/UPDATE leads
   │   fire-and-forget: SMTP Eingangsbestätigung + +15min PDF
   │   zwraca { leadId, token, portalUrl }
   │
   │ 3. window.location.assign(portalUrl)
   ▼
┌─────────────────────────────┐
│  CAapp                      │
│  caapp-beta/?token=X        │
│  (Vite/React, src/)         │
└──┬──────────────────────────┘
   │ 4. POST /rest/v1/rpc/lead_by_token { p_token: X }  ──►  Supabase (Registry #107)
   │ 5. POST /functions/v1/onboard-to-mamamia { token }
   ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  EDGE FUNCTION  onboard-to-mamamia                                           │
│                                                                              │
│  ① fetchLead(token, service role)                                            │
│  ② if mamamia_customer_id IS NOT NULL  →  CACHE HIT, return                  │
│  ③ CACHE MISS:                                                               │
│     LoginAgency      ───►  MAMAMIA /graphql/auth                             │
│     Locations(plz)   ───►  MAMAMIA /graphql                                  │
│     StoreCustomer    ───►  MAMAMIA /graphql   (formularDaten + lead.* + def) │
│     StoreJobOffer    ───►  MAMAMIA /graphql                                  │
│     UPDATE leads SET mamamia_*                                               │
│  ④ Sign session JWT → Set-Cookie session=…; HttpOnly; SameSite=None          │
└────┬─────────────────────────────────────────────────────────────────────────┘
     │ 6. response { customer_id, job_offer_id } + cookie
     ▼
┌─────────────────────────────┐
│  CAapp (renders portal)     │
└──┬──────────────────────────┘
   │ 7. wszystkie kolejne wywołania przez proxy z cookie
   ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  EDGE FUNCTION  mamamia-proxy   (verify cookie → dispatch action)            │
│                                                                              │
│  READS   getCustomer / getJobOffer / listApplications / listMatchings        │
│          listInvitedCaregiverIds / getCaregiver / searchLocations            │
│                                                                              │
│  WRITES  updateCustomer (Save patient form, + PRESERVE_QUERY)                │
│          rejectApplication / storeConfirmation                               │
│                                                                              │
│  ───►  MAMAMIA /graphql  (Bearer agency-jwt server-side only)                │
│                                                                              │
│  WRITE inviteCaregiver  ───►  MAMAMIA /backend/graphql  (panel/Sanctum)      │
└──────────────────────────────────────────────────────────────────────────────┘

Trust boundary: agency-jwt NIGDY nie trafia do przeglądarki.
Browser ↔ edge function:  HttpOnly cookie session=<JWT>, SameSite=None, Secure.
Edge function ↔ mamamia:  Bearer <agency-jwt>, refreshed via LoginAgency.
```

---

## Stage A: kostenrechner (`project 3/`)

Next.js 13 SSR, deployowane na `kostenrechner-beta.onrender.com` z brancha
`integration/mamamia-onboarding`.

### Co user wypełnia (10 kroków)

> ⚠️ **Stale (stan sprzed PR #428, Funnel-Redesign 10.08.):** wizard ma dziś
> Warm-up-Frage („Für wen suchen Sie Betreuung?", nie trackowana jako step)
> + 8 pytań + Kontaktformular (`totalSteps = 9`); `careStartTiming` wypadł
> z wizarda (pyta o niego patient form w CAapp). Tabela niżej opisuje
> nadal poprawnie ZBIERANE POLA (formularDaten), ale numeracja kroków
> jest historyczna.

`project 3/components/calculator/MultiStepForm.tsx`:

| # | Pole | Wartości |
|---|---|---|
| 1 | `careStartTiming` | `sofort` / `2-4-wochen` / `1-2-monate` / `unklar` |
| 2 | `patientCount` | `1-person` / `ehepaar` |
| 3 | `householdOthers` | `ja` / `nein` (inne niż patientCount — to inne ne-pacjenty w domu) |
| 4 | `pflegegrad` | `0` / `1` / `2` / `3` / `4` / `5` |
| 5 | `mobility` | `mobil` / `rollator` / `rollstuhl` / `bettlaegerig` |
| 6 | `nachteinsaetze` | `nein` / `gelegentlich` / `taeglich` / `mehrmals` |
| 7 | `deutschkenntnisse` | `grundlegend` / `kommunikativ` / `sehr-gut` (label w UI: **„Gut"**, 450 €/Mo → `level_3`; wyższy grad „Sehr gut" 600 €/Mo = `level_4` NIE jest wybieralny w formularzu — tylko SA-Portal) |
| 8 | `fuehrerschein` | `ja` / `nein` |
| 9 | `geschlecht` (preferowana opiekunka, NIE płeć pacjenta) | `egal` / `weiblich` / `maennlich` |
| 10 | Kontakt | `vorname`, `email`, `telefon`, `accept_privacy` |

### Tracking Stage A (analytics_*, Bug #33)

`lib/analytics.ts` wysyła przez trasy kostenrechnera (`/api/analytics/collect`,
`/critical-event`, `/page-time`) do `analytics_sessions` / `analytics_events` /
`analytics_conversions`. `collect` pisze Service-Keyem: `analytics_sessions` jest dla
anon zamknięte (Registry #107 — `landing_page` niesie często `/kalkulation/<leadId>`).
Wizard-Events:
`warmup_answered`, `step_view` / `step_complete` (step 1–9, step 9 =
`contact_form`), `step_back`.

- **`step_complete(9)` = ERFOLGREICHER Submit** (seit Bug #33). Feuert nicht
  mehr in `handleNext` (dort feuerte es auch bei fehlgeschlagener
  Validierung), sondern nach Server-Erfolg in `handleSubmit` — zusammen mit
  der `angebot_angefordert`-Conversion in EINEM `navigator.sendBeacon` an
  `/api/analytics/critical-event` (Fallback `fetch keepalive`). Grund: der
  Sofort-Redirect ins Portal killte vorher ~50 % dieser Inserts.
- **Redirect ist GTM-sicher:** `dataLayer.push('angebot_erfolgreich')` mit
  `eventCallback` + `eventTimeout: 700` + Safety-`setTimeout(900)` vor
  `window.location.assign` — der Google-Ads-Conversion-Tag (GTM) bekommt
  Zeit zu feuern, Adblocker blockieren nur den Tag, nie den Redirect.
- **Schließen und Wiederöffnen (Registry #108):** Der dunkle Hintergrund des
  Overlays schließt bei den Fragen nicht; dort schließt nur das X, ohne Schritt
  oder Antworten zurückzusetzen. Im Kontaktschritt (kein X) schließt der Tipp
  daneben wie bisher, ebenfalls ohne Zurücksetzen. Hero-Knopf und alle CTAs öffnen an derselben Frage. Für die
  Messung: `step_view` feuert beim Wiederöffnen für die aktuelle Frage erneut
  (der Trichter zählt Sitzungen), `wizard_opened` je Öffnen wie bisher, der
  anonyme Zähler `schritt_N` bleibt bei einmal je Seitenaufruf.
- **Einstieg auf primundus.de (Registry #120):** primundus.de hängt beim Klick in den Rechner `ein` (erste Seite
  des Besuchs) und `her` (Klasse der Herkunft, nie die Adresse) an. `lib/website-einstieg.ts` liest beide beim ersten
  Aufruf (`AnalyticsProvider`) in den Arbeitsspeicher — kein sessionStorage, kein Cookie —, das Formular schickt sie als
  `websiteEinstieg` mit, die Absende-Route schreibt nach Prüfung `lead_events` `website_einstieg {pfad, herkunft, art,
  quelle}` zu jeder Absendung. Nicht an `analytics_sessions` (bräuchte eine Migration).
- **Kontaktschritt B2 (Registry #121, 2026-10-09):** Frage „Für wen dürfen wir Ihre
  Preisberechnung ausstellen?“, darunter vier Gesichter + `SCHRANKE.lohn` („Danach sehen
  Sie sofort Ihren Preis und 5 passende Profile.“) statt grünem Kasten (der bleibt nur bei
  `?kontakt=stufen`), Namensfeld „Ihr Name“. Der Absende-Knopf ist nur beim Senden gesperrt:
  ein Tipp bei fehlenden Angaben ruft `kontaktUnvollstaendig` (Hinweis nur am ersten offenen
  Feld, Fokus dorthin über `KONTAKT_FELD_ID`). Direkt unter dem Knopf die Sterne
  (`SterneText`, ohne Stand keine Zeile), darunter „100 % kostenfrei & unverbindlich“ mit Haken
  wie in der Leiste am Kartenfuß (Martin 10.10.) und der Datenschutz-Satz; die Leiste lässt den
  Punkt weg, solange dieser Absendeblock steht (`kontaktAbsendeblock`). Anonyme Zähler neu, je Seitenaufruf einmal: `feld_angetippt` (erster
  Fokus auf Name/E-Mail/Telefon) und `knopf_unvollstaendig` (Tipp, solange etwas fehlt).
  Feldzähler (Registry #138, 24.10.2026): beim Tipp mit unvollständigen Angaben je betroffenem Feld `name_fehlt`,
  `email_fehlt`, `email_ungueltig`, `telefon_fehlt`, `telefon_ungueltig`, dazu `abgeschickt_nach_hinweis` beim Absenden
  nach einem Hinweis; je Seitenaufruf einmal, nie ein Feldinhalt.
  Gemessen vorher (09.10.): Knopf auf dem iPhone SE (553 px sichtbar) bei 619–675 px.
- **Ad-Parameter:** `gclid`/`wbraid`/`gbraid`/`utm_term`/`utm_content` aus
  der Landing-URL landen per best-effort Update auf `analytics_sessions`
  (utm_source/medium/campaign standen schon im Insert) + in sessionStorage
  `_prim_ad_params` für den Lead-Submit. Setup: [google-ads-tracking.md](google-ads-tracking.md).

**Czego kalkulator NIE zbiera** (ważne — dlatego onboard wstrzykuje defaulty,
a patient form w CAapp dopełnia później):

- `anrede` pacjenta (Frau/Herr) — onboard fallback do `"female"`
- waga, wzrost pacjenta — onboard wstrzykuje `DEFAULT_WEIGHT="61-70"`,
  `DEFAULT_HEIGHT="161-170"`
- demencja, inkontynencja, lift_id (Heben erforderlich)
- adres / PLZ / Ort — patient form wypełni przez `updateCustomer`
- gearbox (Schaltung/Automatik) — onboard wstrzykuje `"automatic"`, patient
  form nadpisuje przez `wunschGetriebe`
- haushalt, urbanisation, wohnungstyp, unterbringung, internet, Pflegedienst,
  Tiere — onboard wstrzykuje hardkodowane defaulty (patrz tabela §5)

### Submit kalkulatora

`project 3/app/result/page.tsx:140`:

```http
POST /api/angebot-anfordern
Content-Type: application/json

{
  "vorname":  "<imię>",
  "email":    "<email>",
  "telefon":  "<phone | null>",
  "careStartTiming": "<sofort|...>",
  "kalkulation": {
    "bruttopreis":      <number>,
    "eigenanteil":      <number>,
    "zuschüsse":        { "items": [...], "gesamt": <number> },
    "aufschluesselung": [{ kategorie, antwort, label, aufschlag }, ...],
    "formularDaten": {
      "betreuung_fuer":    "1-person" | "ehepaar",
      "pflegegrad":        <number>,
      "weitere_personen":  "ja" | "nein",
      "mobilitaet":        "<state.mobility>",
      "nachteinsaetze":    "<state.nightCare>",
      "deutschkenntnisse": "<state.germanLevel>",
      "erfahrung":         "<state.experience>",
      "fuehrerschein":     "<state.driving>",
      "geschlecht":        "<state.gender>"
    }
  }
}
```

### Co robi `/api/angebot-anfordern`

`project 3/app/api/angebot-anfordern/route.ts:62`:

1. Walidacja `vorname` / `email` / `kalkulation`
2. Split `vorname` → `vorname` + `nachname`, detect `anrede` z imienia
   (`detectGenderFromName`)
3. **`findOrCreateLead(email, 'angebot_requested', {...})`** — upsert do
   Supabase `leads`:
   - email już istnieje → `isUpgrade=true`, nowy token
   - nowy email → `isNew=true`, status `angebot_requested`
   - generuje `token` (32 znaki, **14 dni TTL**)
   - **`source`** = `body.quelle || 'rechner'` (27.08.2026). Formularz nic nie
     wysyła ⇒ `'rechner'`; czat Prii na `/sofortangebot` wysyła `'pria-chat'`
     (`app/api/pria/lead/route.ts`). Ustawiane TYLKO przy pierwszym insercie —
     wracający lead zachowuje swoje pierwotne źródło.
4. **Fire-and-forget** (klient na nie nie czeka):
   - Eingangsbestätigung przez Ionos SMTP
   - `scheduleAngebotsEmail` → POST do edge function `schedule-email`
     z `delay_minutes: 15` (PDF z ofertą)
   - `info@primundus.de` notification — wiersz **„Kam über"** w sekcji
     Kontaktdaten pokazuje, z której strony przyszło zapytanie
     (`getTeamNotificationTemplate(lead, status, { quelle })`; bez `quelle`
     fallback na `lead.source`, więc maile o późniejszych statusach też
     pokazują pochodzenie). Powód: podczas testu landing page zespół musi
     widzieć w mailu, czy klient wypełnił formularz, czy rozmawiał z Prią.
   Ten sam `source` napędza blok *Über welche Seite kam der Lead?* w porannym
   raporcie (`supabase/functions/daily-analytics-report`, pole `leadsBySource`):
   od 28.08.2026 jako WYKRES slupkowy zamiast tabeli (decyzja Marcina: tabele
   z maila wylatuja). Obok niego dwa dalsze wykresy: *Leads je Tag* z podzialem
   na leady z wypelnionym profilem i bez (`fetchLeadCohorts` - grupowanie po
   dniu PRZYJSCIA leada, nie po dniu wypelnienia profilu; ostatnie dwa slupki
   moga jeszcze urosnac) oraz conversion dzien po dniu. Blok trzech wariantow
   testu znika, gdy zadna ze stron czatu nie miala ruchu. To INNY wymiar niż `wizardOpenedBySource` w tym samym
   raporcie: tamto to PRZYCISK otwierający wizard, to jest STRONA, z której
   przyszło zapytanie.
   Ereignis `website_einstieg` (Registry #120): direkt nach dem Klick-ID-Update, wenn der Body einen gültigen
   `websiteEinstieg` trägt — auch beim Duplikat; best-effort.
5. Build `portalUrl = ${NEXT_PUBLIC_PORTAL_URL}/?token=<lead.token>`

### Preis zuerst (Registry #77, 2026-09-17)

Ablauf `preis` (für ALLE Besucher vom 17.09. 13:05 bis zum 19.09. — seitdem AUS (Registry #80): `ABLAUF_STANDARD = 'alt'`,
die Preisseite ist nur noch per `?ablauf=preis` erreichbar (klebt je Sitzung); `project 3/lib/preis-zuerst.ts`):
Nach der letzten Frage lädt der Rechner die Kalkulation (`POST /api/kalkulation-berechnen`, ohne
`sessionId` — die Route schreibt dann nichts), die Warteseite dauert ca. 3 s, danach steht in
Schritt 9 die **Preisseite** (`components/calculator/PreisSeite.tsx`): Preis, Bestpreisgarantie,
„Nach Zuschüssen ca. …", Heimvergleich, Kräfte-Fotos, Knopf zur Kontaktabfrage, darunter die
Konditionen. Erst der Knopf öffnet den Kontakt — EINE Seite (`components/calculator/KontaktSeite.tsx`:
Name, E-Mail, Telefon; Knopf nie grau, Fehler am Feld); `?kontakt=stufen|seite` erzwingt die Form
unabhängig vom Ablauf. Der Lead trägt die Kalkulation der Preisseite (kein zweiter Rechenlauf); das
Event `kontakt_variante` trägt zusätzlich `ablauf` (so lassen sich Anfragen je Arm zählen). Scheitert
die Berechnung, entfällt die Preisseite und der Besucher läuft den alten Weg. Anonyme Zähler:
`schritt_9` = Preisseite gesehen, `kontakt_geoeffnet`, `preis_fehler`, Variante `preis`.

### Kontakt in drei Schritten (Registry #76, 2026-09-16)

Variante `stufen` (`project 3/lib/kontakt-stufen.ts`; seit dem 19.09. der EINE Test, Registry #80: im Ablauf `alt`
50/50 je Besucher gegen das alte Formular, Los klebt 30 Tage in localStorage `prim_kontakt_los`, Warteseite in beiden
Armen kurz; `?kontakt=stufen|alt|seite` erzwingt je Sitzung; `KONTAKT_TEST.aktiv = false` beendet den Test):
Schritt 9 fragt Name → E-Mail → Telefon einzeln. Nach der E-Mail ruft der Rechner
`POST /api/angebot-anfordern` mit `telefonSpaeter: true` und OHNE `telefon` — die Route
legt den Lead an (Spalte `telefon` NULL), plant Mail 1 wie sonst (delay 0 + flush), schickt
die Team-Mail mit Telefon „noch nicht angegeben …" und loggt `kontakt_variante`
(`{variante, telefon_spaeter, telefon_dabei}`; auch Variante `alt` loggt das). Conversion
(dataLayer `angebot_erfolgreich`), Beacon und OpenAI-Pixel feuern genau einmal, an dieser
Stelle, ohne Redirect. Der Telefon-Schritt ruft `POST /api/lead-telefon {token, telefon}`
(nur `leads.telefon`, Event `telefon_nachgetragen`, Team-Mail-Nachtrag wenn vorher leer) und
leitet dann ins Portal; „Ohne Rückrufnummer weiter" leitet ohne Nummer. Das Patientenprofil
zeigt die Nummer IMMER (Schritt „Einsatzort & Start", unter dem Startdatum; vorbelegt aus
`leads.telefon` bzw. mamamia, zu prüfen oder zu ergänzen, Pflicht — Martin 17.09.; Ausnahme seit
Registry #161: im Minimal-Einstieg nur, wenn die vorbelegte Nummer nicht plausibel ist — Martin 09.11.:
„die telefonnummer würde ich rausnehmen, weil wir die doch schon haben“; die Nummer geht trotzdem mit) — von dort geht
sie den bestehenden Weg (`patientFormMapper` → `Customer.phone` + `customer_contract.phone`;
`lead-event` `metadata.phone` → `leads.telefon`). mamamia bekommt die Nummer aus dem
Telefon-Schritt NICHT (kein Resync-Feld); das Panel liest ohnehin `customer_contract.phone`.

### Response

```json
{
  "success": true,
  "leadId":  "<uuid>",
  "isNew":   true,
  "isUpgrade": false,
  "emailDispatched": true,
  "token":   "<32-char-token>",
  "portalUrl": "https://caapp-beta.onrender.com/?token=<token>",
  "message": "Angebot angefordert"
}
```

### Hand-off

`project 3/app/result/page.tsx`: `window.location.assign(portalUrl)`
**bez success screen, bez countdown** (Bug #12 fix). Klient natychmiast
ląduje w CAapp z tokenem w URL.

E-mail z linkiem leci równolegle (Eingangsbestätigung), ale **nie jest drogą
przejścia** — klient nie czeka na maila.

### Empfehlung w Eingangsbestätigung (Bug #39, 2026-08-31)

> **Stan od Registry #148 (2026-11-08, Martin: „genauso wie im Portal“):** Angebotsmail wygląda jak Minimal-Einstieg
> portalu (#147): kompaktowa karta ceny („Ihr persönliches Angebot“, „Nach Zuschüssen“, porównanie z Pflegeheim,
> Bestpreisgarantie + 3 punkty, Kennzahlen), potem do pięciu wierszy „Passende Pflegekräfte“ ze zdjęciem (CID),
> imieniem, wiekiem, doświadczeniem, niemieckim, ceną i przyciskiem „Ansehen“ (`cg=<caregiverId>&m=eb` — otwiera profil
> w portalu), link „Alle Pflegekräfte anzeigen“ (`goto=matches`), zdanie o portalu i JEDEN przycisk „Bewerbungen
> erhalten →“ (`goto=anfragen&m=eb` — formularz; od Registry #163, 14.11.2026: „Angebot & Pflegekräfte anzeigen →“ z
> `?token=…&m=eb` — góra portalu, wiersz „100% kostenfrei & unverbindlich“ bez zmian). `empfehlungFuerAngebot` pobiera zdjęcia wszystkich widocznych
> opiekunek, max 5 (`ANGEBOT_KRAEFTE_MAX`; polecona zawsze, reszta `fotoBudget` 300 KB / 1,2 MB, reszta = inicjały) i dokleja je jako `__inlineAttachments`; event
> `empfehlung_in_angebotsmail` niesie `fotos_inline`. Brak Empfehlung ⇒ brak karty, przycisk zostaje. Sformułowania =
> portal, pilnuje `src/__tests__/mails/angebotsmailWortlaut.test.ts`. Opisy wyglądu niżej są historyczne (#39, #117).

Angebotsmail pokazuje **konkretną gematchowaną opiekunkę** zamiast zdania „w
portalu czekają opiekunki". Kod:
[empfehlung.ts](../project%203/supabase/functions/send-scheduled-emails/empfehlung.ts).

Ścieżka danych — **wyłącznie istniejące edge fns tego samego projektu**, zero
nowego klienta mamamii i zero agency-credentials w mailerze:

```
send-scheduled-emails (email_type=eingangsbestaetigung)
  → POST /functions/v1/onboard-to-mamamia { token }     # idempotent
      ↳ cache-hit gdy lead ma już mamamia_job_offer_id
      ↳ inaczej StoreCustomer + StoreJobOffer (jak przy pierwszym wejściu
        do portalu — TYLKO wcześniej; patrz przełącznik niżej)
      ↳ RÓWNOLEGLE z przeglądarką (redirect z kalkulatora): atomowy claim
        `leads.mamamia_onboarding_started_at` — przegrany czeka na wynik
        zwycięzcy zamiast tworzyć drugiego klienta (CLAUDE.md gotcha #14, #54)
      → { customer_id, job_offer_id, session_token }
  → POST /functions/v1/mamamia-proxy  X-Session-Token: <jwt>
      { action: "listMatchings", variables: { limit: 1000 } }   # jak portal (Registry #166)
  → POST /functions/v1/mamamia-proxy  { action: "getCustomer" }   # życzenie językowe jak w portalu (Registry #166)
  → waehleFuenf(...)   # ta sama piątka co portal (patrz niżej)
  → POST /functions/v1/mamamia-proxy  { action: "getCaregiver", id }
      # driving_license + about_de/motivation — nie ma ich w liście matchingów
```

**Wygląd: wycinek strony szczegółów opiekunki.** Po feedbacku Martina
(31.08., „profil jak strona szczegółów w portalu, potem wyszarzenie, potem
przycisk") blok odwzorowuje `CustomerNurseModal`, nie kartę z listy: zdjęcie
80 px (radius 16, biała obwódka) obok imienia w formie `displayName` i wieku
„54 J.", chip ze stopniem, dwa kafelki obok siebie („Erfahrung" z wartością
w `#8B7355` + „Deutschkenntnisse" z paskami 1–3 i słowem), trzy
haczyki, sekcja „Über <Imię>" w pudełku `#F5F5F6`/`#D4D4D8` — i tam tekst
**wygasa**: pierwsze ~150 znaków w `#18181B`, kolejne ~110 w `#A9A9B0`, potem
„…".

**Kolejność bloków** (Martin, 31.08. — „harmonischer"): powitanie → cena →
Konditionen → Testsieger → porównanie z domem opieki → **nagłówek** „<N> passende
Betreuungskräfte für Sie" (20 px, pogrubiony, liczba CYFRĄ — w nagłówku ma
kłuć w oczy) →
kasten z rekomendacją → „So geht es weiter" → CTA → podsumowanie zgłoszenia.
Cena, Konditionen i Testsieger wróciły do JEDNEGO beżowego panelu — rozdzielone
były tylko po to, żeby rekomendacja zmieściła się pomiędzy; teraz stoi pod nimi
i trzy beżowe bloki znów tworzą całość, a biały kasten z brązową ramką jest
punktem kulminacyjnym, nie przerywnikiem.

Wstęp waży inaczej: nie „persönliches Angebot" jest pogrubione, tylko
**„bereits passende Betreuungskräfte für Sie gefunden"** + wskazówka „Sie
finden sie weiter unten in dieser E-Mail". Liczba stoi TYLKO w nagłówku nad
kastenem — pasek nagłówka nie powtarza jej już (test tego pilnuje).

**Nagłówek siedzi W kasteczku, nie nad nim** (Martin, 31.08.: „die Empfehlung
müsste mehr im Kasten stehen … der CG-Bereich geht im Text einfach mit
unter"). Kasten ma ramkę **2 px `#8B7355`** (nie szarą) i własny pasek
nagłówka na ciepłym `#FAF8F4`: po lewej „UNSERE EMPFEHLUNG" (koral,
wersaliki), po prawej „N Kräfte verfügbar". Skrócone „Kräfte" jest celowe —
pełne „Betreuungskräfte verfügbar" nie mieści się w pasku przy 375 px
(zmierzone: 185 + 152 px w 379 px szerokości treści). Do tego 32 px odstępu
nad i pod kastenem, żeby nie zlewał się z tekstem.

Sekcja „Über <Imię>" NIE ma już własnego szarego pudełka — przy ramce
zewnętrznej byłaby to karta w karcie, którą Martin odrzucił wcześniej. Tekst
stoi na białym tle, oddziela go cienka linia; wygaszenie nadal robią dwie
barwy tekstu.

Przy nazwisku, po prawej stronie wiersza, stoi tekstowy odnośnik
**„Zum Profil ›"** — odpowiednik chevrona z `MatchCard`. W mailu sam symbol
nie czyta się jako klikalny, dlatego jest przy nim cel. Prowadzi pod ten sam
adres co duży przycisk (test pilnuje, żeby oba `href` były identyczne).
Mouseover (`a.profil-link:hover` → koral + podkreślenie) siedzi w bazowym
bloku `<style>`, **nie** w media-query — działa w Apple Mail, iOS Mail
i webowym Gmailu; Outlook Desktop nie zna `:hover` i pokazuje link statycznie.

Osobnej zielonej linii „Verfügbar ab …" NIE ma (Martin, 31.08.) — termin
mówi już haczyk „Zum gewünschten Termin verfügbar", a dwa razy to samo
zdanie obok siebie wyglądało na niedopatrzenie. Licznik i nagłówek stoją na
tym samym stopniu pisma (17 px); rozróżnia je grubość i kolor, nie rozmiar.

Wygaszenie jest zrobione DWIEMA BARWAMI TEKSTU, nie nakładką z gradientem:
`position:absolute` wypada w Gmailu i Outlooku, a tam tekst urywałby się
twardo. Dwa odcienie działają w każdym kliencie; gradient pod tekstem jest
tylko dodatkiem dla klientów, które go renderują. Funkcje: `textAusblenden`,
`vorstellungstext`.

`vorstellungstext` idzie tą samą ścieżką co modal: `about_de` → `motivation`
→ zdanie z prawdziwych pól. **Bez regeneracji** — portal każe mamamii
przepisać stary opis (płatny LLM), mailer tego nie robi; pusty tekst po
prostu znika razem z sekcją.

**CTA w kolorze koralowym `#E76F63`** — jak `PrimaryCTA.tsx` na stronie
i „Einladen" w portalu. Dotyczy obu przycisków w mailu; zieleń zostaje
wyłącznie dla haczyków i dostępności.

**Trzy haczyki NIE są matchingiem.** Punkt 1 to zawsze „Entspricht Ihrem
Wunschprofil". Punkty 2–3 podnoszą komunikacyjnie to, co klient sam wpisał
w kalkulatorze (`anforderungenAusAnfrage`: bettlägerig → Rollstuhl →
Nachteinsätze → Ehepaar → Pflegegrad ≥ 4 → Rollator), a gdy brakuje —
uzupełniają standardami w kolejności: termin → niemiecki → prawo jazdy
(`haken`). Każdy standard jest związany z danymi i znika bez dowodu:

| Haczyk | Warunek |
|---|---|
| Zum gewünschten Termin verfügbar | `available_from` mieści się w oknie z `care_start_timing` (`START_OFFSET_TAGE` — lustro `OFFSET_DAYS` z onboard/mappers.ts) |
| Deutschkenntnisse wie gewünscht | stopień znany ORAZ dokładnie równy życzeniu (sam filtr przepuszcza nieznane — to jeszcze nie trafienie) |
| Führerschein vorhanden | klient chciał (`fuehrerschein='ja'`) ORAZ opiekunka ma (`getCaregiver.driving_license='yes'`) — jedyny powód, dla którego `getCaregiver` jest jeszcze wołane |

Nagłówka nad haczykami nie ma („Warum … zu Ihren Angaben passt" usunięte) —
pierwszy haczyk sam to mówi.

**Kolejność MUSI być identyczna z portalem.** `waehleFuenf` kopiuje z `src/`:
`rankComparator` ([matchingsRanking.ts](../src/lib/mamamia/matchingsRanking.ts),
w mailu `rangVergleich`), liczbę lat `jahreErfahrung` ([badge.ts](../src/lib/mamamia/badge.ts),
w mailu `jahreVon`) oraz filtr języka + lejek wieku z `effectiveMatched`
([CustomerPortalPage.tsx](../src/pages/CustomerPortalPage.tsx)).

**Od Registry #166 (14.11.2026, Martin: „die besten mit Foto und viele Jahre
Erfahrung"):** kolejność = zdjęcie → lata doświadczenia (`care_experience`,
inaczej `hp_total_days / 365`, ta sama liczba co na wierszu) → einsatze u nas
(`hp_total_jobs`) → kobieta → wiek ≤ 60 → `available_from` → `last_contact_at`.
Usunięte: stopień badge jako pierwsze kryterium, lejek „badge ≥ Bewährt"
(≥ 2 einsatze) i krok „najwięcej einsatzów na miejsce 1" (`bestIdx` w portalu,
`empfehlungNachOben` w mailu) — miejsce 1 to po prostu pierwsza po sortowaniu.
Lata = `care_experience` + `care_experience_outside_de` (jak SA-Portal
`experience.js`; proxy czyta to pole we wszystkich czterech zapytaniach o
opiekunkę), dopiero gdy oba puste — `hp_total_days / 365`. Mail bierze życzenie
językowe jak portal (`deutschStufeFuerListe` = kopia `resolveDeutschWishLevel`:
najpierw `customer_caregiver_wish.germany_skill` z mamamii przez `getCustomer`,
inaczej wartość z kalkulatora; zna `sehr-gut-sa` = level_4).
Portal i mail czytają `listMatchings` z `limit: 1000` zamiast 200: Mamamia
zwraca opiekunki ze zdjęciem najpierw, ale we własnej kolejności (pula prod
14.11.: 4 731 opiekunek, 265 ze zdjęciem, wszystkie w pierwszych 829; jedna ze
zdjęciem i 10 latami na pozycji 249). Czas odpowiedzi zmierzony: ~2,5 s przy 200
i przy 1000. Portal ładuje profile w tle (`prefetchCaregivers` → `getCaregiver`)
już tylko dla pierwszych 20 z kolejności + zaproszonych + aplikacji
(`PROFILE_VORLADEN`) — wcześniej dla KAŻDEJ opiekunki z listy po filtrach.

Deeplinki z maila (obsługa w `CustomerPortalPage.tsx`):

| Param | Skąd | Co robi |
|---|---|---|
| `cg=<caregiver_id>` | przycisk „<Imię> kennenlernen" | otwiera modal profilu tej opiekunki (raz, ref-guard); nieznane id → nic się nie dzieje |
| `goto=matches` | „Alle passenden Betreuungskräfte ansehen" | scroll do `#pflegekraefte` |

Zachowanie brzegowe (Święta zasada nr 1 — nigdy pusty blok, nigdy zmyślona
opiekunka):

| Sytuacja | Mail |
|---|---|
| jest match | sekcja z opiekunką + 3 haczyki + CTA; licznik N w nagłówku i w linku (przy N=1 link znika) |
| brak matchów / błąd mamamii / timeout | uczciwy tekst zastępczy, cena i reszta maila bez zmian |
| lead kupiony (`portalHerkunft`) | wyjątek wraca razem z PR #599 — na trunku leadów kupionych jeszcze nie ma |
| brak zdjęcia lub nieudany inline-fetch | kafelek z inicjałem (NIGDY surowy URL S3 — wygasa po ~30 min) |

**Przełącznik `EMPFEHLUNG_ONBOARD=0`** wyłącza WYŁĄCZNIE serwerowe onboardowanie
— wtedy empfehlung dostają tylko leady, które już mają `job_offer` (resubmity,
osoby po wejściu do portalu). Domyślnie włączone. **Konsekwencja biznesowa do
zaklepania z Michałem przed prod-deployem:** przy włączonym przełączniku KAŻDE
zapytanie z kalkulatora zakłada klienta w mamamii (status `draft`) — także te,
których przeglądarka nigdy nie dotrze do portalu. Dla ścieżki z kalkulatora to
zmiana MOMENTU (redirect i tak onboarduje kilka sekund później), nie faktu.

---

## Wiersz `leads` po Stage A

Supabase project `ycdwtrklpoqprabtwahi`, tabela `leads`:

```
id                    uuid                    -- lead.id z findOrCreateLead
email                 <email>
vorname, nachname     <parsed>
anrede                <detected from vorname>
telefon               <phone | null>
status                'angebot_requested'     -- pełen cykl: info_requested |
                                              -- angebot_requested | folge_einsatz |
                                              -- vertrag_abgeschlossen |
                                              -- betreuung_beauftragt | nicht_interessiert
token                 <32 chars>              -- magic-link
token_expires_at      now() + 14 days
token_used            false
care_start_timing     sofort | 2-4-wochen | 1-2-monate | unklar
kalkulation           jsonb                   -- całe `kalkulation` z body API
                                              --   klucze poza wynikiem berechnePreis:
                                              --   formularDaten (9 klucze kalkulatora + Portal-Extras),
                                              --   angenommene_felder[] (Portal-Annahmen, #50; Admin-Save leert sie, #55),
                                              --   mamamia_sync_pending{felder,budget?,error,http?,at} (#55)
                                              -- Schreiber: angebot-anfordern, portal-lead, SA-Portal (offer_updated),
                                              --   /api/admin/leads/[id]/angaben (#55). care_start_timing ist SPALTE, nie fd.

-- mamamia onboarding cache (wypełnione przez onboard-to-mamamia)
mamamia_customer_id   integer  NULL
mamamia_job_offer_id  integer  NULL
mamamia_user_token    text     NULL        -- NIEUŻYWANE od Registry #107: był tu token agencji
                                            --   MM (czytelny przez anon). Onboard już nie pisze,
                                            --   wartości wyzerowane; kolumna zostaje (Święta zasada 3).
mamamia_onboarded_at  timestamptz NULL

-- follow-up discovery (Bug #25, cron detect-caregiver-events)
mamamia_jobs_checked_at timestamptz NULL      -- ostatnia sonda "czy Mamamia
                                              -- otworzyła nowy job?" (takt 6h)

-- Google-Ads-Attribution (Bug #33, migracja 20260814090000)
gclid                 text NULL               -- Google-Klick-ID z landing-URL
email_cc              text NULL               -- Zweite Empfängeradresse (CC) für ALLE Kundenmails; Pflege im SA-Portal (Kontakt-Sync) + CAapp-Admin. Nie Teil der Identität (kein Dedupe, kein mamamia-Feld). lib/empfaenger.ts
telefon_2             text NULL               -- Zweite Telefonnummer (Portal-Leads: Festnetz+Mobil aus dem HTML-Teil der Pflegehilfe-Mail, Registry #56). Nur bei uns (Admin Kostenrechner) — mamamia kennt EINE Nummer. Eingang setzt, löscht nie; leeren = Admin. docs/portal-leads.md
wbraid, gbraid        text NULL               -- iOS-Varianty klick-ID
```

**Klick-IDs (Bug #33):** `MultiStepForm` schickt beim Submit
`adParams` (sessionStorage `_prim_ad_params`, befüllt von
`lib/analytics.ts` aus der Landing-URL). Die Route allowlistet
`gclid`/`wbraid`/`gbraid` (≤200 Zeichen) und schreibt sie als
**separates best-effort Update** nach `findOrCreateLead` — Lead-Erstellung
scheitert nie an fehlenden Spalten, Re-Submit mit neuer Klick-ID
überschreibt (letzter Klick gewinnt). Zweck: Offline-Conversion-Import
qualifizierter Leads zu Google Ads — Setup-Anleitung in
[google-ads-tracking.md](google-ads-tracking.md).

**Status `folge_einsatz` (Bug #25):** ustawiany WYŁĄCZNIE przez fazę discovery
crona detect — lead z zamkniętym statusem (`vertrag_abgeschlossen` /
`betreuung_beauftragt`) lub wygasłym tokenem, dla którego Mamamia otworzyła
NOWY job `geplant`. Lead wraca do active-setu crona (skan Bewerbungen + maile,
**także z wygasłym tokenem** — martwy link w mailu ⇒ ExpiredLinkScreen ⇒
self-service „Neuen Link senden", działa bo `folge_einsatz` ∉ CLOSED_STATUSES;
świadomie ZERO auto-przedłużania tokenu). Poziom w `statusOrder` = 2 (jak
`angebot_requested`) — ponowny submit kalkulatora aktualizuje istniejący lead
zamiast tworzyć drugi wiersz. `nicht_interessiert` nigdy nie wchodzi do
discovery. Audit: event `folge_einsatz_detected` w `lead_events`.

```

-- stage-B fields ("Betreuung beauftragen" form, nie używane w MVP)
patient_zip           NULL
patient_anrede/vorname/nachname/street/city  NULL
```

Kolumny `mamamia_*` dodane migracją
[`20260423120000_add_mamamia_ids_to_leads.sql`](../supabase/migrations/20260423120000_add_mamamia_ids_to_leads.sql).

---

## Stage B: CAapp boot (`src/`)

Vite + React 18 + TS, `caapp-beta.onrender.com/?token=X`.

### B.0 Schlüssel raus aus der Adresse (Registry #134)

GTM (Google Analytics, Clarity) meldet die volle Seitenadresse. Bis 23.10.2026 lag
damit `?token=…` — der Zugang zum Portal — in Google Analytics (2.276 Aufrufe in 28
Tagen). Jetzt nimmt ein Inline-Skript ganz oben in `index.html`, VOR dem GTM-Snippet,
den Schlüssel aus der Adresse: `window.__pmPortalToken` für diesen Aufruf,
`localStorage['pm_portal_token']` für Neuladen und Lesezeichen, dann
`history.replaceState` ohne `token` (übrige Parameter wie `m`, `goto`, `job`, `view`
bleiben). Verweigert der Browser den Speicher, bleibt die Adresse wie bisher. Das Portal
liest den Schlüssel nur über `src/lib/portalToken.ts` (`portalToken()`: dieser Aufruf →
Adresse → Speicher); ein neuer Mail-Link überschreibt den gespeicherten. Links im Portal
(z. B. `?view=jobs`) dürfen den Schlüssel weiter tragen — jeder Seitenaufruf läuft
wieder durch das Skript.

Rechner-Seiten aus Mail-Links (`/abmelden`, `/feedback`, `/rueckmeldung`): `middleware.ts`
legt den Schlüssel in das Cookie `pm_link_token` (Pfad = die Seite, 1 Stunde, SameSite
Lax, Secure auf Prod) und leitet auf dieselbe Adresse ohne `token` um; die Seiten lesen
über `project 3/lib/link-token.ts`. Die Kalkulationsseite `/kalkulation/<leadId>` trägt
keinen Schlüssel.

### B.1 Pobranie leada (funkcja `lead_by_token`, Registry #107)

`src/pages/CustomerPortalPage.tsx` → `src/lib/supabase.ts` `fetchLeadByToken`:

```http
POST https://ycdwtrklpoqprabtwahi.supabase.co/rest/v1/rpc/lead_by_token
apikey: <anon>
Authorization: Bearer <anon>

{ "p_token": "<token>" }
```

Zwraca własny wiersz `leads` jako obiekt jsonb **bez** `admin_notes`, `notizen`,
`mamamia_user_token` — albo `null`. Bez filtra `token_expires_at` (wygasły token ładuje
wiersz, 401 daje dopiero onboard → „Neuen Link senden”). Tabela `leads` jest dla anon
zamknięta (RLS); do 10/2026 portal czytał `select=*` z tabeli, a ten sam publiczny klucz
pozwalał czytać wszystkie leady. Nowa kolumna potrzebna portalowi przychodzi sama; nowa
**wewnętrzna** kolumna musi trafić na listę wykluczeń w funkcji (migracja).

Trzy wyniki, trzy ekrany (Registry #189): wiersz ⇒ portal; `null` (token nieznany,
np. stary link po rotacji) ⇒ `ExpiredLinkScreen` „Ihr Link ist abgelaufen” + „Neuen Link
senden”, event `portal_ladefehler {quelle_laden:'lead'}`; **błąd RPC lub sieci** (np. 503
`PGRST002` przy awarii bazy 02./03.12.2026) ⇒ `fetchLeadByToken` zwraca `stoerung: true`,
portal pokazuje „Kurze technische Störung” z „Erneut versuchen” i telefonem, event
`portal_ladefehler {quelle_laden:'stoerung'}` (w czasie awarii zwykle nie dochodzi). Do
#189 błąd bazy kończył się ekranem „Ihr Link ist abgelaufen”, a „Neuen Link senden”
dawał 500.

### B.2 Onboard do mamamii

`src/hooks/useMamamiaSession.ts:51` → `src/lib/mamamia/client.ts:44`:

```http
POST https://ycdwtrklpoqprabtwahi.supabase.co/functions/v1/onboard-to-mamamia
credentials: include
apikey: <anon>
Authorization: Bearer <anon>
Content-Type: application/json

{ "token": "<lead.token>" }
```

(szczegóły co edge function robi → §5)

### B.3 Wszystkie kolejne wywołania → `mamamia-proxy`

`src/lib/mamamia/client.ts:68`:

```http
POST https://ycdwtrklpoqprabtwahi.supabase.co/functions/v1/mamamia-proxy
credentials: include      ← cookie session=<JWT>
apikey: <anon>
Authorization: Bearer <anon>
Content-Type: application/json

{ "action": "<name>", "variables": {...} }
```

(szczegóły poszczególnych akcji → §6)

### B.4 Patientenbogen („Pflegesituation“) — UI i walidacja (Registry #86)

`src/components/portal/AngebotCard.tsx`. **Od Registry #195 (12/2026, gałąź `try/pflegesituation-form`, NIE live bez „Ja“ Martina) nowe pytania na 4 stronach, jak w formularzu live** (`STEP_LABELS` w `shared.ts`; numery stron `S_PERSON`…`S_WUNSCH`, pytania, listy odpowiedzi i reguły bez wyglądu: `src/components/portal/pflegesituation.ts`). Pierwsza wersja z 07.12.2026 miała 8 kroków i nigdy nie wyszła live; decyzja Martina z 08.12.2026: formularz ma być dla klienta krótki i nie dłuższy niż dziś (odsetek wypełnień ok. 50 % nie może spaść), resztę pyta doradczyni SA. Wygląd bez zmian (te same klocki `Card`/`ProgressSteps`/`FormField`/`FormNav`/`ChipSelect`, nowy tylko `ChipMulti` = chipy wielokrotnego wyboru w tym samym stylu). Sekcja „Nacht“ na stronie „Pflegebedarf“ znika, gdy stałaby tam tylko stała odpowiedź z kalkulatora (jedna osoba, `nacht` = Nein) — `nachtOffen`.

| Strona (indeks) | Pytania | Pflicht (`missingFields`) |
|---|---|---|
| Zur Person (0) | `anzahl` (stałe z kalkulatora); na osobę: `geschlecht`, `geburtsjahr`, `gewicht`, `pflegegrad` (wzrost `groesse` od trzeciej rundy 09.12.2026 pyta SA). W Minimal-Einstieg pierwsza połowa strony to samo `geschlecht` (dwie odpowiedzi, jak live; odpowiedź przechodzi sama do drugiej połowy, która płci nie pokazuje drugi raz) | `anzahl`, `geschlecht` na osobę; `geburtsjahr` opcjonalny — od 07.12.2026 lista wyboru 2010–1920 (`geburtsjahre()` w `pflegesituation.ts`): pusty wiersz „Bitte wählen“ stoi między rocznikami, tuż pod nim bieżący rok minus 75, więc otwarta lista zaczyna się tam bez zaznaczonego z góry rocznika; zapisany rok spoza zakresu zostaje widoczny i wstrzymuje stronę |
| Pflegebedarf (1) | na osobę: `mobilitaet`, `heben` („Heben erforderlich?“ Ja/Nein jak live, tylko gdy osoba nie chodzi sama; inaczej „Nein“ przy zapisie — `mitAbgeleitetenFeldern`), `inkontinenz`, `demenz` (nowa odpowiedź „Vergesslich“), `nacht` (tylko gdy `nachtOffen`); `pflegedienst` od trzeciej rundy 09.12.2026 pyta SA. Przy dwóch osobach jeden przycisk „Wie bei Person 1 übernehmen“ (`mobilitaet`, `heben`, `inkontinenz`, `demenz`, `nacht`) | `mobilitaet`; `heben` gdy osoba nie chodzi sama; `demenz`; `nacht` gdy sekcja widoczna — wszystko na osobę |
| Wohnen & Haushalt (2) | `plz`/`ort` (Einsatzort, pierwsze pole, logika bez zmian), `haushalt` (stałe), `urbanisierung`, `wohnungstyp`, `unterbringung`, `tiere` (wielokrotny wybór); `familieNahe`, `aufgaben` i `einkaeufe` od trzeciej rundy 09.12.2026 pyta SA | `plz` rozwiązywalny (`einsatzortHinweis`), `urbanisierung`, `wohnungstyp`, `unterbringung` |
| Wünsche & Start (3) | `startDate`, `phone`, `wunschGeschlecht`, `sprache` (stałe), `fuehrerschein`, `wunschGetriebe` (tylko Automatik/Schaltung), `rauchen` (nowe „Egal“); `sonstigeWuensche` od trzeciej rundy 09.12.2026 pyta SA | `startDate`, `phone` (8–15 cyfr), `wunschGeschlecht`, `fuehrerschein` |

- **Stare zapisy nie utykają:** jedyne nowe pole obowiązkowe (`unterbringung`) blokuje tylko przed pierwszym wysłaniem (`neuPflicht = !nurAenderung`). Kto wysłał formularz wcześniej i tylko coś zmienia, przechodzi dalej z dawnymi odpowiedziami.
- **Jak najmniej pytań u klienta** (Martin 09.12.2026, druga runda: „erstmal so wenig wie möglich … dann Stück für Stück die Fragen erweitern. Aber nicht verschlechtern“). W formularzu klienta zostaje to, co potrzebne do publikacji zlecenia, i proste pytania, które miał już formularz live; resztę uzupełnia SA w rozmowie („wir sprechen immer mit allen Kunden und komplettieren das“). Formularz nie wpisuje niczego sam: bez `ergaenzeNeueAntworten`, bez „Demenz / Alzheimer“ w `diagnosen`, bez „Umlagern“ w `nachtDetail`, bez „Kochen“ w `aufgaben` przy parze. Odpowiedź SA, która przestaje pasować do odpowiedzi klienta, jest czyszczona (`ohneUeberholtes` w `AngebotCard`: `transfer` ↔ `heben`, `verhalten` ↔ `demenz`, `nachtDetail` ↔ `nacht`; tak samo `familieWo` ↔ `familieNahe`, `einkaufWer` ↔ `einkaeufe`), żeby do mamamii nie szedł opis do nieaktualnej odpowiedzi. Pomiar 360×640 (wysokość `#pflegesituation-formular`, puste strony): jedna osoba 5499 px wobec 6149 px live, 22 pytania do odpowiedzi wobec 26; para 7917 px wobec 8388 px live.
- **Trzecia runda 09.12.2026: jeszcze sześć pytań do SA** (Martin: „Die 6 auch zur Beraterin“). Z formularza klienta wypadają pytania niepotrzebne do publikacji zlecenia: wzrost (`groesse`), Pflegedienst (`pflegedienst`), rodzina w pobliżu (`familieNahe`), zadania opiekunki (`aufgaben`, razem ze wskazówką „Spaziergänge“ przy osobie leżącej), zakupy (`einkaeufe`) i „Gibt es sonst noch etwas …?“ (`sonstigeWuensche`). Pola zostają w `PatientForm`: odpowiedź, która stoi już w mamamii (od SA albo z dawnego formularza), wraca do stanu formularza i idzie z zapisem klienta bez zmian. Zakupy: bez odpowiedzi mapper nie wysyła `wish.shopping` (dawniej zawsze `no`), a proxy dokłada wartość zapisaną w mamamii (§6 `updateCustomer`). Wskazówka „Die Betreuungskraft soll Auto fahren …“ zostaje i działa, gdy zadania wpisała SA. Formularz klienta pyta teraz: płeć, rok urodzenia, wagę, Pflegegrad, „Heben erforderlich?“, pęcherz/jelita, pamięć, (noc u drugiej osoby), miejsce, położenie, rodzaj mieszkania, zakwaterowanie opiekunki, zwierzęta, termin, (telefon, gdy brak), płeć opiekunki, prawo jazdy (+ skrzynia), palenie. Pomiar 360×640: jedna osoba 407 / 859 / 1092 / 1159 / 1055 = 4572 px wobec 6149 px live, 16 pytań do odpowiedzi wobec 26; para 636 / 1540 / 2337 / 1183 / 1055 = 6751 px wobec 8388 px live.
- **Start formularza = jedno proste pytanie (płeć), jak live** (Martin 09.12.2026 po porównaniu obok siebie: „eine einzige simple Frage. Da klickt man drauf und kommt weiter“; kierunek „weniger, einfacher, ausfüllbar“). Strona startowa Minimal-Einstieg pyta o `geschlecht` (Männlich / Weiblich); przy dwóch osobach pytanie stoi dwa razy, pod nagłówkami „Person 1“ / „Person 2“, i strona idzie dalej dopiero po obu odpowiedziach. Druga połowa „Zur Person“ nie pokazuje płci drugi raz (zmiana przez „Zurück“).
- **„Wer ist die zu betreuende Person?“ pyta SA, nie formularz klienta** (Martin 09.12.2026: „Das wäre auch absolut eine Frage, die man für die SA macht“). Wersja z 07.12.2026 (pytanie jako strona startowa, osobno dla każdej osoby, z zaznaczaniem płci z góry) istniała tylko lokalnie i nie wyszła live. Pola `fuerWen` / `p2_fuerWen` zostają w `PatientForm`: mapper pisze je do `job_description`, gdy stoją w formularzu (np. z `leads.patient_form`); odpowiedź spoza listy (stary szkic z „Meine Eltern“) nie jest zapisywana (`FUER_WEN_TEXT` w mapperze). Pytanie „Wer lebt außerdem im Haushalt?“ od drugiej rundy 09.12.2026 też zadaje SA; pomocnicze `mitbewohnerOptionen`/`mitbewohnerAnzeige`/`fuerWenPassend` są usunięte, lista neutralnych odpowiedzi zostaje jako `MITBEWOHNER`.
- **Pytania tylko dla SA (nie w portalu klienta, decyzje Martina 12/2026):** rower/auto na miejscu, pieniądze na zakupy, język alternatywny, kto zastępuje w codziennej przerwie; od 08.12.2026 także powód opieki (`veraendert`/`entlassen`), pomoc na co dzień (`hilfe`), Hilfsmittel (`hilfsmittel`) i dom palących (`raucherhaushalt`) — dwa ostatnie nie były pytane także w formularzu live; od 09.12.2026 także kim jest osoba pod opieką (`fuerWen`/`p2_fuerWen`), kto jeszcze mieszka w domu (`mitbewohner`/`mbAndere`), jak dokładnie wygląda podnoszenie (`transfer`), codzienność przy demencji (`verhalten`), choroby (`diagnosen`/`p2_diagnosen`), szczególne potrzeby medyczne (`besonderheiten`), w czym pomaga się w nocy (`nachtDetail`), wyposażenie pokoju opiekunki (`ausstattung`, w tym własna łazienka i WLAN — formularz live pytał o oba), gdzie mieszka osoba kontaktowa z rodziny (`familieWo`) i kto robi zakupy (`einkaufWer`, `einkaeufeWie`). Listy odpowiedzi zostają w `pflegesituation.ts` (sekcja „Fragen der Beraterin“), mapper pisze te odpowiedzi do mamamii, gdy stoją w formularzu (np. z `leads.patient_form`). Wzrost (`groesse`) wrócił 08.12.2026 do formularza klienta i od trzeciej rundy 09.12.2026 znów pyta o niego SA, razem z `pflegedienst`, `familieNahe`, `aufgaben`, `einkaeufe` i `sonstigeWuensche`. Odpowiedzi cenotwórcze z kalkulatora zostają zablokowane (kłódka), jak dotąd.
- **Odpowiedzi, których mamamia nie oddaje** (`AUS_LETZTEM_BOGEN` = nowe pytania + `hilfsmittel`, `diagnosen`, `einkaeufeWie`): bez lokalnego szkicu formularz bierze je z ostatnio wysłanego formularza `leads.patient_form` (`pick()` w `AngebotCard`), więc na drugim urządzeniu nie znikają.
- **`patient_form_step`:** `metadata.step` to indeks strony z tabeli (0-based), wartości 1–3 jak w formularzu live — liczby porzuceń są porównywalne z danymi sprzed #195 (strony mają inne nazwy i częściowo inne pytania, numer znaczy „druga / trzecia / czwarta strona“). To samo dotyczy `schritt` w punktach pomiarowych.
- **Odpowiedzi zaznaczone z góry: nie ma** (od 09.12.2026). Mechanizm `auto` z podpisem „Anhand Ihrer Angaben vorausgewählt. Bitte prüfen.“ (płeć z „Meine Mutter“, „Demenz / Alzheimer“ w `diagnosen`, „Umlagern“ w `nachtDetail`, „Kochen“ w `aufgaben` przy parze) istniał tylko lokalnie i jest usunięty razem z pytaniami, których dotyczył. Pomiar `feld_gewaehlt` znaczy „z pustego na wypełnione przez klienta“.
- **Zapis nowych odpowiedzi do mamamii** → §6 `updateCustomer` („Pflegesituation 12/2026“).

- Błędy pokazują się dopiero po „Weiter →“/„Speichern“ — przy polu (`FormField`, `data-invalid`) i skrótem nad przyciskiem („Geschlecht fehlt“), który przewija do pola. Znikają na żywo po uzupełnieniu.
- **Kalendarz daty startu (krok 3, Registry #123, live z „1,2,3 ja“ Martina 14.10.2026):** `DateField` przy otwarciu wsuwa cały kalendarz w widok (dolna krawędź vs `visualViewport` minus przyklejony pasek przycisków minus 12 px, przewijany tylko jeden scroller, nigdy `scrollIntoView`, miejsce od razu na miesiąc z sześcioma tygodniami; przewijanie miesięcy nie przewija strony). Pasek `FormNav` jedzie w przepływie, dopóki pole jest rozwinięte (`pm:feld-aufgeklappt`). Zamknięcie poza kalendarzem tylko przy prawdziwym tapnięciu (≤ 10 px, bez `pointercancel`/scrolla) i dopiero przy `click`. Tapnięcia zaczęte w trakcie wsuwania nie liczą się (min. 450 ms, do 80 ms po ostatnim scrollu, maks. 1 s). Wcześniej (od #86) kalendarz na telefonie otwierał się za paskiem przycisków, tapnięcie w zasłonięty dzień trafiało „Zurück“/„Weiter“ i pole zostawało puste. Komunikat dla nieznanego PLZ (`einsatzortHinweis`, wariant A-R5.4): „Zu der Postleitzahl … kennen wir keinen Einsatzort. Unsere Pflegekräfte sind nur in Deutschland im Einsatz. Bitte prüfen Sie die Postleitzahl. Bei Fragen hilft Ihnen Marta Kapcio gern.“ (bez „vermitteln“).
- Ostatni przycisk („Bewerbungen erhalten“ od Registry #93, po wcześniejszym zapisie „Änderungen speichern“, Registry #90) jest zawsze aktywny: przy brakach skacze do pierwszego niepełnego kroku, inaczej `onSaveToMamamia` → `updateCustomer` → `patient_data_saved` (w `CustomerPortalPage`). Nad nim przed pierwszym wysłaniem zdanie „Kostenlos und unverbindlich. Ein Vertrag entsteht erst, wenn Sie eine Bewerbung annehmen und im Portal unterschreiben.“ (Registry #109; wcześniej zdanie o rezerwacji 72 h), po wysłaniu bez zdania. **Wyjątek od Registry #122:** w widoku przed pierwszym zapisem (`EinstiegVorSpeichern`) formularz dostaje prop `stand75b8df8` — ostatni przycisk „Speichern“ z przyciskiem „Zurück“ obok (nie link pod spodem), bez zdania nad nim, tekst ładowania „Speichern…“, przy stałych wartościach „Aus Ihrem Kostenrechner übernommen“ (jak w 75b8df8). Zapis i walidacja bez zmian.
- **Od Registry #122 (10.10.2026) przed pierwszym zapisem portal pokazuje znowu stan 75b8df8 (25.09. 15:56, ostatni przed #748)** — `src/components/portal/EinstiegVorSpeichern.tsx` + `MatchCardVorSpeichern.tsx`, w `CustomerPortalPage` gałąź `rueckbau = kompakt && !einstiegKompakt`. Powód: od #748 klienci z Google zapisywali Pflegesituation w 1. godzinie w 2 z 48 przypadków (wcześniej 42 ze 151); analiza: `seo-reports/analysen/profil-ursache-2026-10-10/ERGEBNIS.md`. Kolejność: nagłówek jak dziś w Kompakt-Einstieg (od 10.10., Martin: „oben den neuen Teil besser … die Sterne … nicht unterstrichen“) — `KopfVorSpeichern` z klocków `KompaktEinstieg.tsx`: `AngebotPerson` (inicjały, „Guten Tag, …“, „Ihr persönlicher Bereich“), H1 „Ihr Angebot zur 24-Stunden-Betreuung“, `AngebotSterne` (wiersz gwiazdek BEZ linku); na tle paper, margines 18 px; BEZ wstępu „Gerne übernehmen wir …“, bloku Testsieger i karty oferty; karta kosztów „Ihre Betreuungskosten“ (28 px pod nagłówkiem, `pt-7` zamiast `-mt-6`; cena, „Monatlich inkl. …“, Bestpreisgarantie, cztery haczyki „Täglich kündbar / Tagesgenaue Abrechnung / Erst auswählen, dann buchen / Keine Vermittlungsgebühr“, „Kosten erst, wenn die Pflegekraft da ist.“, porównanie z domem opieki, Testsieger, „Alle Kosten im Überblick“); „Für Sie ausgewählt / Passende Pflegekräfte“ (`#pflegekraefte`) z linkiem „Warum? Mehr“; karta „● Pflegesituation unvollständig / Noch 2 Minuten bis zu Ihren Bewerbungen / Vieles ist schon aus Ihrem Kostenrechner übernommen.“ z przyciskiem „Pflegesituation vervollständigen“ (`zurPflegesituation`, płynny skok do `#patientendaten`); karty `MatchCardVorSpeichern` (rekomendacja jako wiersz NAD kartą, „Einladen“ obrysowany z kłódką → przez `canInviteNurse` okno `WarumSheetVorSpeichern` „Warum erst die Pflegesituation?“ z przyciskiem do formularza; to samo z „Einladen“ w profilu); nagłówek `#patientendaten` „Für Ihre Bewerbungen · Pflegesituation · Unvollständig — Damit sich Pflegekräfte bewerben können. Vieles ist schon ausgefüllt.“ i formularz OTWARTY pod nim (`patientFormular(false, true)`); „In drei Schritten / So geht es weiter“ bez przycisku; FAQ jak dziś w Kompakt-Einstieg (od 10.10.): `FaqListe karte` — karta z „Deutsch-Niveaus“ + trzema pytaniami podstawowymi, „10 weitere Fragen“, dzisiejszy zestaw z pytaniem o Bestpreis (#118); `MartaBox` z pieczęcią. Pozostałe widoczne teksty bajt w bajt jak w 75b8df8. Pływające `AngebotsFeedback` NIE pojawia się (w 75b8df8 przez błąd z #114 nigdy nie było widoczne u prawdziwych klientów). `goto=anfragen` skacze dopiero, gdy lista opiekunek jest załadowana. Bez zmian zostają: `lead_by_token`, zapis do mamamii, telefon, data startu, stan ładowania listy (#749). Po pierwszym zapisie — widok Fassung 33 jak niżej. `?einstieg=kompakt` pokazuje przed zapisem Kompakt-Einstieg (porównanie / droga powrotu); na stałe z powrotem: `rueckbau` → `false`.
- **Od Registry #145 (03.11.2026, decyzja Martina: „Preis oben, kurze Hemmnisnehmer … Und dann sofort Pflegekräfte … Und dann geht's weiter“; NIE live bez jego „Ja“) przed pierwszym zapisem domyślnie „Pflegekräfte zuerst“** — `src/components/portal/EinstiegPflegekraefteZuerst.tsx`, w `CustomerPortalPage` gałąź `pflegekraefteZuerst = rueckbau && !einstiegAlt`. Stan 75b8df8 (`EinstiegVorSpeichern`, opis wyżej) zostaje bez zmian za `?einstieg=alt` (droga powrotu i obrazy „vorher“); `?einstieg=kompakt` bez zmian. Kolejność: nagłówek jak w #122 → `KostenkarteKompakt` (ta sama karta, niżej: pieczęć „Testsieger Die Welt“ mała obok ceny, zdanie o kosztach, wiersz Bestpreisgarantie, cztery punkty jako 2×2 także na telefonie — od 03.11. (Martin: „Es soll Hemmungen nehmen und zum Weitermachen animieren, um das Profil auszufüllen“) „Einladen kostenlos und unverbindlich / Erste Rückmeldungen häufig in 60 Minuten / Täglich kündbar / Keine Vermittlungsgebühr“ zamiast „Tagesgenaue Abrechnung“ i „Erst auswählen, dann buchen“, miękkie łączniki w `TRENNSTELLEN`, „60 Minuten“ z twardą spacją; „Kosten erst, wenn die Pflegekraft da ist.“, porównanie z domem opieki i wiersz Testsieger przeniesione na górę rozwijanego „Alle Kosten im Überblick“, punkt pomiarowy `kosten_aufgeklappt` bez zmian) → od razu „Passende Pflegekräfte“ (zdanie „Laden Sie ein, wer Ihnen gefällt. Dafür beschreiben Sie kurz die Pflegesituation.“, BEZ skrzynki „Noch 2 Minuten …“ i bez „Warum? Mehr“; karty `MatchCardVorSpeichern` z `einladenAktiv`: koralowy „Einladen“ bez kłódki, min. 44 px) → „Pflegesituation“ (zdanie „Danach können Sie Pflegekräfte einladen und bekommen Bewerbungen.“, nad formularzem `VormerkZeile` „Nach dem Speichern laden wir {Name} für Sie ein.“ ze zdjęciami/inicjałami) → formularz bez zmian → „So geht es weiter“, FAQ, Marta bez zmian.
  - **Vormerken:** „Einladen“ przed zapisem (karta i profil) przez `canInviteNurse` → `einladungVormerken`: okno `EinladenSheetVorSpeichern` „{Name} einladen“ (Name = `displayName`, „Pflegesituation vervollständigen“ = `zurPflegesituationAus('einladen_fenster')`, „Später“ zamyka) i zapis `caregiver_id` w stanie oraz w `localStorage` pod `pm_vorgemerkt_<token>` (`src/lib/vormerkungen.ts`; tylko id, bez imion; czytane razem z leadem, żeby po przeładowaniu karta od razu miała „Vorgemerkt ✓“). Karta vorgemerkt: przycisk „Vorgemerkt ✓“ (otwiera okno ponownie). Okno „Warum erst die Pflegesituation?“ otwiera się już tylko w `?einstieg=alt`. `Sheet` (`src/components/ui/Sheet.tsx`) przy zamknięciu oddaje fokus z `preventScroll: true` — bez tego Chrome/Edge na komputerze (ramka telefonu z własnym kontenerem scrolla) przerywały płynne przewijanie do formularza po „Pflegesituation vervollständigen“ (strona zostawała przy karcie).
  - **Po pierwszym udanym zapisie:** `onSaveToMamamia` (po `patient_data_saved`, tylko `vorSpeichern`) ustawia `einladenNachSpeichern`; efekt po `patientSaved` zaprasza po kolei wszystkich vorgemerkt, którzy są jeszcze na liście i `pending`, **tą samą drogą co przycisk po zapisie** (`einladenPflegekraft` = dawne wnętrze `confirmInviteNurse`: `inviteCaregiver`/StoreRequest; retry przy `cat=authorization` tuż po zapisie — przycisk ręcznie 3 × 5 s jak dotąd, droga automatyczna **6 × 5 s** (`src/lib/einladenWiederholung.ts`), bo startuje ok. 1 s po `updateCustomer`, w środku okna, w którym mamamia odrzuca StoreRequest (#102: „would succeed 5-15s later“); nieudane próby nie liczą się do limitu (proxy zapisuje próbę dopiero po sukcesie); test na stagingu przed „Ja“ jeszcze otwarty; limit 5/h z oknem `InviteRateLimitModal` — po limicie pętla stop, event `caregiver_invited`). Job jest `visibility: public` od onboardu, serwer nie blokuje zaproszeń przed zapisem (bramka była tylko w UI), więc zaproszenie zaraz po zapisie = to samo, co klik klienta po zapisie. Na końcu toast „{Name} ist eingeladen.“ / „{Name1} und {Name2} sind eingeladen.“ tylko gdy nic nie padło; przy błędzie zostaje dotychczasowy komunikat („Einladung konnte nicht gesendet werden …“), karta zostaje do zaproszenia. Vormerkungen potem skasowane; stare vormerkungen z wcześniejszej wizyty kasowane, gdy formularz zapisano gdzie indziej (`schonAbgesendet && !abgesendetInSitzung`). Podgląd (`?preview=patient`): tylko stan (status `invited` + toast), nic do mamamii.
  - **Nachbesserung 2 (03.11.2026, polecenie Martina, wording 1:1):** (1) zdanie Martina „Erste Rückmeldungen kommen häufig innerhalb von 60 Minuten.“ (czas podał Martin) doklejone do drugiego tekstu okna („Das dauert etwa 2 Minuten. Danach laden wir {Name} für Sie ein. Erste Rückmeldungen …“) i do wiersza „Pflegesituation“ („Danach können Sie Pflegekräfte einladen und bekommen Bewerbungen. Erste Rückmeldungen …“); (2) w `KostenkarteKompakt` pod małą pieczęcią jednowierszowa etykieta „6× Testsieger DIE&nbsp;WELT“ (`whitespace-nowrap`, cena też `whitespace-nowrap` — na 375 px „€“ spadało do drugiej linii), pieczęć bez zmian; cena + blok pieczęci potrzebują ok. 300 px, a wnętrze karty ma 307 px na 375, 292 na 360 i 252 na 320 ⇒ poniżej 375 px cena `text-[40px]` (`min-[375px]:text-[46px]`), a wiersz ma `flex-wrap` — na 320 px blok pieczęć+etykieta schodzi pod cenę zamiast wystawać z karty (zmierzone WebKit + Chromium 320/360/375/390, `portal_lage.json` → `kostenkarteBreiten`); (3) toast z kolejką `src/lib/toastWarteschlange.ts` (`useToastWarteschlange`): podziękowanie po pierwszym zapisie jest `geschuetzt` (`DANK_DAUER_MS` = 7 s), komunikaty drogi automatycznej (`{Name} ist eingeladen.` i dotychczasowe błędy) są `hintenAn` i pokazują się dopiero po nim; ramka toastu stoi zawsze w DOM z `role="status" aria-live="polite" aria-atomic="true"`; (4) imiona w wierszu i toaście z twardą spacją (`nameGeschuetzt` w `namenListe`); (5) maks. 5 vormerkungen (`MAX_VORMERKUNGEN`, także przy czytaniu/zapisie `localStorage`); `vorgemerktEinladbar = einladbareVormerkungen(vorgemerkt, offeneKartenIds, freieEinladungen)` — tylko widoczne karty `pending`, max 5 i nigdy więcej niż wolne zaproszenia w tej godzinie (`limit − used` z `getInviteRateState`); ta sama lista steruje „Vorgemerkt ✓“, wierszem i automatycznym zaproszeniem; odrzucona karta (`declineNurse`) i karta niewidoczna (efekt po załadowaniu listy, tylko przed zapisem) tracą vormerkung także w `localStorage`; gdy limit pełny, „Einladen“ otwiera „Warum erst die Pflegesituation?“ (bez obietnicy zaproszenia); (6) vormerkungen czytane i zapraszane wyłącznie w trybie `modusPflegekraefteZuerst = !einstiegAlt && !einstiegKompakt` — `?einstieg=alt`/`kompakt` ich nie ładują i nie kasują. `pflegekraftAuswahl` przeniesione wyżej (przed wczesne `return`), bo efekt sprzątania potrzebuje go w zależnościach; treść bez zmian. Nowe kolory: tylko tokeny `pm-*`.
- **Od Registry #147 (live 08.11.2026 razem z #825/#826; Martin: „Passt alles … bring alles live“) przed pierwszym zapisem domyślnie Minimal-Einstieg** — `src/components/portal/EinstiegMinimal.tsx`, w `CustomerPortalPage` gałąź `minimalEinstieg = pflegekraefteZuerst && !einstiegZuerst`. „Pflegekräfte zuerst“ (#145) tylko za `?einstieg=zuerst`; `?einstieg=alt`/`kompakt` bez zmian. Kolejność: w pasku nawigacji „6× Testsieger / DIE WELT“ (`TestsiegerKopf`) → „Guten Tag, …“ → karta oferty (cena „/ Monat“, zielone „Nach Zuschüssen ca. X € im Monat“ z `eigenanteilAus` — lustro logiki maila, szary „rund Y € weniger als im Pflegeheim“, lista Bestpreisgarantie ⓘ / Keine Vorauszahlung / Keine Vermittlungsgebühr / Keine Mindestlaufzeit, „Details“ rozwija `KostenAufstellung` (punkt `kosten_aufgeklappt`), kennzahlen 4,9 ★ / 20 Jahre / 6× in Folge) → „Passende Pflegekräfte“ jako wiersze (zdjęcie, „Imię, wiek“, doświadczenie, Deutsch, cena klienta `kalkulation.bruttopreis`, „Einladen“ → „Eingeladen ✓“ = vormerken z #145, po pierwszym zapisie automatyczne zaproszenie). Stały przycisk „Bewerbungen erhalten →“ / „100% kostenfrei & unverbindlich“ (sticky-kotwica bez wysokości na końcu górnej części; `zur_pflegesituation` źródło `hauptknopf`) chowa się, gdy formularz wchodzi w kadr. Formularz `AngebotCard schlicht`: karta z nagłówkiem na `pm-coral-tint` (tytuł „Pflegesituation vervollständigen“, zdanie o 60 minutach, „Schritt X von 4“ + cienki pasek, „Zurück“ w tej linii), pierwsza strona = pierwsza połowa kroku 1 (Anzahl zablokowana + Geschlecht; odpowiedź przechodzi dalej sama), przycisk pod formularzem (nie sticky): „Weiter →“, w ostatnim kroku „Bewerbungen erhalten“; nagłówki osób jako pasek z numerem. Marta: `KontaktReiter` przy prawej krawędzi (własna sticky-kotwica na całą stronę), tap otwiera małą kartę obok (zdjęcie, godziny, Anrufen/WhatsApp, osobno gwiazdki i pieczęć); poza 8–20 (`istErreichbar`, Europe/Berlin) kropka szara, „Anrufen“ wyszarzone bez linku + „Außerhalb der Geschäftszeiten können Sie Marta per WhatsApp schreiben.“ (tak samo w `MartaBox`). Niżej „So geht es weiter“ (krok 1 = link do formularza, źródło `schritte`), FAQ (`FaqListe minimal`: „Ist das legal?“, „Warum ist Primundus günstiger als andere?“ na górze, 6 widocznych), Marta. Wcześniejszy szkic z „Rückruf vereinbaren“ cofnięty (route `/api/rueckmeldung` bez zmian). Szczegóły i decyzje: CLAUDE.md Registry #147.
- **Od Registry #161 (Martin 09./10.11.2026, „Ja, mach“) formularz w Minimal-Einstieg (`AngebotCard schlicht`)**: większe pismo przez kontekst `FormLesbar` (FormField + ChipSelect); stałe wartości z kalkulatora jako wiersz z kłódką, „Weitere Personen im Haushalt“ zostaje (cenotwórcze); zdanie nagłówka tylko w kroku 1; ostatni przycisk „Speichern“ bez podpisu (po pierwszym wysłaniu dalej „Änderungen speichern“). Telefon w kroku 3 tylko bez wiarygodnego numeru (decyzja raz, przy pierwszym pokazaniu kroku 3). **Start:** `StartWahl` zamiast kalendarza — Schnellstmöglich / In 1–2 Wochen / In 2–4 Wochen / Ab einem Datum; zapisywana JEDNA data `startDate` (→ `arrival_at`) = pierwszy dzień przedziału (+3 / +7 / +14 dni od dziś, liczone na nowo przy „Speichern“), brak opcji „Noch unklar“; po przeładowaniu data pokazuje się jako „Ab einem Datum“. **Pola tekstowe** (noc „Was ist zu tun?“, Diagnosen, Sonstige Wünsche, Einkäufe „Wie?“, Aufgaben) jako `VorschlagText`: propozycje do tapnięcia dopisują słowo do tekstu („, Wort“), ponowne tapnięcie wycina dokładnie ten fragment, pole pojawia się po pierwszym tapnięciu lub „+ Weiteres“; Enter w polu zamienia się na „, “ (widok „Angaben ändern“ ma dla nocy i zakupów jednowierszowy `<input>`, który wyrzuca łamania linii). Zapisywany jest WYŁĄCZNIE tekst — mapping do mamamii bez zmian. Listy (`VORSCHLAEGE`) z 166 zapisanych formularzy prod (tylko zliczenia), „Auto“ znika przy Führerschein Nein, „tierlieb“ przy Haustiere = Keine, „Erfahrung mit Demenz“ bez demencji (chyba że już stoi w tekście). Wiersz zaproszonej opiekunki: „Eingeladen ✓“ jako zielony tekst bez tła. Szczegóły: CLAUDE.md Registry #161.
- **Od Registry #162 (13.11.2026, akceptacja Martina na obrazach, „passt, bereite den Livegang vor“) nowy przebieg Minimal-Einstieg przed pierwszym zapisem.** Tylko frontend (`EinstiegMinimal.tsx`, `AngebotCard.tsx`, `CustomerNurseModal.tsx`, `FaqListe.tsx`, `MartaBox.tsx`, `CustomerPortalPage.tsx`). **Po stronie backendu nic do zrobienia:** bez migracji, bez zmian w edge functions, `patientFormMapper`/`updateCustomer`, `inviteCaregiver` i bridge `/api/lead-event` bez zmian (żaden nowy event).
  - **Kolejność:** `TestsiegerKopf` → nagłówek `KopfBereich` (małe szare „Guten Tag, …“, h1 „Ihr Preis für die Betreuung zu Hause“, karta ceny z „Details“, zielonym „Nach Zuschüssen ca. …“, porównaniem z domem opieki, h2 „Warum Primundus?“ nad punktami „Bestpreisgarantie“ / „Keine Vermittlungsgebühren“ / „Tägliche Kündigung“ / „Taggenaue Abrechnung“, kennzahlen) → lista „Ihre Pflegekräfte-Auswahl“ (`#pflegekraefte`, zdanie „Diese Pflegekräfte sind verfügbar und passen zu Ihrer Anfrage.“; wiersz = jeden przycisk na całą szerokość: zdjęcie jako pionowy prostokąt 96 × 124 px (Registry #193, wcześniej koło 72 px), imię i wiek, doświadczenie, Deutsch, strzałka, tap otwiera profil; **bez ceny i bez „Einladen“**, pod listą brak przycisku) → **od razu formularz** (`#patientendaten`, `AngebotCard schlicht`, `kopf = formularKopf()`): nad kartą h2 „Pflegesituation vervollständigen“ i tylko w kroku 1 zdanie „Beschreiben Sie kurz die Situation. …“; w nagłówku karty przycisk „Betreuung für 1 Person“ / „Betreuung für 2 Personen“ z kłódką (tap = dotychczasowe wyjaśnienie, że wartość jest cenotwórcza) zamiast pola „Anzahl zu betreuender Personen“ (pola nie ma też na stronie B kroku 1); „Weiter“ i pasek postępu zielone, bez linii między polami; przy stałych wartościach „Aus Ihren bisherigen Angaben übernommen“. Pod kartą MartaBox „Lieber persönlich beraten lassen?“, „So geht es weiter“ (`AblaufGutePhase`, krok 1 z zielonym przyciskiem do formularza), FAQ bez dwóch pytań o „Einladen“, MartaBox „Noch Fragen?“. **Stałego przycisku „Bewerbungen erhalten“ już nie ma.**
  - **Bez zaproszeń przed zapisem:** w Minimal-Einstieg przed pierwszym zapisem (`ohneEinladenVorSpeichern(minimalEinstieg)` = Minimal-Einstieg i `vorSpeichern`) nic nie jest vorgemerkt, wiersz vorgemerkt nad formularzem się nie pokazuje, a **po pierwszym zapisie nikt nie jest zapraszany automatycznie** (ścieżka #145 `einladenNachSpeichern` działa już tylko w `?einstieg=zuerst`). Okno profilu (`CustomerNurseModal`, nowy prop `zumFormular`): zamiast „Nein danke“ i „Einladen“ jeden zielony przycisk „Pflegesituation vervollständigen“ ze strzałką w dół, który zamyka okno i skacze do formularza; `onInvite` i `onDeclineMatch` są wtedy `undefined`. Po zapisie wszystko jak dotąd (zaproszenie klikiem klienta przez `inviteCaregiver`). Stare vormerkungen z `localStorage` (`pm_vorgemerkt_<token>`) z poprzedniej wersji nie są zapraszane; kasuje je sprzątanie z #145 przy następnej wizycie po zapisie.
  - **Punkty pomiarowe:** `zur_pflegesituation` bez źródła `hauptknopf` (typ zostaje dla starych danych); nowy skok z okna profilu wysyła `zur_pflegesituation` {quelle: `karte`}; `schritte` = zielony przycisk w „So geht es weiter“. `formular_sichtbar` mierzy teraz pierwsze pole = Geschlecht (wcześniej Anzahl; liczba osób w nagłówku karty nie jest `data-field`), `feld_beruehrt` dla `anzahl` znika. W Minimal-Einstieg przed zapisem brak `einladen_getippt` i `einladung_vorgemerkt`, po pierwszym zapisie brak `einladung_nach_speichern`. **`patient_data_saved` bez zmian.**
  - **Celowe różnice:** przebieg pod ostatnim krokiem kalkulatora (`ABLAUF_NACH_ABSENDEN`, #151/#152) zostaje stary; mail z ofertą zostaje przy „Ihr persönliches Angebot“, swoich punktach i przycisku „Bewerbungen erhalten“. Droga powrotu: revert merge-commita; `?einstieg=zuerst` (#145) i `?einstieg=alt` bez zmian. Szczegóły: CLAUDE.md Registry #162.
- **Od Registry #163 (14.11.2026, Martin: „Im Portal fehlt der Text und Button unter den PKs … einladen zur Bewerbung … Dann Popup, wenn Daten noch fehlen. Weil so versteht es keiner“, akceptacja na obrazach: „Passt. Mach live“) zapraszanie wraca przez profil.** Frontend + mail z ofertą (`kundenMails.ts`). **Po stronie backendu:** bez migracji, `inviteCaregiver` i bridge `/api/lead-event` bez zmian (żaden nowy event); po merge trzeba ręcznie wdrożyć `send-scheduled-emails` na prod (merge wdraża tylko staging).
  - **Ramka pod listą** `[data-liste-knopf]`: „Ihre Angaben sind noch unvollständig“ (bursztyn, ikona), zdanie „Beschreiben Sie kurz die Pflegesituation. So verstehen die Pflegekräfte, worauf es bei Ihnen ankommt, und können sich unverbindlich bewerben. Das dauert ca. 2 Minuten.“ i zielony przycisk „Pflegesituation vervollständigen ↓“ (`zur_pflegesituation` {quelle: `hauptknopf`}). Tylko gdy są wiersze. Zdanie nie stoi już nad formularzem (`formularKopf().zeile` = '').
  - **Okno profilu przed zapisem** (`CustomerNurseModal`, nowy prop `einladenVorSpeichern` przed `zumFormular`): zielony przycisk „Zur Bewerbung einladen“ (`[data-profil-einladen]`) → `einladen_getippt` {quelle: `profil`}, profil się zamyka, `einladungVormerken(selectedNurse.caregiverId, …)` = vormerken z #145 i okno `EinladenSheetVorSpeichern` „{Name} einladen“ (tekst Martina z 03.11. bez zmian; prop `gruen` tylko w Minimal-Einstieg — nowy wariant `gruen` w `Button`, `?einstieg=zuerst` zostaje koralowy). Bez „Nein danke“ przed zapisem. **Tylko dla otwartych kart z listy** (`offeneKartenIds` — tylko je zaprasza przebieg po zapisie); inne profile przed zapisem (już obsłużone, Interesse, link `cg=` do opiekunki spoza piątki) zachowują `zumFormular` z #162 („Pflegesituation vervollständigen ↓“, źródło `karte`).
  - **Wiersz vorgemerkt:** zielone „✓ Eingeladen“ pod danymi, wiersz dalej jednym przyciskiem (profil); nad formularzem `VormerkZeile` „Nach dem Speichern laden wir {Name} für Sie ein.“. **`ohneEinladenVorSpeichern` usunięte:** po pierwszym zapisie `einladenNachSpeichern` (#145) zaprasza vorgemerkt automatycznie także w Minimal-Einstieg (toast „… ist/sind eingeladen.“, `einladung_nach_speichern`). Stare vormerkungen z 08.–13.11. (`pm_vorgemerkt_<token>`) znowu się pokazują i zostaną zaproszone przy pierwszym zapisie.
  - **Mail z ofertą:** przycisk „Angebot & Pflegekräfte anzeigen →“ (`KNOPF_TITEL`, w HTML `&amp;`), link `?token=…&m=eb` (góra portalu) zamiast `goto=anfragen`; pozostałe maile bez zmian. Źródło `mail` w `zur_pflegesituation` pochodzi odtąd tylko z maili przypominających. Szczegóły: CLAUDE.md Registry #163.
- **Od Registry #164 (14.11.2026, akceptacja Martina na obrazach, ostatnio „Oki“) opiekunka wygląda wszędzie tak samo jak wiersz listy, strona po zapisie jak przed zapisem od kroku 2.** Tylko frontend + lista punktów pomiarowych bridge'a (`project 3/lib/messpunkte.ts`); bez migracji i bez zmian w edge functions (w `send-scheduled-emails/index.ts` tylko komentarz). **Po stronie backendu nic do zrobienia.**
  - **Przed zapisem:** pod 5. wierszem link `[data-weitere-anzeigen]` „5 weitere Pflegekräfte anzeigen“ (taupe, nigdy zielony), +5 wierszy, maksymalnie dwa razy; pierwsze 5 zostaje na miejscu. Vormerkungen z wierszy 6–15 po przeładowaniu otwierają tyle stron, ile trzeba, i po pierwszym zapisie są zapraszane. W profilu „Zur Bewerbung einladen“ tylko gdy jest wolne miejsce (max 5), inaczej przycisk do formularza. Nowy punkt pomiarowy `weitere_pflegekraefte` {seite}.
  - **Po zapisie:** „So geht es weiter“ = ta sama ramka co przed zapisem od kroku 2 (`AblaufGutePhase ab={1}`, krok 2 „Bewerbungen erhalten“ z tekstem `SCHRITT_2_NACH_SPEICHERN`, beżowe tło, przycisk koralowy „Pflegekräfte einladen ↓“); bez zrobionego kroku i bez „Ihr Wunschstart“. Opiekunki jako te same wiersze (`ZeilenListe` + `PflegekraftZeile einladen`) z obramowanym koralowym „Einladen“ (wypełnia się przy hover/tap), logika jak karta (`canInviteNurse`/`confirmInviteNurse`). **Od 10.12.2026 strona po zapisie nie skacze przy ładowaniu** (beta, klient 10185: „Angebot und Pflegesituation“ zjeżdżał z 539 na 1600 px, lista ładowała się 5–12 s): dopóki ładują się Bewerbungen, „So geht es weiter“ stoi jako szara płaszczyzna tej samej wysokości (`AblaufGutePhase platzhalter`, `standLaedt`, treść niewidoczna i `aria-hidden`); lista ma od razu ramkę `ZeilenListe laedt` z 5 `PlatzhalterZeilen mitKnopf` (wysokość wiersza z dwiema danymi i „Einladen“, 124 px; przed zapisem bez `mitKnopf`, jak dotąd) zamiast kartki „Wir laden Ihre Pflegekräfte …“; przycisk „Pflegekräfte einladen ↓“ stoi już w trakcie ładowania listy. Zostaje −99 px po ~2 s (nagłówek „Einen Moment — Ihre Bewerbungen werden geladen.“ jest dłuższy niż „Ihre Suche läuft“); gdy przyjdzie mniej niż 5 opiekunek albo wiersz bez lat doświadczenia, reszta strony podjeżdża trochę do góry.
  - **Wszędzie:** `PflegekraftProfil` = głowa wiersza (okrągłe zdjęcie, „Imię, wiek“, lata doświadczenia, „Deutsch X“) bez Elite/Stammkraft, liczby Einsätze i dostępności — karta aplikacji, Interesse, Gebucht, BookedScreen.
  - **Aplikacja (`AppCard`):** szare nagłówki „Pflegekraft“, „Angebot“ (Tagessatz z miesięczną ceną, Anreise, Abreise, Reisekosten), „Nachricht“; pod „Angebot prüfen“ `PunkteUndKennzahlen` jak w karcie ceny; bez przycisku czatu (był tylko w podglądzie). **„Angebot prüfen“:** nowy wskaźnik kroków, krok 1 w sekcjach Pflegekraft/Angebot/Nachricht, nad „Weiter“ „Sie unterschreiben erst in Schritt 3.“; kroki 2 i 3 i teksty umowy bez zmian.
  - **Profil (`CustomerNurseModal`):** ramka „Warum {Imię} zu Ihnen passt“ z `src/lib/passtZuIhnen.ts` (przed zapisem kalkulator: osoby/mobilność/noc + zawsze demencja i nietrzymanie; po zapisie formularz z tej sesji > mamamia (nie `draft`) > `lead.patient_form` > kalkulator; linia mobilności tylko gdy opiekunka akceptuje ten poziom), objaśnienie poziomu niemieckiego po kliknięciu ⓘ (teksty `LANGUAGE_LEVELS`), sekcja „Über {Imię}“ (Nationalität, Familienstand, Persönlichkeit, Hobbys, Nichtraucherin, Führerschein, Pflegeberuf erlernt, Weitere Qualifikationen), „Letzte Einsätze“; usunięte: Elite, Erfahrungsstufen, płeć, rok urodzenia, waga, wzrost, akceptowana mobilność, emoji, dostępność. Stopka „Laden Sie {Imię} ein, sich zu bewerben.“, po zapisie „Nein danke“ + „Einladen“ (koral), przed zapisem „Zur Bewerbung einladen“ (koral). Szczegóły: CLAUDE.md Registry #164.
- **Wiersz gwiazdek w nagłówku nie jest linkiem** (Registry #122, Martin 10.10.: „Das muss aber nicht unterstrichen sein, damit man da das nicht draufklickt“): `BewertungsZeile link={false}` renderuje `<p>` — bez `href`, bez podkreślenia, bez pola dotyku 44 px, bez hover/focus; `AngebotSterne` (jedyny wiersz gwiazdek w nagłówku: Rückbau i `?einstieg=kompakt`) używa tego wariantu. Po zapisie i na ekranie „gebucht“ w nagłówku nie ma gwiazdek — tam bez zmian. Linkiem do `primundus.de/erfahrungen` zostają: gwiazdki w karcie Bewerbung (`AppCard vorteile`), w karcie kosztów looku „ruhig“ (`KompaktVertrauen`) i w `MartaBox`; maile bez zmian.
- **Od Registry #114 (Fassung 30 + 33, live 06.10.2026) do Registry #122 widok standardowy przed zapisem to Kompakt-Einstieg w wyglądzie „angebot“ (od #122 tylko z `?einstieg=kompakt`)** (`src/components/portal/KompaktEinstieg.tsx`, `KOMPAKT_LOOK`; `?look=ruhig` pokazuje starszy szkic i dotychczasowy widok po wysłaniu, tylko do porównania). Przed pierwszym wysłaniem (`kompakt` = brak aplikacji, `!patientSaved`, `!schonAbgesendet`, `!lokalAbgesendet`): nagłówek z inicjałami („Guten Tag … / Ihr persönlicher Bereich“), tytuł „Ihr Angebot zur 24-Stunden-Betreuung“, gwiazdki, wstęp, wiersz Testsieger; karta oferty (`#angebot`: „Ihr Angebot vom …“, zakres i osoby, cena miesięczna, „Kosten im Überblick ›“ otwiera `#kosten-ueberblick`, cztery punkty); „So geht es weiter“ (3 kroki, link „Jetzt vervollständigen ›“ w kroku 1 otwiera formularz); sekcja „1 · Pflegesituation ergänzen und Pflegekräfte einladen“ (`#pflegekraefte`) z kartą „Achtung: Es fehlen noch Angaben zur Pflegesituation“ (`#patientendaten`) — przycisk „Jetzt vervollständigen“ otwiera formularz W karcie (`AngebotCard eingebettet`), pod nią karty `MatchCard` (rekomendacja pierwsza, „Profil vervollständigen & einladen“ → formularz); FAQ jako karty (`FAQ_ANGEBOT`), Marta bez pieczęci.
- **Po wysłaniu (Fassung 33, `nachAbsendenNeu`)**: ten sam nagłówek, tytuł „Ihre Suche läuft“ + „Passende Pflegekräfte sehen jetzt Ihre Anfrage und können sich bei Ihnen bewerben.“; „So geht es weiter“ ze stanem (`AngebotAblaufStand`, zastępuje `SucheStand`): krok 1 „Pflegesituation vollständig“ (zielony haczyk) z linkiem „Pflegekräfte einladen ›“, krok 2 „Bewerbungen erhalten“ aktywny, krok 3 jak przed wysłaniem + „Ihr Wunschstart“ z formularza; sekcja „Pflegekräfte einladen“ (bez czerwonej 1, `MatchCard breit`); obszar „Angebot und Pflegesituation“: JEDNA karta, dwa rozwijane wiersze — oferta (ta sama treść co przed wysłaniem; przy otwartej aplikacji bez ceny w wierszu) i „Ihre Pflegesituation · ✓ Vollständig · Angaben ansehen“, który otwiera formularz w karcie (`patientFormular(true)`, „Änderungen speichern“). W krokach NIE ma linku do zmiany danych (decyzja Martina 06.10.). Karta bez `overflow-hidden`, bo pasek przycisków formularza jest `sticky`. Obszar stoi też przy otwartej aplikacji (wcześniej Pflegesituation była wtedy ukryta).
- **Pływające `AngebotsFeedback`** („Was sagen Sie zum Angebot?“): od Registry #114 obserwator czeka na `#patientendaten` (MutationObserver) — przy pierwszym renderze stoi ekran „Ihr Angebot wird geladen…“ i dawny efekt rezygnował na zawsze, więc od 12.08. pytanie nie pojawiło się u żadnego prawdziwego klienta (podgląd startuje „reif“, dlatego tego nie widać było). Warunki bez zmian: 45 s, sekcja w widoku, nie nad formularzem, nigdy po wysłaniu. Od Registry #122 także nigdy w widoku przed zapisem ze stanu 75b8df8 (`!rueckbau`).
- **Ekran po rezerwacji (`BookedScreen`, Fassung 34, Registry #115, live 06.10.2026)**: ten sam wygląd co przed i po wysłaniu. Nagłówek z inicjałami i powitaniem (`AngebotPerson`, prop `kopf`), duży tytuł po lewej (bez emoji 🎊/📋), „Einsatz-Zeitraum & Kosten“ jako sekcja z nagłówkiem (`MonatsAufstellung abschnitt`; w dialogu „Angebot prüfen“ zostaje mały wiersz), „Als Nächstes“ jako JEDNA karta z krokami (kółka jak w „So geht es weiter“: zielony haczyk = zrobione, czerwony numer = do zrobienia, szary = później; chipy statusu zostają), „Vertrag jetzt abschließen →“ to standardowy `Button` (czerwony zamiast zielonego), na końcu `MartaBox` (prop `sterne`; bez propa brak skrzynki). Przy zakończonym einsatzu sekcja nazywa się „Ihre Unterlagen“ zamiast „Als Nächstes“ (jedyna zmiana tekstu). Uwaga: skrzynka „Hinweis der Agentur“ na tym ekranie czyta tylko `coverMessage` (= wyłącznie mocki podglądu), więc prawdziwi klienci jej tu nie widzą (AppCard i „Angebot prüfen“ pokazują `application.message`).
  Od Registry #116 (Fassung 35, decyzja Martina 06.10.2026) zdanie pod tytułem nazywa doradczynię: „Ihr Vertrag ist unterschrieben. Marta Kapcio oder ein Kollege meldet sich in Kürze persönlich bei Ihnen, um die Anreise zu besprechen.“; przy umowie w przygotowaniu: „Wir bereiten Ihre Vertragsdokumente vor. Marta Kapcio oder ein Kollege meldet sich in Kürze persönlich bei Ihnen.“ (imię z twardą spacją, żeby się nie łamało).
- **Strona „gebucht“ dla prawdziwych klientów (Registry #139, Martin 24.10.2026: „Passt so“)**: zarezerwowany klient (`acceptedApp`, prawdziwy lead z tokenem, NIE tryb podglądu) widzi `GebuchtSeite` zamiast `BookedScreen` (opis powyżej zostaje dla drogi powrotu: `GEBUCHT_SEITE_NEU = false` w `CustomerPortalPage`, oraz dla `?preview=gebucht&seite=alt`). Dane buduje czysta funkcja `src/lib/gebuchtDaten.ts:gebuchtDatenAusPortal` (testy `src/__tests__/gebuchtDaten.test.ts`, integracja `integration/gebuchtEcht.test.tsx`):
  - **umowa per opiekunka** (spec 5.2): podpis w tej sesji albo wiersz akceptu z `contract_snapshot` dla TEJ `caregiver_id` = `unterschrieben`; `canCompleteContract` = `offen`; lead ma umowę, ale dla innej opiekunki = `anderer` (decyzja 5 B, bez kosztów); inaczej `vorbereitung`. Data = `contract_snapshot.datum`, inaczej `accepted_at`. PDF = `/api/contract-pdf/<lead>?token=…&application_id=<ta Bewerbung>` (przy agencyjnym `fc-<id>` liczba za `fc-`);
  - **stawka dzienna** tylko przy `unterschrieben`: `contract_snapshot.tagessatz` („EUR 95,00“), inaczej wylistowana (nie syntetyczna, nie `fc-`) Bewerbung Monat/30 — nigdy `JobOffer.salary_offered`; brak źródła ⇒ brak wiersza kosztów;
  - **einsatz** = wiersz `lead_jobs` joba sesji (`mmJobOffer.id`), bez lustra daty z JobOffer i status nieznany (wtedy bez danych przyjazdu); lista `lead_jobs` zasila „Folgeeinsatz“ i „Ihr aktueller/nächster Einsatz“;
  - **przyjazd** wyłącznie z GET bridge'a (`fetchLeadEventsOderNull(token, ['caregiver_arrival_scheduled'])`; `null` = bridge nie odpowiedział ⇒ `brueckeOk=false`), tylko dla joba w statusie `gebucht`, bez wpisów `test`;
  - **zdanie o mailu** (`bekommtMail`) tylko z adresem i nie dla vermittlerów;
  - **numer alarmowy** z RPC `notfall_telefon(p_token)` (`src/lib/supabase.ts:fetchNotfallTelefon`, migracja 20261024150000): tylko prawdziwy lead, nigdy w trybach podglądu, nigdy w logach; brak/błąd ⇒ `null` ⇒ brak pola. Ta sama wartość w Hilfe-Blatt (`ContactPopup vorKontakt`, `zeiten` „täglich 8–20 Uhr“) i bez „sofort verfügbar“ w profilu (`ohneVerfuegbarkeit`).
  Strona renderuje się dopiero, gdy są annahmy (`annahmenBekannt`), `lead_jobs` (dane lub błąd) i odpowiedź bridge'a (maks. 4 s, potem `null`); do tego czasu spinner bez tekstu — bez stanu pośredniego, który zaraz by się przełączył. Handlery: profil opiekunki; „Vertrag jetzt abschließen →“ = `setContractApp(acceptedApp)` tylko przy `canCompleteContract`; „Unterschriebenen Vertrag ansehen →“ (modal umowy z tej sesji) tylko gdy brak linku PDF; link do innego einsatzu `/?token=…&job=<lead_jobs.id>` (jak `JobsOverviewPage`). Różnica do `BookedScreen`: gdy einsatz wg dat jest zakończony (`B`), a umowa otwarta, strona nie pokazuje przycisku dopisania umowy (reguła `schritte()` w `lib/gebuchtStand.ts`).
- Widok poniżej (Registry #109) zostaje tylko dla `?look=ruhig` i przypadku `lokalAbgesendet` bez potwierdzenia z serwera:
  Przed formularzem (od Registry #109 słownictwo jak do 24.09., wygląd nowy): nad opiekunkami zdanie „Gefällt Ihnen eine Pflegekraft, laden Sie sie ein, sich bei Ihnen zu bewerben. Das ist kostenlos und unverbindlich: …“ i karta „Noch 2 Minuten bis zum Einladen“ (bez linii statusu) z przyciskiem „Jetzt vervollständigen →“ (`zurPflegesituation`); na każdej karcie opiekunki koralowy przycisk na całą szerokość „Profil vervollständigen & einladen“, który przez `canInviteNurse` skacze prosto do formularza (okno „Warum erst die Pflegesituation?“ i link „Warum? Mehr“ usunięte); nagłówek formularza „Pflegesituation · Unvollständig — Jetzt konkrete Bewerbungen erhalten“; „So geht es weiter“ krok 1 z przyciskiem „Jetzt vervollständigen →“. Do tego pływające `AngebotsFeedback` („Was sagen Sie zum Angebot?“, event `angebots_feedback`, po 45 s i gdy #patientendaten w widoku, nie nad formularzem). `AngebotFrage` nie jest renderowane. Po wysłaniu: `SucheStand`. Przy otwartej aplikacji: odliczanie 72 h (`src/lib/reservierung.ts`, ta sama reguła co auto-reject w `detect-caregiver-events`; od Registry #136 per aplikacja: kotwica = pierwszy `application_received` z tym samym `application_id`, reakcja liczy się z tym samym `application_id` albo z pary (job, opiekunka) PO tej kotwicy; aplikacje z kotwicą przed `JE_BEWERBUNG_AB` = 13.10.2026 liczone dalej per para, jak serwer).
- Chipy zapisują niezmienione wartości (`Pflegegrad 3`, `71-80 kg`); krótsze etykiety tylko w widoku (`ChipSelect labels`).
- Od 10.12.2026 (Martin, test na becie, klient 10185) ponowne tapnięcie wybranej odpowiedzi w `ChipSelect` jej NIE czyści; zmiana tylko przez tapnięcie innej. Wcześniej tapnięcie „dla potwierdzenia“ kasowało odpowiedź z kalkulatora (np. Wunschgeschlecht) i przy zapisie wyskakiwało pole obowiązkowe; wyczyszczona odpowiedź nieobowiązkowa i tak nie szła do mamamii (mapper pomija pusty wybór). `ChipMulti` („Mehrere möglich“) dalej odznacza drugim tapnięciem.
- Szkic w `localStorage` pod `patient_<token>` (`_isDraft`), event `patient_form_step` (`metadata.step` = osiągnięta strona, 0-based: 1–3, także po Registry #195) raz na krok i sesję. Bridge `/api/lead-event` zapisuje od Registry #109 KAŻDY krok (`NON_DEDUPED_EVENTS`; wcześniej dedupe po (lead, typ) zostawiał tylko pierwszy krok na lead), bez maili. Od Registry #122 także klucz sesji w `reportLeadEvent` zawiera krok (`${token}:patient_form_step:${step}`) — wcześniej przeglądarka wysyłała na odsłonę tylko PIERWSZY krok. Brak eventu „formularz otwarty“: formularz stoi otwarty na stronie, a `step: 0` zafałszowałby „Formular begonnen“ w istniejących analizach (liczą każdy `patient_form_step`).
- **Niewidoczne punkty pomiarowe (Registry #123):** tylko prawdziwe leady, nigdy w trybach podglądu (`IS_PREVIEW_ANY`), przez `reportLeadEvent` z `notify: false`; bridge przyjmuje je w `ALLOWED_EVENTS` i `NON_DEDUPED_EVENTS` z jednej listy `project 3/lib/messpunkte.ts` (lustro `MESSPUNKTE` w `src/lib/leadEvents.ts`), w ŻADNEJ liście maili, bez własnej gałęzi — czyli bez maila do zespołu, maila do klienta, remindera, Offline-Conversion i zmiany statusu. Zdarzenia: `profil_geoeffnet` {caregiver_id, quelle, vor_speichern}, `einladen_getippt` {caregiver_id, quelle, vor_speichern} (też tapnięcie w kłódkę przed zapisem), `warum_geoeffnet`, `bestpreis_geoeffnet`, `kosten_aufgeklappt`, `faq_geoeffnet` {frage: klucz z `FAQ_SCHLUESSEL`}, `kalender_geoeffnet`, `kalender_zu_ohne_datum` (żaden dzień nie wybrany i pole puste, także gdy pole znika otwarte). Od Registry #145 dodatkowo `einladung_vorgemerkt` {caregiver_id} (raz na opiekunkę i sesję) i `einladung_nach_speichern` {anzahl: próby, ok: udane}; `zur_pflegesituation` zna źródło `einladen_fenster` (od Registry #147 także `hauptknopf` — przycisk główny Minimal-Einstieg; od Registry #162 tego przycisku nie ma i źródło nie jest już wysyłane; od Registry #163 `hauptknopf` = zielony przycisk w ramce pod listą). Raz na sesję; profil i „Einladen“ raz na opiekunkę (osobno przed i po zapisie), FAQ raz na pytanie. Bez danych osobowych. Kalendarz: `DateField` ma ogólne callbacki `onGeoeffnet`/`onGeschlossen(gewaehlt)`, znaczenie nadaje `AngebotCard` (`onMesspunkt`). `freischaltung` celowo nie zbudowane — portal po zapisie nie wie bez nowego wywołania Mamamii, kiedy klient jest aktywny. **Pomiar pól (Registry #132)** tą samą drogą: `formular_sichtbar` {schritt, vor_speichern} (pierwsze pole formularza w połowie widoczne — IntersectionObserver w `AngebotCard`, raz na sesję), `feld_beruehrt` {schritt, feld, vor_speichern} (tap lub fokus na polu stron z `FELD_MESSUNG`: 0 „Zur Person“, 2 „Wohnen & Haushalt“ z Einsatzort i 3 „Wünsche & Start“ — do Registry #195 kroki 1 „Zur Person“ i 3 „Einsatzort & Start“; `feld` = klucz `data-field`, nigdy wartość; raz na pole), `weiter_blockiert` {schritt, offen, vor_speichern} („Weiter“ / „Bewerbungen erhalten“ przy brakujących polach obowiązkowych; `offen` = klucze z `missingFields`; raz na krok i zestaw pól), `zur_pflegesituation` {quelle, vor_speichern} (przycisk do formularza: `kasten` = ramka nad opiekunkami, `warum` = okno „Warum erst die Pflegesituation?“, `karte` = przycisk na karcie (od Registry #162 do #163 w Minimal-Einstieg: przycisk „Pflegesituation vervollständigen“ w oknie profilu; od #163 profil zaprasza, skok idzie przez okno „{Name} einladen“ = `einladen_fenster`), `schritte` = „So geht es weiter“, `frage` = pływające pytanie, `mail` = link `goto=anfragen`, `stand` = „Stand heute“ po zapisie; tylko kliknięcia klienta i link z maila, nigdy skok wywołany przez portal; raz na źródło). Strona 1 „Pflegebedarf“ (diagnozy, demencja) celowo bez pomiaru pól.

---

## Edge Function `onboard-to-mamamia`

Lokalizacja: `supabase/functions/onboard-to-mamamia/`. Wywoływana przez CAapp
przy każdym otwarciu portalu (cache-aware).

### Sekwencja ([onboard.ts:151](../supabase/functions/onboard-to-mamamia/onboard.ts:151))

#### ① Lookup leada (Supabase service role)

```sql
SELECT * FROM leads
 WHERE token = '<token>'
   AND token_expires_at > now()
```

Brak wiersza → 401 `invalid-token`.

#### ② Cache hit guard

Jeśli `lead.mamamia_customer_id IS NOT NULL` AND `mamamia_job_offer_id IS NOT
NULL` → return natychmiast `{ customer_id, job_offer_id }`. **Kroki ③–⑥
poniżej lecą TYLKO przy pierwszym wejściu klienta.**

**Wybór joba sesji (Multi-Job):** `job_offer_id` w sesji ≠ ślepo
`lead.mamamia_job_offer_id`:
1. jawny deeplink `?job=<lead_jobs.id>` (przegląd `?view=jobs`) → ten job
   (ownership-check po lead_id; obcy/nieznany → fallback niżej) — Variant A;
2. bez deeplinka, **najpierw** (Registry #140, Martin 2026-10-27: „laufender
   Einsatz zuerst") → **gebuchter job, który dziś trwa albo zaczyna się jako
   następny** z `lead_jobs`: `status='gebucht'`, `abreise` puste albo ≥ dziś
   (dzień kalendarzowy w Europe/Berlin), najwcześniejsza `anreise`
   (`fetchCurrentBookedJob`). Klient pod opieką widzi swój einsatz z przyjazdem
   i numerem awaryjnym (strona „gebucht", #139); poszukiwanie kolejnego
   einsatzu ma pod krokiem „Folgeeinsatz" tej strony. Powód: na prodzie
   27.10.2026 15 z 22 zabookowanych klientów lądowało na poszukiwaniu albo na
   pierwszym, już zakończonym jobie;
3. brak trwającego/następnego gebucht → **najnowszy `status='geplant'` z
   `lead_jobs`** (Opcja B, Dachs 8899 2026-07-22 — klient bez bookingu widzi
   nowy einsatz z jego Bewerbungami, nie stary job);
4. brak obu / błąd lookupu → `lead.mamamia_job_offer_id` (fail-soft,
   Portal-Eintritt nigdy nie pęka). Front dodatkowo: `pickFinalConfirmedJob`
   jest STRICT per job sesji (fc innego joba nie kaperuje aktywnego), a link
   „Alle meine Einsätze" renderuje się też bez `?job=`, gdy lead ma >1 job.

**Deeplinki w mailach (Bug #25):** wszystkie maile o Bewerbungach doklejają
`&job=<lead_jobs.id>` do linku portalu — Mail A/B/C przez bridge
(`appendJobParam` w `project 3/lib/portal-url.ts` + lookup `lead_jobs` po
`metadata.mamamia_job_offer_id`), remindery przez `send-scheduled-emails`
(kopia helpera w `followupJobs.ts` — edge fn nie może importować z `lib/`).
Fail-soft: brak wiersza w mirrorze ⇒ plain link ⇒ i tak ląduje na trwającym
gebucht albo najnowszym geplant (punkty 2–3 wyżej). Metafora Michała: token = klucz do mieszkania,
`?job=` = pokój.

#### ③ LoginAgency (auth do mamamii, BEZ tokena)

```http
POST https://backend.beta.mamamia.app/graphql/auth
Content-Type: application/json

{
  "query": "mutation LoginAgency($email: String!, $password: String!, $remember: Boolean!) {
    LoginAgency(email: $email, password: $password, remember: $remember) {
      id name email token
    }
  }",
  "variables": {
    "email":    "<MAMAMIA_AGENCY_EMAIL>",
    "password": "<MAMAMIA_AGENCY_PASSWORD>",
    "remember": true
  }
}
```

Response:
```json
{ "data": { "LoginAgency": {
  "id": <agency-employee-id>,
  "name": "Primundus",
  "email": "<MAMAMIA_AGENCY_EMAIL>",
  "token": "<agency-jwt>"
}}}
```

JWT cachowany w pamięci edge function (per-instance) — kolejne onboardy
w tym samym warmupie reusują (`getOrRefreshAgencyToken` w
`_shared/mamamiaClient.ts`).

#### ④ Locations(search) — lookup PLZ

```http
POST https://backend.beta.mamamia.app/graphql
Authorization: Bearer <agency-jwt>

{
  "query": "query Locations($search: String!) {
    Locations(search: $search) { id zip_code location country_code }
  }",
  "variables": { "search": "<plz>" }
}
```

PLZ czytany z `lead.patient_zip` (zwykle null bo to stage-B) lub z
`formularDaten.{plz, postleitzahl, postal_code, zip, zip_code}` (kostenrechner
też nie wysyła). **W MVP zwykle PLZ = null** → `lookupLocationId` zwraca
`null` → `location_id` w StoreCustomer pozostaje null; patient form save
wypełnia go przez `UpdateCustomer.location_id`.

**Od Registry #65 (2026-09-11) `location_id` jest warunkiem zapisu formularza,
nie alternatywą.** `onSaveToMamamia` rozwiązuje PLZ przez `searchLocations`
i przy braku trafienia **rzuca przed zapisem** — do Mamamii nie idzie nic.
Powód: bez `location_id` MM stempluje placeholder (prod: `location_id=16480`
dla KAŻDEJ nierozwiązywalnej PLZ), przestawia klienta na `status='active'`,
a portal pokazuje „Vollständig" dla profilu, którego panel nie widzi. Gałąź
`location_custom_text` w `patientFormMapper` istnieje nadal, ale z portalu jest
nieosiągalna. Dwie reguły przy rozwiązywaniu PLZ (wszędzie — portal, onboard,
acceptanceSync): **dokładna `zip_code`**, bo `search` matchuje prefiksy
(`'503'` → 50321 Brühl), i **`country_code === 'DE'`**, bo katalog MM jest
wyłącznie niemiecki.

#### ⑤ StoreCustomer (minimalny payload — Bug #13 refactor)

[onboard.ts:STORE_CUSTOMER](../supabase/functions/onboard-to-mamamia/onboard.ts:49),
payload budowany w
[mappers.ts:buildCustomerInput](../supabase/functions/onboard-to-mamamia/mappers.ts):

```http
POST https://backend.beta.mamamia.app/graphql
Authorization: Bearer <agency-jwt>
```

**Bug #13 refactor (2026-05-07):** wcześniej onboard wysyłał ~25 hardkodowanych
defaultów żeby Customer od razu wpadł w `status='active'`. Klient widział je
jako preselect w patient form jakby je sam wybrał (narusza CLAUDE.md §1).
Po refactorze ZOSTAJE w payloadzie tylko to czego kalkulator faktycznie
zbiera + business defaulty (NIE pytania do klienta). Customer ląduje jako
`status='draft'`; patient form save (UpdateCustomer) flippa go na `'active'`
z prawdziwymi danymi. Verified live: Customer 7651 (`/tmp/test-minimal-storecustomer.mjs`).

**Variables — wszystkie pola w payloadzie:**

| Pole | Źródło | Komentarz |
|---|---|---|
| `first_name`, `last_name` | `panelIdentitaet(lead)`: normalnie `lead.vorname/nachname` (fallback `lead.patient_*`); przy **vermittlerze** z `patient_nachname` — `lead.patient_*` | identity; patrz niżej |
| `email`, `phone` | `lead.email`, `lead.telefon` | identity |
| `location_id` | wynik `Locations(plz)` lub `null` | tylko gdy stage-B podała PLZ |
| `language_id` | **stała `1`** (German) | business default |
| `visibility` | **stała `"public"`** | business default |
| `commission_agent_salary` | **stała `0`** | brak prowizji (300 → 10 w 05/2026, 10 → 0 od 24.09.2026); MM liczy `care_budget = monthly_salary − commission_agent_salary` (sprawdzone na becie), więc przy 0 oba są równe |
| `care_budget`, `monthly_salary` | `lead.kalkulation.bruttopreis` | real |
| `arrival_at` | derived z `care_start_timing` przez `OFFSET_DAYS` (sofort=+7d, 2-4-wochen=+21d, 1-2-monate=+45d, unklar=+30d) | derivation z real |

> **Vermittler-Leads (Registry #67).** Normalnie `Customer.first_name/last_name` to
> KONTAKTPERSONA (zamawiający z kalkulatora) — tak było zweryfikowane w panelu MM.
> Ale przy leadzie od pośrednika zamawiającym jest agencja: `lead.vorname/nachname`
> trzymają jej Ansprechpartnera, u Pflegeny przy KAŻDEJ anfradze tego samego
> („Herr Bernd Walde" ×8 — prod, 16.09.2026). Wtedy slot niesie **haushalt**
> (`lead.patient_anrede/_vorname/_nachname`), bo pod tym nazwiskiem agencja szuka
> sprawy. Kotwicą jest NAZWISKO: brak `patient_nachname` ⇒ zostaje Ansprechpartner.
> Ta sama funkcja `panelIdentitaet` daje tytuł joba (`buildJobOfferTitle`).
> Kolumny kontaktowe leada zostają nietknięte — z nich powstaje anreda maili DO
> pośrednika.
>
> `Patient` w MM **nie ma pola z nazwiskiem** (introspekcja 16.09.2026) —
> imię/nazwisko/adres pacjenta żyją wyłącznie w `CustomerContract`.
| `other_people_in_house` | `formularDaten.weitere_personen === "ja" ? "yes" : "no"` | real |
| `gender` (caregiver wish mirror) | `formularDaten.geschlecht` (`weiblich`→`female`, `maennlich`→`male`, `egal`→`not_important`) | real |
| `patients[]` | patrz tabela niżej | real care attrs |
| `customer_caregiver_wish` | `gender`/`germany_skill`/`driving_license` z formularDaten + `is_open_for_all: false` | real preferences |

**`patients[]`** ([mappers.ts:buildPatients](../supabase/functions/onboard-to-mamamia/mappers.ts)):

| Patient field | Źródło |
|---|---|
| `care_level` | `formularDaten.pflegegrad` lub default `2` |
| `mobility_id` | `MOBILITY_MAP[formularDaten.mobilitaet]` lub default `1` (mobil=1, gehstock=2, gehfaehig/gehhilfe/rollator=3, rollstuhl=4, bettlaegerig=5) |
| `lift_id` | derived z mobility (≥4 → 1=Yes, else 2=No) |
| `tool_ids` | derived z mobility (5→`[4,6]`, 4→`[3]`, 3→`[2]`, default `[1]`) |
| `night_operations` | `mapNightOperations`: nein→no, gelegentlich→occasionally, taeglich→up_to_1_time, mehrmals→more_than_2 |
| `year_of_birth` | tylko jeśli `formularDaten.geburtsjahr` jest number (w praktyce kalkulator nie wysyła) |

**Drugi pacjent** dorzucany TYLKO gdy `formularDaten.betreuung_fuer === "ehepaar"`
— dziedziczy care attrs Person 1 (kalkulator zbiera ONE set odpowiedzi dla pary).
`weitere_personen=="ja"` to INNE pytanie i NIE produkuje drugiego pacjenta.

**Co NIE leci w onboard payload (deferred do patient form save / acceptance):**

| Pole | Gdzie ląduje |
|---|---|
| `accommodation`, `caregiver_accommodated`, `urbanization_id`, `equipment_ids`, `day_care_facility`, `pets`, `is_pet_*`, `internet`, `has_family_near_by`, `smoking_household`, `job_description{,_de,_en,_pl}` | `UpdateCustomer` przy patient form save |
| patient: `weight`, `height`, `gender`, `dementia`, `incontinence_*`, `smoking`, `lift_description*`, `night_operations_description*`, `dementia_description*` | `UpdateCustomer` |
| wish: `smoking`, `shopping`, `tasks{,_de,_en,_pl}`, `shopping_be_done{,_de,_en,_pl}`, `driving_license_gearbox` | `UpdateCustomer.customer_caregiver_wish` |
| `customer_contract`, `invoice_contract`, `customer_contacts[]` | `StoreConfirmation` przy acceptance time (real contract identity z `AngebotPruefenModal` step 2) |

**Mamamia schema-level defaulty** (NIE od nas, ale wracają z `getCustomer`):
- `pets = "no_information"` — odróżnialne od user-pick (user picks → `pets="no"`)
- `caregiver_accommodated = "room_premises"` — TA SAMA wartość co user-pick;
  reverse mapper suppressuje gdy `Customer.status='draft'`. Patrz CLAUDE.md
  „Mamamia integration — gotchas i lekcje" §8.

Response:
```json
{ "data": { "StoreCustomer": {
  "id": <numeric>,
  "customer_id": "ts-18-<id>",
  "status": "draft"
}}}
```

#### ⑥ StoreJobOffer

```http
POST https://backend.beta.mamamia.app/graphql
Authorization: Bearer <agency-jwt>

{
  "query": "mutation StoreJobOffer(...) { StoreJobOffer(...) { id job_offer_id title status } }",
  "variables": {
    "customer_id":         <z StoreCustomer.id>,
    "service_agency_id":   18,
    "title":               "Primundus — <lead.nachname>",
    "description":         "Auto-created from Primundus kostenrechner",
    "salary_offered":      <lead.kalkulation.bruttopreis>,
    "salary_commission":   0,
    "visibility":          "public",
    "arrival_at":          "<YYYY-MM-DD>"
  }
}
```

Response:
```json
{ "data": { "StoreJobOffer": {
  "id": <numeric>,
  "job_offer_id": "ts-18-<cust>-<n>",
  "title": "...",
  "status": "search"
}}}
```

#### ⑦ Persist cache w Supabase

```sql
UPDATE leads SET
  mamamia_customer_id  = <StoreCustomer.id>,
  mamamia_job_offer_id = <StoreJobOffer.id>,
  mamamia_onboarded_at = now()      -- bez mamamia_user_token (Registry #107)
WHERE id = <lead.id>
```

#### ⑦½ Push tokenu portalu do Mamamii (`UpdateCustomerToken` — best-effort)

Po zapisaniu cache onboard lustrzenie kopiuje `lead.token` (magic-link portalu) na
rekord klienta w Mamamii — mutacja **panel-only** `UpdateCustomerToken(id, token)`
przez sesję agency Sanctum (`${MAMAMIA_PANEL_URL}/graphql`, ta sama ścieżka co
`inviteCaregiver`). Cel: zespół Mamamii może po tokenie otworzyć portal klienta
(`kundenportal.primundus.de/?token=…`) i pomóc wypełnić formularz pacjenta. Odczyt
po stronie MM: query `CustomerToken(id)`.

- **Panel-only** — mutacji NIE ma na agency `/graphql` (zweryfikowane Mamamia MCP).
- **onboard czyta teraz `MAMAMIA_PANEL_URL`** (wcześniej tylko `mamamia-proxy`); bootstrap
  throw'uje gdy brak (Święta zasada nr 1).
- **Best-effort** — awaria panelu jest łapana (`console.warn`) i NIE blokuje onboardu.
  Kod: [onboard.ts:pushCustomerToken](../supabase/functions/onboard-to-mamamia/onboard.ts).
- **Kiedy się wykonuje** (Registry #44, od 2026-09-01) — przy cache-miss (tworzenie
  klienta, jak dotąd) **ORAZ przy każdej rotacji tokenu**. Rotacja idzie wyłącznie
  przez [`/api/lead-regenerate-token`](../project%203/app/api/lead-regenerate-token/route.ts)
  (źródła `portal` / `admin-silent` / `admin-with-email`); route po zapisie nowego
  tokenu strzela server-to-server `POST /functions/v1/onboard-to-mamamia`
  z `{ token: <nowy>, mirror_token: true }` (Bearer = service-role, wzorzec
  triggera `sync-acceptance`), a onboard w gałęzi cache-hit odświeża lustro.
  - **Guard `lead.mamamia_customer_id`** — bez klienta w MM route NIE woła onboardu
    (onboard nie linkuje, tylko TWORZY — inaczej każdy lead, którego przeglądarka
    nigdy nie weszła do portalu, dostałby tu klienta `draft`).
  - **Flaga `mirror_token` jest server-only** — przeglądarka jej nie wysyła, więc
    zwykłe wejście do portalu nadal kosztuje **zero** wywołań panelu (push to 3
    round-tripy: csrf → LoginAgency → mutacja, bez cache sesji).
  - **Fire-and-forget** — jak mail w tej samej funkcji; klient nie czeka. Dowód
    w logach: kostenrechner `[mirror-token] lead=… http=200`, edge fn
    `[onboard] token mirrored for customer … stored=… sent=…` (prefiksy z
    **odpowiedzi** MM — „brak błędu" nie dowodzi zapisu).
  - Gałąź dedupe (60 s) nie rotuje tokenu ⇒ nie pushuje.

#### ⑦b Admin-Resync — `{ lead_id, resync }` (Registry #55, server-only)

Zweiter privilegierter Body neben `mirror_token`. Der Kostenrechner-Admin korrigiert
Kalkulator-Angaben eines Leads (Fall Rapp: Portal-Annahme „Ehepaar", tatsächlich eine
Person); da Onboard bei `mamamia_customer_id` short-circuited, muss die Korrektur
explizit nach Mamamia.

```http
POST /functions/v1/onboard-to-mamamia
Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>          # Pflicht — sonst 401

{ "lead_id": "<uuid>", "resync": { "felder": ["betreuung_fuer", "pflegegrad"], "budget": 2900 } }
```

- **Adressierung per `lead_id`, ohne Expiry-Filter** (`fetchLeadById`) — die Korrektur
  alter Leads darf den Kundenlink nicht töten. Lead ohne `mamamia_customer_id` ⇒ 400
  `not-onboarded` (kein Onboard — der Pfad ERZEUGT nie).
- **Diff-driven:** `felder` ⊆ `RESYNC_FELDER` (`betreuung_fuer, pflegegrad, mobilitaet,
  nachteinsaetze, weitere_personen, deutschkenntnisse, fuehrerschein, geschlecht`);
  Werte kommen aus `lead.kalkulation.formularDaten` (der Aufrufer hat sie vorher
  geschrieben). Nur diese Felder gehen nach MM — Patientenbogen-Eingaben des Kunden und
  Agentur-Werte (z. B. `germany_skill=level_4`) bleiben.
- **Mechanik** ([onboard.ts:resyncCustomerFromLead](../supabase/functions/onboard-to-mamamia/onboard.ts)):
  Read `Customer{ patients{id care_level mobility_id lift_id night_operations tools{id}}
  equipments{id} customer_caregiver_wish{…alle 25 Keys…} }` → Stubs `{id, tool_ids}` +
  `equipment_ids` (Wipe-Schutz) → `betreuung_fuer` ändert die LISTE (Ziel 1: auf den
  Patienten mit der kleinsten id kürzen — `patients[]` ist REPLACE per id, der einzige
  Löschweg; Ziel 2: Klon des GELESENEN p1 ohne id, danach zweiter Pass mit der neuen
  id, gotcha #4) → Per-Patient-Felder auf alle Stubs → Wish = kompletter Read ohne
  `id/customer_id/customer` und ohne nulls + nur der geänderte Key → `budget` ⇒
  `care_budget` + `monthly_salary`. Variablen nur bei `!== undefined` setzen (`null`
  würde gesendet). `pflegegrad` 0 ⇒ `care_level: null` („Keine").
- **Antworten:** 200 `{ customer_id, job_offer_id, resync: { patients_before,
  patients_after, removed_ids, felder } }` · 400 Kontrakt/nicht onboarded · 404 Lead
  unbekannt · 409 `{ error, patient_ids }` (>2 Patienten in MM + Per-Patient-Feld —
  Agentur hat von Hand ergänzt) · 502 `resync failed: <MM-Klartext>`. **Kein**
  Session-JWT, kein Cookie.
- Live belegt (beta 2026-09-07): 2→1 und 1→2 auf Customer 9989; Mutation ohne
  Contract-Args auf dem gebuchten 8394 lässt `customer_contract` und Confirmation
  unangetastet, 2→1 dort akzeptiert.
- **Zweite Mutation: Identität (Registry #67)** — nur wenn der Lead ein Vermittler-Lead
  MIT `patient_nachname` ist UND `details: true` gesetzt wurde (also beim Vermittler-
  Eingang und beim Backfill, NICHT bei der Admin-Preiskorrektur: die darf von Hand
  gepflegte Namen nicht überschreiben). Sie ist die **letzte** Mutation der Funktion —
  nach Pass 2 — und ihre `patients`-Stubs kommen aus einem **frischen** Read
  (`RESYNC_IDENTITY_READ`): die Variable `patients` trägt nach einem Ehepaar-Klon einen
  Eintrag OHNE id, und `patients[]` ist REPLACE per id — dieselbe Liste erneut gesendet
  würde den in Pass 2 angelegten Patienten löschen. Inhalt: `first_name`/`last_name`
  (= Haushalt), `patient_contracts[{contact_type:"patient_contact",
  is_same_as_*: false, salutation, first_name, last_name, street_number, zip_code,
  city, location_id}]` und `customer_contacts[{is_same_as_first_patient:false, +
  Ansprechpartner des Vermittlers}]`. **Kein `email`** in beiden Zeilen (#52).
  Eigener try/catch: Fehler ⇒ `resync.identity_error` im 200er-Body, der Detail-Sync
  bleibt unberührt. Der Read liegt in der Antwort (`resync.identity.before/after`) —
  damit ist der `curl` zugleich Pre-flight und Beweis; der Proxy liest keine
  Kontaktpersonen und das Agentur-Passwort liest niemand aus.
  Bestehende Zeilen werden nur ersetzt, wenn sie **uns gehören** (Name leer oder aus
  `{patient_*, lead.*}`) — sonst `identity.hinweis` und die Zeile bleibt stehen.
  Das Read-Query selektiert den **singularen** `customer_contract` (den liest prod
  täglich über den Proxy).

#### ⑧ Sign session JWT + Set-Cookie

[index.ts:71-90](../supabase/functions/onboard-to-mamamia/index.ts:71):

```http
HTTP 200 OK
Set-Cookie: session=<JWT>; HttpOnly; Secure; SameSite=None; Path=/
Content-Type: application/json

{ "customer_id": <int>, "job_offer_id": <int> }
```

JWT signed `SESSION_JWT_SECRET`em, payload:
```ts
{ customer_id, job_offer_id, lead_id, email }
```

`SameSite=None` jest **krytyczne** — CAapp i edge function są na różnych
domenach (`caapp-beta.onrender.com` vs `*.supabase.co`), default `Lax`
zignorowałby cookie cross-domain.

---

## Edge Function `mamamia-proxy` — wszystkie akcje

Lokalizacja: `supabase/functions/mamamia-proxy/`. Browser ↔ proxy: cookie
session HttpOnly. Proxy ↔ mamamia: agency-jwt (server-side only).

[index.ts:34](../supabase/functions/mamamia-proxy/index.ts:34) waliduje cookie,
dispatcher w [actions.ts:413-425](../supabase/functions/mamamia-proxy/actions.ts:413)
woła GraphQL.

Każda akcja waliduje **ownership**: zapytania ograniczone do
`session.customer_id` / `session.job_offer_id`, mutacje na cudzych
applications/jobs zwracają 403.

### READS

#### `getCustomer`
GraphQL: `Customer(id: $id)` z całym setem pól potrzebnych do prefilla
patient form (patrz [operations.ts:26](../supabase/functions/mamamia-proxy/operations.ts:26))
— customer + patients[] + customer_caregiver_wish + singular `customer_contract` (z
`contact_type`, Registry #131) + equipments[] + job_offers[].final_confirmation.

`$id` wymuszany z `session.customer_id`.

**Singular `customer_contract` NIE jest pewnym wierszem pacjenta** (beta e2e 21.10.2026):
po akcepcie Mamamia zwraca przy odczycie często wiersz Auftraggebera
(`contract_contact`). Front czyta go przez `patientenVertrag()` (mappers.ts), który
ignoruje wiersz `contract_contact` — formularz pacjenta i fallback vorbelegungu umowy
nie biorą wtedy adresu/telefonu Auftraggebera jako danych betreute Person.

#### `getCustomerKontakte` (Registry #130)
GraphQL: `Customer(id: $id) { customer_contracts { … contact_type … } customer_contacts { … } }`
— osobne zapytanie (fail-soft), tylko odczyt, `$id` z `session.customer_id`. Front woła je
tylko, gdy INNY job klienta ma `final_confirmation`, i wypełnia z niego formularz umowy
(`vertragVorbelegung`): LE ← `patient_contact`, AG ← `contract_contact`, KP ←
`customer_contacts`. Modal „Angebot prüfen" otwiera się dopiero, gdy `getCustomer` i (jeśli
potrzebne) `getCustomerKontakte` odpowiedziały (Registry #131) — modal czyta vorbelegung
tylko przy otwarciu i od razu zapisuje ją jako szkic w `sessionStorage`.

#### `getJobOffer`
GraphQL: `JobOffer(id: $id)` —
`id, job_offer_id, status, title, salary_offered, arrival_at, departure_at,
applications_count, confirmations_count, created_at`.

`$id` z `session.job_offer_id`.

#### `listApplications`
GraphQL: `JobOfferApplicationsWithPagination(job_offer_id, limit, page)` —
zwraca `{ total, data: [{ application + caregiver }] }`. Mamamia zwraca
`AnonymousApplication` dla customer-side queries (agency-side fields jak
`rejected_at` / `is_active` strippowane).

`application.message` (hinweis rekrutera, np. „Die Pflegekraft reist mit
einem Hund") idzie **VERBATIM** do klienta — box „Hinweis der Agentur"
na karcie Bewerbung i w AngebotPruefenModal (krok 1, amber). Decyzja
Michała 2026-07-22 (Registry #22): zero filtrów i zero LLM-redakcji —
wcześniejsza warstwa (`application_intros` + Anthropic w proxy) została
usunięta; tabela została w DB, ale nikt jej nie czyta. Za treść pola
odpowiada Mamamia/rekruterzy.

> **⛔ AKTUALNIE WYŁĄCZONE** (2026-07-31, Registry #23 — część rekruterów
> wpisała tam treści nie dla klienta). Proxy **strippuje `message`** z
> odpowiedzi, dopóki nie ustawisz secretu `SHOW_APPLICATION_MESSAGE=1`
> (per env, bez redeployu). Wyłączone = pole nie opuszcza proxy, front nie
> ma czego renderować.

#### `listMatchings`
GraphQL: `JobOfferMatchingsWithPagination(job_offer_id, limit, page, filters, order_by)`
— zwraca `{ total, data: [{ id, percentage_match, is_show, is_best_matching, caregiver }] }`.

`JobOfferMatchingFiltersInputType` ma TYLKO boolean status flagi
(`is_request`, `is_like`, `is_match`, `is_rejected`) — **brak filtru po
gender/language**. Filtrowanie `wunschGeschlecht` po stronie frontendu.

Portal i mail wołają z `limit: 1000` (Registry #166). Domyślna kolejność
Mamamii: najpierw opiekunki ze zdjęciem; `total` dla jednego joba sięga kilku
tysięcy (prod 14.11.2026: 4 731), większość bez zdjęcia i bez `care_experience`.

#### `listInvitedCaregiverIds`
GraphQL: `JobOfferMatchingsWithPagination(filters: { is_request: true })`.
Proxy spłaszcza odpowiedź do `{ caregiver_ids: [<int>, ...] }`. Używane
do seedowania statusu `'invited'` po F5 / pierwszym wejściu.
Od Registry #128 proxy dokleja **nasz ledger** `caregiver_invite_attempts`
(ten job + stare wiersze bez joba, bez okna czasowego): po odmowie opiekunki
Mamamia zdejmuje `is_request` i listuje ją znowu jako otwarty matching —
bez ledgera portal pokazywał „Einladen" drugi raz. Błąd odczytu ledgera =
błąd akcji.

#### `getCaregiver`
GraphQL: `Caregiver(id: $id)` z pełnym setem pól (nationality, hobbies,
personalities, mobilities, languagables, avatar) + `CaregiverCertificates`.
Równolegle osobna query `CaregiverDeparturesWithPagination(caregiver_id, limit 200)`
(Registry #126 — HP + MM wszystkich agencji, status `accepted|on_job|finish`):
proxy dokleja do `Caregiver` pola `einsaetze[]` (BEZ `customer_id`) i
`on_other_job` (`on_job` u klienta ≠ `session.customer_id`); błąd query lub
`has_more_pages` ⇒ `einsaetze_error`, profil się ładuje. Modal liczy z tego
„Letzte Einsätze", licznik i odznakę w profilu; karty (`PflegekraftProfil`,
`PflegekraftZeile`) biorą to samo z cache przez `useEinsatzStand` (Registry #127,
bez własnego zapytania); ranking, karty przed pierwszym zapisem i maile dalej
`hp_total_jobs`. Backed
przez frontend `caregiverCache` (TTL) — `prefetchCaregivers` woła ten endpoint
dla wszystkich widocznych matchings od razu po onboardzie.

#### `searchLocations`
GraphQL: `LocationsWithPagination(search, limit, page)` —
`{ data: [{ id, location, zip_code, country_code }] }`. Używane przez
autocomplete PLZ w patient form.

### WRITES

#### `updateCustomer` — Save patient form

**Dwa rzeczy się dzieją server-side zanim mutacja poleci do mamamii:**

1. **Strict allowlist pól** ([actions.ts:280-304](../supabase/functions/mamamia-proxy/actions.ts:280)).
   Allowlistowane top-level: `first_name, last_name, email, phone, location_id,
   location_custom_text, urbanization_id, job_description, accommodation,
   caregiver_accommodated, other_people_in_house, has_family_near_by,
   smoking_household, internet, day_care_facility, caregiver_time_off, pets,
   is_pet_dog, is_pet_cat, is_pet_other, equipment_ids, patients,
   customer_caregiver_wish`.
   Wewnątrz `customer_caregiver_wish` osobna whitelista: `gender, germany_skill,
   driving_license, driving_license_gearbox, smoking, shopping, tasks, tasks_de,
   other_wishes, other_wishes_de`.

2. **`PRESERVE_QUERY` auto-injection**
   ([actions.ts:330-406](../supabase/functions/mamamia-proxy/actions.ts:330)):
   mamamia traktuje pominięte associations jako **wyzeruj**. Proxy re-fetcha
   aktualny `Customer.equipments` jeśli klient nie podał `equipment_ids`,
   i per-patient `tools` dla pacjentów bez explicit `tool_ids`. Bez tego
   pierwszy patient form save kasowałby Wyposażenie (TV/Bathroom) +
   Pomoce (Rollator/Walking-stick). Tak samo skalary życzeń
   `germany_skill`, `driving_license` i od 09.12.2026 `shopping`: gdy patch
   ich nie niesie, proxy dokłada wartość zapisaną w mamamii (formularz klienta
   nie pyta już o zakupy, wpis SA ma przeżyć zapis klienta).

Mutacja do mamamii:
```graphql
mutation UpdateCustomer(
  $id: Int, $first_name: String, $last_name: String, $email: String, $phone: String,
  $location_id: Int, $location_custom_text: String, $urbanization_id: Int,
  $job_description: String,
  $accommodation: String, $caregiver_accommodated: String,
  $other_people_in_house: String, $has_family_near_by: String,
  $smoking_household: String, $internet: String, $day_care_facility: String,
  $caregiver_time_off: String,
  $pets: String, $is_pet_dog: Boolean, $is_pet_cat: Boolean, $is_pet_other: Boolean,
  $equipment_ids: [Int],
  $patients: [PatientInputType],
  $customer_caregiver_wish: CustomerCaregiverWishInputType
) {
  UpdateCustomer(...) { id customer_id }
}
```

`$id` wymuszany z `session.customer_id`.

**Pflegesituation 12/2026 (Registry #195) — gdzie lądują nowe odpowiedzi.**
Etap 1 = sam frontend (`src/lib/mamamia/patientFormMapper.ts`), bez zmian w
proxy, allowliście, mutacji i edge functions. Zasada: odpowiedź, która ma
pole w mamamii, idzie do tego pola jak dotąd; reszta jako czytelny niemiecki
tekst w istniejących polach opisowych; komplet odpowiedzi 1:1 w
`leads.patient_form` (`portal_form_snapshot`, proxy zapisuje cały obiekt bez
filtra). Formularz bez nowych kluczy daje patch identyczny co do bajtu jak
przed zmianą (test „alter Bogen“ w `pflegesituationMapper.test.ts`).

| Odpowiedź | Cel w mamamii |
|---|---|
| `demenz` = „Vergesslich“ | `patient.dementia = "no"` + `dementia_description{,_de,_en,_pl}` „Keine Demenzdiagnose, aber etwas vergesslich.“; z powrotem: `dementia = no` i opis zawiera „vergesslich“ ⇒ „Vergesslich“ |
| `verhalten` | doklejone do `dementia_description` jako „Im Alltag: …“ (gdy `demenz` ≠ Nein); przy „Vergesslich“ dodatkowo segment `Etwas vergesslich: …` w `job_description` (panel może chować opis demencji bez diagnozy) |
| `transfer` | `heben` (Ja/Nein) → `patient.lift_id` jak dotąd; przy `lift_id = 1` dokładna odpowiedź w `lift_description` („Beim Aufstehen aus dem Bett oder vom Stuhl: …“), inaczej segment `Aufstehen aus Bett oder Stuhl: …` |
| `hilfsmittel` | `patient.tool_ids` dla etykiet z id (1–6); „Am Gehstock“ zawsze dokłada id 1; etykiety bez id (Toilettenstuhl, Duschstuhl, Hausnotruf …) jako segment `Weitere Hilfsmittel: …` — **nigdy id 7 „Others“**. Od 08.12.2026 pytanie zadaje tylko SA; bez odpowiedzi `tool_ids` wynikają z mobilności (`deriveToolIds`), jak w formularzu live |
| `tiere` (kilka) | `pets = "yes"` + po jednej fladze `is_pet_dog/cat/other`; z powrotem lista z flag („Hund, Katze“) |
| `rauchen` = „Egal“ | `wish.smoking = "not_important"` (natywna wartość mamamii) |
| `ausstattung` | `equipment_ids`: Fernseher = 1, Eigenes Bad = 2, Eigene Küche = 6; reszta (Eigenes WC, WLAN, Waschmaschine) tylko w segmencie `Für die Betreuungskraft vorhanden: …`; `internet`/`badezimmer` wynikają z listy. Bez odpowiedzi na nowe pytanie zostaje dawne `[1]` + `2` przy `badezimmer = Ja`. |
| `einkaufWer` | `einkaeufe` (Ja/Nein) → `wish.shopping` (od trzeciej rundy 09.12.2026 tylko przy odpowiedzi, bez cichego `no`); „Die Familie“ / „Lieferdienst“ jako segment `Einkäufe: …` |
| `familieWo` | `familieNahe` (Ja/Nein) → `has_family_near_by` jak dotąd + segment `Nächste Kontaktperson aus der Familie: …` |
| `fuerWen`, `mitbewohner`/`mbAndere`, `veraendert`/`entlassen`, `hilfe`, `besonderheiten`, `p2_diagnosen` | tylko segmenty `job_description` (`neueAntwortenAlsText`): `Betreut wird: …` (jedna osoba) albo po jednym segmencie na osobę `Betreut wird (Person 1): …` / `Betreut wird (Person 2): …` (dwie osoby, z `fuerWen` i `p2_fuerWen`; odpowiedź spoza listy nie jest zapisywana), `Anlass: …`, `Hilfe im Alltag: …`, `Medizinische Besonderheiten: …`, `Im Haushalt leben außerdem: …`, `Diagnosen (Person 2): …`; przy dwóch osobach tytuły z „(Person 1)“ / „(Person 2)“. `veraendert`/`entlassen` i `hilfe` od 08.12.2026 pyta tylko SA — segmenty `Anlass: …` i `Hilfe im Alltag: …` powstają, gdy odpowiedzi stoją w formularzu |

Od 09.12.2026 (druga runda, §B.4) formularz klienta nie zadaje pytań `verhalten`,
`transfer`, `ausstattung`, `einkaufWer`, `familieWo`, `mitbewohner`/`mbAndere`,
`besonderheiten`, `diagnosen`/`p2_diagnosen` ani `nachtDetail` — zadaje je SA.
Mapowanie z tabeli działa bez zmian, gdy pola stoją w formularzu (np. z
`leads.patient_form`); klient odpowiada już tylko `heben` jako Ja/Nein. Od
trzeciej rundy 09.12.2026 SA pyta też `familieNahe`, `einkaeufe`, `groesse`,
`pflegedienst`, `aufgaben` i `sonstigeWuensche`; bez odpowiedzi mapper nie
wysyła żadnego z tych pól (dla `einkaeufe` to zmiana: dawniej `wish.shopping = 'no'`).

Segmenty stoją w `job_description` po dotychczasowych (` | ` jako separator),
więc widzi je agencja i opiekunki, a mamamia tłumaczy je automatycznie.
Mapper zwrotny (`mappers.ts`) nie czyta ich z powrotem — formularz bierze te
odpowiedzi z `leads.patient_form` (`AUS_LETZTEM_BOGEN`, §B.4).

Zweryfikowane 07.12.2026 (Święta zasada nr 1.5): `smoking = not_important`
istnieje natywnie (beta, 1286 wierszy; monolit `CalculatorField::CaregiverSmoking`);
`equipments` aktywne tylko 1 Own TV, 2 Own Bathroom, 6 Own kitchen, 8 Others
(3, 4, 5, 7 soft-deleted) — id z bety i z kodu monolitu
(`HpMappingService::EQUIPMENT_MAP`), **nie** sprawdzone bezpośrednio na prodzie.
Natywne „Others“ (tool 7 + `other_tools`, equipment 8 + `other_equipments`)
wymagałyby zmiany allowlisty proxy — to etap 2 (własne pola w monolicie,
decyzja Marcina).

**Registry #170 — zamknięty klient zapisuje formularz sam ⇒ znów otwarty.**
Tylko gdy wołanie niesie `portal_form_snapshot` (= formularz pacjenta klienta,
nie inne wołania `updateCustomer`). Proxy czyta RÓWNOLEGLE do zapisu
`KUNDE_OFFEN_STAND` (`Customer { is_disabled status job_offers {…} }`); główna
mutacja `UPDATE_CUSTOMER` zostaje bajt w bajt ta sama (gotcha #2). Po zapisie
czeka na ten odczyt najwyżej 3 s (`STAND_WARTEN_MS`), potem odpowiada bez
otwierania. Gdy klient był `is_disabled: true` (SA-Portal „Kunde schließen" —
zamyka klienta i chowa jego otwarte joby, `mamamia-sadash
CustomerController::hideOpenJobs`), PO udanym zapisie, w kolejności SA-Portalu
(`JobOfferController::update`, potem `CustomerReopen`):
1. **Job** — tylko gdy klient NIE jest `draft` (szkic: mamamia i tak pokazuje joby
   jako ukryte, hideOpenJobs nic nie schował, joby robią się widoczne przy
   przejściu na `active`) i żaden bieżący job nie trzyma go widocznym
   (`hatOffenenJob`: public/public_limited albo obsadzony, ale NIE historia —
   done/aborted/wyjazd dziś lub wcześniej). Wtedy **jeden** schowany job
   (`jobZumOeffnen`: job sesji, inaczej najnowszy; nigdy obsadzony/historia) →
   `JOB_OEFFNEN` = `UpdateJobOffer` fetch-merge jak SA-Portal i
   `onboard.ts:jobPreisNachziehen` (z listą CGA ⇒ `public_limited`, inaczej
   `public`). **Anreise** (`anreiseZumOeffnen`): `startDate` z formularza (pole
   obowiązkowe), jeśli ≥ dziś (Berlin), inaczej stara `arrival_at`, jeśli ≥ dziś,
   inaczej brak — mamamia odrzuca publiczny job z anreise w przeszłości, a
   anreise z onboardu u dawno zamkniętego klienta zwykle minęła. Brak daty,
   błąd lub odpowiedź `visibility: hide` ⇒ klient ZOSTAJE zamknięty (log), więc
   następny zapis formularza próbuje tą samą drogą jeszcze raz.
2. **Klient** — `KUNDE_OEFFNEN_LESEN` (świeżo po zapisie — formularz mógł dodać
   drugą osobę bez id, a `patients[]` to REPLACE) → `KUNDE_OEFFNEN` =
   `UpdateCustomer(is_disabled: false, equipment_ids, patients: [{id, tool_ids}])`
   — stuby jak `acceptanceSync`.
Wszystko best-effort: błąd = log `[updateCustomer][wieder-offen]`, zapis
formularza się liczy. Stronę Kostenrechnera (status leada `nicht_interessiert` ⇒
z powrotem otwarty + event `kunde_wieder_aktiv` + team-mail) robi bridge
`/api/lead-event` przy `patient_data_saved` (`project 3/lib/wieder-oeffnen.ts`);
`/api/rueckmeldung` traktuje „abmelden" po `kunde_wieder_aktiv` znów jako nowe.

⚠️ **Mutacja WYMAGA `patients[]` w body** — bez tego Mamamia pada
z `"Internal server error"` i WSZYSTKIE inne pola też nie zapiszą się
(failure jest atomic). Mapper zawsze emituje `patches.patients` przynajmniej
z `id`.

**Bug #13a — Pola które patientFormMapper musi sam wypełnić** (form ich nie
zbiera ale Mamamia panel UI pokazuje jako puste / błędne):

- **weight/height format**: form używa en-dash `"70–90 kg"`, Mamamia panel
  dropdown enum używa ASCII hyphen — mapper normalizuje en-dash → hyphen
  (`"70-90 kg"`) przed wysłaniem.
- **`night_operations_description{,_de,_en,_pl}`**: gdy `night_operations !== 'no'`,
  mapper generuje 3-locale standardowy placeholder. Form nie ma free-text
  dla nocnych zadań; bez placeholdera Mamamia panel pokazuje pole opisu jako puste.
- **`job_description` auto-summary**: zawsze prepended do `job_description`,
  generowany z Pflegegrad/mobility/demenz/inkontinenz/nacht (DE only —
  Mamamia UpdateCustomer mutation nie ma `_de/_en/_pl` variants).
  Diagnosen + Pflegedienst segments dopisują się po summary.
- **`wish.shopping`**: do 09.12.2026 bez odpowiedzi zawsze `'no'` (prod-most-common 43%). Od trzeciej rundy formularza #195 (pytanie zadaje SA) mapper wysyła pole tylko przy odpowiedzi Ja/Gelegentlich/Nein; proxy dokłada wartość zapisaną w mamamii (`PRESERVE_QUERY`), żeby wpis SA przeżył zapis klienta.
- **`equipment_ids = [1, 2]`** (TV + Bathroom): zawsze ustawiane (form nie pyta).
  Najczęstszy zestaw w active prod. **Od Registry #196 tylko, gdy mamamia nie ma jeszcze żadnego wyposażenia** (patrz niżej).

**Registry #196 — zapis klienta nie nadpisuje wpisów doradczyni** (09.12.2026). Od trzeciej rundy #195
doradczyni (SA-Portal albo panel) wpisuje w mamamii to, o co formularz klienta już nie pyta. Wartości
wyliczane przez mapper (wyposażenie, Hilfsmittel z mobilności, placeholder podnoszenia, tekst demencji,
`job_description`) zastępowały te wpisy przy każdym zapisie klienta. Teraz:

- `CustomerPortalPage.onSaveToMamamia` czyta `getCustomer` tuż przed zapisem (rozmowa z doradczynią
  bywa w trakcie otwartego formularza; błąd odczytu ⇒ stan załadowany z portalem) i podaje mapperowi
  `bestand = bestandAusMamamia(stand)` (`src/lib/mamamia/mappers.ts`).
- `mapPatientFormToUpdateCustomerInput(form, { bestand })` usuwa z patcha (`bestandBehalten`):
  `equipment_ids`, gdy mamamia ma choć jedno wyposażenie (proxy dokłada stan przez `PRESERVE_QUERY`);
  `tool_ids` pacjenta, którego `mobility_id` w mamamii równa się odpowiedzi klienta (zmiana mobilności
  dalej wylicza Hilfsmittel, Bug #13b); `lift_description{,_de}`, gdy w mamamii jest tekst;
  `dementia_description{,_de}`, gdy w mamamii jest tekst, a odpowiedź „Demenz“ się nie zmieniła;
  `job_description{,_de}`, gdy `job_description` nie jest pusty i albo ktoś pisał w `features_condition`
  któregoś pacjenta (portal tego pola nie pisze, SA-Portal i panel tak), albo tekst nie zaczyna się od
  `24-Stunden-Betreuung gesucht.` (`PORTAL_KOPF`; tak zaczyna każdy opis portalu, od 10.12.2026 także
  nakładka KI przez `mitPortalKopf`, więc inny początek = tekst człowieka). Bez `job_description` w patchu
  portal nie woła też nakładki KI (`generateJobDescription` → `updateJobDescription`).
- Pacjent bez `id` (nowa druga osoba) dostaje pełny patch jak dotąd. Bez `bestand` patch jest taki sam
  jak przed #196.
- `tiere` puste ⇒ mapper nie wysyła `pets`/`is_pet_*` (wcześniej puste = `pets: no`). Proxy przenosi
  zapisaną wartość.
- `AngebotCard.pick()`: przed mamamią stoi tylko niezapisany szkic (`_isDraft: true`), i to tylko w
  odpowiedziach, które klient zmienił (`_geaendert` w szkicu, zbiera `updatePatient`; szkic sprzed tej
  zmiany bez listy liczy się jako cały zmieniony). Lokalna kopia ostatniego zapisu (`_isDraft: false`)
  ustępuje mamamii, także w scaleniu po `mmCustomer` (`isDefault` = `hasFinalSave`); wcześniej jej
  ponowny zapis przywracał stare odpowiedzi. Beta-E2E 09.12.2026: po udanym zapisie strona chowa
  formularz, zanim efekt autosave zapisze `_isDraft: false` — kopia zostawała szkicem (także w kodzie
  live). Dlatego: `alsFertigMerken` w handlerze zapisu; odpowiedź szkicu równa `leads.patient_form`
  (ostatni wysłany formularz) nie liczy się jako zmiana; szkic z `_stand` (czas ostatniej edycji)
  starszym niż `leads.patient_form_at` (zapis z innego urządzenia) liczy się jako kopia, nie szkic.
  Odpowiedź, którą formularz sam wyczyścił (`''` w `_geaendert`), też wygrywa. Mamamia, która przyjdzie
  po pierwszym kliknięciu, scala wszystko poza zmienionymi odpowiedziami (wcześniej klik blokował całe scalenie).
- Po udanym zapisie strona od razu czyta `getCustomer` jeszcze raz (`mmNachSpeichern` w
  `CustomerPortalPage`). Ten stan dostaje formularz (ponowne otwarcie w tej samej wizycie) i jest bazą
  `standDerBeraterin` przy następnym zapisie. Wcześniej był tam stan z załadowania strony, więc ponowny
  zapis cofał własną zmianę klienta. Bazę i świeży stan liczy `bogenMitStandDerBeraterin`
  (`pflegesituation.ts`) z tymi samymi polami pochodnymi (`mitAbgeleitetenFeldern`), żeby wyliczone
  „Nein“ przy podnoszeniu nie wyglądało jak odpowiedź klienta.
- `bestandBehalten` nie wysyła też `day_care_facility_description{,_de}`, `night_operations_description{,_de}`,
  `wish.tasks{,_de}` ani `wish.other_wishes{,_de}`, gdy w mamamii jest już tekst. SA-Portal pisze dwa
  pierwsze tylko do pola bez języka, a zadania tylko do `tasks_de`; mapper czytał drugą kolumnę i pisał
  obie, czyli starszą wersję. Klient o te pola już nie pyta.
- Pytania tylko doradczyni, które mamamia przechowuje (`NUR_BERATERIN` w `pflegesituation.ts`: wzrost,
  Pflegedienst, rodzina w pobliżu, zadania, życzenia, zakupy, Hilfsmittel): przy wczytanej mamamii tylko
  z mamamii, nigdy ze szkicu, kopii ani `leads.patient_form`. Czego mamamia nie oddaje (np. `shopping: no`),
  zostaje puste, a mapper go nie wysyła — np. doradczyni wpisała „Nein“ do zakupów, w przeglądarce stoi
  stare „Ja“ ⇒ zapis klienta nie wysyła `wish.shopping`, w mamamii zostaje `no`.
- Zapis przy otwartej stronie (`standDerBeraterin` w `mappers.ts`): odpowiedź, którą doradczyni zmieniła
  w mamamii po załadowaniu strony, wygrywa tam, gdzie formularz ma jeszcze wartość z załadowania; id
  pacjentów i liczba osób z `getCustomer` tuż przed zapisem. Bez tego druga osoba dodana przez
  doradczynię w trakcie znikała (mamamia kasuje pacjentów spoza patcha), a usunięta wracała.
- `nacht = 'Gelegentlich'` (tylko stare szkice) ⇒ `up_to_1_time`, jak onboard od 2026-05-12;
  `occasionally` panel zapisuje, ale nie pokazuje.

#### `rejectApplication`
Najpierw proxy weryfikuje że `application_id` należy do `session.job_offer_id`:
```graphql
query AssertAppBelongs($job_offer_id: Int!) {
  JobOfferApplicationsWithPagination(job_offer_id: $job_offer_id, limit: 100, page: 1) {
    data { id }
  }
}
```
Potem:
```graphql
mutation RejectApplication($id: Int, $reject_message: String) {
  RejectApplication(id: $id, reject_message: $reject_message) {
    id rejected_at reject_message
  }
}
```

⚠️ Mamamia **nie ma mutacji do cofania** decline — żadnego `restore`/`unreject`/
`undo`. Decline jest finalne (przycisk „rückgängig machen" usunięty w K5).

#### `storeConfirmation` — akceptacja zgłoszenia (binding)

> **⚠️ REFACTOR 2026-07-22:** portal NIE woła już tej akcji z przeglądarki.
> Akcept wykonuje server-side sekwencja `sync-acceptance` (edge fn triggerowana
> przez bridge po atomowym zapisie acceptance; cron detect-caregiver-events jako
> gwarant): 1. UpdateCustomer(customer_contract) → 2. StoreConfirmation →
> 3. render PDF → 4. upload do MM po przetworzeniu confirmation. Pełny opis:
> [docs/vertrag-flow.md](vertrag-flow.md). Akcja w proxy ZOSTAJE (kompat dla
> starych zakeszowanych bundli — guard final_confirmation zapobiega dublom).

Też `assertApplicationBelongsToSession`. Pola `contract_patient` /
`contract_contact` przechodzą przez whitelisty `CONTRACT_PATIENT_ALLOWED`
i `CONTRACT_CONTACT_ALLOWED` ([actions.ts:159-189](../supabase/functions/mamamia-proxy/actions.ts:159)).

```graphql
mutation StoreConfirmation(
  $application_id: Int, $message: String, $is_confirm_binding: Boolean,
  $contract_patient: ContractPatientInputType,
  $contract_contact: ContractContactInputType,
  $patient_contracts: [ContractPatientInputType],
  $contract_contacts: [ContractContactInputType],
  $update_customer: Boolean,
  $file_tokens: [String]
) {
  StoreConfirmation(...) { id application_id is_confirm_binding }
}
```

Pola `contract_*` mapują 1:1 z step-2 `AngebotPruefenModal` w UI („Ihre Angaben“). Od Registry #103 podpis to osobny krok 3 („Vertrag & Unterschrift“); lista brakujących pól = `fehlendeAngaben()` (te same reguły co dawny `canProceed`).

#### `inviteCaregiver` — innym kanałem (panel/Sanctum)

**Jedyna akcja która NIE używa zwykłego `/graphql`** — używa Mamamia panel
(Sanctum SPA) login + impersonate (`_shared/mamamiaPanelClient.ts`):

```graphql
mutation StoreRequest($caregiver_id: Int, $job_offer_id: Int, $message: String) {
  StoreRequest(...) { id caregiver_id job_offer_id message created_at }
}
```

Endpoint: panel `/graphql` z secret `MAMAMIA_PANEL_URL` (np.
`https://beta.mamamia.app/backend` na beta, `https://portal.mamamia.app/backend`
na preprod). Panel SPA Mamamii żyje na **osobnym subdomain'ie per tenant**,
nie da się derive'ować z `MAMAMIA_ENDPOINT` host'a. Wartość ustalana per-tenant
przez inspekcję DevTools Network w żywym panelu (Bug #17). Auth: agency-only
session cookie z osobnego loginu (Sanctum CSRF + `XSRF-TOKEN`).

**Raz zaproszona = koniec dla tego joba (Registry #128):** przed limitem 5/60 min
proxy sprawdza ledger; opiekunka już tam jest ⇒ HTTP **409** `{ error: "already-invited" }`,
zero StoreRequest, zero nowego wiersza. Portal traktuje 409 jak każdy błąd zaproszenia
(toast + cofnięcie), a przycisk i tak znika po odświeżeniu listy. Inny job tego klienta
blokady nie dziedziczy.

Tło: K5/K6 historia. `SendInvitationCaregiver` jest customer-side mutacją
(wymaga customer JWT — niedostępny). `StoreRequest` na zwykłym `/graphql`
zwraca `Unauthorized` dla agency tokena. Panel-mode session pozwala — pod
warunkiem że Customer ma `status='active'` ORAZ JobOffer też jest active
(co osiągamy przez setting `Customer.arrival_at` w onboard).

### Tabela podsumowująca

| Action | Rodzaj | Endpoint mamamii | Auth |
|---|---|---|---|
| `getCustomer` | read | `/graphql` | agency-jwt |
| `getCustomerKontakte` | read | `/graphql` | agency-jwt |
| `getJobOffer` | read | `/graphql` | agency-jwt |
| `listApplications` | read | `/graphql` | agency-jwt |
| `listMatchings` | read | `/graphql` | agency-jwt |
| `listInvitedCaregiverIds` | read | `/graphql` | agency-jwt |
| `getCaregiver` | read | `/graphql` | agency-jwt |
| `searchLocations` | read | `/graphql` | agency-jwt |
| `updateCustomer` | write | `/graphql` | agency-jwt |
| `rejectApplication` | write | `/graphql` | agency-jwt |
| `storeConfirmation` | write | `/graphql` | agency-jwt |
| `inviteCaregiver` | write | **`/backend/graphql`** | **panel/Sanctum** |
| `generateCaregiverGermanDescription` | write (LLM) | `/graphql` | agency-jwt |

### Mail o przyjeździe opiekunki (Registry #119)

Po bookingu agencja wpisuje w MM dane dojazdu (`final_confirmation.arrival`:
`arrival_date`, `arrival_time_from/to`, `arrival_type { id type }` = Minibus /
Sindbad / Own transport, `note`). Ścieżka = wzorzec `reservierung_beendet`:

1. **`detect-caregiver-events` z body `{ "mode": "anreise" }`** (własny cron
   `7-59/15`, osobno od batcha — batch zjada już ~110 s z ~150 s). Kandydaci:
   `lead_jobs` `gebucht` z `anreise ≥ dziś−30` (max 60). Per job osobne zapytanie
   `DetectJobOfferArrival` (NIE w `GET_CUSTOMER_JOB_OFFERS`). Czysta funkcja
   `anreise.ts:anreiseAusConfirmation` odrzuca: storno (`rejected_at`), brak
   daty/godziny/typu, format ≠ `YYYY-MM-DD` / `HH:MM`, przyjazd już był (czas
   berliński), wpis młodszy niż 10 min, konflikt daty z `final_confirmation.arrival_date`.
   Klucz `job|conf|datum|von|bis|type_id` — zmiana notatki go nie zmienia.
2. **Bridge** `/api/lead-event` event `caregiver_arrival_scheduled` (własna gałąź,
   `planeAnreise`): ten sam klucz co ostatni dla (job, confirmation) ⇒ nic; Vermittler /
   brak e-maila ⇒ tylko event `seeded`; inaczej wiersz `scheduled_emails`
   `email_type='anreise'` (`sendezeitIso` — noc → 08:00), potem event.
3. **`send-scheduled-emails`** `anreiseMail` (`kundenMails.ts`): zdjęcie pobierane
   świeżo przy wysyłce (CID), „Geänderte Anreisedaten“ gdy dla tej pary był już
   wysłany wiersz. Typ transakcyjny (`TRANSAKTIONALE_MAILS`): idzie mimo wypisu i pauzy.

Przełącznik `ANREISE_MAILS` (sekret Supabase, czyta tylko detect): `aus` (domyślnie,
tylko log), `test` (cały łańcuch, mail do zespołu przez `anreiseTestUmleitung`),
`live`. Stany `test` i `live` liczą się osobno — `test → live` wysyła klientom od nowa.

**Odczyt na stronie „gebucht“ (Registry #139).** `GET /api/lead-event?token=…&types=…`
(publiczne typy `GET_PUBLIC_EVENT_TYPES`) oddaje od #139 także `caregiver_arrival_scheduled`,
ale metadata tego typu przechodzi przez `project 3/lib/oeffentliche-ereignisse.ts:oeffentlicheMetadata`
i zostają WYŁĄCZNIE pola maila: `mamamia_job_offer_id, anreise_datum, anreise_von, anreise_bis,
verkehrsmittel, einsatzort_strasse, einsatzort_plz_ort, test`. `hinweis` (notatka agencji —
przewoźnik, polski numer dyspozytora), foto i imię opiekunki, `confirmation_id`, `arrival_key`,
`source` nigdy nie idą do przeglądarki (test `src/__tests__/leadEventAnreiseGet.test.ts`).
Pozostałe typy bez zmian. Obok: `GET /api/contract-pdf/<lead>?token=…&application_id=<id>`
zwraca umowę dokładnie tej Bewerbung tego leada (obca ⇒ 404, zły format ⇒ 400); bez parametru
jak dotąd najnowszy wiersz (test `src/__tests__/contractPdfBewerbung.test.ts`).

---

## Round-tripy do mamamii — sumarycznie

| Scenariusz | Wywołania mamamii | Czas |
|---|---|---|
| Pierwsze wejście klienta (cache miss) | 4 onboard (LoginAgency + Locations + StoreCustomer + StoreJobOffer) + panel push (csrf + LoginAgency + UpdateCustomerToken, best-effort) + ~5 readów (getCustomer, getJobOffer, listApplications, listMatchings, listInvitedCaregiverIds) | ~6–10 s |
| Drugie wejście (cache hit) | 0 onboard + ~5 readów | ~1 s |
| Save patient form | PRESERVE_QUERY (1 read) + UpdateCustomer (1 write) + KUNDE_OFFEN_STAND (1 read, równolegle; Registry #170 — u zamkniętego klienta +1 read + 1–2 write) | ~500 ms–1 s |
| Akceptacja zgłoszenia | AssertAppBelongs (1 read) + StoreConfirmation (1 write) | ~500 ms–1 s |
| Zaproszenie pielęgniarki | panel LoginAgency + StoreRequest (2 round-tripy, inny kanał) | ~1–2 s |

---

## Security boundaries

```
Browser   ←─── HttpOnly cookie session=<JWT>; SameSite=None; Secure ───→  Edge Functions
Browser   ←─── apikey + Authorization Bearer (anon, public) ──────────→  Supabase REST
Edge Fn   ←─── service role key (env, server-side) ─────────────────→  Supabase admin
Edge Fn   ←─── Bearer agency-jwt (refreshed via LoginAgency) ────────→  Mamamia /graphql
Edge Fn   ←─── Sanctum session cookie (agency login) ────────────────→  Mamamia /backend/graphql
```

**Krytyczne:**
- `MAMAMIA_AGENCY_EMAIL` / `MAMAMIA_AGENCY_PASSWORD` / agency-jwt ZAWSZE
  server-side (env w Supabase secrets). NIGDY w przeglądarce. Konto = dedykowane
  `kundenportal@primundus.de` na obu tenantach (od 2026-09-07, CLAUDE.md Registry #53),
  żeby logi Mamamii rozróżniały akcje portalu od akcji ludzi.
- `SUPABASE_SERVICE_ROLE_KEY` ZAWSZE server-side. Używany w
  `onboard-to-mamamia` do bypass RLS przy lookup leada po tokenie.
- **Klucz anon nie widzi leads & co.** (Registry #107): leads, lead_events, vertraege,
  scheduled_emails, lead_jobs, portal_*_log, chat_* i analytics_sessions są dla anon
  zamknięte, ceny/zuschüsse tylko do odczytu (`aktiv`). Portal czyta przez
  `lead_by_token` + `set_declined_caregiver`, panel admina przez konto Supabase Auth z
  flagą `app_metadata.primundus_admin` (`public.ist_admin()`), serwer kostenrechnera
  (lead-management, PDF, analytics/collect, `/api/kalkulation/[leadId]`) Service-Keyem.
- **Privilegierte Onboard-Bodies nur hinter service_role** (`_shared/serviceRoleAuth.ts`,
  Registry #55): `mirror_token` (Token-Spiegel), `lead_id`/`resync` (Admin-Korrektur nach
  MM). Gate aus dem Header VOR dem Rate-Limit; Anon-Bearer ⇒ 401 vor jedem MM-Call.
  Der JWT-Zweig prüft nur den Claim — die Signatur prüft das Gateway (`verify_jwt`),
  deshalb nie `--no-verify-jwt` für onboard-to-mamamia.
- Cookie `session` musi mieć `SameSite=None; Secure; HttpOnly` — bez tego
  cross-domain (caapp-beta ↔ supabase.co) cichaczem nie wysyła.
- `mamamia-proxy` waliduje **ownership** każdej operacji
  (`session.customer_id` / `session.job_offer_id`). Klient nie może czytać/pisać
  cudzych danych.
- **Zugangsschlüssel nie an Dritte** (Registry #133/#134): Clarity bekommt als Kennung
  nur die Lead-ID; aus der Adresse nehmen `index.html` (Portal) und `middleware.ts`
  (Abmelden, Feedback, Rückmeldung) den Schlüssel, bevor GTM die Seite meldet.
- Allowlisty pól (`UPDATE_CUSTOMER_ALLOWED`, `WISH_ALLOWED`,
  `CONTRACT_PATIENT_ALLOWED`, `CONTRACT_CONTACT_ALLOWED`) chronią przed
  injectowaniem nieoczekiwanych pól od klienta.

---

## Powiązane dokumenty

- [CLAUDE.md](../CLAUDE.md) — project rules + gotchas (`patients[]` required, PRESERVE_QUERY,
  `SameSite=None`, etc.) + bug fixes registry (#1–#12)
- [customer-job-creation-flow.md](../customer-job-creation-flow.md) (repo root) — agency-side flow
  (SADASH manual customer/job creation) — INNE niż ten dokument
- [docs/integration-blockers.md](integration-blockers.md) — log discoveries 2026-04
  (rozstrzygnięte enum gotchas: `night_operations`, `accommodation`, etc.)
- [docs/patient-form-mapping-audit-2026-04-28.md](patient-form-mapping-audit-2026-04-28.md)
  — per-field audit (25/25 ok)
- [docs/mamamia-customer-fields-map.md](mamamia-customer-fields-map.md) — DB schema dump
  + fill-rates
- [caregiver-filtering-pipeline.md](../caregiver-filtering-pipeline.md) (repo root) — jak Mamamia
  matcher filtruje cgs

---

## Maintenance — kiedy aktualizować ten dokument

- Nowa akcja w `mamamia-proxy/actions.ts` → dodać do tabeli §6
- Zmiana w `onboard-to-mamamia/mappers.ts` (nowy default lub zmiana mapowania)
  → zaktualizować tabelę w §5 ⑤
- Nowy step w `MultiStepForm.tsx` → tabela w §2
- Zmiana migracji `leads` (nowe kolumny `mamamia_*` lub `patient_*`) → §3
- Zmiana `SESSION_JWT_SECRET` payload shape → §5 ⑧
