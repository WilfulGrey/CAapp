import { istUuid, pruefePartnerAktion } from '@/lib/partner-admin';
import { PARTNER_SPALTEN, adminAngemeldet, fehlerText, freischalten, json, partnerDb, partnerNachId, type PartnerZeile } from '@/lib/partner-server';

/**
 * PATCH /api/admin/partner/[id] — freischalten (nur bestätigte Adresse; Code + Mail), sperren (Grund, sitzung_version + 1 ⇒
 * alle Sitzungen ungültig), entsperren (mit Code wieder aktiv, sonst wartet), notiz (Registry #176).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!adminAngemeldet(request.headers.get('cookie'))) return json({ fehler: 'Nicht angemeldet.' }, 401);
  if (!istUuid(params?.id)) return json({ fehler: 'Unbekannter Partner.' }, 404);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ fehler: 'Ungültige Anfrage.' }, 400);
  }
  const p = pruefePartnerAktion(body);
  if (!p.ok) return json({ fehler: p.fehler }, 400);

  try {
    const partner = await partnerNachId(params.id);
    if (!partner) return json({ fehler: 'Unbekannter Partner.' }, 404);
    const db = partnerDb();
    const speichern = async (felder: Record<string, unknown>) => {
      const { data, error } = await db.from('partners').update(felder).eq('id', partner.id).select(PARTNER_SPALTEN).single();
      if (error || !data) throw new Error(error?.message ?? 'Update ohne Zeile');
      return data as PartnerZeile;
    };

    switch (p.e.aktion) {
      case 'freischalten': {
        if (partner.status !== 'wartet') return json({ fehler: `Freischalten geht nur bei „wartet“ (jetzt: ${partner.status}).` }, 409);
        // Erst nach dem Double-Opt-in: sonst gehört der Zustimmungsnachweis womöglich nicht dem Inhaber der Adresse.
        if (!partner.email_bestaetigt_am) return json({ fehler: 'Die E-Mail-Adresse ist noch nicht bestätigt. Freischalten erst nach der Bestätigung.' }, 409);
        const r = await freischalten(partner);
        console.log(`[admin/partner] freigeschaltet ${partner.id} code=${r.partner.code}`);
        return json({ ok: true, partner: r.partner, mail: r.mail });
      }
      case 'sperren': {
        const neu = await speichern({ status: 'gesperrt', gesperrt_am: new Date().toISOString(), sperr_grund: p.e.grund, sitzung_version: partner.sitzung_version + 1 });
        console.log(`[admin/partner] gesperrt ${partner.id}`);
        return json({ ok: true, partner: neu });
      }
      case 'entsperren': {
        if (partner.status !== 'gesperrt') return json({ fehler: 'Der Partner ist nicht gesperrt.' }, 409);
        const neu = await speichern({ status: partner.code ? 'aktiv' : 'wartet', gesperrt_am: null, sperr_grund: null });
        return json({ ok: true, partner: neu });
      }
      default: {
        const neu = await speichern({ notiz: p.e.notiz });
        return json({ ok: true, partner: neu });
      }
    }
  } catch (e) {
    console.error('[admin/partner] Aktion:', fehlerText(e));
    return json({ fehler: `Speichern fehlgeschlagen: ${fehlerText(e)}` }, 500);
  }
}
