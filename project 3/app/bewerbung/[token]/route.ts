/* Fragebogen für Bewerber (Registry #226). Der Link aus der Mail ist der Zugang: nie cachen, nie indexieren, nie weiterreichen. */
import { fehlerText, htmlAntwort, supabaseDienst } from '@/lib/bewertungen-server';
import { belegteTermine, FRAGEBOGEN_STELLE, freieTermine, saubereAntworten } from '@/lib/fragebogen';
import { fertigSeite, fragebogenSeite, unbekanntSeite } from '@/lib/fragebogen-seite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export async function GET(_: Request, { params }: { params: { token: string } }) {
  if (!UUID.test(params.token)) return htmlAntwort(unbekanntSeite(), 404);
  try {
    const db = supabaseDienst();
    const { data, error } = await db.from('bewerbungen').select('name, fragebogen, fragebogen_at, termin').eq('fragebogen_token', params.token).eq('stelle', FRAGEBOGEN_STELLE).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return htmlAntwort(unbekanntSeite(), 404);
    if (data.fragebogen_at) return htmlAntwort(fertigSeite(data.name, data.termin));
    return htmlAntwort(fragebogenSeite(data.name, saubereAntworten(data.fragebogen), freieTermine(new Date(), await belegteTermine(db))));
  } catch (e) {
    console.error('[fragebogen] Seite:', fehlerText(e));
    return htmlAntwort('Die Seite lädt gerade nicht. Bitte versuch es in ein paar Minuten noch einmal.', 500);
  }
}
