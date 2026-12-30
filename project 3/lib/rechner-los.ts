/**
 * Los am Einstieg des Kostenrechners (Registry #227, 30.12.2026): der Unterbau für Test 1.
 *
 * Jeder Aufruf der Rechner-Startseite bekommt „alt“ oder „neu“, halbe-halbe. HEUTE SEHEN BEIDE DIESELBE SEITE
 * (Leerlauf): `haelfte` liest noch niemand. Gezählt wird je Hälfte: `variante` ersetzt im anonymen Zähler
 * (lib/zaehler.ts) die Variante `alt` und steht als `test_arm` an der Anfrage (Ereignis `kontakt_variante`).
 *
 * Das Los gilt bis zum Neuladen und wird NICHT GESPEICHERT, weder in localStorage noch in sessionStorage: Merken ohne
 * Zustimmung wäre nach § 25 TDDDG riskant. Wer wiederkommt, lost neu; im Dezember 2026 öffneten ca. 8 von 100
 * Google-Besuchen dieselbe Anzeige ein zweites Mal. Gezählt werden deshalb Aufrufe, nicht Menschen.
 * `?t1=alt|neu` zeigt eine Hälfte gezielt und zählt als `test`. `LOS_TEST.aktiv = false` beendet das Los: alles zählt
 * wieder als `alt`. Kein React/Next, Root-Vitest importiert die Datei direkt.
 */

import { FB_SPEICHER_KEY, FB_TOKEN_MUSTER, tokenAusHash } from './fb-kontakt';
import { zaehle } from './zaehler';

export const LOS_TEST = { aktiv: true, anteilNeu: 0.5 } as const;

/** Was als `test_arm` an die Anfrage darf; der Server verwirft alles andere. */
export const TEST_ARME = ['t1_alt', 't1_neu', 'test'] as const;
type Haelfte = 'alt' | 'neu';
export type Los = { haelfte: Haelfte; variante: (typeof TEST_ARME)[number] | 'alt' };

type Speicher = Pick<Storage, 'getItem'>;
export type Aufruf = { search: string; hash: string; referrer: string; ua: string; sitzung: Speicher; zufall: () => number };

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

/** Reihenfolge: erzwungen → ausgenommen (null) → Test aus → Los. */
export function ziehe(a: Aufruf, test: { readonly aktiv: boolean; readonly anteilNeu: number } = LOS_TEST): Los | null {
  const zwang = haelfteAus(new URLSearchParams(a.search).get('t1'));
  if (zwang) return { haelfte: zwang, variante: 'test' };
  if (ausgenommen(a)) return null;
  if (!test.aktiv) return { haelfte: 'alt', variante: 'alt' };
  const haelfte = a.zufall() < test.anteilNeu ? 'neu' : 'alt';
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
      sitzung: window.sessionStorage, zufall: Math.random,
    });
    if (diesesAufrufs) zaehle('seite_gesehen', diesesAufrufs.variante);
  }
  return diesesAufrufs;
}
