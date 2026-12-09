/* ─── Primundus LIVE: Daten und Wortlaut der Seite /live ───────────────────
 *
 * Seite mit den Pflegekräften der mamamia-Hot-Liste (Martin, 09.12.2026).
 * Die Auswahl trifft die Edge Function `live-kraefte` (supabase/functions/
 * live-kraefte/auswahl.ts): Betreuerinnen, Deutsch Grund/Mittel/Gut,
 * Verfügbarkeit höchstens 14 Tage alt, Start spätestens in 60 Tagen.
 *
 * Wortlaut wie Fassung 5 (Martin 09.12.: „Ja, ich mochte die rechteckigen
 * Fotos aber viel lieber … den Button mit dem Preis da unten, diesen Bereich
 * fand ich besser“). Keine Sätze dazuerfinden: Die Karte zeigt, was das
 * Kundenportal zeigt, plus Start und Preis.
 */

export type Deutsch = 'Grund' | 'Mittel' | 'Gut';

export interface LiveKraft {
  nr: number;
  vorname: string;
  alter: number | null;
  deutsch: Deutsch;
  erfahrungJahre: number;
  fotoUrl: string;
  /** YYYY-MM-DD */
  verfuegbarAb: string;
  fuehrerschein: boolean;
  preis: number;
}

export interface LiveAntwort {
  kraefte: LiveKraft[];
  /** ISO-Zeit, zu der die Liste aus mamamia geholt wurde. */
  stand: string | null;
}

const DEUTSCH: ReadonlyArray<Deutsch> = ['Grund', 'Mittel', 'Gut'];

/** Prüft die Antwort der Edge Function. Fehler oder kaputte Form ⇒ null. */
export function liesAntwort(j: unknown): LiveAntwort | null {
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  if (o.fehler === true || !Array.isArray(o.kraefte)) return null;
  const kraefte = o.kraefte.filter((k): k is LiveKraft => {
    if (!k || typeof k !== 'object') return false;
    const x = k as Record<string, unknown>;
    return typeof x.nr === 'number' &&
      typeof x.vorname === 'string' && x.vorname.length > 0 &&
      (x.alter === null || typeof x.alter === 'number') &&
      DEUTSCH.includes(x.deutsch as Deutsch) &&
      typeof x.erfahrungJahre === 'number' &&
      typeof x.fotoUrl === 'string' && /^https:\/\//.test(x.fotoUrl) &&
      typeof x.verfuegbarAb === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.verfuegbarAb) &&
      typeof x.fuehrerschein === 'boolean' &&
      typeof x.preis === 'number' && x.preis > 0;
  });
  return { kraefte, stand: typeof o.stand === 'string' ? o.stand : null };
}

// ─── Filter ────────────────────────────────────────────────────────────────

/** Start: alle, schon möglich, innerhalb von 14 bzw. 28 Tagen. */
export type StartFilter = 'alle' | 'sofort' | '2wochen' | '4wochen';

export interface Filter {
  deutsch: Deutsch | null;
  fuehrerschein: boolean;
  start: StartFilter;
}

export const OHNE_FILTER: Filter = { deutsch: null, fuehrerschein: false, start: 'alle' };

export const START_OPTIONEN: ReadonlyArray<{ wert: Exclude<StartFilter, 'alle'>; text: string; tage: number }> = [
  { wert: 'sofort', text: 'sofort', tage: 0 },
  { wert: '2wochen', text: 'in 2 Wochen', tage: 14 },
  { wert: '4wochen', text: 'in 4 Wochen', tage: 28 },
];

/** Heutiges Datum in Deutschland, YYYY-MM-DD. */
export function heuteBerlin(jetzt: Date = new Date()): string {
  // en-CA liefert YYYY-MM-DD
  return jetzt.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
}

function plusTage(isoTag: string, tage: number): string {
  const d = new Date(`${isoTag}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

export function istGefiltert(f: Filter): boolean {
  return f.deutsch !== null || f.fuehrerschein || f.start !== 'alle';
}

export function filtere(liste: LiveKraft[], f: Filter, heute: string): LiveKraft[] {
  const opt = START_OPTIONEN.find((o) => o.wert === f.start);
  const bis = opt ? plusTage(heute, opt.tage) : null;
  return liste.filter((k) =>
    (f.deutsch === null || k.deutsch === f.deutsch) &&
    (!f.fuehrerschein || k.fuehrerschein) &&
    (bis === null || k.verfuegbarAb <= bis),
  );
}

// ─── Wortlaut ─────────────────────────────────────────────────────────────

export const TITEL = 'Aktuell verfügbare Pflegekräfte';
// Martin 09.12.: „von einer Pflegekraft komme und dann sage, Angebot einholen“ (vorher „Ihren Preis berechnen“).
export const KNOPF = 'Angebot einholen';
export const PREIS_ZUSATZ = 'für eine Person, inklusive Steuern und Sozialabgaben';
export const REISEKOSTEN = 'Dazu kommen 125 € Reisekosten je Fahrt.';
export const LEER_FILTER = 'Keine Pflegekraft passt zu dieser Auswahl.';
export const FEHLER = 'Die Liste lädt gerade nicht. Bitte versuchen Sie es in ein paar Minuten noch einmal.';
/** Wie viele Karten auf einmal dazukommen. */
export const SCHRITT = 10;
export const ERSTE = 3;

export function nameZeile(k: Pick<LiveKraft, 'vorname' | 'alter'>): string {
  return k.alter ? `${k.vorname}, ${k.alter}` : k.vorname;
}

/** Wie `zeilenFakten` im Portal: „N Jahre Erfahrung“, ohne Angabe nichts. */
export function erfahrungZeile(jahre: number): string | null {
  if (jahre <= 0) return null;
  return jahre === 1 ? '1 Jahr Erfahrung' : `${jahre} Jahre Erfahrung`;
}

export function startZeile(verfuegbarAb: string, heute: string): string {
  if (verfuegbarAb <= heute) return 'Start ab sofort';
  const [, m, t] = verfuegbarAb.split('-');
  return `Start ab ${t}.${m}.`;
}

export function preisText(preis: number): string {
  return preis.toLocaleString('de-DE');
}

export function weitereText(n: number): string {
  return n === 1 ? '1 weitere Pflegekraft anzeigen' : `${n} weitere Pflegekräfte anzeigen`;
}

/** „Stand: heute, 14:13 Uhr“ — sonst mit Datum. */
export function standText(stand: string | null, jetzt: Date = new Date()): string | null {
  if (!stand) return null;
  const d = new Date(stand);
  if (!Number.isFinite(d.getTime())) return null;
  const uhr = d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
  const tag = heuteBerlin(d) === heuteBerlin(jetzt)
    ? 'heute'
    : d.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit' });
  return `Stand: ${tag}, ${uhr} Uhr`;
}

/** Ziel des Knopfs: Rechner mit Direktstart; utm-Werte hält der Rechner selbst
 *  (sessionStorage `_prim_ad_params`, lib/analytics.ts). */
export const RECHNER_URL = '/?start=1&src=live';
