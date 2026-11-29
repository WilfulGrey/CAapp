import { BEDINGUNGEN_URL, TEAM_POSTFACH } from '@/lib/partner-programm';
import { anmeldungVerwerfen, pruefeAnmeldung, zustimmungsNachweis } from '@/lib/partner-sitzung';
import { teamAnmeldungMail } from '@/lib/partner-mails';
import { ARTEN, UI } from '@/lib/partner-texte';
import {
  PARTNER_SPALTEN,
  anmeldelinkSenden,
  basis,
  fehlerText,
  herkunftOk,
  json,
  modus,
  nichtGefunden,
  partnerDb,
  partnerNachEmail,
  sendePartnerMail,
  sitzungMoeglich,
  type PartnerZeile,
} from '@/lib/partner-server';

/**
 * POST /api/partner/anmeldung — „Partner werden“ (Registry #176).
 *
 * Neue Adresse: Zeile `wartet` mit Zustimmungsnachweis, Anmeldelink (Double-Opt-in) und Team-Mail
 * „Neue Partner-Anmeldung“. Bekannte Adresse: nur ein Anmeldelink (gesperrt: nichts). Die Antwort ist
 * in allen Fällen gleich — niemand kann abfragen, wer angemeldet ist. Schutz: Origin, Honigtopf,
 * Mindest-Ausfüllzeit, höchstens 5 Links je Stunde und Adresse. Keine IP-Speicherung.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const OK = { ok: true };

/** Nur im Modus test: warum keine Mail ging (z. B. PARTNER_MAILS_TEST_AN fehlt), sichtbar statt still. */
function antwort(mail: { gesendet: boolean; grund?: string } | null) {
  if (modus() === 'test' && mail && !mail.gesendet && mail.grund !== 'limit') return json({ ...OK, testHinweis: mail.grund });
  return json(OK);
}

export async function POST(request: Request) {
  if (modus() === 'aus') return nichtGefunden();
  if (!herkunftOk(request)) return json({ fehler: 'Ungültige Herkunft.' }, 403);
  if (!sitzungMoeglich() || (modus() === 'live' && !BEDINGUNGEN_URL)) return json({ fehler: UI.nichtMoeglich }, 503);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ fehler: 'Ungültige Anfrage.' }, 400);
  }
  const verwerfen = body && typeof body === 'object' ? anmeldungVerwerfen(body, Date.now()) : 'ohne_zeit';
  if (verwerfen) {
    console.log(`[partner] Anmeldung verworfen (${verwerfen})`);
    return json(OK);
  }
  const pruefung = pruefeAnmeldung(body);
  if (!pruefung.ok) return json({ fehler: 'Bitte die markierten Felder prüfen.', felder: pruefung.fehler }, 400);
  const { name, email, art } = pruefung.daten;

  try {
    const vorhanden = await partnerNachEmail(email);
    if (vorhanden) {
      if (vorhanden.status === 'gesperrt') return json(OK);
      return antwort(await anmeldelinkSenden(vorhanden, 'login'));
    }

    const jetzt = new Date();
    const { data, error } = await partnerDb()
      .from('partners')
      .insert({ name, email, art, zustimmung: zustimmungsNachweis(jetzt) })
      .select(PARTNER_SPALTEN)
      .single();
    if (error?.code === '23505') {
      // Gleichzeitig angemeldet: wie eine bekannte Adresse behandeln.
      const p = await partnerNachEmail(email);
      return p && p.status !== 'gesperrt' ? antwort(await anmeldelinkSenden(p, 'login')) : json(OK);
    }
    if (error || !data) throw new Error(error?.message ?? 'Insert ohne Zeile');
    const neu = data as PartnerZeile;
    console.log(`[partner] neue Anmeldung ${neu.id} (${art})`);

    const mail = await anmeldelinkSenden(neu, 'anmeldung');
    const artLabel = ARTEN.find((a) => a.wert === art)?.label ?? art;
    const team = await sendePartnerMail(
      TEAM_POSTFACH,
      teamAnmeldungMail({
        name,
        email,
        art: artLabel,
        erstelltAm: jetzt.toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }),
        adminUrl: `${basis()}/admin/partner`,
      }),
    );
    if (!team.gesendet) console.error(`[partner] Team-Mail Anmeldung ${neu.id} nicht gesendet: ${team.grund}`);
    return antwort(mail);
  } catch (e) {
    console.error('[partner] Anmeldung:', fehlerText(e));
    return json({ fehler: UI.fehlerAllgemein }, 500);
  }
}
