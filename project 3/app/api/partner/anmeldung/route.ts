import { BEDINGUNGEN_URL } from '@/lib/partner-programm';
import { anmeldungVerwerfen, pruefeAnmeldung, zustimmungsNachweis } from '@/lib/partner-sitzung';
import { UI } from '@/lib/partner-texte';
import {
  PARTNER_SPALTEN,
  absenderErlaubt,
  anmeldelinkSenden,
  aufraeumen,
  fehlerText,
  herkunftOk,
  json,
  modus,
  neueAnmeldungenMoeglich,
  nichtGefunden,
  partnerDb,
  partnerNachEmail,
  sitzungMoeglich,
  turnstilePruefen,
  type PartnerZeile,
} from '@/lib/partner-server';

/**
 * POST /api/partner/anmeldung — „Partner werden“ (Registry #176).
 *
 * Pflicht ist EIN Häkchen „Ich akzeptiere die Teilnahmebedingungen“ (`bedingungen: true`); die
 * ausgeschlossenen Gruppen stehen nur in den Bedingungen (Martin 30.11.). Der Nachweis in
 * partners.zustimmung hält Version der Bedingungen, den Satz und den Zeitpunkt (zustimmungsNachweis).
 *
 * Neue Adresse: Zeile `wartet` mit Zustimmungsnachweis und ein Anmeldelink (Double-Opt-in), OHNE
 * Namen in der Anrede. Die Team-Mail „Neue Partner-Anmeldung“ geht erst, wenn die Adresse bestätigt
 * ist (/api/partner/anmelden). Bekannte Adresse: nur ein Anmeldelink (gesperrt: nichts). Die Antwort
 * ist in allen Fällen gleich — niemand kann abfragen, wer angemeldet ist.
 *
 * Schutz (die Mails laufen über dasselbe SMTP-Konto wie die Kundenmails): Origin, Honigtopf,
 * Mindest-Ausfüllzeit ab einem vom Server signierten Stempel, höchstens ANMELDUNGEN_JE_STUNDE_IP je
 * Absender (gehashte IP, nur Arbeitsspeicher), höchstens NEUE_ANMELDUNGEN_JE_STUNDE neue Zeilen
 * insgesamt, höchstens 5 Links je Stunde und Adresse, optional Turnstile. Unbestätigte Anmeldungen
 * werden nach 7 Tagen gelöscht (aufraeumen). Keine IP-Speicherung.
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
  const verwerfen = body && typeof body === 'object' ? anmeldungVerwerfen(body, Date.now(), process.env.PARTNER_SESSION_SECRET) : 'ohne_zeit';
  if (verwerfen) {
    console.log(`[partner] Anmeldung verworfen (${verwerfen})`);
    return json(OK);
  }
  const pruefung = pruefeAnmeldung(body);
  if (!pruefung.ok) return json({ fehler: 'Bitte die markierten Felder prüfen.', felder: pruefung.fehler }, 400);
  const { name, email, art } = pruefung.daten;

  if (!absenderErlaubt(request, 'anmeldung')) {
    console.warn('[partner] Anmeldung: Grenze je Absender erreicht');
    return json({ fehler: UI.nichtMoeglich }, 429);
  }
  const turnstile = await turnstilePruefen(request, body.turnstile_token);
  if (turnstile === 'ohne_geheimnis') {
    console.error('[partner] PARTNER_TURNSTILE_SITE_KEY gesetzt, aber TURNSTILE_SECRET_KEY fehlt: Anmeldung zu');
    return json({ fehler: UI.nichtMoeglich }, 503);
  }
  if (turnstile === 'abgelehnt') return json({ fehler: UI.sicherheitspruefung }, 400);

  try {
    await aufraeumen();
    const vorhanden = await partnerNachEmail(email);
    if (vorhanden) {
      if (vorhanden.status === 'gesperrt') return json(OK);
      return antwort(await anmeldelinkSenden(vorhanden, 'login'));
    }
    if (!(await neueAnmeldungenMoeglich())) {
      console.error('[partner] Anmeldung: Gesamtgrenze neuer Anmeldungen je Stunde erreicht');
      return json({ fehler: UI.nichtMoeglich }, 503);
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
    return antwort(await anmeldelinkSenden(neu, 'anmeldung'));
  } catch (e) {
    console.error('[partner] Anmeldung:', fehlerText(e));
    return json({ fehler: UI.fehlerAllgemein }, 500);
  }
}
