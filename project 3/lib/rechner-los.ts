/**
 * A/B-Tests im Browser des Rechners (Registry #227, umgebaut mit #232): Wer nimmt teil, und unter welchem Namen zählt er?
 *
 * Die Hälfte vergibt der Server beim Bauen der Seite (lib/ab-ausgleich.ts, genau 50:50), hier kommt sie als `AbSeite` an.
 * Zwei Tests nebeneinander, unabhängig zugeteilt:
 *   t1 Startseite    `variante` ersetzt in jedem anonymen Zähler (lib/zaehler.ts) die Variante `alt`; `test_arm` an der Anfrage
 *   t2 Kontaktseite  eigene Zähler `kontaktseite_*` neben den alten; `test_arm_kontakt` an der Anfrage
 *
 * Die Hälfte gilt bis zum Neuladen und wird NICHT GESPEICHERT, weder in localStorage noch in sessionStorage: Merken ohne
 * Zustimmung wäre nach § 25 TDDDG riskant. Wer wiederkommt, wird neu zugeteilt; im Dezember 2026 öffneten ca. 8 von 100
 * Google-Besuchen dieselbe Anzeige ein zweites Mal. Gezählt werden deshalb Aufrufe, nicht Menschen.
 * `?t1=` und `?t2=` mit `alt` oder `neu` zeigen eine Fassung gezielt und zählen als `test`.
 * Kein React/Next, Root-Vitest importiert die Datei direkt.
 */

import { zwang, type AbSeite, type Haelfte } from './ab-tests';
import { FB_SPEICHER_KEY, FB_TOKEN_MUSTER, tokenAusHash } from './fb-kontakt';
import { zaehle } from './zaehler';

/** Was als `test_arm` und `test_arm_kontakt` an die Anfrage darf; der Server verwirft alles andere. */
export const TEST_ARME = ['t1_alt', 't1_neu', 'test'] as const;
export const KONTAKT_ARME = ['t2_alt', 't2_neu', 'test'] as const;
export type StartArm = (typeof TEST_ARME)[number] | 'alt';
export type KontaktArm = (typeof KONTAKT_ARME)[number];

type Speicher = Pick<Storage, 'getItem'>;
export type Herkunft = { search: string; referrer: string; ua: string };
export type Aufruf = Herkunft & { hash: string; sitzung: Speicher };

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

/** Wer in keinem Test ist: Seine Schritte zählen weiter als `alt`. Der Server nimmt ihn an der Adresse heraus, dann sieht er
 *  auch die alte Fassung; den gemerkten Rest (nach dem Neuladen) kennt nur der Browser, dort fehlt er nur in der Zählung. */
export function ausgenommen({ search, hash, referrer, ua, sitzung }: Aufruf): boolean {
  const q = new URLSearchParams(search);
  const src = knopfKennung(q, sitzung);
  return (
    // von /live, auch über das Logo dort (führt ohne start=1 auf die Startseite)
    src.startsWith('live') || /^https?:\/\/[^/]+\/live([/?#]|$)/.test(referrer) ||
    // Knopf der Facebook-Mail: Name, E-Mail und Telefon sind schon ausgefüllt
    q.get('utm_medium') === 'lead_mail' || tokenAusHash(hash) !== null || FB_TOKEN_MUSTER.test(sitzung.getItem(FB_SPEICHER_KEY) ?? '') ||
    // das Programm, das den Links von primundus.de folgt: Kennung, keine Herkunftsseite, kein Handy (messen.py, programm())
    (/^(apex|ort)-/.test(src) && !referrer && !/iPhone|iPad|Android/.test(ua)) ||
    // früheres Aussehen zum Vergleich: dort gibt es die geänderten Stellen nicht
    q.get('look') === 'alt' ||
    BOT.test(ua)
  );
}

/** Test auf der Startseite: dazu alle, die sie gar nicht sehen, weil sie direkt in den Fragen landen (Knöpfe auf
 *  primundus.de, /live, /bestpreisgarantie, Google-Zusatzlink). Bei der Kontaktseite sind sie dabei. */
export const ausgenommenAmEinstieg = (a: Aufruf): boolean => new URLSearchParams(a.search).get('start') === '1' || ausgenommen(a);

/** Gezieltes Ansehen einer Fassung zählt in beiden Tests als `test`, sonst stünde der Prüfer im anderen als Besucher. */
const angesehen = (search: string) => zwang(search, 't1') !== null || zwang(search, 't2') !== null;

/** Unter welchem Namen der Aufruf auf der Startseite zählt; null = zählt nicht als „Seite gesehen“. */
export function startArm(a: Aufruf, los: Haelfte | null): StartArm | null {
  if (angesehen(a.search)) return 'test';
  if (ausgenommenAmEinstieg(a)) return null;
  return los ? `t1_${los}` : 'alt';
}

/** Dasselbe für die Kontaktseite; null = nicht im Test, dann entfallen die Zähler `kontaktseite_*`. */
export function kontaktArm(a: Aufruf, los: Haelfte | null): KontaktArm | null {
  if (angesehen(a.search)) return 'test';
  return !los || ausgenommen(a) ? null : `t2_${los}`;
}

export type Teilnahme = { start: StartArm | null; kontakt: KontaktArm | null };
let dieserAufruf: Teilnahme | undefined;
let dieseSeite: AbSeite | undefined;

/**
 * Die Zuteilung dieses Seitenaufrufs. Wer ohne Neuladen über Datenschutz oder Impressum zurückkommt, bekommt vom Server
 * eine neue Zuteilung; es bleibt aber bei der ersten, sonst sähe er beide Fassungen. Auf dem Server nie merken: Das Modul
 * lebt dort über alle Besucher.
 */
export function behalteSeite(vomServer: AbSeite): AbSeite {
  if (typeof window === 'undefined') return vomServer;
  return (dieseSeite ??= vomServer);
}

/** Teilnahme dieses Aufrufs; beim ersten Mal zählt sie „Seite gesehen“. Nur im Browser nach dem Laden rufen. */
export function teilnahmeDiesesAufrufs(ab: AbSeite): Teilnahme {
  if (dieserAufruf === undefined) {
    const a: Aufruf = {
      search: window.location.search, hash: window.location.hash, referrer: document.referrer, ua: navigator.userAgent, sitzung: window.sessionStorage,
    };
    dieserAufruf = { start: startArm(a, ab.t1.los), kontakt: kontaktArm(a, ab.t2.los) };
    if (dieserAufruf.start) zaehle('seite_gesehen', dieserAufruf.start);
  }
  return dieserAufruf;
}
