# Partnerprogramm im Kostenrechner: Bauplan (Entwurf, 29.11.2026)

Stand: Branch `feat/partnerprogramm` (eigener Klon `CAapp-partner`), abgezweigt von
`origin/integration/mamamia-onboarding` @ `2f45d3aa` (Registry #175). **Umgesetzt** (Registry #176);
Betriebsdoku: [partnerprogramm.md](partnerprogramm.md). Abweichungen vom Plan stehen dort und in §17 unten.

Auftrag (Martin, 29.11.2026): „Sofort System, die gehen rein, können sich einloggen, haben
Affiliate-Links, können sich Sachen herunterladen, Ideen für Werbung, Beschreibung, Seite
verlinken, den Kostenrechner, dann sollen sie testen können, sehen, dass die Anfragen der Kunden
reingehen und denen zugeordnet werden. Status des Kunden sehen.“

Vorarbeiten, auf denen der Plan aufsetzt (nicht im Repo):
`seo-reports/analysen/partnerprogramm-2026-11-29/` → `technik-plan.md`, `bedingungen-final.md`
(Ziffern und E-/A-Nummern unten beziehen sich darauf), `texte-final.md` (Teil B = Materialien),
`meta-regeln.md`.

---

## 0. Grundsätze

1. **Hauptschalter, Standard aus.** Ein Merge geht auf kostenrechner.primundus.de sofort live,
   die Texte sind aber Entwurf (OpenAI-Check, Martins Freigabe, Anwalt für die Bedingungen).
   Deshalb steuert die Render-Variable `PARTNER_PROGRAMM` alles:
   - `aus` (Standard, auch wenn nicht gesetzt): `/partner` antwortet 404, `/e/CODE` leitet ohne
     Zählung auf `/` weiter, der Rechner ignoriert `p`, keine Zuordnung, keine Mails. Admin-Seite
     sichtbar mit Hinweis „Programm aus“.
   - `test`: alles aktiv, **jede** Partner-Mail geht an `PARTNER_MAILS_TEST_AN` (Betreff
     `[TEST → echte@adresse] …`). Fehlt die Testadresse, wird nichts gesendet und der Fehler
     steht sichtbar im Log und in der Antwort (Regel 1, kein stiller Ersatz). Für lokal und Staging.
   - `live`: echte Mails. Erst nach Martins Freigabe.
   Muster wie `ANREISE_MAILS` (`supabase/functions/detect-caregiver-events/anreise.ts:145`).
2. **Eigene Tabellen, strikte RLS.** Nichts kommt an `leads`. Alle Partner-Tabellen: RLS an,
   keine Policies, `revoke all … from anon, authenticated` (Muster `fb_leads`,
   `20261125120000_fb_leads.sql`). Zugriff nur über Next-Routen mit `SUPABASE_SERVICE_ROLE_KEY`
   hinter Admin-Cookie bzw. geprüfter Partner-Sitzung.
3. **Partner sehen nie Kundendaten.** An den Browser des Partners gehen nur: eigene Stammdaten,
   Zähler, je Anfrage Datum (Tag), Kennung `E-XXXXX`, grobe Stufe, allgemeiner Grund.
4. **Zentrale Stellen** für alles, was Martin noch entscheidet: `project 3/lib/partner-programm.ts`
   (Name, Prämie, Fristen, Speicher-Modus, sichtbare Stufen) und `project 3/lib/partner-texte.ts`
   (alle sichtbaren Texte, markiert als Entwurf).
5. **Wortlaut:** Partner „empfehlen“, nie „vermitteln“ (nur „Keine Vermittlungsgebühr“), Sie-Form,
   „ca.“ statt Tilde, Absender nach außen Marta Kapcio.

---

## 1. Datenmodell

Migration `supabase/migrations/20261130090000_partnerprogramm.sql`. Nur neue Tabellen
(Święta zasada nr 3: alter Code liest und schreibt sie nicht, Prod-Migration vor dem Merge ist
gefahrlos).

### 1.1 `partners`

| Spalte | Typ | Hinweis |
|---|---|---|
| `id` | uuid pk default gen_random_uuid() | |
| `code` | text unique null | erst bei Freischaltung vergeben; check `^[A-HJKMNP-Z2-9]{6}$` (ohne 0/O, 1/I/L) |
| `status` | text not null default `'wartet'` | check in (`wartet`, `aktiv`, `gesperrt`) |
| `name` | text not null | Name bzw. Firma, 2–120 Zeichen |
| `email` | text not null | unique index auf `lower(email)` |
| `art` | text not null | check in (`privatperson`, `firma`, `website`, `gruppe`) |
| `zustimmung` | jsonb not null | `{ version, texte: [Bedingungen, kein ausgeschlossener Beruf, volljährig], at }` als Nachweis (Ziffer 3.4, Muster `PRIVACY_CONSENT_*` in `angebot-anfordern/route.ts:34`) |
| `email_bestaetigt_am` | timestamptz null | erster eingelöster Anmeldelink = Double-Opt-in |
| `freigeschaltet_am` / `gesperrt_am` | timestamptz null | |
| `sperr_grund` / `notiz` | text null | nur Team |
| `sitzung_version` | int not null default 1 | +1 beim Sperren ⇒ alle Sitzungen ungültig |
| `erstellt_am` / `aktualisiert_am` | timestamptz not null default now() | Trigger wie `set_lead_jobs_updated_at` |

Nicht gespeichert: IBAN, Anschrift, Telefon, Steuer-ID (Ziffer 12.5: fragt das Team bei Fälligkeit ab).

### 1.2 `partner_login_tokens`

`id` uuid pk · `partner_id` fk → partners on delete cascade · `token_hash` text unique (sha256,
Muster `lib/bewertungen.ts:205` `neuerToken`/`tokenHash`) · `zweck` check in (`anmeldung`, `login`) ·
`erstellt_am` · `gueltig_bis` (30 Min.) · `verwendet_am` null.
Index `(partner_id, erstellt_am desc)` für das Limit „höchstens 5 Links je Stunde und Adresse“.

### 1.3 `partner_clicks`

`id` bigint identity pk · `partner_id` fk not null · `at` timestamptz not null default now() ·
`test` boolean not null default false. **Keine IP, kein User-Agent, kein Referrer.**
Index `(partner_id, at desc)`. Vorschau-Abrufe von WhatsApp, Facebook, Telegram usw. werden vor
dem Einfügen am User-Agent erkannt und nicht gezählt; der User-Agent wird dabei nicht gespeichert.

### 1.4 `partner_referrals` (Zuordnung)

| Spalte | Typ | Hinweis |
|---|---|---|
| `id` | uuid pk | |
| `partner_id` | uuid fk not null | |
| `lead_id` | uuid null **unique** fk → leads on delete set null | unique = „erster Partner gewinnt“; set null, damit Abrechnungszeilen eine Löschung des Leads überleben (Aufbewahrung Ziffer 14.4) |
| `kennung` | text unique not null | `E-` + 5 Zeichen aus dem Code-Alphabet, das, was Partner und Team nennen |
| `quelle` | text not null | check in (`link`, `team`) |
| `angefragt_am` | timestamptz not null | Zeitpunkt der Absendung mit Code (Fristbeginn 90 Tage) |
| `praemie_moeglich` | boolean not null | Ergebnis der Neu-Prüfung beim Zuordnen |
| `ausschluss_grund` | text null | check in (`schon_bekannt`, `bestandskunde`, `selbst`, `team`) |
| `gebucht_manuell_am` | date null | Team: Buchung direkt in mamamia/HP |
| `vier_wochen_manuell_am` | date null | Team: 28 Betreuungstage erreicht |
| `team_gespraech_am` | date null | nur `quelle = team` (Ziffer 11.2) |
| `notiz` | text null | |
| `benachrichtigt_am` | timestamptz null | Mail „neue Anfrage“ verschickt |
| `erstellt_am` / `aktualisiert_am` | timestamptz | |

Indizes: `(partner_id, angefragt_am desc)`.

### 1.5 `partner_payouts` (Prämien)

`id` uuid pk · `referral_id` uuid **unique** fk not null (eine Prämie je Familie, Ziffer 9.4) ·
`partner_id` fk not null · `betrag_cent` int not null (Wert aus `PRAEMIE_CENT` zum Zeitpunkt der
Freigabe, also auch bei späterer Änderung nachvollziehbar) · `status` check in (`freigegeben`,
`ausgezahlt`, `storniert`) · `freigegeben_am` timestamptz not null · `ausgezahlt_am` null ·
`referenz` text null (Überweisung) · `notiz` · `benachrichtigt_am`. Keine automatische Auszahlung.

### 1.6 RLS

```sql
alter table public.<t> enable row level security;
-- Keine Policies: nur service_role (Next-Routen des Kostenrechners).
revoke all on table public.<t> from anon, authenticated;
```

Bewusst **kein** `"Admin: alles"`-Policy wie in `20261002100000_admin_rls_lead_by_token.sql`: Die
Admin-Seite liest über eigene Server-Routen (Muster `app/api/admin/wachstum/route.ts`), nicht mit
`adminDb` im Browser. Keine Realtime-Publikation.

---

## 2. Anmeldung und Login

### 2.1 Warum nicht Supabase Auth (wie das Admin-Konto)

Das Admin-Panel nutzt Supabase Auth mit `disable_signup` und einem einzigen Konto
`info@primundus.de` (CLAUDE.md „Admin-Panel: Konto und Passwort“, `lib/admin-db.ts`). Partner dort
anzulegen hieße: viele Konten mit der Rolle `authenticated`. Diese Rolle darf heute
`update_lead_contact(uuid, …)` aufrufen (`20261002110000_anon_zugriff_schliessen.sql`, letzte
Zeilen, Annahme „Registrierung ist aus“). Jeder Partner könnte damit Namen beliebiger Leads ändern.
Außerdem verschickt Supabase Auth seine Mails nicht über unseren Mailweg.

### 2.2 Was stattdessen übernommen wird (alles vorhanden)

- **Token:** `neuerToken()` / `tokenHash()` aus `lib/bewertungen.ts:205–210` (32 Zufallsbytes,
  base64url; in der DB nur sha256).
- **Knopf-Seite gegen Mail-Scanner:** wie `app/api/bewertungen/moderation` („GET zeigt EINEN Knopf“):
  `GET /api/partner/anmelden?token=…` liefert eine kleine HTML-Seite ohne GTM mit dem Knopf
  „Jetzt anmelden“; erst `POST` löst den Token ein. Outlook SafeLinks und ähnliche Vorab-Abrufe
  verbrauchen den Link damit nicht. Der Token steht nie in der Adresse einer Seite mit GTM
  (Lehre aus Registry #134).
- **Cookie:** Flags wie `app/api/admin/auth/route.ts` (httpOnly, Secure in Produktion,
  SameSite=Lax), Name `pm_partner`, 30 Tage. Inhalt: `v1.<partner_id>.<sitzung_version>.<ablauf>.<hmac>`
  mit HMAC-SHA256 über `PARTNER_SESSION_SECRET` (neue Render-Variable, **ohne Ersatzwert**: fehlt sie,
  zeigt `/partner` „Anmeldung derzeit nicht möglich“). Jede Anfrage prüft Signatur, Ablauf, Status
  (`wartet`/`aktiv`) und `sitzung_version`. Technisch notwendiges Cookie nur für angemeldete Partner
  (§ 25 Abs. 2 Nr. 2 TDDDG), Familien bekommen es nie.
- **Mailversand:** `sendEmail` aus `lib/email.ts:1986` (Weg B, SES über Render-Env), immer mit
  `skipBcc: true`. Grund: Das Standard-BCC (`info@primundus.de,info@mamamia.app`) würde Anmeldelinks
  in ein geteiltes Postfach kopieren; wer es liest, könnte sich als Partner anmelden.

### 2.3 Ablauf

1. **Anmeldung** `/partner` (Reiter „Partner werden“): Name bzw. Firma, E-Mail, Art
   (Privatperson / Firma / Website / Gruppe), drei Pflicht-Häkchen: Bedingungen gelesen (Link
   `BEDINGUNGEN_URL`), „Ich gehöre keinem ausgeschlossenen Beruf an (Ärzte, Pflegefachkräfte,
   Klinik-Sozialdienst/Entlassmanagement, Pflegeberatung, Pflegekassen)“, „Ich bin volljährig“.
   Schutz: Honigtopf-Feld und Mindest-Ausfüllzeit (Muster `verwerfGrund` in `lib/bewertungen.ts:117`),
   Limit 5 Links je Stunde und Adresse über `partner_login_tokens`. Keine IP-Speicherung.
   `POST /api/partner/anmeldung` → Zeile `wartet` + Anmeldelink + Team-Mail „Neue Partner-Anmeldung“
   an info@primundus.de. Gibt es die Adresse schon, geht nur ein Anmeldelink raus; die Antwort ist
   in beiden Fällen gleich (keine Abfrage, wer angemeldet ist).
2. **Login** `/partner` (Reiter „Anmelden“): E-Mail → `POST /api/partner/login-link` → Mail mit Link
   (30 Min., einmal gültig). Gesperrte Partner bekommen keine Mail, Antwort identisch.
3. **Wartet auf Freischaltung:** Nach dem Einlösen sieht der Partner „Ihre Anmeldung wird geprüft“.
   Kein Code, keine Materialien, kein Link.
4. **Freischaltung** im Admin: Code wird erzeugt (Kollision ⇒ neu würfeln), Status `aktiv`,
   Mail „Ihr Partnerzugang ist freigeschaltet“ mit Link zu `/partner`.
5. **Abmelden:** `POST /api/partner/abmelden` löscht das Cookie.

POST-Routen prüfen zusätzlich den `Origin`-Header (eigene Seite).

---

## 3. Routen und Seiten (`project 3/`)

### 3.1 Seiten

| Pfad | Inhalt |
|---|---|
| `/partner` | ohne Sitzung: Anmelden / Partner werden. `wartet`: Hinweis. `aktiv`: **Übersicht** (Link `…/e/CODE` mit Kopierknopf, QR als PNG, Knopf „Link testen“, Zähler, Liste der Anfragen mit Stufe) |
| `/partner/materialien` | Texte B1–B5 mit eingesetztem Link und Code (Kopierknopf je Text), Werbe-Ideen, Beschreibung von Primundus, Hinweis zur Kennzeichnung, HTML-Schnipsel für die eigene Website (`<a href="…/e/CODE" rel="sponsored">`, mit „Werbung“ davor) |

Beide Server-Komponenten (`cookies()`), `robots: { index: false }`, Wurzel mit
`data-clarity-mask="true"` (Clarity kommt über GTM und würde sonst Name und Adresse des Partners
aufzeichnen). Look: vorhandene Bausteine des Rechners/Portals (`FormularPortal`-Stil), keine neue
Gestaltung ohne Bild für Martin (Memory „Mockup vor dem Bauen“; Mockup liegt schon:
`analysen/partnerprogramm-2026-11-29/mockup-partnerseite.html`).

**Zähler:** Klicks (ohne Test) · Test-Klicks · Anfragen · gebucht · Prämie fällig (Anzahl, €) ·
ausgezahlt (Anzahl, €).

### 3.2 API

| Route | Schutz | Zweck |
|---|---|---|
| `GET /e/[code]` (`app/e/[code]/route.ts`) | keiner | Klick zählen (nur `aktiv`, kein Bot), 302 auf `/?start=1&p=CODE&utm_source=partner&utm_medium=empfehlung`. Unbekannter/gesperrter Code oder Programm aus ⇒ 302 auf `/?start=1` ohne Zählung (Familie bleibt nie hängen) |
| `POST /api/partner/anmeldung` | Origin, Honigtopf, Limit | Anmeldung |
| `POST /api/partner/login-link` | Origin, Limit | Anmeldelink |
| `GET/POST /api/partner/anmelden` | Token | Knopf-Seite / Einlösen + Cookie, 303 auf `/partner` |
| `POST /api/partner/abmelden` | Sitzung | Cookie löschen |
| `GET /api/partner/qr` | Sitzung, `aktiv` | PNG 1024 px, `Content-Disposition: attachment; filename=primundus-partner-CODE.png` |
| `GET /api/partner/test` | Sitzung, `aktiv` | Test-Klick (`test=true`), 303 auf `/?start=1&p=CODE&ptest=1` |
| `GET /api/partner/testmodus?c=CODE` | Sitzung | `{ test: true }` nur, wenn die Sitzung zu diesem Code gehört; sonst `{ test: false }` (verrät nichts über fremde Codes) |

`/api/admin/partner/*` siehe Abschnitt 6; der vorhandene Middleware-Schutz für `/api/admin`
(`middleware.ts`, Registry #38) greift ohne Änderung.

Neue Abhängigkeit: **`qrcode`** (+ `@types/qrcode`) in `project 3/package.json`. Es gibt bisher keine
QR-Bibliothek im Repo. Nur in der Route `/api/partner/qr` importiert, nie in puren Modulen (Root-Vitest
installiert die Pakete von `project 3` nicht).

---

## 4. Wie der Code durch den Rechner getragen wird

Neues Modul `project 3/lib/partner-code.ts` (pur, browserfest, wie `lib/website-einstieg.ts`):

- `PARTNER_CODE_MUSTER`, `codeAusAdresse(search)`.
- `partnerCodeMerken()` wird in `components/AnalyticsProvider.tsx` neben `websiteEinstiegMerken()`
  aufgerufen und hält den Code im Arbeitsspeicher.
- `partnerCode()`: Arbeitsspeicher → (nur Modus `tab`) sessionStorage `_prim_partner` → Adresse.
- Schalter `PARTNER_CODE_SPEICHER` in `lib/partner-programm.ts`:
  - **`adresse` (Standard):** nur Arbeitsspeicher und Adresse, nichts auf dem Gerät (Martins Regel
    vom 29.09., Bauart wie Registry #120). Der Fragebogen liegt auf `/`, die Adresse behält `?p=`
    über alle Schritte (MultiStepForm ersetzt nur das Fragment, `MultiStepForm.tsx:387`); Wechsel
    innerhalb des Rechners laden nicht neu. Verloren geht der Code nur in einem neuen Tab.
  - `tab`: zusätzlich sessionStorage, endet mit dem Tab (so wie `_prim_ad_params` und `_prim_fb`
    heute). Entscheidung Martin (E14), Rechtsfrage A5.
- `p` kommt **nicht** in `AD_PARAM_KEYS`: Der Code soll nicht in `analytics_sessions` und nicht über
  den Klick-ID-Weg an `leads` (Memory „Prod-RLS offen“, technik-plan Kernbefund 2).
- Die Weiterleitung von `/e/` setzt `utm_source=partner&utm_medium=empfehlung` (ohne Code). Damit
  erscheinen Partner-Anfragen ohne weiteren Code im Kanal-Block des Primundus Daily
  (`leads.utm_*`, Registry #175). Bewusst **kein** `src=apex-…`: das würde die Anfrage als
  „Website“ zählen (`lib/analytics.ts:105`).

Absenden (`MultiStepForm.tsx` `erzeugeLead`, Zeile ca. 800): Body bekommt `partnerCode: partnerCode()`.

---

## 5. Zuordnung beim Absenden (`/api/angebot-anfordern`)

Neue Server-Datei `project 3/lib/partner-server.ts` (Service-Key-Client lazy wie
`lib/lead-management.ts:12`) und pure Entscheidung in `project 3/lib/partner-zuordnung.ts`.

Reihenfolge in `handlePost` (`app/api/angebot-anfordern/route.ts`):

1. **Testmodus-Sperre, VOR `findOrCreateLead`:** Trägt die Anfrage ein gültiges `pm_partner`-Cookie,
   dessen Partner-Code gleich `partnerCode` ist ⇒ `409 { error: 'Testmodus' }`, kein Lead, keine Mail.
   Damit ist das Absenden auch serverseitig gesperrt, nicht nur im Browser. `?ptest=1` allein sperrt
   nichts: Teilt ein Partner versehentlich seinen Testlink, kann die Familie normal absenden.
2. `findOrCreateLead(...)` unverändert.
3. **Zuordnen (best-effort, try/catch wie Klick-IDs und `fb_leads`):** nur bei `PARTNER_PROGRAMM ≠ aus`,
   gültigem Format und Partner `aktiv`.
   - Gibt es für `lead.id` schon eine Zeile in `partner_referrals` ⇒ nichts tun (erster gewinnt,
     zusätzlich `unique(lead_id)` + `on conflict do nothing`).
   - **Neu-Prüfung serverseitig**, angelehnt an die vorhandene Dublettenlogik: E-Mail-Abgleich per
     `ilike` mit Escaping wie der Bestandskunden-Guard (`app/api/portal-lead/route.ts:164–199`,
     Registry #50) über **alle** Leads dieser Adresse, nicht nur den neuesten:
     - `bestandskunde` (E11 „jemals“): ein Lead mit `status = 'vertrag_abgeschlossen'`, eine Zeile in
       `lead_application_acceptances` oder ein `lead_jobs`-Eintrag `gebucht`/`abgeschlossen` mit
       `pflegekraft`.
     - `schon_bekannt` (E21, 90 Tage): ein anderer Lead dieser Adresse mit `created_at` in den 90 Tagen
       davor; oder `isNew = false` und dieser Lead wurde in den 90 Tagen davor angelegt oder hat dort
       eine frühere Anfrage (`lead_events` `angebot_requested`, `angebot_requested_duplicate`,
       `status_upgrade_to_angebot_requested`, `info_requested`, ohne die Ereignisse dieser Absendung);
       oder ein `fb_leads`-Eintrag mit derselben Adresse in den 90 Tagen davor.
     - `selbst`: Lead-Adresse gleich Partner-Adresse.
     - Warum nicht einfach `isNew`: `findOrCreateLead` legt bei unbekannten Status
       (`nicht_interessiert`, …) und nach `vertrag_abgeschlossen` einen neuen Lead an
       (`lead-management.ts:190`), `isNew` wäre dann `true`, obwohl die Familie bekannt ist.
     - Haushalt (E19), Telefonnummer und Kunden, die das Team direkt in mamamia angelegt hat, prüft
       der Code nicht. Das prüft das Team vor jeder Freigabe (Anhang B 3 der Bedingungen).
   - Zeile anlegen mit `praemie_moeglich` und `ausschluss_grund`, `kennung` würfeln.
   - Unbekannter oder gesperrter Code ⇒ nur `lead_events` `partner_code_unbekannt { code }`
     (kein Personenbezug zur Familie).
4. **Team-Mail** „🟡 Neuer Lead …“: neue Zeile „Empfohlen von: Partner CODE (Name)“ bzw.
   „… – keine Prämie: schon bekannt“ (`getTeamNotificationTemplate`, `lib/email.ts:717`, neue
   Option `partner`). Deshalb läuft Schritt 3 vor dem Team-Mail-Block.
5. **Partner-Mail** „Neue Anfrage über Ihren Partner-Link“ (fire-and-forget, `benachrichtigt_am`).

Wiederholte Absendung derselben Familie: Schritt 3 findet die vorhandene Zuordnung und tut nichts.
Pria-Chat (`app/api/pria/lead/route.ts`) schickt keinen Code und bleibt unverändert.

**Zuordnung von Hand** (Ziffer 11.1 b / 11.2: Code am Telefon, per WhatsApp oder Mail genannt):
Admin-Formular „Anfrage zuordnen“ (Lead über ID oder E-Mail, Code, Datum des Gesprächs). Gleiche
Neu-Prüfung, `quelle = 'team'`, `angefragt_am = leads.created_at` bzw. Zeitpunkt der letzten Anfrage.

---

## 6. Status je Anfrage

Pure Funktion `partnerStufe(zuordnung, signale, heute)` in `project 3/lib/partner-status.ts`,
genutzt von Partner-Übersicht und Admin. Nur Zahlen und Stufen verlassen den Server.

### 6.1 Echte Statuswerte im Code (Fundstellen)

| Quelle | Werte | Fundstelle |
|---|---|---|
| `lead_jobs.status` | `geplant`, `gebucht`, `abgeschlossen`, `storniert` (CHECK) | `supabase/migrations/20260612120000_create_lead_jobs_multi_job_support.sql` |
| Ableitung aus mamamia | `abgeschlossen` wenn `departure_at < heute`; `gebucht` wenn `final_confirmation.id` oder `status = 'on_job'`; `geplant` bei `search`; alles andere (auch Stornierung) wird **übersprungen**, `storniert` schreibt der Sync heute nie | `supabase/functions/_shared/leadJobsSync.ts:94` `deriveLeadJobStatus` |
| `lead_jobs.pflegekraft` | Name der gebuchten Kraft, sonst null | `20260615120000_lead_jobs_pflegekraft_bewerbungen.sql` |
| Buchung | erste Zeile in `lead_application_acceptances` (`accepted_at`) = „Kunde gebucht“, so auch der Google-Upload | `20260519110000_create_lead_application_acceptances.sql`, `supabase/functions/upload-offline-conversions/index.ts:8,172` |
| Profil fertig | `PROFIL_EREIGNISSE = ['patient_data_saved', 'application_received', 'caregiver_invited']`, `EINSATZ_STATUS = ['gebucht', 'abgeschlossen']` | `project 3/lib/wachstum.ts:37–38` |
| Anreise laut Agentur | Ereignis `caregiver_arrival_scheduled` | `project 3/app/api/lead-event/route.ts:104` (Registry #119) |
| `leads.status` | `info_requested`, `manuell_pruefen`, `angebot_requested`, `folge_einsatz`, `vertrag_abgeschlossen` | `project 3/lib/lead-management.ts:84–101` |
| | `nicht_interessiert` (geschlossen) | `project 3/app/admin/leads/page.tsx:282`, `lib/wieder-oeffnen.ts` |

### 6.2 Ableitung

- **Betreute Tage:** Vereinigung der Zeiträume `[anreise, min(abreise, heute))` aller Jobs mit
  `status = 'gebucht'` oder (`abgeschlossen` und `pflegekraft` gesetzt). Überschneidungen zählen
  einmal (Wechsel der Pflegekraft), Pausen werden zusammengezählt (Ziffer 9.2). Ein
  `abgeschlossen` ohne `pflegekraft` ist eine Suche, deren Zeitraum abgelaufen ist, keine Betreuung.
- **gebucht_am** = frühestes von: `lead_application_acceptances.accepted_at`, `created_at` eines
  gebuchten Jobs, `gebucht_manuell_am`.

| Stufe (intern) | Bedingung | Partner sieht (Entwurf) |
|---|---|---|
| `keine_praemie` | `praemie_moeglich = false` (Grund `schon_bekannt`, `bestandskunde`, `selbst`, `team`) | „Keine Prämie: Diese Anfrage war uns bereits bekannt.“ Bestandskunde und frühere Anfrage bekommen **denselben** Satz (sonst verriete der Grund, dass jemand schon betreut wurde). `selbst`/`team`: „Keine Prämie: zählt nach den Teilnahmebedingungen nicht.“ |
| `keine_praemie` | keine Buchung bis `angefragt_am + 90 Tage` (E9a) | „Keine Prämie: nicht innerhalb von 90 Tagen gebucht.“ |
| `keine_praemie` | gebucht, alle gebuchten Jobs beendet, Tage < 28, kein offener Job | „Keine Prämie: Betreuung vor dem 28. Tag beendet.“ |
| `ausgezahlt` | Payout `ausgezahlt` | „Ausgezahlt“ |
| `praemie_faellig` | Payout `freigegeben` (nur durch das Team) | „Prämie fällig“ |
| `vier_wochen` (nur Admin) | Tage ≥ 28 oder `vier_wochen_manuell_am` | Partner sieht weiter „Gebucht“, bis das Team freigibt (Prüfung Haushalt, Rechnung bezahlt E9b, mamamia-Abgleich) |
| `gebucht` | `gebucht_am` innerhalb der Frist | „Gebucht (Prämie nach 4 Wochen Betreuung)“ |
| `in_beratung` | ein Ereignis aus `PROFIL_EREIGNISSE` | „In Beratung“ |
| `eingegangen` | sonst | „Eingegangen“ |

Vorrang von oben nach unten; ein Team-Grund (`keine_praemie` von Hand) schlägt alles außer einer
schon erfolgten Auszahlung. Datum zeigt der Partner nur als Tag.

**Rechtsfrage A6:** Schon „In Beratung“ oder „Gebucht“ verrät bei einer Einzelempfehlung, dass eine
bekannte Person Betreuung bekommt (Art. 9 DSGVO). Deshalb Schalter `ZWISCHENSTUFEN_ZEIGEN` in
`lib/partner-programm.ts`: `false` ⇒ Partner sieht nur „Eingegangen“, „Prämie fällig“, „Ausgezahlt“,
„Keine Prämie“ (ohne Grund „vor dem 28. Tag beendet“). Standard laut Martins Auftrag `true`,
vor `live` mit dem Anwalt klären.

Bekannte Lücke: CAapp kennt nicht alle Buchungen (direkt in mamamia/HP). Dafür „gebucht“ und
„4 Wochen erreicht“ von Hand im Admin. Stornierte Jobs bleiben im Spiegel stehen (siehe oben), auch
deshalb gibt immer ein Mensch frei.

---

## 7. Admin („Mehr“ → „Partner“)

`app/admin/partner/page.tsx`, Eintrag in `weitereItems` (`app/admin/AdminLayoutClient.tsx:22`).
Daten über Server-Routen mit Service-Key (Muster `app/api/admin/wachstum/route.ts`, aber ohne dessen
Ersatzpasswort: Prüfung über die Middleware-Logik `istAngemeldet`).

| Route | Aktion |
|---|---|
| `GET /api/admin/partner` | Partnerliste mit Status, Zählern, offenen Freigaben; Programm-Modus |
| `PATCH /api/admin/partner/[id]` | `freischalten` (Code, Mail), `sperren` (Grund, `sitzung_version + 1`), `entsperren`, `notiz` |
| `GET /api/admin/partner/[id]/zuordnungen` | Anfragen des Partners: Kennung, Lead-Link `/admin/leads/[id]`, interne Stufe, betreute Tage, Quelle der Signale |
| `POST /api/admin/partner/zuordnungen` | Zuordnung von Hand (Abschnitt 5) |
| `PATCH /api/admin/partner/zuordnungen/[id]` | `gebucht` (Datum), `vier_wochen` (Datum), `keine_praemie` (Grund, Notiz), `ausschluss_aufheben` (Notiz), `praemie_freigeben`, `ausgezahlt` (Datum, Referenz), `zuruecksetzen` |

„Prämie freigeben“ nur bei interner Stufe `vier_wochen`, `praemie_moeglich = true` und ohne Payout;
Bestätigungsdialog mit Betrag (`PRAEMIE_CENT`, Standard 30000 = 300 €) und Prüfpunkten
(Haushalt neu, Rechnungen der 28 Tage bezahlt, Buchung in mamamia bestätigt). Danach Mail
„Prämie fällig“. „Als ausgezahlt markieren“ überweist nichts.

---

## 8. Mails

Vorlagen pur in `project 3/lib/partner-mails.ts` (Rahmen `getEmailLayout`, Bausteine
`lib/mail-bausteine.ts`), Wortlaut aus `lib/partner-texte.ts`, Versand über eine Hülle
`sendePartnerMail()` mit Modus (aus/test/live) und `skipBcc: true`. Keine Funktion bekommt einen Lead
übergeben, nur Kennung und Datum; ein Test prüft das.

| Mail | Auslöser | Inhalt (Entwurf) |
|---|---|---|
| Anmeldelink | Anmeldung, Login | „Mit diesem Link melden Sie sich im Partnerbereich an. Er gilt 30 Minuten und einmal.“ |
| Team: neue Anmeldung | Anmeldung | an info@primundus.de: Name, Art, E-Mail, Link zum Admin |
| Freigeschaltet | Admin | „Ihr Partnerzugang ist freigeschaltet“, Link `/partner` |
| Neue Anfrage | Zuordnung | „Eine neue Anfrage über Ihren Link ist eingegangen (Nummer E-7K3MX, 29.11.2026). Den Stand sehen Sie im Partnerbereich.“ Keine Namen, keine Pflegeangaben |
| Prämie fällig | Admin-Freigabe | „Für die Anfrage E-7K3MX ist Ihre Prämie von 300 € fällig. Für die Auszahlung melden sich Marta Kapcio und ihr Team bei Ihnen.“ |

Basis aller Links: `NEXT_PUBLIC_SITE_URL` (Staging `kostenrechner-staging.onrender.com`,
Prod `kostenrechner.primundus.de`), Muster `apiBasis` in `lib/bewertungen.ts:326`.

---

## 9. Testmodus (Partner prüft seinen Link)

1. Knopf „Link testen“ → `GET /api/partner/test` (neuer Tab): Test-Klick, Weiterleitung auf
   `/?start=1&p=CODE&ptest=1`.
2. Rechner sieht `ptest=1` und fragt `GET /api/partner/testmodus?c=CODE`. Nur wenn die Sitzung passt:
   Banner „Testmodus: Ihr Partner-Code CODE wurde erkannt.“ Familien ohne `ptest` lösen keinen Abruf aus.
3. **Geändert 30.11. (Review, Martin: „sehen, dass die Anfragen … reingehen und denen zugeordnet
   werden“):** Statt das Absenden nur zu sperren, legen die drei Absende-Wege eine **Probe-Anfrage** an
   (`POST /api/partner/probe`): eine Zeile in `partner_referrals` mit `test = true`, ohne Lead, ohne
   Prämie, ohne Kunden- oder Team-Mail. Sie erscheint in der Liste des Partners als „Test-Anfrage (zählt
   nicht)“ mit Kennung. Bitte von Martin bestätigen lassen; der freigegebene Plan sah nur die Sperre vor.
4. Serverseitige Sperre in `angebot-anfordern` (Abschnitt 5, Schritt 1) bleibt als zweite Sicherung, aber
   nur bei `partnerTest: true` UND passendem Cookie (das Cookie allein sperrte die echte Anfrage einer
   Familie, die ein angemeldeter Partner mit ihr ausfüllt).
5. Zähler zeigt „Test-Klicks“ und „Test-Anfragen“ getrennt; der eigene Aufruf von `/e/CODE` mit Sitzung
   zählt als Test-Klick.

---

## 10. Materialien und zentrale Texte

`project 3/lib/partner-texte.ts`, Kopf: `export const TEXTE_STAND = 'Entwurf 2026-11-29, Fassung 2
(texte-final.md), OpenAI-Check und Freigabe Martin offen'`. Inhalt:

- B1 WhatsApp, B2 Facebook-Beitrag, B3 E-Mail an Bekannte, B4 Flyer-Text, B5 Antwortliste
  (Wortlaut 1:1 aus `texte-final.md` Teil B, Platzhalter `[LINK]`, `[CODE]`, `[NAME]` werden ersetzt;
  Du-Fassung B1 nur, wenn Martin T5 freigibt).
- Vier Regeln für alle Materialien (Teil B, Kopf), Hinweis zur Kennzeichnung (Ziffer 6.2 je Kanal).
- Werbe-Ideen: aus `meta-regeln.md` „So nicht / so geht es“ und Teil B abgeleitet (eigene Website mit
  `rel="sponsored"`, Beitrag in Gruppen mit erlaubter Werbung, Flyer im eigenen Geschäft, Antwort auf
  eine Frage im Bekanntenkreis), jeweils mit Kennzeichnung.
- Beschreibung von Primundus (B5 „Was ist Primundus?“, sechs USPs wie in B2).
- Telefon, Mail, Firma aus `lib/company.ts` (`COMPANY.telefon` usw.), nicht neu getippt.

`lib/partner-programm.ts`: `PROGRAMM_NAME = 'Primundus-Partnerprogramm'`, `PRAEMIE_CENT = 30000`,
`FRIST_BUCHUNG_TAGE = 90`, `BETREUUNG_TAGE = 28`, `FRUEHERE_ANFRAGE_TAGE = 90`, `CODE_ALPHABET`,
`CODE_LAENGE = 6`, `PARTNER_CODE_SPEICHER = 'adresse'`, `ZWISCHENSTUFEN_ZEIGEN = true`,
`BEDINGUNGEN_URL`, `BEDINGUNGEN_VERSION`, `LOGIN_LINK_MINUTEN = 30`, `SITZUNG_TAGE = 30`.

Flyer als PDF je Partner (T8) gehört nicht in Stufe 1; der Flyer-Text ist kopierbar, der QR-Code als PNG da.

---

## 11. Tests

Root-Vitest (`src/__tests__/`, Cross-Import nur purer Module, Liste in CLAUDE.md „Testing“ ergänzen):

| Datei | Prüft |
|---|---|
| `partnerCode.test.ts` | Alphabet ohne 0/O/1/I/L, Format, `codeAusAdresse`, Modi `adresse`/`tab` (sessionStorage gesperrt ⇒ kein Fehler) |
| `partnerStatus.test.ts` | jede Stufe; 90-Tage-Grenze genau; 28 Tage mit Wechsel (Überschneidung), mit Pause, abgeschlossen ohne `pflegekraft` zählt nicht; vor 28 Tagen beendet; Folge-Job hebt „beendet“ auf; Vorrang Team-Grund; `ZWISCHENSTUFEN_ZEIGEN = false`; gleicher Partner-Satz für `bestandskunde` und `schon_bekannt` |
| `partnerZuordnung.test.ts` | Neu-Prüfung: `isNew` trotz `nicht_interessiert`-Altlead ⇒ `schon_bekannt`; Vertrag jemals ⇒ `bestandskunde`; 91 Tage alt ⇒ neu; Groß-/Kleinschreibung der Adresse; Selbstempfehlung; `fb_leads` |
| `partnerSitzung.test.ts` | Signatur, Ablauf, falsche Version, manipulierte Teile, fehlendes Geheimnis ⇒ Fehler statt Ersatz |
| `partnerMails.test.ts` | keine Vorlage nimmt Lead-Daten; Modus `test` leitet um, ohne Testadresse kein Versand; `skipBcc` |
| `partnerTexte.test.ts` | Platzhalter ersetzt; kein „vermittel“ außer „Vermittlungsgebühr“; keine Tilde; Kennzeichnung steht vor `[LINK]` in B1–B3 |
| `angebotAnfordernPartner.test.ts` | echter Handler mit `vi.mock` (Muster `leadEventMesspunkte.test.ts`): Testmodus ⇒ 409 ohne `findOrCreateLead`; Fehler in der Zuordnung lässt die Anfrage durch |

Deno: keine (keine Edge Function). CI-Workflow bleibt unverändert: Root-Vitest und „Typecheck
(project 3)“ decken die neuen Dateien ab (`npm ci` in `project 3` holt `qrcode`).

Lokal von Hand: `next dev` in `project 3` gegen **Staging** (vorher Ref in der Env prüfen, ohne
Werte anzuzeigen), `PARTNER_PROGRAMM=test`, `PARTNER_MAILS_TEST_AN` = Test-Postfach, SMTP lokal
leer oder ein lokaler Mail-Fänger (die vorhandene Team-Mail „Neuer Lead“ geht sonst an
info@primundus.de). Staging-Tabellen per `scripts/apply-migrations.sh taggpiwpwthgpcmaiqjw`
(additiv, idempotent; CI wiederholt es nach dem Merge ohne Wirkung). Keine Anfrage gegen Prod.

---

## 12. Doku und Registry (Święta zasada nr 2, im selben PR)

- CLAUDE.md: „Kluczowe pliki → Calculator“ (neue Dateien), „Supabase → Tabele“ (fünf Tabellen),
  „Testing“ (Cross-Import-Liste), „Deploy workflow → Supabase secrets“ bzw. Render-Env
  (`PARTNER_PROGRAMM`, `PARTNER_SESSION_SECRET`, `PARTNER_MAILS_TEST_AN`), Registry **#176**
  (Nummer beim PR prüfen, parallele Zweige).
- `docs/customer-portal-flow.md` §„Co robi /api/angebot-anfordern“ (Testmodus-Sperre, Zuordnung,
  Team-Mail-Zeile) und §„Submit kalkulatora“ (`partnerCode` im Body).
- `docs/partnerprogramm.md`: dieser Plan wird zur Betriebsdoku (Ablauf, Stufen, Admin, Go-live).
- `ONBOARDING.md` §2/§3 und `project 3/.env.example`: neue Variablen.
- `render.yaml`: neue Schlüssel mit `sync: false` (nur Doku, Werte im Dashboard).
- `middleware.ts`: keine Änderung nötig.

---

## 13. Reihenfolge der Commits (Branch `feat/partnerprogramm`, Dateien immer einzeln stagen)

1. `docs: Bauplan Partnerprogramm` (diese Datei)
2. `Partnerprogramm: Migration (5 Tabellen, RLS ohne Policies)`
3. `Partnerprogramm: Konfiguration, Code, Status, Neu-Prüfung, Sitzung (pure) + Tests`
4. `Partnerprogramm: Texte und Mails (Entwurf) + Tests`
5. `Partnerprogramm: Anmeldung, Login, Kurzlink /e, QR, Testmodus-Routen` (+ `qrcode`)
6. `Partnerprogramm: Partnerbereich /partner und /partner/materialien`
7. `Partnerprogramm: Rechner trägt den Code, Zuordnung in angebot-anfordern, Testmodus-Sperre`
8. `Partnerprogramm: Admin „Partner“`
9. `Partnerprogramm: Doku, Registry #176, Env-Vorlagen`

Push nur `feat/partnerprogramm`, PR als Entwurf mit Mockups/Bildern für Martin. Nie Merge in den
Trunk ohne Martins ausdrückliches Okay.

---

## 14. Nach Martins Okay: manuelle Schritte auf Prod

Kein Edge-Function-Deploy nötig. Reihenfolge:

1. **Vor dem Merge:** `scripts/apply-migrations.sh ycdwtrklpoqprabtwahi --dry-run`, Ausgabe prüfen
   (Prod-Historie ist lückenhaft, Skriptkopf), dann ohne `--dry-run`. Nur neue Tabellen ⇒
   rückwärtskompatibel.
2. **Vor dem Merge:** Render-Env Kostenrechner Prod (`srv-d7phc1n7f7vs739kaa5g`):
   `PARTNER_SESSION_SECRET` (32 Zufallsbytes, nur dort), `PARTNER_PROGRAMM` nicht setzen oder `aus`.
   Staging (`srv-d8anc9b7uimc73ajhdm0`): `PARTNER_PROGRAMM=test`, eigenes Geheimnis,
   `PARTNER_MAILS_TEST_AN`. Env-Änderung allein deployt nicht; der Merge-Build übernimmt sie.
   Bulk-PUT ersetzt alle Variablen (CLAUDE.md „Render API“): GET → ergänzen → PUT.
3. **Merge** ⇒ Frontend auf Prod, Programm aus. Smoke nur lesend: `/partner` = 404,
   `/e/ABCDEF` = 302 auf `/?start=1`, Startseite 200. Keine Test-Anfrage auf Prod.
4. **Staging-Abnahme** mit Martin (CI hat Migration und Front auf Staging gebracht).
5. **Go-live** nach Freigabe der Texte (OpenAI, dann Martin), der Bedingungen (Anwalt, A1–A11) und
   der Datenschutzerklärung: `PARTNER_PROGRAMM=live` + Redeploy. Info-Seite primundus.de/partner
   (anderes Repo) verlinkt auf kostenrechner.primundus.de/partner.

---

## 15. Text-Entwurf Datenschutzerklärung (nur für die PR-Beschreibung, nicht live)

> **Empfehlungslinks (Partnerprogramm).** Wenn Sie über den Link oder QR-Code eines Partners in
> unseren Kostenrechner kommen, speichern wir dessen Partner-Code mit Ihrer Anfrage. Dafür setzen wir
> kein Cookie und speichern nichts auf Ihrem Gerät; der Code steht in der Adresse der Seite. Der Partner
> erfährt keine Angaben zu Ihnen, zu Ihrer Pflegesituation oder zu Ihrem Angebot. Er sieht zu jeder
> Anfrage über seinen Link nur ein Datum, eine Nummer und ob eine Prämie fällig wurde, also ob daraus
> eine Betreuung von mindestens vier Wochen zustande kam. «ANWALT PRÜFT A6: Rechtsgrundlage. Auch „eine
> Betreuung kam zustande“ kann bei einer einzelnen Empfehlung Gesundheitsdaten einer erkennbaren Person
> verraten (Art. 9 DSGVO); Art. 6 Abs. 1 lit. f allein trägt das vermutlich nicht. Mögliche Wege: Hinweis
> oder Einwilligung im Anfrageformular bei Anfragen mit Partner-Code.»

(Stand Nachbesserung 30.11.: passt zum Code mit `ZWISCHENSTUFEN_ZEIGEN = false` und `MAIL_JE_ANFRAGE =
false`. Der Partner-Link trägt keine utm-Werte mehr. Bei `ZWISCHENSTUFEN_ZEIGEN = true` müsste der Text
„In Beratung“ und „Gebucht“ nennen; bei `PARTNER_CODE_SPEICHER = 'tab'` einen Satz zum Tab-Speicher. Für
die Partner selbst braucht es einen eigenen Abschnitt nach Art. 13 DSGVO, Ziffer 14.5 der Bedingungen; das
Anmeldeformular verlinkt bis dahin die allgemeine Datenschutzerklärung `/datenschutz`.)

---

## 16. Offene Fragen

1. **A6 / Stufen und Mail je Anfrage:** Dürfen Partner „In Beratung“ und „Gebucht“ sehen, oder nur
   „Prämie fällig“? Darf je Anfrage eine Mail gehen? Seit der Nachbesserung 30.11. sind beide Schalter
   AUS (`ZWISCHENSTUFEN_ZEIGEN`, `MAIL_JE_ANFRAGE`), bis A6 geklärt ist; Martins „Status des Kunden sehen“
   ist damit nur grob erfüllt (Eingegangen / Prämie fällig / Ausgezahlt / Keine Prämie nach der Frist).
1a. **E4 / Ausschlüsse 3.3:** Im Häkchen stehen sie (Vorschlag „alle übernehmen“, Schalter
   `AUSSCHLUSS_ERWEITERT = true`). Martin entscheidet, Anwalt prüft A1.
2. **E14 / A5:** Code nur in der Adresse (Standard) oder zusätzlich im Tab-Speicher?
3. **Bedingungen:** Wo liegen sie für das Pflicht-Häkchen (primundus.de/partner/bedingungen oder eine
   Seite im Rechner)? Welche Version gilt beim Start?
4. **Prämie für Firmen** netto oder brutto (E8)? Der Code speichert nur einen Betrag.
5. **Seite verlinken:** Soll primundus.de den Code von `?p=` an seine Rechner-Knöpfe weiterreichen
   (technik-plan Stufe 1, anderes Repo)? Bis dahin führt jeder Partner-Link direkt in den Rechner.
6. **Absender und Ansprechpartner** für Partner-Mails (E2): Marta Kapcio und info@primundus.de oder
   eine eigene Adresse partner@primundus.de?
7. **Freischaltung:** Wer im Team prüft Anmeldungen, und welche Prüfdauer sagen wir zu (T4)?
8. **Programmname** „Primundus-Partnerprogramm“ oder „Empfehlungspartner“ (zentral änderbar).
9. **Probe-Anfrage** statt nur gesperrtem Absenden im Testmodus (Nachbesserung 30.11., siehe §9): passt das
   so?
10. **Löschfristen:** unbestätigte Anmeldungen nach 7 Tagen, abgelaufene Links nach 1 Tag (gebaut). Frist
   für gesperrte und abgelehnte Partner?

---

## 17. Abweichungen bei der Umsetzung

- `lib/partner-texte.ts` kam schon in Commit 3, weil Status und Anmeldung die Texte brauchen.
- Zusätzlich `lib/partner-seiten.ts` (Knopf-Seite des Anmeldelinks, Referrer-Policy `same-origin`: bei
  `no-referrer` schicken Browser zum POST `Origin: null`, die Herkunftsprüfung wiese die eigene Seite ab)
  und `lib/partner-admin.ts` (pure Prüfung der Admin-Eingaben).
- Bestandskunde zählt auch `leads.status = 'betreuung_beauftragt'` (steht wie `vertrag_abgeschlossen` in
  `CLOSED_STATUSES`, `app/api/lead-regenerate-token/route.ts`).
- „Schon bekannt“ prüft frühere Anfrage-Ereignisse aller Leads der Adresse, nicht nur des aktuellen
  (Ziffer 10.2: „auf welchem Weg auch immer“).
- Die Team-Mail „Neue Partner-Anmeldung“ läuft ebenfalls über `sendePartnerMail`: im Modus `test` geht
  sie an `PARTNER_MAILS_TEST_AN`, nie an info@primundus.de.
- Der Absende-Knopf des Rechners bleibt im Testmodus farbig (Registry #121: nie grau); gesperrt sind die
  drei Absende-Wege, der Hinweis steht oben im Fragebogen.
- Admin-Aktion zusätzlich `praemie_stornieren` (freigegeben → storniert); `zuruecksetzen` löscht die
  Daten von Hand (gebucht / 4 Wochen).
- Zuordnung von Hand: Fristbeginn ist die Anlage der Anfrage (`leads.created_at`).
- Tests: zusätzlich `partnerRouten`, `partnerAdmin`, `partnerTeamMail` und die Speicher-Attrappe
  `test/fixtures/partnerFakeDb.ts`.
- **Nachbesserung nach dem Review vom 30.11.2026** (Code, Sicherheit, Datenschutz):
  - Buchungsdatum nur aus echten Zeitpunkten (Annahme, Meldung `application_accepted_internal`, Datum vom
    Team), nie `lead_jobs.created_at`; ohne Datum `buchungsdatumFehlt`, keine Freigabe. Prüfpunkt „Vertrag
    innerhalb von 90 Tagen“ im Freigabedialog.
  - „Erster Partner gewinnt“ familienweit (andere Leads derselben Adresse), Signale auch von diesen Leads.
  - Testmodus: Probe-Anfrage (§9), Sperre in `angebot-anfordern` nur mit `partnerTest`, eigener Klick mit
    Sitzung zählt als Test, 409 zeigt den Testmodus-Hinweis.
  - Anmeldung: signierter Formular-Stempel, Grenzen je Absender (Arbeitsspeicher) und insgesamt, optional
    Turnstile, Anmeldelink ohne Namen bis zur Bestätigung, Team-Mail erst nach dem Double-Opt-in, Löschen
    unbestätigter Anmeldungen, Freischalten nur mit bestätigter Adresse.
  - Klicks: Zählabfragen statt Zeilen laden, Grenzen je Absender und je Code und Stunde.
  - Seitenweise Lesen (`alleSeiten`) in `anfragenMitStand` und der Admin-Liste.
  - Datenschutz: Ausschlussliste 3.1 (+ 3.3) sichtbar, viertes Häkchen 3.6, `ZWISCHENSTUFEN_ZEIGEN` und
    `MAIL_JE_ANFRAGE` aus, „Keine Prämie“ erst nach der Frist, Impressum/Datenschutz im Partnerbereich,
    Hinweis am Formular, utm aus dem Partner-Link, `partner_zugeordnet` nur mit Kennung, Team-Mail ohne
    Namen des Partners.
  - Texte (ENTWURF, Freigabe offen): B5 „Was kostet das?“ mit Vergütungssatz vor dem Link (texte-final.md
    B5 muss nachgezogen werden), Beschreibung mit „Werbung“-Zeile, „Bitte nicht“ mit Bedingungen 7.2,
    Prämienregel mit bezahlten Rechnungen, Stand „Gebucht“ ohne Zeitversprechen.

