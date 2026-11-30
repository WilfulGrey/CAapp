import { normCode } from '@/lib/partner-code';
import { fehlerText, json, modus, partnerAusSitzung, sitzungMoeglich } from '@/lib/partner-server';

/**
 * GET /api/partner/testmodus?c=CODE — fragt der Rechner nur bei `ptest=1` (Registry #176).
 * `{ test: true }` nur, wenn die Sitzung (Cookie pm_partner) zu genau diesem Code gehört. Sonst
 * `{ test: false }` — verrät nichts über fremde Codes.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const code = normCode(new URL(request.url).searchParams.get('c'));
  if (modus() === 'aus' || !code || !sitzungMoeglich()) return json({ test: false });
  try {
    const partner = await partnerAusSitzung(request.headers.get('cookie'));
    return json({ test: !!partner && partner.status === 'aktiv' && partner.code === code });
  } catch (e) {
    console.error('[partner] Testmodus:', fehlerText(e));
    return json({ test: false });
  }
}
