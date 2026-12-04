// Registry #189: nur `data === null` heißt „Token unbekannt“; ein Fehler der RPC (503 PGRST002, Netz) ist eine Störung.
import { describe, it, expect, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn(() => ({ rpc })) }));

import { fetchLeadByToken } from '../lib/supabase';

describe('fetchLeadByToken', () => {
  it('RPC-Fehler ⇒ stoerung', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Could not query the database for the schema cache. Retrying.' } });
    expect(await fetchLeadByToken('x')).toMatchObject({ lead: null, stoerung: true });
  });
  it('Netz wirft ⇒ stoerung', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await fetchLeadByToken('x')).toMatchObject({ lead: null, stoerung: true });
  });
  it('kein Lead ⇒ keine Störung', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    const r = await fetchLeadByToken('x');
    expect(r.lead).toBeNull();
    expect(r.stoerung).toBeFalsy();
  });
});
