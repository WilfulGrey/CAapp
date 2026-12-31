// Unsichtbare Messpunkte des Kundenportals (Registry #123, Martin 14.10.2026: „1,2,3 ja").
//
// Das Portal meldet sie über reportLeadEvent (src/lib/leadEvents.ts, dort dieselbe Liste MESSPUNKTE — ein Test
// vergleicht beide) an /api/lead-event. Sie sind REINE Aufzeichnung: Der Bridge-Endpoint nimmt sie in ALLOWED_EVENTS und
// NON_DEDUPED_EVENTS auf, aber nie in TEAM_NOTIFY_EVENTS, CUSTOMER_MAIL_EVENTS oder TRANSACTIONAL_MAIL_EVENTS, und er hat
// für sie keinen eigenen Zweig. Also keine Team-Mail, keine Kundenmail, kein Reminder, kein Status-Wechsel. Keine Edge
// Function liest sie (Offline-Conversions nur patient_data_saved bzw. die Buchung, Pausen- und Meilenstein-Listen sind
// feste Listen ohne diese Namen). Das Portal schickt sie zusätzlich mit `notify: false`.
//
// Nicht dedupliziert am Server: Das Portal meldet jeden Messpunkt einmal je Sitzung (Profil und Einladen je Pflegekraft,
// Häufige Fragen je Frage). Auswertung je Lead zählen, nicht Zeilen — wie patient_form_step (Registry #109/#122).
//
// metadata (keine Personendaten):
//   profil_geoeffnet        { caregiver_id, quelle: karte|liste|interesse|bewerbung|bearbeitet|gebucht|mail|sonstige, vor_speichern }
//   einladen_getippt        { caregiver_id, quelle: karte|interesse|profil, vor_speichern }
//   warum_geoeffnet         —   Pop-up „Warum erst die Pflegesituation?" (nur vor dem ersten Speichern)
//   bestpreis_geoeffnet     —   Pop-up Bestpreisgarantie
//   kosten_aufgeklappt      —   „Alle Kosten im Überblick"
//   faq_geoeffnet           { frage: kurzer Schlüssel, z. B. 'deutsch', 'ablauf' }
//   kalender_geoeffnet      —   Kalender des Startdatums im Patientenbogen
//   kalender_zu_ohne_datum  —   Kalender zu, kein Tag gewählt, Feld leer
//   formular_sichtbar       { schritt, vor_speichern }   erstes Feld des Patientenbogens zur Hälfte im Bild (Registry #132)
//   feld_beruehrt           { schritt, feld, vor_speichern }   Feld auf Seite 1 oder 3 angetippt; `feld` = data-field-Schlüssel
//   weiter_blockiert        { schritt, offen, vor_speichern }  „Weiter“/„Speichern“ mit offenen Pflichtfeldern (Schlüssel)
//   zur_pflegesituation     { quelle: kasten|warum|karte|schritte|frage|mail|stand|einladen_fenster|hauptknopf|oben, vor_speichern }  Knopf ins Formular
// Kernmessung (Registry #144, Martin 02.11.2026): zeigt, ob Kunden nicht tippen oder etwas bricht. Nur Klassen und Schlüssel.
//   weiter_getippt          { schritt, tipp, vor_speichern }   Tipp auf „Weiter“/„Speichern“, vor jeder Prüfung; tipp = 1…5 je Schritt
//   knopf_im_bild           { schritt, vor_speichern }         „Weiter“/„Speichern“ zur Hälfte im Bild
//   feld_gewaehlt           { schritt, feld, vor_speichern }   Feld wechselt durch den Kunden von leer auf belegt; `feld` = Schlüssel
//   hinweis_im_bild         { schritt, im_bild }               nach gestopptem „Weiter“: erstes rotes Feld 1 Sek. später zur Hälfte im Bild?
//   speichern_gestartet     { versuch, vor_speichern }         Pflichtangaben vollständig, Speichern beginnt
//   speichern_antwort       { versuch, ergebnis, fehler_art?, dauer_ms, vor_speichern }  ok|fehler|einsatzort|ohne_verbindung
//   portal_verlassen        { art, sekunden, schritt, formular_offen, vor_speichern }    art: versteckt|verlassen
//   portal_fehler           { art, name, text }                JS-Fehler; text ohne Adressen, Zahlen, Zitate (fehlerKurz)
//   portal_ladefehler       { quelle_laden }                   lead|sitzung|abgelaufen|kunde|pflegekraefte
//   pflegekraefte_geladen   { anzahl, mit_foto, dauer_ms, vor_speichern } erste Liste, dauer_ms ab Seitenstart; mit_foto = passend, offen,
//                           mit Foto (die Zahl in „5 von 267“, Registry #216)
// Pflegekräfte zuerst (Registry #145, Martin 03.11.2026): Vormerken vor dem Speichern, automatisches Einladen danach.
//   einladung_vorgemerkt    { caregiver_id }                   „Einladen“ vor dem Speichern, Pflegekraft vorgemerkt
//   einladung_nach_speichern { anzahl, ok }                     nach dem ersten Speichern: versucht / davon eingeladen
// `zur_pflegesituation` kennt dazu die Quelle `einladen_fenster` (Knopf im Fenster „{Name} einladen“).
// Minimal-Einstieg: `zur_pflegesituation` mit Quelle `hauptknopf` war vom 08. bis 13.11.2026 der feste Knopf „Bewerbungen
// erhalten“ im ersten Bild (Registry #147, mit #162 entfernt); seit Registry #163 (14.11.2026) ist es der grüne Knopf
// „Pflegesituation vervollständigen“ im Kasten unter der Liste. `oben` gibt es nur in der neuen Fassung des A/B-Tests
// (Registry #236): Knopf über den Pflegekräften; `hauptknopf` ist dort der Knopf darunter.
//   weitere_pflegekraefte   { seite, quelle? }                 Link „5 weitere Pflegekräfte anzeigen“ (Seite 1 oder 2); quelle: 'profil' =
//                           „Weitere Pflegekräfte ansehen“ im Profil (Registry #216)
// `portal_reopened` trägt zusätzlich geraet, browser, in_app, hoehe (Klassen, src/lib/messWerte.ts).
// `vor_speichern` = die Pflegesituation wurde noch nie gespeichert (Portal: !patientSaved && !schonAbgesendet).
export const MESSPUNKTE = [
  'profil_geoeffnet',
  'einladen_getippt',
  'warum_geoeffnet',
  'bestpreis_geoeffnet',
  'kosten_aufgeklappt',
  'faq_geoeffnet',
  'kalender_geoeffnet',
  'kalender_zu_ohne_datum',
  'formular_sichtbar',
  'feld_beruehrt',
  'weiter_blockiert',
  'zur_pflegesituation',
  'weiter_getippt',
  'knopf_im_bild',
  'feld_gewaehlt',
  'hinweis_im_bild',
  'speichern_gestartet',
  'speichern_antwort',
  'portal_verlassen',
  'portal_fehler',
  'portal_ladefehler',
  'pflegekraefte_geladen',
  'einladung_vorgemerkt',
  'einladung_nach_speichern',
  'weitere_pflegekraefte',
] as const;

export type Messpunkt = typeof MESSPUNKTE[number];
