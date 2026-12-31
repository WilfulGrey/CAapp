import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { findOrCreateLead, leadMitPortal, logEvent } from '@/lib/lead-management';
import { bestaetigungPruefen } from '@/lib/rechner-bestaetigung-server';
import { CODE_MINUTEN, MAIL_MARKE } from '@/lib/rechner-bestaetigung';
import { LINK_STUNDEN } from '@/lib/wieder-oeffnen';
import { Kalkulation } from '@/lib/calculation';
import {
  sendEmail,
  getTeamNotificationTemplate,
  getAngebotsEmailTemplate,
  getRechnerBestaetigungTemplate,
} from '@/lib/email';
import { holeBewertungsStand } from '@/lib/bewertungen-stand';
import { testphaseUmleitung } from '@/lib/portal-schutz';
import { generateToken, getTokenExpiry, parseCustomerName } from '@/lib/calculation';
import { scheduleEmail, flushScheduledEmails } from '@/lib/lead-mails';
import { quelleBereinigen } from '@/lib/lead-quelle';
import { FB_TOKEN_MUSTER } from '@/lib/fb-kontakt';
import { KONTAKT_ARME, TEST_ARME } from '@/lib/rechner-los';
import { metaKlickFuerLead } from '@/lib/meta-klick';
import { alarmErlaubt, verloreneAnfrageMail } from '@/lib/lead-alarm';

function getSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const key = (serviceKey && serviceKey.length > 10 ? serviceKey : null)
    || (anonKey && anonKey.length > 10 ? anonKey : null);

  if (!url || !key) {
    throw new Error('Missing Supabase configuration');
  }

  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const supabase = getSupabaseClient();

// Registry #190: Versandstempel des Alarms „Anfrage nicht gespeichert“ (je Prozess, höchstens 10 je Stunde).
const leadAlarmStempel: number[] = [];

/** Mail ans Team mit den Kontaktdaten, wenn der Lead nicht angelegt werden konnte. Läuft über Render-SMTP, nie über die DB. */
/* Registry #207: Schlüssel für den Link der Bestätigungsmail. Ist der Schlüssel des Leads abgelaufen (oder fehlt),
   bekommt der Lead einen neuen — wie bei „Neuen Link senden“: der alte war ohnehin tot, der neue steht nur in der
   Mail an den Kunden, und der Spiegel in Mamamia zieht nach (Gotcha #10). Ein gültiger Schlüssel bleibt, wie er ist. */
/** Registry #207: Die Bridge schickt die wartende Anfrage ab, wenn der Kunde den Link der Bestätigungsmail
 *  öffnet — das Postfach ist damit bewiesen. Nur mit dem Service-Key; ein Browser kann das nicht auslösen. */
function perLinkBestaetigt(request: Request): boolean {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return false;
  const a = Buffer.from((request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''));
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function gueltigerToken(lead: { id: string; token?: string | null; token_expires_at?: string | null; mamamia_customer_id?: unknown }): Promise<string> {
  // Die Mail verspricht LINK_STUNDEN für den Link — ein Schlüssel, der vorher abläuft, wird ersetzt.
  const mindestens = Date.now() + LINK_STUNDEN * 60 * 60 * 1000;
  const gueltig = typeof lead.token === 'string' && lead.token.length > 0
    && Boolean(lead.token_expires_at) && new Date(lead.token_expires_at as string).getTime() > mindestens;
  if (gueltig) return lead.token as string;
  const neu = generateToken();
  const { error } = await supabase.from('leads')
    .update({ token: neu, token_expires_at: getTokenExpiry().toISOString(), token_used: false, updated_at: new Date().toISOString() })
    .eq('id', lead.id);
  if (error) throw new Error(`Token erneuern: ${error.message}`);
  await logEvent(lead.id, 'token_regenerated', {
    source: 'rechner-bestaetigung', old_token_prefix: lead.token ? lead.token.slice(0, 8) : null, rotiert: true,
  });
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (lead.mamamia_customer_id && supabaseUrl && supabaseServiceKey) {
    fetch(`${supabaseUrl}/functions/v1/onboard-to-mamamia`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${supabaseServiceKey}` },
      body: JSON.stringify({ token: neu, mirror_token: true }),
    })
      .then((r) => console.log(`[mirror-token] lead=${lead.id} source=rechner-bestaetigung http=${r.status}`))
      .catch((e) => console.error(`[mirror-token] lead=${lead.id} failed:`, e instanceof Error ? e.message : String(e)));
  }
  return neu;
}

function meldeVerloreneAnfrage(a: Parameters<typeof verloreneAnfrageMail>[0]): void {
  const an = (process.env.ALARM_RECIPIENTS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (an.length === 0) {
    console.error("[lead-alarm] keine Empfänger (ALARM_RECIPIENTS) — Anfrage nicht gespeichert");
    return;
  }
  if (!alarmErlaubt(leadAlarmStempel, Date.now())) {
    console.error("[lead-alarm] Drossel: Stundenlimit erreicht, keine Mail");
    return;
  }
  sendEmail(an, verloreneAnfrageMail(a, new Date()), undefined, { skipBcc: true, replyTo: a.email })
    .then((r) => { if (!r.success) console.error(`[lead-alarm] Mail fehlgeschlagen: ${r.error}`); })
    .catch((e) => console.error(`[lead-alarm] Mail threw: ${e instanceof Error ? e.message : String(e)}`));
}

// DSGVO-Einwilligung — exakter Checkbox-Text + Version, die der Kunde im
// Result-Formular akzeptiert (result/page.tsx). Bei Textänderung Version
// hochzählen, damit der Nachweis sagt, WELCHEM Text zugestimmt wurde.
const PRIVACY_CONSENT_VERSION = '2026-02';
const PRIVACY_CONSENT_TEXT =
  'Ich akzeptiere die Datenschutzerklärung und bin damit einverstanden, dass Primundus meine Daten zur Bearbeitung meiner Anfrage verarbeitet.';

async function handlePost(request: NextRequest) {
  try {
    const body = await request.json();

    if (body.leadId && body.sendEmailOnly) {
      return handleSendAngebotsEmailOnly(body.leadId);
    }

    const {
      vorname,
      email,
      telefon,
      careStartTiming,
      kalkulation,
      acceptPrivacy,
      adParams,
      quelle,
      websitePfad,
      websiteEinstieg,
      liveKraft,
      liveKraftAlter,
      telefonSpaeter,
      kontaktVariante,
      ablauf,
      testArm,
      testArmKontakt,
      fbToken,
    }: {
      vorname?: string;
      email: string;
      telefon?: string;
      /* Kontakt in drei Schritten (Registry #76): der Lead entsteht schon
         nach Name + E-Mail, die Nummer folgt über /api/lead-telefon oder
         im Patientenprofil. Nur dieser Weg darf ohne Telefon anlegen. */
      telefonSpaeter?: boolean;
      /* Welche Kontakt-Variante der Kunde sah (stufen | alt) — als
         lead_event, damit Leads und Profile je Variante vergleichbar sind. */
      kontaktVariante?: string;
      ablauf?: string;
      /* Hälfte des Loses am Einstieg (Registry #227, lib/rechner-los.ts); ohne Los fehlt sie. */
      testArm?: unknown;
      /* Hälfte des Tests auf der Kontaktseite (Registry #232); ohne Teilnahme fehlt sie. */
      testArmKontakt?: unknown;
      careStartTiming?: string;
      kalkulation: Kalkulation;
      acceptPrivacy?: boolean;
      adParams?: Record<string, unknown>;
      /* Welche Seite hat die Anfrage geschickt. Das Formular sendet nichts
         (⇒ 'rechner'), der Pria-Chat sendet 'pria-chat'. Landet auf dem Lead
         und in der Team-Mail — sonst sieht niemand, welche Variante gewinnt. */
      quelle?: string;
      /* Pfad der verweisenden Website-Seite (nur bei quelle website:…). */
      websitePfad?: string | null;
      /* Erste Seite und Herkunft des Besuchs auf primundus.de (Registry #120), vom Server geprüft. */
      websiteEinstieg?: unknown;
      /* Schlüssel aus dem Knopf der Facebook-Formular-Mail (Registry #172, lib/fb-kontakt.ts). */
      fbToken?: unknown;
      /* Vorname der Kraft, von deren Karte auf /live die Familie kam (Registry #196, lib/live-kraft.ts). */
      liveKraft?: unknown;
      liveKraftAlter?: unknown;
    } = body;
    /* Der Client schickt die Quelle, der Server entscheidet, was gültig ist —
       sonst landet beliebiger Text in leads.source (Martin, 04.09.2026). */
    const quelleSicher = quelleBereinigen(quelle) ?? 'rechner';
    const websitePfadSicher = typeof websitePfad === 'string' && /^\/[a-z0-9\-\/]{0,80}$/i.test(websitePfad) ? websitePfad : null;
    const einstiegSicher = websiteEinstiegBereinigen(websiteEinstieg);
    const liveKraftSicher = liveKraftVornameSicher(liveKraft);
    const liveKraftAlterWert = liveKraftSicher ? liveKraftAlterSicher(liveKraftAlter) : null;

    // Google-Klick-IDs für den späteren Offline-Conversion-Import
    // (docs/google-ads-tracking.md). Strikt allowlisted + gekappt — der
    // Client schickt sessionStorage-Inhalt, hier entscheidet der Server,
    // was den Lead erreicht.
    // Dazu seit 09.09.2026 die UTM-Werte der Sitzung (utm_source …): die
    // ChatGPT-Anzeigen (OpenAI Ads) bringen keine Klick-ID mit, nur UTM —
    // ohne diese Spalten wären Google- und ChatGPT-Leads nicht trennbar
    // (Migration 20260909110000, docs/openai-ads-tracking.md).
    const clickIds: Partial<Record<(typeof HERKUNFT_KEYS)[number], string>> = {};
    if (adParams && typeof adParams === 'object') {
      for (const key of HERKUNFT_KEYS) {
        const value = adParams[key];
        if (typeof value === 'string' && value.trim() && value.length <= 200) {
          clickIds[key] = value.trim();
        }
      }
    }

    // Name + E-Mail + Telefon + Kalkulation alle Pflicht (Rückrollung
    // 14.06.2026 der Änderung vom 06.06.2026). Begründung: Tel-Quote war
    // seit 06.06. von 67 % auf 34 % gefallen, ohne Conversion-Vorteil. Ohne
    // Telefon kann das Team nicht nachhaken + die Daten nicht zu Mamamia
    // weiterleiten → Pflegekräfte sehen den Lead nicht.
    if (!email || !kalkulation) {
      return NextResponse.json(
        { error: 'E-Mail und Kalkulation erforderlich' },
        { status: 400 }
      );
    }
    if (!vorname || !vorname.trim()) {
      return NextResponse.json(
        { error: 'Name erforderlich' },
        { status: 400 }
      );
    }
    // Mild geprüft (≥6 Ziffern), siehe MultiStepForm.validateForm()-Kommentar.
    // Ausnahme seit 16.09.2026 (Registry #76, Martin: „schon mit der
    // E-Mail-Adresse den Lead speichern und auch ohne Nummer senden"): mit
    // `telefonSpaeter` darf die Nummer fehlen; eine mitgeschickte muss
    // trotzdem plausibel sein.
    const ohneTelefon = telefonSpaeter === true;
    const phoneDigits = (telefon ?? '').replace(/\D/g, '');
    if (!ohneTelefon && (!telefon || phoneDigits.length < 6)) {
      return NextResponse.json(
        { error: 'Telefonnummer erforderlich' },
        { status: 400 }
      );
    }
    if (ohneTelefon && telefon && phoneDigits.length < 6) {
      return NextResponse.json(
        { error: 'Telefonnummer ungültig' },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: 'Ungültige E-Mail-Adresse' },
        { status: 400 }
      );
    }

    // The "vorname" field is a single free-text input — customers often type
    // a full name incl. title and notes ("Herr Steffen Krumbholz (Sohn)").
    // Parse it robustly into vorname / nachname / anrede. Leerer Input →
    // parseCustomerName liefert leere Felder, customerGreeting fällt später
    // auf „Guten Tag" zurück.
    const rawName = (vorname ?? '').trim();
    const { vorname: parsedVorname, nachname: parsedNachname, anrede: detectedAnrede } =
      parseCustomerName(rawName);

    /* Registry #207: Gibt es zu dieser Adresse schon ein Kundenportal, gäbe `findOrCreateLead` dessen
       Schlüssel zurück und überschriebe Name, Telefon und Kalkulation — für jeden, der die Adresse kennt.
       Deshalb erst das Postfach bestätigen: Mail mit Link + Code; weiter geht es hier nur mit dem Code.
       Bis dahin wird am Lead NICHTS geändert. Eingekaufte Leads laufen nicht über diese Route. */
    let vorhanden: Awaited<ReturnType<typeof leadMitPortal>>;
    try {
      vorhanden = await leadMitPortal(email);
    } catch (e) {
      meldeVerloreneAnfrage({
        name: rawName, email, telefon, careStartTiming, bruttopreis: kalkulation?.bruttopreis, quelle: quelleSicher,
        fehler: e instanceof Error ? e.message : String(e),
      });
      throw e;
    }
    const perLink = perLinkBestaetigt(request);
    if (vorhanden && perLink) {
      await logEvent(vorhanden.id, 'rechner_bestaetigung_ok', { weg: 'link' });
    } else if (vorhanden) {
      const lead = vorhanden;
      // Was der Link später abschickt: diese Anfrage ohne die Felder der Bestätigung selbst.
      const { bestaetigungscode: _code, mailsErlauben: _ja, ...anfrage } = body;
      const ergebnis = await bestaetigungPruefen(
        {
          db: supabase,
          sendeMail: async (code, info) => {
            // Abgelaufener oder fehlender Schlüssel: Link und Code führten sonst auf „Ihr Link ist abgelaufen“.
            const token = await gueltigerToken(lead);
            const portalUrl = `${PORTAL_BASIS.replace(/\/$/, '')}/?token=${encodeURIComponent(token)}&m=${MAIL_MARKE}`;
            const tpl = getRechnerBestaetigungTemplate(lead as any, portalUrl, code, CODE_MINUTEN, await holeBewertungsStand(), { ...info, linkStunden: LINK_STUNDEN });
            // Testphase: Portal-Leads ans Team (Umleitung nur beim Versand), wie beim Zugangslink.
            const uml = testphaseUmleitung(lead as any, process.env.PORTAL_TESTPHASE, process.env.PORTAL_TESTPHASE_EMPFAENGER);
            // Ohne BCC: Code und Link sind ein Zugang — sie gehen nur an das Postfach des Kunden.
            const r = await sendEmail(uml?.empfaenger ?? lead.email, uml ? { ...tpl, subject: uml.betreffPraefix + tpl.subject } : tpl, undefined, { skipBcc: true });
            if (!r.success) console.error('Bestätigungsmail fehlgeschlagen:', r.error);
            return r.success;
          },
        },
        { id: lead.id, email: lead.email, vermittler: (lead as any).vermittler ?? null },
        {
          code: body.bestaetigungscode,
          mailsErlauben: body.mailsErlauben === true,
          anfrage: { body: anfrage, ua: request.headers.get('user-agent') },
        },
      );
      if (!ergebnis.ok) {
        // Technischer Fehler in der Schranke: Die Anfrage ist nirgends gespeichert — das Team bekommt die
        // Kontaktdaten wie bei jeder verlorenen Anfrage (Registry #190), der Kunde kann es noch einmal versuchen.
        if (ergebnis.status === 'fehler') {
          meldeVerloreneAnfrage({
            name: rawName, email, telefon, careStartTiming, bruttopreis: kalkulation?.bruttopreis, quelle: quelleSicher,
            fehler: 'Bestätigung der erneuten Anfrage (Registry #207) technisch gescheitert',
          });
        }
        return NextResponse.json({ success: false, bestaetigung: { status: ergebnis.status } });
      }
    }

    let angelegt: Awaited<ReturnType<typeof findOrCreateLead>>;
    try {
      angelegt = await findOrCreateLead(
        email,
        'angebot_requested',
        {
          // Keep parsed vorname (may be empty for "Familie Müller", where the
          // name lives in nachname). Only fall back to the raw input when the
          // parse produced no name at all.
          vorname: parsedVorname || (parsedNachname ? '' : rawName),
          nachname: parsedNachname || undefined,
          anrede: detectedAnrede || undefined,
          telefon,
          care_start_timing: careStartTiming,
          kalkulation,
          quelle: quelleSicher,
        }
      );
    } catch (e) {
      meldeVerloreneAnfrage({
        name: rawName,
        email,
        telefon,
        careStartTiming,
        bruttopreis: kalkulation?.bruttopreis,
        quelle: quelleSicher,
        fehler: e instanceof Error ? e.message : String(e),
      });
      throw e;
    }
    const { lead, isNew, isUpgrade, kalkulationChanged } = angelegt;

    // Klick-IDs + UTM als SEPARATES best-effort Update (nicht im Insert/Update
    // von findOrCreateLead): Lead-Erstellung darf NIE an fehlenden Spalten
    // scheitern, falls Migration 20260814090000 / 20260909110000 noch nicht
    // appliziert ist. Re-Submit mit neuer Klick-ID überschreibt — letzter
    // Klick gewinnt.
    if (Object.keys(clickIds).length > 0) {
      try {
        const { error: clickIdError } = await supabase
          .from('leads')
          .update(clickIds)
          .eq('id', lead.id);
        if (clickIdError) {
          console.error('Klick-IDs nicht gespeichert (Lead existiert trotzdem):', clickIdError.message);
        }
      } catch (e) {
        console.error('Klick-IDs nicht gespeichert (Lead existiert trotzdem):', e instanceof Error ? e.message : String(e));
      }
    }

    // Klick-ID aus Googles Klick-Cookie (Registry #200): nur wenn die Sitzung selbst keine trägt — der
    // Client schickt sie nur mit Marketing-Einwilligung. Eigene Spalte `gclid_cookie` (Kanal-Zählung bleibt),
    // eigenes best-effort Update: fehlt die Spalte noch, darf das die Klick-IDs oben nicht mitreißen.
    const gclidCookie = adParams && typeof adParams === 'object' ? adParams.gclid_cookie : undefined;
    if (
      typeof gclidCookie === 'string' && /^[A-Za-z0-9_-]{10,200}$/.test(gclidCookie)
      && !clickIds.gclid && !clickIds.wbraid && !clickIds.gbraid
    ) {
      try {
        const { error: cookieIdError } = await supabase
          .from('leads')
          .update({ gclid_cookie: gclidCookie })
          .eq('id', lead.id);
        if (cookieIdError) {
          console.error('gclid aus Klick-Cookie nicht gespeichert (Lead existiert trotzdem):', cookieIdError.message);
        }
      } catch (e) {
        console.error('gclid aus Klick-Cookie nicht gespeichert (Lead existiert trotzdem):', e instanceof Error ? e.message : String(e));
      }
    }

    // Metas Cookies _fbc/_fbp + User-Agent (Registry #202): der Client schickt die Cookies nur mit
    // Marketing-Einwilligung. Nur die Edge Function meta-conversions liest sie. Eigenes best-effort Update
    // wie gclid_cookie: fehlen die Spalten noch, darf das nichts anderes mitreißen.
    const metaKlick = metaKlickFuerLead(adParams, request.headers.get('user-agent'));
    if (metaKlick) {
      try {
        const { error: metaFehler } = await supabase.from('leads').update(metaKlick).eq('id', lead.id);
        if (metaFehler) console.error('Meta-Cookies nicht gespeichert (Lead existiert trotzdem):', metaFehler.message);
      } catch (e) {
        console.error('Meta-Cookies nicht gespeichert (Lead existiert trotzdem):', e instanceof Error ? e.message : String(e));
      }
    }

    // Einstieg auf primundus.de (Registry #120): erste Seite und Herkunft des Besuchs, zu JEDER Absendung —
    // auch beim Duplikat, dessen Lead die erste Quelle behält. Best-effort: darf die Anfrage nie blockieren.
    // Karte auf /live (Registry #196): welche Kraft die Familie angefragt hat — zu jeder Absendung, best-effort.
    if (liveKraftSicher) {
      try {
        await logEvent(lead.id, 'live_kraft', { vorname: liveKraftSicher, alter: liveKraftAlterWert, isNew, isUpgrade });
      } catch (e) {
        console.error('live_kraft nicht gespeichert (Lead existiert trotzdem):', e instanceof Error ? e.message : String(e));
      }
    }

    if (einstiegSicher) {
      try {
        await logEvent(lead.id, 'website_einstieg', websiteEinstiegEreignis(einstiegSicher, { isNew, isUpgrade }, quelleSicher));
      } catch (e) {
        console.error('website_einstieg nicht gespeichert (Lead existiert trotzdem):', e instanceof Error ? e.message : String(e));
      }
    }

    // DSGVO Art. 7 Abs. 1 — Einwilligung nachweisbar protokollieren. Als
    // append-only lead_event (Zeitpunkt = created_at, Text + Version + Quelle
    // in den Metadaten). Best-effort: ein Fehler hier darf die Lead-Erstellung
    // NIE blockieren. Die Checkbox ist im Formular Pflicht (Submit sonst
    // gesperrt), daher ist acceptPrivacy beim regulären Flow immer true.
    if (acceptPrivacy) {
      try {
        await logEvent(lead.id, 'privacy_consent', {
          accepted: true,
          version: PRIVACY_CONSENT_VERSION,
          text: PRIVACY_CONSENT_TEXT,
          source: 'kostenrechner-result',
          at: new Date().toISOString(),
        });
      } catch (e) {
        console.error('privacy_consent log failed (lead created anyway):', e instanceof Error ? e.message : String(e));
      }
    } else {
      console.warn(`angebot-anfordern: Lead ${lead.id} ohne acceptPrivacy=true angelegt (sollte durch Formular-Pflichtfeld nicht vorkommen).`);
    }

    // Kontakt-Variante am Lead festhalten (Registry #76): der 50/50-Test
    // wird nicht nur im anonymen Zähler, sondern auch je Lead lesbar
    // (Profile, Buchungen, Anteil mit Nummer je Variante).
    if (kontaktVariante === 'stufen' || kontaktVariante === 'alt') {
      // `ablauf` (Registry #77): `preis` = Preisseite vor der Kontaktabfrage, `alt` = heutiger Weg.
      const ablaufWert = ablauf === 'preis' || ablauf === 'alt' ? ablauf : null;
      // `test_arm` (Registry #227): nur bekannte Werte, sonst fehlt das Feld.
      const testArmWert = TEST_ARME.find((arm) => arm === testArm);
      const kontaktArmWert = KONTAKT_ARME.find((arm) => arm === testArmKontakt);
      await logEvent(lead.id, 'kontakt_variante', { variante: kontaktVariante, ablauf: ablaufWert, ...(testArmWert ? { test_arm: testArmWert } : {}), ...(kontaktArmWert ? { test_arm_kontakt: kontaktArmWert } : {}), telefon_spaeter: ohneTelefon, telefon_dabei: Boolean(lead.telefon) });
    }

    // Facebook-/Instagram-Formular (Registry #172): kam der Kunde über den Knopf der
    // Bestätigungsmail, verknüpfen wir den Formular-Lead mit diesem Lead (nur beim ersten
    // Mal) — so sieht man, welche Formular-Leads bis zum Profil kommen. Best-effort: der
    // Lead ist schon angelegt, ein Fehler hier darf die Anfrage nicht scheitern lassen.
    if (typeof fbToken === 'string' && FB_TOKEN_MUSTER.test(fbToken)) {
      try {
        const { data: fb, error: fbFehler } = await supabase
          .from('fb_leads')
          .update({ lead_id: lead.id, rechner_at: new Date().toISOString() })
          .eq('rechner_token', fbToken)
          .is('lead_id', null)
          .select('id, platform');
        if (fbFehler) throw new Error(fbFehler.message);
        if (fb && fb.length) await logEvent(lead.id, 'facebook_formular_rechner', { fb_lead_id: fb[0].id, plattform: fb[0].platform ?? null });
      } catch (e) {
        console.error('fb_leads verknüpfen fehlgeschlagen (Lead trotzdem angelegt):', e instanceof Error ? e.message : String(e));
      }
    }

    // Re-Submit-Dedupe: wenn der Kunde dasselbe Formular nochmal schickt UND
    // die letzte Eingangsbestätigung <24h alt ist, schlucken wir die zweite
    // Mail komplett (kein Customer-Mail, kein Team-Mail). Bei Änderungen am
    // Formular ODER >24h Abstand geht die Mail raus — send-scheduled-emails
    // erkennt dann anhand der lead_events, dass es ein Re-Submit ist, und
    // wählt automatisch den "Ihr aktualisiertes Angebot"-Wording-Zweig.
    let shouldSendMails = true;
    if (!isNew && !isUpgrade && !kalkulationChanged) {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: recentSent } = await supabase
        .from('lead_events')
        .select('id')
        .eq('lead_id', lead.id)
        .eq('event_type', 'email_eingangsbestaetigung_sent')
        .gte('created_at', cutoff)
        .limit(1);
      if (Array.isArray(recentSent) && recentSent.length > 0) {
        shouldSendMails = false;
        await logEvent(lead.id, 'eingangsbestaetigung_skipped_identical_resubmit', {
          to: email,
          reason: 'identical formularDaten + last sent <24h ago',
        });
        console.log(`angebot-anfordern: identischer Re-Submit innerhalb 24h für ${email} — Mails geskipped.`);
      }
    }

    // Fire-and-forget all email/scheduling side-effects — the customer's
    // hand-off into CA app should NOT wait on Ionos SMTP. The Eingangs-
    // bestätigung used to be a direct sendEmail() call here, but Render →
    // Ionos was timing out, so it's now scheduled via the same edge-
    // function pipeline that handles Angebot/Nachfass (delay=0 + an
    // immediate flushScheduledEmails so we don't wait for the next 5-min
    // pg_cron tick). Render Web Services don't tear down on response, so
    // the orphan promises continue running until the runtime decides
    // they're done.
    if (shouldSendMails) {
      scheduleEmail(lead.id, email, 'eingangsbestaetigung', 0)
        .then(async (r) => {
          if (r.success) {
            await logEvent(lead.id, 'email_eingangsbestaetigung_scheduled', { to: email, token: lead.token });
            flushScheduledEmails();
          } else {
            console.error('Eingangsbestaetigung schedule fehlgeschlagen:', r.error);
            await logEvent(lead.id, 'email_eingangsbestaetigung_schedule_failed', { to: email, error: r.error });
          }
        })
        .catch((e) => console.error('schedule eingangs threw:', e instanceof Error ? e.message : String(e)));
    }

    // Separate Angebots-Mail (delay 15) entfällt — Eingangsbestätigung ist
    // jetzt die gemergte Mail 1 (Empfangsbestätigung + Angebot + Preis +
    // Portal-CTA, delay 0). Die Nachfass-Kette wird in der Edge Function
    // nach Versand der Eingangsbestätigung gestartet.

    if (shouldSendMails) {
      const teamEmail = getTeamNotificationTemplate(lead, 'angebot_requested', {
        quelle: quelleSicher,
        websitePfad: websitePfadSicher,
        liveKraft: liveKraftSicher ?? undefined,
        liveKraftAlter: liveKraftAlterWert ?? undefined,
        // Ohne Nummer angelegt: das Team soll wissen, dass sie noch kommen
        // kann (Telefon-Schritt, sonst Patientenprofil) — nicht „N/A".
        telefonHinweis: ohneTelefon && !lead.telefon ? 'noch nicht angegeben – kommt per Nachtrag oder Patientenprofil' : undefined,
      });
      sendEmail('info@primundus.de', teamEmail)
        .then(async (r) => {
          if (r.success) {
            await logEvent(lead.id, 'team_notified', { status: 'angebot_requested' });
          } else {
            console.error('Team-Benachrichtigung fehlgeschlagen:', r.error);
          }
        })
        .catch((e) => console.error('team send threw:', e instanceof Error ? e.message : String(e)));
    }

    // Response contract — used by the result page to drive the seamless
    // hand-off into the CA app (kundenportal). `token` is the persistent
    // 14-day magic-link token already generated by findOrCreateLead;
    // `portalUrl` is the pre-built ${NEXT_PUBLIC_PORTAL_URL}/?token=...
    // URL the result page redirects to (and that the Eingangsbestätigung
    // email also embeds). Both are non-secret — token is single-customer
    // scoped and gated by token_expires_at on the receiving side.
    const portalBase = PORTAL_BASIS;
    const portalUrl = portalBase && lead.token
      ? `${portalBase.replace(/\/$/, '')}/?token=${encodeURIComponent(lead.token)}`
      : null;

    if (portalUrl) {
      // Funnel signal — the customer gets a portal-ready handoff URL.
      // The `portal_handoff_redirect` event (fired client-side once the
      // browser actually navigates) is the closer half of the pair.
      await logEvent(lead.id, 'portal_handoff_link_built', { portalUrl });
    }

    return NextResponse.json({
      success: true,
      leadId: lead.id,
      isNew,
      isUpgrade,
      // emailSent / angebotsEmailScheduled are now best-effort — fired in
      // the background, so the response can't reflect their outcome. The
      // result page treats portalUrl as the only thing it actually needs.
      emailDispatched: true,
      token: lead.token ?? null,
      portalUrl,
      message: 'Angebot angefordert',
    });
  } catch (error) {
    console.error('Fehler bei Angebotsanforderung:', error instanceof Error ? error.message : String(error));
    if (error instanceof Error && error.stack) {
      console.error('Full error stack:', error.stack);
    }
    return NextResponse.json(
      { error: 'Fehler bei Angebotsanforderung', details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

async function handleSendAngebotsEmailOnly(leadId: string) {
  try {
    const { data: lead, error: leadError } = await supabase
      .from('leads')
      .select('*')
      .eq('id', leadId)
      .maybeSingle();

    if (leadError || !lead) {
      return NextResponse.json(
        { error: 'Lead nicht gefunden', details: leadError?.message },
        { status: 404 }
      );
    }

    const angebotsEmail = getAngebotsEmailTemplate(lead, lead.kalkulation, await holeBewertungsStand());
    // Testphase: Portal-Leads ans Team (Umleitung nur beim Versand).
    const umlA = testphaseUmleitung(lead, process.env.PORTAL_TESTPHASE, process.env.PORTAL_TESTPHASE_EMPFAENGER);
    const emailResult = await sendEmail(
      umlA?.empfaenger ?? lead.email,
      umlA ? { ...angebotsEmail, subject: umlA.betreffPraefix + angebotsEmail.subject } : angebotsEmail,
      undefined,
      umlA ? undefined : { cc: kundenEmpfaenger(lead).cc },
    );

    if (emailResult.success) {
      await logEvent(lead.id, 'email_angebot_sent', {
        to: lead.email,
        triggered_by: 'scheduled_email',
      });
    } else {
      await logEvent(lead.id, 'email_angebot_failed', {
        to: lead.email,
        error: emailResult.error,
        triggered_by: 'scheduled_email',
      });
    }

    return NextResponse.json({
      success: emailResult.success,
      emailSent: emailResult.success,
      emailError: emailResult.error,
    });
  } catch (error) {
    console.error('Fehler beim Senden der Angebotsmail:', error);
    return NextResponse.json(
      { error: 'Fehler beim Senden der Angebotsmail', details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

// ─── Telemetria RAM (diagnoza OOM — plan 2026-08-09; format: [req] …) ───
import { withMem } from '@/lib/memlog';
import { PORTAL_BASIS } from '@/lib/portal-url';
import { kundenEmpfaenger } from '@/lib/empfaenger';
import { websiteEinstiegBereinigen, websiteEinstiegEreignis } from '@/lib/website-einstieg';
import { liveKraftAlterSicher, liveKraftVornameSicher } from '@/lib/live-kraft';

/* Was vom Client-`adParams` (sessionStorage `_prim_ad_params`) den Lead
   erreichen darf: Google-Klick-IDs für den Offline-Import, die
   ChatGPT-Klick-Kennung `oppref` für die OpenAI Conversions API (Migration
   20260911123000) und die fünf UTM-Werte für die Kanal-Attribution. Alles
   andere wird verworfen. */
const HERKUNFT_KEYS = [
  'gclid', 'wbraid', 'gbraid', 'oppref',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
] as const;
export const POST = withMem('angebot-anfordern', handlePost);
