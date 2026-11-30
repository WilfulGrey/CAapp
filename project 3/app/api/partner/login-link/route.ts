import { normEmail } from '@/lib/partner-sitzung';
import { UI } from '@/lib/partner-texte';
import { absenderErlaubt, anmeldelinkSenden, fehlerText, herkunftOk, json, modus, nichtGefunden, partnerNachEmail, sitzungMoeglich } from '@/lib/partner-server';

/**
 * POST /api/partner/login-link — Anmeldelink per Mail (Registry #176). 30 Minuten, einmal gültig.
 * Unbekannte und gesperrte Adressen bekommen keine Mail; die Antwort ist immer gleich. Grenzen:
 * 5 Links je Stunde und Adresse (Datenbank), LOGIN_LINKS_JE_STUNDE_IP je Absender (Arbeitsspeicher).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (modus() === 'aus') return nichtGefunden();
  if (!herkunftOk(request)) return json({ fehler: 'Ungültige Herkunft.' }, 403);
  if (!sitzungMoeglich()) return json({ fehler: UI.nichtMoeglich }, 503);

  let body: { email?: unknown };
  try {
    body = (await request.json()) as { email?: unknown };
  } catch {
    return json({ fehler: 'Ungültige Anfrage.' }, 400);
  }
  const email = normEmail(body?.email);
  if (!email) return json({ fehler: 'Bitte geben Sie eine gültige E-Mail-Adresse an.', felder: { email: 'Bitte geben Sie eine gültige E-Mail-Adresse an.' } }, 400);

  if (!absenderErlaubt(request, 'login')) {
    console.warn('[partner] Login-Link: Grenze je Absender erreicht');
    return json({ ok: true });
  }

  try {
    const partner = await partnerNachEmail(email);
    if (!partner || partner.status === 'gesperrt') return json({ ok: true });
    const mail = await anmeldelinkSenden(partner, 'login');
    if (modus() === 'test' && !mail.gesendet && mail.grund !== 'limit') return json({ ok: true, testHinweis: mail.grund });
    return json({ ok: true });
  } catch (e) {
    console.error('[partner] Login-Link:', fehlerText(e));
    return json({ fehler: UI.fehlerAllgemein }, 500);
  }
}
