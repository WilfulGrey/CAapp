/*
 * Los am Einstieg des Kostenrechners (Registry #227): halbe-halbe je Seitenaufruf, nichts wird gespeichert, jede Ausnahme,
 * erzwungene Hälfte zählt als `test`, `seite_gesehen` genau einmal je Seitenaufruf. `test_arm` an der Anfrage prüft
 * angebotAnfordernBestaetigung.test.ts am echten Handler.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOS_TEST, TEST_ARME, ziehe, type Aufruf } from '../../project 3/lib/rechner-los';
import { pruefeZaehler } from '../../project 3/lib/zaehler';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const COMPUTER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const FB = 'A'.repeat(32);

const speicher = (vorbelegt: Record<string, string> = {}) => ({ getItem: (k: string) => vorbelegt[k] ?? null });
const aufruf = (a: Partial<Aufruf> = {}): Aufruf => ({ search: '', hash: '', referrer: '', ua: COMPUTER, sitzung: speicher(), zufall: () => 0.1, ...a });

describe('Los', () => {
  it('fällt halbe-halbe: von 1.000 gleichmäßig verteilten Zufallszahlen bekommen genau 500 „neu“', () => {
    const neu = Array.from({ length: 1000 }, (_, i) => ziehe(aufruf({ zufall: () => i / 1000 }))).filter((l) => l?.variante === 't1_neu');
    expect(neu).toHaveLength(500);
    expect(LOS_TEST).toEqual({ aktiv: true, anteilNeu: 0.5 });
  });

  it('jeder Aufruf lost für sich', () => {
    expect(ziehe(aufruf())).toEqual({ haelfte: 'neu', variante: 't1_neu' });
    expect(ziehe(aufruf({ zufall: () => 0.5 }))).toEqual({ haelfte: 'alt', variante: 't1_alt' });
  });

  it('Test aus: alles zählt als alt, die Ausnahmen bleiben', () => {
    const aus = { aktiv: false, anteilNeu: 0.5 };
    expect(ziehe(aufruf(), aus)).toEqual({ haelfte: 'alt', variante: 'alt' });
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
    expect(ziehe(aufruf(a))).toBeNull();
  });
  it.each(IM_TEST)('Gegenprobe, ist im Test: %s', (_name, a) => {
    expect(ziehe(aufruf(a))?.variante).toBe('t1_neu');
  });
});

describe('Erzwungene Hälfte (?t1=)', () => {
  it('zeigt die Hälfte und meldet `test`, gegen das Los', () => {
    expect(ziehe(aufruf({ search: '?t1=alt' }))).toEqual({ haelfte: 'alt', variante: 'test' });
    expect(ziehe(aufruf({ search: '?t1=neu', zufall: () => 0.9 }))).toEqual({ haelfte: 'neu', variante: 'test' });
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
    /** Ein Seitenaufruf: neues Modul wie nach dem Laden der Seite. */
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

    it('„Seite gesehen“ genau einmal je Aufruf, der nächste Aufruf lost neu', async () => {
      const eins = await seiteLaden('/?gclid=abc');
      expect(eins.losDiesesAufrufs()).toEqual({ haelfte: 'neu', variante: 't1_neu' });
      vi.mocked(Math.random).mockReturnValue(0.9);
      expect(eins.losDiesesAufrufs()?.variante).toBe('t1_neu');
      expect(gesendet).toEqual([{ ereignis: 'seite_gesehen', variante: 't1_neu', quelle: 'google' }]);
      (await seiteLaden('/')).losDiesesAufrufs();
      expect(gesendet).toEqual([{ ereignis: 'seite_gesehen', variante: 't1_neu', quelle: 'google' }, { ereignis: 'seite_gesehen', variante: 't1_alt', quelle: 'sonst' }]);
    });

    it('speichert nichts im Browser, weder beim Los noch bei einer erzwungenen Hälfte (§ 25 TDDDG)', async () => {
      const schreiben = vi.spyOn(Storage.prototype, 'setItem');
      for (const adresse of ['/', '/?t1=neu', '/?t1=alt', '/?start=1']) (await seiteLaden(adresse)).losDiesesAufrufs();
      expect(gesendet).toHaveLength(3);
      expect(schreiben).not.toHaveBeenCalled();
      expect(localStorage.length + sessionStorage.length).toBe(0);
      expect(document.cookie).toBe('');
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

    it('ausgenommen: nichts gezählt; erzwungen: gezählt als `test`', async () => {
      expect((await seiteLaden('/?start=1')).losDiesesAufrufs()).toBeNull();
      herkunft.mockReturnValue('https://kostenrechner.primundus.de/live');
      expect((await seiteLaden('/')).losDiesesAufrufs()).toBeNull();
      expect((await seiteLaden(`/?utm_source=facebook#fb=${FB}`)).losDiesesAufrufs()).toBeNull();
      expect(gesendet).toEqual([]);
      expect((await seiteLaden('/?t1=neu')).losDiesesAufrufs()).toEqual({ haelfte: 'neu', variante: 'test' });
      expect(gesendet).toEqual([{ ereignis: 'seite_gesehen', variante: 'test', quelle: 'sonst' }]);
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
