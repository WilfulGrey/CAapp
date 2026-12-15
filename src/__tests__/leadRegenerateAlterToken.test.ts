// @vitest-environment node
/**
 * POST /api/lead-regenerate-token, Pfad `portal` (Registry #206): ein Token, der früher zum Lead gehörte
 * (lead_alte_tokens), schickt den aktuellen Link an die hinterlegte Adresse. Rotiert wird nur, wenn auch der
 * aktuelle Token abgelaufen ist. Geprüft am echten Handler mit Supabase-Attrappe.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { nextServer, sendEmail } = vi.hoisted(() => ({
  nextServer: () => ({
    NextResponse: class {
      static json(body: unknown, init?: { status?: number }) { return { body, status: init?.status ?? 200 }; }
    },
  }),
  sendEmail: vi.fn(async () => undefined),
}));
vi.mock('next/server', () => nextServer());
vi.mock('../../project 3/node_modules/next/server', () => nextServer());
vi.mock('@/lib/memlog', () => ({ withMem: (_n: string, fn: unknown) => fn }));
vi.mock('@/lib/email', () => ({
  sendEmail,
  getTokenRegenerationEmailTemplate: (_lead: unknown, portalUrl: string) => ({ subject: 's', html: portalUrl }),
}));
vi.mock('@/lib/bewertungen-stand', () => ({ holeBewertungsStand: async () => ({ schnitt: '4,9', anzahl: 126 }) }));
vi.mock('@/lib/portal-schutz', () => ({ testphaseUmleitung: () => null }));
vi.mock('@/lib/empfaenger', () => ({ kundenEmpfaenger: () => ({ to: 'kunde@example.com', cc: [] }) }));
vi.mock('@/lib/portal-url', () => ({ PORTAL_BASIS: 'https://kundenportal.test' }));
vi.mock('@/lib/calculation', () => ({
  generateToken: () => 'NEUERTOKEN0000000000000000000000',
  getTokenExpiry: () => new Date('2099-01-15T00:00:00Z'),
}));

const LEAD_ID = '11111111-2222-3333-4444-555555555555';
const AKTUELL = 'AKTUELLERTOKEN000000000000000000';
const ALT = 'dVEx1JnOALTERTOKEN00000000000000';

let lead: Record<string, unknown>;
let alteTokens: { token: string; lead_id: string }[];
let alteTokensFehler: { message: string } | null;
let leadUpdates: Record<string, unknown>[];
let ereignisse: { event_type: string; metadata: Record<string, unknown> }[];

function kette(tabelle: string) {
  const filter: Record<string, unknown> = {};
  let update: Record<string, unknown> | null = null;
  const ergebnis = () => {
    if (tabelle === 'leads') {
      if (update) { leadUpdates.push(update); Object.assign(lead, update); return { data: null, error: null }; }
      const trifft = ('token' in filter && filter.token === lead.token) || ('id' in filter && filter.id === lead.id);
      return { data: trifft ? { ...lead } : null, error: null };
    }
    if (tabelle === 'lead_alte_tokens') {
      if (alteTokensFehler) return { data: null, error: alteTokensFehler };
      const kandidaten = filter.token as string[];
      return { data: alteTokens.find((z) => kandidaten.includes(z.token)) ?? null, error: null };
    }
    return { data: [], error: null }; // lead_events: kein Dedupe-Treffer
  };
  const k: Record<string, unknown> = {};
  for (const m of ['select', 'gte', 'order', 'limit']) k[m] = () => k;
  k.eq = (s: string, w: unknown) => { filter[s] = w; return k; };
  k.in = (s: string, w: unknown) => { filter[s] = w; return k; };
  k.update = (u: Record<string, unknown>) => { update = u; return k; };
  k.insert = async (z: { event_type: string; metadata: Record<string, unknown> }) => { ereignisse.push(z); return { error: null }; };
  k.maybeSingle = async () => ergebnis();
  k.then = (ok: (v: unknown) => unknown) => Promise.resolve(ergebnis()).then(ok);
  return k;
}
function supabaseAttrappe() { return { createClient: () => ({ from: (t: string) => kette(t) }) }; }
vi.mock('@supabase/supabase-js', () => supabaseAttrappe());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supabaseAttrappe());

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';

import { POST } from '../../project 3/app/api/lead-regenerate-token/route';

type Antwort = { status: number; body: Record<string, unknown> };
const anfordern = async (token: string) => {
  const antwort = await (POST as unknown as (r: unknown) => Promise<Antwort>)({
    json: async () => ({ token, source: 'portal' }),
    cookies: { get: () => undefined },
  });
  await new Promise((r) => setTimeout(r, 0)); // Mail läuft nach der Antwort
  return antwort;
};
const mailLink = () => (sendEmail.mock.calls[0] as unknown[])[1] as { html: string };

beforeEach(() => {
  lead = {
    id: LEAD_ID, token: AKTUELL, token_expires_at: '2099-01-01T00:00:00.000Z',
    status: 'angebot_requested', email: 'kunde@example.com', mamamia_customer_id: 12247,
  };
  alteTokens = [{ token: ALT, lead_id: LEAD_ID }];
  alteTokensFehler = null;
  leadUpdates = [];
  ereignisse = [];
  sendEmail.mockClear();
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200 })));
});

describe('lead-regenerate-token: ersetzter Token (Registry #206)', () => {
  it('alter Token, aktueller noch gültig: Mail mit dem AKTUELLEN Link, keine Rotation', async () => {
    const a = await anfordern(ALT);
    expect(a.status).toBe(200);
    expect(a.body.sent).toBe(true);
    expect(a.body.new_token).toBeUndefined(); // der Browser bekommt nie einen Token
    expect(leadUpdates).toEqual([]);
    expect(mailLink().html).toContain(`token=${AKTUELL}`);
    expect(ereignisse[0].metadata).toMatchObject({ ueber_alten_token: true, rotiert: false, old_token_prefix: null });
    expect(fetch).not.toHaveBeenCalled(); // kein Token-Spiegel ohne Rotation
  });

  it('alter Token nur als 8-Zeichen-Präfix bekannt (Rotation vor #206), aktueller abgelaufen: Rotation + Mail', async () => {
    alteTokens = [{ token: ALT.slice(0, 8), lead_id: LEAD_ID }];
    lead.token_expires_at = '2020-01-01T00:00:00.000Z';
    const a = await anfordern(ALT);
    expect(a.status).toBe(200);
    expect(leadUpdates[0].token).toBe('NEUERTOKEN0000000000000000000000');
    expect(mailLink().html).toContain('token=NEUERTOKEN');
    expect(ereignisse[0].metadata).toMatchObject({ ueber_alten_token: true, rotiert: true, old_token_prefix: AKTUELL.slice(0, 8) });
  });

  it('nie vergebener Token: 404 unknown_token, keine Mail', async () => {
    const a = await anfordern('GERATEN0000000000000000000000000');
    expect(a.status).toBe(404);
    expect(a.body.error).toBe('unknown_token');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('Tabelle nicht lesbar (Migration fehlt): wie bisher 404, kein Absturz', async () => {
    alteTokensFehler = { message: 'relation "lead_alte_tokens" does not exist' };
    const a = await anfordern(ALT);
    expect(a.status).toBe(404);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('geschlossener Lead bleibt gesperrt, auch mit altem Token', async () => {
    lead.status = 'nicht_interessiert';
    const a = await anfordern(ALT);
    expect(a.status).toBe(403);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
