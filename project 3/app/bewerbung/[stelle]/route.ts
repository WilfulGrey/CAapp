/* Bewerbungsformular aus den Facebook-Anzeigen: /bewerbung/vertriebspartner (DE), /bewerbung/obsluga-agencji (PL). */
import { stelleZu } from '@/lib/bewerbung';
import { bewerbungHtml } from '@/lib/bewerbung-seite';

export const dynamic = 'force-dynamic';

export function GET(_: Request, { params }: { params: { stelle: string } }) {
  const s = stelleZu(params.stelle);
  if (!s) return new Response('Nicht gefunden', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(bewerbungHtml(s), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
}
