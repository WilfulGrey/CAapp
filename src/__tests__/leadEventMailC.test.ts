// @vitest-environment node
/**
 * Bridge /api/lead-event — Mail C nachholen und nie doppelt (docs/mm-events-plan.md §7).
 *
 * Geprüft wird der echte Handler mit einer Supabase-Attrappe (Muster: leadEventMesspunkte.test.ts):
 * - application_accepted_nachgeholt nur mit Service-Key; Daten aus der Akzept-Zeile, kein Upsert,
 *   Ereignis synchron vor dem Mail; Reservierung (mail_c_claim) vor dem Versand, Ergebnis danach;
 * - zweite Reservierung abgelehnt ⇒ kein zweiter Mail C;
 * - application_accepted_internal mit application_id, aber ohne Vertrag/Unterschrift ⇒ 400, kein Upsert;
 * - Ereignis-Insert scheitert zweimal (Bewerbung) ⇒ zweiter Versuch + Alarm ans Team.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc-key';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supa.test';
});

const sendEmail = vi.fn(async (..._a: unknown[]) => ({ success: true }));
const buildMail = vi.fn(async () => ({ template: { subject: 'Mail C', html: 'h', text: 't' }, attachments: [] }));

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
  getTeamNotificationTemplate: vi.fn(() => ({ subject: 'team', html: 'h', text: 't' })),
  buildCustomerCaregiverMailWithInlinePhoto: (...a: unknown[]) => (buildMail as unknown as (...x: unknown[]) => unknown)(...a),
  getPatientDataSavedEmailTemplate: vi.fn(),
  getOfferUpdatedEmailTemplate: vi.fn(),
  buildAcceptanceSyncAlarmTemplate: vi.fn(),
  buildAcceptanceContactAlarmTemplate: vi.fn(),
}));
vi.mock('@/lib/vertrag', () => ({ buildVertragAttachmentPdf: vi.fn(), formatSignedAtBerlin: vi.fn() }));
vi.mock('@/lib/portal-url', () => ({ appendJobParam: vi.fn((u: string) => u), PORTAL_BASIS: 'https://kundenportal.test' }));
vi.mock('@/lib/quiet-hours', () => ({ sendezeitIso: vi.fn() }));
vi.mock('@/lib/erinnerungsplan', () => ({ erinnerungsplan: vi.fn(() => []), reservierungsEnde: vi.fn() }));
vi.mock('@/lib/portal-schutz', () => ({ testphaseUmleitung: vi.fn(() => null) }));
vi.mock('@/lib/empfaenger', () => ({ kundenEmpfaenger: vi.fn(() => ({ to: 'kunde@example.com', cc: [] })) }));
vi.mock('@/lib/bewertungen-stand', () => ({ holeBewertungsStand: vi.fn() }));
vi.mock('@/lib/memlog', () => ({ withMem: (_name: string, fn: unknown) => fn }));
vi.mock('@/lib/messpunkte', async () => import('../../project 3/lib/messpunkte'));
vi.mock('@/lib/absage-mail-liste', async () => import('../../project 3/lib/absage-mail-liste'));
vi.mock('@/lib/absage-team-mail', async () => import('../../project 3/lib/absage-team-mail'));
vi.mock('@/lib/oeffentliche-ereignisse', async () => import('../../project 3/lib/oeffentliche-ereignisse'));
vi.mock('@/lib/wieder-oeffnen', async () => import('../../project 3/lib/wieder-oeffnen'));

// ─── Supabase-Attrappe ─────────────────────────────────────────────────────
type Zugriff = { tabelle: string; art: string; daten?: unknown };
let zugriffe: Zugriff[] = [];
let rpcAufrufe: { name: string; args: Record<string, unknown> }[] = [];
let claimAntworten: boolean[] = [];
let vorhandeneAkzeptEreignisse = 0;
let insertFehler = 0;
let akzeptZeile: Record<string, unknown> | null = null;

const LEAD = { id: 'lead-1', token: 'tok-1', email: 'kunde@example.com', vorname: 'Gerd', nachname: 'Heidl', status: 'angebot_requested' };
const PDF = new TextEncoder().encode('%PDF-1.7 kanon');

function kette(tabelle: string) {
  let art = 'select';
  let felder = '';
  const ergebnis = () => {
    if (tabelle === 'leads' && art === 'select') return { data: LEAD, error: null };
    if (tabelle === 'lead_application_acceptances' && art === 'select') {
      return { data: felder.includes('signed_at') ? { signed_at: '2026-11-30T11:07:31.461Z' } : akzeptZeile, error: null };
    }
    if (tabelle === 'lead_events' && art === 'select') {
      return { data: Array.from({ length: vorhandeneAkzeptEreignisse }, (_, i) => ({ id: `e${i}` })), error: null };
    }
    if (tabelle === 'lead_events' && art === 'insert' && insertFehler > 0) {
      insertFehler -= 1;
      return { data: null, error: { message: 'kaputt' } };
    }
    return { data: art === 'select' ? [] : null, error: null };
  };
  const k: Record<string, unknown> = {};
  for (const m of ['eq', 'in', 'filter', 'order', 'limit', 'gte', 'lt', 'is', 'neq', 'not', 'match', 'or']) k[m] = () => k;
  k.select = (f?: string) => { felder = f ?? ''; return k; };
  for (const m of ['insert', 'update', 'upsert', 'delete']) {
    k[m] = (d?: unknown) => { art = m; zugriffe.push({ tabelle, art: m, daten: d }); return k; };
  }
  k.maybeSingle = async () => ergebnis();
  k.single = async () => ergebnis();
  k.then = (ok: (v: unknown) => unknown, nok?: (e: unknown) => unknown) => Promise.resolve(ergebnis()).then(ok, nok);
  return k;
}
function supabaseAttrappe() {
  return {
    createClient: () => ({
      from: (tabelle: string) => { zugriffe.push({ tabelle, art: 'from' }); return kette(tabelle); },
      rpc: (name: string, args: Record<string, unknown>) => {
        rpcAufrufe.push({ name, args });
        if (name === 'mail_c_claim') return Promise.resolve({ data: claimAntworten.shift() ?? false, error: null });
        return Promise.resolve({ data: null, error: null });
      },
      storage: {
        from: () => ({
          download: async () => ({ data: { arrayBuffer: async () => PDF.buffer }, error: null }),
          upload: async () => ({ error: null }),
        }),
      },
    }),
  };
}
vi.mock('@supabase/supabase-js', () => supabaseAttrappe());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supabaseAttrappe());

import { POST } from '../../project 3/app/api/lead-event/route';

type Antwort = { body: unknown; status: number };
const senden = async (body: Record<string, unknown>, bearer?: string) =>
  (await (POST as unknown as (r: unknown) => Promise<Antwort>)({
    json: async () => body,
    headers: new Headers(bearer ? { authorization: `Bearer ${bearer}` } : {}),
  }));
const warten = () => new Promise((r) => setTimeout(r, 30));

const ZEILE = {
  application_id: 16994,
  caregiver_id: 3719,
  contract_patient: { vorname: 'Felizitas', nachname: 'Heidl' },
  contract_contact: { vorname: 'Gerd', nachname: 'Heidl' },
  contract_snapshot: { ag: { name: 'Gerd Heidl' } },
  signatur: 'Gerd Heidl',
};
const NACHHOL_META = { application_id: 16994, caregiver_name: 'Dorota K.', mamamia_job_offer_id: 41430 };

beforeEach(() => {
  zugriffe = [];
  rpcAufrufe = [];
  claimAntworten = [true];
  vorhandeneAkzeptEreignisse = 0;
  insertFehler = 0;
  akzeptZeile = { ...ZEILE };
  sendEmail.mockClear();
  buildMail.mockClear();
});

describe('application_accepted_nachgeholt', () => {
  it('ohne Service-Key: 401, nichts geschrieben, keine Mail', async () => {
    const a = await senden({ token: 'tok-1', event: 'application_accepted_nachgeholt', metadata: NACHHOL_META });
    await warten();
    expect(a.status).toBe(401);
    expect(zugriffe.filter((z) => z.art !== 'from')).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('mit Service-Key: Ereignis aus der Zeile, kein Upsert, ein Mail C mit dem Vertrag, Status sent', async () => {
    const a = await senden({ token: 'tok-1', event: 'application_accepted_nachgeholt', metadata: NACHHOL_META }, 'svc-key');
    await warten();
    expect(a.status).toBe(200);
    // Die unterschriebene Zeile wird nie überschrieben.
    expect(zugriffe.some((z) => z.tabelle === 'lead_application_acceptances' && (z.art === 'upsert' || z.art === 'update'))).toBe(false);
    const inserts = zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert');
    expect(inserts).toHaveLength(1);
    const ev = inserts[0].daten as Record<string, unknown>;
    expect(ev.event_type).toBe('application_accepted_internal');
    expect((ev.metadata as Record<string, unknown>).source).toBe('nachgeholt');
    expect((ev.metadata as Record<string, unknown>).signatur).toBe('Gerd Heidl');
    // Reservierung vor dem Versand, Ergebnis danach.
    expect(rpcAufrufe.map((r) => r.name)).toEqual(['mail_c_claim', 'mail_c_finish']);
    expect(rpcAufrufe[1].args.p_status).toBe('sent');
    const kundenMails = sendEmail.mock.calls.filter((c) => c[0] === 'kunde@example.com');
    expect(kundenMails).toHaveLength(1);
    const anhaenge = kundenMails[0][2] as Array<{ contentType: string }>;
    expect(anhaenge.some((x) => x.contentType === 'application/pdf')).toBe(true);
  });

  it('Ereignis existiert schon (Bridge fiel nach dem Insert aus): kein zweites Ereignis, Mail C trotzdem', async () => {
    vorhandeneAkzeptEreignisse = 1;
    await senden({ token: 'tok-1', event: 'application_accepted_nachgeholt', metadata: NACHHOL_META }, 'svc-key');
    await warten();
    expect(zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert')).toHaveLength(0);
    expect(sendEmail.mock.calls.filter((c) => c[0] === 'kunde@example.com')).toHaveLength(1);
  });

  it('Reservierung abgelehnt (Mail C läuft schon / ist raus): kein Kundenmail', async () => {
    claimAntworten = [false];
    await senden({ token: 'tok-1', event: 'application_accepted_nachgeholt', metadata: NACHHOL_META }, 'svc-key');
    await warten();
    expect(sendEmail.mock.calls.filter((c) => c[0] === 'kunde@example.com')).toHaveLength(0);
    expect(rpcAufrufe.map((r) => r.name)).toEqual(['mail_c_claim']);
  });

  it('keine Akzept-Zeile: 404, nichts geschrieben', async () => {
    akzeptZeile = null;
    const a = await senden({ token: 'tok-1', event: 'application_accepted_nachgeholt', metadata: NACHHOL_META }, 'svc-key');
    expect(a.status).toBe(404);
    expect(zugriffe.filter((z) => z.art !== 'from')).toEqual([]);
  });
});

describe('application_accepted_internal ohne Vertrag', () => {
  it('application_id ohne Vertrag und Unterschrift: 400, kein Upsert', async () => {
    const a = await senden({ token: 'tok-1', event: 'application_accepted_internal', metadata: { application_id: 16994, caregiver_name: 'Dorota K.' } });
    expect(a.status).toBe(400);
    expect(zugriffe.some((z) => z.tabelle === 'lead_application_acceptances' && z.art === 'upsert')).toBe(false);
  });

  it('Annahme-Detektor (ohne application_id) läuft weiter wie bisher', async () => {
    const a = await senden({ token: 'tok-1', event: 'application_accepted_internal', metadata: { caregiver_name: 'Dorota K.', mamamia_job_offer_id: 41430 } });
    await warten();
    expect(a.status).toBe(200);
    expect(rpcAufrufe).toEqual([]);
    expect(sendEmail.mock.calls.filter((c) => c[0] === 'kunde@example.com')).toHaveLength(1);
  });
});

describe('Ereignis-Insert scheitert', () => {
  it('application_received: zweiter Versuch, danach Alarm ans Team', async () => {
    insertFehler = 2;
    const a = await senden({ token: 'tok-1', event: 'application_received', metadata: { application_id: 1, caregiver_id: 2 } });
    await warten();
    expect(a.status).toBe(200);
    expect(zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert')).toHaveLength(2);
    const alarm = sendEmail.mock.calls.find((c) => String((c[1] as { subject?: string })?.subject ?? '').includes('Ereignis nicht gespeichert'));
    expect(alarm).toBeTruthy();
  });

  it('erster Versuch scheitert, zweiter klappt: kein Alarm', async () => {
    insertFehler = 1;
    await senden({ token: 'tok-1', event: 'application_received', metadata: { application_id: 1, caregiver_id: 2 } });
    await warten();
    expect(zugriffe.filter((z) => z.tabelle === 'lead_events' && z.art === 'insert')).toHaveLength(2);
    expect(sendEmail.mock.calls.some((c) => String((c[1] as { subject?: string })?.subject ?? '').includes('Ereignis nicht gespeichert'))).toBe(false);
  });
});
