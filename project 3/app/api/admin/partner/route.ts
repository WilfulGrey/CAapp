import { PRAEMIE_CENT } from '@/lib/partner-programm';
import { praemieFreigebbar } from '@/lib/partner-status';
import { PARTNER_SPALTEN, adminAngemeldet, anfragenMitStand, fehlerText, json, klicksVon, modus, partnerDb, type PartnerZeile } from '@/lib/partner-server';

/**
 * GET /api/admin/partner — Partnerliste mit Status, Zählern und offenen Freigaben (Registry #176).
 * Schutz: middleware.ts (Admin-Cookie für /api/admin) und hier noch einmal, ohne Ersatzpasswort.
 * Service-Key: die Tabellen haben RLS ohne Policies.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!adminAngemeldet(request.headers.get('cookie'))) return json({ fehler: 'Nicht angemeldet.' }, 401);
  try {
    const { data, error } = await partnerDb().from('partners').select(PARTNER_SPALTEN).order('erstellt_am', { ascending: false }).limit(1000);
    if (error) throw new Error(error.message);
    const [anfragen, klicks] = await Promise.all([anfragenMitStand(null), klicksVon(null)]);
    const partner = ((data ?? []) as PartnerZeile[]).map((p) => {
      const eigene = anfragen.filter((a) => a.referral.partner_id === p.id);
      const k = klicks.filter((x) => x.partner_id === p.id);
      return {
        ...p,
        zaehler: {
          klicks: k.filter((x) => !x.test).length,
          testKlicks: k.filter((x) => x.test).length,
          anfragen: eigene.length,
          mitPraemie: eigene.filter((a) => a.referral.praemie_moeglich).length,
          gebucht: eigene.filter((a) => ['gebucht', 'vier_wochen', 'praemie_faellig', 'ausgezahlt'].includes(a.stand.stufe)).length,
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
