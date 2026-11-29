/* Anmeldung und Sitzung der Partner (Registry #176) — pure Logik (Node-crypto, keine Next-/Supabase-Importe).
 *
 * Bewusst NICHT Supabase Auth wie das Admin-Konto: viele Partner-Konten hätten die Rolle
 * `authenticated`, und die darf heute `update_lead_contact` aufrufen
 * (20261002110000_anon_zugriff_schliessen.sql) — jeder Partner könnte Namen beliebiger Leads ändern.
 * Stattdessen das, was es schon gibt:
 *  - Token wie lib/bewertungen.ts (32 Zufallsbytes base64url, in der DB nur sha256),
 *  - Knopf-Seite gegen Mail-Scanner wie /api/bewertungen/moderation (GET zeigt, POST löst ein),
 *  - Cookie `pm_partner` mit HMAC-SHA256 über PARTNER_SESSION_SECRET (ohne Ersatzwert),
 *    Flags wie app/api/admin/auth/route.ts (httpOnly, Secure in Produktion, SameSite=Lax).
 * Technisch notwendiges Cookie nur für angemeldete Partner (§ 25 Abs. 2 Nr. 2 TDDDG); Familien
 * bekommen es nie.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import { ARTEN, AUSSCHLUSS_TITEL, HAEKCHEN, ausschlussGruppen } from './partner-texte';
import { BEDINGUNGEN_VERSION, MAX_FORMULAR_ALTER_MS, MIN_AUSFUELLZEIT_MS, SITZUNG_TAGE } from './partner-programm';

export { ilikeExakt, istTokenFormat, neuerToken, tokenHash } from './bewertungen';

export const SITZUNG_COOKIE = 'pm_partner';
export const SITZUNG_MAX_ALTER_S = SITZUNG_TAGE * 24 * 3600;

export class SitzungsGeheimnisFehlt extends Error {
  constructor() {
    super('PARTNER_SESSION_SECRET fehlt: Partner-Sitzungen sind abgeschaltet');
  }
}

function geheimnisPruefen(geheimnis: string | undefined): string {
  if (!geheimnis || geheimnis.trim().length < 32) throw new SitzungsGeheimnisFehlt();
  return geheimnis;
}

function signatur(nutzlast: string, geheimnis: string): string {
  return createHmac('sha256', geheimnis).update(nutzlast, 'utf8').digest('base64url');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Sitzung {
  partnerId: string;
  version: number;
  /** Ablauf in ms seit Epoch */
  ablauf: number;
}

/** `v1.<partner_id>.<sitzung_version>.<ablauf>.<hmac>` — wirft ohne Geheimnis (kein stiller Ersatz). */
export function sitzungsWert(s: Sitzung, geheimnis: string | undefined): string {
  const g = geheimnisPruefen(geheimnis);
  if (!UUID.test(s.partnerId) || !Number.isInteger(s.version) || s.version < 1 || !Number.isInteger(s.ablauf)) {
    throw new Error('Ungültige Sitzungsdaten');
  }
  const nutzlast = `v1.${s.partnerId}.${s.version}.${s.ablauf}`;
  return `${nutzlast}.${signatur(nutzlast, g)}`;
}

/** Prüft Format, Signatur und Ablauf. Status und sitzung_version prüft der Server gegen die DB. */
export function sitzungPruefen(wert: string | null | undefined, geheimnis: string | undefined, jetztMs: number): Sitzung | null {
  const g = geheimnisPruefen(geheimnis);
  if (!wert) return null;
  const teile = wert.split('.');
  if (teile.length !== 5 || teile[0] !== 'v1') return null;
  const [, partnerId, versionText, ablaufText, sig] = teile;
  if (!UUID.test(partnerId) || !/^\d{1,9}$/.test(versionText) || !/^\d{1,15}$/.test(ablaufText)) return null;
  const erwartet = Buffer.from(signatur(`v1.${partnerId}.${versionText}.${ablaufText}`, g));
  const bekommen = Buffer.from(sig);
  if (erwartet.length !== bekommen.length || !timingSafeEqual(erwartet, bekommen)) return null;
  const ablauf = Number(ablaufText);
  if (ablauf <= jetztMs) return null;
  return { partnerId: partnerId.toLowerCase(), version: Number(versionText), ablauf };
}

/** Wert eines Cookies aus dem Cookie-Header (auch für in-process Aufrufe mit `new Request`). */
export function cookieAusHeader(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const teil of header.split(';')) {
    const i = teil.indexOf('=');
    if (i < 0) continue;
    if (teil.slice(0, i).trim() === name) {
      const roh = teil.slice(i + 1).trim();
      try {
        return decodeURIComponent(roh);
      } catch {
        return roh;
      }
    }
  }
  return null;
}

export function sitzungsCookie(wert: string, secure: boolean): string {
  return `${SITZUNG_COOKIE}=${encodeURIComponent(wert)}; Path=/; Max-Age=${SITZUNG_MAX_ALTER_S}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function sitzungLoeschenCookie(secure: boolean): string {
  return `${SITZUNG_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

// ─── Herkunft der POST-Anfragen ────────────────────────────────────────────

/** POST-Routen nehmen nur Anfragen der eigenen Seite an: Origin = Basis-Adresse oder eigener Host
 *  (lokal auch http). Ohne Origin-Header: abgelehnt. */
export function originErlaubt(origin: string | null | undefined, o: { basis?: string | null; host?: string | null }): boolean {
  if (!origin) return false;
  let ursprung: URL;
  try {
    ursprung = new URL(origin);
  } catch {
    return false;
  }
  const erlaubt = new Set<string>();
  if (o.basis) {
    try { erlaubt.add(new URL(o.basis).origin); } catch { /* ungültige Basis */ }
  }
  const host = (o.host ?? '').trim().toLowerCase();
  if (host) {
    erlaubt.add(`https://${host}`);
    if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) erlaubt.add(`http://${host}`);
  }
  return erlaubt.has(ursprung.origin);
}

// ─── Anmeldeformular ───────────────────────────────────────────────────────

export type PartnerArt = (typeof ARTEN)[number]['wert'];

export interface AnmeldungEingabe {
  name: string;
  email: string;
  art: PartnerArt;
}

export const ANMELDUNG_FEHLER = {
  anfrage: 'Ungültige Anfrage.',
  name: 'Bitte geben Sie Ihren Namen bzw. Ihre Firma an (2 bis 120 Zeichen).',
  email: 'Bitte geben Sie eine gültige E-Mail-Adresse an.',
  art: 'Bitte wählen Sie aus, als was Sie empfehlen.',
  bedingungen: 'Bitte bestätigen Sie die Teilnahmebedingungen.',
  beruf: 'Bitte bestätigen Sie, dass Sie keiner der genannten Gruppen angehören.',
  kunde: 'Bitte bestätigen Sie, dass Sie weder Kundin oder Kunde noch Angehörige oder Angehöriger sind.',
  volljaehrig: 'Bitte bestätigen Sie, dass Sie volljährig sind.',
} as const;

const EMAIL_MUSTER = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export function normEmail(roh: unknown): string | null {
  if (typeof roh !== 'string') return null;
  const e = roh.trim().toLowerCase();
  return e.length >= 3 && e.length <= 254 && EMAIL_MUSTER.test(e) ? e : null;
}

function istObjekt(w: unknown): w is Record<string, unknown> {
  return typeof w === 'object' && w !== null && !Array.isArray(w);
}

export function pruefeAnmeldung(body: unknown):
  | { ok: true; daten: AnmeldungEingabe }
  | { ok: false; fehler: Record<string, string> } {
  if (!istObjekt(body)) return { ok: false, fehler: { _: ANMELDUNG_FEHLER.anfrage } };
  const fehler: Record<string, string> = {};
  const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : '';
  if (name.length < 2 || name.length > 120) fehler.name = ANMELDUNG_FEHLER.name;
  const email = normEmail(body.email);
  if (!email) fehler.email = ANMELDUNG_FEHLER.email;
  const art = ARTEN.find((a) => a.wert === body.art)?.wert;
  if (!art) fehler.art = ANMELDUNG_FEHLER.art;
  if (body.bedingungen !== true) fehler.bedingungen = ANMELDUNG_FEHLER.bedingungen;
  if (body.beruf !== true) fehler.beruf = ANMELDUNG_FEHLER.beruf;
  if (body.kunde !== true) fehler.kunde = ANMELDUNG_FEHLER.kunde;
  if (body.volljaehrig !== true) fehler.volljaehrig = ANMELDUNG_FEHLER.volljaehrig;
  if (Object.keys(fehler).length) return { ok: false, fehler };
  return { ok: true, daten: { name, email: email as string, art: art as PartnerArt } };
}

export type VerwerfGrund = 'honigtopf' | 'ohne_zeit' | 'zukunft' | 'zu_schnell' | 'zu_alt';

/** Startzeit des Formulars, vom Server signiert (beim Ausliefern von /partner). Eine Zahl aus dem
 *  Body könnte ein Skript frei wählen; den Stempel kann es nur von der Seite holen.
 *  `f1.<ms>.<hmac>` mit PARTNER_SESSION_SECRET (wirft ohne Geheimnis). */
export function formularStempel(jetztMs: number, geheimnis: string | undefined): string {
  const g = geheimnisPruefen(geheimnis);
  const nutzlast = `f1.${Math.floor(jetztMs)}`;
  return `${nutzlast}.${signatur(`anmeldung:${nutzlast}`, g)}`;
}

/** Startzeit aus einem gültigen Stempel, sonst null. */
export function formularStempelPruefen(wert: unknown, geheimnis: string | undefined): number | null {
  const g = geheimnisPruefen(geheimnis);
  if (typeof wert !== 'string') return null;
  const teile = wert.split('.');
  if (teile.length !== 3 || teile[0] !== 'f1' || !/^\d{1,15}$/.test(teile[1])) return null;
  const erwartet = Buffer.from(signatur(`anmeldung:f1.${teile[1]}`, g));
  const bekommen = Buffer.from(teile[2]);
  if (erwartet.length !== bekommen.length || !timingSafeEqual(erwartet, bekommen)) return null;
  return Number(teile[1]);
}

/** Honigtopf-Feld `website` und Mindest-Ausfüllzeit ab dem signierten Stempel `formular`
 *  (Muster verwerfGrund in lib/bewertungen.ts). Verworfene Anmeldungen bekommen dieselbe Antwort
 *  wie echte (still). */
export function anmeldungVerwerfen(body: Record<string, unknown>, jetztMs: number, geheimnis: string | undefined): VerwerfGrund | null {
  const w = body.website;
  if (w !== undefined && w !== null && (typeof w !== 'string' || w.trim() !== '')) return 'honigtopf';
  const start = formularStempelPruefen(body.formular, geheimnis);
  if (start === null) return 'ohne_zeit';
  if (start > jetztMs + 1000) return 'zukunft';
  const dauer = jetztMs - start;
  if (dauer < MIN_AUSFUELLZEIT_MS) return 'zu_schnell';
  if (dauer > MAX_FORMULAR_ALTER_MS) return 'zu_alt';
  return null;
}

/** Nachweis der Pflicht-Häkchen für partners.zustimmung (Bedingungen Ziffer 3.4): Version, die
 *  sichtbare Liste der ausgeschlossenen Gruppen und die vier bestätigten Sätze. */
export function zustimmungsNachweis(jetzt: Date): { version: string; ausschluss: string[]; texte: string[]; at: string } {
  return {
    version: BEDINGUNGEN_VERSION,
    ausschluss: [AUSSCHLUSS_TITEL, ...ausschlussGruppen()],
    texte: [HAEKCHEN.bedingungen, HAEKCHEN.beruf, HAEKCHEN.kunde, HAEKCHEN.volljaehrig],
    at: jetzt.toISOString(),
  };
}
