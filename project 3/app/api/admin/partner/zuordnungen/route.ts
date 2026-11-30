import { pruefeHandZuordnung } from '@/lib/partner-admin';
import { ilikeExakt } from '@/lib/partner-sitzung';
import { adminAngemeldet, fehlerText, json, partnerDb, partnerNachCode, zuordnenVonHand } from '@/lib/partner-server';

/**
 * POST /api/admin/partner/zuordnungen — Anfrage von Hand zuordnen (Bedingungen 11.1 b / 11.2: Code
 * am Telefon, per WhatsApp oder Mail genannt). Lead über ID oder E-Mail (neueste Anfrage), gleiche
 * Neu-Prüfung wie beim Link, quelle = team, Fristbeginn = Anlage der Anfrage (Registry #176).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type LeadZeile = { id: string; email: string; created_at: string };

export async function POST(request: Request) {
  if (!adminAngemeldet(request.headers.get('cookie'))) return json({ fehler: 'Nicht angemeldet.' }, 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ fehler: 'Ungültige Anfrage.' }, 400);
  }
  const p = pruefeHandZuordnung(body);
  if (!p.ok) return json({ fehler: p.fehler }, 400);

  try {
    const db = partnerDb();
    let lead: LeadZeile | null = null;
    if ('id' in p.e.lead) {
      const { data, error } = await db.from('leads').select('id, email, created_at').eq('id', p.e.lead.id).maybeSingle();
      if (error) throw new Error(error.message);
      lead = (data as LeadZeile | null) ?? null;
    } else {
      const email = p.e.lead.email;
      const { data, error } = await db.from('leads').select('id, email, created_at').ilike('email', ilikeExakt(email)).order('created_at', { ascending: false }).limit(20);
      if (error) throw new Error(error.message);
      lead = ((data ?? []) as LeadZeile[]).filter((l) => l.email?.toLowerCase() === email).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0] ?? null;
    }
    if (!lead) return json({ fehler: 'Keine Anfrage gefunden.' }, 404);

    const partner = await partnerNachCode(p.e.code);
    if (!partner || partner.status !== 'aktiv') return json({ fehler: 'Kein aktiver Partner mit diesem Code.' }, 404);

    const r = await zuordnenVonHand({ lead, partner, gespraechAm: p.e.gespraechAm, angefragtAm: new Date(lead.created_at), notiz: p.e.notiz });
    if ('vorhanden' in r) return json({ fehler: `Diese Anfrage ist schon zugeordnet (${r.vorhanden.kennung}). Es gilt der erste Partner.`, zuordnung: r.vorhanden }, 409);
    console.log(`[admin/partner] von Hand zugeordnet lead=${lead.id} kennung=${r.neu.kennung}`);
    return json({ ok: true, zuordnung: r.neu });
  } catch (e) {
    console.error('[admin/partner] Zuordnung von Hand:', fehlerText(e));
    return json({ fehler: `Zuordnen fehlgeschlagen: ${fehlerText(e)}` }, 500);
  }
}
