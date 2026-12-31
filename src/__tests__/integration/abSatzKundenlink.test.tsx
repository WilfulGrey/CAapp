/** @vitest-environment jsdom */
// A/B-Test im Portal mit echtem Kundenlink (Registry #232): Das Portal fragt den Server einmal mit dem Token, zeigt den Satz
// der zugeteilten Hälfte und bei jeder Störung den alten. Kein Umspringen: Bis zur Antwort bleibt der Platz leer.
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/mocks/server';
import { bridgeHandler, defaultHandlers, defaultLead } from '../../../test/fixtures/mamamia-mocks';

vi.mock('../../lib/supabase', async () => ({
  ...(await vi.importActual<typeof import('../../lib/supabase')>('../../lib/supabase')),
  fetchLeadByToken: vi.fn(async (token: string) => ({ lead: { ...defaultLead, token } as unknown as import('../../lib/supabase').Lead, error: null })),
  fetchNotfallTelefon: vi.fn(async () => null),
}));

import CustomerPortalPage from '../../pages/CustomerPortalPage';
import { LISTE_ZEILE } from '../../components/portal/EinstiegMinimal';
import { LISTE_ZEILE_NEU } from '../../lib/abTest';

beforeAll(() => {
  window.URL.createObjectURL = vi.fn(() => 'blob:mock');
  window.scrollTo = vi.fn();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
  if (!('IntersectionObserver' in window)) {
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} };
  }
});
beforeEach(() => { localStorage.clear(); });

it.each([
  ['neu', () => HttpResponse.json({ los: 'neu', zeigt: 'neu' }), LISTE_ZEILE_NEU],
  ['alt', () => HttpResponse.json({ los: 'alt', zeigt: 'alt' }), LISTE_ZEILE],
  ['gestört', () => HttpResponse.json({}, { status: 500 }), LISTE_ZEILE],
])('Server sagt %s: der Kunde sieht genau diesen Satz', async (name, antwort, satz) => {
  const fragen: unknown[] = [];
  server.use(
    http.post('https://kostenrechner.primundus.de/api/ab-portal', async ({ request }) => { fragen.push(await request.json()); return antwort(); }),
    http.get('https://kostenrechner.primundus.de/api/lead-event', () => HttpResponse.json({ events: [] })),
    http.get('https://primundus.de/api/bewertungen-stand', () => HttpResponse.json({ schnitt: '4,9', wert: 4.9, anzahl: 126 })),
    bridgeHandler(),
    ...defaultHandlers(),
  );
  window.history.replaceState({}, '', `/?token=token-ab-${name}`);
  const { container } = render(<CustomerPortalPage />);
  const zeile = () => container.querySelector('[data-liste-zeile]');
  await waitFor(() => expect(zeile()?.textContent).toBe(satz), { timeout: 8000 });
  expect(fragen).toEqual([{ token: `token-ab-${name}` }]);
}, 15000);
