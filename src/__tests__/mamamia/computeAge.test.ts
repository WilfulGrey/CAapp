import { describe, expect, it } from 'vitest';
import { computeAge as imPortal } from '../../lib/mamamia/badge';
import { computeAge as inFunktionen } from '../../../supabase/functions/_shared/erfahrung';
import { computeAge as inMails } from '../../../project 3/supabase/functions/send-scheduled-emails/alter';

const am = (j: number, m: number, t: number) => new Date(j, m - 1, t, 12);

const faelle: Array<[string, string | null, number | null, Date, number]> = [
  ['Geburtstag morgen', '1962-09-10', 1962, am(2026, 9, 9), 63],
  ['Geburtstag heute', '1962-09-10', 1962, am(2026, 9, 10), 64],
  ['31. Dezember', '1970-05-05', 1970, am(2026, 12, 31), 56],
  ['1. Januar: niemand wird über Nacht älter', '1970-05-05', 1970, am(2027, 1, 1), 56],
  ['nur Jahrgang bekannt', null, 1970, am(2026, 7, 1), 56],
  ['Jahrgang als 1. Januar gespeichert', '1970-01-01', 1970, am(2027, 1, 1), 57],
  ['mit Uhrzeit', '1962-09-10T00:00:00.000000Z', null, am(2026, 9, 10), 64],
  ['Geburtstag gilt vor dem Jahrgang', '1985-06-15', 1990, am(2026, 7, 1), 41],
  ['kaputter Geburtstag', 'kaputt', 1970, am(2026, 7, 1), 56],
  ['nichts bekannt', null, null, am(2026, 7, 1), 0],
  ['Vorgabe 2024 statt Geburtstag', '2024-01-01', 2024, am(2026, 7, 1), 0],
  ['17', '2008-07-02', 2008, am(2026, 7, 1), 0],
  ['18', '2008-07-01', 2008, am(2026, 7, 1), 18],
  ['79', '1946-07-02', 1946, am(2026, 7, 1), 79],
  ['80', '1946-07-01', 1946, am(2026, 7, 1), 0],
  ['über 100', '1920-01-01', 1920, am(2026, 7, 1), 0],
  ['Tippfehler im Jahrgang', null, 47442980, am(2026, 7, 1), 0],
];

describe('computeAge (Registry #235)', () => {
  it.each(faelle)('%s', (_name, geburtstag, jahrgang, heute, alter) => {
    expect(imPortal(geburtstag, jahrgang, heute)).toBe(alter);
    expect(inFunktionen(geburtstag, jahrgang, heute)).toBe(alter);
    expect(inMails(geburtstag, jahrgang, heute)).toBe(alter);
  });
});
