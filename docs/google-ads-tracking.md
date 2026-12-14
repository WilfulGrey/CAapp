# Google-Ads-Tracking für kostenrechner.primundus.de

Stand 14.08.2026 (SEA-Lauf 1, Bug #33). Ziel: Ads-Traffic von Organik
trennen und Google echte Leads als Conversions zurückmelden, damit Smart
Bidding auf Leads statt Klicks optimiert.

> **Aktueller Kontostand (Martin, 12.12.2026, Registry #200) — vor allem anderen lesen:**
>
> - **Endziel ist das gespeicherte Patientenprofil** (`patient_data_saved`).
>   Kette bei Google: Klick → Kostenrechner-Anfrage → Profil gespeichert.
>   Buchungen und alles danach zählen für die Steuerung NICHT (zu viele
>   Faktoren, die wir selbst beeinflussen) — nicht als Ziel vorschlagen.
> - **Zwei Suchkampagnen, zwei Gebotsziele** (Kampagnenziele im Konto, seit
>   Ende November 2026): eine bietet auf **„Qualifizierter Lead
>   (Patientendaten)“** (= Profil gespeichert, Offline-Upload unten), die
>   andere auf **„DE – Angebot angefordert“** (= Anfrage, GTM-Tag). Welche
>   Kampagne welches Ziel hat, steht im Konto (Ziele → Kampagnenziele) — vor
>   einer Aussage dazu dort nachsehen. Die Angaben „secondary“ unten sind
>   Stand August und für das Profil-Ziel überholt.
> - Google ordnet jedes hochgeladene Profil über die Klick-ID dem Klick und
>   damit der richtigen Kampagne zu. Damit die Profil-Kampagne ihr Signal
>   schnell, vollständig und sauber bekommt (Registry #200): Upload **alle
>   3 Stunden** statt täglich, **Testanfragen** gehen nie raus, und ohne
>   Klick-ID in der Anfrage gilt die gclid aus Googles Klick-Cookie `_gcl_aw`
>   (`leads.gclid_cookie`, nur mit Marketing-Einwilligung; Abschnitt
>   „Klick-ID aus dem Klick-Cookie“ unten).

## Was der Code bereits kann (nach PR „SEA-Tracking")

| Baustein | Wo | Status |
|---|---|---|
| `utm_source/medium/campaign` auf `analytics_sessions` | `lib/analytics.ts` (Insert) | seit jeher |
| `utm_term/utm_content` + `gclid/wbraid/gbraid` auf `analytics_sessions` | `lib/analytics.ts` `persistAdParams()` (best-effort Update) | Bug #33 |
| Klick-IDs auf `leads` (`gclid/wbraid/gbraid`) | `angebot-anfordern/route.ts` (allowlist + best-effort Update) | Bug #33 |
| UTM-Werte auf `leads` (`utm_source/medium/campaign/content/term`, Kanal-Trennung Google/ChatGPT) | `lib/analytics.ts` (`AD_PARAM_KEYS`) + `angebot-anfordern/route.ts` (`HERKUNFT_KEYS`), Migration 20260909110000 | docs/openai-ads-tracking.md |
| dataLayer-Event `angebot_erfolgreich` (lead_id, conversion_value, pflegegrad, care_start_timing) | `MultiStepForm.tsx` nach Server-Erfolg | seit jeher |
| GTM-sicherer Redirect (`eventCallback` + `eventTimeout 700` + Safety 900 ms) | `MultiStepForm.tsx` | Bug #33 |
| Chat-LP `/sofortangebot`: gleicher Push + Klick-IDs (Details unten) | `public/pria.html` (Kontakt-Block) + `app/sofortangebot/page.tsx` | seit 26.08. |
| Submit-Tracking redirect-fest (sendBeacon → `/api/analytics/critical-event`) | `lib/analytics.ts` + neue API-Route | Bug #33 |
| GTM-Container `GTM-59V6N7RC` + GA4 `G-W2QEQ18EE7` | `app/layout.tsx` | seit jeher |

Migration: `supabase/migrations/20260814090000_ad_click_ids.sql`
(nullable-Spalten; Code ist fail-soft, aber ohne Migration fehlt die
Attribution).

## Schritt 1 — UTM-Suffix im Ads-Konto (ERLEDIGT 14.08., via API)

Auf KONTO-Ebene (customer.final_url_suffix, Konto 924-028-6999) gesetzt:

```
utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_term={keyword}&utm_content={creative}
```

- Suffix, NICHT Tracking-Vorlage — bricht paralleles Tracking nicht;
  gilt automatisch für alle (auch künftige) Kampagnen, solange keine
  Kampagne ein eigenes Suffix setzt.
- Auto-Tagging (`gclid`) war bereits aktiv — der Code liest `gclid`
  zusätzlich (PR #444).
- Ab sofort sind Ads-Sessions in `analytics_sessions` an
  `utm_medium='cpc'` erkennbar; `utm_campaign` trägt die Kampagnen-ID
  (Mapping auf Namen per API/GAQL).

## Schritt 2 — Bestehenden GTM-Tag erweitern (Martin, ~10 Min)

> **Befund SEA-Lauf 1 (API + Container-Analyse 14.08.):** Conversion-Aktion
> **und** GTM-Tag existieren BEREITS — nichts neu anlegen, sonst zählt
> alles doppelt!
>
> - Ads-Konto (924-028-6999) zählt in „Conversions" genau EINE Aktion:
>   **„DE – Angebot angefordert"** (WEBPAGE, ONE_PER_CLICK, primary).
>   „DE – Kalkulation Mail" ist sekundär (zählt nicht), „Anrufe über
>   Anzeigen" hatte 30 Tage lang 0.
> - Im Container GTM-59V6N7RC feuert der zugehörige Tag
>   (`AW-17906103518`, Label `yKlhCKnCx_wbEN7ppdpC`) auf dem
>   dataLayer-Event **`angebot_erfolgreich`** — also auf ECHTEN
>   erfolgreichen Submits. Die gemeldeten Conversions sind keine
>   Seitenaufruf-Inflation; Differenzen zu lead_events erklären sich
>   durch das 90-Tage-Klick-Fenster (Anzeigenklick → Tage später
>   organisch abgeschickt = zählt trotzdem als Ads-Conversion) und
>   dadurch, dass der Tag bis PR #444 im Redirect-Race ebenfalls
>   Conversions VERLOR.

Was am bestehenden Tag fehlt und ergänzt werden sollte (GTM →
Tags → der `__awct`-Tag auf `angebot_erfolgreich`):

1. **Conversion-Wert:** `{{dlv - conversion_value}}` (Datenschicht-
   variable anlegen, Pfad `conversion_value` = Monats-Bruttopreis),
   Währung EUR. In der Ads-Conversion-Aktion auf „Unterschiedliche
   Werte" stellen. → Voraussetzung, um später von Max. Conversions auf
   tROAS/Wert-Gebote zu wechseln.
2. **Bestell-ID:** `{{dlv - lead_id}}` — dedupliziert Mehrfach-Submits
   desselben Leads über Klicks hinweg.
3. Optional: **Enhanced Conversions** aktivieren (derzeit aus) — braucht
   gehashte E-Mail im dataLayer, separater Code-Schritt, erst später.
4. Vorschau testen → Veröffentlichen.
5. **Consent Mode:** Der Conversion-Tag unterliegt der
   Cookie-Einwilligung (Banner/`cookie-consent`). Prüfen, dass GTM
   Consent-Standardeinstellungen gesetzt sind (Consent Mode v2:
   `ad_storage`/`ad_user_data`), sonst modelliert Google die Conversions
   nur teilweise. Ggf. Datenschutzerklärung um Google-Ads-
   Conversion-Tracking ergänzen.

Der Code-seitige Redirect wartet via `eventCallback` max. ~900 ms auf den
Tag (PR #444) — vorher verlor auch dieser Tag einen Teil der Conversions
an den Sofort-Redirect. Nach dem Merge ist mit einem SPRUNG der
gemeldeten Ads-Conversions zu rechnen (Mess-Artefakt, kein echter
Anstieg — bei Vergleichen berücksichtigen).

## Schritt 3 — Offline-Import qualifizierter Leads (AUTOMATISIERT; seit 19.08. via Data Manager API)

> **Transport-Wechsel 19.08.:** Google sperrt `uploadClickConversions` für
> neue Integrationen (CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE) — Upload
> läuft jetzt über `datamanager.googleapis.com/v1/events:ingest` mit
> EIGENEM OAuth-Scope (`auth/datamanager`; Vault:
> `google_oauth_refresh_token_dm`) und aktivierter Data Manager API im
> Cloud-Projekt 345198555489. Feld-Mapping: gclid→adIdentifiers.gclid,
> order_id→transactionId, Wert→conversionValue/currency; Consent
> request-level GRANTED (Cookie-Banner-gedeckt).

Läuft ohne manuelles Zutun: Edge Function
`supabase/functions/upload-offline-conversions` (Cron alle 3 Stunden,
xx:20 UTC, seit Registry #200 — vorher täglich 06:20 UTC; Migrationen
`20260814121000`, `20261212120000`) lädt das jeweils ERSTE `patient_data_saved`
jedes Leads mit Klick-ID (gclid > wbraid > gbraid, ersatzweise `gclid_cookie`)
ohne Testanfragen (`_shared/echterLead.ts`, dieselbe Regel wie der
Morgenbericht) per
Data-Manager-API (`events:ingest`) in die Conversion-Aktion
**„Qualifizierter Lead (Patientendaten)"**
(`customers/9240286999/conversionActions/7720728390`, type UPLOAD_CLICKS,
category QUALIFIED_LEAD, ONE_PER_CLICK, 90-Tage-Fenster — angelegt
14.08.2026 via API). Details:

- ~~Secondary~~ **Seit Ende November 2026 Gebotsziel einer der beiden
  Suchkampagnen** (Kampagnenziel, Martin 12.12.2026; siehe Kasten oben). Bis
  dahin secondary (`primaryForGoal=false`, nur Berichte).
- Conversion-Wert = **fest 90 €** je Profil (Martins Staffelung: Profil 90, Buchung 250;
  Env `GOOGLE_ADS_QUALIFIED_LEAD_VALUE_EUR`). Bis 03.09. ging der Monats-Bruttopreis
  mit (~2.800 € je Profil) — heute folgenlos, weil Max. Conversions den Wert nicht
  liest, aber ein grober Fehler beim Wechsel auf wertbasierte Gebote.
  Bestell-ID = `lead_id` (Google-seitige Dedup).
- Status je Lead in `offline_conversion_uploads` (uploaded /
  permanent_failure mit Fehlercode); Leads ohne Zeile = offen, werden
  beim nächsten Lauf (alle 3 h) erneut versucht (z. B. TOO_RECENT_CLICK).
  6h-Mindestabstand zum Event ist eingebaut — ein Profil ist damit spätestens
  nach gut 9 h bei Google (vorher bis zu 30 h). Der Wächter im Morgenbericht
  (`fetchUploadHealth`) schlägt ab 12 h Wartezeit Alarm (vorher 32 h).
- **Klick-ID aus dem Klick-Cookie (Registry #200):** Die Klick-ID der
  Anfrage hält nur die Browser-Sitzung (`sessionStorage`). Wer auf die
  Anzeige klickt, geht und später direkt oder über primundus.de anfragt,
  kam bisher ohne Klick-ID an — sein Profil erreichte die Kampagne nie. Jetzt
  liest der Rechner in dem Fall Googles eigenes Cookie `_gcl_aw`
  (`GCL.<Zeit>.<gclid>`, 90 Tage, legt der Google-Tag nur mit Einwilligung an)
  — und nur, wenn unser Banner Marketing erlaubt (`lib/gcl-cookie.ts`,
  `analytics.getAdParams`). Gespeichert in der **eigenen Spalte
  `leads.gclid_cookie`** (eigenes best-effort Update in
  `angebot-anfordern`), NICHT in `gclid`: Die Kanal-Zählung (Morgenbericht,
  Budgetplan: „Lead mit gclid = Google“) bleibt dadurch gleich. Der Upload
  nimmt `gclid_cookie` nur, wenn die Anfrage keine eigene Klick-ID trägt.
- Secrets (nur Prod) liegen im **Supabase Vault**
  (`google_ads_developer_token`, `google_oauth_client_id/_secret`,
  `google_oauth_refresh_token`), gelesen über die service_role-only RPC
  `get_google_ads_secrets()` (Migration `20260814122000`) — Function-Env
  hätte `secrets set`-Rechte gebraucht, die das CLI-Token nicht hat.
  Fehlen die Einträge (Staging), antwortet die Function 200 `{skipped}`.
- Manueller Lauf / Probelauf:
  `curl -X POST -H "Authorization: Bearer <service_role_key>" -H "Content-Type: application/json" -d '{"dryRun":true}' https://ycdwtrklpoqprabtwahi.supabase.co/functions/v1/upload-offline-conversions`

## Morgen-Mail (daily-analytics-report)

Seit 16.08. enthält der 8:00-Report einen Block „Google Ads — Kosten":
Spend, Kosten je Lead und je Patientenprofil (gestern + 7 Tage, blended
— Spend ÷ alle echten Leads). Quelle: `fetchAdsSpend` in
`daily-analytics-report/queries.ts` via `_shared/googleAdsAuth.ts`
(Vault-Secrets). Fail-soft: ohne Ads-Zugriff entfällt nur der Block,
die Mail kommt trotzdem. Kunden-CAC bewusst nicht in der Mail
(Martin 16.08.) — steht im Memory/Bericht.

Seit 20.10. prüft der Report auch den Offline-Upload (Registry #129,
`fetchUploadHealth`). Hintergrund: Vom 02. bis 20.10. rief der Cron die
Upload-Funktion nur als Probelauf auf (`{"dryRun": true}`, von Hand in der
Datenbank gesetzt). Die Funktion antwortete 200 und loggte nichts, Google sah
18 Tage lang kein Profil. Der Report wiederholt die Auswahl der Funktion
(erstes `patient_data_saved` bzw. erste Annahme je Lead, 90 Tage, mit Klick-ID,
ohne Zeile in der Statustabelle) und schlägt Alarm, wenn davon etwas länger als
32 Stunden wartet: roter Block oben, 🚨 im Betreff. Sonst steht eine graue Zeile
„Google-Upload: nichts wartet“ mit dem letzten Upload. Ein Lesefehler alarmiert
ebenfalls.

## Messdefinitionen (für Auswertungen)

- **Lead** = `lead_events.event_type='email_eingangsbestaetigung_sent'`
  (unique `lead_id`).
- **Qualifizierter Lead** = `patient_data_saved`.
- **Ads-Session** = `analytics_sessions.utm_medium='cpc'` (nach Schritt 1);
  `gclid is not null` als Kreuzcheck.
- **Kontakt-Quote**: `step_complete(step=9)` zählt seit Bug #33 nur noch
  ERFOLGREICHE Submits (vorher: Feuern beim Klick inkl.
  Validierungsfehlern, dazu ~50 % Redirect-Verlust). Zeitreihen-Bruch am
  Deploy-Datum dieses PRs einplanen.

## Buchungs-Conversion „Kunde gebucht" (seit 21.08.2026)

Zweite Offline-Conversion im selben Cron (Phase 3b/5 der Function):
**erste** Zeile in `lead_application_acceptances` je Lead = ein gebuchter
Neukunde. Fixer Wert **250 € (Martins berechneter Maximalwert je Buchung, 22.08.; initial kurz 400 €)**, überschreibbar via
Env `GOOGLE_ADS_BOOKING_VALUE_EUR`. Conversion-Aktion
`conversionActions/7728914324` („Kunde gebucht (Buchung)", Kategorie
CONVERTED_LEAD, **secondary**, ONE_PER_CLICK, 90d Klick-Fenster) —
angelegt per API 21.08. Status-Tabelle: `offline_booking_uploads`
(eigene Tabelle statt Spalte, weil `offline_conversion_uploads` den
Lead als PRIMARY KEY führt und der laufende Code mit
`onConflict('lead_id')` upsertet — Święta zasada nr 3). Dedup bei
Google über `transactionId = booking-<lead_id>` (Präfix, damit die
Buchung nie mit der Qualified-Lead-Conversion desselben Leads
kollidiert). Folge-Einsätze desselben Leads (Multi-Job, Bug #25) lösen
KEINE weitere Buchungs-Conversion aus — Neukunden-Signal, kein
Umsatz-Tracker.

Zweck: Sichtbarkeit „welche Kampagne/welches Keyword bringt BUCHER"
im Ads-UI (Segment Conversion-Aktion) und Datenbasis für die spätere
Umstellung auf wertbasiertes Bidding (nur mit expliziter Freigabe —
secondary ändert am Bidding nichts). Leads vor der gclid-Erfassung
(14.08.) zählen als `bookingWithoutClickId` und sind nie hochladbar.

## Enhanced Conversions (seit 25.08.2026)

Der `angebot_erfolgreich`-Push enthält zusätzlich `user_email`
(Klartext im dataLayer, nur im Browser). Im GTM-Container überträgt die
Variable „Nutzerdaten – E-Mail" (User-Provided Data, manuelle Konfiguration
→ E-Mail = {{dlv - user_email}}) sie an den Google-Ads-Conversion-Tag
(„Nutzerbereitgestellte Daten einbeziehen"). Google normalisiert und
SHA256-hasht VOR dem Versand — Klartext verlässt den Browser nicht.
Zweck: Conversions, deren Klick-Zuordnung an Browser-Schutz scheitert
(ITP/Safari), werden über den E-Mail-Hash gematcht (~+5–10 % erfasste
Conversions laut Google). Ads-seitig muss am Conversion-Ziel „DE – Angebot
angefordert" der Schalter „Erweiterte Conversions" aktiv sein (UI-only,
Methode: Google Tag Manager). DSGVO-Hinweis: Übertragung gehashter
E-Mail an Google — sauber wird das erst mit Consent Mode v2
(offenes Projekt, siehe SEA-Audit 20.08.).

## Chat-Landingpage `/sofortangebot` (seit 26.08.2026, Staging-gated)

Voll-Chat-Variante des Kostenrechners für den SEA-Test „Chat-Test"
(Schnittstellen-Vertrag Pria ↔ SEA vom 26.08.). Messkette bewusst
identisch zum Formular:

- **Lead-Pfad:** Chat → `/api/pria/lead` → ruft den
  `angebot-anfordern`-Handler **im Prozess** auf (EIN Lead-Pfad).
  `adParams` (gclid/wbraid/gbraid aus `_prim_ad_params` bzw. der URL)
  werden seit 26.08. durchgereicht — damit greifen beide
  Offline-Conversion-Uploads auch für Chat-Leads.
- **Push:** `angebot_erfolgreich` mit `lead_id`, `conversion_value`
  (bruttopreis, kommt seit 26.08. aus der `/api/pria/lead`-Antwort),
  `user_email` (Enhanced Conversions) und `pflegegrad`.
  `care_start_timing` fehlt — Pria fragt es nicht (GTM-Variable bleibt
  bei Chat-Leads leer, betrifft keinen Tag-Trigger).
- **Redirect:** kein `eventCallback`-Warten nötig — zwischen Push und
  `location.assign` liegen Übergabe-Animation + Marta-Karte (≥3 s),
  mehr Tag-Zeit als im Formular. Wächter gegen Doppel-Navigation
  (Chip + Auto-Timer) ist drin.
- **Varianten-Marker:** `analytics_sessions.landing_page = '/sofortangebot'`
  (Session entsteht wie auf jeder Seite über `lib/analytics.ts`).
- **Gate:** Route liefert außerhalb von
  `kostenrechner-staging.onrender.com`/localhost ein 404
  (`app/sofortangebot/page.tsx`, ERLAUBTE_HOSTS) — Prod-Schaltung ist ein
  bewusster PR nach Messketten-Abnahme durch SEA. `noindex` bleibt auch
  danach (Kampagnen-Seite).

## Zielseiten je Suchabsicht (Registry #203, Plan 11.12.2026)

Phase 2 des Ads-Plans vom 11.12.2026 (`seo-reports/analysen/ads-plan-2026-12/`). Vier Adressen rendern die Rechner-Startseite
(`components/calculator/Startseite.tsx`) mit eigenem Thema; `/` rendert denselben Baustein ohne Thema, im HTML unverändert.
Die Seiten sind mit dem Merge erreichbar; Anzeigen zeigen erst nach eigenem Go im Konto auf diese Pfade (Plan Phase 2,
Schritt 1: neue RSA je Gruppe zusätzlich, bisherige Anzeigen bleiben auf `/`). Änderungen an der Startseite gehören seither
in `Startseite.tsx`, nicht mehr in `app/page.tsx`.

| Pfad | Thema | gedachte Anzeigengruppe |
|---|---|---|
| `/24-stunden-pflege-kosten` | `kosten` | PM-Deutschland „Kosten“ (aus der Sammelgruppe) |
| `/polnische-pflegekraefte` | `polnisch` | PM „Polnische Betreuungskräfte“, High Intent „Polnisch“ |
| `/betreuung-sofort` | `sofort` | High Intent „Dringend“ |
| `/24-stunden-pflege-anbieter` | `anbieter` | High Intent „Vertrauen“, PM-Testsieger-Keywords |

- **Texte** nur in `lib/zielseiten.ts` (H1-Zeile, Unterzeile, Hero-Knopf, Themenblock, Tab-Titel). Kopfzeile, Fragebogen,
  Kontaktformular, Einwilligung und Portalübergang bleiben gleich.
- **Ohne Beträge** (Plan: keine absoluten Preise/Eigenanteile): mit Thema entfallen der Kostenvergleich-Abschnitt,
  die Preis-Frage der FAQ (`faqsOhneBetraege`) und das FAQPage-JSON-LD. **Ausnahme Kosten** (Martin 11.12.2026): der
  Pflegeheim-Vergleich mit Beträgen steht dort kurz direkt unter Knopf und Punkten (`VergleichKurz`, Anker `#kostenvergleich`).
- **Je Thema zusätzlich:** Sofort = Anruf-Link `tel:+4989200000830` direkt unter dem Hero-Knopf (`unterDemKnopf` in
  `MultiStepForm`); Anbieter = Zeile „6× Testsieger DIE WELT“ (Link `#testsieger`) statt der Kopfzeile, außerhalb der H1.
- **Index:** `noindex, follow`, kanonisch `/` (`zielseitenMetadata`). Kein Host-Gate (anders als `/sofortangebot`): die
  Seiten sollen überall 200 liefern, auch für AdsBot. Middleware-Matcher unverändert.
- **Messung:** gclid/wbraid/gbraid und `utm_*` landen wie auf `/` in `_prim_ad_params` (pfadunabhängig, `lib/analytics.ts`);
  `analytics_sessions.landing_page` = Pfad der Zielseite. Anfragen je Thema über `landing_page` bzw. `utm_content` →
  Anzeige → finale URL. Der anonyme Zähler `wizard_zaehler` kennt das Thema nicht.
- **Test:** `src/__tests__/zielseiten.test.ts`.
- **Rückweg:** zuerst die Anzeigen mit den neuen finalen URLs pausieren oder auf `/` stellen, dann den Merge-Commit
  revertieren. Umgekehrt laufen bezahlte Klicks auf 404.
