import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExpiredLinkScreen } from '../../components/portal/ExpiredLinkScreen';

const MESSAGE = 'Ihr Angebot konnte nicht geladen werden.';

describe('ExpiredLinkScreen', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders contact prompt when token missing (no regen button)', () => {
    render(<ExpiredLinkScreen token={null} message={MESSAGE} />);
    expect(screen.getByText(/Dieser Link ist unvollständig/)).toBeTruthy();
    // Ohne Token kein Knopf „Neuen Link …“: wir wissen nicht, wem wir ihn schicken sollen.
    expect(screen.queryByText(/Neuen Link/)).toBeNull();
    expect(document.querySelector('a[href="tel:+4989200000830"]')).toBeTruthy();
  });

  it('renders regen CTA when token present, hits endpoint on click', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      // Portal-Weg: die Route schickt keine (maskierte) Adresse mehr mit.
      json: async () => ({ sent: true, deduped: false }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<ExpiredLinkScreen token="tok-abc" message={MESSAGE} />);
    expect(screen.getByText(/Ihr Link ist abgelaufen/)).toBeTruthy();
    // Fassung 3 (Martin 23.12.: „nur 2 Optionen“): kein Schritte-Kasten mehr.
    expect(screen.queryByText(/So kommen Sie wieder hinein/)).toBeNull();
    expect(screen.getByText(/Lieber persönlich\?/)).toBeTruthy();

    await user.click(screen.getByText(/Neuen Link per E-Mail erhalten/));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/lead-regenerate-token$/);
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toEqual({ token: 'tok-abc', source: 'portal' });

    await waitFor(() => expect(screen.getByText(/Ihr neuer Link ist unterwegs/)).toBeTruthy());
    // Die (maskierte) Adresse steht nicht auf der Seite (OpenAI-Prüfung 23.12.2026).
    expect(screen.queryByText(/@/)).toBeNull();
    expect(screen.getByText(/Wir haben Ihnen eine E-Mail geschickt/)).toBeTruthy();
    expect(screen.getByText(/Keine E-Mail bekommen\?/)).toBeTruthy();
  });

  it('„Hilfe“ öffnet das Kontaktblatt des Portals', async () => {
    const user = userEvent.setup();
    render(<ExpiredLinkScreen token="tok-hilfe" message={MESSAGE} />);
    expect(screen.queryByText(/Pflegeberaterin · Primundus/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /Hilfe/ }));
    expect(screen.getByText(/Pflegeberaterin · Primundus/)).toBeTruthy();
  });

  it('shows "Diesen Link kennen wir nicht" on 404 unknown_token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: 'unknown_token' }),
    }));
    const user = userEvent.setup();
    render(<ExpiredLinkScreen token="random" message={MESSAGE} />);
    await user.click(screen.getByText(/Neuen Link per E-Mail erhalten/));
    await waitFor(() => expect(screen.getByText(/Diesen Link kennen wir nicht/)).toBeTruthy());
  });

  it('shows "Diese Anfrage ist abgeschlossen" on 403 lead_closed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: 'lead_closed' }),
    }));
    const user = userEvent.setup();
    render(<ExpiredLinkScreen token="tok-closed" message={MESSAGE} />);
    await user.click(screen.getByText(/Neuen Link per E-Mail erhalten/));
    await waitFor(() => expect(screen.getByText(/Diese Anfrage ist abgeschlossen/)).toBeTruthy());
  });

  it('shows generic error + retry button on network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
    const user = userEvent.setup();
    render(<ExpiredLinkScreen token="tok-net" message={MESSAGE} />);
    await user.click(screen.getByText(/Neuen Link per E-Mail erhalten/));
    await waitFor(() => expect(screen.getByText(/Das hat gerade nicht geklappt/)).toBeTruthy());
    expect(screen.getByText(/Noch einmal versuchen/)).toBeTruthy();
  });
});
