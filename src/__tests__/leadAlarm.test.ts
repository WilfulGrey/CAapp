import { describe, expect, it } from 'vitest';
import { ALARM_MAX_JE_STUNDE, alarmErlaubt, verloreneAnfrageMail } from '../../project 3/lib/lead-alarm';

describe('alarmErlaubt', () => {
  it('lässt höchstens ALARM_MAX_JE_STUNDE je Stunde durch, danach wieder', () => {
    const stempel: number[] = [];
    const t0 = Date.parse('2026-12-03T17:43:00Z');
    for (let i = 0; i < ALARM_MAX_JE_STUNDE; i++) expect(alarmErlaubt(stempel, t0 + i)).toBe(true);
    expect(alarmErlaubt(stempel, t0 + 60_000)).toBe(false);
    expect(alarmErlaubt(stempel, t0 + 3_600_001 + ALARM_MAX_JE_STUNDE)).toBe(true);
  });
});

describe('verloreneAnfrageMail', () => {
  const basis = {
    name: 'Erika Muster',
    email: 'kunde@example.com',
    telefon: '0171 1234567',
    careStartTiming: 'sofort',
    bruttopreis: 3050,
    quelle: 'rechner',
    fehler: 'Lead konnte nicht erstellt werden: Could not query the database for the schema cache. Retrying.',
  };

  it('trägt Kontaktdaten, Preis und Berliner Zeit', () => {
    const m = verloreneAnfrageMail(basis, new Date('2026-12-03T17:43:34Z'));
    expect(m.subject).toBe('🚨 Anfrage nicht gespeichert: Erika Muster – bitte zurückrufen');
    expect(m.text).toContain('E-Mail: kunde@example.com');
    expect(m.text).toContain('Telefon: 0171 1234567');
    expect(m.text).toContain('Betreuungsbeginn: Sofort');
    expect(m.text).toContain('Preis im Rechner: 3.050 € / Monat');
    expect(m.text).toContain('Zeit: 03.12.26, 18:43 Uhr');
  });

  it('fehlende Angaben heißen „nicht angegeben“, Eingaben werden im HTML escaped', () => {
    const m = verloreneAnfrageMail(
      { ...basis, name: '<b>x</b>', telefon: undefined, careStartTiming: undefined, bruttopreis: undefined },
      new Date(),
    );
    expect(m.text).toContain('Telefon: nicht angegeben');
    expect(m.text).toContain('Preis im Rechner: nicht bekannt');
    expect(m.html).not.toContain('<b>x</b>');
    expect(m.html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});
