// Registry #208: abgelaufene Sitzung (24 h) erneuert sich selbst.
// Echter Client gegen MSW — kein Mock des Clients.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/mocks/server';
import { callMamamia, onboardWithLeadToken, MamamiaError, seite } from '../../lib/mamamia/client';

const BASE = 'https://test.supabase.co/functions/v1';

/** Proxy: 200 nur mit der Sitzung `gueltig`, sonst 401 wie der echte Proxy. */
function aufbau(opts: { gueltig: string; onboard: () => Response }) {
  const z = { onboard: 0, proxy: 0 };
  server.use(
    http.post(`${BASE}/onboard-to-mamamia`, () => { z.onboard++; return opts.onboard(); }),
    http.post(`${BASE}/mamamia-proxy`, ({ request }) => {
      z.proxy++;
      return request.headers.get('x-session-token') === opts.gueltig
        ? HttpResponse.json({ data: { ok: true } })
        : HttpResponse.json({ error: 'invalid session' }, { status: 401 });
    }),
  );
  return z;
}

const sitzung = (token: string, job = 7) =>
  HttpResponse.json({ customer_id: 1, job_offer_id: job, session_token: token });

describe('callMamamia — 401 erneuert die Sitzung genau einmal', () => {
  const neuLaden = seite.neuLaden;
  beforeEach(() => { sessionStorage.clear(); seite.neuLaden = vi.fn(); });
  afterEach(() => { seite.neuLaden = neuLaden; });

  it('abgelaufene Sitzung → neu anmelden → Aufruf gelingt; drei gleichzeitige 401 = EINE Anmeldung', async () => {
    let n = 0;
    const z = aufbau({ gueltig: 'jwt-2', onboard: () => sitzung(`jwt-${++n}`) });
    await onboardWithLeadToken('lead-tok'); // jwt-1 = „abgelaufen"

    const antworten = await Promise.all([
      callMamamia('listMatchings'), callMamamia('listApplications'), callMamamia('getCustomer'),
    ]);

    expect(antworten).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(z.onboard).toBe(2); // Start + eine Erneuerung
    expect(z.proxy).toBe(6);   // je Aufruf 401 + ein zweiter Versuch
    expect(seite.neuLaden).not.toHaveBeenCalled();
  });

  it('Proxy bleibt bei 401 → ein zweiter Versuch, dann der Fehler (keine Schleife)', async () => {
    const z = aufbau({ gueltig: 'nie', onboard: () => sitzung('jwt') });
    await onboardWithLeadToken('lead-tok');

    await expect(callMamamia('listMatchings')).rejects.toMatchObject({ status: 401 });
    expect(z.proxy).toBe(2);
    expect(z.onboard).toBe(2);
  });

  it('Link abgelaufen (Onboard 401) → Seite lädt neu, Fehler bleibt 401', async () => {
    let n = 0;
    aufbau({
      gueltig: 'nie',
      onboard: () => (++n === 1 ? sitzung('jwt') : HttpResponse.json({ error: 'invalid-token' }, { status: 401 })),
    });
    await onboardWithLeadToken('lead-tok');

    await expect(callMamamia('getCustomer')).rejects.toBeInstanceOf(MamamiaError);
    expect(seite.neuLaden).toHaveBeenCalledTimes(1);
  });

  it('Sitzung hinge jetzt an einem anderen Job → Seite lädt neu, kein zweiter Versuch', async () => {
    let n = 0;
    const z = aufbau({ gueltig: 'jwt-2', onboard: () => sitzung(`jwt-${++n}`, n === 1 ? 7 : 8) });
    await onboardWithLeadToken('lead-tok');

    await expect(callMamamia('updateCustomer')).rejects.toMatchObject({ status: 401 });
    expect(seite.neuLaden).toHaveBeenCalledTimes(1);
    expect(z.proxy).toBe(1);
  });

  it('Onboard gerade nicht erreichbar (500) → Fehler, KEIN Neuladen', async () => {
    let n = 0;
    aufbau({
      gueltig: 'nie',
      onboard: () => (++n === 1 ? sitzung('jwt') : HttpResponse.json({ error: 'x' }, { status: 500 })),
    });
    await onboardWithLeadToken('lead-tok');

    await expect(callMamamia('getCustomer')).rejects.toMatchObject({ status: 401 });
    expect(seite.neuLaden).not.toHaveBeenCalled();
  });
});
