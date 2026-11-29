import { rechnerZiel } from '@/lib/partner-programm';
import { fehlerText, klickZaehlen, modus, nichtGefunden, partnerAusSitzung, sitzungMoeglich } from '@/lib/partner-server';

/**
 * GET /api/partner/test — Knopf „Link testen“ im Partnerbereich (Registry #176).
 * Zählt einen Test-Klick (test = true) und leitet auf `/?start=1&p=CODE&ptest=1`. Der Rechner fragt
 * dann /api/partner/testmodus und sperrt das Absenden; angefordert wird nichts.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const zumBereich = () => new Response(null, { status: 303, headers: { Location: '/partner', 'Cache-Control': 'no-store' } });

export async function GET(request: Request) {
  if (modus() === 'aus') return nichtGefunden();
  if (!sitzungMoeglich()) return zumBereich();
  try {
    const partner = await partnerAusSitzung(request.headers.get('cookie'));
    if (!partner || partner.status !== 'aktiv' || !partner.code) return zumBereich();
    await klickZaehlen(partner.id, true);
    return new Response(null, { status: 303, headers: { Location: rechnerZiel(partner.code, true), 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[partner] Test-Klick:', fehlerText(e));
    return zumBereich();
  }
}
