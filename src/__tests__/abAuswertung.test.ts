/*
 * Tagesansicht der A/B-Tests (/admin/tests, Registry #232): Was zählt an welchem Tag in welcher Hälfte, und wann ist nach
 * der vorher festgelegten Regel Schluss? Geprüft an `project 3/lib/ab-auswertung.ts`. Alle Personen erfunden.
 */
import { describe, expect, it } from 'vitest';
import { jetztWert, jeTag, MESSLATTE, PLAN, septemberTest, striche, verlauf, type AEreignis, type ALead, type Seite, type ZaehlerZeile, type Zahlen } from '../../project 3/lib/ab-auswertung';
import { tagPlus } from '../../project 3/lib/wachstum';

const START = '2026-12-31';
const z = (tag: string, ereignis: string, variante: string, anzahl: number, stunde = 12): ZaehlerZeile => ({ tag, stunde, ereignis, variante, anzahl });
const lead = (id: string, created_at: string, mehr: Partial<ALead> = {}): ALead => ({ id, created_at, ist_test: false, source: 'rechner', email: 'familie@beispiel.de', vorname: 'A', nachname: 'B', ...mehr });
const e = (lead_id: string, event_type: string, created_at: string, metadata: Record<string, unknown> = {}): AEreignis => ({ lead_id, event_type, created_at, metadata });
/** Stand seit dem Start, wie die Route ihn rechnet. */
const stand = (seite: Seite, zaehler: ZaehlerZeile[], leads: ALead[], ereignisse: AEreignis[], bis: string, seit = START) =>
  jeTag(striche(seite, zaehler, leads, ereignisse, { seit }), PLAN[seite].werte.length, START, bis);

describe('Startseite und Kontaktseite', () => {
  it('zählt Besucher und Klicks aus der Strichliste, nur die eigenen Hälften und erst ab dem Start', () => {
    const t = stand('start', [
      z('2026-12-30', 'seite_gesehen', 't1_alt', 99), z(START, 'seite_gesehen', 't1_alt', 5), z(START, 'seite_gesehen', 't1_neu', 4), z(START, 'seite_gesehen', 't1_neu', 1, 13),
      z(START, 'seite_gesehen', 'alt', 50), z(START, 'seite_gesehen', 'test', 7), z(START, 'schritt_1', 't1_neu', 9), z(START, 'kontaktseite_gesehen', 't2_neu', 3),
      z(START, 'startknopf_geklickt', 't1_alt', 2), z('2027-01-01', 'seite_gesehen', 't1_alt', 10), z('2027-01-01', 'startknopf_geklickt', 't1_neu', 6),
    ], [], [], '2027-01-02');
    expect(t).toEqual([
      { tag: START, alt: [5, 2, 0, 0], neu: [5, 0, 0, 0] },
      { tag: '2027-01-01', alt: [15, 2, 0, 0], neu: [5, 6, 0, 0] },
      { tag: '2027-01-02', alt: [15, 2, 0, 0], neu: [5, 6, 0, 0] },
    ]);
  });
  it('Anfragen und Profile: jeder echte neue Kunde einmal, mit der Hälfte seiner ersten Anfrage und am richtigen Tag', () => {
    const leads = [
      lead('a', '2026-12-31T15:00:00+00:00'), lead('b', '2026-12-31T23:30:00+00:00'), lead('alt-kunde', '2026-11-02T10:00:00+00:00'),
      lead('test', '2026-12-31T15:00:00+00:00', { ist_test: true }), lead('intern', '2026-12-31T15:00:00+00:00', { email: 'x@primundus.de' }), lead('ohne', '2026-12-31T15:00:00+00:00'),
    ];
    const ereignisse = [
      e('a', 'kontakt_variante', '2026-12-31T15:00:01+00:00', { test_arm: 't1_neu', test_arm_kontakt: 't2_alt' }),
      e('a', 'kontakt_variante', '2027-01-01T09:00:00+00:00', { test_arm: 't1_alt', test_arm_kontakt: 't2_neu' }), // schickt noch einmal ab
      e('a', 'patient_data_saved', '2027-01-02T10:00:00+00:00'), e('a', 'patient_data_saved', '2027-01-03T10:00:00+00:00'),
      e('b', 'kontakt_variante', '2026-12-31T23:30:01+00:00', { test_arm: 't1_alt', test_arm_kontakt: 't2_neu' }), // in Berlin schon Neujahr
      e('alt-kunde', 'kontakt_variante', '2027-01-01T10:00:00+00:00', { test_arm: 't1_neu' }),
      e('test', 'kontakt_variante', '2026-12-31T15:00:01+00:00', { test_arm: 't1_neu' }), e('intern', 'kontakt_variante', '2026-12-31T15:00:01+00:00', { test_arm: 't1_neu' }),
      e('ohne', 'kontakt_variante', '2026-12-31T15:00:01+00:00', {}), e('ohne', 'patient_data_saved', '2027-01-01T10:00:00+00:00'),
    ];
    expect(stand('start', [], leads, ereignisse, '2027-01-02').map((t) => [t.alt.slice(2), t.neu.slice(2)])).toEqual([[[0, 0], [1, 0]], [[1, 0], [1, 0]], [[1, 0], [1, 1]]]);
    expect(stand('kontakt', [], leads, ereignisse, '2027-01-02').map((t) => [t.alt.slice(2), t.neu.slice(2)])).toEqual([[[1, 0], [0, 0]], [[1, 0], [1, 0]], [[1, 1], [1, 0]]]);
  });
});

describe('Messlatte: Werte von vor den Tests', () => {
  it('Durchschnitt und Bestwert sind fest (Martin 31.12.2026: „immer verankert“)', () => {
    expect(Object.values(MESSLATTE).map((m) => [m.schnitt, m.best])).toEqual([[40.5, 50.7], [22.3, 25.7], [45.4, 47.6]]);
  });
  it('„Jetzt“ auf der Startseite: jeder Weg in die Fragen, nur Google, beide Hälften, erst ab 100 Besuchern', () => {
    const g = (ereignis: string, variante: string, anzahl: number, quelle = 'google', tag = START) => ({ ...z(tag, ereignis, variante, anzahl), quelle });
    const zeilen = [g('seite_gesehen', 't1_alt', 60), g('seite_gesehen', 't1_neu', 39), g('schritt_1', 't1_alt', 20), g('schritt_1', 't1_neu', 30), g('startknopf_geklickt', 't1_neu', 9),
      g('seite_gesehen', 't1_alt', 500, 'sonst'), g('schritt_1', 'alt', 70), g('schritt_1', 'test', 70), g('seite_gesehen', 't1_alt', 80, 'google', '2026-12-30')];
    const jetzt = new Date('2027-01-05T10:00:00Z');
    expect(jetztWert('start', zeilen, [], [], jetzt, { seit: START })).toBeNull();
    expect(jetztWert('start', [...zeilen, g('seite_gesehen', 't1_neu', 1)], [], [], jetzt, { seit: START })).toBe(50);
  });
  it('„Jetzt“ auf der Kontaktseite: neue Google-Kunden je Google-Besucher am Formular', () => {
    const leads = [lead('a', '2027-01-01T10:00:00+00:00', { gclid: 'x' }), lead('b', '2027-01-01T10:00:00+00:00', { utm_source: 'google' }), lead('c', '2027-01-01T10:00:00+00:00')];
    const ab = leads.map((l) => e(l.id, 'kontakt_variante', '2027-01-01T10:00:01+00:00', { test_arm_kontakt: 't2_neu' }));
    expect(jetztWert('kontakt', [{ ...z(START, 'kontaktseite_gesehen', 't2_alt', 50), quelle: 'google' }], leads, ab, new Date('2027-01-05T10:00:00Z'), { seit: START })).toBe(4);
  });
  it('„Jetzt“ im Portal: nur Kunden, die ihre 7 Tage hatten, und nur Profile aus diesen 7 Tagen', () => {
    const ids = Array.from({ length: 20 }, (_, i) => `k${i}`);
    const leads = [...ids, 'frisch'].map((id) => lead(id, '2027-01-01T09:00:00+00:00'));
    const ereignisse = [...ids.map((id) => e(id, 'ab_test_portal', '2027-01-01T10:00:00+00:00', { haelfte: 'alt' })), e('frisch', 'ab_test_portal', '2027-01-07T10:00:00+00:00', { haelfte: 'neu' }),
      e('k0', 'patient_data_saved', '2027-01-02T10:00:00+00:00'), e('k1', 'patient_data_saved', '2027-01-08T09:00:00+00:00'), e('k2', 'patient_data_saved', '2027-01-09T10:00:00+00:00'), e('frisch', 'patient_data_saved', '2027-01-07T11:00:00+00:00')];
    expect(jetztWert('portal', [], leads, ereignisse, new Date('2027-01-10T10:00:00Z'), { seit: START })).toBe(10);
    expect(jetztWert('portal', [], leads, ereignisse, new Date('2027-01-08T09:00:00Z'), { seit: START })).toBeNull();
  });
});

describe('Kundenportal', () => {
  it('jeder Kunde in seiner ersten Hälfte; angefangen heißt erste Antwort, nicht nur berührt', () => {
    const leads = [lead('a', '2026-12-31T14:00:00+00:00'), lead('b', '2026-12-31T14:00:00+00:00'), lead('c', '2026-12-31T14:00:00+00:00'), lead('t', '2026-12-31T14:00:00+00:00', { vorname: 'Test' })];
    const zu = (id: string, haelfte: string, um = '2026-12-31T15:00:00+00:00') => e(id, 'ab_test_portal', um, { test: 't3', haelfte });
    const t = stand('portal', [], leads, [
      zu('a', 'neu'), zu('a', 'alt', '2027-01-01T08:00:00+00:00'), zu('b', 'alt'), zu('c', 'neu'), zu('t', 'neu'), zu('unbekannt', 'neu'),
      zu('b', 'neu', '2026-12-31T12:00:00+00:00'), // vor dem Start
      e('a', 'feld_gewaehlt', '2026-12-31T16:00:00+00:00', { vor_speichern: true }), e('a', 'patient_data_saved', '2027-01-01T09:00:00+00:00'),
      e('b', 'feld_beruehrt', '2026-12-31T16:00:00+00:00'), e('b', 'patient_form_step', '2026-12-31T16:00:00+00:00', { step: 0 }), e('b', 'patient_form_step', '2027-01-01T16:00:00+00:00', { step: 1 }),
      e('c', 'feld_gewaehlt', '2026-12-31T14:30:00+00:00', { vor_speichern: true }), // vor der Zuteilung
      e('c', 'patient_data_saved', '2027-01-01T20:00:00+00:00'),
    ], '2027-01-01', '2026-12-31T14:00:00+01:00');
    expect(t).toEqual([{ tag: START, alt: [1, 0, 0], neu: [2, 1, 0] }, { tag: '2027-01-01', alt: [1, 1, 0], neu: [2, 2, 2] }]);
  });
});

describe('Entscheidung nach der festen Regel', () => {
  /** Jeden Tag derselbe Zuwachs; `heute` ist `tage` Tage nach dem Start und noch nicht zu Ende. */
  const lauf = (seite: Seite, tage: number, alt: Zahlen, neu: Zahlen) => {
    const T = Array.from({ length: tage + 1 }, (_, i) => ({ tag: tagPlus(START, i), alt: alt.map((n) => n * (i + 1)), neu: neu.map((n) => n * (i + 1)) }));
    const v = verlauf(PLAN[seite], T, tagPlus(START, tage));
    return { ergebnis: v.ergebnis, tag: v.tage.length - 1, bis: v.bis, ende: v.ende, urteile: v.tage.map((t) => t.urteil) };
  };
  it('Startseite: vorher nur „weiter“, nach 7 vollen Tagen Schluss, nicht schon am laufenden siebten Tag', () => {
    expect(lauf('start', 7, [30, 10, 1, 0], [30, 14, 1, 0])).toEqual({ ergebnis: null, tag: 7, bis: '2027-01-07', ende: '2027-01-14', urteile: ['start', ...Array(7).fill('weiter')] });
    expect(lauf('start', 8, [30, 10, 1, 0], [30, 14, 1, 0])).toMatchObject({ ergebnis: 'neu', tag: 7, bis: '2027-01-07' });
    expect(lauf('start', 8, [30, 10, 1, 0], [30, 11, 1, 0])).toMatchObject({ ergebnis: 'alt', tag: 7 }); // nur 8 Klicks mehr
  });
  it('Startseite: mehr Klicks, aber weniger Anfragen läuft 7 Tage länger', () => {
    expect(lauf('start', 9, [30, 10, 2, 0], [30, 14, 1, 0])).toMatchObject({ ergebnis: null, bis: '2027-01-14' });
    expect(lauf('start', 15, [30, 10, 2, 0], [30, 14, 1, 0])).toMatchObject({ ergebnis: 'alt', tag: 14 });
  });
  it('zu wenige Besucher: es wird erst entschieden, wenn genug da waren', () => {
    expect(lauf('start', 9, [15, 5, 1, 0], [15, 8, 1, 0])).toMatchObject({ ergebnis: null, bis: '2027-01-09' }); // Tag 7: 240, Tag 8: 270
    expect(lauf('start', 10, [15, 5, 1, 0], [15, 8, 1, 0])).toMatchObject({ ergebnis: 'neu', tag: 9 }); // Tag 9: 300
    expect(lauf('portal', 40, [0, 0, 0], [0, 0, 0])).toMatchObject({ ergebnis: null });
  });
  it('Kontaktseite: nach 7 Tagen nur bei großem Abstand, sonst nach 14', () => {
    expect(lauf('kontakt', 8, [13, 5, 2, 1], [13, 7, 4, 1])).toMatchObject({ ergebnis: 'neu', tag: 7 }); // 16 mehr
    expect(lauf('kontakt', 8, [13, 5, 4, 1], [13, 7, 2, 1])).toMatchObject({ ergebnis: 'alt', tag: 7 }); // 16 weniger
    expect(lauf('kontakt', 8, [13, 5, 3, 1], [13, 7, 4, 1])).toMatchObject({ ergebnis: null, bis: '2027-01-14', ende: '2027-01-14' }); // 8 mehr
    expect(lauf('kontakt', 15, [13, 5, 3, 1], [13, 7, 4, 1])).toMatchObject({ ergebnis: 'neu', tag: 14 }); // 15 mehr
    expect(lauf('kontakt', 15, [13, 5, 3, 2], [13, 7, 4, 1])).toMatchObject({ ergebnis: 'alt', tag: 14 }); // weniger Profile
  });
  it('Kundenportal: 14 Tage bei großem Abstand, sonst 28; Neu braucht immer 10 fertige Profile mehr (Registry #236)', () => {
    expect(lauf('portal', 15, [3, 2, 1], [3, 2, 2])).toMatchObject({ ergebnis: 'neu', tag: 14 });
    expect(lauf('portal', 29, [3, 2, 1], [3, 2, 1])).toMatchObject({ ergebnis: 'alt', tag: 28 });
    /** Fertige Profile am Ende: `mehr` = Vorsprung von Neu, nach 14 Tagen und nach 28. */
    const schluss = (nach14: number, nach28: number) => {
      const tage = Array.from({ length: 30 }, (_, i) => ({ tag: tagPlus(START, i), alt: [3 * (i + 1), 0, 20], neu: [3 * (i + 1), 0, 20 + (i < 14 ? 0 : i < 28 ? nach14 : nach28)] }));
      const v = verlauf(PLAN.portal, tage, tagPlus(START, 29));
      return [v.ergebnis, v.tage.length - 1];
    };
    expect([schluss(9, 9), schluss(9, 10), schluss(10, 0), schluss(-5, 10), schluss(-6, 0)])
      .toEqual([['alt', 28], ['neu', 28], ['neu', 14], ['neu', 28], ['alt', 14]]);
  });
});

it('Historie: der Test vom September zählt nur seine Stunden und nur den Ablauf ohne Preisseite', () => {
  const t = septemberTest(
    [z('2026-09-19', 'schritt_1', 'alt', 5, 10), z('2026-09-19', 'schritt_1', 'alt', 7, 11), z('2026-09-20', 'schritt_1', 'stufen', 4), z('2026-09-24', 'schritt_1', 'stufen', 9, 16), z('2026-09-20', 'abgeschickt', 'alt', 3)],
    [lead('a', '2026-09-20T10:00:00+00:00'), lead('b', '2026-09-20T10:00:00+00:00'), lead('spaet', '2026-09-24T15:00:00+00:00')],
    [e('a', 'kontakt_variante', '2026-09-20T10:00:00+00:00', { variante: 'stufen', ablauf: 'alt' }), e('a', 'patient_data_saved', '2026-10-02T10:00:00+00:00'),
      e('b', 'kontakt_variante', '2026-09-20T10:00:00+00:00', { variante: 'alt', ablauf: 'preis' }), e('spaet', 'kontakt_variante', '2026-09-24T15:00:00+00:00', { variante: 'alt', ablauf: 'alt' })],
  );
  expect(t.at(0)).toEqual({ tag: '2026-09-19', alt: [7, 0, 0], neu: [0, 0, 0] });
  expect(t.at(1)).toEqual({ tag: '2026-09-20', alt: [7, 0, 0], neu: [4, 1, 1] }); // das spätere Profil gehört zum Tag der Anfrage
  expect(t.at(-1)).toEqual({ tag: '2026-09-24', alt: [7, 0, 0], neu: [4, 1, 1] });
});
