// @vitest-environment node
/**
 * Bridge /api/lead-event — `caregiver_cancelled` (Registry #220): Die gebuchte Pflegekraft kommt nicht.
 *
 * Info-Mail in die Warteschlange (nie nachts), offene Anreise-Mail derselben Buchung weg, Ereignis im Verlauf,
 * jede Confirmation einmal. Echter Handler mit Supabase-Attrappe (Muster: leadEventBonus.test.ts); keine echte Mail.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendEmail = vi.fn(async (..._a: unknown[]) => ({ success: true }));

const { nextServer } = vi.hoisted(() => ({
  nextServer: () => ({
    NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) },
  }),
}));
vi.mock('next/server', () => nextServer());
vi.mock('../../project 3/node_modules/next/server', () => nextServer());
vi.mock('@/lib/email', () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
  getTeamNotificationTemplate: vi.fn(() => ({ subject: 's', html: 'h', text: 't' })),
  buildCustomerCaregiverMailWithInlinePhoto: vi.fn(),
  getPatientDataSavedEmailTemplate: vi.fn(),
  getOfferUpdatedEmailTemplate: vi.fn(),
}));
vi.mock('@/lib/vertrag', () => ({ buildVertragAttachmentPdf: vi.fn(), formatSignedAtBerlin: vi.fn() }));
vi.mock('@/lib/portal-url', () => ({ appendJobParam: vi.fn((u: string) => u), PORTAL_BASIS: 'https://kundenportal.test' }));
vi.mock('@/lib/quiet-hours', () => ({ sendezeitIso: vi.fn(() => '2026-12-29T07:00:00.000Z') }));
vi.mock('@/lib/erinnerungsplan', () => ({ erinnerungsplan: vi.fn(() => []), reservierungsEnde: vi.fn() }));
vi.mock('@/lib/portal-schutz', () => ({ testphaseUmleitung: vi.fn(() => null) }));
vi.mock('@/lib/empfaenger', () => ({ kundenEmpfaenger: vi.fn(() => ({ to: 'kunde@example.com', cc: [] })) }));
vi.mock('@/lib/bewertungen-stand', () => ({ holeBewertungsStand: vi.fn(async () => ({ schnitt: '4,9', anzahl: 126 })) }));
vi.mock('@/lib/memlog', () => ({ withMem: (_name: string, fn: unknown) => fn }));
vi.mock('@/lib/messpunkte', async () => import('../../project 3/lib/messpunkte'));
vi.mock('@/lib/oeffentliche-ereignisse', async () => import('../../project 3/lib/oeffentliche-ereignisse'));
vi.mock('@/lib/wieder-oeffnen', async () => import('../../project 3/lib/wieder-oeffnen'));

type Zugriff = { tabelle: string; art: string; daten?: unknown; filter: unknown[][] };
let zugriffe: Zugriff[] = [];
let lead: Record<string, unknown>;
let vorher: { metadata: Record<string, unknown> }[];
let kaputt: string | null;

function kette(tabelle: string) {
  let art = 'select';
  let eintrag: Zugriff | null = null;
  const ergebnis = () => {
    if (kaputt === `${tabelle}:${art}`) return { data: null, error: { message: 'kaputt' } };
    if (tabelle === 'leads' && art === 'select') return { data: lead, error: null };
    if (tabelle === 'lead_events' && art === 'select') return { data: vorher, error: null };
    return { data: art === 'select' ? [] : null, error: null };
  };
  const k: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'filter', 'order', 'limit', 'gte', 'lt', 'is', 'neq', 'not', 'match']) {
    k[m] = (...a: unknown[]) => { eintrag?.filter.push(a); return k; };
  }
  for (const m of ['insert', 'update', 'upsert', 'delete']) {
    k[m] = (d?: unknown) => { art = m; eintrag = { tabelle, art, daten: d, filter: [] }; zugriffe.push(eintrag); return k; };
  }
  k.maybeSingle = async () => ergebnis();
  k.single = async () => ergebnis();
  k.then = (ok: (v: unknown) => unknown, nok?: (e: unknown) => unknown) => Promise.resolve(ergebnis()).then(ok, nok);
  return k;
}
function supabaseAttrappe() {
  return { createClient: () => ({ from: (t: string) => kette(t), rpc: async () => ({ data: null, error: null }) }) };
}
vi.mock('@supabase/supabase-js', () => supabaseAttrappe());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supabaseAttrappe());

import { POST } from '../../project 3/app/api/lead-event/route';

type Antwort = { body: Record<string, unknown>; status: number };
const META = {
  confirmation_id: 4711, mamamia_job_offer_id: 33001, caregiver_id: 501, caregiver_name: 'Anna K.',
  pflegekraft_hat_abgesagt: true, abgesagt_am: '2026-12-28T10:30:00.000Z',
};
const senden = async (metadata: Record<string, unknown> = META) => {
  const body = { token: 'tok-1', event: 'caregiver_cancelled', notify: true, metadata };
  const a = await (POST as unknown as (r: unknown) => Promise<Antwort>)({ json: async () => body, headers: new Headers() });
  await new Promise((r) => setTimeout(r, 20));
  return a;
};
const geplant = () => zugriffe.filter((z) => z.tabelle === 'scheduled_emails' && z.art === 'insert').map((z) => z.daten);
const ereignisse = () => zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert').map((z) => z.daten as Record<string, unknown>);

beforeEach(() => {
  zugriffe = [];
  vorher = [];
  kaputt = null;
  lead = { id: 'lead-1', token: 'tok-1', email: 'kunde@example.com', vorname: 'A', nachname: 'B', status: 'folge_einsatz' };
  sendEmail.mockClear();
});

describe('lead-event: caregiver_cancelled (Registry #220)', () => {
  it('plant die Info-Mail außerhalb der Nachtruhe, räumt die Anreise-Mail ab und schreibt das Ereignis', async () => {
    expect(await senden()).toEqual({ body: { ok: true }, status: 200 });
    expect(geplant()).toEqual([{
      lead_id: 'lead-1', email_type: 'absage_nach_buchung', recipient_email: 'kunde@example.com',
      scheduled_for: '2026-12-29T07:00:00.000Z', status: 'pending', metadata: META,
    }]);
    const abgeraeumt = zugriffe.find((z) => z.tabelle === 'scheduled_emails' && z.art === 'update')!;
    expect(abgeraeumt.daten).toMatchObject({ status: 'cancelled' });
    expect(abgeraeumt.filter).toEqual(expect.arrayContaining([
      ['lead_id', 'lead-1'], ['email_type', 'anreise'], ['status', 'pending'], ['metadata->>confirmation_id', 'eq', '4711'],
    ]));
    expect(ereignisse()).toEqual([{
      lead_id: 'lead-1', event_type: 'caregiver_cancelled', mamamia_job_offer_id: 33001, metadata: { source: 'detect', ...META },
    }]);
    expect(sendEmail).not.toHaveBeenCalled(); // keine Sofort- oder Team-Mail
  });

  it('dieselbe Absage ein zweites Mal ⇒ nichts', async () => {
    vorher = [{ metadata: { confirmation_id: 4711 } }];
    expect((await senden()).body).toEqual({ ok: true, deduped: true });
    expect(zugriffe).toEqual([]);
  });

  it('Test-Meldung sperrt die echte nicht', async () => {
    vorher = [{ metadata: { confirmation_id: 4711, test: true } }];
    await senden();
    expect(geplant()).toHaveLength(1);
  });

  for (const [name, patch, meta, skipped] of [
    ['Vermittler', { vermittler: 'x' }, META, 'vermittler'],
    ['keine Adresse', { email: '' }, META, 'keine_email'],
    ['Grund unklar', {}, { ...META, ohne_mail: 'grund_unklar' }, 'grund_unklar'],
  ] as const) {
    it(`${name} ⇒ nur Eintrag im Verlauf`, async () => {
      lead = { ...lead, ...patch };
      expect((await senden(meta)).body).toEqual({ ok: true, skipped });
      expect(geplant()).toEqual([]);
      expect(ereignisse()[0].metadata).toMatchObject({ seeded: true, skipped });
    });
  }

  it('Einplanen scheitert ⇒ 500 ohne Ereignis, detect meldet erneut', async () => {
    kaputt = 'scheduled_emails:insert';
    expect((await senden()).status).toBe(500);
    expect(ereignisse()).toEqual([]);
  });

  it('ohne confirmation_id oder Job ⇒ 400', async () => {
    expect((await senden({ ...META, confirmation_id: undefined })).status).toBe(400);
    expect((await senden({ ...META, mamamia_job_offer_id: undefined })).status).toBe(400);
  });
});
