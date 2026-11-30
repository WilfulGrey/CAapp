/*
 * Partnerprogramm (Registry #176): Neu-Prüfung beim Zuordnen („nur neue Familien“).
 * Cross-Import des puren Moduls project 3/lib/partner-zuordnung.ts.
 */
import { describe, expect, it } from 'vitest';
import { EIGENE_ABSENDUNG_TOLERANZ_MS, neuPruefung, type NeuPruefungEingabe } from '../../project 3/lib/partner-zuordnung';

const JETZT = new Date('2026-06-01T12:00:00.000Z');
const tageVorher = (n: number) => new Date(JETZT.getTime() - n * 24 * 3600 * 1000).toISOString();

const basis = (teil: Partial<NeuPruefungEingabe> = {}): NeuPruefungEingabe => ({
  leadId: 'neu',
  leadEmail: 'familie@example.com',
  partnerEmail: 'partner@example.com',
  isNew: true,
  angefragtAm: JETZT,
  leads: [{ id: 'neu', email: 'familie@example.com', status: 'angebot_requested', created_at: new Date(JETZT.getTime() + 300).toISOString() }],
  annahmenLeadIds: [],
  jobs: [],
  anfrageEreignisse: [{ lead_id: 'neu', event_type: 'angebot_requested', created_at: new Date(JETZT.getTime() + 400).toISOString() }],
  fbLeads: [],
  ...teil,
});

const NEU = { praemie_moeglich: true, ausschluss_grund: null };

describe('neue Familie', () => {
  it('ganz neue Adresse ⇒ Prämie möglich (eigene Ereignisse zählen nicht)', () => {
    expect(neuPruefung(basis())).toEqual(NEU);
  });

  it('Uhrabweichung: eigenes Ereignis kurz VOR dem festgehaltenen Zeitpunkt zählt nicht', () => {
    const e = basis({ anfrageEreignisse: [{ lead_id: 'neu', event_type: 'angebot_requested', created_at: new Date(JETZT.getTime() - EIGENE_ABSENDUNG_TOLERANZ_MS + 1000).toISOString() }] });
    expect(neuPruefung(e)).toEqual(NEU);
  });
});

describe('schon bekannt (90 Tage, E21)', () => {
  it('isNew trotz nicht_interessiert-Altlead in den 90 Tagen ⇒ schon_bekannt', () => {
    const e = basis({
      leads: [
        ...basis().leads,
        { id: 'alt', email: 'Familie@Example.com', status: 'nicht_interessiert', created_at: tageVorher(30) },
      ],
    });
    expect(neuPruefung(e)).toEqual({ praemie_moeglich: false, ausschluss_grund: 'schon_bekannt' });
  });

  it('Altlead vor 91 Tagen ohne spätere Anfrage ⇒ neu', () => {
    const e = basis({ leads: [...basis().leads, { id: 'alt', email: 'familie@example.com', status: 'nicht_interessiert', created_at: tageVorher(91) }] });
    expect(neuPruefung(e)).toEqual(NEU);
  });

  it('Altlead vor 91 Tagen, aber erneute Anfrage vor 20 Tagen ⇒ schon_bekannt', () => {
    const e = basis({
      leads: [...basis().leads, { id: 'alt', email: 'familie@example.com', status: 'nicht_interessiert', created_at: tageVorher(200) }],
      anfrageEreignisse: [...basis().anfrageEreignisse, { lead_id: 'alt', event_type: 'angebot_requested_duplicate', created_at: tageVorher(20) }],
    });
    expect(neuPruefung(e).ausschluss_grund).toBe('schon_bekannt');
  });

  it('isNew = false, Lead vor 10 Tagen angelegt ⇒ schon_bekannt', () => {
    const e = basis({ isNew: false, leads: [{ id: 'neu', email: 'familie@example.com', status: 'angebot_requested', created_at: tageVorher(10) }] });
    expect(neuPruefung(e).ausschluss_grund).toBe('schon_bekannt');
  });

  it('isNew = false, Lead vor 120 Tagen, nur die eigene Absendung jetzt ⇒ neu', () => {
    const e = basis({
      isNew: false,
      leads: [{ id: 'neu', email: 'familie@example.com', status: 'angebot_requested', created_at: tageVorher(120) }],
      anfrageEreignisse: [
        { lead_id: 'neu', event_type: 'angebot_requested', created_at: tageVorher(120) },
        { lead_id: 'neu', event_type: 'angebot_requested_duplicate', created_at: new Date(JETZT.getTime() + 200).toISOString() },
      ],
    });
    expect(neuPruefung(e)).toEqual(NEU);
  });

  it('Facebook-Formular derselben Adresse in den 90 Tagen ⇒ schon_bekannt, ältere nicht', () => {
    expect(neuPruefung(basis({ fbLeads: [{ email: 'FAMILIE@example.com', created_time: tageVorher(5) }] })).ausschluss_grund).toBe('schon_bekannt');
    expect(neuPruefung(basis({ fbLeads: [{ email: 'familie@example.com', created_time: tageVorher(95) }] }))).toEqual(NEU);
    expect(neuPruefung(basis({ fbLeads: [{ email: 'andere@example.com', created_time: tageVorher(5) }] }))).toEqual(NEU);
  });

  it('ilike-Treffer mit anderer Adresse (PostgREST liest * als %) zählt nicht', () => {
    const e = basis({ leads: [...basis().leads, { id: 'fremd', email: 'familieX@example.com', status: 'angebot_requested', created_at: tageVorher(3) }] });
    expect(neuPruefung(e)).toEqual(NEU);
  });
});

describe('Bestandskunde (jemals, E11)', () => {
  it('Vertrag jemals (auch vor Jahren) ⇒ bestandskunde', () => {
    const e = basis({ leads: [...basis().leads, { id: 'alt', email: 'familie@example.com', status: 'vertrag_abgeschlossen', created_at: tageVorher(900) }] });
    expect(neuPruefung(e)).toEqual({ praemie_moeglich: false, ausschluss_grund: 'bestandskunde' });
  });

  it('betreuung_beauftragt ⇒ bestandskunde', () => {
    const e = basis({ leads: [...basis().leads, { id: 'alt', email: 'familie@example.com', status: 'betreuung_beauftragt', created_at: tageVorher(400) }] });
    expect(neuPruefung(e).ausschluss_grund).toBe('bestandskunde');
  });

  it('Annahme oder gebuchter Job mit Pflegekraft ⇒ bestandskunde; abgeschlossen ohne Pflegekraft nicht', () => {
    const alt = { id: 'alt', email: 'familie@example.com', status: 'nicht_interessiert', created_at: tageVorher(400) };
    expect(neuPruefung(basis({ leads: [...basis().leads, alt], annahmenLeadIds: ['alt'] })).ausschluss_grund).toBe('bestandskunde');
    expect(neuPruefung(basis({ leads: [...basis().leads, alt], jobs: [{ lead_id: 'alt', status: 'abgeschlossen', pflegekraft: 'Anna' }] })).ausschluss_grund).toBe('bestandskunde');
    expect(neuPruefung(basis({ leads: [...basis().leads, alt], jobs: [{ lead_id: 'alt', status: 'abgeschlossen', pflegekraft: null }] }))).toEqual(NEU);
    // Annahme eines fremden Leads zählt nicht
    expect(neuPruefung(basis({ annahmenLeadIds: ['irgendwer'] }))).toEqual(NEU);
  });

  it('Bestandskunde geht vor schon_bekannt', () => {
    const e = basis({ leads: [...basis().leads, { id: 'alt', email: 'familie@example.com', status: 'vertrag_abgeschlossen', created_at: tageVorher(10) }] });
    expect(neuPruefung(e).ausschluss_grund).toBe('bestandskunde');
  });
});

describe('Selbstempfehlung', () => {
  it('Lead-Adresse gleich Partner-Adresse (ohne Groß/klein) ⇒ selbst', () => {
    expect(neuPruefung(basis({ partnerEmail: ' Familie@Example.COM ' }))).toEqual({ praemie_moeglich: false, ausschluss_grund: 'selbst' });
  });

  it('selbst geht vor bestandskunde', () => {
    const e = basis({ partnerEmail: 'familie@example.com', annahmenLeadIds: ['neu'] });
    expect(neuPruefung(e).ausschluss_grund).toBe('selbst');
  });
});
