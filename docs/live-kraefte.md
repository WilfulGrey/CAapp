# Primundus LIVE — Seite mit den Pflegekräften der Hot-Liste

**Warum (Martin, 09.12.2026):** Die eigene Facebook-Gruppe „24-Stunden-Pflege –
aktuell verfügbare Pflegekräfte“ verlinkt auf eine Seite, die zeigt, wer gerade
frei ist: „das live bauen auf der Website und dort die Pflegekräfte aus den
Monolithen holen, die jetzt auf der Hot-Liste sind, also Hot Flag haben“.
Ein Ziel: den Rechner starten. Adresse: `https://kostenrechner.primundus.de/live`.

| | |
|---|---|
| Function | `supabase/functions/live-kraefte` — anonym, `GET` → `{ kraefte, stand }`, `POST {"stats":true}` → nur Zählwerte. Agentur-Login wie `kraefte-vorschau`, 10-Minuten-Cache. Auswahl in `auswahl.ts` |
| Seite | `project 3/app/live/page.tsx` (statisch, `noindex`, Serifenschrift für den Preis) + `components/live/LiveSeite.tsx` (lädt im Browser) + `lib/live-kraefte.ts` (Prüfung der Antwort, Filter, Wortlaut) |
| Knopf | „Angebot einholen →“ (seit Registry #196; vorher „Ihren Preis berechnen →“) → `/?start=1&src=live` (Rechner öffnet sofort). Der Tipp merkt sich Vorname + Foto-Link der Kraft in sessionStorage `pm_live_kraft` (`lib/live-kraft.ts`, 30 Minuten gültig). utm-Werte der Gruppen-Links hält der Rechner selbst (`_prim_ad_params`, `lib/analytics.ts`) |
| Rechner | Registry #196: kommt man von einer Karte, zeigen alle Fragen statt Martas Kopf das Foto der Kraft, „Betreuung mit {Vorname} anfragen“ und darunter Martas Zeile `MINI_ABLAUF` (`EinleitungKraftPortal` in `FormularPortal.tsx`); der Kontakt-Schritt bleibt wie beim normalen Start ohne Gesicht. Bis zum Abend des 09.12. galt das nur für Frage 1. Abgelaufener Foto-Link ⇒ Anfangsbuchstabe. Kein „Ihr Angebot für {Vorname}“: das Angebot rechnet sich aus den Antworten, das Portal zeigt die Kräfte aus dem Abgleich (die Kraft nur, wenn der Abgleich sie liefert). **Name in der Anfrage:** der Rechner schickt `liveKraft` (Vorname) und `liveKraftAlter` an `/api/angebot-anfordern`, der Server prüft beides (`liveKraftVornameSicher`: nur Buchstaben; `liveKraftAlterSicher`: ganze Zahl 18–99), schreibt das Ereignis `live_kraft` und die Zeile „Angefragte Pflegekraft: {Vorname}, {Alter} Jahre (Karte auf der LIVE-Seite)“ in die Team-Mail. Das Alter steht dabei, weil Vornamen bei ca. 245 Kräften doppelt vorkommen. Weg über die utm-Felder bewusst nicht genommen — sie zählen im Daily als Kanal |
| Hilfe | Kopf rechts „Hilfe“ öffnet den Hilfe-Dialog des Rechners; sein Knopf führt hier nach `/?start=1&src=live-hilfe` (Prop `zumRechner`) |
| Messung | Ereignisse `live/live_seite_geladen` (`anzahl`) und `live/live_rechner_klick` (`nr`, `deutsch`, `preis`) — nur mit Analytics-Einwilligung wie alles im Rechner |

## Auswahl (auswahl.ts)

1. mamamia `CaregiversWithPagination(filters: { is_hot: true, gender: "female",
   only_unblocked_statuses: true, germany_skills: [level_1, level_2, level_3] })`,
   400 je Seite, Deckel 10 Seiten. Die Server-Filter sparen nur Daten; die
   Funktion prüft alles noch einmal selbst.
2. **Verfügbarkeit höchstens 14 Tage alt** (`update_availability_at`, Martin:
   „die gerade aktuell die Verfügbarkeit haben, die nicht älter ist, ich sage
   mal 14 Tage“). Der mamamia-Filter `availability_updated_from` liest dagegen
   das CaregiverLog — bewusst nicht benutzt, damit Spalte und Regel dieselbe
   Quelle haben.
3. **Start spätestens in 60 Tagen** (`available_from`), wie „gerade verfügbar“
   in der Rechner-Vorschau. Unter „Aktuell verfügbare Pflegekräfte“ stünde
   sonst eine Kraft mit Start in fünf Monaten.
4. Nur Betreuerinnen (Preis für Betreuer nicht entschieden), nur die drei
   Stufen, die der Rechner kennt (level_0 und level_4 hätten keinen richtigen
   Preis), nur mit Foto (`avatar_retouched_promo`, sonst `avatar_retouched`,
   nie das rohe `avatar`), Vorname und Startdatum, ohne Sperre.
5. Reihenfolge wie im Portal seit Registry #166: Jahre Erfahrung, dann Einsätze
   über uns, dann der frühere Start. Jahre höchstens 25 und passend zum Alter
   (`_shared/erfahrung.ts`, Registry #233).

**Preis** = `pricing_config`: Grundpreis + Aufschlag „weiblich“ + Aufschlag der
Deutsch-Stufe (09.12.2026: 2.250 / 2.500 / 2.700 €). Kein eingebauter Ersatzpreis:
Ist die Tabelle nicht lesbar, antwortet die Funktion mit `fehler: true`, und die
Seite sagt, dass die Liste gerade nicht lädt.

**Nach außen** gehen Vorname, Alter, Deutsch-Stufe, Jahre Erfahrung, Startdatum,
Führerschein ja/nein, Foto-Link und Preis. Keine mamamia-id (nur `nr` = Platz),
kein Nachname, kein Geburtsdatum.

**Foto-Links** sind signierte S3-Links (30 Minuten, siehe kraefte-vorschau.md).
Ist die Seite länger als 15 Minuten offen, lädt der nächste Filter- oder
„weitere“-Tipp die Liste neu. Die Fotos laufen nicht durch `next/image`: Das
Verkleinern hat den Rechner-Server schon über 512 MB getrieben (next.config.js).

**Stand 09.12.2026 (Prod):** Hot-Liste 2.968 Kräfte; nach Server-Filter 1.165;
davon Verfügbarkeit ≤ 14 Tage und Start ≤ 60 Tage: **245** (Gut 120, Mittel 86,
Grund 39; 90 mit Führerschein). Zählwerte jederzeit:

```bash
curl -s -X POST https://ycdwtrklpoqprabtwahi.supabase.co/functions/v1/live-kraefte \
  -H "apikey: $ANON" -H "Authorization: Bearer $ANON" -d '{"stats":true}'
```

## Seite

Look „Fassung 5“ (Martin 09.12.: rechteckige Fotos, Preis und Knopf unten):
Kopf wie im Kundenportal (Logo + „Hilfe“), Überschrift mit Zahl, „Stand: heute,
HH:MM Uhr“, Filter-Chips **Alle · Deutsch ▾ · Führerschein · Start ▾** (Deutsch =
genau die Stufe; Start = sofort / in 2 Wochen / in 4 Wochen), drei Karten, dann
je 10 weitere. Karte: Foto 96 × 124, „Vorname, Alter“, „N Jahre Erfahrung“,
„Deutsch Stufe“, „Start ab TT.MM.“ (Datum in der Vergangenheit = „Start ab
sofort“), dann „Betreuung mit Vorname kostet / ab X € im Monat / für eine Person,
inklusive Steuern und Sozialabgaben“ und der Knopf. Unten „Dazu kommen 125 €
Reisekosten je Fahrt.“ Keine weiteren Sätze (Martin: nur Pflegekräfte, Filter,
Knöpfe).

## Deploy

Funktion vor dem Merge auf Prod: `supabase functions deploy live-kraefte
--project-ref ycdwtrklpoqprabtwahi --use-api` (Repo-Wurzel), Staging ebenso mit
`--project-ref taggpiwpwthgpcmaiqjw`. **Noch nicht in CI:** `live-kraefte` fehlt in
der Deploy-Liste und als Testjob in `.github/workflows/test.yml` — der Token, der
diesen PR gepusht hat, durfte Workflow-Dateien nicht ändern. Nachtrag als eigener
PR: Job `deno tests (live-kraefte)` wie `deno-kraefte-vorschau` und `live-kraefte`
in die Schleife „Deploy functions to STAGING“.
