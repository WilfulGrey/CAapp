/*
 * Partnerprogramm (Registry #176): Team-Mail „Neuer Lead“ trägt die Zeile „Empfohlen von“ (maskiert,
 * nicht doppelt in „Zusätzliche Daten“), und der Rechner trägt den Code durch — Quelltext-Wächter
 * für MultiStepForm/AnalyticsProvider (wie rechnerPortalLook.test.ts).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// lib/email.ts zieht über lead-management einen Supabase-Client beim Import (nur Attrappe).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://attrappe.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'attrappe';
});
import { getTeamNotificationTemplate } from '../../project 3/lib/email';
import { empfohlenVonZeile } from '../../project 3/lib/partner-zuordnung';

const lead = { id: 'l1', email: 'k@example.com', vorname: 'Anna', nachname: 'Müller', anrede_text: 'Frau', telefon: '0170', status: 'angebot_requested', kalkulation: {}, token: 'tok' } as never;

describe('Team-Mail „Neuer Lead“', () => {
  it('Zeile „Empfohlen von“ unter „Kam über“, maskiert, nicht noch einmal unter „Zusätzliche Daten“', () => {
    const m = getTeamNotificationTemplate(lead, 'angebot_requested', { quelle: 'rechner', partner: 'Partner K7M3QX · Anfrage <E-7K3MX>' });
    expect(m.html).toContain('<td><strong>Empfohlen von</strong></td><td>Partner K7M3QX · Anfrage &lt;E-7K3MX&gt;</td>');
    expect(m.html).not.toContain('<td><strong>partner</strong></td>');
    expect(m.text).toContain('Empfohlen von: Partner K7M3QX · Anfrage <E-7K3MX>');
    expect(m.text).not.toMatch(/^partner: /m);
  });

  it('ohne Namen des Partners (die Mail kann per Standard-BCC bei mamamia landen)', () => {
    expect(empfohlenVonZeile({ art: 'neu', code: 'K7M3QX', kennung: 'E-7K3MX', praemie_moeglich: true, ausschluss_grund: null })).toBe('Partner K7M3QX · Anfrage E-7K3MX');
  });

  it('ohne Partner keine Zeile', () => {
    const m = getTeamNotificationTemplate(lead, 'angebot_requested', { quelle: 'rechner' });
    expect(m.html).not.toContain('Empfohlen von');
    expect(m.text).not.toContain('Empfohlen von');
  });

  it('Zeilentexte: Ausschluss mit Grund, schon zugeordnet, unbekannter Code', () => {
    expect(empfohlenVonZeile({ art: 'neu', code: 'K7M3QX', kennung: 'E-7K3MX', praemie_moeglich: false, ausschluss_grund: 'bestandskunde' })).toBe('Partner K7M3QX · Anfrage E-7K3MX – keine Prämie: Bestandskunde');
    expect(empfohlenVonZeile({ art: 'vorhanden', code: 'K7M3QX', kennung: 'E-7K3MX', praemie_moeglich: true, ausschluss_grund: null })).toBe('Partner K7M3QX · Anfrage E-7K3MX (schon zugeordnet)');
    expect(empfohlenVonZeile({ art: 'unbekannt', code: 'ZZZZZZ' })).toBe('Partner-Code ZZZZZZ unbekannt oder gesperrt, nicht zugeordnet');
    expect(empfohlenVonZeile(null)).toBeNull();
  });
});

describe('Rechner trägt den Code (Quelltext)', () => {
  const p3 = join(__dirname, '..', '..', 'project 3');
  const formular = readFileSync(join(p3, 'components', 'calculator', 'MultiStepForm.tsx'), 'utf8');
  const provider = readFileSync(join(p3, 'components', 'AnalyticsProvider.tsx'), 'utf8');
  const analytics = readFileSync(join(p3, 'lib', 'analytics.ts'), 'utf8');

  it('AnalyticsProvider merkt den Code beim ersten Aufruf', () => {
    expect(provider).toContain('partnerCodeMerken();');
  });

  it('die Absendung schickt partnerCode mit', () => {
    expect(formular).toContain('...(partnerCode() ? { partnerCode: partnerCode() } : {}),');
  });

  it('alle drei Absende-Wege legen im Testmodus eine Probe-Anfrage an statt eines Leads', () => {
    expect(formular.match(/if \(partnerTestRef\.current\) \{ probeAnfrageSenden\(partnerTestRef\.current\); return; \} \/\/ Testmodus: Probe-Anfrage statt Lead/g)).toHaveLength(3);
    expect(formular).toContain('{partnerTest && <PartnerTestHinweis code={partnerTest} />}');
    // Die Absendung meldet den Testmodus nur, wenn er bestätigt ist; 409 zeigt den Testmodus-Hinweis
    expect(formular).toContain('...(partnerTestRef.current ? { partnerTest: true } : {}),');
    expect(formular).toContain('if (response.status === 409) throw new TestmodusFehler();');
  });

  it('p steht NICHT in AD_PARAM_KEYS (kein Weg über analytics_sessions oder Klick-IDs an leads)', () => {
    const block = analytics.slice(analytics.indexOf('const AD_PARAM_KEYS'), analytics.indexOf('] as const', analytics.indexOf('const AD_PARAM_KEYS')));
    expect(block).not.toMatch(/'p'/);
    expect(block).not.toMatch(/'ptest'/);
  });
});
