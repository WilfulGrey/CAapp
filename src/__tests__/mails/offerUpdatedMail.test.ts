import { describe, it, expect, vi } from 'vitest';

// lib/email.ts zieht über lead-management einen Supabase-Client beim Import (nur Attrappe).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://attrappe.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'attrappe';
});
import { getOfferUpdatedEmailTemplate } from '../../../project 3/lib/email';

// „Aktualisiertes Angebot" (offer_updated) trägt seit T-3570 auch den Anreisebonus der Familie (bonus_updated):
// hinzugefügt / geändert / entfällt, allein oder neben dem Preisblock.

const PORTAL = 'https://kundenportal.primundus.de/?token=tok';
const lead = { id: 'l1', email: 'k@example.com', vorname: 'Anna', nachname: 'Müller', anrede_text: 'Frau', token: 'tok' } as any;
const B = { schnitt: '4,9', anzahl: 126 };
const sichtbar = (h: string) => h.replace(/<(style|head)[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');

function sauber(t: { subject: string; html: string; text: string }) {
  for (const f of [t.html, t.text, t.subject]) expect(f).not.toMatch(/undefined|NaN|null|\[object Object\]/);
  expect(t.subject).toBe('Ihr aktualisiertes Betreuungsangebot');
  expect(t.html).toContain(PORTAL);
  expect(t.text).toContain(PORTAL);
}

describe('Mail „Aktualisiertes Angebot"', () => {
  it('nur Preis: Wortlaut wie bisher, kein Bonus', () => {
    const t = getOfferUpdatedEmailTemplate(lead, { oldBruttopreis: 3200, newBruttopreis: 3450, newEigenanteil: 1200 }, PORTAL, B);
    sauber(t);
    const s = sichtbar(t.html);
    expect(s).toContain('Dadurch ändert sich der monatliche Gesamtpreis Ihres Angebots');
    expect(s).toContain('3.200 € /Monat');
    expect(s).toContain('3.450 € /Monat');
    expect(s).toContain('Aktualisiertes Angebot ansehen →');
    expect(s).not.toContain('Anreisebonus');
    expect(t.text).toContain('Bisher: 3.200 €/Monat\nNeu: 3.450 €/Monat');
  });

  it('Bonus hinzugefügt', () => {
    const t = getOfferUpdatedEmailTemplate(lead, { bonus: { alt: null, neu: 100 } }, PORTAL, B);
    sauber(t);
    const s = sichtbar(t.html);
    expect(s).toContain('Für die Anreise Ihrer Pflegekraft wurde ein einmaliger Anreisebonus von 100 € hinzugefügt.');
    expect(s).toContain('Ihr monatlicher Preis bleibt unverändert.');
    expect(s).toContain('kein Bonus');
    expect(s).toContain('100 € einmalig');
    expect(s).toContain('Zum Kundenportal →');
    expect(s).not.toContain('/Monat');
    expect(t.text).toContain('Anreisebonus bisher: kein Bonus\nAnreisebonus neu: 100 € einmalig');
  });

  it('Bonus geändert', () => {
    const t = getOfferUpdatedEmailTemplate(lead, { bonus: { alt: 100, neu: 150 } }, PORTAL, B);
    sauber(t);
    expect(sichtbar(t.html)).toContain('Der einmalige Anreisebonus für die Anreise Ihrer Pflegekraft wurde von 100 € auf 150 € geändert.');
    expect(t.text).toContain('Anreisebonus bisher: 100 €\nAnreisebonus neu: 150 € einmalig');
  });

  it('Bonus entfällt', () => {
    const t = getOfferUpdatedEmailTemplate(lead, { bonus: { alt: 150, neu: null } }, PORTAL, B);
    sauber(t);
    const s = sichtbar(t.html);
    expect(s).toContain('Der einmalige Anreisebonus von 150 € für die Anreise Ihrer Pflegekraft entfällt.');
    expect(s).toContain('entfällt');
    expect(t.text).toContain('Anreisebonus neu: entfällt');
  });

  it('Preis und Bonus zusammen: beide Blöcke, Preis-Einleitung, kein „bleibt unverändert"', () => {
    const t = getOfferUpdatedEmailTemplate(lead, { oldBruttopreis: 3200, newBruttopreis: 3450, bonus: { alt: null, neu: 99.5 } }, PORTAL, B);
    sauber(t);
    const s = sichtbar(t.html);
    expect(s).toContain('3.450 € /Monat');
    expect(s).toContain('Anreisebonus von 99,50 € hinzugefügt');
    expect(s).not.toContain('bleibt unverändert');
    expect(s).toContain('Aktualisiertes Angebot ansehen →');
  });
});
