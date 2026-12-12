/**
 * gclid aus Googles eigenem Klick-Cookie `_gcl_aw` (Registry #200).
 *
 * Der Google-Tag legt das Cookie beim Anzeigenklick an, nur mit Einwilligung
 * (Consent Mode), und hält es 90 Tage: Wert `GCL.<Zeitstempel>.<gclid>`.
 * Wer auf die Anzeige klickt, geht und Tage später direkt oder über
 * primundus.de wiederkommt, bringt keine Klick-ID mehr in der Adresse mit —
 * ohne dieses Cookie erreichte sein Profil nie die Kampagne, die ihn gebracht
 * hat. Pure, damit testbar; gelesen wird in `analytics.getAdParams`.
 */

/** gclid aus `document.cookie`, oder null (kein Cookie, fremdes Format, ungültige Zeichen). */
export function gclidAusGclCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const teil of cookieHeader.split(';')) {
    const gleich = teil.indexOf('=');
    if (gleich < 0 || teil.slice(0, gleich).trim() !== '_gcl_aw') continue;
    let wert = teil.slice(gleich + 1).trim();
    try {
      wert = decodeURIComponent(wert);
    } catch {
      return null;
    }
    const stuecke = wert.split('.');
    if (stuecke.length < 3 || stuecke[0] !== 'GCL') return null;
    const gclid = stuecke.slice(2).join('.');
    return /^[A-Za-z0-9_-]{10,200}$/.test(gclid) ? gclid : null;
  }
  return null;
}
