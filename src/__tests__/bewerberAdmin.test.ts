// @vitest-environment node
/**
 * Admin → Bewerber (Registry #224): beide Stellen getrennt, neueste oben, polnische Antworten auf Deutsch.
 * Geprüft an `project 3/lib/bewerber-admin.ts` und der Route `app/api/admin/bewerber/route.ts`. Alle Personen erfunden.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { nextServer } = vi.hoisted(() => ({
  nextServer: () => ({
    NextResponse: {
      json: (body: unknown, init?: { status?: number; headers?: Record<string, string> }) => ({ body, status: init?.status ?? 200, headers: init?.headers ?? {} }),
    },
  }),
}));
vi.mock('next/server', () => nextServer());
vi.mock('../../project 3/node_modules/next/server', () => nextServer());
vi.mock('@/lib/bewerber-admin', async () => import('../../project 3/lib/bewerber-admin'));

const abfrage = vi.fn();
let antwort: { data: unknown; error: { message: string } | null } = { data: [], error: null };
vi.mock('@/lib/bewertungen-server', () => ({
  fehlerText: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  supabaseDienst: () => ({
    from: (tabelle: string) => ({
      select: (spalten: string) => ({
        order: (feld: string, o: { ascending: boolean }) => ({
          limit: async (n: number) => { abfrage(tabelle, spalten, feld, o.ascending, n); return antwort; },
        }),
      }),
    }),
  }),
}));

import { BEWERBER_SPALTEN, bewerberGruppen, eingangText, MAX_BEWERBER, type BewerberDbZeile } from '../../project 3/lib/bewerber-admin';
import { STELLEN, telLink } from '../../project 3/lib/bewerbung';
import { GET } from '../../project 3/app/api/admin/bewerber/route';

const zeile = (id: string, stelle: string, eingang_at: string, werte: string[], mehr: Partial<BewerberDbZeile> = {}): BewerberDbZeile => {
  const s = STELLEN.find((x) => x.slug === stelle);
  return {
    id, stelle, name: `Person ${id}`, telefon: '+48500100200', email: `${id}@example.org`, eingang_at,
    antworten: werte.map((wert, i) => ({ frage: s?.fragen[i].kurz ?? `Frage ${i + 1}`, wert })), ...mehr,
  };
};
const PL = ['Dobrze, z drobnymi błędami', 'Ponad 3 lata', 'Od zaraz'];
const DE = ['2 bis 5 Jahre', 'Selbstständig', '10 bis 20'];

describe('Gruppen', () => {
  const gruppen = bewerberGruppen([
    zeile('pl-alt', 'obsluga-agencji', '2026-12-28T13:05:00+00:00', PL),
    zeile('de-1', 'vertriebspartner', '2026-12-28T18:00:00+00:00', DE, { telefon: '0170 1234567' }),
    zeile('pl-neu', 'obsluga-agencji', '2026-12-29T07:41:00+00:00', PL),
  ]);

  it('beide Stellen getrennt, in jeder die neueste Bewerbung oben', () => {
    expect(gruppen.map((g) => [g.stelle, g.bewerber.map((b) => b.id)])).toEqual([
      ['Agenturbetreuer Polen', ['pl-neu', 'pl-alt']],
      ['Vertriebspartner Deutschland', ['de-1']],
    ]);
  });

  it('ganze Fragen als Überschrift, polnische Antworten auf Deutsch', () => {
    expect(gruppen[0]).toMatchObject({ uebersetzt: true, fragen: ['Wie gut sprichst du Deutsch?', 'Wie viel Erfahrung hast du in Verkauf oder Kundenbetreuung?', 'Wann kannst du anfangen?'] });
    expect(gruppen[0].bewerber[0].antworten).toEqual(['Gut, mit kleinen Fehlern', 'Über 3 Jahre', 'Sofort']);
    expect(gruppen[1]).toMatchObject({ uebersetzt: false, fragen: ['Wie viel Erfahrung hast du im Vertrieb?', 'Wie bist du aktuell beruflich tätig?', 'Wie viele Stunden pro Woche kannst du investieren?'] });
    expect(gruppen[1].bewerber[0].antworten).toEqual(DE);
  });

  it('jede Antwort des polnischen Formulars hat eine deutsche Fassung', () => {
    for (const s of STELLEN.filter((x) => x.sprache === 'pl')) {
      for (const f of s.fragen) expect(Object.keys(f.deutsch ?? {}).sort()).toEqual(Object.keys(f.optionen).sort());
    }
  });

  it('ohne Bewerbungen bleiben beide Stellen sichtbar', () => {
    expect(bewerberGruppen([]).map((g) => [g.slug, g.bewerber.length])).toEqual([['obsluga-agencji', 0], ['vertriebspartner', 0]]);
  });

  it('unbekannte und fehlende Antworten gehen nicht verloren und verrutschen nicht', () => {
    const [pl] = bewerberGruppen([zeile('x', 'obsluga-agencji', '2026-12-29T07:41:00+00:00', [], {
      antworten: [{ frage: 'Kann anfangen', wert: 'Od zaraz' }, { frage: 'Deutsch', wert: 'C1' }],
    })]);
    expect(pl.bewerber[0].antworten).toEqual(['C1', 'keine Angabe', 'Sofort']);
    expect(bewerberGruppen([zeile('leer', 'obsluga-agencji', '2026-12-29T07:41:00+00:00', [], { antworten: null })])[0].bewerber[0].antworten).toEqual(['keine Angabe', 'keine Angabe', 'keine Angabe']);
  });

  it('eine Stelle, die der Code nicht kennt, bekommt eine eigene Gruppe', () => {
    const neu = bewerberGruppen([zeile('n', 'fahrer', '2026-12-29T07:41:00+00:00', ['Ja', 'Nein'])])[2];
    expect(neu).toMatchObject({ slug: 'fahrer', stelle: 'fahrer', fragen: ['Frage 1', 'Frage 2'] });
    expect(neu.bewerber[0].antworten).toEqual(['Ja', 'Nein']);
  });

  it('Eingang in Berliner Zeit, Sommer wie Winter', () => {
    expect(eingangText('2026-12-29T07:41:00+00:00')).toBe('29.12. 08:41 Uhr');
    expect(eingangText('2026-12-31T23:30:00+00:00')).toBe('01.01. 00:30 Uhr');
    expect(eingangText('2026-07-01T07:41:00+00:00')).toBe('01.07. 09:41 Uhr');
  });
});

describe('Telefonnummer', () => {
  it('Landesvorwahl ergänzt, doppelte Vorwahl entfernt', () => {
    expect(telLink('0170 1234567', 'de')).toBe('+491701234567');
    expect(telLink('500 100 200', 'pl')).toBe('+48500100200');
    expect(telLink('+49 49 170 1234567', 'de')).toBe('+491701234567');
    expect(telLink('+49 0170 1234567', 'de')).toBe('+491701234567');
    expect(telLink('+48 48 500 100 200', 'pl')).toBe('+48500100200');
  });
  it('richtige Nummern bleiben, wie sie sind', () => {
    for (const n of ['+491701234567', '+4915112345678', '+494941123456', '+48484001002', '+48500100200', '+436641234567']) expect(telLink(n, 'de')).toBe(n);
  });
});

describe('GET /api/admin/bewerber', () => {
  const ruf = (cookie?: string) =>
    GET({ cookies: { get: (n: string) => (n === 'admin_auth' && cookie !== undefined ? { value: cookie } : undefined) } } as never) as unknown as Promise<{ body: any; status: number; headers: Record<string, string> }>;

  beforeEach(() => { abfrage.mockClear(); antwort = { data: [], error: null }; vi.stubEnv('ADMIN_PASSWORD', 'nur-im-test'); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('ohne oder mit falscher Anmeldung 401, die Tabelle wird nicht gelesen', async () => {
    for (const c of [undefined, '', 'falsch']) expect((await ruf(c)).status).toBe(401);
    vi.stubEnv('ADMIN_PASSWORD', '');
    for (const c of [undefined, '']) expect((await ruf(c)).status).toBe(401);
    expect(abfrage).not.toHaveBeenCalled();
  });

  it('angemeldet: Gruppen, nie zwischengespeichert, nur die gebrauchten Spalten', async () => {
    antwort = { data: [zeile('a', 'vertriebspartner', '2026-12-29T07:41:00+00:00', DE)], error: null };
    const r = await ruf('nur-im-test');
    expect(r.status).toBe(200);
    expect(r.headers['Cache-Control']).toBe('no-store');
    expect(r.body.grenze).toBeNull();
    expect(r.body.gruppen[1].bewerber).toHaveLength(1);
    expect(abfrage).toHaveBeenCalledWith('bewerbungen', BEWERBER_SPALTEN, 'eingang_at', false, MAX_BEWERBER);
    for (const s of ['ip_hash', 'utm']) expect(BEWERBER_SPALTEN).not.toContain(s);
  });

  it('meldet, wenn die Grenze erreicht ist, und einen Datenbankfehler', async () => {
    antwort = { data: Array.from({ length: MAX_BEWERBER }, (_, i) => zeile(`b${i}`, 'obsluga-agencji', '2026-12-29T07:41:00+00:00', PL)), error: null };
    expect((await ruf('nur-im-test')).body.grenze).toBe(MAX_BEWERBER);
    antwort = { data: null, error: { message: 'weg' } };
    expect(await ruf('nur-im-test')).toMatchObject({ status: 500, body: { fehler: 'Bewerber konnten nicht geladen werden: weg' } });
  });
});
