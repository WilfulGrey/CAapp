import { istVorschauAbruf, normCode } from '@/lib/partner-code';
import { rechnerZiel } from '@/lib/partner-programm';
import { fehlerText, klickZaehlen, modus, partnerNachCode } from '@/lib/partner-server';

/**
 * Kurzlink des Partnerprogramms (Registry #176): kostenrechner.primundus.de/e/CODE.
 *
 * Zählt den Klick (nur Zeitpunkt + Partner, keine IP, kein User-Agent, kein Referrer) und leitet
 * auf `/?start=1&p=CODE&utm_source=partner&utm_medium=empfehlung`. Vorschau-Abrufe von WhatsApp,
 * Facebook, Telegram & Co. zählen nicht (User-Agent wird nur geprüft, nie gespeichert).
 *
 * Unbekannter oder gesperrter Code, PARTNER_PROGRAMM=aus oder ein Fehler: Weiterleitung auf
 * `/?start=1` ohne Zählung. Die Familie bleibt nie hängen.
 *
 * Relative Location (302): hinter dem Render-Proxy wäre request.url nicht verlässlich die
 * öffentliche Adresse.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function weiter(ziel: string): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: ziel, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

export async function GET(request: Request, { params }: { params: { code: string } }) {
  if (modus() === 'aus') return weiter(rechnerZiel(null));
  const code = normCode(params?.code);
  if (!code) return weiter(rechnerZiel(null));
  try {
    const partner = await partnerNachCode(code);
    if (!partner || partner.status !== 'aktiv') return weiter(rechnerZiel(null));
    if (!istVorschauAbruf(request.headers.get('user-agent'))) {
      try {
        await klickZaehlen(partner.id, false);
      } catch (e) {
        console.error('[partner] Klick nicht gezählt:', fehlerText(e));
      }
    }
    return weiter(rechnerZiel(code));
  } catch (e) {
    console.error('[partner] Kurzlink:', fehlerText(e));
    return weiter(rechnerZiel(null));
  }
}
