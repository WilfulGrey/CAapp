/** @vitest-environment jsdom */
// A/B-Test im Portal mit echtem Kundenlink (Registry #232, #236): Das Portal fragt den Server einmal mit dem Token, zeigt die
// zugeteilte Fassung und bei jeder Störung die heutige. Kein Umspringen: Bis zur Antwort stehen nur Platzhalter da.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/mocks/server';
import { bridgeHandler, defaultHandlers, defaultLead, sampleCaregiver, sampleMatching } from '../../../test/fixtures/mamamia-mocks';

const rechner = vi.hoisted(() => ({ angaben: {} as Record<string, unknown> }));
vi.mock('../../lib/supabase', async () => ({
  ...(await vi.importActual<typeof import('../../lib/supabase')>('../../lib/supabase')),
  fetchLeadByToken: vi.fn(async (token: string) => ({
    lead: { ...defaultLead, token, kalkulation: { ...(defaultLead as unknown as { kalkulation: object }).kalkulation, formularDaten: rechner.angaben } } as unknown as import('../../lib/supabase').Lead,
    error: null,
  })),
  fetchNotfallTelefon: vi.fn(async () => null),
}));

import CustomerPortalPage from '../../pages/CustomerPortalPage';
import { _resetCache } from '../../lib/mamamia/caregiverCache';
import { vormerkSchluessel } from '../../lib/vormerkungen';
import { LISTE_KNOPF, LISTE_TITEL, LISTE_ZEILE } from '../../components/portal/EinstiegMinimal';

beforeAll(() => {
  window.URL.createObjectURL = vi.fn(() => 'blob:mock');
  window.scrollTo = vi.fn();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
  if (!('IntersectionObserver' in window)) {
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} };
  }
});
/** Erste Kennung der Pflegekräfte, je Test eine andere: Das Vorladen des vorigen Tests schreibt sonst noch in den Zwischenspeicher. */
let erste = 60001;
beforeEach(() => { erste += 100; localStorage.clear(); _resetCache(); rechner.angaben = { betreuung_fuer: 'ehepaar', mobilitaet: 'rollstuhl', nachteinsaetze: 'taeglich' }; });

type Meldung = { event?: string; metadata?: Record<string, unknown> };
const NAMEN = ['Ada', 'Bea', 'Cora', 'Dana', 'Eva', 'Fina', 'Gerda', 'Hanna', 'Ines', 'Jana', 'Karla', 'Lena', 'Mira', 'Nora'];
/** `passung` je Pflegekraft (sonst 100); `mobil`: Mobilitätsstufen in ihrem Profil (sonst keine Angabe). */
function oeffnen(name: string, antwort: () => Response | Promise<Response>, { passung = {}, mobil = {}, profil, adresse = '' }: { passung?: Record<number, number | null>; mobil?: Record<number, string[]>; profil?: (id: number) => unknown; adresse?: string } = {}) {
  const fragen: unknown[] = [], meldungen: Meldung[] = [], ab = erste;
  server.use(
    http.post('https://kostenrechner.primundus.de/api/ab-portal', async ({ request }) => { fragen.push(await request.json()); return antwort(); }),
    http.get('https://kostenrechner.primundus.de/api/lead-event', () => HttpResponse.json({ events: [] })),
    http.get('https://primundus.de/api/bewertungen-stand', () => HttpResponse.json({ schnitt: '4,9', wert: 4.9, anzahl: 126 })),
    bridgeHandler((b) => { meldungen.push(b as Meldung); }),
    ...defaultHandlers({ proxy: {
      listApplications: () => ({ JobOfferApplicationsWithPagination: { total: 0, data: [] } }),
      listMatchings: () => ({ JobOfferMatchingsWithPagination: { total: NAMEN.length, data: NAMEN.map((vorname, i) => ({
        ...sampleMatching, id: 20001 + i, percentage_match: i in passung ? passung[i] : 100,
        caregiver: { ...sampleCaregiver, id: ab + i, first_name: vorname, last_name: 'Test', hp_total_jobs: NAMEN.length - i },
      })) } }),
      getCaregiver: (v?: { id?: number }) => profil ? profil(v?.id ?? 0) : ({ Caregiver: { ...sampleCaregiver, id: v?.id, mobilities: (mobil[(v?.id ?? 0) - ab] ?? []).map((mobility) => ({ mobility })) } }),
    } as never }),
  );
  window.history.replaceState({}, '', `/?token=token-ab-${name}${adresse}`);
  const { container } = render(<CustomerPortalPage />);
  const q = (s: string) => container.querySelector<HTMLElement>(s);
  const zeilen = () => [...container.querySelectorAll<HTMLElement>('[data-pflegekraft-zeile]')];
  return { q, zeilen, fragen, meldungen, texte: () => zeilen().map((z) => z.querySelector('[data-passt]')?.textContent) };
}
const NEU = () => HttpResponse.json({ los: 'neu', zeigt: 'neu' });
const gescrollt = () => (Element.prototype.scrollIntoView as unknown as { mock: { contexts: Element[] } }).mock.contexts.map((e) => e.id);

describe('Welche Fassung der Kunde sieht', () => {
  it.each([
    ['neu', NEU, 3, 'Passende Pflegekräfte für Sie'],
    ['alt', () => HttpResponse.json({ los: 'alt', zeigt: 'alt' }), 5, LISTE_TITEL],
    ['gestört', () => HttpResponse.json({}, { status: 500 }), 5, LISTE_TITEL],
  ])('Server sagt %s: genau diese Fassung, eine Frage mit dem Token', async (name, antwort, anzahl, titel) => {
    const { q, zeilen, fragen } = oeffnen(name, antwort);
    await waitFor(() => expect(zeilen()).toHaveLength(anzahl), { timeout: 8000 });
    expect(q('#pflegekraefte-titel')!.textContent).toContain(titel);
    expect(!!q('[data-liste-oben]')).toBe(name === 'neu');
    expect(fragen).toEqual([{ token: `token-ab-${name}` }]);
  }, 15000);

  it('bis zur Antwort: Platzhalter statt Pflegekräfte, Überschrift und Satz unsichtbar, nichts springt um', async () => {
    let los: (r: Response) => void = () => {};
    const { q, zeilen } = oeffnen('wartet', () => new Promise<Response>((r) => { los = r; }));
    await waitFor(() => expect(q('#pflegekraefte-titel')).not.toBeNull(), { timeout: 8000 });
    await new Promise((r) => setTimeout(r, 400)); // die Liste wäre längst da
    expect([zeilen().length, !!q('[data-platzhalter]'), q('#pflegekraefte-titel')!.className.includes('invisible'), q('[data-liste-zeile]')!.className.includes('invisible')]).toEqual([0, true, true, true]);
    los(HttpResponse.json({ zeigt: 'neu' }));
    await waitFor(() => expect(zeilen()).toHaveLength(3), { timeout: 8000 });
    expect(q('#pflegekraefte-titel')!.className).not.toContain('invisible');
  }, 15000);

  it('die heutige Fassung enthält nichts von der neuen, die neue nichts von den ersetzten Stellen der heutigen', async () => {
    const alt = oeffnen('alt-rein', () => HttpResponse.json({ zeigt: 'alt' }));
    await waitFor(() => expect(alt.zeilen()).toHaveLength(5), { timeout: 8000 });
    const altText = document.body.textContent!;
    for (const t of ['Bewerbungen erhalten↓', '100\u00a0% passend', 'Passend zu Ihren bisherigen Angaben', 'Sie entscheiden in Ruhe', 'So erhalten Sie Bewerbungen', 'Kurz beschreiben, wobei Hilfe benötigt wird']) expect(altText).not.toContain(t);
    for (const t of [LISTE_ZEILE, LISTE_KNOPF, 'So finden Sie die richtige Pflegekraft']) expect(altText).toContain(t);
    document.body.innerHTML = '';
    const neu = oeffnen('neu-rein', NEU);
    await waitFor(() => expect(neu.zeilen()).toHaveLength(3), { timeout: 8000 });
    const neuText = document.body.textContent!;
    for (const t of [LISTE_TITEL, LISTE_ZEILE, LISTE_KNOPF, 'So finden Sie die richtige Pflegekraft']) expect(neuText).not.toContain(t);
  }, 25000);
});

describe('Sprung aus der Mail (goto=anfragen)', () => {
  it.each(['alt', 'neu'])('wartet auf die Antwort des Tests, damit das Formular danach nicht verrutscht: %s', async (haelfte) => {
    let los: (r: Response) => void = () => {};
    (Element.prototype.scrollIntoView as unknown as { mockClear: () => void }).mockClear();
    const { q, zeilen } = oeffnen(`mail-${haelfte}`, () => new Promise<Response>((r) => { los = r; }), { adresse: '&goto=anfragen' });
    await waitFor(() => expect(q('[data-platzhalter], #pflegekraefte [aria-busy]')).not.toBeNull(), { timeout: 8000 });
    await new Promise((r) => setTimeout(r, 600)); // die Liste wäre längst da
    expect([zeilen().length, gescrollt().includes('patientendaten')]).toEqual([0, false]);
    los(HttpResponse.json({ zeigt: haelfte }));
    await waitFor(() => expect(gescrollt()).toContain('patientendaten'), { timeout: 8000 });
    expect(zeilen()).toHaveLength(haelfte === 'neu' ? 3 : 5);
  }, 15000);
});

describe('Neue Fassung: Knöpfe, weitere Pflegekräfte, Vormerken', () => {
  it('beide grünen Knöpfe und der in „So geht es weiter“ führen ins Formular, jeder mit eigener Quelle', async () => {
    const { q, zeilen, meldungen } = oeffnen('knoepfe', NEU);
    await waitFor(() => expect(zeilen()).toHaveLength(3), { timeout: 8000 });
    const user = userEvent.setup();
    for (const s of ['[data-liste-oben] button', '[data-liste-knopf] button', '[data-ablauf-link]']) {
      expect(q(s)!.textContent).toBe('Bewerbungen erhalten');
      expect(q(s)!.className).toContain('bg-pm-green');
      await user.click(q(s)!);
    }
    await waitFor(() => expect(meldungen.filter((m) => m.event === 'zur_pflegesituation').map((m) => m.metadata)).toEqual(
      ['oben', 'hauptknopf', 'schritte'].map((quelle) => ({ quelle, vor_speichern: true }))));
    expect(gescrollt()).toContain('patientendaten');
  }, 15000);

  it('„Weitere Pflegekräfte ansehen“: drei, dann acht, dann dreizehn, danach kein Link; nie grün', async () => {
    const { q, zeilen, meldungen } = oeffnen('weitere', NEU);
    await waitFor(() => expect(zeilen()).toHaveLength(3), { timeout: 8000 });
    const user = userEvent.setup();
    const link = () => q('[data-weitere-anzeigen]');
    expect(link()!.textContent).toBe('Weitere Pflegekräfte ansehen');
    expect(link()!.className).toContain('text-pm-taupe-ink');
    expect(link()!.className).not.toMatch(/pm-green/);
    const vorher = zeilen().map((z) => z.dataset.pflegekraftZeile);
    await user.click(link()!);
    await waitFor(() => expect(zeilen()).toHaveLength(8));
    expect(zeilen().slice(0, 3).map((z) => z.dataset.pflegekraftZeile)).toEqual(vorher);
    expect(q('[data-liste-zahl]')!.textContent).toBe('8');
    await user.click(link()!);
    await waitFor(() => expect(zeilen()).toHaveLength(13));
    expect(link()).toBeNull();
    await waitFor(() => expect(meldungen.filter((m) => m.event === 'weitere_pflegekraefte').map((m) => m.metadata)).toEqual([{ seite: 1 }, { seite: 2 }]));
  }, 15000);

  it('eine schon eingeladene Pflegekraft weiter hinten bleibt sichtbar und behält ihre grüne Zeile', async () => {
    localStorage.setItem(vormerkSchluessel('token-ab-vorgemerkt'), JSON.stringify([erste + 4]));
    const { q, zeilen } = oeffnen('vorgemerkt', NEU);
    await waitFor(() => expect(zeilen()).toHaveLength(8), { timeout: 8000 });
    expect(q(`[data-pflegekraft-zeile="${erste + 4}"] [data-zeile-eingeladen]`)!.textContent).toBe('Eingeladen');
  }, 15000);
});

describe('Neue Fassung: „100 % passend“ sagt nur, was stimmt', () => {
  it('ohne Angabe im Profil gelten die Angaben des Kunden; widerspricht das Profil, fehlt die Mobilität und die 100 %', async () => {
    const { texte, zeilen } = oeffnen('passt', NEU, { mobil: { 1: ['Mobile', 'Walker'], 2: ['Wheelchair'] } });
    await waitFor(() => expect(zeilen()).toHaveLength(3), { timeout: 8000 });
    await waitFor(() => expect(texte()).toEqual([
      '100\u00a0% passendRollstuhl, 2\u00a0Personen, Hilfe\u00a0nachts',
      'Passend2\u00a0Personen, Hilfe\u00a0nachts',
      '100\u00a0% passendRollstuhl, 2\u00a0Personen, Hilfe\u00a0nachts',
    ]));
    await waitFor(() => expect(document.querySelector('[data-passt] .invisible')).toBeNull());
  }, 15000);

  it('ist das Profil nicht zu laden, steht dort „Passend“ ohne die Mobilität, nie „100 %“', async () => {
    const { texte, zeilen } = oeffnen('ohneprofil', NEU, { profil: () => ({ Caregiver: null }) });
    await waitFor(() => expect(zeilen()).toHaveLength(3), { timeout: 8000 });
    await waitFor(() => expect(new Set(texte())).toEqual(new Set(['Passend2\u00a0Personen, Hilfe\u00a0nachts'])));
    await waitFor(() => expect(document.querySelector('[data-passt] .invisible')).toBeNull());
  }, 15000);

  it('meldet mamamia weniger als 100 oder nichts, steht dort nur „Passend“', async () => {
    const { texte, zeilen } = oeffnen('wert', NEU, { passung: { 0: 80, 1: null } });
    await waitFor(() => expect(zeilen()).toHaveLength(3), { timeout: 8000 });
    await waitFor(() => expect(texte().map((t) => /^100/.test(t!))).toEqual([false, false, true]));
  }, 15000);

  it('ohne solche Angaben: „Deutsch wie gewünscht“ nur, wenn der Kunde eine Stufe gewählt hat', async () => {
    rechner.angaben = { betreuung_fuer: '1-person', mobilitaet: 'mobil', nachteinsaetze: 'nein' };
    const { texte, zeilen } = oeffnen('leer', NEU);
    await waitFor(() => expect(zeilen()).toHaveLength(3), { timeout: 8000 });
    expect(new Set(texte())).toEqual(new Set(['100\u00a0% passend']));
  }, 15000);
});
