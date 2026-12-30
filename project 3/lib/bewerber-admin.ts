/* Admin → Bewerber (Registry #224): macht aus den Zeilen in `bewerbungen` je Stelle eine Gruppe mit den Fragen aus
 * dem Facebook-Formular und den Antworten auf Deutsch. Läuft auf dem Server, die Seite zeigt nur noch an. */
import { STELLEN, telLink } from './bewerbung';
import { antwortListe, saubereAntworten, terminText } from './fragebogen';

/** Ohne ip_hash, utm und Mail-Zeitstempel: die Seite braucht sie nicht. */
export const BEWERBER_SPALTEN = 'id, stelle, name, telefon, email, antworten, eingang_at, fragebogen, fragebogen_at, termin';
export const MAX_BEWERBER = 1000;

export interface BewerberDbZeile {
  id: string; stelle: string; name: string; telefon: string; email: string; eingang_at: string;
  antworten: { frage: string; wert: string }[] | null;
  fragebogen?: unknown; fragebogen_at?: string | null; termin?: string | null;
}
/** Fragebogen vor dem Gespräch (Registry #226); null, solange nichts beantwortet ist. */
export interface BewerberFragebogen { fertig: boolean; termin: string | null; antworten: { frage: string; wert: string }[] }
export interface Bewerber { id: string; name: string; telefon: string; email: string; eingang: string; antworten: string[]; fragebogen: BewerberFragebogen | null }
export interface BewerberGruppe { slug: string; stelle: string; uebersetzt: boolean; fragen: string[]; bewerber: Bewerber[] }

const BERLIN = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** „29.12. 08:41 Uhr“ */
export function eingangText(iso: string): string {
  const t = Object.fromEntries(BERLIN.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${t.day}.${t.month}. ${t.hour}:${t.minute} Uhr`;
}

function fragebogen(z: BewerberDbZeile): BewerberFragebogen | null {
  const a = saubereAntworten(z.fragebogen);
  if (!z.fragebogen_at && !Object.keys(a).length) return null;
  return { fertig: !!z.fragebogen_at, termin: z.termin ? terminText(z.termin) : null, antworten: [...antwortListe(a), ...(a.erreichbar && !z.termin ? [{ frage: 'Wann erreichen wir dich am besten?', wert: String(a.erreichbar) }] : [])] };
}

/** Beide Stellen getrennt, auch wenn eine noch leer ist; in jeder die neuesten oben. */
export function bewerberGruppen(zeilen: BewerberDbZeile[]): BewerberGruppe[] {
  const gruppen = new Map<string, BewerberGruppe>(
    [...STELLEN].reverse().map((s) => [s.slug, { slug: s.slug, stelle: s.stelle, uebersetzt: s.sprache !== 'de', fragen: s.fragen.map((f) => f.frage), bewerber: [] }]),
  );
  for (const z of [...zeilen].sort((a, b) => Date.parse(b.eingang_at) - Date.parse(a.eingang_at))) {
    const antworten = z.antworten ?? [];
    const s = STELLEN.find((x) => x.slug === z.stelle);
    let g = gruppen.get(z.stelle);
    // Stelle, die es im Code nicht mehr gibt: eigene Gruppe statt still verschwinden.
    if (!g) gruppen.set(z.stelle, (g = { slug: z.stelle, stelle: z.stelle, uebersetzt: false, fragen: antworten.map((a) => a.frage), bewerber: [] }));
    g.bewerber.push({
      id: z.id, name: z.name.replace(/\s+/g, ' ').trim(), telefon: telLink(z.telefon, s?.sprache ?? 'de'), email: z.email, eingang: eingangText(z.eingang_at), fragebogen: fragebogen(z),
      antworten: s
        ? s.fragen.map((f) => {
            const wert = antworten.find((a) => a.frage === f.kurz)?.wert ?? 'keine Angabe';
            const key = Object.keys(f.optionen).find((k) => f.optionen[k] === wert);
            return (key && f.deutsch?.[key]) || wert;
          })
        : antworten.map((a) => a.wert),
    });
  }
  return Array.from(gruppen.values());
}
