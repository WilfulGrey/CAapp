/*
 * Los am Einstieg des Kostenrechners (Registry #227): halbe-halbe, 30 Tage gemerkt, jede Ausnahme, erzwungene Hälfte
 * zählt als `test`, `seite_gesehen` genau einmal je Seitenaufruf. `test_arm` an der Anfrage prüft
 * angebotAnfordernBestaetigung.test.ts am echten Handler.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOS_KEY, LOS_TAGE, LOS_TEST, TEST_ARME, ziehe, ZWANG_KEY, type Aufruf } from '../../project 3/lib/rechner-los';
import { pruefeZaehler } from '../../project 3/lib/zaehler';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const COMPUTER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const FB = 'A'.repeat(32);
const TAG = 86_400_000;
const HEUTE = 20_800 * TAG + 5 * 3_600_000;

function speicher(vorbelegt: Record<string, string> = {}) {
  const m = new Map(Object.entries(vorbelegt));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
}
const kaputt = { getItem: () => { throw new Error('gesperrt'); }, setItem: () => { throw new Error('gesperrt'); } };
const aufruf = (a: Partial<Aufruf> = {}): Aufruf => ({
  search: '', hash: '', referrer: '', ua: COMPUTER, sitzung: speicher(), dauerhaft: speicher(), zufall: () => 0.1, jetzt: HEUTE, ...a,
});

describe('Los', () => {
  it('fällt halbe-halbe: von 1.000 gleichmäßig verteilten Zufallszahlen bekommen genau 500 „neu“', () => {
    const neu = Array.from({ length: 1000 }, (_, i) => ziehe(aufruf({ zufall: () => i / 1000 }))).filter((l) => l?.variante === 't1_neu');
    expect(neu).toHaveLength(500);
    expect(LOS_TEST).toEqual({ aktiv: true, anteilNeu: 0.5 });
  });

  it('bleibt 30 Tage, auch in einer neuen Sitzung, und fällt danach neu', () => {
    const dauerhaft = speicher();
    expect(ziehe(aufruf({ dauerhaft }))).toEqual({ haelfte: 'neu', variante: 't1_neu' });
    for (const tage of [0, 1, 29, 30]) {
      expect(ziehe(aufruf({ dauerhaft, zufall: () => 0.9, jetzt: HEUTE + tage * TAG })), `Tag ${tage}`).toEqual({ haelfte: 'neu', variante: 't1_neu' });
    }
    expect(ziehe(aufruf({ dauerhaft, zufall: () => 0.9, jetzt: HEUTE + 31 * TAG }))).toEqual({ haelfte: 'alt', variante: 't1_alt' });
    expect(LOS_TAGE).toBe(30);
  });

  it('merkt nur Hälfte und Tag, sonst nichts', () => {
    const a = aufruf({ dauerhaft: speicher(), sitzung: speicher() });
    ziehe(a);
    expect([...(a.dauerhaft as ReturnType<typeof speicher>).m]).toEqual([[LOS_KEY, '{"v":"neu","t":20800}']]);
    expect((a.sitzung as ReturnType<typeof speicher>).m.size).toBe(0);
  });

  it('ein kaputter oder unmöglicher Eintrag fällt neu; ohne Speicher gibt es kein Los', () => {
    for (const roh of ['kaputt', 'null', '{"v":"neu"}', '{"v":"quatsch","t":20800}', '{"v":"neu","t":29000}']) {
      expect(ziehe(aufruf({ dauerhaft: speicher({ [LOS_KEY]: roh }), zufall: () => 0.9 }))?.variante, roh).toBe('t1_alt');
    }
    expect(ziehe(aufruf({ dauerhaft: kaputt }))).toEqual({ haelfte: 'alt', variante: 'alt' });
  });

  it('Test aus: das alte Los wird nicht gelesen, alles zählt als alt, die Ausnahmen bleiben', () => {
    const aus = { aktiv: false, anteilNeu: 0.5 };
    const dauerhaft = speicher({ [LOS_KEY]: '{"v":"neu","t":20800}' });
    expect(ziehe(aufruf({ dauerhaft }), aus)).toEqual({ haelfte: 'alt', variante: 'alt' });
    expect(ziehe(aufruf({ search: '?start=1' }), aus)).toBeNull();
  });
});

const params = (src: string) => speicher({ _prim_ad_params: JSON.stringify({ src }) });
const AUSNAHMEN: [string, Partial<Aufruf>][] = [
  ['Direkteinstieg ?start=1', { search: '?start=1', ua: IPHONE }],
  ['Knopf auf primundus.de', { search: '?start=1&src=apex-startseite', referrer: 'https://primundus.de/' }],
  ['Karte auf /live', { search: '?start=1&src=live' }],
  ['/live ohne start=1', { search: '?src=live-hilfe', ua: IPHONE }],
  ['Logo auf /live', { referrer: 'https://kostenrechner.primundus.de/live' }],
  ['Logo auf /live mit Zusatz', { referrer: 'https://kostenrechner.primundus.de/live?utm_source=google' }],
  ['später in derselben Sitzung nach /live', { sitzung: params('live') }],
  ['Knopf der Facebook-Mail', { search: '?utm_source=facebook&utm_medium=lead_mail', hash: `#fb=${FB}`, ua: IPHONE }],
  ['Facebook-Mail nach dem Neuladen', { sitzung: speicher({ _prim_fb: FB }), ua: IPHONE }],
  ['Programm folgt einem Link von primundus.de', { search: '?src=apex-kosten-schluss' }],
  ['Programm auf einer Ortsseite', { search: '?src=ort-worms-kopf' }],
  ['Programm nach dem Neuladen', { sitzung: params('apex-startseite') }],
  ['HeadlessChrome', { ua: COMPUTER.replace('Chrome/', 'HeadlessChrome/') }],
  ['Googlebot', { ua: 'Mozilla/5.0 (Linux; Android 6.0.1) Chrome/143.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }],
  ['Prüflauf mit iPhone OS 17_0', { ua: IPHONE.replace('18_5', '17_0').replace('Version/18.5', 'Version/17.0') }],
  ['bekannter Bot Chrome 99', { ua: COMPUTER.replace('143.0.0.0', '99.0.4844.51') }],
];
const IM_TEST: [string, Partial<Aufruf>][] = [
  ['direkt am Computer', {}],
  ['direkt am iPhone', { ua: IPHONE }],
  ['Google-Anzeige', { search: '?gclid=abc&utm_source=google', referrer: 'https://www.google.com/', ua: IPHONE }],
  ['Handy von primundus.de ohne start=1 und ohne Herkunftsseite', { search: '?src=apex-startseite', ua: IPHONE }],
  ['Computer von primundus.de mit Herkunftsseite', { search: '?src=apex-startseite', referrer: 'https://primundus.de/' }],
  ['start mit anderem Wert', { search: '?start=0' }],
  ['Seite, die nur mit live anfängt', { referrer: 'https://example.com/liveticker' }],
  ['ungültiger Schlüssel im Fragment', { hash: '#fb=kurz' }],
];

describe('Wer kein Los bekommt', () => {
  it.each(AUSNAHMEN)('%s', (_name, a) => {
    const dauerhaft = speicher();
    expect(ziehe(aufruf({ ...a, dauerhaft }))).toBeNull();
    expect(dauerhaft.m.size).toBe(0);
    // Auch mit einem Los von früher zählt dieser Aufruf nicht im Test.
    expect(ziehe(aufruf({ ...a, dauerhaft: speicher({ [LOS_KEY]: '{"v":"neu","t":20800}' }) }))).toBeNull();
  });
  it.each(IM_TEST)('Gegenprobe, ist im Test: %s', (_name, a) => {
    expect(ziehe(aufruf(a))?.variante).toBe('t1_neu');
  });
});

describe('Erzwungene Hälfte (?t1=)', () => {
  it('zeigt die Hälfte, meldet `test`, klebt je Sitzung und lässt das Los in Ruhe', () => {
    const sitzung = speicher(); const dauerhaft = speicher({ [LOS_KEY]: '{"v":"neu","t":20800}' });
    expect(ziehe(aufruf({ search: '?t1=alt', sitzung, dauerhaft }))).toEqual({ haelfte: 'alt', variante: 'test' });
    expect(sitzung.m.get(ZWANG_KEY)).toBe('alt');
    expect(ziehe(aufruf({ sitzung, dauerhaft }))).toEqual({ haelfte: 'alt', variante: 'test' });
    expect(ziehe(aufruf({ search: '?t1=neu', sitzung, dauerhaft }))).toEqual({ haelfte: 'neu', variante: 'test' });
    expect(dauerhaft.m.get(LOS_KEY)).toBe('{"v":"neu","t":20800}');
    // neue Sitzung: wieder das eigene Los
    expect(ziehe(aufruf({ dauerhaft }))).toEqual({ haelfte: 'neu', variante: 't1_neu' });
  });
  it('geht vor jeder Ausnahme und gilt auch bei ausgeschaltetem Test', () => {
    for (const [name, a] of AUSNAHMEN) {
      const search = `${a.search || '?'}&t1=neu`;
      expect(ziehe(aufruf({ ...a, search })), name).toEqual({ haelfte: 'neu', variante: 'test' });
    }
    expect(ziehe(aufruf({ search: '?t1=neu' }), { aktiv: false, anteilNeu: 0.5 })).toEqual({ haelfte: 'neu', variante: 'test' });
  });
  it('ein unbekannter Wert ändert nichts', () => {
    expect(ziehe(aufruf({ search: '?t1=quatsch' }))?.variante).toBe('t1_neu');
  });
});

describe('Zählung', () => {
  it('der Server nimmt „Seite gesehen“ und alle drei Hälften an (Unbekanntes verwirft er still)', () => {
    for (const variante of [...TEST_ARME, 'alt']) {
      expect(pruefeZaehler({ ereignis: 'seite_gesehen', variante, quelle: 'google' })).toEqual({ ereignis: 'seite_gesehen', variante, quelle: 'google' });
      expect(pruefeZaehler({ ereignis: 'schritt_1', variante })).not.toBeNull();
    }
  });

  describe('im Browser', () => {
    const gesendet: unknown[] = [];
    const herkunft = vi.fn(() => '');
    /** Ein Seitenaufruf: neues Modul wie nach dem Laden der Seite, Speicher des Browsers bleibt. */
    const seiteLaden = async (adresse: string) => {
      window.history.replaceState(null, '', adresse);
      vi.resetModules();
      const { losDiesesAufrufs } = await import('../../project 3/lib/rechner-los');
      const { zaehle } = await import('../../project 3/lib/zaehler');
      return { losDiesesAufrufs, zaehle };
    };
    beforeEach(() => {
      gesendet.length = 0; localStorage.clear(); sessionStorage.clear(); herkunft.mockReturnValue('');
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
      vi.spyOn(document, 'referrer', 'get').mockImplementation(() => herkunft());
      vi.spyOn(Math, 'random').mockReturnValue(0.1);
      vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { gesendet.push(JSON.parse(String(init.body))); return new Response(null, { status: 204 }); }));
    });
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

    it('„Seite gesehen“ genau einmal je Aufruf, in derselben Hälfte wie beim letzten Mal', async () => {
      const eins = await seiteLaden('/?gclid=abc');
      expect(eins.losDiesesAufrufs()).toEqual({ haelfte: 'neu', variante: 't1_neu' });
      eins.losDiesesAufrufs();
      expect(gesendet).toEqual([{ ereignis: 'seite_gesehen', variante: 't1_neu', quelle: 'google' }]);
      vi.mocked(Math.random).mockReturnValue(0.9);
      (await seiteLaden('/')).losDiesesAufrufs();
      expect(gesendet).toEqual([{ ereignis: 'seite_gesehen', variante: 't1_neu', quelle: 'google' }, { ereignis: 'seite_gesehen', variante: 't1_neu', quelle: 'sonst' }]);
    });

    it('ohne Neuladen (Logo, Datenschutz, Impressum) bleibt es bei der ersten Entscheidung, drin wie draußen', async () => {
      const drin = await seiteLaden('/');
      drin.losDiesesAufrufs();
      window.history.replaceState(null, '', '/?start=1');
      expect(drin.losDiesesAufrufs()?.variante).toBe('t1_neu');
      expect(gesendet).toHaveLength(1);
      const draussen = await seiteLaden('/?start=1');
      expect(draussen.losDiesesAufrufs()).toBeNull();
      window.history.replaceState(null, '', '/');
      expect(draussen.losDiesesAufrufs()).toBeNull();
      expect(gesendet).toHaveLength(1);
    });

    it('ausgenommen: nichts gezählt, nichts gemerkt; erzwungen: gezählt als `test`', async () => {
      expect((await seiteLaden('/?start=1')).losDiesesAufrufs()).toBeNull();
      herkunft.mockReturnValue('https://kostenrechner.primundus.de/live');
      expect((await seiteLaden('/')).losDiesesAufrufs()).toBeNull();
      expect((await seiteLaden(`/?utm_source=facebook#fb=${FB}`)).losDiesesAufrufs()).toBeNull();
      expect(gesendet).toEqual([]);
      expect(localStorage.length).toBe(0);
      expect((await seiteLaden('/?t1=neu')).losDiesesAufrufs()).toEqual({ haelfte: 'neu', variante: 'test' });
      expect(gesendet).toEqual([{ ereignis: 'seite_gesehen', variante: 'test', quelle: 'sonst' }]);
      expect(localStorage.length).toBe(0);
    });
  });
});

// Der Root-Vitest darf keine Next-Komponenten laden (CLAUDE.md), deshalb prüft dieser Teil den Quelltext.
describe('Einbau im Rechner', () => {
  const quelle = readFileSync(join(__dirname, '..', '..', 'project 3', 'components/calculator/MultiStepForm.tsx'), 'utf8');
  it('das Los fällt an einer Stelle, nur auf der heutigen Seite und erst nach dem Laden', () => {
    expect(quelle.match(/losDiesesAufrufs\(\)/g)).toHaveLength(1);
    const stelle = quelle.indexOf("if (!an && ab === 'alt' && kv === 'alt') losRef.current = losDiesesAufrufs();");
    expect(stelle).toBeGreaterThan(-1);
    const effekt = quelle.lastIndexOf('useEffect(() => {', stelle);
    expect(quelle.slice(effekt, stelle)).toContain('kraefteVorschauAktiv(window.location.search');
    expect(quelle.slice(effekt, stelle)).not.toContain('}, [');
  });
  it('jeder Zähler trägt die Hälfte, die Anfrage auch; die Anzeige liest sie nicht (Leerlauf)', () => {
    expect(quelle).toContain('const zaehlVariante = () => losRef.current?.variante ?? (');
    expect(quelle).toContain('testArm: losRef.current?.variante,');
    expect(quelle).not.toContain('haelfte');
  });
});
