// @vitest-environment node
/**
 * Bridge /api/lead-event — `bonus_updated` aus dem SA-Portal (T-3570).
 *
 * Anreisebonus, den die Familie zahlt: Ereignis in lead_events und dieselbe Kundenmail wie offer_updated
 * („Aktualisiertes Angebot") mit dem Bonus statt des Preises. notify:false oder Bonus der Agentur ⇒ nur Aufzeichnung.
 * Echter Handler mit Supabase-Attrappe (Muster: leadEventMesspunkte.test.ts); keine echte Mail.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendEmail = vi.fn(async (..._a: unknown[]) => ({ success: true }));
const offerTemplate = vi.fn((..._a: unknown[]) => ({ subject: 'Ihr aktualisiertes Betreuungsangebot', html: 'h', text: 't' }));

const { nextServer } = vi.hoisted(() => ({
  nextServer: () => ({
    NextResponse: {
      json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }),
    },
  }),
}));
vi.mock('next/server', () => nextServer());
vi.mock('../../project 3/node_modules/next/server', () => nextServer());
vi.mock('@/lib/email', () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
  getTeamNotificationTemplate: vi.fn(() => ({ subject: 's', html: 'h', text: 't' })),
  buildCustomerCaregiverMailWithInlinePhoto: vi.fn(),
  getPatientDataSavedEmailTemplate: vi.fn(),
  getOfferUpdatedEmailTemplate: (...a: unknown[]) => offerTemplate(...a),
}));
vi.mock('@/lib/vertrag', () => ({ buildVertragAttachmentPdf: vi.fn(), formatSignedAtBerlin: vi.fn() }));
vi.mock('@/lib/portal-url', () => ({ appendJobParam: vi.fn((u: string) => u), PORTAL_BASIS: 'https://kundenportal.test' }));
vi.mock('@/lib/quiet-hours', () => ({ sendezeitIso: vi.fn() }));
vi.mock('@/lib/erinnerungsplan', () => ({ erinnerungsplan: vi.fn(() => []), reservierungsEnde: vi.fn() }));
vi.mock('@/lib/portal-schutz', () => ({ testphaseUmleitung: vi.fn(() => null) }));
vi.mock('@/lib/empfaenger', () => ({ kundenEmpfaenger: vi.fn(() => ({ to: 'kunde@example.com', cc: [] })) }));
vi.mock('@/lib/bewertungen-stand', () => ({ holeBewertungsStand: vi.fn(async () => ({ schnitt: '4,9', anzahl: 126 })) }));
vi.mock('@/lib/memlog', () => ({ withMem: (_name: string, fn: unknown) => fn }));
vi.mock('@/lib/messpunkte', async () => import('../../project 3/lib/messpunkte'));
vi.mock('@/lib/absage-mail-liste', async () => import('../../project 3/lib/absage-mail-liste'));
vi.mock('@/lib/absage-team-mail', async () => import('../../project 3/lib/absage-team-mail'));
vi.mock('@/lib/oeffentliche-ereignisse', async () => import('../../project 3/lib/oeffentliche-ereignisse'));
vi.mock('@/lib/wieder-oeffnen', async () => import('../../project 3/lib/wieder-oeffnen'));

type Zugriff = { tabelle: string; art: string; daten?: unknown };
let zugriffe: Zugriff[] = [];
const LEAD = { id: 'lead-1', token: 'tok-1', email: 'kunde@example.com', vorname: 'A', nachname: 'B', status: 'angebot_requested' };

function kette(tabelle: string) {
  let art = 'select';
  const ergebnis = () => {
    if (tabelle === 'leads' && art === 'select') return { data: LEAD, error: null };
    return { data: art === 'select' ? [] : null, error: null };
  };
  const k: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'filter', 'order', 'limit', 'gte', 'lt', 'is', 'neq', 'not', 'match']) k[m] = () => k;
  for (const m of ['insert', 'update', 'upsert', 'delete']) {
    k[m] = (d?: unknown) => { art = m; zugriffe.push({ tabelle, art, daten: d }); return k; };
  }
  k.maybeSingle = async () => ergebnis();
  k.single = async () => ergebnis();
  k.then = (ok: (v: unknown) => unknown, nok?: (e: unknown) => unknown) => Promise.resolve(ergebnis()).then(ok, nok);
  return k;
}
function supabaseAttrappe() {
  return {
    createClient: () => ({
      from: (tabelle: string) => kette(tabelle),
      rpc: async () => ({ data: null, error: null }),
      storage: { from: () => { throw new Error('kein Storage'); } },
    }),
  };
}
vi.mock('@supabase/supabase-js', () => supabaseAttrappe());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supabaseAttrappe());

import { POST } from '../../project 3/app/api/lead-event/route';

type Antwort = { body: unknown; status: number };
const senden = async (body: Record<string, unknown>) => {
  const a = await (POST as unknown as (r: unknown) => Promise<Antwort>)({ json: async () => body, headers: new Headers() });
  await new Promise((r) => setTimeout(r, 20)); // Mail läuft fire-and-forget nach der Antwort
  return a;
};
const meta = (amount_old: unknown, amount_new: unknown, paid_by = 'customer') =>
  ({ source: 'sa-portal', job_offer_id: 33915, amount_old, amount_new, paid_by });

beforeEach(() => {
  zugriffe = [];
  sendEmail.mockClear();
  offerTemplate.mockClear();
});

describe('lead-event: bonus_updated (T-3570)', () => {
  for (const [name, alt, neu] of [['hinzugefügt', null, 100], ['geändert', 100, 150], ['entfernt', 150, null]] as const) {
    it(`${name}: Ereignis + Mail „Aktualisiertes Angebot" mit Bonus ${alt} → ${neu}, ohne Preis`, async () => {
      const antwort = await senden({ token: 'tok-1', event: 'bonus_updated', metadata: meta(alt, neu), notify: true });
      expect(antwort).toEqual({ body: { ok: true }, status: 200 });
      expect(zugriffe).toContainEqual({
        tabelle: 'lead_events', art: 'insert',
        daten: { lead_id: 'lead-1', event_type: 'bonus_updated', mamamia_job_offer_id: null, metadata: meta(alt, neu) },
      });
      expect(offerTemplate).toHaveBeenCalledTimes(1);
      expect(offerTemplate.mock.calls[0][1]).toMatchObject({ oldBruttopreis: null, newBruttopreis: null, bonus: { alt, neu } });
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(sendEmail.mock.calls[0][0]).toBe('kunde@example.com');
    });
  }

  it('entfernt als Betrag 0 gemeldet ⇒ Mail „entfällt"', async () => {
    await senden({ token: 'tok-1', event: 'bonus_updated', metadata: meta(100, 0), notify: true });
    expect(offerTemplate.mock.calls[0][1]).toMatchObject({ bonus: { alt: 100, neu: null } });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('notify:false ⇒ nur Aufzeichnung, keine Mail', async () => {
    await senden({ token: 'tok-1', event: 'bonus_updated', metadata: meta(null, 100), notify: false });
    expect(zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert')).toHaveLength(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('nicht dedupliziert: zweite Änderung = zweite Zeile und zweite Mail', async () => {
    await senden({ token: 'tok-1', event: 'bonus_updated', metadata: meta(null, 100), notify: true });
    await senden({ token: 'tok-1', event: 'bonus_updated', metadata: meta(100, 150), notify: true });
    expect(zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert')).toHaveLength(2);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  for (const [name, m] of [
    ['Bonus der Agentur', meta(null, 100, 'agency')],
    ['Betrag 0', meta(null, 0)],
    ['kein Betrag', meta(null, null)],
    ['unverändert', meta(100, 100)],
    ['Betrag kein Zahlwert', meta(null, 'hundert')],
  ] as const) {
    it(`${name} ⇒ Ereignis ja, Mail nein`, async () => {
      await senden({ token: 'tok-1', event: 'bonus_updated', metadata: m, notify: true });
      expect(zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert')).toHaveLength(1);
      expect(sendEmail).not.toHaveBeenCalled();
    });
  }

  it('offer_updated wie bisher: Preis ohne Bonus', async () => {
    await senden({ token: 'tok-1', event: 'offer_updated', notify: true,
      metadata: { old_bruttopreis: 3200, new_bruttopreis: 3450, new_eigenanteil: 1200, changed: [] } });
    expect(offerTemplate.mock.calls[0][1]).toMatchObject({ oldBruttopreis: 3200, newBruttopreis: 3450, newEigenanteil: 1200, bonus: null });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('offer_updated ohne Eigenanteil (null) ⇒ keine Zeile „0 €/Monat"', async () => {
    await senden({ token: 'tok-1', event: 'offer_updated', notify: true,
      metadata: { old_bruttopreis: 3200, new_bruttopreis: 3450, new_eigenanteil: null, changed: [] } });
    expect(offerTemplate.mock.calls[0][1]).toMatchObject({ newEigenanteil: null });
  });

  it('offer_updated ohne alten Preis (null) ⇒ kein „Bisher 0 €", keine Mail', async () => {
    await senden({ token: 'tok-1', event: 'offer_updated', notify: true,
      metadata: { old_bruttopreis: null, new_bruttopreis: 3450, changed: [] } });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
