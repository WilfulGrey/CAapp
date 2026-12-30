/**
 * Los am Einstieg des Kostenrechners (Registry #227, 30.12.2026): der Unterbau für Test 1.
 *
 * Jeder Besucher der Rechner-Startseite bekommt „alt“ oder „neu“, halbe-halbe, 30 Tage gemerkt. HEUTE SEHEN BEIDE
 * DIESELBE SEITE (Leerlauf): `haelfte` liest noch niemand. Gezählt wird je Hälfte: `variante` ersetzt im anonymen
 * Zähler (lib/zaehler.ts) die Variante `alt` und steht als `test_arm` an der Anfrage (Ereignis `kontakt_variante`).
 *
 * Gemerkt werden nur die Hälfte und der Tag (localStorage), keine Kennung. `?t1=alt|neu` zeigt eine Hälfte gezielt,
 * klebt je Sitzung und zählt als `test`. `LOS_TEST.aktiv = false` beendet das Los: alles zählt wieder als `alt`.
 * Vorbild: lib/kontakt-stufen.ts. Kein React/Next, Root-Vitest importiert die Datei direkt.
 */

import { FB_SPEICHER_KEY, FB_TOKEN_MUSTER, tokenAusHash } from './fb-kontakt';
import { zaehle } from './zaehler';

export const LOS_TEST = { aktiv: true, anteilNeu: 0.5 } as const;
/** localStorage: `{ v: 'alt'|'neu', t: <Tag seit 1970> }`. Nur der Tag, damit der Wert niemanden wiedererkennbar macht. */
export const LOS_KEY = 'prim_t1_los';
export const LOS_TAGE = 30;
/** sessionStorage: die per `?t1=` erzwungene Hälfte. */
export const ZWANG_KEY = 'prim_t1_variante';

/** Was als `test_arm` an die Anfrage darf; der Server verwirft alles andere. */
export const TEST_ARME = ['t1_alt', 't1_neu', 'test'] as const;
type Haelfte = 'alt' | 'neu';
export type Los = { haelfte: Haelfte; variante: (typeof TEST_ARME)[number] | 'alt' };

type Speicher = Pick<Storage, 'getItem' | 'setItem'>;
export type Aufruf = {
  search: string; hash: string; referrer: string; ua: string;
  sitzung: Speicher; dauerhaft: Speicher; zufall: () => number; jetzt: number;
};

const haelfteAus = (wert: string | null): Haelfte | null => (wert === 'alt' || wert === 'neu' ? wert : null);

/** Bekannte Bots und Prüfläufe: dieselben, die auch die Besuchszählung weglässt (zaehl_filter.py, Regeln S1 und S3). */
const BOT = /HeadlessChrome|Playwright|Lighthouse|PTST|bot|crawl|spider|iPhone OS 17_0 like Mac OS X.*Version\/17\.0|Chrome\/99\.0\.4844\.51/i;

/** `src` aus der Adresse, sonst das in dieser Sitzung gemerkte (lib/analytics.ts). */
function knopfKennung(q: URLSearchParams, sitzung: Speicher): string {
  try {
    return q.get('src') ?? String(JSON.parse(sitzung.getItem('_prim_ad_params') ?? '{}').src ?? '');
  } catch {
    return '';
  }
}

/** Wer kein Los bekommt und nicht als „Seite gesehen“ zählt. Seine Schritte zählen weiter als `alt`. */
export function ausgenommen({ search, hash, referrer, ua, sitzung }: Pick<Aufruf, 'search' | 'hash' | 'referrer' | 'ua' | 'sitzung'>): boolean {
  const q = new URLSearchParams(search);
  const src = knopfKennung(q, sitzung);
  return (
    // direkt in die Fragen: Knöpfe auf primundus.de, /live, /bestpreisgarantie, Google-Zusatzlink
    q.get('start') === '1' ||
    // von /live, auch über das Logo dort (führt ohne start=1 auf die Startseite)
    src.startsWith('live') || /^https?:\/\/[^/]+\/live([/?#]|$)/.test(referrer) ||
    // Knopf der Facebook-Mail: Name, E-Mail und Telefon sind schon ausgefüllt
    tokenAusHash(hash) !== null || FB_TOKEN_MUSTER.test(sitzung.getItem(FB_SPEICHER_KEY) ?? '') ||
    // das Programm, das den Links von primundus.de folgt: Kennung, keine Herkunftsseite, kein Handy (messen.py, programm())
    (/^(apex|ort)-/.test(src) && !referrer && !/iPhone|iPad|Android/.test(ua)) ||
    BOT.test(ua)
  );
}

function gemerktesLos(dauerhaft: Speicher, heute: number): Haelfte | null {
  try {
    const { v, t } = JSON.parse(dauerhaft.getItem(LOS_KEY) ?? '{}');
    return Math.abs(heute - t) <= LOS_TAGE ? haelfteAus(v) : null;
  } catch {
    return null;
  }
}

/** Reihenfolge: erzwungen → ausgenommen (null) → Test aus → gemerktes Los → neues Los. */
export function ziehe(a: Aufruf, test: { readonly aktiv: boolean; readonly anteilNeu: number } = LOS_TEST): Los | null {
  const zwang = haelfteAus(new URLSearchParams(a.search).get('t1'));
  if (zwang) a.sitzung.setItem(ZWANG_KEY, zwang);
  const fest = zwang ?? haelfteAus(a.sitzung.getItem(ZWANG_KEY));
  if (fest) return { haelfte: fest, variante: 'test' };
  if (ausgenommen(a)) return null;
  if (!test.aktiv) return { haelfte: 'alt', variante: 'alt' };

  const heute = Math.floor(a.jetzt / 86_400_000);
  let haelfte = gemerktesLos(a.dauerhaft, heute);
  if (!haelfte) {
    haelfte = a.zufall() < test.anteilNeu ? 'neu' : 'alt';
    // Ohne Speicher kein Los: Es fiele sonst bei jedem Aufruf neu.
    try { a.dauerhaft.setItem(LOS_KEY, JSON.stringify({ v: haelfte, t: heute })); } catch { return { haelfte: 'alt', variante: 'alt' }; }
  }
  return { haelfte, variante: `t1_${haelfte}` };
}

let diesesAufrufs: Los | null | undefined;

/**
 * Das Los dieses Seitenaufrufs; beim ersten Mal zählt es „Seite gesehen“. Nur im Browser nach dem Mount rufen, sonst
 * springt die Seite. Es gilt, bis die Seite neu lädt: Wer mit `?start=1` kam und über Logo, Datenschutz oder Impressum
 * auf die Startseite geht (ohne Neuladen), bleibt draußen, und wer drin ist, zählt nicht doppelt.
 */
export function losDiesesAufrufs(): Los | null {
  if (diesesAufrufs === undefined) {
    diesesAufrufs = ziehe({
      search: window.location.search, hash: window.location.hash, referrer: document.referrer, ua: navigator.userAgent,
      sitzung: window.sessionStorage, dauerhaft: window.localStorage, zufall: Math.random, jetzt: Date.now(),
    });
    if (diesesAufrufs) zaehle('seite_gesehen', diesesAufrufs.variante);
  }
  return diesesAufrufs;
}
