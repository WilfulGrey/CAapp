// Bewertungsanfrage („Wie fanden Sie unser Angebot?") — Versand aus dem
// Cron an Leads, deren Anfrage 7 Tage zurückliegt (Stichtag 14.08.2026,
// Entscheidung Martin 21.08.: nur Neuanfragen, kein Bestand; Martin in CC).
//
// SYNC-HINWEIS: Das HTML-Template ist eine KOPIE von
// project 3/lib/email.ts:getBewertungsanfrageTemplate (Edge Functions können
// nicht aus lib/ importieren — gleiche Lage wie names.ts/appendJobParam).
// Änderungen am Layout IMMER an beiden Stellen nachziehen.
import { capitalizeName } from "./names.ts";
import { AKTIVITAET_NACH_PAUSE, pauseAktiv } from "./kette.ts";

export interface EmailTemplate {
  subject: string;
  html: string;
  text: string;
}

export interface BewertungsLead {
  /** Gesetzt = der Lead gehoert einem Vermittler, nicht einem Endkunden. */
  vermittler?: string | null;
  source?: string | null;
  id: string;
  vorname: string | null;
  nachname: string | null;
  anrede_text: string | null;
  token: string | null;
  email: string | null;
  email_cc?: string | null;
  status: string | null;
  created_at: string;
}

// Ab wann Leads berücksichtigt werden (Anfrage-Datum) — Bestand bleibt außen vor.
export const BEWERTUNG_STICHTAG = "2026-08-14";
// Frühestens N Tage nach der Anfrage.
export const BEWERTUNG_TAGE = 7;
/* Spätestens N Tage nach der Anfrage. Die Runde las bis 23.12.2026 alle Leads
   seit dem Stichtag, älteste zuerst, mit .limit(200). Ab Ende September waren
   die 200 ältesten alle erledigt oder ausgeschlossen, und kein neuer Lead kam
   mehr in die Auswahl: von Oktober bis Dezember ging die Mail praktisch nicht
   mehr raus. Das Fenster begrenzt die Auswahl auf die Leads, die gerade dran
   sind; 14 Tage Spielraum fangen Bewerbungsphase und Cron-Ausfälle ab. */
export const BEWERTUNG_MAX_TAGE = 21;
// Versandfenster (Europe/Berlin, Stunden) — vormittags, gut fürs Postfach der Mittagspause.
export const FENSTER_VON = 10;
export const FENSTER_BIS = 12; // exklusiv
// Obergrenze je Cron-Lauf — verteilt den Erststau statt Burst.
export const BEWERTUNG_CAP = 25;
// Martin liest mit, solange die Mail neu ist (Entscheidung 21.08.).
// Seit 23.12.2026 als BLINDKOPIE: Als sichtbares CC stand die Adresse im
// Kopf jeder Kundenmail, und Martins Name steht nach außen nirgends.
export const BEWERTUNG_CC = "martin@wyzzi.net";

// Statusgruppen: harte Ausschlüsse (nie senden) vs. Trigger-2-Kandidaten
// (Kunden — bekommen später die Nach-Anreise-Variante, nicht diese).
const NIE = new Set(["nicht_interessiert"]);
const KUNDE = new Set(["vertrag_abgeschlossen", "betreuung_beauftragt", "folge_einsatz"]);

/** Signale aus anderen Tabellen, die index.ts je Lauf gesammelt lädt. */
export interface BewertungsSignale {
  /** Abmelde-Link geklickt (lead_events email_unsubscribed). */
  abgemeldet?: boolean;
  /** Pause aus /rueckmeldung läuft noch (kunde_pausiert, pauseAktiv). */
  pausiert?: boolean;
  /** Hat einen gebuchten oder abgeschlossenen Einsatz (lead_jobs). Der
      Lead-Status bleibt dabei oft „angebot_requested“: am 23.12.2026 waren
      14 von 36 Kunden im Einsatz so geführt. */
  kunde?: boolean;
}

/** `.in()` mit vielen UUIDs sprengt sonst die URL der REST-Abfrage: Teile zu 150.
    Wirft bei einem Fehler. Die Runde liest damit ihre Sperren (schon gesendet,
    abgemeldet, Kunde, Pause); ein still leeres Ergebnis hätte dieselbe Mail
    noch einmal an alle im Fenster geschickt. */
export async function inTeilen<T>(
  ids: string[],
  abfrage: (teil: string[]) => PromiseLike<{ data: T[] | null; error?: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await abfrage(ids.slice(i, i + 150));
    if (error) {
      const m = (error as { message?: string }).message ?? String(error);
      throw new Error(`Abfrage fehlgeschlagen: ${m}`);
    }
    out.push(...(data ?? []));
  }
  return out;
}

/** Ereignisse, die die Runde je Lauf für alle Kandidaten auf einmal liest. */
export const BEWERTUNG_EREIGNISSE = [
  "email_unsubscribed",
  "kunde_pausiert",
  "email_bewertungsanfrage_sent",
  ...AKTIVITAET_NACH_PAUSE,
];

export interface BewertungsSperren {
  /** Hat die Mail schon (Zeile in scheduled_emails ODER Versand-Ereignis). */
  schon: Set<string>;
  pending: Map<string, string[]>;
  kunde: Set<string>;
  abgemeldet: Set<string>;
  pausiert: Set<string>;
}

/** Baut aus den gelesenen Zeilen die Sperren je Lead. Rein, damit testbar. */
export function bewertungsSperren(
  zeilen: {
    gesendet: { lead_id: string }[];
    pending: { lead_id: string; email_type: string }[];
    einsaetze: { lead_id: string }[];
    ereignisse: { lead_id: string; event_type: string; created_at: string; metadata?: { bis?: string | null } | null }[];
  },
  jetzt: Date,
): BewertungsSperren {
  const schon = new Set(zeilen.gesendet.map((r) => r.lead_id));
  const pending = new Map<string, string[]>();
  for (const r of zeilen.pending) {
    const a = pending.get(r.lead_id) ?? [];
    a.push(r.email_type);
    pending.set(r.lead_id, a);
  }
  const kunde = new Set(zeilen.einsaetze.map((r) => r.lead_id));
  const abgemeldet = new Set<string>();
  const aktivTypen = new Set<string>(AKTIVITAET_NACH_PAUSE);
  const letztePause = new Map<string, { created_at: string; bis: string | null }>();
  for (const e of zeilen.ereignisse) {
    if (e.event_type === "email_unsubscribed") abgemeldet.add(e.lead_id);
    if (e.event_type === "email_bewertungsanfrage_sent") schon.add(e.lead_id);
    if (e.event_type === "kunde_pausiert") {
      const alt = letztePause.get(e.lead_id);
      if (!alt || e.created_at > alt.created_at) {
        letztePause.set(e.lead_id, { created_at: e.created_at, bis: e.metadata?.bis ?? null });
      }
    }
  }
  const pausiert = new Set<string>();
  for (const [leadId, p] of letztePause) {
    // Nur echte Aktivität des Kunden hebt die Pause auf, nicht unsere eigene Mail.
    const aktivDanach = zeilen.ereignisse.some((e) =>
      e.lead_id === leadId && aktivTypen.has(e.event_type) && e.created_at > p.created_at);
    if (pauseAktiv(p.bis, jetzt, aktivDanach)) pausiert.add(leadId);
  }
  return { schon, pending, kunde, abgemeldet, pausiert };
}

/** Frühestes Anfragedatum, das die Runde noch liest (ISO). */
export function bewertungFensterStart(jetzt: Date): string {
  const grenze = new Date(jetzt.getTime() - BEWERTUNG_MAX_TAGE * 86400000).toISOString();
  return grenze > BEWERTUNG_STICHTAG ? grenze : BEWERTUNG_STICHTAG;
}

export function bewertungAusschlussgrund(
  lead: BewertungsLead,
  pendingTypesFuerLead: string[],
  jetzt: Date,
  signale: BewertungsSignale = {},
): string | null {
  if (!lead.email || !lead.token) return "kein_kontakt";
  /* Abmeldung gilt für jede Werbe-Mail (Art. 21 DSGVO). Die Warteschlange
     prüft das beim Versand; diese Runde läuft an ihr vorbei und hat es bis
     23.12.2026 nicht geprüft. */
  if (signale.abgemeldet) return "abgemeldet";
  /* Der Lead eines Vermittlers traegt die Adresse eines Geschaeftspartners,
     nicht die eines betreuten Kunden. "Wie hilfreich war unsere Beratung?"
     ginge sieben Tage nach JEDER seiner Anfragen an ihn — bei zwanzig
     Anfragen zwanzigmal. Diese Runde laeuft ausserhalb der Warteschlange
     (index.ts ruft sie in jedem Takt), die Bremse in lead-event sieht sie
     also nicht. */
  if (lead.vermittler) return "vermittler";
  if (lead.created_at < BEWERTUNG_STICHTAG) return "vor_stichtag";
  const alterMs = jetzt.getTime() - new Date(lead.created_at).getTime();
  if (alterMs < BEWERTUNG_TAGE * 24 * 60 * 60 * 1000) return "zu_frisch";
  if (alterMs > BEWERTUNG_MAX_TAGE * 24 * 60 * 60 * 1000) return "zu_alt";
  const s = (lead.status ?? "").toLowerCase();
  if (NIE.has(s)) return "nicht_interessiert";
  if (KUNDE.has(s) || signale.kunde) return "kunde_trigger2";
  // Der Kunde hat auf /rueckmeldung um Ruhe bis zu einem Termin gebeten.
  if (signale.pausiert) return "pausiert";
  // Mitten in der Bewerbungsphase nicht stören — nächster Lauf prüft wieder
  // (automatisches Verschieben statt fester Reschedule-Logik).
  if (pendingTypesFuerLead.some((t) => t.startsWith("application_"))) return "bewerbungsphase";
  return null;
}

export function imBewertungsfenster(jetzt: Date): boolean {
  // en-GB liefert "10" ohne Suffix („de-DE" ergäbe „10 Uhr" → NaN).
  const stunde = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Berlin",
      hour: "2-digit",
      hour12: false,
    }).format(jetzt),
  );
  return stunde >= FENSTER_VON && stunde < FENSTER_BIS;
}

// Anrede — portiert aus lib/email.ts:customerGreeting, bewusst OHNE die
// Vornamens-DB (zu groß für die Edge Function): Einzel-Token ohne Nachname
// ergibt neutrales „Guten Tag" statt Vornamens-Anrede. Nie falsch, nur
// gelegentlich neutraler als die Next-Seite.
function customerGreeting(lead: BewertungsLead): string {
  const anrede = lead.anrede_text || "";
  const n = capitalizeName(lead.nachname || "");
  if (anrede === "Frau" && n) return `Guten Tag Frau ${n}`;
  if (anrede === "Herr" && n) return `Guten Tag Herr ${n}`;
  if (anrede === "Familie" && n) return `Guten Tag Familie ${n}`;
  if (lead.vorname && n) return `Guten Tag ${capitalizeName(lead.vorname)}`;
  return "Guten Tag";
}

type Lead = BewertungsLead;

type Antwort = 'hilfreich' | 'teils' | 'nein';

/** Was sich zwischen der Lead-Mail und der Kunden-Mail unterscheidet. Alles
    andere (Kopf, Knöpfe, Marta-Block, Fuß) ist für beide dasselbe HTML. */
interface BewertungsTexte {
  subject: string;
  greeting: string;
  /** Unsichtbarer Vorschautext im Posteingang; leer = keiner. */
  vorschau: string;
  /** Absätze zwischen Begrüßung und Knöpfen (fertiges HTML). */
  einleitung: string;
  knopfJa: string;
  knopfTeils: string;
  knopfNein: string;
  dank: string;
  fussnote: string;
  text: (greeting: string, link: (a: Antwort) => string) => string;
}

function bauBewertungsMail(
  lead: Lead,
  feedbackBaseUrl: string,
  t: BewertungsTexte,
): EmailTemplate {
  const greeting = t.greeting;
  const tk = encodeURIComponent(lead.token ?? '');
  const link = (a: Antwort) =>
    `${feedbackBaseUrl}/feedback?token=${tk}&a=${a}`;
  const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const cdn = 'https://kostenrechner.primundus.de/images';

  const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Primundus 24h-Pflege</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:${SANS}; line-height:1.6; color:#333333; background-color:#f4f4f4; }
  .email-wrapper { width:100%; background-color:#f4f4f4; padding:20px 0; }
  .email-container { max-width:600px; margin:0 auto; background-color:#ffffff; border-radius:8px; overflow:hidden; box-shadow:0 2px 8px rgba(0,0,0,0.1); }
  .email-header { background:#ffffff; padding:24px 40px 20px 40px; border-bottom:1px solid #f0ebe4; }
  .email-content { padding:36px 40px 32px; text-align:left; }
  .email-footer { background-color:#f8f9fa; padding:30px; text-align:center; border-top:1px solid #e0e0e0; }
  @media only screen and (max-width:600px) { .email-content { padding:28px 20px; } .email-header { padding:20px; } }
  @media only screen and (max-width:480px) { .sig-pille { display:inline-block !important; padding:0 6px 6px 0 !important; } }
</style></head>
<body>${t.vorschau ? `
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff;">${t.vorschau}</div>` : ''}
<div class="email-wrapper">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr><td align="center">
  <div class="email-container">

    <div class="email-header">
      <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>
        <td style="vertical-align:middle;">
          <img src="${cdn}/Primundus-Logo_V6.png" alt="Primundus Logo" width="160"
               style="display:block;width:160px;max-width:160px;height:auto;" />
        </td>
        <td style="vertical-align:middle;text-align:right;">
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin-left:auto;"><tr>
            <td style="text-align:center;vertical-align:middle;padding-right:8px;border-right:1px solid #f0ebe4;">
              <img src="${cdn}/primundus_testsieger-2021.webp" alt="Testsieger DIE WELT" width="36"
                   style="display:block;width:36px;height:auto;" />
            </td>
            <td style="text-align:left;padding-left:8px;">
              <!-- Siegel bewusst KOMPAKT: "6× Testsieger" statt "Testsieger" +
                   eigener Zeile "6× in Folge". Der Block sitzt neben dem Logo in
                   der Kopfzeile und hat wenig Platz — vier Zeilen wirkten
                   gedraengt und liessen "Testsieger" ohne die Zahl stehen
                   (Martin 28.08.2026). Im FLIESSTEXT, wo eine ganze Zeile zur
                   Verfuegung steht, bleibt "6× in Folge" erwuenscht. -->
              <p style="margin:0 0 1px 0;font-size:10px;font-weight:700;color:#3D2B1F;white-space:nowrap;">6× Testsieger</p>
              <p style="margin:0 0 1px 0;font-size:10px;color:#B5A184;white-space:nowrap;font-weight:600;">DIE WELT</p>
              <p style="margin:0;font-size:9px;color:#aaa;white-space:nowrap;">Preis &amp; Qualit&auml;t</p>
            </td>
          </tr></table>
        </td>
      </tr></table>
    </div>

    <div class="email-content">
      <p style="margin:0 0 18px;font-size:16px;line-height:1.65;color:#333333;">${greeting},</p>
${t.einleitung}
      <!-- Ein grosser gefuellter Knopf im Primundus-Ton, darunter zwei
           gleich breite in Beige (Martin, 19.08.: "schon als button ... nur in
           der richtigen farbe"). Feste Prozentbreiten, weil Outlook flexbox
           nicht kennt. -->
      <!--[if mso]>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td>
      <![endif]-->
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
             style="margin:0 auto;border-collapse:separate;">
        <tr><td align="center" bgcolor="#8B7355"
                style="background-color:#8B7355;background-image:linear-gradient(180deg,#9C8365 0%,#8B7355 100%);
                       border-radius:10px;padding:17px 24px;box-shadow:0 2px 6px rgba(139,115,85,0.28);">
          <a href="${link('hilfreich')}" target="_blank"
             style="color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;
                    letter-spacing:0.01em;font-family:${SANS};line-height:1.4;">${t.knopfJa}</a>
        </td></tr>
      </table>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
             style="margin:10px auto 0;border-collapse:separate;">
        <tr>
          <td width="49%" align="center" bgcolor="#F0EBE4"
              style="background-color:#F0EBE4;border-radius:10px;padding:13px 10px;">
            <a href="${link('teils')}" target="_blank"
               style="color:#3D2B1F;text-decoration:none;font-weight:600;font-size:14px;
                      font-family:${SANS};line-height:1.4;white-space:nowrap;">${t.knopfTeils}</a>
          </td>
          <td width="2%" style="font-size:0;line-height:0;">&nbsp;</td>
          <td width="49%" align="center" bgcolor="#F0EBE4"
              style="background-color:#F0EBE4;border-radius:10px;padding:13px 10px;">
            <a href="${link('nein')}" target="_blank"
               style="color:#3D2B1F;text-decoration:none;font-weight:600;font-size:14px;
                      font-family:${SANS};line-height:1.4;white-space:nowrap;">${t.knopfNein}</a>
          </td>
        </tr>
      </table>
      <!--[if mso]>
      </td></tr></table>
      <![endif]-->

      <!-- Marta-Block wie in den uebrigen Kundenmails (mail-templates/02, 04):
           Bild links, Name/Rolle/Zeiten rechts, darunter die Kontaktwege.
           Die Pillen bewusst kleiner und leiser als die Antwort-Knoepfe darueber —
           sie sollen nicht mit ihnen um den Klick konkurrieren (Martin, 19.08.). -->
      <table width="100%" cellpadding="0" cellspacing="0" role="presentation"
             style="margin-top:30px;border-top:1px solid #f0ebe4;padding-top:22px;"><tr>
        <td style="vertical-align:top;">
          <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#333333;">
            ${t.dank}
          </p>
          <table cellpadding="0" cellspacing="0" role="presentation"><tr>
            <td style="padding-right:12px;vertical-align:top;">
              <img src="${cdn}/marta-kapcio.jpg" alt="Marta Kapcio" width="60"
                   style="display:block;width:60px;height:auto;border-radius:8px;" />
            </td>
            <td style="vertical-align:middle;">
              <p style="margin:0 0 2px;font-size:15px;font-weight:700;color:#3D2B1F;white-space:nowrap;">Marta Kapcio</p>
              <p style="margin:0 0 2px;font-size:13px;color:#555;white-space:nowrap;">Pflegeberaterin</p>
              <p style="margin:0;font-size:12px;color:#9a8a73;white-space:nowrap;">Mo &ndash; So, 8 &ndash; 20 Uhr</p>
            </td>
          </tr></table>
          <!-- Drei Pillen nebeneinander brauchen ~340 px; auf dem Handy (.sig-pille,
               Media-Query oben) laufen sie in eine zweite Zeile statt aus der Mail. -->
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin-top:12px;"><tr>
            <td class="sig-pille" style="padding-right:6px;">
              <a href="tel:+4989200000830"
                 style="display:inline-block;background-color:#ffffff;border:1px solid #dcdcdc;
                        border-radius:16px;padding:6px 13px;text-decoration:none;font-size:12px;
                        font-weight:500;color:#777777;white-space:nowrap;font-family:${SANS};" aria-label="Marta anrufen: 089 200 000 830"><img src="${cdn}/mail-icon-telefon-grau.png" alt="" width="14" height="14" style="display:inline-block;width:14px;height:14px;border:0;vertical-align:middle;margin-right:5px;" /><span style="vertical-align:middle;">089 200 000 830</span></a>
            </td>
            <td class="sig-pille" style="padding-right:6px;">
              <a href="https://wa.me/4989200000830"
                 style="display:inline-block;background-color:#ffffff;border:1px solid #dcdcdc;
                        border-radius:16px;padding:6px 13px;text-decoration:none;font-size:12px;
                        font-weight:500;color:#777777;white-space:nowrap;font-family:${SANS};">WhatsApp</a>
            </td>
            <td class="sig-pille">
              <a href="mailto:info@primundus.de"
                 style="display:inline-block;background-color:#ffffff;border:1px solid #dcdcdc;
                        border-radius:16px;padding:6px 13px;text-decoration:none;font-size:12px;
                        font-weight:500;color:#777777;white-space:nowrap;font-family:${SANS};">info@primundus.de</a>
            </td>
          </tr></table>
        </td>
      </tr></table>
    </div>

    <div class="email-footer">
      <div style="font-weight:600;font-size:15px;color:#3D2B1F;margin-bottom:6px;">Primundus Deutschland</div>
      <div style="font-size:13px;color:#666;line-height:1.8;">
        24h-Pflege und Betreuung zu Hause<br>
        <a href="tel:+4989200000830" style="color:#0066CC;text-decoration:none;">+49 89 200 000 830</a> |
        <a href="https://wa.me/4989200000830" style="color:#0066CC;text-decoration:none;">WhatsApp</a> |
        <a href="mailto:info@primundus.de" style="color:#0066CC;text-decoration:none;">info@primundus.de</a><br>
        <a href="https://primundus.de" style="color:#0066CC;text-decoration:none;">www.primundus.de</a>
      </div>
      <div style="font-size:12px;color:#999;margin-top:16px;line-height:1.5;">
        Diese E-Mail wurde versendet an: ${lead.email ?? ''}<br><br>
        ${t.fussnote}
        <a href="${feedbackBaseUrl}/abmelden?token=${tk}" style="color:#999;text-decoration:underline;">Abmelden</a>
      </div>
    </div>

  </div>
</td></tr></table>
</div>
</body></html>`;

  return { subject: t.subject, html, text: t.text(greeting, link) };
}

export function getBewertungsanfrageTemplate(
  lead: Lead,
  feedbackBaseUrl: string,
): EmailTemplate {
  // Betreff von Martin gewaehlt (19.08.): sagt sofort, worum es geht.
  // Verworfen: „Kurze Frage zu Ihrer Anfrage“ (Serienbrief-Ton) und
  // „Hat Ihnen das geholfen?“ (zu vage).
  return bauBewertungsMail(lead, feedbackBaseUrl, {
    subject: 'Wie fanden Sie unser Angebot?',
    greeting: customerGreeting(lead),
    vorschau: '',
    einleitung: `      <p style="margin:0 0 18px;font-size:16px;line-height:1.65;color:#333333;">
        sch&ouml;n, dass Sie Ihre Anfrage zur 24-Stunden-Pflege bei uns gestellt haben.
      </p>
      <p style="margin:0 0 26px;font-size:16px;line-height:1.65;color:#333333;">
        Wir wollten kurz nachfragen, wie Ihnen unser System gefallen hat:
        <strong>War es f&uuml;r Sie hilfreich, den Preis sofort zu sehen und die passenden
        Betreuungskr&auml;fte &mdash; bevor Sie irgendeinen Vertrag schlie&szlig;en m&uuml;ssen?</strong>
      </p>
`,
    knopfJa: '&#128077;&nbsp;&nbsp;Ja, das war hilfreich',
    knopfTeils: '&#128528;&nbsp; Teilweise',
    knopfNein: '&#128078;&nbsp; Nein',
    dank: `Vielen Dank schon jetzt f&uuml;r Ihre R&uuml;ckmeldung &mdash; und melden Sie sich
            jederzeit, wenn ich Ihnen weiterhelfen kann.`,
    fussnote: 'Sie erhalten diese E-Mail, weil Sie eine Kalkulation auf primundus.de angefordert haben.',
    text: (greeting, link) => `${greeting},

sch\u00f6n, dass Sie Ihre Anfrage zur 24-Stunden-Pflege bei uns gestellt haben.

Wir wollten kurz nachfragen, wie Ihnen unser System gefallen hat: War es f\u00fcr Sie
hilfreich, den Preis sofort zu sehen und die passenden Betreuungskr\u00e4fte \u2014 bevor
Sie irgendeinen Vertrag schlie\u00dfen m\u00fcssen?

[Daumen hoch] Ja, das war hilfreich: ${link('hilfreich')}
Teilweise: ${link('teils')}
Nein, eher nicht: ${link('nein')}

Herzliche Gr\u00fc\u00dfe
Marta Kapcio \u2014 Pflegeberaterin
089 200 000 830 \u00b7 info@primundus.de

Primundus Deutschland
www.primundus.de
`,
  });
}

/* Anrede der Kunden-Mail wie in allen übrigen Kundenmails (index.ts
   buildHalloAnrede, mailBausteine.ts anredeZeile): „Guten Tag Frau/Herr/
   Familie Nachname“, sonst „Guten Tag“, nie der Vorname (Martin 2026-08 und
   26.09.2026). customerGreeting oben bleibt für die Lead-Mail, weil sie eine
   Kopie von lib/email.ts ist. */
function kundenGreeting(lead: BewertungsLead): string {
  const anrede = lead.anrede_text || "";
  const n = capitalizeName(lead.nachname || "");
  if ((anrede === "Frau" || anrede === "Herr" || anrede === "Familie") && n) return `Guten Tag ${anrede} ${n}`;
  return "Guten Tag";
}

/* Bewertungsanfrage an Kunden in Betreuung (Trigger 2). Gleiche Mail wie die
   an Leads, nur Frage und Fußzeile passen zu jemandem, dessen Betreuungskraft
   schon im Haus ist. Die Knöpfe führen auf dieselbe /feedback-Seite:
   „Ja, zufrieden“ = a=hilfreich (Google/Trustpilot), „Teilweise“/„Nein“ = das
   Textfeld „Was können wir besser machen?“. Keine Zeitangabe wie „seit einigen
   Wochen“: manche Familien werden seit Monaten betreut. Diese Mail gibt es nur
   in der Edge Function, nicht in lib/email.ts. */
export function getBewertungKundeTemplate(
  lead: Lead,
  feedbackBaseUrl: string,
): EmailTemplate {
  return bauBewertungsMail(lead, feedbackBaseUrl, {
    subject: 'Sind Sie mit Ihrer 24-Stunden-Betreuung zufrieden?',
    greeting: kundenGreeting(lead),
    vorschau: 'Eine kurze Frage von Marta Kapcio, Ihrer Pflegeberaterin bei Primundus.',
    einleitung: `      <p style="margin:0 0 18px;font-size:16px;line-height:1.65;color:#333333;">
        ich m&ouml;chte mich kurz bei Ihnen erkundigen, wie es mit Ihrer Betreuung zu Hause l&auml;uft.
      </p>
      <p style="margin:0 0 26px;font-size:16px;line-height:1.65;color:#333333;">
        <strong>Sind Sie mit Ihrer Betreuung zufrieden?</strong>
      </p>
`,
    knopfJa: '&#128077;&nbsp;&nbsp;Ja, zufrieden',
    knopfTeils: '&#128528;&nbsp; Teilweise',
    knopfNein: '&#128078;&nbsp; Nein',
    dank: `Vielen Dank f&uuml;r Ihre R&uuml;ckmeldung. Wenn etwas nicht so l&auml;uft, wie Sie es
            sich w&uuml;nschen, rufen Sie mich gern direkt an.`,
    fussnote: 'Sie erhalten diese E-Mail, weil Sie Ihre 24-Stunden-Betreuung bei Primundus gebucht haben.',
    text: (greeting, link) => `${greeting},

ich m\u00f6chte mich kurz bei Ihnen erkundigen, wie es mit Ihrer Betreuung zu Hause l\u00e4uft.

Sind Sie mit Ihrer Betreuung zufrieden?

Ja, zufrieden: ${link('hilfreich')}
Teilweise: ${link('teils')}
Nein: ${link('nein')}

Wenn etwas nicht so l\u00e4uft, wie Sie es sich w\u00fcnschen, rufen Sie mich gern direkt an.

Herzliche Gr\u00fc\u00dfe
Marta Kapcio \u2014 Pflegeberaterin
089 200 000 830 \u00b7 info@primundus.de

Primundus Deutschland
www.primundus.de
`,
  });
}

// ─── Kunden in Betreuung (Trigger 2) ─────────────────────────────────────────
// Martin 23.12.2026: „an alle, die mindestens 2 Wochen bei uns sind, wo wir in
// den Nachrichten aber auch irgendwie keine Probleme … haben“. Die Liste
// (wer Ärger hatte, steht nur im Postfach) kommt von außen; hier stehen nur
// die Sperren, die sich aus den Daten prüfen lassen.

/** Frühestens so viele Tage nach der ersten Anreise. */
export const KUNDEN_MIN_TAGE = 14;
/** Höchstens so viele Leads je Aufruf. */
export const KUNDEN_MAX_LISTE = 50;

export const KUNDEN_EREIGNISSE = [
  "email_unsubscribed",
  "kunde_pausiert",
  "email_bewertung_kunde_sent",
  ...AKTIVITAET_NACH_PAUSE,
];

export interface KundenEinsatz {
  status: string | null;
  anreise: string | null;
  abreise: string | null;
}

/** Läuft heute ein gebuchter Einsatz, und wann kam die erste Kraft an?
    `heute` als YYYY-MM-DD. Abgeschlossene Einsätze zählen für die erste
    Anreise mit, laufen aber nicht mehr. */
export function kundenEinsatzStand(jobs: KundenEinsatz[], heute: string): { laufend: boolean; ersteAnreise: string | null } {
  const gebucht = jobs.filter((j) => j.status === "gebucht" || j.status === "abgeschlossen");
  const laufend = jobs.some((j) =>
    j.status === "gebucht" && !!j.anreise && j.anreise.slice(0, 10) <= heute &&
    (!j.abreise || j.abreise.slice(0, 10) >= heute));
  const anreisen = gebucht.map((j) => j.anreise?.slice(0, 10)).filter((a): a is string => !!a).sort();
  return { laufend, ersteAnreise: anreisen[0] ?? null };
}

export interface KundenInfo {
  abgemeldet: boolean;
  schonGesendet: boolean;
  pausiert: boolean;
  laufend: boolean;
  ersteAnreise: string | null;
}

/** null = darf die Kunden-Mail bekommen; sonst der Grund dagegen. */
export function kundenBewertungGrund(lead: BewertungsLead, info: KundenInfo, jetzt: Date): string | null {
  if (!lead.email || !lead.token) return "kein_kontakt";
  if (info.abgemeldet) return "abgemeldet";
  if (lead.vermittler) return "vermittler";
  if (NIE.has(lead.status ?? "")) return "nicht_interessiert";
  if (info.schonGesendet) return "schon_gesendet";
  if (info.pausiert) return "pausiert";
  if (!info.laufend) return "keine_laufende_betreuung";
  if (!info.ersteAnreise) return "keine_anreise";
  const grenze = new Date(jetzt.getTime() - KUNDEN_MIN_TAGE * 86400000).toISOString().slice(0, 10);
  if (info.ersteAnreise > grenze) return "unter_14_tagen";
  return null;
}
