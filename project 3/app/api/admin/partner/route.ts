import { PRAEMIE_CENT } from '@/lib/partner-programm';
import { praemieFreigebbar } from '@/lib/partner-status';
import { PARTNER_SPALTEN, adminAngemeldet, alleSeiten, anfragenMitStand, fehlerText, json, klickZahlen, modus, partnerDb, type PartnerZeile } from '@/lib/partner-server';

/**
 * GET /api/admin/partner — Partnerliste mit Status, Zählern und offenen Freigaben (Registry #176).
 * Schutz: middleware.ts (Admin-Cookie für /api/admin) und hier noch einmal, ohne Ersatzpasswort.
 * Service-Key: die Tabellen haben RLS ohne Policies. Klicks per Zählabfrage (nicht Zeilen laden),
 * Probe-Anfragen zählen nirgends mit.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!adminAngemeldet(request.headers.get('cookie'))) return json({ fehler: 'Nicht angemeldet.' }, 401);
  try {
    const db = partnerDb();
    const liste = await alleSeiten<PartnerZeile>((von, bis) => db.from('partners').select(PARTNER_SPALTEN).order('erstellt_am', { ascending: false }).order('id').range(von, bis));
    const anfragen = await anfragenMitStand(null);
    const klicks = new Map<string, { klicks: number; testKlicks: number }>();
    for (let i = 0; i < liste.length; i += 10) {
      const teil = liste.slice(i, i + 10);
      const zahlen = await Promise.all(teil.map((p) => klickZahlen(p.id)));
      teil.forEach((p, j) => klicks.set(p.id, zahlen[j]));
    }
    const partner = liste.map((p) => {
      const alle = anfragen.filter((a) => a.referral.partner_id === p.id);
      const eigene = alle.filter((a) => !a.referral.test);
      const k = klicks.get(p.id) ?? { klicks: 0, testKlicks: 0 };
      return {
        ...p,
        zaehler: {
          klicks: k.klicks,
          testKlicks: k.testKlicks,
          anfragen: eigene.length,
          testAnfragen: alle.length - eigene.length,
          mitPraemie: eigene.filter((a) => a.referral.praemie_moeglich).length,
          gebucht: eigene.filter((a) => ['gebucht', 'vier_wochen', 'praemie_faellig', 'ausgezahlt'].includes(a.stand.stufe)).length,
          datumFehlt: eigene.filter((a) => a.stand.buchungsdatumFehlt).length,
          offeneFreigaben: eigene.filter((a) => praemieFreigebbar(a.stand, a.referral, a.payout ? { status: a.payout.status, betrag_cent: a.payout.betrag_cent } : null)).length,
          faellig: eigene.filter((a) => a.payout?.status === 'freigegeben').length,
          ausgezahltCent: eigene.filter((a) => a.payout?.status === 'ausgezahlt').reduce((s, a) => s + (a.payout?.betrag_cent ?? 0), 0),
        },
      };
    });
    return json({ modus: modus(), praemieCent: PRAEMIE_CENT, partner });
  } catch (e) {
    console.error('[admin/partner] Liste:', fehlerText(e));
    return json({ fehler: `Partner konnten nicht geladen werden: ${fehlerText(e)}` }, 500);
  }
}
