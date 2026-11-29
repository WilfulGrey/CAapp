import QRCode from 'qrcode';
import { partnerLink } from '@/lib/partner-programm';
import { basis, fehlerText, json, modus, nichtGefunden, partnerAusSitzung, sitzungMoeglich } from '@/lib/partner-server';

/**
 * GET /api/partner/qr — QR-Code des persönlichen Links als PNG, 1024 px (Registry #176).
 * Nur für eine gültige Sitzung eines freigeschalteten Partners. `?inline=1` zeigt das Bild im
 * Partnerbereich, sonst Download `primundus-partner-CODE.png`.
 * `qrcode` ist die einzige neue Abhängigkeit und wird nur hier importiert (nie in puren Modulen:
 * root-vitest installiert die Pakete von project 3 nicht).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (modus() === 'aus') return nichtGefunden();
  if (!sitzungMoeglich()) return json({ fehler: 'Anmeldung derzeit nicht möglich.' }, 503);
  try {
    const partner = await partnerAusSitzung(request.headers.get('cookie'));
    if (!partner) return json({ fehler: 'Nicht angemeldet.' }, 401);
    if (partner.status !== 'aktiv' || !partner.code) return json({ fehler: 'Zugang noch nicht freigeschaltet.' }, 403);
    const png = await QRCode.toBuffer(partnerLink(basis(), partner.code), {
      type: 'png',
      width: 1024,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    });
    const inline = new URL(request.url).searchParams.get('inline') === '1';
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="primundus-partner-${partner.code}.png"`,
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  } catch (e) {
    console.error('[partner] QR:', fehlerText(e));
    return json({ fehler: 'QR-Code konnte nicht erzeugt werden.' }, 500);
  }
}
