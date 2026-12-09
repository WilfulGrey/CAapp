/** @vitest-environment jsdom */
// Fassung 31 (Vorschlag 06.10.2026): die Ansicht NACH dem Absenden im Aufbau von Fassung 30, nur mit `?look=angebot`.
// Eigene Datei, weil der Schalter `KOMPAKT_LOOK` beim Laden des Moduls aus der Adresse gelesen wird: Die Adresse muss
// VOR dem Import stehen (vi.hoisted).
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '../../../test/mocks/server';
import { http, HttpResponse } from 'msw';
import { defaultHandlers, defaultLead, sampleCustomer } from '../../../test/fixtures/mamamia-mocks';
import { SCHRITT_2_NACH_SPEICHERN } from '../../components/portal/EinstiegMinimal';
import { SCHRITTE } from '../helpers/pflegesituation';

vi.hoisted(() => { window.history.replaceState({}, '', '/?look=angebot'); });

vi.mock('../../lib/supabase', async () => {
  const actual = await vi.importActual<typeof import('../../lib/supabase')>('../../lib/supabase');
  return {
    ...actual,
    fetchLeadByToken: vi.fn(async (token: string) => (token === 'token-abgesendet'
      ? { lead: { ...defaultLead, token, patient_form_at: '2026-09-24T10:00:00Z', patient_form: { startDate: '2099-11-15' } } as unknown as import('../../lib/supabase').Lead, error: null }
      : { lead: null, error: 'Token nicht gefunden' })),
  };
});

import CustomerPortalPage from '../../pages/CustomerPortalPage';

beforeAll(() => {
  window.URL.createObjectURL = vi.fn(() => 'blob:mock');
  window.scrollTo = vi.fn();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
  if (!('IntersectionObserver' in window)) {
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} };
  }
});

const setLocation = (search: string) => window.history.replaceState({}, '', `/${search}`);

describe('Ansicht nach dem Absenden im Look „angebot" (Fassung 31)', () => {
  // Fassung 31 (Vorschlag 06.10.2026, nur mit ?look=angebot): nach dem Absenden derselbe Aufbau wie vor dem Absenden.
  it('nach dem Absenden im Look „angebot": „Ihre Suche läuft", „So geht es weiter" mit Stand, „Pflegekräfte einladen", nur eine Marta', async () => {
    server.use(
      ...defaultHandlers({
        proxy: {
          getCustomer: () => ({ Customer: { ...sampleCustomer, status: 'active' } }),
          listApplications: () => ({ JobOfferApplicationsWithPagination: { total: 0, data: [] } }),
        },
      }),
      http.get('https://primundus.de/api/bewertungen-stand', () => HttpResponse.json({ schnitt: '4,9', wert: 4.9, anzahl: 126 })),
      http.get('https://kostenrechner.primundus.de/api/lead-event', () => HttpResponse.json({ events: [] })),
    );
    setLocation('?token=token-abgesendet&look=angebot');
    render(<CustomerPortalPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ihre Suche läuft' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Passende Pflegekräfte sehen jetzt Ihre Anfrage und können sich bei Ihnen bewerben.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'So geht es weiter' })).toBeInTheDocument();
    // Registry #164 (Martin 14.11.2026: „der erledigte Schritt weg … so wie vorher auch, nur dass du jetzt einen Schritt weiter
    // bist“): derselbe Kasten wie vor dem Speichern, ab Schritt 2; ohne „Pflegesituation vollständig“ und ohne Wunschstart.
    const ablauf = document.querySelector('[data-ablauf-gute-phase]') as HTMLElement;
    expect(ablauf).toHaveAttribute('data-ab-schritt', '2');
    expect(within(ablauf).getAllByRole('listitem').map((li) => li.querySelector('p')!.textContent)).toEqual(['Bewerbungen erhalten', 'Auswählen und starten']);
    expect(within(ablauf).getByText(SCHRITT_2_NACH_SPEICHERN.text)).toBeInTheDocument();
    expect(SCHRITT_2_NACH_SPEICHERN.text).toBe('Sie erhalten in Kürze Bewerbungen, hier im Portal und per E\u2011Mail. Ihre Wunschkandidaten können Sie schon jetzt einladen, sich bei Ihnen zu bewerben. Kostenfrei und unverbindlich.');
    expect(screen.queryByText('Pflegesituation vollständig')).toBeNull();
    expect(screen.queryByText(/Ihr Wunschstart/)).toBeNull();
    expect(screen.queryByText('Stand heute')).toBeNull();
    // Die Pflegekräfte als dieselbe Liste wie vor dem Speichern (Überschrift mit Zahl in der Liste); der Knopf im Schritt heißt
    // „Pflegekräfte einladen“.
    expect(await screen.findByRole('heading', { level: 2, name: /^Ihre Pflegekräfte-Auswahl/ }, { timeout: 5000 })).toBeInTheDocument();
    expect(within(ablauf).getByRole('button', { name: 'Pflegekräfte einladen' })).toBeInTheDocument();
    expect(screen.queryByText('Unsicher bei der Auswahl?')).toBeNull();
    expect(screen.queryByText(/meldet sich meist innerhalb/)).toBeNull();
    // Kein Link zum Ändern oben (Martin zu Fassung 31), kein alter Abschnitt „Für Ihre Bewerbungen · Pflegesituation".
    expect(screen.queryByText(/ändern/)).toBeNull();
    expect(screen.queryByText('Für Ihre Bewerbungen')).toBeNull();
    // Fassung 33: Bereich „Angebot und Pflegesituation" mit zwei Zeilen, beide zu Beginn zugeklappt.
    expect(screen.getByRole('heading', { level: 2, name: 'Angebot und Pflegesituation' })).toBeInTheDocument();
    const angebot = screen.getByRole('button', { name: /Ihr Angebot/ });
    expect(angebot).toHaveAttribute('aria-expanded', 'false');
    expect(angebot.textContent).toContain('im Monat');
    expect(angebot.textContent).toContain('Angebot ansehen');
    const pflege = screen.getByRole('button', { name: /Ihre Pflegesituation/ });
    expect(pflege).toHaveAttribute('aria-expanded', 'false');
    expect(pflege.textContent).toContain('Vollständig');
    expect(pflege.textContent).toContain('Angaben ansehen');
    // Antippen klappt das Formular IN der Karte auf (eingebettet, Knopf „Änderungen speichern" erst im letzten Schritt).
    await userEvent.click(pflege);
    expect(await screen.findByText(new RegExp(`Schritt 1 von ${SCHRITTE}`))).toBeInTheDocument();
    expect(pflege).toHaveAttribute('aria-expanded', 'true');
  }, 15_000);
});
