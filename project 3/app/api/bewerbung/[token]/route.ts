/* Fragebogen speichern (Registry #226): nach jeder Frage den Stand, am Ende Termin und Abschluss.
 * Nach dem Abschluss ändert nichts mehr etwas. Die Mail ans Team schickt der nächste Lauf von /api/cron/meta-leads. */
import { NextResponse } from 'next/server';
import { fehlerText, supabaseDienst } from '@/lib/bewertungen-server';
import { belegteTermine, FRAGEBOGEN_STELLE, freieTermine, KEIN_TERMIN, saubereAntworten, terminGueltig } from '@/lib/fragebogen';
import { dankeHtml, termineHtml } from '@/lib/fragebogen-seite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const json = (status: number, body: unknown) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request, { params }: { params: { token: string } }) {
  if (!UUID.test(params.token)) return json(404, { error: 'unbekannt' });
  const roh = await request.text();
  if (roh.length > 60_000) return json(413, { error: 'zu groß' });
  let body: { antworten?: unknown; termin?: unknown; fertig?: unknown } | null;
  try { body = JSON.parse(roh); } catch { return json(400, { error: 'kein JSON' }); }
  const jetzt = new Date();
  const fertig = body?.fertig === true;
  const termin = typeof body?.termin === 'string' && body.termin !== KEIN_TERMIN ? body.termin : null;
  if (fertig && typeof body?.termin !== 'string') return json(400, { error: 'Termin fehlt' });
  try {
    const db = supabaseDienst();
    const vergeben = async () => json(409, { error: 'Termin vergeben', termine: termineHtml(freieTermine(jetzt, await belegteTermine(db)), String(saubereAntworten(body?.antworten).erreichbar ?? '')) });
    if (fertig && termin && !terminGueltig(termin, jetzt)) return await vergeben();
    const { data, error } = await db.from('bewerbungen')
      .update({ fragebogen: saubereAntworten(body?.antworten), ...(fertig ? { termin, fragebogen_at: jetzt.toISOString() } : {}) })
      .eq('fragebogen_token', params.token).eq('stelle', FRAGEBOGEN_STELLE).is('fragebogen_at', null).select('name');
    if (error?.code === '23505') return await vergeben();
    if (error) throw new Error(error.message);
    if (data?.length) return json(200, fertig ? { ok: true, html: dankeHtml(data[0].name, termin) } : { ok: true });
    // Schon abgeschlossen (z. B. zweimal getippt): denselben Dank zeigen statt eines Fehlers.
    const da = await db.from('bewerbungen').select('name, termin').eq('fragebogen_token', params.token).not('fragebogen_at', 'is', null).maybeSingle();
    if (da.error) throw new Error(da.error.message);
    return da.data ? json(200, { ok: true, html: dankeHtml(da.data.name, da.data.termin) }) : json(404, { error: 'unbekannt' });
  } catch (e) {
    console.error('[fragebogen] Speichern:', fehlerText(e));
    return json(500, { error: 'nicht gespeichert' });
  }
}
