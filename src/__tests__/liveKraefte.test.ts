import { describe, expect, it } from 'vitest';
import {
  type LiveKraft,
  OHNE_FILTER,
  erfahrungZeile,
  filtere,
  heuteBerlin,
  liesAntwort,
  standText,
  startZeile,
  weitereText,
} from '../../project 3/lib/live-kraefte';

// Seite kostenrechner.primundus.de/live (Martin 09.12.2026). Erfundene Testdaten.

function kraft(p: Partial<LiveKraft> & { nr: number }): LiveKraft {
  return {
    vorname: 'Testa', alter: 55, deutsch: 'Mittel', erfahrungJahre: 7,
    fotoUrl: 'https://cdn.example/foto.jpg', verfuegbarAb: '2026-12-15', fuehrerschein: false, preis: 2500,
    ...p,
  };
}

describe('liesAntwort', () => {
  it('Fehler der Funktion ⇒ null, keine Ersatzliste', () => {
    expect(liesAntwort({ kraefte: [], stand: null, fehler: true })).toBeNull();
    expect(liesAntwort(null)).toBeNull();
    expect(liesAntwort({ stand: 'x' })).toBeNull();
  });
  it('wirft kaputte Einträge raus, behält gültige', () => {
    const a = liesAntwort({
      kraefte: [kraft({ nr: 1 }), { ...kraft({ nr: 2 }), fotoUrl: 'http://unsicher' }, { ...kraft({ nr: 3 }), deutsch: 'Sehr gut' }],
      stand: '2026-12-09T13:12:00Z',
    });
    expect(a?.kraefte.map((k) => k.nr)).toEqual([1]);
    expect(a?.stand).toBe('2026-12-09T13:12:00Z');
  });
});

describe('filtere', () => {
  const liste = [
    kraft({ nr: 1, deutsch: 'Grund', verfuegbarAb: '2026-12-01' }),
    kraft({ nr: 2, deutsch: 'Mittel', fuehrerschein: true, verfuegbarAb: '2026-12-28' }),
    kraft({ nr: 3, deutsch: 'Gut', fuehrerschein: true, verfuegbarAb: '2027-01-10' }),
  ];
  const heute = '2026-12-09';
  it('ohne Filter alle', () => {
    expect(filtere(liste, OHNE_FILTER, heute)).toHaveLength(3);
  });
  it('Deutsch genau die Stufe', () => {
    expect(filtere(liste, { ...OHNE_FILTER, deutsch: 'Mittel' }, heute).map((k) => k.nr)).toEqual([2]);
  });
  it('Führerschein', () => {
    expect(filtere(liste, { ...OHNE_FILTER, fuehrerschein: true }, heute).map((k) => k.nr)).toEqual([2, 3]);
  });
  it('Start: sofort / in 2 Wochen / in 4 Wochen', () => {
    expect(filtere(liste, { ...OHNE_FILTER, start: 'sofort' }, heute).map((k) => k.nr)).toEqual([1]);
    expect(filtere(liste, { ...OHNE_FILTER, start: '2wochen' }, heute).map((k) => k.nr)).toEqual([1]);
    expect(filtere(liste, { ...OHNE_FILTER, start: '4wochen' }, heute).map((k) => k.nr)).toEqual([1, 2]);
  });
});

describe('Wortlaut', () => {
  it('Start: Vergangenheit = ab sofort, sonst Datum', () => {
    expect(startZeile('2026-12-01', '2026-12-09')).toBe('Start ab sofort');
    expect(startZeile('2026-12-09', '2026-12-09')).toBe('Start ab sofort');
    expect(startZeile('2027-01-05', '2026-12-09')).toBe('Start ab 05.01.');
  });
  it('Erfahrung wie im Portal, ohne Angabe keine Zeile', () => {
    expect(erfahrungZeile(0)).toBeNull();
    expect(erfahrungZeile(1)).toBe('1 Jahr Erfahrung');
    expect(erfahrungZeile(12)).toBe('12 Jahre Erfahrung');
  });
  it('weitere', () => {
    expect(weitereText(1)).toBe('1 weitere Pflegekraft anzeigen');
    expect(weitereText(10)).toBe('10 weitere Pflegekräfte anzeigen');
  });
  it('Stand in deutscher Zeit', () => {
    const jetzt = new Date('2026-12-09T15:00:00Z');
    expect(standText('2026-12-09T13:12:00Z', jetzt)).toBe('Stand: heute, 14:12 Uhr');
    expect(standText('2026-12-08T13:12:00Z', jetzt)).toBe('Stand: 08.12., 14:12 Uhr');
    expect(standText(null, jetzt)).toBeNull();
  });
  it('heute in Berlin, auch kurz nach Mitternacht', () => {
    expect(heuteBerlin(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10');
  });
});
