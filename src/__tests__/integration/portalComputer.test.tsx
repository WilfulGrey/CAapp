/** @vitest-environment jsdom */
// Kundenportal am Computer ohne Handyrahmen und das hängende Testsieger-Siegel (Registry #229). Martin 30.12.2026: „warum wird
// das kundenportal so angezeigt auch desktop und siegel oben so klein?“, „eine angepasst desktop-version“, „das Siegel soll
// schon oben sein. Nur halt eben über den Rand des Menübalkens hinaus weiter runter“, „mobil kann das Siegel Tick kleiner“.
//   - ab 768 px: zwei Pflegekräfte nebeneinander, „5 weitere …“ im freien Feld der Liste, Martas Nummer ausgeschrieben
//   - ab 1.200 px: Preis und Marta in der linken Spalte, dafür kein Reiter am Rand und kein zweiter Marta-Kasten
//   - Handy unverändert; das Formular behält seine Eingaben, wenn jemand das Fenster größer oder kleiner zieht
// jsdom kennt keine Medienabfragen: `matchMedia` steht hier für die Fensterbreite, reine CSS-Regeln prüft der Bilderlauf.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { server } from '../../../test/mocks/server';
import { http, HttpResponse } from 'msw';
import { defaultHandlers, defaultLead, sampleApplication, sampleCaregiver, sampleMatching } from '../../../test/fixtures/mamamia-mocks';
import { SIEGEL_KLEIN_AB, TestsiegerKopf } from '../../components/portal/EinstiegMinimal';
import { BREIT_AB, ZWEI_SPALTEN_AB, useAbBreite } from '../../hooks/useAbBreite';

vi.mock('../../lib/supabase', async () => {
  const actual = await vi.importActual<typeof import('../../lib/supabase')>('../../lib/supabase');
  return {
    ...actual,
    fetchLeadByToken: vi.fn(async (token: string) => token.startsWith('token-pc-')
      ? { lead: { ...defaultLead, token } as unknown as import('../../lib/supabase').Lead, error: null }
      : { lead: null, error: 'Token nicht gefunden' }),
    fetchNotfallTelefon: vi.fn(async () => null),
  };
});

import CustomerPortalPage from '../../pages/CustomerPortalPage';

// Fensterbreite, wie sie die Medienabfragen sehen. `ziehen` meldet die neue Breite wie der Browser.
let breite = 390;
const hoerer = new Set<() => void>();
const abfrage = (q: string) => {
  const ab = /min-width:\s*(\d+)px/.exec(q);
  return {
    get matches() { return ab ? breite >= Number(ab[1]) : false; },
    media: q,
    addEventListener: (_: string, f: () => void) => { hoerer.add(f); },
    removeEventListener: (_: string, f: () => void) => { hoerer.delete(f); },
  } as unknown as MediaQueryList;
};
const ziehen = (px: number) => act(() => { breite = px; [...hoerer].forEach((f) => f()); });
const scrollen = (y: number) => act(() => { Object.defineProperty(window, 'scrollY', { value: y, configurable: true }); window.dispatchEvent(new Event('scroll')); });

beforeAll(() => {
  window.URL.createObjectURL = vi.fn(() => 'blob:mock');
  window.scrollTo = vi.fn();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
  if (!('IntersectionObserver' in window)) {
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
      observe() {}
      disconnect() {}
      unobserve() {}
    };
  }
});
beforeEach(() => {
  localStorage.clear();
  hoerer.clear();
  breite = 390;
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  window.matchMedia = abfrage as typeof window.matchMedia;
  // 12 Uhr deutscher Zeit: Marta ist erreichbar.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T11:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});

const NUMMER = '089 200 000 830';
const kraft = (i: number) => ({
  ...sampleMatching, id: 20001 + i, is_best_matching: i === 0,
  caregiver: { ...sampleCaregiver, id: 60001 + i, first_name: `Kraft${String.fromCharCode(65 + i)}`, last_name: 'Test', hp_total_jobs: i === 0 ? 15 : 3 },
});
const zeilen = () => [...document.querySelectorAll('[data-pflegekraft-zeile]')] as HTMLElement[];
const liste = () => zeilen()[0].closest('ul')!;
const portal = async (token: string, kraefte: number) => {
  server.use(
    http.get('https://kostenrechner.primundus.de/api/lead-event', () => HttpResponse.json({ events: [] })),
    http.get('https://primundus.de/api/bewertungen-stand', () => HttpResponse.json({ schnitt: '4,9', wert: 4.9, anzahl: 126 })),
    ...defaultHandlers({ proxy: {
      listApplications: () => ({ JobOfferApplicationsWithPagination: { total: 0, data: [] } }),
      listMatchings: () => ({ JobOfferMatchingsWithPagination: { total: kraefte, data: Array.from({ length: kraefte }, (_, i) => kraft(i)) } }),
    } }),
  );
  window.history.replaceState({}, '', `/?token=${token}`);
  render(<CustomerPortalPage />);
  await waitFor(() => expect(zeilen()).toHaveLength(Math.min(5, kraefte)), { timeout: 5000 });
};

describe('Testsieger-Siegel hängt über den Rand der Kopfleiste', () => {
  it('oben groß, beim Scrollen klein, wieder oben wieder groß', () => {
    render(<TestsiegerKopf />);
    const kopf = document.querySelector('[data-testsieger-kopf]') as HTMLElement;
    const siegel = screen.getByRole('img', { name: 'Testsieger Die Welt' });
    expect(siegel.getAttribute('src')).toBe('/siegel-testsieger.webp');
    expect(kopf.dataset.siegelKlein).toBeUndefined();
    expect(siegel.className).not.toMatch(/scale-/);
    scrollen(SIEGEL_KLEIN_AB); // genau an der Grenze noch groß
    expect(kopf.dataset.siegelKlein).toBeUndefined();
    scrollen(SIEGEL_KLEIN_AB + 1);
    expect(kopf.dataset.siegelKlein).toBe('true');
    expect(siegel.className).toMatch(/scale-/);
    scrollen(0);
    expect(kopf.dataset.siegelKlein).toBeUndefined();
  });

  it('Handy 68 px, Computer 104 px; der Platzhalter ist nur so hoch wie das kleine Siegel, die Leiste wächst also nicht', () => {
    render(<TestsiegerKopf />);
    const platz = screen.getByRole('img', { name: 'Testsieger Die Welt' }).parentElement!;
    expect(platz.className).toMatch(/(^| )w-\[68px\]/);
    expect(platz.className).toContain('md:w-[104px]');
    expect(platz.className).toMatch(/(^| )h-11( |$)/);
    expect(platz.className).toContain('md:h-[52px]');
    // Tipps gehen durch das Siegel hindurch (es liegt über Gruß und Titel).
    expect(platz.className).toContain('pointer-events-none');
  });

  it('mit zweiter Zeile in der Leiste immer klein', () => {
    render(<TestsiegerKopf immerKlein />);
    expect((document.querySelector('[data-testsieger-kopf]') as HTMLElement).dataset.siegelKlein).toBe('true');
  });
});

describe('useAbBreite', () => {
  it('folgt der Fensterbreite und meldet sich beim Verlassen ab', () => {
    const { result, unmount } = renderHook(() => useAbBreite(BREIT_AB));
    expect(result.current).toBe(false);
    ziehen(BREIT_AB);
    expect(result.current).toBe(true);
    ziehen(BREIT_AB - 1);
    expect(result.current).toBe(false);
    unmount();
    expect(hoerer.size).toBe(0);
  });

  it('ohne Medienabfragen gilt das Handy; Safari vor 14 (kein addEventListener) nimmt die Breite vom Laden', () => {
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
    expect(renderHook(() => useAbBreite(BREIT_AB)).result.current).toBe(false);
    window.matchMedia = ((q: string) => ({ matches: true, media: q })) as unknown as typeof window.matchMedia;
    const alt = renderHook(() => useAbBreite(ZWEI_SPALTEN_AB));
    expect(alt.result.current).toBe(true);
    expect(() => alt.unmount()).not.toThrow();
  });
});

describe('Kundenportal vor dem ersten Speichern in breiten Fenstern', () => {
  it('Computer: Marta genau einmal, links unter dem Preis, mit Nummer; kein Reiter, „5 weitere …“ im freien Feld der Liste', async () => {
    breite = 1440;
    await portal('token-pc-computer', 17);
    const links = document.querySelector('[data-spalte-links]') as HTMLElement;
    const marta = document.querySelectorAll('[data-marta-beratung]');
    expect(marta).toHaveLength(1);
    expect(links.contains(marta[0])).toBe(true);
    expect(links.querySelector('[data-angebot-minimal]')!.compareDocumentPosition(marta[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(marta[0] as HTMLElement).getByRole('link', { name: new RegExp(NUMMER) }).getAttribute('href')).toBe('tel:+4989200000830');
    expect(document.body.textContent!.split(NUMMER)).toHaveLength(2);
    expect(document.querySelector('[data-reiter-anker]')).toBeNull();
    const feld = document.querySelector('[data-weitere-feld]') as HTMLElement;
    expect(feld.parentElement).toBe(liste());
    expect(feld.textContent).toBe('5 weitere Pflegekräfte anzeigen');
    expect(document.querySelectorAll('[data-weitere-anzeigen]')).toHaveLength(1);
  }, 20_000);

  it('Handy: alles wie bisher, Marta in der Liste mit rundem Anrufknopf, Reiter am Rand, „5 weitere …“ unter der Liste', async () => {
    await portal('token-pc-handy', 17);
    const marta = document.querySelectorAll('[data-marta-beratung]');
    expect(marta).toHaveLength(1);
    expect(document.getElementById('pflegekraefte')!.contains(marta[0])).toBe(true);
    expect(marta[0].textContent).not.toContain(NUMMER);
    expect(document.querySelector('[data-reiter-anker]')).not.toBeNull();
    expect(document.querySelector('[data-weitere-feld]')).toBeNull();
    expect(liste().contains(document.querySelector('[data-weitere-anzeigen]'))).toBe(false);
    expect(liste().children).toHaveLength(5);
  }, 20_000);

  it('zwei nebeneinander: Bei ungerader Zahl füllt ein leeres Feld die Reihe, bei gerader nicht', async () => {
    breite = 900;
    await portal('token-pc-ungerade', 3);
    expect(liste().children).toHaveLength(4);
    expect(liste().lastElementChild!.getAttribute('aria-hidden')).toBe('true');
    expect(liste().lastElementChild!.textContent).toBe('');
    // Zwischen 768 und 1.199 px steht Marta weiter in der Karte der Liste, der Reiter bleibt.
    expect(document.getElementById('pflegekraefte')!.querySelector('[data-marta-beratung]')).not.toBeNull();
    expect(document.querySelector('[data-reiter-anker]')).not.toBeNull();
  }, 20_000);

  it('gerade Zahl: kein leeres Feld', async () => {
    breite = 900;
    await portal('token-pc-gerade', 4);
    expect(liste().children).toHaveLength(4);
    expect(liste().querySelector('[aria-hidden="true"]:empty')).toBeNull();
  }, 20_000);

  it('Fenster größer und kleiner ziehen: Die Antwort im Formular bleibt, Marta wechselt den Platz und steht nie doppelt', async () => {
    const user = userEvent.setup();
    await portal('token-pc-ziehen', 5);
    const formular = () => document.getElementById('pflegesituation-formular')!;
    const vorher = formular();
    const leer = within(vorher).getAllByRole('button', { name: 'Weiblich' })[0].className;
    await user.click(within(vorher).getAllByRole('button', { name: 'Weiblich' })[0]);
    const gewaehlt = () => within(formular()).getAllByRole('button', { name: 'Weiblich' })[0].className;
    const klasse = gewaehlt();
    expect(klasse).not.toBe(leer); // der Klick hat wirklich gewählt
    for (const px of [1440, 900, 390, 1300]) {
      ziehen(px);
      expect(formular()).toBe(vorher);
      expect(gewaehlt()).toBe(klasse);
      expect(document.querySelectorAll('[data-marta-beratung]')).toHaveLength(1);
      expect(!!document.querySelector('[data-spalte-links] [data-marta-beratung]')).toBe(px >= ZWEI_SPALTEN_AB);
    }
  }, 20_000);
});

describe('Computer: Randfälle', () => {
  it('abends: Martas Nummer steht grau da, ohne Anruf-Link, mit Hinweis auf WhatsApp', async () => {
    vi.setSystemTime(new Date('2026-12-30T21:00:00Z'));
    breite = 1440;
    await portal('token-pc-abends', 5);
    const marta = document.querySelector('[data-spalte-links] [data-marta-beratung]') as HTMLElement;
    expect(marta.querySelector('[data-anrufen-aus]')!.textContent).toBe(NUMMER);
    expect(marta.querySelector('a[href^="tel:"]')).toBeNull();
    expect(marta.textContent).toContain('Außerhalb der Geschäftszeiten können Sie Marta per WhatsApp schreiben.');
  }, 20_000);

  it('Liste lädt: sechs Platzhalter, Marta steht schon links; keine Pflegekraft: Formular und Marta bleiben', async () => {
    breite = 1440;
    let fertig = () => {};
    const warten = new Promise<void>((r) => { fertig = r; });
    server.use(
      http.get('https://kostenrechner.primundus.de/api/lead-event', () => HttpResponse.json({ events: [] })),
      http.get('https://primundus.de/api/bewertungen-stand', () => HttpResponse.json({ schnitt: '4,9', wert: 4.9, anzahl: 126 })),
      http.post('https://test.supabase.co/functions/v1/mamamia-proxy', async ({ request }) => {
        if ((await request.clone().json() as { action?: string }).action !== 'listMatchings') return undefined;
        await warten;
        return HttpResponse.json({ data: { JobOfferMatchingsWithPagination: { total: 0, data: [] } } });
      }),
      ...defaultHandlers({ proxy: { listApplications: () => ({ JobOfferApplicationsWithPagination: { total: 0, data: [] } }) } }),
    );
    window.history.replaceState({}, '', '/?token=token-pc-laedt');
    render(<CustomerPortalPage />);
    const platzhalter = () => document.querySelector('#pflegekraefte ul[aria-busy="true"]');
    await waitFor(() => expect(platzhalter()?.children).toHaveLength(6), { timeout: 5000 });
    expect(document.querySelectorAll('[data-spalte-links] [data-marta-beratung]')).toHaveLength(1);
    act(() => fertig());
    await waitFor(() => expect(platzhalter()).toBeNull(), { timeout: 5000 });
    expect(zeilen()).toHaveLength(0);
    expect(document.getElementById('pflegesituation-formular')).not.toBeNull();
    expect(document.querySelectorAll('[data-marta-beratung]')).toHaveLength(1);
    expect(document.querySelector('[data-reiter-anker]')).toBeNull();
  }, 20_000);
});

describe('Seite hinter „Angebot prüfen“', () => {
  const oeffnen = async (token: string) => {
    server.use(
      http.get('https://kostenrechner.primundus.de/api/lead-event', () => HttpResponse.json({ events: [] })),
      http.get('https://primundus.de/api/bewertungen-stand', () => HttpResponse.json({ schnitt: '4,9', wert: 4.9, anzahl: 126 })),
      ...defaultHandlers({ proxy: { listApplications: () => ({ JobOfferApplicationsWithPagination: { total: 1, data: [sampleApplication] } }) } }),
    );
    window.history.replaceState({}, '', `/?token=${token}`);
    const seite = render(<CustomerPortalPage />);
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(await screen.findByRole('button', { name: /^Angebot prüfen$/ }, { timeout: 5000 }));
    await screen.findByRole('dialog');
    return seite;
  };

  it('Computer: steht, solange das Fenster offen ist, und scrollt danach wieder', async () => {
    breite = 1440;
    const seite = await oeffnen('token-pc-fenster');
    expect(document.body.style.overflow).toBe('hidden');
    seite.unmount();
    expect(document.body.style.overflow).toBe('');
  }, 20_000);

  it('Handy: wie bisher ohne Sperre', async () => {
    await oeffnen('token-pc-fenster-handy');
    expect(document.body.style.overflow).toBe('');
  }, 20_000);
});

describe('Handyrahmen am Computer', () => {
  // „Link abgelaufen“ und die Übersicht mehrerer Einsätze stehen noch im Rahmen wie bisher; sie folgen nach Martins Freigabe am Bild.
  const NOCH_MIT_RAHMEN = ['ExpiredLinkScreen.tsx', 'JobsOverviewPage.tsx', 'JobsPreviewPage.tsx'];
  it('kommt im Portal nicht zurück: kein fester 390-px-Rahmen, kein eigener Scrollbereich', () => {
    const dateien = (ordner: string): string[] => readdirSync(ordner, { withFileTypes: true }).flatMap((e) =>
      e.name === '__tests__' || NOCH_MIT_RAHMEN.includes(e.name) ? [] : e.isDirectory() ? dateien(join(ordner, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [join(ordner, e.name)] : []);
    const treffer = dateien(join(process.cwd(), 'src')).filter((d) => /md:w-\[390px\]|portal-scroll-container/.test(readFileSync(d, 'utf8')));
    expect(treffer).toEqual([]);
  });
});
