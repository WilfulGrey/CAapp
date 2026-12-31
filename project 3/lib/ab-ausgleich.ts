/**
 * Zuteilung für die A/B-Tests im Rechner, genau 50:50 (Registry #232). NUR AUF DEM SERVER.
 *
 * Martin 30.12.2026: „das muss 50% exakt sein“. Ein Münzwurf je Besucher ergibt bei 430 Besuchern leicht 200 zu 230.
 * Deshalb zählt der Server mit: Sind beide Hälften gleich groß, entscheidet der Zufall, sonst bekommt der nächste Besucher
 * die kleinere Hälfte. Das sind zufällige Paare. Mitgezählt wird erst, wenn der Browser meldet, dass die Stelle zu sehen
 * war (`seite_gesehen`, `kontaktseite_gesehen`), sonst verschöben Programme ohne Browser die Hälften.
 *
 * Der Stand liegt im Speicher des Servers und wird aus der anonymen Strichliste `wizard_zaehler` nachgeladen, beim Start
 * und alle zehn Minuten. Ein Neustart oder ein zweiter Server verschiebt deshalb nichts auf Dauer. Kein Besucher wartet
 * darauf. Über den Besucher wird nichts gespeichert.
 */
import { AB_TESTS, OHNE_TEST, zuteilung, zwang, type AbSeite, type Haelfte, type Zuteilung } from './ab-tests';
import { ausgenommen, ausgenommenAmEinstieg, type Herkunft } from './rechner-los';

type RechnerTest = 't1' | 't2';
type Stand = { alt: number; neu: number; geladen: number; gestoert: boolean };

/** Diese Meldung macht aus einer Zuteilung einen gezählten Besucher. */
export const BESTAETIGT_DURCH: Record<RechnerTest, string> = { t1: 'seite_gesehen', t2: 'kontaktseite_gesehen' };
export const NACHLADEN_MS = 10 * 60_000;
/** Größerer Abstand heißt: Eine Hälfte meldet sich nicht mehr. Dann entscheidet der Zufall, sonst sähen alle dieselbe Fassung. */
export const STOERUNG_AB = 20;

// Seite und Zähler-Route sind bei Next getrennte Bündel mit je eigenen Modul-Variablen; `globalThis` teilen sie sich.
const ablage = globalThis as unknown as { __abAusgleich?: Partial<Record<RechnerTest, Stand>> };
const stand = (test: RechnerTest): Stand => ((ablage.__abAusgleich ??= {})[test] ??= { alt: 0, neu: 0, geladen: 0, gestoert: false });

export async function ladeStand(test: RechnerTest): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  const summe = { alt: 0, neu: 0 };
  // PostgREST liefert höchstens 1.000 Zeilen je Abruf; eine Zeile ist Tag × Stunde × Hälfte × Quelle.
  for (let ab = 0; ; ab += 1000) {
    const q = new URLSearchParams({
      select: 'variante,anzahl', ereignis: `eq.${BESTAETIGT_DURCH[test]}`, variante: `in.(${test}_alt,${test}_neu)`,
      tag: `gte.${AB_TESTS[test].seit}`, order: 'tag,stunde,variante,quelle', limit: '1000', offset: String(ab),
    });
    const r = await fetch(`${url}/rest/v1/wizard_zaehler?${q}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return;
    const zeilen = (await r.json()) as { variante: string; anzahl: number }[];
    for (const z of zeilen) summe[z.variante === `${test}_neu` ? 'neu' : 'alt'] += Number(z.anzahl) || 0;
    if (zeilen.length < 1000) break;
  }
  Object.assign(stand(test), summe);
}

/** Die Hälfte für den nächsten Besucher. */
export function vergib(test: RechnerTest, zufall: () => number = Math.random, jetzt = Date.now()): Haelfte {
  const s = stand(test);
  if (jetzt - s.geladen > NACHLADEN_MS) {
    s.geladen = jetzt;
    ladeStand(test).catch(() => { /* bleibt beim eigenen Stand, nächster Versuch in zehn Minuten */ });
  }
  if (s.gestoert || s.alt === s.neu || Math.abs(s.alt - s.neu) > STOERUNG_AB) return zufall() < 0.5 ? 'alt' : 'neu';
  return s.alt < s.neu ? 'alt' : 'neu';
}

/** Ruft die Zähler-Route auf. `gezaehlt` = die Strichliste hat den Eintrag angenommen; sonst entscheidet bis zum nächsten
 *  gezählten Besucher der Zufall, weil der Abstand stehen bliebe und alle dieselbe Hälfte bekämen. */
export function bestaetige(ereignis: string, variante: string, gezaehlt = true): void {
  for (const test of ['t1', 't2'] as const) {
    if (ereignis !== BESTAETIGT_DURCH[test]) continue;
    const haelfte = variante === `${test}_alt` ? 'alt' : variante === `${test}_neu` ? 'neu' : null;
    if (!haelfte) continue;
    stand(test).gestoert = !gezaehlt;
    if (gezaehlt) stand(test)[haelfte] += 1;
  }
}

/** Beide Zuteilungen für einen Aufruf der Startseite; der Text steht damit schon im ersten HTML und springt nicht um. */
export function abFuerSeite(h: Herkunft): AbSeite {
  // Wer eine Fassung gezielt ansieht (?t1=, ?t2=), ist in keinem der beiden Tests.
  const angesehen = zwang(h.search, 't1') !== null || zwang(h.search, 't2') !== null;
  const eine = (test: RechnerTest, raus: boolean): Zuteilung => {
    if (angesehen) return { los: null, zeigt: zwang(h.search, test) ?? 'alt' };
    if (AB_TESTS[test].phase === 'aus' || raus) return OHNE_TEST[test];
    return zuteilung(AB_TESTS[test], vergib(test));
  };
  // Schlüssel der Facebook-Mail und gemerkte Herkunft kennt nur der Browser; lib/rechner-los.ts nimmt sie dort heraus.
  const a = { ...h, hash: '', sitzung: { getItem: () => null } };
  return { t1: eine('t1', ausgenommenAmEinstieg(a)), t2: eine('t2', ausgenommen(a)) };
}
