/*
 * Teilnahme an den A/B-Tests des Kostenrechners (Registry #227, #232): wer mitzählt und unter welchem Namen, nichts wird im
 * Browser gespeichert, jede Ausnahme, erzwungene Hälfte zählt als `test`, `seite_gesehen` genau einmal je Seitenaufruf.
 * Die Aufteilung selbst prüft abTests.test.ts, `test_arm` an der Anfrage angebotAnfordernBestaetigung.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KONTAKT_ARME, TEST_ARME, ausgenommen, kontaktArm, startArm, type Aufruf } from '../../project 3/lib/rechner-los';
import type { AbSeite, Haelfte } from '../../project 3/lib/ab-tests';
import { pruefeZaehler } from '../../project 3/lib/zaehler';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const COMPUTER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const FB = 'A'.repeat(32);

const speicher = (vorbelegt: Record<string, string> = {}) => ({ getItem: (k: string) => vorbelegt[k] ?? null });
const aufruf = (a: Partial<Aufruf> = {}): Aufruf => ({ search: '', hash: '', referrer: '', ua: COMPUTER, sitzung: speicher(), ...a });
const seite = (t1: Haelfte | null, t2: Haelfte | null): AbSeite => ({ t1: { los: t1, zeigt: t1 ?? 'alt' }, t2: { los: t2, zeigt: t2 ?? 'alt' } });

describe('Name der Zählung', () => {
  it('trägt die Hälfte vom Server, getrennt für Startseite und Kontaktseite', () => {
    expect([startArm(aufruf(), 'neu'), startArm(aufruf(), 'alt')]).toEqual(['t1_neu', 't1_alt']);
    expect([kontaktArm(aufruf(), 'neu'), kontaktArm(aufruf(), 'alt')]).toEqual(['t2_neu', 't2_alt']);
  });
  it('ohne laufenden Test zählt die Startseite als `alt`, die Kontaktseite gar nicht extra', () => {
    expect(startArm(aufruf(), null)).toBe('alt');
    expect(kontaktArm(aufruf(), null)).toBeNull();
    expect(startArm(aufruf({ search: '?start=1' }), null)).toBeNull();
  });
  it('wer direkt in den Fragen landet, ist nur beim Test der Kontaktseite dabei', () => {
    const direkt = aufruf({ search: '?start=1&src=apex-startseite', referrer: 'https://primundus.de/' });
    expect(startArm(direkt, 'neu')).toBeNull();
    expect(kontaktArm(direkt, 'neu')).toBe('t2_neu');
  });
});

const params = (src: string) => speicher({ _prim_ad_params: JSON.stringify({ src }) });
const AUSNAHMEN: [string, Partial<Aufruf>][] = [
  ['früheres Aussehen ?look=alt', { search: '?look=alt' }],
  ['Knopf der Facebook-Mail, ohne Schlüssel', { search: '?utm_source=facebook&utm_medium=lead_mail', ua: IPHONE }],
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

describe('Wer in keinem Test ist', () => {
  it.each(AUSNAHMEN)('%s', (_name, a) => {
    expect(ausgenommen(aufruf(a))).toBe(true);
    expect(startArm(aufruf(a), 'neu')).toBeNull();
    expect(kontaktArm(aufruf(a), 'neu')).toBeNull();
  });
  it.each(IM_TEST)('Gegenprobe, ist im Test: %s', (_name, a) => {
    expect(startArm(aufruf(a), 'neu')).toBe('t1_neu');
    expect(kontaktArm(aufruf(a), 'neu')).toBe('t2_neu');
  });
});

describe('Erzwungene Hälfte (?t1=, ?t2=)', () => {
  it('zählt in beiden Tests als `test`, vor jeder Ausnahme und auch ohne laufenden Test', () => {
    for (const [name, a] of [...AUSNAHMEN, ...IM_TEST]) {
      const basis = a.search || '?';
      expect(startArm(aufruf({ ...a, search: `${basis}&t1=neu` }), null), name).toBe('test');
      expect(kontaktArm(aufruf({ ...a, search: `${basis}&t2=alt` }), null), name).toBe('test');
    }
    expect(kontaktArm(aufruf({ search: '?t1=neu' }), 'alt')).toBe('test');
    expect(startArm(aufruf({ search: '?t2=neu' }), 'alt')).toBe('test');
  });
  it('ein unbekannter Wert ändert nichts', () => {
    expect(startArm(aufruf({ search: '?t1=quatsch' }), 'neu')).toBe('t1_neu');
  });
});

describe('Zählung', () => {
  it('der Server nimmt alle neuen Namen an (Unbekanntes verwirft er still)', () => {
    for (const variante of [...TEST_ARME, 'alt']) for (const ereignis of ['seite_gesehen', 'startknopf_geklickt', 'schritt_1', 'abgeschickt']) {
      expect(pruefeZaehler({ ereignis, variante, quelle: 'google' })).toEqual({ ereignis, variante, quelle: 'google' });
    }
    for (const variante of KONTAKT_ARME) for (const ereignis of ['kontaktseite_gesehen', 'kontaktseite_angefangen', 'kontaktseite_abgeschickt']) {
      expect(pruefeZaehler({ ereignis, variante })).not.toBeNull();
    }
  });

  describe('im Browser', () => {
    const gesendet: unknown[] = [];
    const herkunft = vi.fn(() => '');
    /** Ein Seitenaufruf: neues Modul wie nach dem Laden der Seite. */
    const seiteLaden = async (adresse: string) => {
      window.history.replaceState(null, '', adresse);
      vi.resetModules();
      return import('../../project 3/lib/rechner-los');
    };
    beforeEach(() => {
      gesendet.length = 0; localStorage.clear(); sessionStorage.clear(); herkunft.mockReturnValue('');
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
      vi.spyOn(document, 'referrer', 'get').mockImplementation(() => herkunft());
      vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { gesendet.push(JSON.parse(String(init.body))); return new Response(null, { status: 204 }); }));
    });
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

    it('„Seite gesehen“ genau einmal je Aufruf, mit der Hälfte vom Server', async () => {
      const eins = await seiteLaden('/?gclid=abc');
      expect(eins.teilnahmeDiesesAufrufs(seite('neu', 'alt'))).toEqual({ start: 't1_neu', kontakt: 't2_alt' });
      expect(eins.teilnahmeDiesesAufrufs(seite('alt', 'neu'))).toEqual({ start: 't1_neu', kontakt: 't2_alt' });
      expect(gesendet).toEqual([{ ereignis: 'seite_gesehen', variante: 't1_neu', quelle: 'google' }]);
      (await seiteLaden('/')).teilnahmeDiesesAufrufs(seite('alt', 'alt'));
      expect(gesendet[1]).toEqual({ ereignis: 'seite_gesehen', variante: 't1_alt', quelle: 'sonst' });
    });

    it('speichert nichts im Browser (§ 25 TDDDG)', async () => {
      const schreiben = vi.spyOn(Storage.prototype, 'setItem');
      for (const adresse of ['/', '/?t1=neu', '/?t2=alt', '/?start=1']) {
        const m = await seiteLaden(adresse);
        m.behalteSeite(seite('neu', 'neu'));
        m.teilnahmeDiesesAufrufs(seite('neu', 'neu'));
      }
      expect(gesendet).toHaveLength(3);
      expect(schreiben).not.toHaveBeenCalled();
      expect(localStorage.length + sessionStorage.length).toBe(0);
      expect(document.cookie).toBe('');
    });

    it('ohne Neuladen (Logo, Datenschutz, Impressum) bleibt es bei der ersten Fassung', async () => {
      const m = await seiteLaden('/');
      expect(m.behalteSeite(seite('neu', 'alt'))).toEqual(seite('neu', 'alt'));
      expect(m.behalteSeite(seite('alt', 'neu'))).toEqual(seite('neu', 'alt'));
    });

    it('ausgenommen: nichts gezählt; erzwungen: gezählt als `test`', async () => {
      const beide = seite('neu', 'neu');
      expect((await seiteLaden('/?start=1')).teilnahmeDiesesAufrufs(beide)).toEqual({ start: null, kontakt: 't2_neu' });
      herkunft.mockReturnValue('https://kostenrechner.primundus.de/live');
      expect((await seiteLaden('/')).teilnahmeDiesesAufrufs(beide)).toEqual({ start: null, kontakt: null });
      expect((await seiteLaden(`/#fb=${FB}`)).teilnahmeDiesesAufrufs(beide)).toEqual({ start: null, kontakt: null });
      expect(gesendet).toEqual([]);
      expect((await seiteLaden('/?t1=neu')).teilnahmeDiesesAufrufs(beide)).toEqual({ start: 'test', kontakt: 'test' });
      expect(gesendet).toEqual([{ ereignis: 'seite_gesehen', variante: 'test', quelle: 'sonst' }]);
    });
  });
});

// Der Root-Vitest darf keine Next-Komponenten laden (CLAUDE.md), deshalb prüft dieser Teil den Quelltext.
describe('Einbau im Rechner', () => {
  const quelle = readFileSync(join(__dirname, '..', '..', 'project 3', 'components/calculator/MultiStepForm.tsx'), 'utf8');
  it('die Teilnahme steht an einer Stelle fest, nur auf der heutigen Seite und erst nach dem Laden', () => {
    expect(quelle.match(/teilnahmeDiesesAufrufs\(/g)).toHaveLength(1);
    const stelle = quelle.indexOf("if (!an && ablaufJetzt === 'alt' && kv === 'alt') testRef.current = teilnahmeDiesesAufrufs(abSeite);");
    expect(stelle).toBeGreaterThan(-1);
    const effekt = quelle.lastIndexOf('useEffect(() => {', stelle);
    expect(quelle.slice(effekt, stelle)).toContain('kraefteVorschauAktiv(window.location.search');
    expect(quelle.slice(effekt, stelle)).not.toContain('}, [');
  });
  it('jeder Zähler trägt die Hälfte der Startseite, die Anfrage beide', () => {
    expect(quelle).toContain('const zaehlVariante = () => testRef.current.start ?? (');
    expect(quelle).toContain('testArm: testRef.current.start,');
    expect(quelle).toContain('testArmKontakt: testRef.current.kontakt,');
  });
  it('genau zwei Stellen lesen die Fassung: der rote Knopf und die Überschrift der Kontaktseite', () => {
    expect(quelle.match(/abSeite\.t[12]\.zeigt/g)).toEqual(['abSeite.t1.zeigt', 'abSeite.t2.zeigt']);
    expect(quelle).toContain("{abSeite.t1.zeigt === 'neu' ? NEU_STARTKNOPF : KNOPF_ANGEBOT}");
    expect(quelle).toContain("kontaktTitel(testRef.current.kontakt ? abSeite.t2.zeigt : 'alt')");
    expect(quelle.match(/NEU_STARTKNOPF/g)).toHaveLength(2);
  });
  it('die neuen Zähler laufen neben den alten, je einmal', () => {
    for (const [neu, alt] of [['gesehen', '`schritt_'], ['angefangen', "'feld_angetippt'"], ['abgeschickt', "'abgeschickt'"]]) {
      const stelle = quelle.indexOf(`if (testRef.current.kontakt) zaehle('kontaktseite_${neu}'`) + quelle.indexOf(`&& testRef.current.kontakt) zaehle('kontaktseite_${neu}'`) + 1;
      expect(stelle, neu).toBeGreaterThan(0);
      expect(quelle.slice(Math.max(0, stelle - 260), stelle), neu).toContain(`zaehle(${alt}`);
    }
    expect(quelle.match(/zaehle\('startknopf_geklickt', zaehlVariante\(\)\)/g)).toHaveLength(1);
  });
});
