import { sitzungLoeschenCookie } from '@/lib/partner-sitzung';
import { herkunftOk, istProduktion, json, modus, nichtGefunden } from '@/lib/partner-server';

/** POST /api/partner/abmelden — löscht das Cookie pm_partner, 303 auf /partner (Registry #176). */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (modus() === 'aus') return nichtGefunden();
  if (!herkunftOk(request)) return json({ fehler: 'Ungültige Herkunft.' }, 403);
  return new Response(null, {
    status: 303,
    headers: { Location: '/partner', 'Cache-Control': 'no-store', 'Set-Cookie': sitzungLoeschenCookie(istProduktion()) },
  });
}
