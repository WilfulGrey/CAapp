/* Partner-Code im Rechner (Registry #176) — pur und browserfest, Bauart wie lib/website-einstieg.ts.
 *
 * Der Kurzlink /e/CODE leitet auf `/?start=1&p=CODE&…`. Der Fragebogen liegt auf `/`; MultiStepForm
 * ändert nur das Fragment, die Adresse behält `?p=` über alle Schritte, und Wechsel innerhalb des
 * Rechners laden nicht neu. Deshalb reicht im Standard der Arbeitsspeicher (Martins Regel 29.09.:
 * nichts Neues auf dem Gerät). Verloren geht der Code nur in einem neuen Tab.
 *
 * `p` steht bewusst NICHT in AD_PARAM_KEYS (lib/analytics.ts): der Code soll weder in
 * analytics_sessions noch über den Klick-ID-Weg an `leads` (dort darf der Anon-Schlüssel schreiben).
 * Die Zuordnung legt allein der Server an (lib/partner-server.ts, /api/angebot-anfordern).
 */
import { CODE_ALPHABET, CODE_LAENGE, KENNUNG_LAENGE, PARTNER_CODE_SPEICHER, type PartnerCodeSpeicher } from './partner-programm';

export const PARTNER_CODE_MUSTER = /^[A-HJKMNP-Z2-9]{6}$/;
export const KENNUNG_MUSTER = /^E-[A-HJKMNP-Z2-9]{5}$/;
/** sessionStorage-Schlüssel, nur im Modus 'tab'. */
export const PARTNER_SPEICHER_KEY = '_prim_partner';

/** Großschreibung, Leerzeichen weg, Format geprüft — sonst null. */
export function normCode(roh: unknown): string | null {
  if (typeof roh !== 'string') return null;
  const c = roh.trim().toUpperCase();
  return PARTNER_CODE_MUSTER.test(c) ? c : null;
}

export function codeAusAdresse(suche: string): string | null {
  return normCode(new URLSearchParams(suche).get('p'));
}

/** `ptest=1` kommt nur vom Knopf „Link testen“ im Partnerbereich. Allein sperrt es nichts: Erst die
 *  Sitzung des Partners (GET /api/partner/testmodus) schaltet den Testmodus ein. */
export function istTestAufruf(suche: string): boolean {
  return new URLSearchParams(suche).get('ptest') === '1';
}

// ─── Zufall ────────────────────────────────────────────────────────────────

/** Gleichverteilt aus dem Alphabet: Bytes ab dem größten Vielfachen der Alphabetlänge werden
 *  verworfen (kein Modulo-Übergewicht). `zufall(n)` liefert n Zufallsbytes (Server: randomBytes). */
export function zufallsZeichen(laenge: number, zufall: (n: number) => Uint8Array): string {
  const n = CODE_ALPHABET.length;
  const grenze = 256 - (256 % n);
  let aus = '';
  while (aus.length < laenge) {
    const bytes = zufall(laenge * 2);
    for (let i = 0; i < bytes.length && aus.length < laenge; i++) {
      if (bytes[i] < grenze) aus += CODE_ALPHABET[bytes[i] % n];
    }
  }
  return aus;
}

export function neuerPartnerCode(zufall: (n: number) => Uint8Array): string {
  return zufallsZeichen(CODE_LAENGE, zufall);
}

export function neueKennung(zufall: (n: number) => Uint8Array): string {
  return `E-${zufallsZeichen(KENNUNG_LAENGE, zufall)}`;
}

// ─── Vorschau-Abrufe ───────────────────────────────────────────────────────

/* WhatsApp, Facebook, Telegram & Co. rufen geteilte Links selbst ab, um eine Vorschau zu bauen.
   Solche Abrufe zählen nicht als Klick. Der User-Agent wird nur hier gelesen, nie gespeichert. */
const VORSCHAU_AGENTEN = /whatsapp|facebookexternalhit|facebot|meta-externalagent|telegrambot|twitterbot|slackbot|linkedinbot|discordbot|skypeuripreview|pinterest|vkshare|embedly|quora link preview|redditbot|applebot|googlebot|bingbot|duckduckbot|yandex|baiduspider|petalbot|bot\/|\bbot\b|crawler|spider|preview|headless|curl\/|wget\/|python-requests|go-http-client/i;

export function istVorschauAbruf(userAgent: string | null | undefined): boolean {
  if (!userAgent || !userAgent.trim()) return true;
  return VORSCHAU_AGENTEN.test(userAgent);
}

// ─── Arbeitsspeicher / Tab-Speicher (Browser) ──────────────────────────────

let gemerkt: string | null = null;

function tabSpeicher(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** Beim ersten Aufruf der Seite (AnalyticsProvider): Code aus der Adresse in den Arbeitsspeicher,
 *  im Modus 'tab' zusätzlich in den Tab-Speicher. Ein gesperrter Speicher wirft nie. */
export function partnerCodeMerken(modus: PartnerCodeSpeicher = PARTNER_CODE_SPEICHER): void {
  if (typeof window === 'undefined') return;
  const code = codeAusAdresse(window.location.search);
  if (!code) return;
  gemerkt = code;
  if (modus === 'tab') {
    try {
      tabSpeicher()?.setItem(PARTNER_SPEICHER_KEY, code);
    } catch { /* Speicher gesperrt: Arbeitsspeicher reicht */ }
  }
}

/** Arbeitsspeicher → (nur Modus 'tab') Tab-Speicher → aktuelle Adresse. */
export function partnerCode(modus: PartnerCodeSpeicher = PARTNER_CODE_SPEICHER): string | null {
  if (gemerkt) return gemerkt;
  if (typeof window === 'undefined') return null;
  if (modus === 'tab') {
    try {
      const wert = normCode(tabSpeicher()?.getItem(PARTNER_SPEICHER_KEY));
      if (wert) return wert;
    } catch { /* Speicher gesperrt */ }
  }
  return codeAusAdresse(window.location.search);
}

/** Nur für Tests. */
export function _partnerCodeVergessen(): void {
  gemerkt = null;
}
