/*
 * Partnerprogramm (Registry #176): Mails an Partner und Team (ENTWURF) und die Versandregel des
 * Hauptschalters. Cross-Import des puren Moduls project 3/lib/partner-mails.ts (zieht
 * email-template.ts + marta-karte.ts mit, beide pur).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PARTNER_SENDE_OPTIONEN,
  anmeldelinkMail,
  freigeschaltetMail,
  neueAnfrageMail,
  praemieFaelligMail,
  teamAnmeldungMail,
  versandPlan,
} from '../../project 3/lib/partner-mails';

const QUELLE = readFileSync(join(__dirname, '..', '..', 'project 3', 'lib', 'partner-mails.ts'), 'utf8');
const PARTNER = { name: 'Max Muster', email: 'max@example.de' };
const BASIS = 'https://kostenrechner-staging.onrender.com';

describe('keine Lead-Daten in Partner-Mails', () => {
  it('das Modul importiert nichts aus der Lead-Verwaltung und kennt kein Lead-Objekt', () => {
    expect(QUELLE).not.toMatch(/from '\.\/lead-management'/);
    // Nur ein reiner Typ-Import aus ./email (EmailTemplate); keine Funktion bekommt `lead`.
    expect(QUELLE).toMatch(/import type \{ EmailTemplate \} from '\.\/email';/);
    expect(QUELLE).not.toMatch(/\blead\s*[:,)]/i);
  });

  it('„neue Anfrage“ nennt nur Kennung und Tag', () => {
    const m = neueAnfrageMail(PARTNER, 'E-7K3MX', '29.11.2026', `${BASIS}/partner`, BASIS);
    expect(m.subject).toBe('Neue Anfrage über Ihren Partner-Link');
    expect(m.text).toContain('Nummer E-7K3MX, 29.11.2026');
    expect(m.text).toContain('Den Stand sehen Sie im Partnerbereich.');
    expect(m.html).toContain(`${BASIS}/partner`);
    // Fünf Parameter: Partner, Kennung, Tag, Ziel, Basis. Kein Platz für Kundendaten.
    expect(neueAnfrageMail.length).toBe(5);
  });

  it('„Prämie fällig“ nennt Kennung und Betrag', () => {
    const m = praemieFaelligMail(PARTNER, 'E-7K3MX', 30000, `${BASIS}/partner`, BASIS);
    expect(m.text).toContain('für die Anfrage E-7K3MX ist Ihre Prämie von 300 € fällig');
    expect(m.text).toContain('Marta Kapcio');
    expect(praemieFaelligMail.length).toBe(5);
  });
});

describe('Vorlagen', () => {
  it('Anmeldelink: Knopf mit Link, Gültigkeit, Hinweis für Fremd-Anforderungen, Adresse in der Fußzeile', () => {
    const link = `${BASIS}/api/partner/anmelden?token=abc`;
    const m = anmeldelinkMail(PARTNER, link, BASIS);
    expect(m.subject).toContain('Anmeldelink');
    expect(m.html).toContain(link.replace(/&/g, '&amp;'));
    expect(m.text).toContain('Er gilt 30 Minuten und einmal.');
    expect(m.text).toContain('Haben Sie keinen Link angefordert?');
    expect(m.text.indexOf('Haben Sie keinen Link')).toBeGreaterThan(m.text.indexOf(link));
    expect(m.html).toContain('Diese E-Mail wurde versendet an: max@example.de');
    expect(m.html).not.toContain('{{EMAIL}}');
    expect(m.text.startsWith('Guten Tag Max Muster,')).toBe(true);
  });

  it('Anmeldelink an eine unbestätigte Adresse: ohne Namen (der Name kommt von wem auch immer das Formular ausfüllte)', () => {
    const m = anmeldelinkMail({ name: null, email: 'fremd@example.de' }, `${BASIS}/api/partner/anmelden?token=abc`, BASIS);
    expect(m.text.startsWith('Guten Tag,')).toBe(true);
    expect(m.html).toContain('Guten Tag,</p>');
  });

  it('Freigeschaltet: Code und Link zum Partnerbereich', () => {
    const m = freigeschaltetMail(PARTNER, 'K7M3QX', `${BASIS}/partner`, BASIS);
    expect(m.text).toContain('Ihr Partner-Code lautet K7M3QX');
    expect(m.html).toContain(`${BASIS}/partner`);
  });

  it('HTML ist maskiert', () => {
    const m = freigeschaltetMail({ name: '<script>x</script>', email: 'a@b.de' }, 'K7M3QX', `${BASIS}/partner`, BASIS);
    expect(m.html).not.toContain('<script>x</script>');
    expect(m.html).toContain('&lt;script&gt;');
  });

  it('Team-Mail: Name, Art, Adresse, Link zum Admin', () => {
    const m = teamAnmeldungMail({ name: 'Max\nMuster', email: 'max@example.de', art: 'Privatperson', erstelltAm: '29.11.2026, 10:00', adminUrl: `${BASIS}/admin/partner` });
    expect(m.subject).toBe('Neue Partner-Anmeldung: Max Muster');
    expect(m.text).toContain('E-Mail: max@example.de');
    expect(m.text).toContain(`${BASIS}/admin/partner`);
  });
});

describe('Versandregel', () => {
  it('aus ⇒ nichts', () => {
    expect(versandPlan('aus', 'max@example.de', 'test@example.de')).toEqual({ senden: false, grund: expect.stringContaining('aus') });
  });

  it('test ⇒ an die Testadresse mit Präfix', () => {
    expect(versandPlan('test', 'max@example.de', ' test@example.de ')).toEqual({ senden: true, an: 'test@example.de', betreffPraefix: '[TEST → max@example.de] ' });
  });

  it('test ohne Testadresse ⇒ kein Versand, sichtbarer Grund', () => {
    const p = versandPlan('test', 'max@example.de', undefined);
    expect(p.senden).toBe(false);
    if (!p.senden) expect(p.grund).toContain('PARTNER_MAILS_TEST_AN');
    expect(versandPlan('test', 'max@example.de', '  ').senden).toBe(false);
  });

  it('live ⇒ echte Adresse', () => {
    expect(versandPlan('live', 'max@example.de', 'test@example.de')).toEqual({ senden: true, an: 'max@example.de', betreffPraefix: '' });
  });

  it('nie BCC (Anmeldelinks dürfen nicht ins geteilte Postfach)', () => {
    expect(PARTNER_SENDE_OPTIONEN).toEqual({ skipBcc: true });
  });
});
