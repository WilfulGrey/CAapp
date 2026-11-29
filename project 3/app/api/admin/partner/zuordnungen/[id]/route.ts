import { PRAEMIE_CENT } from '@/lib/partner-programm';
import { istUuid, pruefeZuordnungAktion } from '@/lib/partner-admin';
import { praemieFreigebbar } from '@/lib/partner-status';
import {
  PAYOUT_SPALTEN,
  REFERRAL_SPALTEN,
  adminAngemeldet,
  anfragenMitStand,
  fehlerText,
  json,
  partnerDb,
  partnerNachId,
  praemieMailSenden,
  type PayoutZeile,
  type ReferralZeile,
} from '@/lib/partner-server';

/**
 * PATCH /api/admin/partner/zuordnungen/[id] — Team-Aktionen je Anfrage (Registry #176):
 * gebucht / vier_wochen (Datum, für Buchungen direkt in mamamia/HP), keine_praemie (Grund, Notiz),
 * ausschluss_aufheben, praemie_freigeben (nur bei Stufe vier_wochen, mit bestätigten Prüfpunkten;
 * Betrag = PRAEMIE_CENT zum Zeitpunkt der Freigabe; danach Mail „Prämie fällig“), praemie_stornieren,
 * ausgezahlt (Datum, Referenz — überweist NICHTS), zuruecksetzen (Daten von Hand löschen), notiz.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!adminAngemeldet(request.headers.get('cookie'))) return json({ fehler: 'Nicht angemeldet.' }, 401);
  if (!istUuid(params?.id)) return json({ fehler: 'Unbekannte Zuordnung.' }, 404);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ fehler: 'Ungültige Anfrage.' }, 400);
  }
  const p = pruefeZuordnungAktion(body);
  if (!p.ok) return json({ fehler: p.fehler }, 400);

  try {
    const db = partnerDb();
    const { data: refRoh, error: refFehler } = await db.from('partner_referrals').select(REFERRAL_SPALTEN).eq('id', params.id).maybeSingle();
    if (refFehler) throw new Error(refFehler.message);
    const referral = refRoh as ReferralZeile | null;
    if (!referral) return json({ fehler: 'Unbekannte Zuordnung.' }, 404);
    // Probe-Anfragen („Link testen“) kennen keine Buchung und keine Prämie — nur eine Notiz.
    if (referral.test && p.e.aktion !== 'notiz') return json({ fehler: 'Probe-Anfrage: keine Buchung, keine Prämie.' }, 409);
    const aktuell = (await anfragenMitStand(referral.partner_id)).find((a) => a.referral.id === referral.id);
    if (!aktuell) return json({ fehler: 'Unbekannte Zuordnung.' }, 404);
    const payout = aktuell.payout;
    const ausgezahlt = payout?.status === 'ausgezahlt';

    const referralSpeichern = async (felder: Record<string, unknown>) => {
      const { error } = await db.from('partner_referrals').update(felder).eq('id', referral.id);
      if (error) throw new Error(error.message);
    };
    let mail: { gesendet: boolean; grund?: string } | null = null;

    switch (p.e.aktion) {
      case 'gebucht':
        await referralSpeichern({ gebucht_manuell_am: p.e.datum });
        break;
      case 'vier_wochen':
        if (!aktuell.stand.gebuchtAm) return json({ fehler: 'Erst „gebucht“ setzen: ohne Buchung keine 4 Wochen.' }, 409);
        await referralSpeichern({ vier_wochen_manuell_am: p.e.datum });
        break;
      case 'keine_praemie':
        if (ausgezahlt) return json({ fehler: 'Schon ausgezahlt.' }, 409);
        if (payout?.status === 'freigegeben') return json({ fehler: 'Erst die freigegebene Prämie stornieren.' }, 409);
        await referralSpeichern({ praemie_moeglich: false, ausschluss_grund: p.e.grund, ...(p.e.notiz ? { notiz: p.e.notiz } : {}) });
        break;
      case 'ausschluss_aufheben':
        await referralSpeichern({ praemie_moeglich: true, ausschluss_grund: null, ...(p.e.notiz ? { notiz: p.e.notiz } : {}) });
        break;
      case 'praemie_freigeben': {
        if (!praemieFreigebbar(aktuell.stand, referral, payout ? { status: payout.status, betrag_cent: payout.betrag_cent } : null)) {
          return json({ fehler: 'Freigabe nur bei „4 Wochen erreicht“, mit möglicher Prämie und ohne aktive Prämie.' }, 409);
        }
        const felder = { status: 'freigegeben', betrag_cent: PRAEMIE_CENT, freigegeben_am: new Date().toISOString(), ausgezahlt_am: null, referenz: null, benachrichtigt_am: null };
        const r = payout
          ? await db.from('partner_payouts').update(felder).eq('id', payout.id).eq('status', 'storniert').select(PAYOUT_SPALTEN).single()
          : await db.from('partner_payouts').insert({ ...felder, referral_id: referral.id, partner_id: referral.partner_id }).select(PAYOUT_SPALTEN).single();
        if (r.error || !r.data) {
          if (r.error?.code === '23505') return json({ fehler: 'Für diese Familie gibt es schon eine Prämie.' }, 409);
          throw new Error(r.error?.message ?? 'Prämie ohne Zeile');
        }
        const neu = r.data as PayoutZeile;
        const partner = await partnerNachId(referral.partner_id);
        if (partner) mail = await praemieMailSenden(partner, referral.kennung, neu.id, neu.betrag_cent);
        console.log(`[admin/partner] Prämie freigegeben referral=${referral.id} betrag=${neu.betrag_cent}`);
        break;
      }
      case 'praemie_stornieren': {
        if (payout?.status !== 'freigegeben') return json({ fehler: 'Nur eine freigegebene, nicht ausgezahlte Prämie lässt sich stornieren.' }, 409);
        const { error } = await db.from('partner_payouts').update({ status: 'storniert', ...(p.e.notiz ? { notiz: p.e.notiz } : {}) }).eq('id', payout.id);
        if (error) throw new Error(error.message);
        break;
      }
      case 'ausgezahlt': {
        if (payout?.status !== 'freigegeben') return json({ fehler: 'Erst die Prämie freigeben.' }, 409);
        const { error } = await db.from('partner_payouts').update({ status: 'ausgezahlt', ausgezahlt_am: p.e.datum, referenz: p.e.referenz }).eq('id', payout.id);
        if (error) throw new Error(error.message);
        break;
      }
      case 'zuruecksetzen':
        await referralSpeichern({ gebucht_manuell_am: null, vier_wochen_manuell_am: null });
        break;
      default:
        await referralSpeichern({ notiz: p.e.notiz });
    }

    const nachher = (await anfragenMitStand(referral.partner_id)).find((a) => a.referral.id === referral.id);
    return json({ ok: true, zuordnung: nachher ?? null, mail });
  } catch (e) {
    console.error('[admin/partner] Zuordnung ändern:', fehlerText(e));
    return json({ fehler: `Speichern fehlgeschlagen: ${fehlerText(e)}` }, 500);
  }
}
