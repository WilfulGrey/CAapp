// @vitest-environment node
/**
 * Bridge /api/lead-event — `caregiver_cancelled` und `caregiver_cancelled_customer_info` (Registry #221, #225).
 *
 * Sofort: Team-Mail, offene Anreise-Mail derselben Buchung weg, Info-Mail an den Kunden steht abwählbar in der Liste.
 * Nach der Frist: Freigabe (nie nachts) oder Stopp (Kunde wollte nicht mehr, Ersatz gebucht). Vor jeder Mail zu einer
 * neuen Pflegekraft geht sie sofort raus. Jede Confirmation je einmal. Echter Handler mit Supabase-Attrappe (Muster: leadEventBonus.test.ts); keine echte Mail.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sendEmail = vi.fn(async (..._a: unknown[]): Promise<{ success: boolean; error?: string }> => ({ success: true }));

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
  buildCustomerCaregiverMailWithInlinePhoto: vi.fn(async () => ({ template: { subject: 'Neue Pflegekraft', html: 'h', text: 't' }, attachments: [] })),
  getPatientDataSavedEmailTemplate: vi.fn(),
  getOfferUpdatedEmailTemplate: vi.fn(),
}));
vi.mock('@/lib/vertrag', () => ({ buildVertragAttachmentPdf: vi.fn(), formatSignedAtBerlin: vi.fn() }));
vi.mock('@/lib/portal-url', () => ({ appendJobParam: vi.fn((u: string) => u), PORTAL_BASIS: 'https://kundenportal.test' }));
vi.mock('@/lib/quiet-hours', () => ({ sendezeitIso: vi.fn(() => '2026-12-29T07:00:00.000Z') }));
vi.mock('@/lib/erinnerungsplan', async () => import('../../project 3/lib/erinnerungsplan'));
vi.mock('@/lib/portal-schutz', () => ({ testphaseUmleitung: vi.fn(() => null), TESTPHASE_EMPFAENGER: 'test@example.com' }));
vi.mock('@/lib/absage-mail-liste', async () => import('../../project 3/lib/absage-mail-liste'));
vi.mock('@/lib/absage-team-mail', async () => import('../../project 3/lib/absage-team-mail'));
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
let zeilen: { id: string; status: string; updated_at?: string; error_message?: string | null; metadata?: Record<string, unknown> }[];
let kaputt: string | null;

function kette(tabelle: string) {
  let art = 'select';
  let eintrag: Zugriff | null = null;
  const filter: unknown[][] = [];
  const ergebnis = () => {
    if (kaputt === `${tabelle}:${art}`) return { data: null, error: { message: 'kaputt' } };
    if (tabelle === 'leads' && art === 'select') return { data: lead, error: null };
    if (tabelle === 'lead_events' && art === 'select') return { data: vorher, error: null };
    if (tabelle === 'scheduled_emails' && art === 'select') {
      const staende = filter.find((f) => f[0] === 'status')?.[1];
      return { data: Array.isArray(staende) ? zeilen.filter((z) => staende.includes(z.status)) : zeilen, error: null };
    }
    return { data: art === 'select' ? [] : null, error: null };
  };
  const k: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'filter', 'order', 'limit', 'gt', 'gte', 'lt', 'is', 'neq', 'not', 'match', 'like']) {
    k[m] = (...a: unknown[]) => { filter.push(a); eintrag?.filter.push(a); return k; };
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
  pflegekraft_hat_abgesagt: true, abgesagt_am: '2026-12-28T10:30:00.000Z', anreise: '2027-01-08', storniert_von: 'agentur',
  grund_offen: false, suche_offen: true, kunde_ab: '2026-12-28T11:00:00.000Z',
};
const KUNDE = 'caregiver_cancelled_customer_info';
const senden = async (metadata: Record<string, unknown> = META, event = KUNDE) => {
  const body = { token: 'tok-1', event, notify: true, metadata };
  const a = await (POST as unknown as (r: unknown) => Promise<Antwort>)({ json: async () => body, headers: new Headers() });
  await new Promise((r) => setTimeout(r, 20));
  return a;
};
const geplant = () => zugriffe.filter((z) => z.tabelle === 'scheduled_emails' && z.art === 'insert').map((z) => z.daten);
const geaendert = () => zugriffe.filter((z) => z.tabelle === 'scheduled_emails' && z.art === 'update');
const ereignisse = () => zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert').map((z) => z.daten as Record<string, unknown>);

beforeEach(() => {
  zugriffe = [];
  vorher = [];
  zeilen = [];
  kaputt = null;
  lead = { id: 'lead-1', token: 'tok-1', email: 'kunde@example.com', vorname: 'A', nachname: 'B', status: 'folge_einsatz' };
  sendEmail.mockClear();
});

describe('lead-event: caregiver_cancelled — sofort ans Team (Registry #225)', () => {
  const team = (metadata: Record<string, unknown> = META) => senden(metadata, 'caregiver_cancelled');

  it('schickt die Team-Mail, räumt die Anreise-Mail ab und stellt die Kundenmail ohne Freigabe in die Liste', async () => {
    expect(await team()).toEqual({ body: { ok: true }, status: 200 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [an, mail] = sendEmail.mock.calls[0] as unknown as [string, { subject: string; text: string }];
    expect(an).toBe('info@primundus.de');
    expect(mail.subject).toBe('⚠️ Absage: Anna K. kommt nicht zu A B');
    expect(geplant()).toEqual([{
      lead_id: 'lead-1', email_type: 'absage_nach_buchung', recipient_email: 'kunde@example.com',
      scheduled_for: '2026-12-29T07:00:00.000Z', status: 'pending', metadata: { ...META, freigegeben: false },
    }]);
    const abgeraeumt = zugriffe.find((z) => z.tabelle === 'scheduled_emails' && z.art === 'update')!;
    expect(abgeraeumt.daten).toMatchObject({ status: 'cancelled' });
    expect(abgeraeumt.filter).toEqual(expect.arrayContaining([
      ['lead_id', 'lead-1'], ['email_type', 'anreise'], ['status', 'pending'], ['metadata->>confirmation_id', 'eq', '4711'],
    ]));
    expect(ereignisse()).toEqual([{
      lead_id: 'lead-1', event_type: 'caregiver_cancelled', mamamia_job_offer_id: 33001, metadata: { source: 'detect', ...META },
    }]);
  });

  it('Team-Mail scheitert ⇒ 502 ohne Ereignis, detect meldet erneut', async () => {
    sendEmail.mockResolvedValueOnce({ success: false, error: 'SMTP' });
    expect((await team()).status).toBe(502);
    expect(ereignisse()).toEqual([]);
  });

  it('neuer Versuch: Zeile steht schon da ⇒ keine zweite, auch nicht nach dem Abwählen', async () => {
    for (const z of [{ status: 'pending' }, { status: 'cancelled', error_message: 'im Admin abgewählt' }]) {
      zeilen = [{ id: 'm1', metadata: META, ...z }];
      await team();
      expect(geplant()).toEqual([]);
    }
    zeilen = [{ id: 'm1', status: 'pending', metadata: { ...META, test: true } }];
    await team();
    expect(geplant()).toHaveLength(1);
  });

  it('Eintragen scheitert ⇒ 500, keine Team-Mail, die auf ein fehlendes Häkchen verweist', async () => {
    kaputt = 'scheduled_emails:insert';
    expect((await team()).status).toBe(500);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(ereignisse()).toEqual([]);
  });

  it('dieselbe Absage ein zweites Mal ⇒ keine zweite Mail', async () => {
    vorher = [{ metadata: { confirmation_id: 4711 } }];
    expect((await team()).body).toEqual({ ok: true, deduped: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('Test-Meldung geht nur an die Test-Adressen', async () => {
    await team({ ...META, test: true });
    const [an, mail, , optionen] = sendEmail.mock.calls[0] as unknown as [string, { subject: string }, unknown, { skipBcc: boolean }];
    expect([an, mail.subject.startsWith('[TEST] '), optionen.skipBcc]).toEqual(['test@example.com', true, true]);
  });

  it('Kunde über Vermittler ⇒ Team soll selbst Bescheid geben', async () => {
    lead = { ...lead, vermittler: 'x' };
    await team();
    expect((sendEmail.mock.calls[0] as unknown as [string, { text: string }])[1].text).toContain('Bitte geben Sie dem Kunden selbst Bescheid.');
    expect(geplant()).toEqual([]);
  });
});

describe('lead-event: caregiver_cancelled_customer_info — Info-Mail an den Kunden (Registry #221, #225)', () => {
  it('gibt die wartende Info-Mail frei (nie nachts) und schreibt das Ereignis', async () => {
    zeilen = [{ id: 'm1', status: 'pending', metadata: META }];
    expect(await senden()).toEqual({ body: { ok: true }, status: 200 });
    expect(geplant()).toEqual([]);
    expect(geaendert()).toHaveLength(1);
    expect(geaendert()[0].daten).toMatchObject({ metadata: { ...META, freigegeben: true }, scheduled_for: '2026-12-29T07:00:00.000Z' });
    expect(geaendert()[0].daten).not.toHaveProperty('status');
    expect(geaendert()[0].filter).toEqual(expect.arrayContaining([['id', ['m1']], ['status', 'sent']]));
    expect(ereignisse()).toEqual([{ lead_id: 'lead-1', event_type: KUNDE, mamamia_job_offer_id: 33001, metadata: { source: 'detect', ...META } }]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('vom Team abgewählt ⇒ bleibt abgewählt, Freigabe wird nur vermerkt', async () => {
    zeilen = [{ id: 'm1', status: 'cancelled', error_message: 'im Admin abgewählt', metadata: META }];
    expect((await senden()).body).toEqual({ ok: true, skipped: 'abgewaehlt' });
    expect(geplant()).toEqual([]);
    expect(geaendert()[0].daten).not.toHaveProperty('status');
    expect(ereignisse()[0].metadata).toMatchObject({ seeded: true, skipped: 'abgewaehlt' });
  });

  it('noch keine Zeile da (Adresse kam später) ⇒ gleich mit Freigabe eintragen', async () => {
    await senden();
    expect(geplant()).toEqual([expect.objectContaining({ status: 'pending', metadata: { ...META, freigegeben: true } })]);
  });

  it('schon vor einer Bewerbung rausgegangen ⇒ nur der Eintrag', async () => {
    zeilen = [{ id: 'm1', status: 'sent', metadata: { ...META, freigegeben: true } }];
    expect((await senden()).body).toEqual({ ok: true });
    expect(geplant()).toEqual([]);
    expect(geaendert()[0].filter).toEqual(expect.arrayContaining([['status', 'sent']]));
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
    ['dieselbe Kraft kommt doch', {}, { ...META, ohne_mail: 'wieder_gebucht' }, 'wieder_gebucht'],
    ['Kunde hat selbst abgesagt', {}, { ...META, ohne_mail: 'kunde_hat_abgesagt' }, 'kunde_hat_abgesagt'],
    ['Ersatz gebucht', {}, { ...META, ohne_mail: 'ersatz_gebucht' }, 'ersatz_gebucht'],
  ] as const) {
    it(`${name} ⇒ wartende Mail stoppen, nur Eintrag im Verlauf`, async () => {
      lead = { ...lead, ...patch };
      zeilen = [{ id: 'm1', status: 'pending', metadata: META }];
      expect((await senden(meta)).body).toEqual({ ok: true, skipped });
      expect(geplant()).toEqual([]);
      expect(geaendert()[0].daten).toMatchObject({ status: 'cancelled', error_message: skipped });
      expect(ereignisse()[0].metadata).toMatchObject({ seeded: true, skipped });
    });
  }

  it('Freigeben oder Lesen scheitert ⇒ 500 ohne Ereignis, detect meldet erneut', async () => {
    for (const k of ['scheduled_emails:update', 'scheduled_emails:select']) {
      kaputt = k;
      zeilen = [{ id: 'm1', status: 'pending', metadata: META }];
      expect((await senden()).status).toBe(500);
    }
    expect(ereignisse()).toEqual([]);
  });

  it('ohne confirmation_id oder Job ⇒ 400', async () => {
    expect((await senden({ ...META, confirmation_id: undefined })).status).toBe(400);
    expect((await senden({ ...META, mamamia_job_offer_id: undefined })).status).toBe(400);
  });
});

describe('lead-event: Absage-Mail immer vor der Mail zur neuen Pflegekraft (Martin, 29.12.2026)', () => {
  const PK = { caregiver_id: 777, caregiver_name: 'Maria S.', mamamia_job_offer_id: 33001, application_id: 9 };
  const ablauf: string[] = [];
  let nach: string; // Stand der Absage-Zeile, nachdem send-scheduled-emails gelaufen ist
  const holen = vi.fn(async (_url: string, init: { body: string; headers: Record<string, string> }) => {
    ablauf.push('absage');
    zeilen = zeilen.map((z) => (z.id === JSON.parse(init.body).nur ? { ...z, status: nach } : z));
    return { ok: nach !== 'http500', status: nach === 'http500' ? 500 : 200 };
  });
  beforeEach(() => {
    ablauf.length = 0;
    nach = 'sent';
    holen.mockClear();
    vi.stubGlobal('fetch', holen);
    sendEmail.mockImplementation(async () => { ablauf.push('mail'); return { success: true }; });
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
    zeilen = [{ id: 'm1', status: 'pending', metadata: { ...META, freigegeben: false } }];
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); sendEmail.mockImplementation(async () => ({ success: true })); });

  for (const event of ['application_received', 'caregiver_interest_shown']) {
    it(`${event}: Absage-Mail geht sofort raus, dann erst die Mail zur neuen Pflegekraft`, async () => {
      expect((await senden(PK, event)).status).toBe(200);
      expect(holen).toHaveBeenCalledTimes(1);
      const [url, init] = holen.mock.calls[0];
      expect(url).toMatch(/\/functions\/v1\/send-scheduled-emails$/);
      expect([JSON.parse(init.body), init.headers.Authorization]).toEqual([{ nur: 'm1' }, 'Bearer service']);
      expect(geaendert()[0].daten).toMatchObject({ metadata: { ...META, freigegeben: true } });
      expect(ereignisse()[0].event_type).toBe(event);
      expect(ablauf.slice(0, 2)).toEqual(['absage', 'mail']);
      expect(ablauf.filter((x) => x === 'absage')).toHaveLength(1);
    });
  }

  it('Absage-Mail kommt nicht raus ⇒ 503 ohne Ereignis, die Bewerbung wird später noch einmal gemeldet', async () => {
    for (const stand of ['pending', 'http500']) {
      nach = stand;
      expect((await senden(PK, 'application_received')).status).toBe(503);
    }
    expect(ereignisse()).toEqual([]);
    expect(ablauf).not.toContain('mail');
  });

  it('wird gerade gesendet ⇒ kurz warten; hängt seit über 10 Minuten ⇒ Bewerbung geht trotzdem', async () => {
    const vor = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    zeilen = [{ id: 'm1', status: 'processing', updated_at: vor(1), metadata: META }];
    expect((await senden(PK, 'application_received')).status).toBe(503);
    zeilen = [{ id: 'm1', status: 'processing', updated_at: vor(11), metadata: META }];
    expect((await senden(PK, 'application_received')).status).toBe(200);
    expect(holen).not.toHaveBeenCalled();
  });

  it('keine Absage-Mail offen, nur eine Test-Zeile oder stille Erfassung ⇒ nichts vorneweg', async () => {
    zeilen = [];
    expect((await senden(PK, 'application_received')).status).toBe(200);
    zeilen = [{ id: 'm1', status: 'pending', metadata: { ...META, test: true } }];
    expect((await senden(PK, 'application_received')).status).toBe(200);
    expect(holen).not.toHaveBeenCalled();
  });
});
