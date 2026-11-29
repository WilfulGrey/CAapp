import { istUuid } from '@/lib/partner-admin';
import { praemieFreigebbar } from '@/lib/partner-status';
import { adminAngemeldet, anfragenMitStand, fehlerText, json, partnerDb, partnerNachId } from '@/lib/partner-server';

/**
 * GET /api/admin/partner/[id]/zuordnungen — Anfragen des Partners mit interner Stufe, betreuten
 * Tagen, Quellen der Signale, Prämie, Link zum Lead und zu weiteren Leads derselben Adresse im Admin
 * (Registry #176). Probe-Anfragen stehen dabei (test = true, ohne Lead). Nur Team.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: { id: string } }) {
  if (!adminAngemeldet(request.headers.get('cookie'))) return json({ fehler: 'Nicht angemeldet.' }, 401);
  if (!istUuid(params?.id)) return json({ fehler: 'Unbekannter Partner.' }, 404);
  try {
    const partner = await partnerNachId(params.id);
    if (!partner) return json({ fehler: 'Unbekannter Partner.' }, 404);
    const anfragen = await anfragenMitStand(partner.id);
    const leadIds = anfragen.map((a) => a.referral.lead_id).filter((x): x is string => !!x);
    const leads: Array<{ id: string; email: string | null; vorname: string | null; nachname: string | null; status: string | null }> = [];
    for (let i = 0; i < leadIds.length; i += 150) {
      const { data, error } = await partnerDb().from('leads').select('id, email, vorname, nachname, status').in('id', leadIds.slice(i, i + 150));
      if (error) throw new Error(error.message);
      leads.push(...((data ?? []) as typeof leads));
    }
    return json({
      partner: { id: partner.id, code: partner.code, name: partner.name, status: partner.status },
      zuordnungen: anfragen.map((a) => {
        const lead = leads.find((l) => l.id === a.referral.lead_id) ?? null;
        return {
          ...a.referral,
          lead: lead ? { ...lead, adminUrl: `/admin/leads/${lead.id}` } : null,
          // Weitere Leads derselben Adresse, deren Jobs/Annahmen mitzählen (Familie bucht über neuen Lead)
          weitereLeads: a.weitereLeadIds.map((id) => ({ id, adminUrl: `/admin/leads/${id}` })),
          stand: a.stand,
          payout: a.payout,
          freigebbar: praemieFreigebbar(a.stand, a.referral, a.payout ? { status: a.payout.status, betrag_cent: a.payout.betrag_cent } : null),
        };
      }),
    });
  } catch (e) {
    console.error('[admin/partner] Zuordnungen:', fehlerText(e));
    return json({ fehler: `Zuordnungen konnten nicht geladen werden: ${fehlerText(e)}` }, 500);
  }
}
