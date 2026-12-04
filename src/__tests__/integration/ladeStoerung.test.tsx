/** @vitest-environment jsdom */
// Registry #189: Antwortet die Datenbank nicht (Prod 02./03.12.2026, 503 PGRST002), darf das Portal nicht
// „Ihr Link ist abgelaufen“ zeigen und keinen neuen Link anbieten — der Link ist dabei gar nicht geprüft.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { server } from '../../../test/mocks/server';
import { bridgeHandler } from '../../../test/fixtures/mamamia-mocks';

vi.mock('../../lib/supabase', async () => {
  const actual = await vi.importActual<typeof import('../../lib/supabase')>('../../lib/supabase');
  return {
    ...actual,
    fetchLeadByToken: vi.fn(async (token: string) =>
      token === 'token-stoerung'
        ? { lead: null, error: 'Could not query the database for the schema cache. Retrying.', stoerung: true }
        : { lead: null, error: 'Token nicht gefunden' }),
  };
});

import CustomerPortalPage from '../../pages/CustomerPortalPage';

describe('Portal: Ladefehler der Datenbank ≠ abgelaufener Link', () => {
  it('Störung ⇒ „Kurze technische Störung“ mit Erneut versuchen, kein „abgelaufen“, kein neuer Link', async () => {
    const meldungen: unknown[] = [];
    server.use(bridgeHandler((b) => meldungen.push(b)));
    window.history.replaceState({}, '', '/?token=token-stoerung');
    render(<CustomerPortalPage />);
    expect(await screen.findByText('Kurze technische Störung')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy();
    expect(screen.queryByText(/abgelaufen/i)).toBeNull();
    expect(screen.queryByText(/Neuen Link/i)).toBeNull();
    await waitFor(() => expect(meldungen).toContainEqual(
      expect.objectContaining({ event: 'portal_ladefehler', metadata: expect.objectContaining({ quelle_laden: 'stoerung' }) })));
  });

  it('unbekannter Link ⇒ weiter der Ablauf-Bildschirm mit „Neuen Link senden“', async () => {
    server.use(bridgeHandler());
    window.history.replaceState({}, '', '/?token=token-unbekannt');
    render(<CustomerPortalPage />);
    expect(await screen.findByText('Ihr Link ist abgelaufen')).toBeTruthy();
    expect(screen.queryByText('Kurze technische Störung')).toBeNull();
  });
});
