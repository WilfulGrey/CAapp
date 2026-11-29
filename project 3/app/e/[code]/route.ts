import { istVorschauAbruf, normCode } from '@/lib/partner-code';
import { absenderIp, absenderSchluessel } from '@/lib/partner-limit';
import { rechnerZiel } from '@/lib/partner-programm';
import { fehlerText, klickZaehlen, modus, partnerAusSitzung, partnerNachCode, sitzungMoeglich } from '@/lib/partner-server';

/**
 * Kurzlink des Partnerprogramms (Registry #176): kostenrechner.primundus.de/e/CODE.
 *
 * Zählt den Klick (nur Zeitpunkt + Partner, keine IP, kein User-Agent, kein Referrer) und leitet
 * auf `/?start=1&p=CODE` (ohne utm, lib/partner-programm.ts rechnerZiel). Vorschau-Abrufe von
 * WhatsApp, Facebook, Telegram & Co. zählen nicht (User-Agent wird nur geprüft, nie gespeichert).
 *
 * Grenzen gegen Klickflut (die Codes sind öffentlich): derselbe Absender zählt je Code einmal pro
 * Minute (gehashte IP nur im Arbeitsspeicher, lib/partner-limit.ts), höchstens KLICKS_JE_STUNDE_MAX
 * je Code und Stunde. Ruft der angemeldete Partner seinen eigenen Link auf (Cookie pm_partner passt
 * zum Code), zählt der Klick als Test.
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

/** Eigener Link des angemeldeten Partners? Nur prüfen, wenn das Cookie überhaupt da ist. */
async function eigenerAufruf(request: Request, partnerId: string): Promise<boolean> {
  const cookie = request.headers.get('cookie');
  if (!cookie?.includes('pm_partner=') || !sitzungMoeglich()) return false;
  try {
    const p = await partnerAusSitzung(cookie);
    return !!p && p.id === partnerId;
  } catch {
    return false;
  }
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
        const test = await eigenerAufruf(request, partner.id);
        const absender = absenderSchluessel(absenderIp((n) => request.headers.get(n)), process.env.PARTNER_SESSION_SECRET);
        await klickZaehlen(partner.id, test, absender);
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
