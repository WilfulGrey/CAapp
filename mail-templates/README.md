# Mail-Templates — Design-Workspace

Hier liegen **alle Kundenmails als HTML** mit echten Beispieldaten (Bilder
laden aus der Prod-Seite, also siehst du die echte Optik). Dieser Ordner ist
ein **Design-Workspace** — er wird **nicht** deployed und beeinflusst keinen
Build. Die echten Mails werden im Code generiert (siehe „Wo es im Code lebt").

## Regeln (gelten für ALLE Mails)

Diese Regeln gelten mailübergreifend. Beim Bauen/Zurückbauen jeder Mail prüfen.

1. **CTA-Buttons benennen den konkreten Nutzen — niemals „Zum Portal".**
   Ein Knopf je Mail, Koralle, über die volle Breite, Wortlaut wie der Portal-Knopf,
   der dasselbe tut (Vorschau v2, 26.09.2026): „Pflegesituation vervollständigen" (öffnet
   die Pflegesituation, `goto=anfragen`; **grün** wie im Portal, seit Registry #198 statt
   „Bewerbungen erhalten" — Grün nur für diesen Knopf), „Angebot prüfen" (öffnet die Bewerbung,
   `view=application`), „Stand Ihrer Suche ansehen", „{VORNAME} zur Bewerbung
   einladen", „Pflegekräfte einladen" / „Neue Pflegekräfte ansehen" (`goto=matches`).
   Faustregel: **Verb + konkretes Objekt**, kein Ort.
2. **Anrede:** „Guten Tag {Anrede} {Nachname}," in **allen** Kundenmails, sonst
   „Guten Tag," — nie der Vorname (seit 26.09.2026 auch nicht mehr „Hallo …").
3. **Tonalität:** Ilka spricht in **Ich-Form**. Kein „wir", das eigentlich Ilka
   meint („Rufen Sie **uns** an" → „Rufen Sie **mich** an").
4. **Schlusssatz** (Ich-Form): „Wenn Sie Fragen [zum X] haben — rufen Sie mich
   an, schreiben Sie mir per WhatsApp oder antworten Sie einfach auf diese
   E-Mail. Ich bin gerne für Sie da." ({X}: 01–05 „zum Angebot", 11/06 „zu Marias
   Profil", 12/07–10 „zu Marias Bewerbung", 13 „zur Buchung oder zum Vertrag",
   14 „zu den Pflegekraft-Vorschlägen").
5. **Header / Footer / Signatur** identisch zu Mail 01 (zentral, nicht pro Mail).
6. **Bestpreis-Garantie:** Ein *eigener, separater* beiger Block existiert **nur in
   Mail 02 und Mail 04**. Sonst ist Bestpreis entweder **integriert** (01, 05, 11, 12,
   15 — in 05 als Baustein 2 der Vertrauens-Box, Titel golden #B8860B) oder **gar nicht**
   vorhanden (03, 06–10, 13, 14).

## Flow — wann läuft welche Mail (und warum sie stoppt)

Stand 26.09.2026 (Registry #96/#97, abgenommene Vorschau v2). Die Texte leben im
Code: Warteschlange `project 3/supabase/functions/send-scheduled-emails/kundenMails.ts`,
Sofort-Mails `project 3/lib/email.ts`, beide aus `mail-bausteine` (zwei Kopien). Die
HTML-Dateien in diesem Ordner zeigen noch den alten Stand.

### A) Vor dem Absenden der Pflegesituation (Nurture)

```
0h     Angebot (Angebotskarte wie im Portal, „So geht es weiter" in vier Schritten, bis zu fünf Pflegekräfte, Häufige Fragen; Registry #110, #117)
+4h    Mail 1  profil_nudge_1   Liste „Ihre Pflegekräfte-Auswahl" + Kasten des Portals
+28h   Mail 2  profil_nudge_2   Marta bietet an, die Angaben am Telefon einzutragen
+48h   Mail 3  warum_primundus  „Unverbindlich, bis Sie einer Pflegekraft zusagen" (drei Haken)
+72h   Mail 4  nachfass_2       Nachfrage mit drei Antwortknöpfen → /rueckmeldung (m=nf2)
+120h  Mail 5  nachfass_3       Dank und Abschluss, ein Knopf „Anfrage wieder öffnen" (m=nf3)
```
Stand 10.12.2026 (Registry #198, Fassung 3 von Martin freigegeben). Alles nachts (21–8 Uhr)
auf 8 Uhr. **Stopp:** Alle fünf stoppen, sobald die Pflegesituation abgesendet ist
(`patient_data_saved`, auch eine Bewerbung zählt) oder eingeladen, gebucht, nicht
interessiert. Mail 5 entfällt außerdem, wenn der Kunde auf Mail 4 antwortet (Ja, Rückruf,
später, abmelden). Nach Mail 5 kommt keine Erinnerung mehr; der Lead-Status bleibt, damit
neue Bewerbungen weiter erkannt und gemeldet werden. Die Wechsel-Mail (+49 d) ist seit
Registry #167 gestrichen.

### B) Nach dem Absenden / Ereignisse

```
patient_data_saved        → Mail D „Ihre Suche läuft" + nach 48 h „Noch keine Bewerbung?"
caregiver_interest_shown  → Mail A „{VORNAME} interessiert sich" + Erinnerung +1 h
caregiver_invited         → nach 24 h „Neue passende Pflegekräfte" (nicht nachts,
                             nicht während einer Reservierung)
application_received      → Mail B „Pflegekraft {VORNAME} hat sich bei Ihnen beworben"
                             + drei Nachfragen ca. 20 h / 48 h / 64 h nach dem Eingang
                             (gerechnet als Ende − 52 h / − 24 h / − 8 h)
auto_timeout_72h          → „Reservierung abgelaufen – Ihre Suche läuft weiter"
                             (nur mit automatischer Absage; auf Prod aus, nie verschickt)
application_accepted      → Mail C „Buchung bestätigt"
Anreise in mamamia        → „Anreisedaten Ihrer Pflegekraft" (bei Änderung von Datum,
                             Uhrzeit oder Verkehrsmittel noch einmal als „Geänderte …")
Buchung in mamamia weg    → „Wichtige Information: Ihre Pflegekraft hat leider abgesagt"
                             (nur vor der Anreise und wenn schon neu gesucht wird)
```
Seit Registry #197 (Martin 09.12.2026: „wir reservieren keine 72 Stunden mehr“) nennen Mail B,
die drei Nachfragen, Mail A, Mail D und das Portal keine Reservierung, keine Frist und keinen
Countdown mehr; sie bitten um eine schnelle Zusage, „um die Pflegekraft zu sichern“, ohne
negative Sätze. Die Zeitpunkte und Stopp-Regeln sind unverändert und rechnen intern weiter mit
dem „Ende“ = frühester echter Eingang DIESER Bewerbung + 72 h, abgerundet (wie Server; je
Bewerbung seit Registry #136). „Reservierung abgelaufen“ trägt noch den alten Wortlaut und muss
vor dem Einschalten der automatischen Absage neu gefasst und freigegeben werden. Die Anreise-Mail (Registry #119, Vorlage `20-anreise`) kommt aus
`detect-caregiver-events` (Modus `anreise`, eigener Cron): erst wenn die Agentur Datum,
Uhrzeit und Verkehrsmittel eingetragen hat und der Eintrag 10 Minuten unverändert ist.
Sie geht auch an abgemeldete Kunden (gebuchte Leistung, wie Mail C), nie an Vermittler.
Schalter `ANREISE_MAILS`: `aus` (Standard) / `test` (ans Team) / `live`. Erinnerungen nie nachts, die letzte sicher vor dem Ende; sie stoppen bei Zu-
oder Absage, gebucht, weniger als 1 h Rest oder weniger als 6 h nach der letzten Mail
zu derselben Bewerbung. „Noch keine Bewerbung?" entfällt mit Bewerbung oder Interesse.
Vor jeder Bewerbungs-Erinnerung fragt der Versand bei mamamia nach, ob die Bewerbung noch
steht (Registry #125): weg ⇒ Zeile abgebrochen (`application_no_longer_active`, `quelle:
versand`); keine Antwort ⇒ zehn Minuten später noch einmal, höchstens dreimal, danach wie
bisher senden. Der Detect-Sweep (Registry #124) bleibt als zweites Netz — seit Registry #205
kommt er bei gesundem Ereignis-Empfang nur noch alle 120 Minuten vorbei (sonst alle 15).
Dieselbe Abfrage liefert seit Registry #205 das Foto der Pflegekraft frisch (promo →
retouched → Roh-Avatar; die mamamia-URL lebt 30 Minuten) — die URL aus den Metadaten der
Zeile dient nur noch, wenn mamamia nicht antwortet. Auch die Interesse-Erinnerung
(`interest_reminder`) fragt jetzt vor dem Versand nach: Interesse gelöscht oder abgelehnt
und keine Bewerbung derselben Kraft auf dem Job ⇒ Zeile abgebrochen (gleiche Begründung).
Alles davon gilt je Bewerbung (Registry #136): Jede Erinnerungs-Zeile trägt die
`application_id`; eine Zu- oder Absage zählt nur mit derselben `application_id` oder wenn
sie nach dem Eingang dieser Bewerbung liegt. Bewirbt sich dieselbe Pflegekraft nach einer
Absage neu, bekommt die neue Bewerbung eigene Erinnerungen, und „Reservierung abgelaufen“
kommt je Bewerbung. Zeilen ohne `application_id` (geplant vor #136) laufen nach der alten
Regel je Pflegekraft.

## So arbeiten wir (kein Chaos)

1. **Du** editierst die HTML hier (direkt im Repo via GitHub-Editor, lokal,
   oder im Mail-Tool → editiertes HTML zurück in dieselbe Datei).
2. **Du** committest / machst einen PR (oder sagst Bescheid, welche Dateien
   fertig sind).
3. **Ich** baue die fertigen Designs zurück ins System: dynamische Stellen
   (siehe unten) wieder einsetzen, im Code verdrahten, rendern, deployen.

**Wichtig:** Die **dynamischen Stellen** (Tabelle unten) werden zur Laufzeit
ersetzt. Du darfst die Beispielwerte (z.B. „Barbara B.", „62 J.") gern stehen
lassen oder umbauen — ich erkenne sie beim Zurückbauen an dieser Spec. Wenn du
einen dynamischen Wert **verschiebst**, bleibt er dynamisch; wenn du ihn
**löschst**, fällt das Feld weg.

## Subject-Zeilen (stehen nicht im HTML)

| Mail | Betreff |
|------|---------|
| Angebot | Ihr Angebot und 5 passende Pflegekräfte *(Zahl = sichtbare Kräfte, bei einer „eine passende Pflegekraft"; Resubmit: „Ihr aktualisiertes Angebot und …"; ohne Kräfte: „Ihr Angebot zur 24-Stunden-Betreuung – Primundus"; Portal-Lead: eigener Betreff)* |
| Bestätigung erneute Anfrage (Registry #207) | Ihr Bestätigungscode: 4821 *(Code steht im Betreff; geht sofort und ohne BCC raus, wenn jemand den Rechner mit einer Adresse abschickt, die schon ein Kundenportal hat; an Abgemeldete nur nach ihrem „Ja“ im Rechner; Code und Link übernehmen beide die neuen Angaben, der Link 24 Stunden lang)* |
| Mail 1 (Nudge 1) | Ihre Pflegekräfte-Auswahl: Maria, Ewa und drei weitere *(Vornamen aus mamamia; ohne Liste: „Ihre Angaben zur 24-Stunden-Pflege sind noch unvollständig“)* |
| Mail 2 (Nudge 2) | Soll ich die Angaben zur Pflege für Sie eintragen? |
| Mail 3 (Unverbindlich) | Unverbindlich, bis Sie einer Pflegekraft zusagen |
| Mail 4 (Nachfrage) | Suchen Sie noch eine Pflegekraft für zu Hause? |
| Mail 5 (Abschluss) | Zum Abschluss: Danke für Ihre Anfrage |
| Mail D | Ihre Suche läuft – das passiert jetzt |
| Stand nach 2 Tagen | Noch keine Bewerbung? So geht es schneller |
| Neue Pflegekräfte | Neue passende Pflegekräfte für Sie |
| Mail A | `{VORNAME}` interessiert sich für Ihre Anfrage |
| Mail B | Pflegekraft `{VORNAME}` hat sich bei Ihnen beworben |
| Erinnerung 1 | Passt Pflegekraft `{VORNAME}` zu Ihnen? |
| Erinnerung 2 | Soll Pflegekraft `{VORNAME}` am `{TAG. MONAT}` zu Ihnen kommen? *(ohne Anreisedatum oder wenn es vorbei ist: „Soll Pflegekraft {VORNAME} zu Ihnen kommen?“)* |
| Letzte Erinnerung | Pflegekraft `{VORNAME}`: Kann ich bei der Entscheidung helfen? |
| Reservierung abgelaufen | `{VORNAME}`s Reservierung ist abgelaufen – Ihre Suche läuft weiter *(nur mit automatischer Absage; auf Prod aus, alter Wortlaut)* |
| Mail C | Buchung bestätigt – so geht es jetzt weiter |
| Anreise | Anreisedaten Ihrer Pflegekraft – `{DATUM}` *(geändert: „Geänderte Anreisedaten Ihrer Pflegekraft – {DATUM}"; im Test „[TEST Anreise → kunde@…]" davor)* |
| Absage nach der Buchung | Wichtige Information: Ihre Pflegekraft hat leider abgesagt *(Grund nicht bei der Pflegekraft oder unklar: „Wichtige Information: Ihre Pflegekraft kann leider nicht kommen“)* |

## Feste Bausteine (überall gleich, am besten nicht pro Mail einzeln ändern)

Wenn du diese änderst, sag es dazu — ich ziehe die Änderung dann **zentral**
durch (sie betreffen alle Mails):

- **Header** — Primundus-Logo + Testsieger-Badge (oben)
- **Ilka-Signatur** — Foto, „Ilka Wysocki · Pflegeberaterin", Telefon,
  WhatsApp, Testsieger-Kasten (unten in jeder Mail)
- **Footer** — Adresse / Kontakt / Abmelde-Hinweis (ganz unten)

> Seit 17.09.2026 baut **eine** Funktion die Signaturkarte im Code: `project 3/lib/marta-karte.ts`
> (Anrufen + WhatsApp, Bewertungssterne, Faktenzeile mit Bestpreisgarantie). Die Kundenvorlagen
> hier zeigen noch die alte Ilka-Karte; 15/19 (Vermittler) sind die gerenderte Vermittler-Karte.

Den **Bereich dazwischen** (Body) kannst du frei umbauen.

**Handy-Breite (seit 11.09.2026):** Jede Mail muss bei 360 px ohne seitliches
Scrollen passen. Die Signatur schafft das nur mit drei Dingen, die beim
Umbauen nicht verloren gehen dürfen: Name/Rolle/Zeiten ohne `white-space:nowrap`
(Zeiten als zwei nowrap-Teile „Mo – So," / „8 – 20 Uhr"), die Klassen
`sig-siegel-*` am Testsieger-Kasten samt Media-Query `max-width: 480px` im
`<style>` und die Presselogos mit fester Breite + `max-width:100%`. Prüfen:
Mail in einem 360 px breiten Rahmen öffnen, `document.documentElement.scrollWidth`
muss 360 sein.

## Dynamische Stellen je Mail

Beispielwert → Bedeutung (Token beim Zurückbauen):

| Feld | Beispiel | Bedeutung |
|------|----------|-----------|
| `ANREDE` | Guten Tag Frau Wendt | Begrüßung aus Anrede + Nachname des Kunden |
| `VORNAME` | Barbara | Vorname der Pflegekraft |
| `NAME` | Barbara B. | Kurzname Pflegekraft (Vorname + Initial) |
| `FOTO` | (Bild / „BB"-Initialen) | Pflegekraft-Foto, sonst Initialen-Avatar |
| `ALTER` | 62 J. | Alter der Pflegekraft |
| `DEUTSCH` | B1-B2 | Deutsch-Level (CEFR, wie im Portal) |
| `BADGE` | Gold-Pflegekraft | Erfahrungs-Badge (nur Mail A/B/Interesse) |
| `ERFAHRUNG/EINSAETZE` | 6 Jahre · 14 Einsätze | nur Mail A/B/Interesse |
| `BIO` | „Ich betreue …" | AI-Beschreibung (nur Mail A/B/Interesse) |
| `PORTAL_URL` | Link hinter Buttons/Links | tokenisierter Magic-Link des Kunden |
| `PREIS` | Monatssatz / Eigenanteil | nur Eingangsbestätigung |
| `PATIENTENDATEN` | Name, Pflegegrad, … | nur Eingangsbestätigung (Tabelle) |

### Welche Mail nutzt was

| Datei | Dynamisch |
|-------|-----------|
| `01-eingangsbestaetigung` | ANREDE, PREIS, PATIENTENDATEN, PORTAL_URL |
| `02-nachfass-1` | ANREDE, PORTAL_URL (Text variiert je Fortschritt des Kunden) |
| `03-nachfass-2` | ANREDE, PORTAL_URL |
| `04-nachfass-3` | ANREDE (Antwort-Buttons via mailto) |
| `05-warum-primundus` | ANREDE, PORTAL_URL (sonst statischer Text) |
| `06-interesse-reminder` | ANREDE, NAME, VORNAME, FOTO, BADGE, ERFAHRUNG, BIO, PORTAL_URL |
| `07–10 bewerbung-reminder (1h/4h/12h/46h)` | ANREDE, NAME, VORNAME, FOTO, ALTER, DEUTSCH, PORTAL_URL — Text eskaliert je Stufe |
| `11-mailA-interesse` | ANREDE, NAME, VORNAME, FOTO, BADGE, ERFAHRUNG, BIO, PORTAL_URL |
| `12-mailB-bewerbung` | ANREDE, NAME, VORNAME, FOTO, BADGE, ERFAHRUNG, BIO, PORTAL_URL |
| `13-mailC-buchung` | ANREDE, NAME, VORNAME, FOTO, PORTAL_URL |
| `14-mailD-profil-erfasst` | ANREDE, PORTAL_URL (keine Pflegekraft) |
| `20-anreise` | ANREDE, NAME (Vor- + Nachname aus mamamia; die API liefert den Nachnamen heute nur als Initial, also „Ewa L.“ — Entmaskieren mit MM in Klärung), VORNAME, FOTO, STRASSE, PLZ_ORT, VERKEHRSMITTEL, ANKUNFT_DATUM, ANKUNFT_ZEIT (Zeile „Hinweis“ der Vorlage entfällt — dort stehen Busunternehmen + Disponenten-Nummer; Adresse fällt ohne Daten weg; bei „Eigene Anreise": „Hierhin reist {VORNAME} selbst an.") |
| `21-absage-nach-buchung` | ANREDE, NAME (wie in der Buchung, „Anna K."; ohne Namen „Ihre Pflegekraft hat …"). Neutraler Wortlaut, wenn der Grund nicht bei der Pflegekraft lag: „kann leider nicht zu Ihnen kommen. Das hat auch uns überrascht." |

## Wo es im Code lebt (für mich)

- **Reminder, Interesse-Reminder, Eingangsbestätigung, Nachfass 1–3,
  „Warum Primundus"** → `project 3/supabase/functions/send-scheduled-emails/index.ts`
- **Anreise** → `anreiseMail` in `project 3/supabase/functions/send-scheduled-emails/kundenMails.ts`
  (eingeplant von `/api/lead-event`, gemeldet von `supabase/functions/detect-caregiver-events`)
- **Absage nach der Buchung** (Registry #219, Schalter `ABSAGE_MAILS`) → `absageNachBuchungMail`, sonst wie Anreise
- **Mail A (Interesse), B (Bewerbung), C (Buchung), D (Profil erfasst)** →
  `project 3/lib/email.ts`
- **Bestätigung erneute Anfrage (Link + Code)** → `getRechnerBestaetigungTemplate` in
  `project 3/lib/email.ts`, verschickt aus `project 3/app/api/angebot-anfordern/route.ts`

## Hinweise zum Vergleichen

- Pflegekraft-**Foto** zeigt in diesen Beispielen teils Initialen („BB"), weil
  die Demo-Daten keine Foto-URL haben — in echt kommt das Foto.
- `11–13` (Mail A/B/C) haben noch die **alte** Box (Badge/Bio/Einsätze);
  `07–10` die **neue** kompakte Box (Foto · Alter · Deutsch · „Profil ansehen").
  Die Angleichung steht noch aus — gern als Teil deines Redesigns mitdenken.
