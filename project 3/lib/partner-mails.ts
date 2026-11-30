/* Mails des Partnerprogramms (Registry #176) — pure Vorlagen und Versandregel.
 *
 * Rahmen getEmailLayout (lib/email-template.ts), Wortlaut aus lib/partner-texte.ts (ENTWURF).
 * Keine Vorlage bekommt einen Lead übergeben: Partner-Mails tragen nur Kennung und Tag, nie Namen
 * oder Pflegeangaben (src/__tests__/partnerMails.test.ts prüft die Signaturen).
 *
 * Versand über sendePartnerMail() in lib/partner-server.ts: immer `skipBcc: true` — das
 * Standard-BCC (info@primundus.de, info@mamamia.app) würde Anmeldelinks in ein geteiltes Postfach
 * kopieren, und wer es liest, könnte sich als Partner anmelden.
 */
import type { EmailTemplate } from './email';
import { getEmailLayout } from './email-template';
import { MAIL_TEXTE } from './partner-texte';
import { euro, type ProgrammModus } from './partner-programm';

const SCHRIFT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function esc(wert: unknown): string {
  return String(wert ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const absatz = (t: string) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:#333333;">${esc(t).replace(/\n/g, '<br>')}</p>`;

function knopf(url: string, label: string): string {
  const u = esc(url);
  return `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:16px auto 12px;border-collapse:separate;">
        <tr><td align="center" bgcolor="#8B7355" style="background-color:#8B7355;border-radius:8px;padding:14px 34px;">
          <a href="${u}" target="_blank" style="color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;font-family:${SCHRIFT};line-height:1.4;">${esc(label)}</a>
        </td></tr>
      </table>
      <p style="margin:0 0 24px;font-size:12px;line-height:1.5;color:#999999;text-align:center;">
        Falls der Knopf nicht funktioniert, kopieren Sie diesen Link in Ihren Browser:<br>
        <a href="${u}" style="color:#8B7355;word-break:break-all;">${u}</a>
      </p>`;
}

/** Eine Partner-Mail: Anrede, Text, Knopf, Zeilen nach dem Knopf, Gruß. `an` füllt die Fußzeile „versendet an“.
 *  `name` null ⇒ „Guten Tag,“ (unbestätigte Adresse: der Name stammt von wem auch immer das Formular
 *  ausgefüllt hat und darf nicht als Anrede in einer fremden Mailbox landen). */
function partnerMail(p: {
  an: string;
  name: string | null;
  betreff: string;
  vorschau: string;
  zeilen: string[];
  link?: { url: string; label: string };
  nachKnopf?: string[];
  basis: string;
}): EmailTemplate {
  const name = p.name?.trim();
  const anrede = name ? `Guten Tag ${name},` : 'Guten Tag,';
  const nach = p.nachKnopf ?? [];
  const content = [
    absatz(anrede),
    ...p.zeilen.map(absatz),
    p.link ? knopf(p.link.url, p.link.label) : '',
    ...nach.map(absatz),
    absatz(MAIL_TEXTE.gruss),
  ].join('\n');
  const html = getEmailLayout({ content, preheader: p.vorschau, siteUrl: p.basis, grund: MAIL_TEXTE.grund }).replace('{{EMAIL}}', esc(p.an));
  const text = [
    anrede,
    '',
    ...p.zeilen.flatMap((z) => [z, '']),
    ...(p.link ? [`${p.link.label}: ${p.link.url}`, ''] : []),
    ...nach.flatMap((z) => [z, '']),
    MAIL_TEXTE.gruss,
    '',
    'Primundus Deutschland',
    'www.primundus.de',
    '',
  ].join('\n');
  return { subject: p.betreff, html, text };
}

export interface PartnerEmpfaenger {
  name: string;
  email: string;
}

/** Anmeldelink. `name` nur bei bestätigter Adresse (lib/partner-server.ts anmeldelinkSenden), sonst
 *  null: Wer eine fremde Adresse anmeldet, bestimmt sonst den ersten Satz der Mail. */
export function anmeldelinkMail(partner: { name: string | null; email: string }, link: string, basis: string): EmailTemplate {
  const t = MAIL_TEXTE.anmeldelink;
  return partnerMail({
    an: partner.email,
    name: partner.name,
    betreff: t.betreff,
    vorschau: t.vorschau,
    zeilen: [t.text],
    link: { url: link, label: t.knopf },
    nachKnopf: [t.ignorieren],
    basis,
  });
}

export function freigeschaltetMail(partner: PartnerEmpfaenger, code: string, bereichUrl: string, basis: string): EmailTemplate {
  const t = MAIL_TEXTE.freigeschaltet;
  return partnerMail({ an: partner.email, name: partner.name, betreff: t.betreff, vorschau: t.vorschau, zeilen: [t.text(code)], link: { url: bereichUrl, label: t.knopf }, basis });
}

/** Nur Kennung und Tag, keine Namen, keine Pflegeangaben. */
export function neueAnfrageMail(partner: PartnerEmpfaenger, kennung: string, tag: string, bereichUrl: string, basis: string): EmailTemplate {
  const t = MAIL_TEXTE.neueAnfrage;
  return partnerMail({ an: partner.email, name: partner.name, betreff: t.betreff, vorschau: t.vorschau, zeilen: [t.text(kennung, tag)], link: { url: bereichUrl, label: t.knopf }, basis });
}

export function praemieFaelligMail(partner: PartnerEmpfaenger, kennung: string, betragCent: number, bereichUrl: string, basis: string): EmailTemplate {
  const t = MAIL_TEXTE.praemieFaellig;
  return partnerMail({ an: partner.email, name: partner.name, betreff: t.betreff, vorschau: t.vorschau, zeilen: [t.text(kennung, euro(betragCent))], link: { url: bereichUrl, label: t.knopf }, basis });
}

/** An das Team (info@primundus.de): Stammdaten des neuen Partners, Link zum Admin. */
export function teamAnmeldungMail(p: { name: string; email: string; art: string; erstelltAm: string; adminUrl: string }): EmailTemplate {
  const t = MAIL_TEXTE.teamAnmeldung;
  const subject = t.betreff(p.name.replace(/[\r\n]+/g, ' ').trim());
  const daten: Array<[string, string]> = [
    ['Name bzw. Firma', p.name],
    ['E-Mail', p.email],
    ['Art', p.art],
    ['Eingang', p.erstelltAm],
  ];
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto;">
      <div style="background-color: #5C4A32; color: white; padding: 16px 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">${esc(subject)}</h2>
      </div>
      <div style="border: 2px solid #5C4A32; border-top: none; border-radius: 0 0 8px 8px; padding: 20px;">
        <p style="margin: 0 0 14px; font-size: 14px; color: #222;">${esc(t.text)}</p>
        <table style="border-collapse: collapse; font-size: 14px; margin-bottom: 14px;">
          ${daten.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#666;white-space:nowrap;">${esc(k)}</td><td style="padding:4px 0;color:#222;">${esc(v)}</td></tr>`).join('')}
        </table>
        <p style="margin: 0;"><a href="${esc(p.adminUrl)}" style="display:inline-block;background:#5C4A32;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 16px;border-radius:6px;">${esc(t.knopf)}</a></p>
      </div>
    </div>`;
  const text = [subject, '', t.text, '', ...daten.map(([k, v]) => `${k}: ${v}`), '', `${t.knopf}: ${p.adminUrl}`].join('\n');
  return { subject, html, text };
}

// ─── Versandregel (Hauptschalter) ──────────────────────────────────────────

export type VersandPlan =
  | { senden: true; an: string; betreffPraefix: string }
  | { senden: false; grund: string };

/** aus ⇒ nichts; test ⇒ JEDE Partner-Mail an PARTNER_MAILS_TEST_AN mit Präfix „[TEST → echte@adresse]“,
 *  ohne Testadresse wird nichts gesendet (sichtbarer Fehler statt stillem Ersatz); live ⇒ echt.
 *  Muster ANREISE_MAILS (supabase/functions/detect-caregiver-events/anreise.ts). */
export function versandPlan(modus: ProgrammModus, an: string, testAn: string | undefined): VersandPlan {
  if (modus === 'aus') return { senden: false, grund: 'PARTNER_PROGRAMM=aus: keine Partner-Mails' };
  if (modus === 'test') {
    const ziel = (testAn ?? '').trim();
    if (!ziel) return { senden: false, grund: 'PARTNER_PROGRAMM=test, aber PARTNER_MAILS_TEST_AN fehlt: Mail nicht gesendet' };
    return { senden: true, an: ziel, betreffPraefix: `[TEST → ${an}] ` };
  }
  return { senden: true, an, betreffPraefix: '' };
}

/** Optionen für sendEmail: nie BCC (Anmeldelinks), Antworten an das Team-Postfach. */
export const PARTNER_SENDE_OPTIONEN = { skipBcc: true } as const;
