/* Bewerbung annehmen (Registry #219): speichern, Bestätigung in der Sprache des Formulars, Mail ans Team.
 *
 * Erst speichern, dann mailen. Scheitert die Team-Mail, sieht der Bewerber einen Fehler und schickt noch einmal ab;
 * die Kennung aus dem Browser bleibt gleich, verschickt wird dann nur, was noch fehlt. Scheitert nur die
 * Bestätigung, gilt die Bewerbung als angekommen, und die Team-Mail sagt es dazu. */
import { createClient } from '@supabase/supabase-js';
import { lesen, stelleZu } from '@/lib/bewerbung';
import { bestaetigungDe, bestaetigungPl, teamMail } from '@/lib/bewerbung-mails';
import { clientIp, ipHash } from '@/lib/bewertungen';
import { sendEmail } from '@/lib/email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TEAM = 'info@primundus.de';
const MAX_JE_IP = 10; // Mobilfunk und Büros teilen sich Adressen
const MAX_JE_EMAIL = 3;
const antwort = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  const roh = await request.text();
  if (roh.length > 10_000) return antwort(413, { error: 'zu groß' });
  let body: any;
  try { body = JSON.parse(roh); } catch { return antwort(400, { error: 'kein JSON' }); }
  const s = stelleZu(body?.stelle);
  const e = s && lesen(body, s);
  if (!s || !e) return antwort(400, { error: 'Angaben unvollständig' });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error('[bewerbung] SUPABASE_SERVICE_ROLE_KEY fehlt'); return antwort(503, { error: 'nicht konfiguriert' }); }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const seit = new Date(Date.now() - 864e5).toISOString();
  const ip = ipHash(clientIp((n) => request.headers.get(n)), key);
  const zahl = async (spalte: string, wert: string) => {
    const { count, error } = await db.from('bewerbungen').select('id', { count: 'exact', head: true }).eq(spalte, wert).neq('id', e.id).gte('eingang_at', seit);
    if (error) throw new Error(error.message || 'Zählung');
    return count ?? 0;
  };

  let stand: { bestaetigung_at: string | null; team_at: string | null; email: string };
  try {
    if (await zahl('email', e.b.email) >= MAX_JE_EMAIL) return antwort(429, { error: 'schon beworben' });
    if (ip && await zahl('ip_hash', ip) >= MAX_JE_IP) return antwort(403, { error: 'zu viele' });
    const neu = await db.from('bewerbungen').upsert({
      id: e.id, stelle: s.slug, name: e.b.name, telefon: e.b.telefon, email: e.b.email,
      antworten: e.b.antworten.map(([frage, wert]) => ({ frage, wert })), utm: e.utm, ip_hash: ip,
    }, { onConflict: 'id', ignoreDuplicates: true });
    if (neu.error) throw new Error(neu.error.message);
    const { data, error } = await db.from('bewerbungen').select('bestaetigung_at, team_at, email').eq('id', e.id).single();
    if (error) throw new Error(error.message);
    stand = data as typeof stand;
  } catch (x) {
    console.error('[bewerbung] Speichern:', (x as Error).message);
    return antwort(500, { error: 'nicht gespeichert' });
  }
  const erledigt = async (feld: 'bestaetigung_at' | 'team_at') => {
    const { error } = await db.from('bewerbungen').update({ [feld]: new Date().toISOString(), name: e.b.name, telefon: e.b.telefon, email: e.b.email }).eq('id', e.id);
    if (error) console.error(`[bewerbung] ${feld} nicht vermerkt:`, error.message);
  };

  // Tippfehler nach einem Fehlversuch korrigiert ⇒ neue Adresse, also neue Bestätigung.
  let bestaetigt = !!stand.bestaetigung_at && stand.email === e.b.email;
  if (!bestaetigt) {
    bestaetigt = (await sendEmail(e.b.email, s.sprache === 'pl' ? bestaetigungPl(e.b) : bestaetigungDe(e.b), undefined, { skipBcc: true })).success;
    if (bestaetigt) await erledigt('bestaetigung_at');
  }
  if (!stand.team_at) {
    const team = await sendEmail(TEAM, teamMail(s.stelle, e.b, bestaetigt), undefined, { skipBcc: true, replyTo: e.b.email });
    if (!team.success) return antwort(502, { error: 'nicht zugestellt' });
    await erledigt('team_at');
  }
  return antwort(200, { ok: true });
}
