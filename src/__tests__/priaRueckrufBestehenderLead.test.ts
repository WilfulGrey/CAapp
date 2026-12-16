// @vitest-environment node
/**
 * POST /api/pria/rueckruf am ECHTEN Handler (Registry #207): Die Route kennt keine Bestätigung des Postfachs.
 * Wer nur die E-Mail-Adresse eines Kunden kennt, darf über sie weder dessen Lead überschreiben noch dessen
 * Lead-id bekommen — die id öffnet über /api/kalkulation/<id> das Kundenportal.
 * Ersetzt: next/server, Supabase (beide Auflösungswege), sendEmail, findOrCreateLead/logEvent (zählbar).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { nextServer, sendEmail, findOrCreateLead, logEvent } = vi.hoisted(() => ({
  nextServer: () => ({ NextResponse: { json(body: unknown, init?: { status?: number }) { return { body, status: init?.status ?? 200 }; } } }),
  sendEmail: vi.fn(),
  findOrCreateLead: vi.fn(),
  logEvent: vi.fn(),
}));
vi.mock('next/server', () => nextServer());
vi.mock('../../project 3/node_modules/next/server', () => nextServer());
vi.mock('@/lib/email', () => ({ sendEmail }));
vi.mock('@/lib/lead-management', () => ({ findOrCreateLead, logEvent }));
vi.mock('@/lib/rechner-bestaetigung-server', async () => import('../../project 3/lib/rechner-bestaetigung-server'));

let leads: { status: string }[];
function supabaseAttrappe() {
  const kette = () => {
    const k: Record<string, any> = {};
    for (const m of ['select', 'eq', 'not', 'order', 'limit', 'update', 'insert']) k[m] = () => k;
    k.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: leads, error: null }).then(ok);
    return k;
  };
  return { createClient: () => ({ from: () => kette() }) };
}
vi.mock('@supabase/supabase-js', () => supabaseAttrappe());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supabaseAttrappe());
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key-test-0000';
});

import { POST } from '../../project 3/app/api/pria/rueckruf/route';

const LEAD_ID = '11111111-2222-3333-4444-555555555555';
const senden = () => (POST as unknown as (r: unknown) => Promise<{ status: number; body: Record<string, any> }>)({
  json: async () => ({ name: 'Fremder Name', telefon: '0151 9999999', email: 'kunde@example.com' }),
  headers: { get: () => null },
});

beforeEach(() => {
  sendEmail.mockReset(); sendEmail.mockResolvedValue({ success: true });
  logEvent.mockReset(); logEvent.mockResolvedValue(undefined);
  findOrCreateLead.mockReset();
});

describe('Rückruf zu einer Adresse mit bestehendem Lead', () => {
  it.each(['angebot_requested', 'folge_einsatz', 'info_requested', 'manuell_pruefen'])(
    '%s: Name und Telefon werden NICHT überschrieben, die Lead-id kommt NICHT zurück', async (status) => {
      leads = [{ status }];
      findOrCreateLead.mockResolvedValue({ lead: { id: LEAD_ID }, isNew: false });
      const a = await senden();
      expect(findOrCreateLead).toHaveBeenCalledWith('kunde@example.com', 'info_requested', undefined);
      expect(a.body).toMatchObject({ ok: true, lead: 'vorhanden', leadId: null });
      expect(JSON.stringify(a.body)).not.toContain(LEAD_ID);
      // Die Bitte selbst geht nicht verloren: Ereignis am Lead mit dem genannten Namen.
      expect(logEvent).toHaveBeenCalledWith(LEAD_ID, 'rueckruf_erbeten', expect.objectContaining({ name: 'Fremder Name' }));
    });

  it.each([[[]], [[{ status: 'nicht_interessiert' }]]])('kein weiterverwendeter Lead (%j): neuer Lead mit den Angaben, seine id kommt zurück', async (bestand) => {
    leads = bestand as { status: string }[];
    findOrCreateLead.mockResolvedValue({ lead: { id: LEAD_ID }, isNew: true });
    const a = await senden();
    expect(findOrCreateLead).toHaveBeenCalledWith('kunde@example.com', 'info_requested', expect.objectContaining({ vorname: 'Fremder Name' }));
    expect(a.body).toMatchObject({ ok: true, lead: 'neu', leadId: LEAD_ID });
  });
});
