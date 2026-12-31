/**
 * Drei A/B-Tests, je Seite einer, je Test genau eine Änderung (Registry #232, Martin 31.12.2026: „Ja, bauen“).
 *
 *   t1  Startseite, Text auf dem roten Knopf        zählt: Klick auf diesen Knopf      7 Tage
 *   t2  Kontaktseite, Überschrift                    zählt: Anfrage abgeschickt        14 Tage
 *   t3  Kundenportal, Satz über den Pflegekräften    zählt: Patientenprofil gespeichert 28 Tage (Text: src/lib/abTest.ts)
 *
 * DER SCHALTER ist `phase`, und er steht auf `aus`:
 *   aus       alle sehen die alte Fassung, niemand wird zugeteilt; „Seite gesehen“ und der Knopf zählen anonym als `alt`
 *   leerlauf  zuteilen und zählen, beide Hälften sehen die alte Fassung (Probe der Zählung, eine Woche)
 *   laeuft    die Hälfte `neu` sieht die neue Fassung
 * Beim Wechsel der Phase `seit` auf den ersten vollen Tag setzen: Nur ab dort zählt der Ausgleich auf genau 50:50, und bei
 * t3 nehmen nur Anfragen ab diesem Tag teil. Für t3 muss `AB_T3_AN` in src/lib/abTest.ts mitgehen (Test abTests.test.ts).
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
  t1: { phase: 'aus', seit: '2027-01-19' },
  t2: { phase: 'aus', seit: '2027-01-19' },
  t3: { phase: 'aus', seit: '2027-01-19' },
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
