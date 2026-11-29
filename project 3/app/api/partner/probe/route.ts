import { normCode } from '@/lib/partner-code';
import { fehlerText, herkunftOk, json, modus, nichtGefunden, partnerAusSitzung, probeAnlegen, sitzungMoeglich } from '@/lib/partner-server';

/**
 * POST /api/partner/probe — Probe-Anfrage aus dem Testmodus des Rechners (Registry #176).
 *
 * Der Partner hat „Link testen“ geklickt, den Rechner ausgefüllt und abgesendet. Statt
 * /api/angebot-anfordern ruft der Rechner diese Route: Sie legt NUR eine Zeile in partner_referrals
 * an (test = true, kein Lead, keine Prämie), die in der Liste des Partners als „Test-Anfrage“ mit
 * Kennung erscheint. Kein Lead, keine Kunden- oder Team-Mail; die Eingaben des Formulars (Name,
 * E-Mail, Telefon) schickt der Rechner gar nicht erst mit.
 *
 * Nur mit gültiger Sitzung eines aktiven Partners, dessen Code gleich dem Code im Body ist, und von
 * der eigenen Seite (Origin). Höchstens PROBE_JE_TAG je Partner und Tag (429).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (modus() === 'aus') return nichtGefunden();
  if (!herkunftOk(request)) return json({ fehler: 'Ungültige Herkunft.' }, 403);
  if (!sitzungMoeglich()) return json({ fehler: 'Nicht möglich.' }, 503);
  let body: { code?: unknown };
  try {
    body = (await request.json()) as { code?: unknown };
  } catch {
    return json({ fehler: 'Ungültige Anfrage.' }, 400);
  }
  const code = normCode(body?.code);
  try {
    const partner = await partnerAusSitzung(request.headers.get('cookie'));
    if (!partner || partner.status !== 'aktiv' || !partner.code) return json({ fehler: 'Nicht angemeldet.' }, 401);
    if (!code || code !== partner.code) return json({ fehler: 'Code passt nicht zur Sitzung.' }, 403);
    const r = await probeAnlegen(partner);
    if ('limit' in r) return json({ fehler: 'limit' }, 429);
    console.log(`[partner] Probe-Anfrage ${r.referral.kennung} von Partner ${partner.id}`);
    return json({ ok: true, kennung: r.referral.kennung, mail: r.mail });
  } catch (e) {
    console.error('[partner] Probe-Anfrage:', fehlerText(e));
    return json({ fehler: 'Probe-Anfrage fehlgeschlagen.' }, 500);
  }
}
