import { TEAM_POSTFACH } from '@/lib/partner-programm';
import { teamAnmeldungMail } from '@/lib/partner-mails';
import { ANMELDE_SEITE, ARTEN, UI } from '@/lib/partner-texte';
import { anmeldeKnopfSeite, hinweisSeite, htmlSeite, SEITEN_HEADER } from '@/lib/partner-seiten';
import { SITZUNG_MAX_ALTER_S, istTokenFormat, sitzungsCookie, sitzungsWert, tokenHash } from '@/lib/partner-sitzung';
import { basis, fehlerText, herkunftOk, istProduktion, modus, partnerDb, partnerNachId, sendePartnerMail, sitzungMoeglich } from '@/lib/partner-server';

/**
 * Anmeldelink aus der Mail (Registry #176).
 *   GET  ?token=…  zeigt EINE Seite mit dem Knopf „Jetzt anmelden“ und ändert nichts — Mail-Scanner
 *                  (Outlook SafeLinks …) öffnen Links von selbst und verbrauchen ihn so nicht.
 *   POST token=…   löst den Token ein (einmal, 30 Minuten), bestätigt beim ersten Mal die Adresse
 *                  (Double-Opt-in) und schickt DANN erst die Team-Mail „Neue Partner-Anmeldung“
 *                  (sonst flutete jede Anmeldung mit fremder Adresse das Team-Postfach), setzt das
 *                  Cookie pm_partner und leitet mit 303 auf /partner.
 * Die Seite hat kein GTM und lädt nichts von außen (der Token steht in ihrer Adresse).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const UNGUELTIG = () => htmlSeite(hinweisSeite(ANMELDE_SEITE.ungueltigTitel, ANMELDE_SEITE.ungueltigText), 410);
const FEHLER = () => htmlSeite(hinweisSeite(ANMELDE_SEITE.fehlerTitel, UI.fehlerAllgemein), 500);
const AUS = () => htmlSeite(hinweisSeite(ANMELDE_SEITE.fehlerTitel, 'Nicht gefunden.', false), 404);

interface TokenZeile {
  id: string;
  partner_id: string;
  gueltig_bis: string;
  verwendet_am: string | null;
}

async function ladeToken(token: string): Promise<TokenZeile | null> {
  const { data, error } = await partnerDb()
    .from('partner_login_tokens')
    .select('id, partner_id, gueltig_bis, verwendet_am')
    .eq('token_hash', tokenHash(token))
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as TokenZeile | null) ?? null;
}

const nochGueltig = (t: TokenZeile | null): t is TokenZeile => !!t && !t.verwendet_am && new Date(t.gueltig_bis).getTime() > Date.now();

export async function GET(request: Request) {
  if (modus() === 'aus') return AUS();
  const token = new URL(request.url).searchParams.get('token');
  if (!istTokenFormat(token)) return UNGUELTIG();
  try {
    if (!nochGueltig(await ladeToken(token))) return UNGUELTIG();
    return htmlSeite(anmeldeKnopfSeite(token));
  } catch (e) {
    console.error('[partner] Anmeldeseite:', fehlerText(e));
    return FEHLER();
  }
}

export async function POST(request: Request) {
  if (modus() === 'aus') return AUS();
  if (!herkunftOk(request)) return htmlSeite(hinweisSeite(ANMELDE_SEITE.fehlerTitel, 'Ungültige Herkunft der Anfrage.'), 403);
  if (!sitzungMoeglich()) return htmlSeite(hinweisSeite(ANMELDE_SEITE.fehlerTitel, UI.nichtMoeglich), 503);

  let token: string | null = null;
  try {
    token = new URLSearchParams(await request.text()).get('token');
  } catch {
    token = null;
  }
  if (!istTokenFormat(token)) return UNGUELTIG();

  try {
    const db = partnerDb();
    const zeile = await ladeToken(token);
    if (!nochGueltig(zeile)) return UNGUELTIG();
    // Nur einmal einlösbar, auch bei zwei Klicks gleichzeitig.
    const { data: verbraucht, error } = await db
      .from('partner_login_tokens')
      .update({ verwendet_am: new Date().toISOString() })
      .eq('id', zeile.id)
      .is('verwendet_am', null)
      .select('id');
    if (error) throw new Error(error.message);
    if (!verbraucht || verbraucht.length === 0) return UNGUELTIG();

    const partner = await partnerNachId(zeile.partner_id);
    if (!partner) return UNGUELTIG();
    if (partner.status === 'gesperrt') return htmlSeite(hinweisSeite(ANMELDE_SEITE.gesperrtTitel, ANMELDE_SEITE.gesperrtText, false), 403);
    if (!partner.email_bestaetigt_am) {
      const jetzt = new Date();
      // Nur die erste Bestätigung (is null): zwei Klicks gleichzeitig schicken die Team-Mail einmal.
      const { data: bestaetigt, error: be } = await db
        .from('partners')
        .update({ email_bestaetigt_am: jetzt.toISOString() })
        .eq('id', partner.id)
        .is('email_bestaetigt_am', null)
        .select('id');
      if (be) throw new Error(be.message);
      if (bestaetigt && bestaetigt.length > 0 && partner.status === 'wartet') {
        // Best-effort: ein Mailfehler hält die Anmeldung nicht auf (der Partner steht im Admin).
        try {
          const team = await sendePartnerMail(
            TEAM_POSTFACH,
            teamAnmeldungMail({
              name: partner.name,
              email: partner.email,
              art: ARTEN.find((a) => a.wert === partner.art)?.label ?? partner.art,
              erstelltAm: new Date(partner.erstellt_am).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }),
              adminUrl: `${basis()}/admin/partner`,
            }),
          );
          if (!team.gesendet) console.error(`[partner] Team-Mail Anmeldung ${partner.id} nicht gesendet: ${team.grund}`);
        } catch (e) {
          console.error(`[partner] Team-Mail Anmeldung ${partner.id} fehlgeschlagen:`, fehlerText(e));
        }
      }
    }

    const wert = sitzungsWert(
      { partnerId: partner.id, version: partner.sitzung_version, ablauf: Date.now() + SITZUNG_MAX_ALTER_S * 1000 },
      process.env.PARTNER_SESSION_SECRET,
    );
    console.log(`[partner] angemeldet ${partner.id}`);
    return new Response(null, {
      status: 303,
      headers: { ...SEITEN_HEADER, Location: '/partner', 'Set-Cookie': sitzungsCookie(wert, istProduktion()) },
    });
  } catch (e) {
    console.error('[partner] Anmelden:', fehlerText(e));
    return FEHLER();
  }
}
