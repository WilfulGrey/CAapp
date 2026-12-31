/**
 * Drei A/B-Tests, je Seite einer (Registry #232, Martin 31.12.2026: „Ja, bauen“). t1 und t2 ändern genau eine Stelle; t3
 * vergleicht seit dem 31.12.2026 nachmittags zwei ganze Fassungen (Registry #236, Martin: „Ja, bauen und starten“).
 *
 *   t1  Startseite, Text auf dem roten Knopf        zählt: Klick auf diesen Knopf      7 Tage
 *   t2  Kontaktseite, Überschrift                    zählt: Anfrage abgeschickt        14 Tage
 *   t3  Kundenportal, neue Fassung vor dem Speichern zählt: Patientenprofil gespeichert 28 Tage (src/lib/abTest.ts)
 *
 * DER SCHALTER ist `phase` (`laeuft` seit 31.12.2026, Martin: „Ich will, dass du mit dem Test sofort startest“):
 *   aus       alle sehen die alte Fassung, niemand wird zugeteilt; „Seite gesehen“ und der Knopf zählen anonym als `alt`
 *   leerlauf  zuteilen und zählen, beide Hälften sehen die alte Fassung (Probe der Zählung, eine Woche)
 *   laeuft    die Hälfte `neu` sieht die neue Fassung
 * Beim Einschalten `seit` auf den Tag des Starts setzen: Ab dort zählt der Ausgleich auf genau 50:50 und die Tagesansicht
 * (/admin/tests, lib/ab-auswertung.ts); entschieden wird nach vollen Tagen danach. Bei t3 darf eine Uhrzeit dabeistehen: Es
 * nehmen nur Anfragen ab dann teil, frühere Kunden kennen schon die heutige Fassung oder den ersten Test (nur ein Satz, am
 * 31.12. mittags). Für t3 muss `AB_T3_AN` in src/lib/abTest.ts mitgehen (Test abTests.test.ts).
 *
 * `?t1=neu`, `?t2=neu` (oder `=alt`) zeigen eine Fassung gezielt, auch bei `aus`; gezählt wird das in beiden
 * Tests des Rechners als `test`, im Portal (`?t3=`) gar nicht.
 * Kein React/Next, Root-Vitest importiert die Datei direkt.
 */
export type Haelfte = 'alt' | 'neu';
export type Phase = 'aus' | 'leerlauf' | 'laeuft';
export type TestId = 't1' | 't2' | 't3';
export type TestStand = { readonly phase: Phase; readonly seit: string };

export const AB_TESTS: Record<TestId, TestStand> = {
  t1: { phase: 'laeuft', seit: '2026-12-31' },
  t2: { phase: 'laeuft', seit: '2026-12-31' },
  t3: { phase: 'laeuft', seit: '2026-12-31T13:00:00+01:00' },
};

/** Neue Fassungen, Wortlaut von Martin freigegeben am 31.12.2026. Die alten stehen an ihrer Stelle (KNOPF_ANGEBOT, KONTAKT_FERTIG). */
export const NEU_STARTKNOPF = 'Pflegekräfte & Preis ansehen';
export const NEU_KONTAKT_TITEL = 'Nur noch Ihre Kontaktdaten, dann sehen Sie Preis und Pflegekräfte';

/** Was der Server der Seite mitgibt: `los` = gezählte Hälfte (null = nicht im Test), `zeigt` = was zu sehen ist. */
export type Zuteilung = { los: Haelfte | null; zeigt: Haelfte };
export type AbSeite = Record<'t1' | 't2', Zuteilung>;
export const OHNE_TEST: AbSeite = { t1: { los: null, zeigt: 'alt' }, t2: { los: null, zeigt: 'alt' } };

/** Erzwungene Hälfte aus der Adresse. */
export function zwang(search: string, test: TestId): Haelfte | null {
  const wert = new URLSearchParams(search).get(test);
  return wert === 'alt' || wert === 'neu' ? wert : null;
}

/** `neu` ist nur zu sehen, wenn der Test wirklich läuft; im Leerlauf sehen beide Hälften die alte Fassung. */
export const zuteilung = (stand: TestStand, los: Haelfte): Zuteilung => ({ los, zeigt: stand.phase === 'laeuft' ? los : 'alt' });
