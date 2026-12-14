/**
 * Metas eigene Cookies `_fbc` (Anzeigenklick) und `_fbp` (Browser) an der Anfrage
 * (Registry #202). Die Edge Function `meta-conversions` meldet damit Meta, welche
 * Anzeigenklicks zur Anfrage und zum gespeicherten Patientenprofil führten — der
 * Pixel allein sieht das Profil nie (es entsteht im Kundenportal).
 *
 * Beide Cookies setzt nur der Meta-Pixel, und der lädt nur mit Marketing-
 * Einwilligung. Der Rechner liest sie trotzdem nur mit Einwilligung (nach einem
 * Widerruf liegen sie noch im Browser). Format `fb.<n>.<Zeit ms>.<Wert>`.
 * Pure (keine Node-Module), damit Browser, Route und Test dieselbe Regel nutzen.
 */

const META_COOKIE = /^fb\.\d{1,2}\.\d{10,16}\.[A-Za-z0-9_.-]{1,500}$/;

export function metaCookieGueltig(wert: unknown): wert is string {
  return typeof wert === 'string' && wert.length <= 600 && META_COOKIE.test(wert);
}

/** `_fbc` / `_fbp` aus `document.cookie`; fehlende oder fremde Werte fallen weg. */
export function metaKlickAusCookies(cookieHeader: string | null | undefined): { meta_fbc?: string; meta_fbp?: string } {
  const out: { meta_fbc?: string; meta_fbp?: string } = {};
  if (!cookieHeader) return out;
  for (const teil of cookieHeader.split(';')) {
    const gleich = teil.indexOf('=');
    if (gleich < 0) continue;
    const name = teil.slice(0, gleich).trim();
    if (name !== '_fbc' && name !== '_fbp') continue;
    let wert = teil.slice(gleich + 1).trim();
    try {
      wert = decodeURIComponent(wert);
    } catch {
      continue;
    }
    if (!metaCookieGueltig(wert)) continue;
    if (name === '_fbc') out.meta_fbc = wert;
    else out.meta_fbp = wert;
  }
  return out;
}

/**
 * Was davon an den Lead darf (Route `angebot-anfordern`): gültige Cookies, dazu der
 * User-Agent der Anfrage (Pflichtfeld bei Meta) — aber nur, wenn mindestens ein
 * Cookie da ist. Ohne Cookie ⇒ null, es wird nichts gespeichert.
 */
export function metaKlickFuerLead(
  adParams: unknown,
  userAgent: string | null | undefined,
): { meta_fbc?: string; meta_fbp?: string; meta_ua?: string } | null {
  if (!adParams || typeof adParams !== 'object') return null;
  const p = adParams as Record<string, unknown>;
  const out: { meta_fbc?: string; meta_fbp?: string; meta_ua?: string } = {};
  if (metaCookieGueltig(p.meta_fbc)) out.meta_fbc = p.meta_fbc;
  if (metaCookieGueltig(p.meta_fbp)) out.meta_fbp = p.meta_fbp;
  if (!out.meta_fbc && !out.meta_fbp) return null;
  const ua = String(userAgent ?? '').trim();
  if (ua) out.meta_ua = ua.slice(0, 500);
  return out;
}
