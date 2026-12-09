import { describe, it, expect } from 'vitest';
import {
  geburtsjahre, GEBURTSJAHR_MAX, GEBURTSJAHR_MIN,
  TRANSFER, hebenAus, FAMILIE_WO, familieNaheAus, EINKAUF_WER, einkaeufeAus, mitAbgeleitetenFeldern,
} from '../components/portal/pflegesituation';

describe('geburtsjahre: list of birth years in the Pflegesituation form', () => {
  it('opens on this year minus 75: older years below, younger years above, newest first', () => {
    const { juenger, aelter } = geburtsjahre(2026);
    expect(aelter[0]).toBe('1951');
    expect(aelter[aelter.length - 1]).toBe(String(GEBURTSJAHR_MIN));
    expect(juenger[0]).toBe(String(GEBURTSJAHR_MAX));
    expect(juenger[juenger.length - 1]).toBe('1952');
  });

  it('covers every year between the limits exactly once', () => {
    const { juenger, aelter } = geburtsjahre(2026);
    const alle = [...juenger, ...aelter];
    expect(alle).toHaveLength(GEBURTSJAHR_MAX - GEBURTSJAHR_MIN + 1);
    expect(new Set(alle).size).toBe(alle.length);
    expect(alle).toEqual([...alle].sort((a, b) => Number(b) - Number(a)));
  });

  it('moves with the calendar year and stays inside the limits', () => {
    expect(geburtsjahre(2030).aelter[0]).toBe('1955');
    expect(geburtsjahre(2090)).toEqual({ juenger: [], aelter: geburtsjahre(2090).aelter });
    expect(geburtsjahre(2090).aelter[0]).toBe(String(GEBURTSJAHR_MAX));
    expect(geburtsjahre(1990).aelter).toEqual([String(GEBURTSJAHR_MIN)]);
  });
});

// The customer answers yes/no; how exactly is asked by the adviser. Her answer only stays while it fits the yes/no.
describe('yes/no that belongs to an adviser answer', () => {
  it('lift: every answer of the list maps to yes or no, no answer to nothing', () => {
    expect(TRANSFER.map(hebenAus)).toEqual(['Nein', 'Nein', 'Ja', 'Ja', 'Ja']);
    expect(hebenAus('')).toBe('');
  });

  it('family nearby (up to 20 km) and shopping', () => {
    expect(FAMILIE_WO.map(familieNaheAus)).toEqual(['Ja', 'Ja', 'Ja', 'Nein']);
    expect(familieNaheAus('')).toBe('');
    expect(EINKAUF_WER.map(einkaeufeAus)).toEqual(['Ja', 'Nein', 'Nein']);
    expect(einkaeufeAus('')).toBe('');
  });

  it('a person who walks without help is saved with "no lift needed", a given answer stays', () => {
    const form = (p: Record<string, string>) => p as unknown as Parameters<typeof mitAbgeleitetenFeldern>[0];
    expect(mitAbgeleitetenFeldern(form({ mobilitaet: 'Selbstständig mobil', heben: '' })).heben).toBe('Nein');
    expect(mitAbgeleitetenFeldern(form({ mobilitaet: 'Rollatorfähig', heben: '' })).heben).toBe('');
    expect(mitAbgeleitetenFeldern(form({ mobilitaet: 'Rollatorfähig', heben: 'Ja' })).heben).toBe('Ja');
  });
});
