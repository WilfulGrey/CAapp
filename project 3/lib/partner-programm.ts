/* Partnerprogramm (Registry #176) — EINE Stelle für alles, was Martin noch entscheidet.
 *
 * Pure (keine Next-/Supabase-Importe), damit Routen, Seiten, Browser und root-vitest dieselben
 * Werte lesen. Betriebsdoku: docs/partnerprogramm.md. Sichtbare Texte: lib/partner-texte.ts.
 *
 * Offene Entscheidungen (docs/partnerprogramm.md „Offene Fragen“) sind hier als Schalter
 * angelegt, damit eine Entscheidung eine Zeile ändert und keinen Umbau braucht.
 */

/** Programmname — Martin entscheidet noch („Primundus-Partnerprogramm“ oder „Empfehlungspartner“). */
export const PROGRAMM_NAME = 'Primundus-Partnerprogramm';

/** Prämie je neuer Familie in Cent (300 €). Gespeichert wird der Wert zum Zeitpunkt der Freigabe. */
export const PRAEMIE_CENT = 30000;

/** Buchung muss innerhalb dieser Frist nach der Anfrage mit Code kommen (Bedingungen 9.1 c, E9a). */
export const FRIST_BUCHUNG_TAGE = 90;
/** So viele Betreuungstage bis zur Prämie (Bedingungen 9.1 d, 9.2). */
export const BETREUUNG_TAGE = 28;
/** Hat die Familie in diesen Tagen vor der Anfrage schon angefragt, zählt sie nicht (Bedingungen 10.2, E21). */
export const FRUEHERE_ANFRAGE_TAGE = 90;

/** Code-Alphabet ohne verwechselbare Zeichen: kein 0/O, kein 1/I/L. Gleich der CHECK-Regel der Migration. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LAENGE = 6;
/** Kennung einer Anfrage für Partner und Team: „E-“ + 5 Zeichen aus dem Code-Alphabet. */
export const KENNUNG_LAENGE = 5;

/** Wo der Rechner den Code hält (Entscheidung Martin E14, Rechtsfrage A5).
 *  - 'adresse' (Standard): nur Arbeitsspeicher und Adresse, nichts auf dem Gerät (Martins Regel 29.09.).
 *  - 'tab': zusätzlich sessionStorage `_prim_partner`, endet mit dem Tab. */
export type PartnerCodeSpeicher = 'adresse' | 'tab';
export const PARTNER_CODE_SPEICHER: PartnerCodeSpeicher = 'adresse';

/** Dürfen Partner „In Beratung“ und „Gebucht“ sehen (Rechtsfrage A6, Art. 9 DSGVO)? Standard laut
 *  Martins Auftrag ja; vor `live` mit dem Anwalt klären. false ⇒ nur Eingegangen / Prämie fällig /
 *  Ausgezahlt / Keine Prämie. */
export const ZWISCHENSTUFEN_ZEIGEN = true;

/** Teilnahmebedingungen für das Pflicht-Häkchen. Noch nicht veröffentlicht (Entwurf Fassung 2 vom
 *  29.11.2026, Anwalt prüft). null ⇒ das Häkchen steht ohne Link, und im Modus `live` nimmt die
 *  Anmeldung niemanden an (lieber sichtbar zu als ein toter Link). */
export const BEDINGUNGEN_URL: string | null = null;
/** Welcher Fassung zugestimmt wurde (Nachweis in partners.zustimmung). Bei Textänderung hochzählen. */
export const BEDINGUNGEN_VERSION = 'entwurf-2026-11-29-fassung-2';

/** Anmeldelink per Mail: Gültigkeit und Limit je Adresse. */
export const LOGIN_LINK_MINUTEN = 30;
export const LINKS_JE_STUNDE = 5;
/** Sitzung (Cookie pm_partner). */
export const SITZUNG_TAGE = 30;

/** Anmeldeformular: schneller ausgefüllt ⇒ Bot, länger offen ⇒ alt. */
export const MIN_AUSFUELLZEIT_MS = 3000;
export const MAX_FORMULAR_ALTER_MS = 24 * 3600 * 1000;

/** Team-Postfach für „Neue Partner-Anmeldung“ (wie die Team-Mail „Neuer Lead“). */
export const TEAM_POSTFACH = 'info@primundus.de';

// ─── Hauptschalter ─────────────────────────────────────────────────────────

/** Render-Variable PARTNER_PROGRAMM:
 *  - 'aus' (Standard, auch wenn nicht gesetzt oder unbekannt): /partner 404, /e/CODE leitet ohne
 *    Zählung weiter, keine Zuordnung, keine Mails.
 *  - 'test': alles aktiv, JEDE Partner-Mail geht an PARTNER_MAILS_TEST_AN (lokal, Staging).
 *  - 'live': echte Mails. Erst nach Martins Freigabe. */
export type ProgrammModus = 'aus' | 'test' | 'live';

export function programmModus(wert: string | undefined | null): ProgrammModus {
  const w = (wert ?? '').trim().toLowerCase();
  return w === 'test' || w === 'live' ? w : 'aus';
}

export function programmAktiv(modus: ProgrammModus): boolean {
  return modus !== 'aus';
}

// ─── Adressen ──────────────────────────────────────────────────────────────

/** Basis aller Links (Mails, Partner-Link, QR). Kein Ersatzwert: ohne NEXT_PUBLIC_SITE_URL zeigten
 *  Staging-Links auf Prod, wo es den Partner nicht gibt (Święta zasada 1). */
export function seitenBasis(env: Record<string, string | undefined>): string {
  const wert = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!wert) throw new Error('NEXT_PUBLIC_SITE_URL fehlt: ohne Basis-Adresse keine Partner-Links');
  return wert.replace(/\/+$/, '');
}

/** Persönlicher Kurzlink des Partners. */
export function partnerLink(basis: string, code: string): string {
  return `${basis.replace(/\/+$/, '')}/e/${code}`;
}

/** Ziel des Kurzlinks im Rechner. utm ohne Code: Partner-Anfragen erscheinen im Kanal-Block des
 *  Primundus Daily (leads.utm_*), der Code selbst bleibt aus analytics_sessions und leads heraus.
 *  Bewusst kein `src=apex-…` (zählte als Website, lib/analytics.ts). */
export function rechnerZiel(code: string | null, test = false): string {
  if (!code) return '/?start=1';
  if (test) return `/?start=1&p=${code}&ptest=1`;
  return `/?start=1&p=${code}&utm_source=partner&utm_medium=empfehlung`;
}

// ─── Beträge und Tage ──────────────────────────────────────────────────────

export function euro(cent: number): string {
  const e = cent / 100;
  const text = Number.isInteger(e) ? String(e) : e.toFixed(2).replace('.', ',');
  return `${text.replace(/\B(?=(\d{3})+(?!\d))/g, '.')} €`;
}

/** YYYY-MM-DD (Berlin) eines Zeitpunkts. */
export function berlinTag(d: Date | string): string {
  const datum = typeof d === 'string' ? new Date(d) : d;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(datum);
}

/** TT.MM.JJJJ aus YYYY-MM-DD oder Zeitpunkt (Berlin). */
export function tagText(wert: string): string {
  const ymd = /^\d{4}-\d{2}-\d{2}$/.test(wert) ? wert : berlinTag(wert);
  return ymd.split('-').reverse().join('.');
}
