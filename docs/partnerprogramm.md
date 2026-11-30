# Partnerprogramm im Kostenrechner (Registry #176)

Betriebsdoku. Der Bauplan mit Begründungen steht in [partnerprogramm-plan.md](partnerprogramm-plan.md);
dieses Dokument beschreibt, was gebaut ist und wie man es betreibt.

Auftrag (Martin, 29.11.2026): Partner melden sich an, loggen sich ein, haben ihren Link, laden
Materialien, testen den Link, sehen, dass Anfragen eingehen und ihnen zugeordnet werden, und sehen den
Stand jeder Anfrage.

**Stand:** gebaut im Zweig `feat/partnerprogramm`, nicht gemergt; Nachbesserung nach dem Review vom
30.11.2026 (Code, Sicherheit, Datenschutz) eingearbeitet. Alle sichtbaren Texte sind ENTWURF
(OpenAI-Check und Martins Freigabe offen, Bedingungen beim Anwalt). Deshalb steht der Hauptschalter in
Prod auf `aus`.

---

## 1. Hauptschalter und Umgebung

| Render-Variable (Kostenrechner) | Werte | Wirkung |
|---|---|---|
| `PARTNER_PROGRAMM` | `aus` (Standard, auch leer/unbekannt) · `test` · `live` | `aus`: `/partner` 404, `/api/partner/*` 404, `/e/CODE` leitet ohne Zählung auf `/?start=1`, keine Zuordnung, keine Mails. Admin-Seite sichtbar mit Hinweis. `test`: alles an, JEDE Partner-Mail (auch die Team-Mail „Neue Partner-Anmeldung“) geht an `PARTNER_MAILS_TEST_AN` mit Betreff `[TEST → echte@adresse] …`. `live`: echte Mails. |
| `PARTNER_SESSION_SECRET` | ≥ 32 Zeichen, Geheimnis, je Umgebung eigenes | HMAC des Cookies `pm_partner`. **Kein Ersatzwert**: fehlt es, zeigt `/partner` „Anmeldung derzeit nicht möglich“, die APIs antworten 503. |
| `PARTNER_MAILS_TEST_AN` | eine Adresse | Nur Modus `test`. Fehlt sie, geht keine Mail raus; der Grund steht im Log und (nur im Modus `test`) in der Antwort `testHinweis`. |
| `NEXT_PUBLIC_SITE_URL` | vorhanden | Basis aller Partner-Links und Mail-Links. Ohne sie wirft der Server (kein Ersatz auf Prod). |
| `PARTNER_TURNSTILE_SITE_KEY` | optional, öffentlicher Site-Key | Gesetzt ⇒ Cloudflare Turnstile im Formular „Partner werden“, das Token ist Pflicht und wird mit `TURNSTILE_SECRET_KEY` geprüft (wie `/api/bewertungen`; fehlt das Geheimnis, ist die Anmeldung zu: 503). Der Widget-Schlüssel muss den Host des Kostenrechners erlauben. Nicht gesetzt ⇒ kein Widget, kein Skript von Cloudflare. |

Im Modus `live` nimmt die Anmeldung niemanden an, solange `BEDINGUNGEN_URL` in
`project 3/lib/partner-programm.ts` `null` ist (die Teilnahmebedingungen sind noch nicht veröffentlicht).

Zentrale Stellen für alles, was Martin noch entscheidet:
- `project 3/lib/partner-programm.ts`: `PROGRAMM_NAME`, `PRAEMIE_CENT` (30000), `FRIST_BUCHUNG_TAGE` (90),
  `BETREUUNG_TAGE` (28), `FRUEHERE_ANFRAGE_TAGE` (90), `PARTNER_CODE_SPEICHER` (`adresse`),
  `ZWISCHENSTUFEN_ZEIGEN` (**false** bis A6), `MAIL_JE_ANFRAGE` (**false** bis A6),
  `BEDINGUNGEN_URL` (null), `BEDINGUNGEN_VERSION` (`entwurf-2026-11-29-fassung-2-haekchen-4`),
  Link-/Sitzungsdauer, Grenzen (`ANMELDUNGEN_JE_STUNDE_IP` 5, `LOGIN_LINKS_JE_STUNDE_IP` 10,
  `NEUE_ANMELDUNGEN_JE_STUNDE` 30, `KLICK_SPERRE_MS` 60 s, `KLICKS_JE_STUNDE_MAX` 200, `PROBE_JE_TAG` 10),
  Löschfristen (`UNBESTAETIGT_LOESCHEN_TAGE` 7, `TOKEN_LOESCHEN_TAGE` 1).
- `project 3/lib/partner-texte.ts`: ALLE sichtbaren Texte (Materialien B1–B5 1:1 aus texte-final.md Teil B,
  Oberfläche, Mails, Stände). `IST_ENTWURF = true` zeigt im Partnerbereich „Entwurf“.
  `DU_FASSUNG_FREIGEGEBEN = false` (T5).

## 2. Datenmodell

Migration `supabase/migrations/20261130090000_partnerprogramm.sql`, nur neue Tabellen, `leads` unverändert.
RLS an, KEINE Policies, `revoke all … from anon, authenticated` (Muster `fb_leads`). Zugriff nur über
Next-Routen mit `SUPABASE_SERVICE_ROLE_KEY` (`project 3/lib/partner-server.ts`).

| Tabelle | Inhalt |
|---|---|
| `partners` | `code` (erst bei Freischaltung, `^[A-HJKMNP-Z2-9]{6}$`), `status` wartet/aktiv/gesperrt, `name`, `email` (unique lower), `art` privatperson/firma/website/gruppe, `zustimmung` (`{ version, texte: [„Ich akzeptiere die Teilnahmebedingungen“], at }`; Zeilen bis `…-haekchen-3` zusätzlich mit `ausschluss` und vier Texten), `email_bestaetigt_am` (Double-Opt-in), `freigeschaltet_am`, `gesperrt_am`, `sperr_grund`, `notiz`, `sitzung_version`. **Keine** IBAN, Anschrift, Telefon, Steuer-ID. |
| `partner_login_tokens` | sha256 des Anmeldelinks, `zweck` anmeldung/login, 30 Min., einmal (`verwendet_am`). |
| `partner_clicks` | `partner_id`, `at`, `test`. **Keine** IP, kein User-Agent, kein Referrer. |
| `partner_referrals` | Zuordnung: `lead_id` unique (erster Partner gewinnt, `on delete set null`; dazu familienweit, §5), `kennung` `E-XXXXX`, `quelle` link/team, `test` (Probe-Anfrage, Migration `20261130100000_partnerprogramm_probe.sql`: dann `lead_id` null, `praemie_moeglich` false, `ausschluss_grund` `test`, CHECK `partner_referrals_test_passt`), `angefragt_am` (Fristbeginn), `praemie_moeglich` + `ausschluss_grund` (schon_bekannt/bestandskunde/selbst/team/test), `gebucht_manuell_am`, `vier_wochen_manuell_am`, `team_gespraech_am`, `notiz`, `benachrichtigt_am`. |
| `partner_payouts` | eine Prämie je Zuordnung (`referral_id` unique), `betrag_cent` zum Zeitpunkt der Freigabe, `status` freigegeben/ausgezahlt/storniert, `ausgezahlt_am`, `referenz`. Keine automatische Auszahlung. Trigger `partner_payouts_nicht_fuer_probe`: nie für eine Probe-Anfrage. |

**Löschfristen** (`aufraeumen` in `lib/partner-server.ts`, bei jeder Anmeldung): unbestätigte Anmeldungen
(`wartet`, `email_bestaetigt_am` leer) nach 7 Tagen, abgelaufene Anmeldelinks 1 Tag nach Ablauf.
Gesperrte Partner und Zuordnungen bleiben (Nachweis, Abrechnung nach Bedingungen 14.4); eine Frist dafür
und für Löschanfragen nach Art. 17 entscheidet Martin (bis dahin von Hand in der Datenbank).

## 3. Ablauf für Partner

1. **Anmelden** auf `kostenrechner.primundus.de/partner`, Reiter „Partner werden“: Name bzw. Firma, E-Mail,
   Art und EIN Pflicht-Häkchen „Ich akzeptiere die Teilnahmebedingungen“ (das Wort verlinkt auf
   `BEDINGUNGEN_URL`; solange null, steht „Die Teilnahmebedingungen werden noch veröffentlicht.“ darunter).
   Die ausgeschlossenen Gruppen (Bedingungen 3.1, 3.3, 3.6) und die Volljährigkeit (2.1) stehen nur in den
   Bedingungen, nicht in der Anmeldung (Martin 30.11.); Felder `beruf`/`kunde`/`volljaehrig` alter
   Formulare ignoriert der Server. Unter dem Knopf ein Satz mit Link zur Datenschutzerklärung; Fußzeile mit Impressum und
   Datenschutz. Schutz: Origin, Honigtopf, Mindest-Ausfüllzeit 3 s ab einem vom Server signierten Stempel
   (`formularStempel`, HMAC mit `PARTNER_SESSION_SECRET`; eine Zahl aus dem Body zählt nicht), höchstens 5
   Anmeldungen je Absender und Stunde (gehashte IP nur im Arbeitsspeicher, `lib/partner-limit.ts`),
   höchstens 30 neue Zeilen je Stunde insgesamt (darüber 503), höchstens 5 Links je Stunde und Adresse,
   optional Turnstile. Die Antwort ist für neue, bekannte und gesperrte Adressen gleich. Neu ⇒ Zeile
   `wartet` und ein Anmeldelink **ohne Namen in der Anrede** („Guten Tag,“), solange die Adresse nicht
   bestätigt ist.
2. **Anmeldelink** `GET /api/partner/anmelden?token=…` zeigt nur einen Knopf (Mail-Scanner verbrauchen den
   Link so nicht), `POST` löst ihn ein, setzt `pm_partner` (httpOnly, SameSite=Lax, Secure in Prod,
   30 Tage) und leitet auf `/partner`. Ohne GTM, Referrer-Policy `same-origin`. Beim **ersten** Einlösen
   wird die Adresse bestätigt und **erst dann** geht die Team-Mail „Neue Partner-Anmeldung“ an
   info@primundus.de (einmal, auch bei zwei Klicks gleichzeitig).
3. **Wartet:** „Ihre Anmeldung wird geprüft“. Kein Code, keine Materialien.
4. **Freischaltung im Admin** (nur mit bestätigter Adresse, sonst 409; Code wird gewürfelt) ⇒ Mail „Ihr
   Partnerzugang ist freigeschaltet“.
5. **Übersicht** `/partner`: Link `…/e/CODE` mit Kopierknopf, Code, QR-Code (PNG 1024 px,
   `/api/partner/qr`), „Link testen“, Zähler (Klicks, Test-Klicks, Anfragen, Test-Anfragen, gebucht nur mit
   Zwischenstufen, Prämie fällig, ausgezahlt; Klicks per Zählabfrage) und die Anfragen mit Tag, Kennung,
   Stand. **Nie** Namen, Orte oder Pflegeangaben.
6. **Materialien** `/partner/materialien`: B1–B5 mit eingesetztem Link/Code/Name und Kopierknopf, vier
   Regeln, Kennzeichnung je Kanal (Bedingungen 6.2), Werbe-Ideen, Grenzen (mit Bedingungen 7.2: Preise,
   Bewertungen, Auszeichnungen, Garantien nur im Wortlaut, nie „vermittelt“), HTML-Baustein mit
   `rel="sponsored"`, Beschreibung von Primundus (beginnt mit „Werbung“ und dem Vergütungssatz, der
   Kopierknopf kopiert ihn mit). In B5 „Was kostet das?“ steht der Vergütungssatz vor dem Link.
7. **Abmelden** `POST /api/partner/abmelden`.

Sperren im Admin erhöht `sitzung_version`: alle offenen Sitzungen sind sofort ungültig.

## 4. Kurzlink, Code im Rechner, Testmodus

- `GET /e/CODE`: aktiver Partner ⇒ Klick zählen (Vorschau-Abrufe von WhatsApp, Facebook, Telegram, Bots
  zählen nicht; der User-Agent wird nur geprüft) und `302` auf `/?start=1&p=CODE` — **ohne utm**:
  `lib/analytics.ts` legt utm-Werte vor jeder Einwilligung im Tab-Speicher ab, der Partnerweg legt nichts
  auf dem Gerät ab (A5). Partner-Anfragen zählt `partner_referrals`. Grenzen: derselbe Absender zählt je
  Code einmal pro Minute (gehashte IP nur im Arbeitsspeicher), höchstens 200 echte Klicks je Code und
  Stunde; darüber wird nicht gezählt, die Weiterleitung bleibt. Ruft der angemeldete Partner seinen
  eigenen Link auf (Cookie passt), zählt der Klick als Test. Unbekannt, gesperrt, Programm aus oder
  Fehler ⇒ `302` auf `/?start=1` ohne Zählung. Ob ein Code gültig ist, verrät die Weiterleitung (muss sie,
  weil sie den Code trägt); das Raten eines Codes aus 887 Mio. lohnt nicht.
- Der Rechner merkt `p` in `AnalyticsProvider` (`partnerCodeMerken`, `project 3/lib/partner-code.ts`).
  Standard `PARTNER_CODE_SPEICHER = 'adresse'`: nur Arbeitsspeicher und Adresse, nichts auf dem Gerät
  (MultiStepForm ändert nur das Fragment, `?p=` bleibt). `tab` = zusätzlich sessionStorage `_prim_partner`.
  `p` steht NICHT in `AD_PARAM_KEYS`. Die Absendung schickt `partnerCode` mit.
- **Testmodus:** „Link testen“ ⇒ `GET /api/partner/test` (Test-Klick) ⇒ `/?start=1&p=CODE&ptest=1`. Der
  Rechner fragt `GET /api/partner/testmodus?c=CODE`; nur die Sitzung dieses Partners ergibt
  `{ test: true }`. Dann Hinweis „Testmodus: Ihr Partner-Code CODE wurde erkannt. Im Testmodus geht keine
  Anfrage an Primundus …“. Die drei Absende-Wege rufen dann NICHT `/api/angebot-anfordern`, sondern
  `POST /api/partner/probe` (Sitzung + Origin + Code = Code der Sitzung, höchstens 10 je Tag): eine
  **Probe-Anfrage** nur in `partner_referrals` (`test = true`, kein Lead, keine Prämie, keine Kunden- oder
  Team-Mail; Name, E-Mail, Telefon gehen nicht mit). Der Hinweis zeigt dann „Test-Anfrage E-XXXXX
  angelegt“ mit Link zum Partnerbereich; dort steht sie mit „Test-Anfrage (zählt nicht)“. So prüft der
  Partner den ganzen Weg Link → Anfrage → Zuordnung → Liste (Martin 29.11.: „sehen, dass die Anfragen …
  reingehen und denen zugeordnet werden“). Zweite Sicherung: `/api/angebot-anfordern` antwortet 409 nur,
  wenn der Rechner `partnerTest: true` meldet UND das Cookie zum Code passt; das Cookie allein sperrt
  nichts (ein angemeldeter Partner kann mit einer Familie deren echte Anfrage über seinen Link
  ausfüllen). Bei 409 zeigt der Rechner den Testmodus-Hinweis statt des allgemeinen Fehlers. `ptest=1`
  allein sperrt nichts.

## 5. Zuordnung beim Absenden

In `project 3/app/api/angebot-anfordern/route.ts`, best-effort (ein Fehler lässt die Anfrage durch):
1. Testmodus-Sperre VOR `findOrCreateLead` (nur `partnerTest: true` + passendes Cookie, §4).
2. `findOrCreateLead` unverändert.
3. `zuordnenNachAnfrage` (nur `PARTNER_PROGRAMM ≠ aus`, Partner `aktiv`): vorhandene Zuordnung dieses Leads
   ⇒ nichts (erster gewinnt). **Familienweit:** hat ein ANDERER Lead derselben Adresse (exakt, ohne
   Groß/klein) eine Zuordnung, deren 90-Tage-Frist bei dieser Anfrage noch läuft, gilt diese (`vorhanden`,
   kein zweiter Partner) — `findOrCreateLead` legt für dieselbe Familie oft einen neuen Lead an (nach
   `nicht_interessiert`, unbekanntem Status, anderer Schreibweise der Adresse). Gleiches gilt für die
   Zuordnung von Hand. Neu-Prüfung `lib/partner-zuordnung.ts` über ALLE Leads der Adresse (ilike + exakte
   Nachprüfung):
   - `selbst`: Lead-Adresse = Partner-Adresse,
   - `bestandskunde` (jemals): Lead mit `vertrag_abgeschlossen` oder `betreuung_beauftragt`, eine Zeile in
     `lead_application_acceptances` oder ein `lead_jobs`-Eintrag gebucht/abgeschlossen MIT Pflegekraft,
   - `schon_bekannt` (90 Tage davor): anderer Lead der Adresse angelegt, frühere Anfrage-Ereignisse
     (`angebot_requested`, `…_duplicate`, `status_upgrade_to_angebot_requested`, `info_requested`) eines
     Leads der Adresse, bei `isNew = false` dieser Lead selbst angelegt, oder `fb_leads` derselben Adresse.
     Ereignisse dieser Absendung zählen nicht (Zeitpunkt vor `findOrCreateLead`, 5 s Toleranz).
   - Nicht geprüft: Haushalt, Telefon, direkt in mamamia angelegte Kunden ⇒ prüft das Team vor der Freigabe.
   Unbekannter/gesperrter Code ⇒ nur `lead_events` `partner_code_unbekannt { code }`.
   Neue Zuordnung ⇒ `lead_events` `partner_zugeordnet { kennung }` (nur die Kennung; Code, Quelle und Grund
   stehen allein in `partner_referrals`).
4. Team-Mail „Neuer Lead“: Zeile **„Empfohlen von: Partner CODE · Anfrage E-XXXXX“** unter „Kam über“
   (`additionalData.partner`), **ohne Namen** des Partners (die Mail geht ohne `skipBcc` und kann per
   Standard-BCC auch bei info@mamamia.app landen; der Name steht nur im Admin).
5. Partner-Mail „Neue Anfrage über Ihren Partner-Link“ (nur Kennung und Tag, `benachrichtigt_am`) nur bei
   `MAIL_JE_ANFRAGE` — **Standard aus** bis A6 (Zeitpunkt und Zusammenhang machen die Familie erkennbar;
   Bedingungen 12.1 sieht eine Monatsübersicht vor) — und nie bei `praemie_moeglich = false`. Eine
   Sammel- bzw. Monatsmail ist nicht gebaut.

Pria-Chat (`/api/pria/lead`) schickt keinen Code und bleibt unverändert.

## 6. Stand je Anfrage

Pure Funktion `partnerStufe` in `project 3/lib/partner-status.ts`. Echte Werte:
`lead_jobs.status` (geplant/gebucht/abgeschlossen/storniert; der Sync schreibt `storniert` nie),
`lead_jobs.pflegekraft`, `lead_application_acceptances.accepted_at`, `lead_events`
`application_accepted_internal` (Annahme im Portal bzw. Buchung im SA-Portal, gemeldet vom
Annahme-Detektor), `PROFIL_EREIGNISSE` aus `lib/wachstum.ts`. Signale kommen vom zugeordneten Lead UND von
weiteren Leads derselben Adresse, die in der 90-Tage-Frist entstanden sind und keine eigene Zuordnung haben
(nur solange es um die Prämie geht); der Admin zeigt sie als „weitere Anfragen dieser Adresse“. Alles, was
mehr als 1.000 Zeilen werden kann, wird seitenweise gelesen (`alleSeiten`, PostgREST kappt still).

- Betreute Tage = Vereinigung der Zeiträume `[anreise, min(abreise, heute))` aller Jobs `gebucht` oder
  `abgeschlossen` mit Pflegekraft (Wechsel zählt einmal, Pausen werden addiert).
- `gebucht_am` = frühester ECHTER Zeitpunkt: Annahme (`accepted_at`), Meldung der Annahme
  (`application_accepted_internal.created_at`, nie vor der Buchung), `gebucht_manuell_am`. **Nie**
  `lead_jobs.created_at`: die Spiegelzeile entsteht schon als `geplant` (Beginn der Suche), das Upsert
  ändert `created_at` nie; damit wäre eine Buchung an Tag 104 als „in der Frist“ durchgegangen.
- Kennt CAapp die Buchung nur aus `lead_jobs`, ist das Datum unbekannt (`buchungsdatumFehlt`): Stufe
  `gebucht`, nie `vier_wochen`, nie „nicht gebucht“; der Admin zeigt „Vertragsdatum unbekannt“ und das Team
  trägt das Datum aus mamamia als „gebucht“ ein. (Ein Spiegel von `final_confirmation.created_at` in
  `lead_jobs` wäre genauer, ändert aber die gemeinsame Sync-Strecke zweier Edge Functions; nicht in diesem
  Zweig, siehe §11.)

| Stufe (intern) | Bedingung | Partner sieht |
|---|---|---|
| ausgezahlt | Prämie `ausgezahlt` | „Ausgezahlt“ |
| keine_praemie | `praemie_moeglich = false` (schlägt alles außer Auszahlung) | bekannt/Bestandskunde: „Keine Prämie: Diese Anfrage war uns bereits bekannt.“ (gleicher Satz); selbst/team: „… zählt nach den Teilnahmebedingungen nicht.“ |
| praemie_faellig | Prämie `freigegeben` (nur durch das Team) | „Prämie fällig“ |
| keine_praemie | Buchung nach Tag 90 bzw. keine Buchung bis Tag 90 | „Keine Prämie: nicht innerhalb von 90 Tagen gebucht.“ |
| vier_wochen | Tage ≥ 28 oder `vier_wochen_manuell_am` | „Gebucht (Prämie nach 4 Wochen Betreuung)“, bis das Team freigibt |
| keine_praemie | gebucht, alle Jobs beendet, < 28 Tage, kein offener/geplanter Job (auch ohne bekanntes Datum) | „Keine Prämie: Betreuung vor dem 28. Tag beendet.“ |
| gebucht | echtes Buchungsdatum in der Frist, oder Buchung nur aus `lead_jobs` (Datum fehlt) | „Gebucht“ |
| in_beratung | ein `PROFIL_EREIGNIS` | „In Beratung“ |
| eingegangen | sonst | „Eingegangen“ |
| (Probe) | `test = true` | „Test-Anfrage (zählt nicht)“ |

Die Spalte „Partner sieht“ gilt nur mit `ZWISCHENSTUFEN_ZEIGEN = true`. **Standard ist `false`**
(Rechtsfrage A6: schon „Gebucht“ verrät bei einer einzelnen Empfehlung, dass eine bekannte Person betreut
wird; die Familie erfährt im Rechner nicht, dass ein Partner den Stand sieht). Dann sieht der Partner:
Eingegangen, Prämie fällig, Ausgezahlt; „Keine Prämie“ erst **nach Ablauf der 90-Tage-Frist** (sonst
könnte ein Partner mit einer fremden Adresse sofort abfragen, ob sie bekannt ist, oder am Zeitpunkt
ablesen, dass eine Betreuung früh endete), Ausnahme Selbstempfehlung (sofort). Nach der Frist: bekannt/
Bestandskunde „… bereits bekannt“, Team „… zählt nach den Teilnahmebedingungen nicht“, nicht gebucht und
vor dem 28. Tag beendet bekommen denselben Satz „Keine Prämie: Innerhalb von 90 Tagen kam keine Betreuung
von 4 Wochen zustande.“ Der Zähler „gebucht“ entfällt. Zurück auf `true` erst mit Rechtsgrundlage (A6),
Hinweis bzw. Einwilligung im Rechner bei Anfragen mit Partner-Code und passender Datenschutzerklärung und
Bedingungen 12.3.

## 7. Admin („Mehr“ → „Partner“)

`app/admin/partner/page.tsx`, Routen `/api/admin/partner/*` (Middleware + Cookie-Prüfung in der Route
ohne Ersatzpasswort, Service-Key):

| Route | Aktion |
|---|---|
| `GET /api/admin/partner` | Liste mit Zählern, offenen Freigaben, Modus, Prämie |
| `PATCH /api/admin/partner/[id]` | `freischalten` (nur `wartet` UND bestätigte Adresse, sonst 409; Code + Mail), `sperren` (Grund), `entsperren`, `notiz` |
| `GET /api/admin/partner/[id]/zuordnungen` | Anfragen mit interner Stufe, Tagen, Quellen, `buchungsdatumFehlt`, Prämie, Lead-Link, weitere Leads derselben Adresse; Probe-Anfragen mit `test` |
| `POST /api/admin/partner/zuordnungen` | Zuordnung von Hand: Lead-ID oder E-Mail, Code, **Datum des Gesprächs (Pflicht, Bedingungen 11.2)**; gleiche Neu-Prüfung, familienweit „erster gewinnt“, `quelle = team`, Fristbeginn = Anlage der Anfrage |
| `PATCH /api/admin/partner/zuordnungen/[id]` | `gebucht` (Vertragsdatum aus mamamia), `vier_wochen` (Datum; nur mit Buchungsdatum), `keine_praemie` (Grund, Notiz), `ausschluss_aufheben`, `praemie_freigeben` (nur Stufe vier_wochen, `bestaetigt: true` aus dem Dialog mit fünf Prüfpunkten; Mail „Prämie fällig“), `praemie_stornieren`, `ausgezahlt` (Datum, Referenz; überweist nichts), `zuruecksetzen`, `notiz`. Probe-Anfragen: nur `notiz` (sonst 409). |

Vor jeder Freigabe prüft ein Mensch (`FREIGABE_PRUEFPUNKTE`): Haushalt neu (auch Telefon, Name und
Einsatzadresse gegen ältere Anfragen — die Neu-Prüfung vergleicht nur E-Mail-Adressen, und in `leads` darf
der öffentliche Schlüssel heute Zeilen ändern), Vertrag innerhalb von 90 Tagen nach der Anfrage (Datum in
mamamia), Buchung und 28 Betreuungstage in mamamia bestätigt, Rechnungen der 28 Tage bezahlt, bei
Zuordnung von Hand Code im ersten Gespräch genannt. CAapp kennt nicht alle Buchungen und spiegelt Stornos
nicht.

## 8. Mails

Vorlagen `project 3/lib/partner-mails.ts` (Rahmen `getEmailLayout`), Wortlaut `lib/partner-texte.ts`,
Versand nur über `sendePartnerMail()` (`lib/partner-server.ts`): Modus aus/test/live, immer
`skipBcc: true` (das Standard-BCC würde Anmeldelinks ins geteilte Postfach kopieren). Keine Vorlage
bekommt einen Lead übergeben.

| Mail | Auslöser |
|---|---|
| Anmeldelink | Anmeldung, Login (Anrede mit Namen nur bei bestätigter Adresse) |
| Team: Neue Partner-Anmeldung | erste Bestätigung der Adresse (an info@primundus.de; Modus test ⇒ Testadresse) |
| Freigeschaltet | Admin |
| Neue Anfrage über Ihren Partner-Link | Zuordnung (nur Kennung und Tag), nur mit `MAIL_JE_ANFRAGE` (Standard aus) und möglicher Prämie; Probe-Anfragen nach derselben Regel |
| Ihre Prämie ist fällig | Admin-Freigabe |

## 9. Tests

Root-vitest (`npx vitest run`): `partnerCode`, `partnerStatus`, `partnerZuordnung`, `partnerSitzung`,
`partnerMails`, `partnerTexte`, `partnerTeamMail` (pure Module), dazu mit echten Handlern und der
Speicher-Attrappe `test/fixtures/partnerFakeDb.ts` (kann wie PostgREST bei `maxZeilen` kappen):
`partnerRouten` (Zugriffsschutz aller `/api/partner`-Routen und `/e`, Grenzen, Stempel, Double-Opt-in,
Aufräumen, Probe-Anfrage), `angebotAnfordernPartner` (Testmodus-Sperre nur mit `partnerTest`, Zuordnung
familienweit, Fehler lässt die Anfrage durch, Mail-Schalter), `partnerAdmin` (Admin-Routen, Buchungsdatum,
Probe, Seitenweise lesen). Kein Deno-Test (keine Edge Function).

## 10. Go-live (nach Martins Okay)

1. Vor dem Merge: `scripts/apply-migrations.sh ycdwtrklpoqprabtwahi --dry-run`, prüfen, dann ohne
   `--dry-run` (beide Migrationen: `20261130090000_partnerprogramm.sql` nur neue Tabellen,
   `20261130100000_partnerprogramm_probe.sql` neue Spalte mit DEFAULT + erweiterte CHECK-Regeln ⇒
   rückwärtskompatibel). Vorher per Katalogabfrage (nur lesen, `pg_policies`) klären, ob `lead_events` auf
   Prod für anon zu ist (Registry #107).
2. Vor dem Merge: Render-Env Prod `PARTNER_SESSION_SECRET` (32 Zufallsbytes), `PARTNER_PROGRAMM` nicht
   setzen oder `aus`. Staging: `PARTNER_PROGRAMM=test`, eigenes Geheimnis, `PARTNER_MAILS_TEST_AN`.
   Bulk-PUT der Render-API ersetzt alle Variablen: GET → ergänzen → PUT.
3. Merge ⇒ Prod mit Programm aus. Nur lesender Smoke: `/partner` 404, `/e/ABCDEF` 302 auf `/?start=1`.
4. Staging-Abnahme mit Martin.
5. `PARTNER_PROGRAMM=live` erst nach Freigabe der Texte (OpenAI, Martin), der Bedingungen (Anwalt, A1–A11)
   und der Datenschutzerklärung (Abschnitt für Partner nach Art. 13 DSGVO und der Hinweis für Familien,
   die über einen Link kommen); `BEDINGUNGEN_URL` setzen, `IST_ENTWURF = false`. Schon für den Modus
   `test` mit fremden Partnern (nicht nur Team-Adressen) braucht es den Partner-Abschnitt der
   Datenschutzerklärung; das Formular verlinkt bis dahin die allgemeine `/datenschutz`.

## 11. Offene Fragen

Siehe [partnerprogramm-plan.md](partnerprogramm-plan.md) §16 (A6 Zwischenstufen und Mail je Anfrage,
E4 Ausschlüsse 3.3, E14/A5 Tab-Speicher, Ort und Version der Bedingungen, Prämie netto/brutto, `?p=` auf
primundus.de, Absender E2, Prüfdauer T4, Programmname, Löschfrist gesperrter Partner) und die Frage, ob die
Team-Mail „Neuer Lead“ bei Tests auf Staging an info@primundus.de gehen darf.

Bewusst nicht in diesem Zweig:
- **Spiegel `final_confirmation.created_at` → `lead_jobs`** (genaues Buchungsdatum für Panel-Buchungen):
  ändert `_shared/leadJobsSync.ts` und damit `mamamia-proxy` und `detect-caregiver-events`, braucht eine
  Migration auf `lead_jobs` VOR dem Deploy beider Funktionen. Bis dahin: Meldung der Annahme bzw. Datum vom
  Team (§6).
- **Portal-Link in der Antwort von `/api/angebot-anfordern` bei bekannter Adresse** (vorbestehend: wer die
  Adresse einer Familie kennt, bekommt `token`/`portalUrl` ihres Leads, `isNew` verrät, ob die Adresse
  bekannt ist). Das Partnerprogramm verschärft es (Partner kennen Adressen und haben ein Geldmotiv). Eigener
  Auftrag mit Martins Freigabe.
- **RLS-Loch auf `leads`** (Prod, Migration `20261002110000` mit Martins Freigabe anwenden).
- **Monats- bzw. Sammelmail** an Partner (Bedingungen 12.1).
