# Meta Ads (Facebook und Instagram) — Messkette

Stand: 14.12.2026. Schwesterdokument zu [openai-ads-tracking.md](openai-ads-tracking.md)
und [google-ads-tracking.md](google-ads-tracking.md).

## Was läuft

Anzeigen laufen im Meta-Werbeanzeigenmanager, Werbekonto „Primundus"
(`1357917132982741`, Business-Portfolio Primundus `1384211821436967`),
Kampagne „Primundus Start 11-2026 (Traffic)", Ziel Landingpage-Aufrufe auf
`kostenrechner.primundus.de`. Jede Anzeige hängt
`utm_source=facebook&utm_medium=paid_social&utm_campaign=meta-start-2026-11&utm_content={{ad.name}}`
an; der Rechner speichert diese Werte an jeder Anfrage (`lib/analytics.ts`
`AD_PARAM_KEYS` → `angebot-anfordern` `HERKUNFT_KEYS`), **auch ohne
Cookie-Zustimmung**. Das ist die vollständige Zählung der Meta-Anfragen; der
Pixel sieht nur die Besucher mit Marketing-Einwilligung.

**Plattform im Link (seit 03.12.2026, Registry #183):** Die drei Anzeigen der Kampagne
„Primundus Link-Klicks 11-2026" tragen
`utm_source={{site_source_name}}&utm_medium=paid_social&utm_campaign=meta-klicks-2026-11&utm_content={{ad.name}}`.
Meta setzt `fb` oder `ig` ein (die Kampagne läuft nur auf Facebook und Instagram; `msg`/`an`
wären bei anderen Platzierungen möglich und würden heute als „ohne Werbung" zählen). Daily
und Morgenbericht erkennen `facebook`, `instagram`, `fb`, `ig` (`FACEBOOK_QUELLEN` bzw.
`META_QUELLEN`). Vorher stand fest `utm_source=facebook`: Klick-Anfragen ohne Formular sind bis
03.12. keiner Plattform zuzuordnen. Formular-Leads kennen die Plattform immer (`fb_leads.platform`).
Beim Austausch der Creatives lehnte Meta die veraltete Sammeleinstellung
`degrees_of_freedom_spec.creative_features_spec.standard_enhancements` ab — weglassen, die
Einzelschalter stehen ohnehin im Spec.

| | |
|---|---|
| Pixel-ID | `2358395084910089` (Datensatz „Primundus Kostenrechner") |
| SDK | `https://connect.facebook.net/en_US/fbevents.js` |
| Lader | `project 3/app/layout.tsx`, Script-ID `meta-pixel-consent` |
| Ereignis | `project 3/lib/meta-pixel.ts` → `meldeMetaAnfrage()` |
| Auslöser | `components/calculator/MultiStepForm.tsx` und `app/result/page.tsx` (neben `meldeAnfrage` des OpenAI-Pixels), `public/pria.html` + generiertes `pria-widget.js` |
| Test | `src/__tests__/metaPixel.test.ts` |

## Einwilligung

Wie beim OpenAI-Pixel: Schalter **„Marketing"** des Cookie-Banners
(`primundus_cookie_consent`, zweite Quelle Cookie `pm_consent`). Ohne
Einwilligung wird `fbevents.js` **gar nicht geholt** — es setzt beim Start
`_fbp` (und mit `fbclid` in der URL `_fbc`). Deshalb gibt es auch **kein**
`<noscript>`-Bild aus Metas Standard-Schnipsel: das würde ohne jede Wahl senden.

- **Zustimmung** (beim Laden oder später über `cookie-consent-changed`) →
  laden, `set autoConfig false`, `init`, `PageView`.
- **Widerruf** → `consent revoke`; eine erneute Zustimmung → `consent grant`.

## Was an Meta geht

- `PageView` beim Laden des Pixels.
- `Lead` nach abgeschickter Anfrage: `{ value: 20, currency: 'EUR' }`, `eventID`
  = leadId. Wert = feste Staffelung aus `lib/oaiq.ts` (`WERT_ANFRAGE_EUR`), in
  **ganzen Euro** (anders als OpenAI, das Cent erwartet).
- Seit Registry #202 zusätzlich vom Server (Conversions API, Edge Function
  `meta-conversions`): die Stufen der Formular-Leads und für Klick-Leads mit
  Einwilligung `Lead` + `CompleteRegistration` (= Profil gespeichert) — siehe
  §„Rückmeldung an Meta“ unten.

Nicht an Meta: Antworten aus dem Rechner (Pflegegrad, Mobilität, Nacht sind
Gesundheitsangaben), Name, E-Mail, Telefon, Preis. `autoConfig` ist aus, damit
das SDK nicht selbst Knopf-Klicks und Seitendaten einsammelt. Die automatische
erweiterte Abgleichung („Automatic Advanced Matching") liest Formularfelder aus
und wird im **Events Manager** geschaltet, nicht im Code — dort muss sie für
diesen Datensatz **aus** bleiben.

Datenschutzerklärung: `app/datenschutz/page.tsx` Abschnitt 8, Absatz
„Meta-Pixel".

## Sofortformular-Leads (Anfrage-Formular) — live seit 27.11.2026

Für Anzeigen mit Meta-Sofortformular („Anfrage“, ohne Begrüßungsseite) holt der
Kostenrechner die Leads selbst ab; Meta schickt sie nicht von sich aus. Jede
Minute (Martin 27.11.: Bestätigung sofort) ruft pg_cron `POST /api/cron/meta-leads` (Bearer = Service-Key wie
beim Portal-Abholer). Die Route holt mit `META_PAGE_TOKEN` den Seiten-Token,
liest alle Formulare der Seite `META_PAGE_ID` und je Formular die neuesten 100
Leads, und fügt sie in `fb_leads` ein (`id` = Lead-ID von Meta, Duplikate
ignoriert). Nur frisch eingefügte Leads lösen Mails aus: zuerst die
Bestätigung an den Lead (nur mit E-Mail und höchstens 72 h alt, damit die
erste Abholung keine alten Leads anschreibt), dann eine Team-Mail an
`META_LEADS_TO` mit einer Karte je Lead (Name, Telefon mit „Anrufen",
E-Mail, Zeitraum aus der Frage „Für wann planen Sie Unterstützung zu Hause?",
Eingang, Facebook/Instagram, Anzeige). Betreff seit 29.11.2026 (Registry #173, Martin: zwei gelbe
Punkte = anrufen) „🟡🟡 Neuer Lead – Facebook-Formular: {Name}, {Zeitraum}“, bei Instagram-Leads
„Instagram-Formular“, gemischt/unbekannt „Facebook-/Instagram-Formular“. Beide Mails gehen mit
dem Standard-BCC `SMTP_BCC` wie die Kostenrechner-Mails.
Bestätigung seit Fassung 11 (Registry #174): nach dem Titel ein Übergang (was die Betreuung zu Hause ist),
dann primundus.de (Link, `utm_medium=lead_mail`) oder gleich Preis und Pflegekräfte, Knopf „Jetzt Preis &
Pflegekräfte ansehen“; ohne Minuten- und Kontaktdaten-Angabe. Ohne `META_PAGE_ID`/`META_PAGE_TOKEN`
passiert nichts. Wortlaut: `META_LEAD_TEXTE` in
`project 3/lib/meta-leads-mails.ts`; Ablauf und Umgebung: Kopf von
`project 3/lib/meta-leads.ts`.

| | |
|---|---|
| Tabelle | `fb_leads` — Migration `supabase/migrations/20261125120000_fb_leads.sql` (RLS ohne Policies) |
| Cron | `supabase/migrations/20261125120100_setup_meta_leads_cron.sql` (seit 14.12.2026 alle 5 Minuten, Migration `20261214160000_crony_porzadki.sql`; vorher jede Minute; lag bis zur Freigabe am 27.11.2026 in `supabase/nach-freigabe/`) |
| Route | `project 3/app/api/cron/meta-leads/route.ts` |
| Zugang | Env `META_PAGE_ID` + `META_PAGE_TOKEN` (Render) ODER Supabase-Vault `meta_page_id` + `meta_page_token` über RPC `get_meta_leads_secrets` (Migration `20261127190000`, nur service_role). Prod nutzt den Vault, weil die Render-Env des Prod-Kostenrechners nicht in Martins Render-Zugang liegt. Optional `META_LEADS_TO` (Standard info@primundus.de), `META_GRAPH_URL` nur für Tests |
| Test | `src/__tests__/metaLeads.test.ts` |

Live geschaltet am 27.11.2026 (Freigabe Martin), Stand und Lehren:

1. Formular „Primundus_Anfrage_DE (Stuhl, 27.11.)“ (id `2063543837689805`) auf der Seite `1384877164706432`, Typ „Höhere Lautstärke“, **Flexible Formularauslieferung AUS** (sonst darf Meta Kopfbild und Reihenfolge ändern). Kopfbild nur über „Begrüßung“ + „Hochgeladenes Bild“; Titel UND Beschreibung der Begrüßung sind Pflicht.
2. Seite: Nutzungsbedingungen für Lead Ads angenommen (`leadgen_tos_accepted`), sonst lassen sich keine Lead-Anzeigen veröffentlichen.
3. Token: Systemnutzer „Primundus Content-Loop“ (App 1524424276191925, Anwendungsfall „Anzeigen-Leads erfassen und verwalten“), Ablauf nie, mit `leads_retrieval`, `pages_manage_ads`, `pages_read_engagement`, `pages_show_list`. Der Systemnutzer braucht auf der Seite die Aufgabe **„Leads“** (Unternehmenseinstellungen → Systemnutzer → Seite → Verwalten). Ohne sie liefert `/{form}/leads` stillschweigend `data: []`, obwohl `leads_count` > 0 ist.
4. **Feldnamen folgen der Formularsprache:** das deutsche Formular liefert `e-mail-adresse`, `vollständiger_name`, `telefonnummer` (nicht `email`/`full_name`/`phone_number`). `zuZeile` und `KONTAKT_FELDER` kennen beide; zusätzlich Teilwort-Suche (`mail`, `telefon`, `name`).
5. Testanfragen aus dem Lead-Ads-Testtool (developers.facebook.com/tools/lead-ads-testing) tragen Platzhalter („<test lead: dummy data for …>“, `test@meta.com`). Vor dem Einschalten der Abholung auf Prod löschen, sonst gehen Bestätigung und Team-Mail raus.
6. Reihenfolge auf Prod: Migrationen per `scripts/apply-migrations.sh ycdwtrklpoqprabtwahi` (Tabelle, Cron, Vault-RPC), Vault-Einträge `meta_page_id` / `meta_page_token` per `vault.create_secret` (Management-API, Wert nie im Log), Merge, Prüfaufruf `curl -X POST -H "Authorization: Bearer <service_role>" https://kostenrechner.primundus.de/api/cron/meta-leads` ⇒ `{"configured":true,"forms":1,…}`. Staging hat keine Meta-Env ⇒ `{"configured":false}`.

### Kontaktdaten im Kostenrechner vorausfüllen (Registry #172, seit 28.11.2026)

Der Knopf der Bestätigungsmail trägt `#fb=<rechner_token>` (Fragment, nicht Parameter:
der Schlüssel geht nicht an Server, Protokolle oder Analyse-Dienste). Jeder neue Lead
bekommt beim Einfügen einen Schlüssel (24 Zufallsbytes, base64url, `neuerRechnerToken`
in `lib/meta-leads.ts`). Der Rechner (`MultiStepForm.tsx`) liest ihn beim Laden
(`tokenAusHash`, `lib/fb-kontakt.ts`), nimmt ihn sofort aus der Adresse
(`history.replaceState`, die UTM-Werte bleiben), merkt ihn in sessionStorage `_prim_fb`
und holt über `POST /api/fb-kontakt` Name, E-Mail und Telefon (nur Leads ≤ 30 Tage,
Service-Key, `no-store`). Gefüllt werden nur leere Felder; über den Feldern steht dann
„Ihre Kontaktdaten haben wir aus Ihrer Facebook-Anfrage übernommen …“ (Instagram
entsprechend, Wortlaut von Martin am 28.11.2026 freigegeben). Beim Absenden schickt der
Rechner `fbToken` mit; `/api/angebot-anfordern` setzt in `fb_leads` einmalig `lead_id` +
`rechner_at` und schreibt das Ereignis `facebook_formular_rechner` (best-effort, der Lead
entsteht auch bei Fehler). So lässt sich zählen, welche Formular-Leads bis zum Profil kommen.

| | |
|---|---|
| Migration | `supabase/migrations/20261128090000_fb_leads_rechner_token.sql` (`rechner_token` eindeutig, `lead_id` → leads, `rechner_at`; nur nullable) |
| Route | `project 3/app/api/fb-kontakt/route.ts` |
| Hilfen + Wortlaut | `project 3/lib/fb-kontakt.ts` |
| Test | `src/__tests__/fbKontakt.test.ts`, `src/__tests__/metaLeads.test.ts` |

Reihenfolge beim Ausrollen: Migration ZUERST (sonst scheitert das Einfügen neuer Leads an
der fehlenden Spalte `rechner_token`), dann Merge.

## Rückmeldung an Meta: Kostenrechner und Profil (Registry #202, seit 14.12.2026)

Martin 12./13.12.2026: Meta soll wie Google lernen, welche Leute bis zum
Kostenrechner und zum gespeicherten Patientenprofil kommen („Nur Lead, dann
Kostenrechner und dann Profil ausgefüllt. Das reicht.“). Buchungen gehen NICHT an
Meta. Die Edge Function `meta-conversions` läuft alle 30 Minuten (xx:07 und xx:37,
pg_cron, nur Prod) und meldet über die Conversions API an den Datensatz
`2358395084910089` — jedes Ereignis einzeln, jedes nur einmal
(`meta_conversion_uploads`). An Kampagnen, Budgets und Gebotszielen ändert sie
nichts: Meta bekommt nur zusätzliche Signale, die Lernphase bleibt unberührt.

**1. Formular-Leads (Sofortformular) — „Conversion Leads“.** Je Kontakt aus
`fb_leads` drei Stufen, jede als CRM-Ereignis mit NUR der Lead-ID von Meta
(`user_data.lead_id`, `action_source: system_generated`,
`custom_data.event_source: crm`, `lead_event_source: Primundus Kostenrechner`):

| Stufe (`event_name`) | Zeitpunkt |
|---|---|
| `Formular-Lead` | Eingang des Formulars (`created_time`) |
| `Kostenrechner ausgefuellt` | Anfrage derselben Person: fester Link `fb_leads.lead_id` (Knopf der Bestätigungsmail, ab dem Klick `rechner_at`), sonst gleiche E-Mail, sonst gleiche Telefonnummer (letzte 9 Ziffern) — erste echte Anfrage NACH dem Formular, höchstens 45 Tage später (gleiche Regel wie der Morgenbericht) |
| `Profil gespeichert` | erstes `patient_data_saved` dieser Anfrage |

Keine Personendaten: Meta kennt die Person schon aus dem eigenen Formular. Die
Lead-ID (bis 17 Stellen) wird als JSON-Zahl Ziffer für Ziffer geschrieben
(`eventsBody`), eine JS-Zahl würde sie runden.

**2. Klick-Leads (Anzeige → Kostenrechner) — Web-Ereignisse.** Mit
Marketing-Einwilligung liest der Rechner Metas eigene Cookies `_fbc`
(Anzeigenklick) und `_fbp` (Browser) und schickt sie mit der Anfrage
(`lib/meta-klick.ts`, `analytics.getAdParams`); die Route speichert sie mit dem
User-Agent in `leads.meta_fbc` / `meta_fbp` / `meta_ua` (eigenes best-effort
Update). Ohne Einwilligung gibt es die Cookies gar nicht (der Pixel lädt nicht) —
dann geht für diesen Lead nichts an Meta.

| Ereignis | Wann | `event_id` | Wert |
|---|---|---|---|
| `Lead` | Anfrage, nur bis 36 h danach | leadId = `eventID` des Pixels ⇒ Meta zählt einmal | 20 € |
| `CompleteRegistration` | erstes `patient_data_saved` (Kundenportal, kein Pixel dort) | `profil-<leadId>` | 90 € (wie Google) |

`user_data` = nur `fbc`, `fbp`, `client_user_agent` — keine E-Mail, kein Telefon,
kein Name, keine IP.

**Grenzen:** Meta nimmt Ereignisse nur bis 7 Tage zurück (wir: 6). Testanfragen
(`istTestAnfrage`) und Testkontakte aus dem Lead-Ads-Testtool gehen nie raus.
Vorläufige Fehler (Zugang abgelaufen, Rechte, Limit, Meta-Störung, Netz) bleiben
offen und laufen beim nächsten Mal; ein ungültiges Ereignis wird als
`permanent_failure` mit Meldung gemerkt.

| | |
|---|---|
| Function | `supabase/functions/meta-conversions/{index,capi}.ts` |
| Migration | `20261214120000_meta_profil_signal.sql` (Spalten, `meta_conversion_uploads`, RPC `get_meta_capi_secrets`, Cron nur Prod) |
| Zugang | Vault `meta_capi_token` (Zugriffsschlüssel der Conversions API für den Datensatz, Events Manager → Datensatz → Einstellungen → Conversions API) über RPC `get_meta_capi_secrets`, oder Env `META_CAPI_TOKEN`. Ohne Zugang: 200 `{skipped}` |
| Rechner | `project 3/lib/meta-klick.ts`, `lib/analytics.ts`, `app/api/angebot-anfordern/route.ts` |
| Tests | `supabase/functions/meta-conversions/_tests/capi.test.ts`, `src/__tests__/metaKlick.test.ts` |

Prüfen ohne Wirkung: `POST …/functions/v1/meta-conversions` mit
`{"dryRun": true}` (zählt nur, geht auch ohne Zugang) oder
`{"testEventCode": "TEST…"}` (Code aus Events Manager → „Ereignisse testen“;
erscheint nur dort, nichts wird gemerkt).

Ausrollen auf Prod: Migration (`scripts/apply-migrations.sh ycdwtrklpoqprabtwahi`),
Function (`supabase functions deploy meta-conversions --project-ref ycdwtrklpoqprabtwahi --yes`),
Zugang in den Vault, dann Merge (der Rechner speichert die Cookies erst ab Merge).
Damit Meta auf „Profil gespeichert“ optimieren kann, wählt man die Stufe im Events
Manager bzw. in der Kampagne — das ist eine Änderung am Werbekonto und braucht
Martins Freigabe.

## Offen

- **fbclid ohne Einwilligung:** Meta hängt an jeden Anzeigenklick `fbclid` an.
  Der Rechner speichert es nicht (`AD_PARAM_KEYS`); der Server-Weg nutzt nur
  `_fbc`/`_fbp`, also nur Besucher mit Marketing-Einwilligung. Mehr wäre eine
  eigene Datenschutzentscheidung (wie `oppref`/`openai-conversions`, Registry #64).
