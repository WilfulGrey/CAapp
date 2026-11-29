# Partnerprogramm im Kostenrechner (Registry #176)

Betriebsdoku. Der Bauplan mit Begründungen steht in [partnerprogramm-plan.md](partnerprogramm-plan.md);
dieses Dokument beschreibt, was gebaut ist und wie man es betreibt.

Auftrag (Martin, 29.11.2026): Partner melden sich an, loggen sich ein, haben ihren Link, laden
Materialien, testen den Link, sehen, dass Anfragen eingehen und ihnen zugeordnet werden, und sehen den
Stand jeder Anfrage.

**Stand:** gebaut im Zweig `feat/partnerprogramm`, nicht gemergt. Alle sichtbaren Texte sind ENTWURF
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

Im Modus `live` nimmt die Anmeldung niemanden an, solange `BEDINGUNGEN_URL` in
`project 3/lib/partner-programm.ts` `null` ist (die Teilnahmebedingungen sind noch nicht veröffentlicht).

Zentrale Stellen für alles, was Martin noch entscheidet:
- `project 3/lib/partner-programm.ts`: `PROGRAMM_NAME`, `PRAEMIE_CENT` (30000), `FRIST_BUCHUNG_TAGE` (90),
  `BETREUUNG_TAGE` (28), `FRUEHERE_ANFRAGE_TAGE` (90), `PARTNER_CODE_SPEICHER` (`adresse`),
  `ZWISCHENSTUFEN_ZEIGEN` (true), `BEDINGUNGEN_URL` (null), `BEDINGUNGEN_VERSION`, Link-/Sitzungsdauer.
- `project 3/lib/partner-texte.ts`: ALLE sichtbaren Texte (Materialien B1–B5 1:1 aus texte-final.md Teil B,
  Oberfläche, Mails, Stände). `IST_ENTWURF = true` zeigt im Partnerbereich „Entwurf“.
  `DU_FASSUNG_FREIGEGEBEN = false` (T5).

## 2. Datenmodell

Migration `supabase/migrations/20261130090000_partnerprogramm.sql`, nur neue Tabellen, `leads` unverändert.
RLS an, KEINE Policies, `revoke all … from anon, authenticated` (Muster `fb_leads`). Zugriff nur über
Next-Routen mit `SUPABASE_SERVICE_ROLE_KEY` (`project 3/lib/partner-server.ts`).

| Tabelle | Inhalt |
|---|---|
| `partners` | `code` (erst bei Freischaltung, `^[A-HJKMNP-Z2-9]{6}$`), `status` wartet/aktiv/gesperrt, `name`, `email` (unique lower), `art` privatperson/firma/website/gruppe, `zustimmung` (Version, drei Texte, Zeitpunkt), `email_bestaetigt_am` (Double-Opt-in), `freigeschaltet_am`, `gesperrt_am`, `sperr_grund`, `notiz`, `sitzung_version`. **Keine** IBAN, Anschrift, Telefon, Steuer-ID. |
| `partner_login_tokens` | sha256 des Anmeldelinks, `zweck` anmeldung/login, 30 Min., einmal (`verwendet_am`). |
| `partner_clicks` | `partner_id`, `at`, `test`. **Keine** IP, kein User-Agent, kein Referrer. |
| `partner_referrals` | Zuordnung: `lead_id` unique (erster Partner gewinnt, `on delete set null`), `kennung` `E-XXXXX`, `quelle` link/team, `angefragt_am` (Fristbeginn), `praemie_moeglich` + `ausschluss_grund` (schon_bekannt/bestandskunde/selbst/team), `gebucht_manuell_am`, `vier_wochen_manuell_am`, `team_gespraech_am`, `notiz`, `benachrichtigt_am`. |
| `partner_payouts` | eine Prämie je Zuordnung (`referral_id` unique), `betrag_cent` zum Zeitpunkt der Freigabe, `status` freigegeben/ausgezahlt/storniert, `ausgezahlt_am`, `referenz`. Keine automatische Auszahlung. |

## 3. Ablauf für Partner

1. **Anmelden** auf `kostenrechner.primundus.de/partner`, Reiter „Partner werden“: Name bzw. Firma, E-Mail,
   Art, drei Pflicht-Häkchen (Bedingungen, kein ausgeschlossener Beruf, volljährig). Schutz: Origin,
   Honigtopf, Mindest-Ausfüllzeit 3 s, höchstens 5 Links je Stunde und Adresse. Die Antwort ist für neue,
   bekannte und gesperrte Adressen gleich. Neu ⇒ Zeile `wartet`, Anmeldelink, Team-Mail an
   info@primundus.de.
2. **Anmeldelink** `GET /api/partner/anmelden?token=…` zeigt nur einen Knopf (Mail-Scanner verbrauchen den
   Link so nicht), `POST` löst ihn ein, setzt `pm_partner` (httpOnly, SameSite=Lax, Secure in Prod,
   30 Tage) und leitet auf `/partner`. Ohne GTM, Referrer-Policy `same-origin`.
3. **Wartet:** „Ihre Anmeldung wird geprüft“. Kein Code, keine Materialien.
4. **Freischaltung im Admin** (Code wird gewürfelt) ⇒ Mail „Ihr Partnerzugang ist freigeschaltet“.
5. **Übersicht** `/partner`: Link `…/e/CODE` mit Kopierknopf, Code, QR-Code (PNG 1024 px,
   `/api/partner/qr`), „Link testen“, Zähler (Klicks, Test-Klicks, Anfragen, gebucht, Prämie fällig,
   ausgezahlt) und die Anfragen mit Tag, Kennung, Stand. **Nie** Namen, Orte oder Pflegeangaben.
6. **Materialien** `/partner/materialien`: B1–B5 mit eingesetztem Link/Code/Name und Kopierknopf, vier
   Regeln, Kennzeichnung je Kanal (Bedingungen 6.2), Werbe-Ideen, Grenzen, HTML-Baustein mit
   `rel="sponsored"`, Beschreibung von Primundus.
7. **Abmelden** `POST /api/partner/abmelden`.

Sperren im Admin erhöht `sitzung_version`: alle offenen Sitzungen sind sofort ungültig.

## 4. Kurzlink, Code im Rechner, Testmodus

- `GET /e/CODE`: aktiver Partner ⇒ Klick zählen (Vorschau-Abrufe von WhatsApp, Facebook, Telegram, Bots
  zählen nicht; der User-Agent wird nur geprüft) und `302` auf
  `/?start=1&p=CODE&utm_source=partner&utm_medium=empfehlung`. Unbekannt, gesperrt, Programm aus oder
  Fehler ⇒ `302` auf `/?start=1` ohne Zählung.
- Der Rechner merkt `p` in `AnalyticsProvider` (`partnerCodeMerken`, `project 3/lib/partner-code.ts`).
  Standard `PARTNER_CODE_SPEICHER = 'adresse'`: nur Arbeitsspeicher und Adresse, nichts auf dem Gerät
  (MultiStepForm ändert nur das Fragment, `?p=` bleibt). `tab` = zusätzlich sessionStorage `_prim_partner`.
  `p` steht NICHT in `AD_PARAM_KEYS`. Die Absendung schickt `partnerCode` mit.
- **Testmodus:** „Link testen“ ⇒ `GET /api/partner/test` (Test-Klick) ⇒ `/?start=1&p=CODE&ptest=1`. Der
  Rechner fragt `GET /api/partner/testmodus?c=CODE`; nur die Sitzung dieses Partners ergibt
  `{ test: true }`. Dann Hinweis „Testmodus: Ihr Partner-Code CODE wurde erkannt. Im Testmodus wird keine
  Anfrage angelegt.“ und die drei Absende-Wege tun nichts. Serverseitig sperrt `/api/angebot-anfordern`
  mit 409, bevor ein Lead entsteht. `ptest=1` allein sperrt nichts.

## 5. Zuordnung beim Absenden

In `project 3/app/api/angebot-anfordern/route.ts`, best-effort (ein Fehler lässt die Anfrage durch):
1. Testmodus-Sperre VOR `findOrCreateLead`.
2. `findOrCreateLead` unverändert.
3. `zuordnenNachAnfrage` (nur `PARTNER_PROGRAMM ≠ aus`, Partner `aktiv`): vorhandene Zuordnung ⇒ nichts
   (erster gewinnt). Neu-Prüfung `lib/partner-zuordnung.ts` über ALLE Leads der Adresse (ilike + exakte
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
   Neue Zuordnung ⇒ `lead_events` `partner_zugeordnet { kennung, code, quelle, praemie_moeglich, ausschluss_grund }`.
4. Team-Mail „Neuer Lead“: Zeile **„Empfohlen von“** unter „Kam über“ (`additionalData.partner`).
5. Partner-Mail „Neue Anfrage über Ihren Partner-Link“: nur Kennung und Tag, `benachrichtigt_am`.

Pria-Chat (`/api/pria/lead`) schickt keinen Code und bleibt unverändert.

## 6. Stand je Anfrage

Pure Funktion `partnerStufe` in `project 3/lib/partner-status.ts`. Echte Werte:
`lead_jobs.status` (geplant/gebucht/abgeschlossen/storniert; der Sync schreibt `storniert` nie),
`lead_jobs.pflegekraft`, `lead_application_acceptances.accepted_at`, `PROFIL_EREIGNISSE` aus `lib/wachstum.ts`.

- Betreute Tage = Vereinigung der Zeiträume `[anreise, min(abreise, heute))` aller Jobs `gebucht` oder
  `abgeschlossen` mit Pflegekraft (Wechsel zählt einmal, Pausen werden addiert).
- `gebucht_am` = frühestes von Annahme, `created_at` eines gebuchten Jobs, `gebucht_manuell_am`.

| Stufe (intern) | Bedingung | Partner sieht |
|---|---|---|
| ausgezahlt | Prämie `ausgezahlt` | „Ausgezahlt“ |
| keine_praemie | `praemie_moeglich = false` (schlägt alles außer Auszahlung) | bekannt/Bestandskunde: „Keine Prämie: Diese Anfrage war uns bereits bekannt.“ (gleicher Satz); selbst/team: „… zählt nach den Teilnahmebedingungen nicht.“ |
| praemie_faellig | Prämie `freigegeben` (nur durch das Team) | „Prämie fällig“ |
| keine_praemie | Buchung nach Tag 90 bzw. keine Buchung bis Tag 90 | „Keine Prämie: nicht innerhalb von 90 Tagen gebucht.“ |
| vier_wochen | Tage ≥ 28 oder `vier_wochen_manuell_am` | „Gebucht (Prämie nach 4 Wochen Betreuung)“, bis das Team freigibt |
| keine_praemie | gebucht, alle Jobs beendet, < 28 Tage, kein offener/geplanter Job | „Keine Prämie: Betreuung vor dem 28. Tag beendet.“ |
| gebucht | Buchungssignal in der Frist | „Gebucht (Prämie nach 4 Wochen Betreuung)“ |
| in_beratung | ein `PROFIL_EREIGNIS` | „In Beratung“ |
| eingegangen | sonst | „Eingegangen“ |

`ZWISCHENSTUFEN_ZEIGEN = false` (Rechtsfrage A6) ⇒ Partner sieht nur Eingegangen, Prämie fällig,
Ausgezahlt, Keine Prämie (ohne „vor dem 28. Tag beendet“), der Zähler „gebucht“ entfällt.

## 7. Admin („Mehr“ → „Partner“)

`app/admin/partner/page.tsx`, Routen `/api/admin/partner/*` (Middleware + Cookie-Prüfung in der Route
ohne Ersatzpasswort, Service-Key):

| Route | Aktion |
|---|---|
| `GET /api/admin/partner` | Liste mit Zählern, offenen Freigaben, Modus, Prämie |
| `PATCH /api/admin/partner/[id]` | `freischalten` (nur `wartet`; Code + Mail), `sperren` (Grund), `entsperren`, `notiz` |
| `GET /api/admin/partner/[id]/zuordnungen` | Anfragen mit interner Stufe, Tagen, Quellen, Prämie, Lead-Link |
| `POST /api/admin/partner/zuordnungen` | Zuordnung von Hand: Lead-ID oder E-Mail, Code, Datum des Gesprächs; gleiche Neu-Prüfung, `quelle = team`, Fristbeginn = Anlage der Anfrage |
| `PATCH /api/admin/partner/zuordnungen/[id]` | `gebucht` (Datum), `vier_wochen` (Datum; nur mit Buchungssignal), `keine_praemie` (Grund, Notiz), `ausschluss_aufheben`, `praemie_freigeben` (nur Stufe vier_wochen, `bestaetigt: true` aus dem Dialog mit drei Prüfpunkten; Mail „Prämie fällig“), `praemie_stornieren`, `ausgezahlt` (Datum, Referenz; überweist nichts), `zuruecksetzen`, `notiz` |

Vor jeder Freigabe prüft ein Mensch: Haushalt neu (auch Telefon/Adresse), Rechnungen der 28 Tage bezahlt,
Buchung in mamamia bestätigt. CAapp kennt nicht alle Buchungen und spiegelt Stornos nicht.

## 8. Mails

Vorlagen `project 3/lib/partner-mails.ts` (Rahmen `getEmailLayout`), Wortlaut `lib/partner-texte.ts`,
Versand nur über `sendePartnerMail()` (`lib/partner-server.ts`): Modus aus/test/live, immer
`skipBcc: true` (das Standard-BCC würde Anmeldelinks ins geteilte Postfach kopieren). Keine Vorlage
bekommt einen Lead übergeben.

| Mail | Auslöser |
|---|---|
| Anmeldelink | Anmeldung, Login |
| Team: Neue Partner-Anmeldung | Anmeldung (an info@primundus.de; Modus test ⇒ Testadresse) |
| Freigeschaltet | Admin |
| Neue Anfrage über Ihren Partner-Link | Zuordnung (nur Kennung und Tag) |
| Ihre Prämie ist fällig | Admin-Freigabe |

## 9. Tests

Root-vitest (`npx vitest run`): `partnerCode`, `partnerStatus`, `partnerZuordnung`, `partnerSitzung`,
`partnerMails`, `partnerTexte`, `partnerTeamMail` (pure Module), dazu mit echten Handlern und der
Speicher-Attrappe `test/fixtures/partnerFakeDb.ts`: `partnerRouten` (Zugriffsschutz aller
`/api/partner`-Routen und `/e`), `angebotAnfordernPartner` (Testmodus-Sperre, Zuordnung, Fehler lässt
die Anfrage durch), `partnerAdmin` (Admin-Routen). Kein Deno-Test (keine Edge Function).

## 10. Go-live (nach Martins Okay)

1. Vor dem Merge: `scripts/apply-migrations.sh ycdwtrklpoqprabtwahi --dry-run`, prüfen, dann ohne
   `--dry-run` (nur neue Tabellen ⇒ rückwärtskompatibel).
2. Vor dem Merge: Render-Env Prod `PARTNER_SESSION_SECRET` (32 Zufallsbytes), `PARTNER_PROGRAMM` nicht
   setzen oder `aus`. Staging: `PARTNER_PROGRAMM=test`, eigenes Geheimnis, `PARTNER_MAILS_TEST_AN`.
   Bulk-PUT der Render-API ersetzt alle Variablen: GET → ergänzen → PUT.
3. Merge ⇒ Prod mit Programm aus. Nur lesender Smoke: `/partner` 404, `/e/ABCDEF` 302 auf `/?start=1`.
4. Staging-Abnahme mit Martin.
5. `PARTNER_PROGRAMM=live` erst nach Freigabe der Texte (OpenAI, Martin), der Bedingungen (Anwalt, A1–A11)
   und der Datenschutzerklärung; `BEDINGUNGEN_URL` setzen, `IST_ENTWURF = false`.

## 11. Offene Fragen

Siehe [partnerprogramm-plan.md](partnerprogramm-plan.md) §16 (A6 Zwischenstufen, E14/A5 Tab-Speicher,
Ort und Version der Bedingungen, Prämie netto/brutto, `?p=` auf primundus.de, Absender E2, Prüfdauer T4,
Programmname) und die Frage, ob die Team-Mail „Neuer Lead“ bei Tests auf Staging an info@primundus.de
gehen darf.
