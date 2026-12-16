/** @vitest-environment jsdom */
// Registry #207: Portal über den Link der Bestätigungsmail des Rechners (`&m=best`). Die Bridge schickt dann die
// Anfrage ab, die auf die Bestätigung wartet — das Portal muss das melden, BEVOR es das Angebot lädt, sonst sähe
// der Kunde noch das alte Angebot.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { server } from '../../../test/mocks/server';
import { bridgeHandler } from '../../../test/fixtures/mamamia-mocks';
import { http, HttpResponse } from 'msw';

const { reihenfolge } = vi.hoisted(() => ({ reihenfolge: [] as string[] }));

vi.mock('../../lib/supabase', async () => {
  const actual = await vi.importActual<typeof import('../../lib/supabase')>('../../lib/supabase');
  return {
    ...actual,
    fetchLeadByToken: vi.fn(async () => { reihenfolge.push('angebot_laden'); return { lead: null, error: 'Token nicht gefunden' }; }),
  };
});

import CustomerPortalPage from '../../pages/CustomerPortalPage';

beforeEach(() => { reihenfolge.length = 0; });

describe('Portal: Link der Bestätigungsmail des Rechners', () => {
  it('`m=best`: erst die Meldung an die Bridge, dann das Angebot', async () => {
    server.use(bridgeHandler((b) => reihenfolge.push((b as { event: string }).event)));
    window.history.replaceState({}, '', '/?token=token-best-1&m=best');
    render(<CustomerPortalPage />);
    await screen.findByText('Ihr Link ist abgelaufen');
    expect(reihenfolge.slice(0, 2)).toEqual(['rechner_link_geoeffnet', 'angebot_laden']);
  });

  it('die Bridge meldet `fehler` (Anfrage nicht angekommen): Störungsseite statt des alten Angebots, das Angebot wird nicht geladen', async () => {
    server.use(http.post('https://kostenrechner.primundus.de/api/lead-event', async ({ request }) => {
      const b = (await request.json()) as { event: string };
      return HttpResponse.json(b.event === 'rechner_link_geoeffnet' ? { ok: true, uebernommen: false, status: 'fehler' } : { ok: true });
    }));
    window.history.replaceState({}, '', '/?token=token-best-3&m=best');
    render(<CustomerPortalPage />);
    expect(await screen.findByText('Kurze technische Störung')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy();
    expect(reihenfolge).not.toContain('angebot_laden');
  });

  it('die Bridge kennt das Ereignis noch nicht (400, alter Stand während des Deploys): Portal lädt wie bisher', async () => {
    server.use(http.post('https://kostenrechner.primundus.de/api/lead-event', () => HttpResponse.json({ error: 'unknown event' }, { status: 400 })));
    window.history.replaceState({}, '', '/?token=token-best-4&m=best');
    render(<CustomerPortalPage />);
    await screen.findByText('Ihr Link ist abgelaufen');
    expect(reihenfolge).toEqual(['angebot_laden']);
  });

  it('andere Mail-Links (`m=eb`) melden nichts vorab', async () => {
    server.use(bridgeHandler((b) => reihenfolge.push((b as { event: string }).event)));
    window.history.replaceState({}, '', '/?token=token-best-2&m=eb');
    render(<CustomerPortalPage />);
    await screen.findByText('Ihr Link ist abgelaufen');
    expect(reihenfolge[0]).toBe('angebot_laden');
    expect(reihenfolge).not.toContain('rechner_link_geoeffnet');
  });
});
