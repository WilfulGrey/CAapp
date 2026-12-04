import { describe, it, expect } from 'vitest';
import { befundAus, weiter, wachhundMail } from '../../project 3/lib/wachhund';

const jetzt = Date.parse('2026-12-04T12:00:00Z');
const vor = (min: number) => new Date(jetzt - min * 60_000).toISOString();

describe('wachhund', () => {
  it('Befund nur über der Grenze, nie gelaufene Modi zählen nicht', () => {
    expect(befundAus([{ mode: 'events', last_ok_at: vor(4) }, { mode: 'retry', last_ok_at: vor(16) }], jetzt)).toBeNull();
    expect(befundAus([{ mode: 'events', last_ok_at: null }, { mode: 'batch', last_ok_at: vor(999) }], jetzt)).toBeNull();
    expect(befundAus([{ mode: 'events', last_ok_at: vor(12) }, { mode: 'retry', last_ok_at: vor(30) }], jetzt))
      .toBe('Listonosz steht: Modus events seit 12 min ohne erfolgreichen Lauf, Modus retry seit 30 min ohne erfolgreichen Lauf');
  });

  it('Mail erst nach zwei schlechten Prüfungen, einmal, dann „läuft wieder“', () => {
    let s = { schlecht: 0, gemeldet: false };
    const schritte: Array<string | null> = [];
    for (const b of ['x', null, 'x', 'x', 'x', null, null]) {
      const r = weiter(s, b);
      s = r.stand;
      schritte.push(r.mail);
    }
    expect(schritte).toEqual([null, null, null, 'gestoert', null, 'laeuft', null]);
  });

  it('Mailtext nennt den Befund und die Berliner Zeit', () => {
    const m = wachhundMail('gestoert', 'Supabase antwortet nicht: <503>', new Date(jetzt));
    expect(m.subject).toContain('gestört');
    expect(m.text).toContain('Supabase antwortet nicht: <503> (04.12.26, 13:00 Uhr).');
    expect(m.html).toContain('&lt;503&gt;');
  });
});
