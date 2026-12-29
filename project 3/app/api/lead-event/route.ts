import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  sendEmail,
  getTeamNotificationTemplate,
  buildCustomerCaregiverMailWithInlinePhoto,
  getPatientDataSavedEmailTemplate,
  getOfferUpdatedEmailTemplate,
  type CaregiverDisplay,
  type CaregiverMailEvent,
  type EmailTemplate,
  type OfferInfo,
} from '@/lib/email';
import { buildVertragAttachmentPdf, formatSignedAtBerlin } from '@/lib/vertrag';
import { appendJobParam, PORTAL_BASIS } from '@/lib/portal-url';
import { sendezeitIso } from '@/lib/quiet-hours';
import { eingaengeDerBewerbung, erinnerungenSchonOffen, erinnerungsplan, reservierungsEnde } from '@/lib/erinnerungsplan';
import { TESTPHASE_EMPFAENGER, testphaseUmleitung } from '@/lib/portal-schutz';
import { ABSAGE_ABGEWAEHLT } from '@/lib/absage-mail-liste';
import { absageTeamMail } from '@/lib/absage-team-mail';
import { createHash, timingSafeEqual } from 'crypto';
import { kundenEmpfaenger } from '@/lib/empfaenger';
import { holeBewertungsStand } from '@/lib/bewertungen-stand';
import { MESSPUNKTE } from '@/lib/messpunkte';
import { oeffentlicheMetadata } from '@/lib/oeffentliche-ereignisse';
import { ABSCHLUSS_EREIGNISSE, mailAbmeldungAufheben, statusNachWiederOeffnen, wartendeAnfrageAbsenden } from '@/lib/wieder-oeffnen';

// Bridge endpoint: the CA-App portal reports customer milestones back to the
// kostenrechner lead so the Nachfass emails can branch. Token-authenticated —
// the magic-link token (leads.token) is the shared identifier between the
// kostenrechner and the portal.
//
// Side effects:
// - Internal team notification mails for `patient_data_saved` (once per lead)
//   and `caregiver_invited` (every invitation) — PR #106.
// - Customer mails for `caregiver_interest_shown` (Mail A: a caregiver liked
//   the lead in Mamamia) and `application_received` (Mail B: staff sent the
//   formal application document to the customer) — PR #109. Caregiver display
//   info travels in the event `metadata`; no DB dedupe, one mail per event.

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const ALLOWED_EVENTS = [
  'portal_opened',
  // Jedes Öffnen des Portals (auch aus Mails) — nicht dedupliziert, keine Mail,
  // kein Nachfass-Zweig. Misst die Rückkehr über Mail-Links (07.09.2026).
  'portal_reopened',
  // Registry #207: Portal geöffnet über den Link der Bestätigungsmail des Rechners (`&m=best`), gemeldet
  // VOR dem Laden des Angebots. Schreibt selbst kein Ereignis (eigener Zweig unten).
  'rechner_link_geoeffnet',
  'patient_data_saved',
  // Patientenbogen-Diagnose (2026-07-08): Schritt erreicht + Save-Fehler —
  // reine Analyse-Events, KEINE Team-Mail/Nachfass-Verzweigung.
  'patient_form_step',
  'patient_form_save_failed',
  // Einsatzort nicht auf einen Mamamia-location_id auflösbar — das Portal hat
  // deshalb GAR NICHT gespeichert (Registry #65), der Kunde hängt fest. Mit
  // Team-Mail, sonst erfährt es niemand.
  'patient_form_location_unresolved',
  'caregiver_invited',
  'caregiver_interest_shown',
  'caregiver_declined',          // Kunde hat eine Pflegekraft abgelehnt (matching ODER interest)
  'caregiver_declined_undone',   // Kunde hat die Ablehnung rückgängig gemacht
  'application_received',
  // PR #123: customer confirmed acceptance via AngebotPruefenModal step 2.
  // MVP path — Mamamia NOT notified, Primundus team gets a notification
  // email with the contract form data and handles contract paperwork
  // manually. Acceptance row persisted in lead_application_acceptances.
  'application_accepted_internal',
  // Mail C nachholen, wenn die Bridge nach dem Akzept ausgefallen ist (docs/mm-events-plan.md §7).
  // Nur mit Service-Key; läuft danach als application_accepted_internal weiter.
  'application_accepted_nachgeholt',
  'application_rejected',        // Kunde hat eine Bewerbung abgelehnt
  // Angebots-Anpassung (2026-07-15): der Berater hat preisrelevante Kundendaten
  // korrigiert und die Lead-Kalkulation wurde neu geschrieben (direkter
  // Service-Key-Write aus dem SA-Portal — bewusst NICHT über diesen Endpoint,
  // Token liegt beim Kunden). Event = Audit-Trail + optionale Kundenmail
  // (notify:false → nur Aufzeichnung, keine Mail).
  'offer_updated',
  // Anreisebonus der Familie aus dem SA-Portal { amount_old, amount_new, paid_by } — Kundenmail wie offer_updated.
  'bonus_updated',
  // Rückmeldung des Kunden zum Angebot (12.08.2026): EIN Tap im Portal —
  // „Passt so nicht" / „Noch nicht so weit" / „Wir wollen loslegen", dazu ein
  // optionales Detail (Grund bzw. Zeitpunkt) aus der Rückfrage. Reines
  // Analyse-/Team-Signal, KEINE Kundenmail und KEINE automatische
  // Statusänderung: „zu teuer" ist ein Berater-Fall (Angebots-Anpassung),
  // kein Abschied, und ein automatischer Sende-Stopp aus einem einzelnen Tap
  // wäre zu grob. NON_DEDUPED, weil die Antwort zweimal kommt (Tap, dann
  // Detail) und sich bei einem späteren Besuch ändern darf.
  'angebots_feedback',
  // Rueckmeldung von der Bewertungs-Seite (/feedback aus der Bewertungs-Mail).
  // Erster Tap und spaeteres Detail sind zwei Eintraege — wie angebots_feedback.
  'bewertungs_feedback',
  // Alarm-Policy (2026-07-21): Buchung unterschrieben, aber Mamamia-Sync
  // unvollständig (z.B. Bewerbung von der Agentur zurückgezogen ⇒
  // StoreConfirmation dauerhaft abgelehnt). Gesendet vom
  // detect-caregiver-events-Cron; TEAM-MAIL-ONLY — nie in
  // GET_PUBLIC_EVENT_TYPES, keine Kundenmail. Audit-Row in lead_events.
  'acceptance_sync_alarm',
  // Registry #52: Schritt 1 des Syncs (Kontakt-Rows LE/AG/KP) von Mamamia per
  // Validation abgelehnt ODER eine unbrauchbare E-Mail verworfen — die Buchung
  // läuft trotzdem, aber im Panel fehlen Kontaktdaten. Gelber Team-Hinweis,
  // gesendet aus _shared/acceptanceSync.ts (Bridge-T+0, Retry-Chain, Cron —
  // ein Ort). Dedupe HIER pro application_id über lead_events, Mail VOR dem
  // Insert (Registry #47: sonst frisst ein fehlgeschlagener Mailversand den
  // Alarm für immer). Kein Stempel mamamia_sync_alerted_at (gehört dem roten
  // Buchungs-Alarm). TEAM-MAIL-ONLY.
  'acceptance_contact_alarm',
  // Registry #119: detect-caregiver-events ({ mode: "anreise" }) meldet einen
  // vollständigen Anreise-Eintrag der Agentur in mamamia. Eigener Zweig in
  // handlePost (planeAnreise): Kundenmail über die Warteschlange, keine Team-Mail
  // (die Kopie geht per BCC an info@).
  'caregiver_arrival_scheduled',
  // Registry #221, #225: detect-caregiver-events meldet, dass die gebuchte Pflegekraft vor der Anreise abgesprungen
  // ist — sofort (Team-Mail) und nach 30 Minuten ohne neue Bewerbung (Kundenmail). Eigener Zweig in handlePost.
  'caregiver_cancelled',
  'caregiver_cancelled_customer_info',
  // Registry #123: unsichtbare Messpunkte des Portals (Profil geöffnet, Einladen getippt, Pop-ups, Kosten, Fragen,
  // Kalender). Reine Aufzeichnung — bewusst in KEINER Mail-Liste und ohne eigenen Zweig (lib/messpunkte.ts).
  ...MESSPUNKTE,
];
const TEAM_NOTIFY_EVENTS = [
  'patient_data_saved',
  // Martin, 12.08.2026: „ich will immer eine Antwort erhalten" — also bei
  // JEDER Rückmeldung eine Team-Mail, nicht nur bei „zu teuer". Das Portal
  // schickt den ersten Tap mit `notify: false` (stille Aufzeichnung als
  // Netz, falls der Kunde abbricht) und die endgültige Antwort normal —
  // sonst kämen zwei Mails pro Kunde.
  'angebots_feedback',
  // Rueckmeldung von der Bewertungs-Seite (/feedback aus der Bewertungs-Mail).
  // Erster Tap und spaeteres Detail sind zwei Eintraege — wie angebots_feedback.
  'bewertungs_feedback',
  'caregiver_invited',
  'caregiver_interest_shown',
  'application_received',
  'application_accepted_internal',
  // Der Kunde kann seinen Patientenbogen nicht abschliessen, weil Mamamia
  // seine PLZ nicht kennt. Ohne diese Mail merkt es niemand — und die
  // Nachfass-Kette schickt ihm weiter Erinnerungen an ein Profil, das das
  // System nicht annimmt (Registry #65).
  'patient_form_location_unresolved',
];
// Events, die in der Team-Mail einen Pflegekraft-Namen anzeigen sollen.
// Liest caregiver_name aus dem Event-Metadata und steckt ihn als
// additionalData in getTeamNotificationTemplate.
const TEAM_NOTIFY_CAREGIVER_EVENTS = new Set([
  'caregiver_invited',
  'caregiver_interest_shown',
  'application_received',
]);
const TEAM_NOTIFY_RECIPIENT = 'info@primundus.de';
// Version des Vertragstextes — gepinnt in der Acceptance-Row. Der §§-Text lebt
// im Code (lib/vertrag.ts); ohne Version würden alte Verträge nach einer
// Textänderung mit NEUEM Wortlaut re-rendern. Bump NUR mit bewusster
// Textänderung (alten Text dann als eingefrorene Version behalten).
const CONTRACT_VERSION = 'v1.2';
// Zusätzliche BCC-Empfänger NUR für die Accept-/Buchungs-Team-Mail
// (application_accepted_internal). Andere Team-Notifications behalten den
// Default-BCC (SMTP_BCC = info@primundus.de,info@mamamia.app). Kommasepariert.
const ACCEPT_TEAM_NOTIFY_EXTRA_BCC =
  'm.kepinski@mamamia.app,marta.kapcio@vitanas.pl,kamila.bilska-wabik@vitanas.pl';
// Events, die KEINEN DB-Dedupe verwenden — pro Auftreten ein Eintrag und
// (falls eine Mail dranhängt) eine Mail. Mehrere Pflegekräfte können Interesse
// zeigen, mehrere Bewerbungen können auf einen Lead landen.
const NON_DEDUPED_EVENTS = new Set([
  'portal_reopened',             // jedes Öffnen zählt — Mail-Rückkehrer messen (07.09.2026)
  'caregiver_invited',
  'caregiver_interest_shown',
  'caregiver_declined',
  'caregiver_declined_undone',
  'application_received',
  'application_rejected',
  'offer_updated',               // Preis kann mehrfach angepasst werden
  'bonus_updated',               // Bonus auch
  'acceptance_sync_alarm',      // jeder Alarm-Versuch wird aufgezeichnet
  'angebots_feedback',           // Tap + Detail = zwei Einträge; darf sich später ändern
  'bewertungs_feedback',         // Tap + Detail = zwei Einträge (Bewertungs-Seite)
  // Jede abgelehnte PLZ zählt: korrigiert der Kunde „50348" zu „50384" (auch
  // falsch), wäre der zweite Versuch sonst stumm und das Team sähe für immer
  // nur den ersten.
  'patient_form_location_unresolved',
  // Jeder erreichte Schritt des Patientenbogens (metadata.step, 0-basiert:
  // 1 = „Pflegebedarf", 2 = „Einsatzort & Start", 3 = „Wünsche & Aufgaben").
  // Der Dedupe prüft nur (Lead, Typ), also blieb bis Registry #109 nur der
  // ERSTE Schritt je Lead stehen — wo im Bogen abgebrochen wird, war nicht
  // messbar. Keine Mail: weder in TEAM_NOTIFY_EVENTS noch in
  // CUSTOMER_MAIL_EVENTS. Das Portal meldet jeden Schritt einmal je Sitzung.
  'patient_form_step',
  // Registry #123: jeder Messpunkt zählt (Profil/Einladen je Pflegekraft, Fragen je Frage) — der Dedupe hier prüft nur
  // (Lead, Typ) und ließe je Lead nur den ersten stehen. Keine Mail, das Portal meldet jeden einmal je Sitzung.
  ...MESSPUNKTE,
]);
// Customer-facing Mails (an die Lead-Email) je Event. Trigger sind die neuen
// Caregiver-Lifecycle-Events; das eigentliche Hooking aus Mamamia kommt
// separat — der Endpoint nimmt die Events bereits entgegen.
const CUSTOMER_MAIL_EVENTS = new Set([
  'patient_data_saved',          // Mail D — Pflegedaten erfasst, Action-CTA "Pflegekräfte einladen"
  'caregiver_interest_shown',    // Mail A
  'application_received',        // Mail B
  'application_accepted_internal', // Mail C
  'offer_updated',               // Aktualisiertes Angebot (alt → neu Preis)
  'bonus_updated',               // dieselbe Mail mit dem Anreisebonus
]);

// Transaktionale Mails, die den Abmelde-Status ignorieren: der Kunde hat die
// Aktion selbst ausgelöst (Buchung) bzw. muss sie zwingend erfahren
// (Preisänderung seines Angebots) — das ist keine Werbe-/Nurture-Mail.
const TRANSACTIONAL_MAIL_EVENTS = new Set([
  'application_accepted_internal',
  'offer_updated',
  'bonus_updated',
]);

// ─── Acceptance-Sync-Alarm (2026-07-21) ────────────────────────────────────
// "Nie możemy mieć sytuacji, gdzie klient myśli że zlecenie jest obstawione,
// a nie jest" (Michał). Zwei Auslöser, EIN Mail-Kanal (Team):
//   a) T+0: der synchrone sync-acceptance-Call meldet einen PERMANENTEN
//      StoreConfirmation-Fehler (Mamamia lehnt deterministisch ab, z.B.
//      Bewerbung von der Agentur zurückgezogen) → Alarm sofort aus der Bridge.
//   b) Cron: Row nach Retry weiter unbestätigt und >5 Min alt (bzw. PDF >24h)
//      → Cron POSTet Event acceptance_sync_alarm hierher; die Mail ist die
//      Antwort-Bedingung (Fehler ⇒ 502 ⇒ Cron stempelt nicht ⇒ Re-Alarm).

interface AcceptanceAlarmInfo {
  application_id: number | string;
  caregiver_id?: number | string | null;
  caregiver_name?: string | null;
  confirmed: boolean;
  pdf_uploaded: boolean;
  permanent: boolean;
  /**
   * Registry #82: wir haben gestempelt, aber Mamamia zeigt die Confirmation
   * NICHT am Job dieser Bewerbung (Upload-Bramka hat nachgelesen). Buchungs-
   * Problem trotz confirmed=true — eigener roter Fall, nicht der bernsteinfarbene
   * "PDF fehlt"-Fall, dessen Text ausdrücklich "kein Kundenrisiko" behauptet.
   */
  booking_not_visible?: 'not_processed' | 'foreign_confirmation' | null;
  /**
   * Registry #88: Mamamia hat UNSERE Vertragsdaten abgelehnt (alle
   * Validation-Keys unter contract_patient.* / contract_contact.*, z. B. die
   * Anrede). Die Bewerbung ist dann sehr wahrscheinlich in Ordnung — der Mail-
   * Text darf nicht „von der Agentur zurückgezogen" behaupten. Die Edge Function
   * klassifiziert nach Struktur; hier wird nur verzweigt.
   */
  ursache?: 'vertragsdaten' | null;
  error?: string | null;
  age_minutes?: number | null;
  source: 'bridge' | 'cron' | 'sync-retry' | string;
}

interface ContactAlarmInfo {
  application_id: number | string;
  caregiver_id?: number | string | null;
  error?: string | null;
  dropped: string[];
  dropped_values: Record<string, string>;
  confirmed: boolean;
}

// Gelber Hinweis (Registry #52): Buchung steht (oder läuft), aber die
// Kontakt-Rows aus dem Vertragsformular sind NICHT in Mamamia gelandet.
function buildAcceptanceContactAlarmTemplate(lead: any, info: ContactAlarmInfo): EmailTemplate {
  const kunde = [lead.vorname, lead.nachname].filter(Boolean).join(' ') || lead.email || lead.id;
  const subject = `⚠️ Kontaktdaten nicht in Mamamia übernommen — ${kunde} (Bewerbung ${info.application_id})`;
  const feld: Record<string, string> = { 'le.email': 'E-Mail Leistungsempfänger', 'ag.email': 'E-Mail Auftraggeber', 'kp.email': 'E-Mail Kontaktperson' };
  const lage = 'Der Kunde hat die Buchung im Portal abgeschlossen. Die Buchung selbst (Confirmation) ist davon NICHT betroffen'
    + (info.confirmed ? ' und in Mamamia bestätigt.' : ' — sie wird separat synchronisiert.')
    + ' Aber: die drei Personen aus dem Vertragsformular (Leistungsempfänger / Auftraggeber / Kontaktperson) konnten nicht oder nicht vollständig in den Mamamia-Kunden geschrieben werden.';
  const ursache = info.error
    ? `Mamamia hat den Schreibvorgang der Kontaktdaten abgelehnt: ${info.error}`
    : `Vom Kunden eingegebene E-Mail-Adressen waren unbrauchbar und wurden NICHT übertragen: ${info.dropped.map((d) => feld[d] ?? d).join(', ')}.`;
  const daten: Array<[string, string]> = [
    ['Kunde', String(kunde)],
    ['E-Mail (Lead)', String(lead.email ?? '—')],
    ['Telefon', String(lead.telefon ?? '—')],
    ['Lead-ID', String(lead.id)],
    ['Bewerbung (application_id)', String(info.application_id)],
    ['Pflegekraft', info.caregiver_id != null ? `ID ${info.caregiver_id}` : '—'],
    ...info.dropped.map((d): [string, string] => [`Verworfen: ${feld[d] ?? d}`, info.dropped_values[d] ?? '—']),
    ['Mamamia-Fehler', info.error || '—'],
  ];
  const schritte = [
    'SA-Portal → Kunde öffnen: Vertrags-/Rechnungsperson und Kontaktperson prüfen.',
    'Fehlende Felder (v.a. E-Mail) aus der Buchungs-Team-Mail manuell nachtragen.',
  ];
  const text = [subject, '', lage, '', ursache, '', 'Daten:', ...daten.map(([k, v]) => `- ${k}: ${v}`), '', 'Bitte prüfen:', ...schritte.map((s, i) => `${i + 1}. ${s}`)].join('\n');
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto;">
      <div style="background-color: #d97706; color: white; padding: 16px 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">${subject}</h2>
      </div>
      <div style="border: 2px solid #d97706; border-top: none; border-radius: 0 0 8px 8px; padding: 20px;">
        <p style="margin-top: 0;"><strong>${lage}</strong></p>
        <p>${ursache}</p>
        <table style="border-collapse: collapse; width: 100%; font-size: 14px;">
          ${daten.map(([k, v]) => `<tr><td style="padding: 4px 8px; border: 1px solid #e5e7eb; background: #f9fafb; white-space: nowrap;">${k}</td><td style="padding: 4px 8px; border: 1px solid #e5e7eb;">${v}</td></tr>`).join('')}
        </table>
        <p style="margin-bottom: 4px;"><strong>Bitte prüfen:</strong></p>
        <ol style="margin-top: 4px;">${schritte.map((s) => `<li>${s}</li>`).join('')}</ol>
      </div>
    </div>
  `;
  return { subject, html, text };
}

function buildAcceptanceSyncAlarmTemplate(lead: any, info: AcceptanceAlarmInfo): EmailTemplate {
  const kunde = [lead.vorname, lead.nachname].filter(Boolean).join(' ') || lead.email || lead.id;
  const confirmCase = !info.confirmed;
  // Registry #82 (Fall Berg): confirmed=true heisst nur, dass WIR gestempelt
  // haben. Sagt die Upload-Bramka, dass Mamamia die Confirmation nicht am Job
  // zeigt, ist das Kundenrisiko wie im confirmCase — also rot, nicht bernstein.
  const bookingCase = !confirmCase && !!info.booking_not_visible;
  const rot = confirmCase || bookingCase;
  const subject = confirmCase
    ? `🚨 ALARM: Buchung OHNE Mamamia-Bestätigung — ${kunde} (Bewerbung ${info.application_id})`
    : bookingCase
      ? `🚨 ALARM: Buchung nicht in Mamamia sichtbar — ${kunde} (Bewerbung ${info.application_id})`
      : `⚠️ ALARM: Vertrags-PDF fehlt in Mamamia — ${kunde} (Bewerbung ${info.application_id})`;

  const lage = confirmCase
    ? 'Der Kunde hat die Buchung im Portal abgeschlossen (Unterschrift + Bestätigungsseite), aber in Mamamia existiert KEINE verbindliche Confirmation für diese Bewerbung. Der Kunde glaubt an eine Buchung, die aktuell nicht besteht.'
    : bookingCase
      ? 'Der Akzept wurde an Mamamia gesendet und bei uns als erledigt gestempelt — beim Nachlesen zeigt Mamamia die Confirmation aber NICHT am Job dieser Bewerbung. Der Kunde hat die Buchungs-Mail bekommen; in Mamamia bestätigt sie nichts.'
      : 'Die Buchung ist in Mamamia bestätigt, aber der signierte Vertrag (PDF) konnte seit über 24 Stunden nicht hochgeladen werden. Kein unmittelbares Kundenrisiko — das Vertragsarchiv in Mamamia ist aber unvollständig.';
  const ursache = confirmCase
    ? (info.permanent && info.ursache === 'vertragsdaten'
        ? 'Mamamia hat den Akzept abgelehnt, weil UNSERE Vertragsdaten nicht angenommen wurden (welches Feld: siehe „Mamamia-Fehler" unten). Die Bewerbung selbst ist davon nicht betroffen und sehr wahrscheinlich noch offen. Automatische Wiederholungen ändern nichts — die Daten bleiben dieselben.'
        : info.permanent
        ? 'Mamamia hat den Akzept DAUERHAFT abgelehnt — wahrscheinlichste Ursache: die Bewerbung wurde von der Agentur zurückgezogen oder existiert nicht mehr. Automatische Wiederholungen ändern daran nichts.'
        : 'Der automatische Sync schlägt bisher fehl (transienter Fehler). Weitere automatische Versuche laufen alle 15 Minuten weiter — dieser Alarm kommt trotzdem, damit niemand auf den Automatismus wartet.')
    : bookingCase
      ? (info.booking_not_visible === 'foreign_confirmation'
          ? 'Der gespeicherte Confirmation-Stempel gehört zu einer ANDEREN Bewerbung bzw. einem anderen Job (Registry #78). Der Vertrag wurde deshalb NICHT hochgeladen — sonst würde die fremde Confirmation umgehängt.'
          : 'Mamamia hat die Confirmation auch nach mehreren Versuchen nicht am Job veröffentlicht. Entweder verarbeitet Mamamia sie noch nicht, oder sie ist dort gar nicht angekommen.')
      : 'Der Upload-Schritt (StoreFile/UpdateConfirmation bzw. das PDF-Rendering) schlägt wiederholt fehl — Details in den Supabase-Logs (sync-acceptance / detect-caregiver-events).';
  const schritte = confirmCase && info.permanent && info.ursache === 'vertragsdaten'
    ? [
        'SA-Portal → Kunde → Bewerbung öffnen und die Annahme manuell durchführen; das abgelehnte Feld dort von Hand setzen.',
        'Nur bei Unklarheit den Kunden anrufen (z. B. Anrede, wenn ein Ehepaar betreut wird).',
      ]
    : confirmCase
    ? [
        'SA-Portal → Kunde → Bewerbung öffnen: existiert sie noch, welcher Status?',
        'Bewerbung zurückgezogen/weg: Kunden SOFORT kontaktieren — er wartet auf eine Pflegekraft, die nicht kommt.',
        'Bewerbung in Ordnung: Annahme manuell im SA-Portal durchführen.',
      ]
    : bookingCase
      ? [
          'SA-Portal → Kunde → Job der Bewerbung öffnen: ist dort eine verbindliche Buchung eingetragen?',
          'Keine Buchung: Annahme manuell im SA-Portal durchführen — der Kunde wartet auf eine Pflegekraft.',
          'Buchung vorhanden: Stempel (mamamia_confirmation_id) der Zeile prüfen — er zeigt auf die falsche Confirmation.',
        ]
      : [
          'Supabase-Logs (sync-acceptance / detect-caregiver-events) prüfen.',
          'Notfalls Vertrag aus der Buchungs-Team-Mail manuell in Mamamia hochladen.',
        ];

  const daten: Array<[string, string]> = [
    ['Kunde', String(kunde)],
    ['E-Mail', String(lead.email ?? '—')],
    ['Telefon', String(lead.telefon ?? '—')],
    ['Lead-ID', String(lead.id)],
    ['Bewerbung (application_id)', String(info.application_id)],
    ['Pflegekraft', [info.caregiver_name, info.caregiver_id != null ? `(ID ${info.caregiver_id})` : null].filter(Boolean).join(' ') || '—'],
    ['Mamamia-Fehler', info.error || '—'],
    ['Alter der Buchung', info.age_minutes != null ? `${info.age_minutes} Min` : '—'],
    ['Alarm-Quelle', info.source === 'bridge' ? 'sofort (synchroner Sync)' : 'Cron (detect-caregiver-events)'],
  ];

  const text = [
    subject,
    '',
    lage,
    '',
    ursache,
    '',
    'Daten:',
    ...daten.map(([k, v]) => `- ${k}: ${v}`),
    '',
    'Bitte SOFORT prüfen:',
    ...schritte.map((s, i) => `${i + 1}. ${s}`),
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto;">
      <div style="background-color: ${rot ? '#dc2626' : '#d97706'}; color: white; padding: 16px 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">${subject}</h2>
      </div>
      <div style="border: 2px solid ${rot ? '#dc2626' : '#d97706'}; border-top: none; border-radius: 0 0 8px 8px; padding: 20px;">
        <p style="margin-top: 0;"><strong>${lage}</strong></p>
        <p>${ursache}</p>
        <table style="border-collapse: collapse; width: 100%; font-size: 14px;">
          ${daten.map(([k, v]) => `<tr><td style="padding: 4px 8px; border: 1px solid #e5e7eb; background: #f9fafb; white-space: nowrap;">${k}</td><td style="padding: 4px 8px; border: 1px solid #e5e7eb;">${v}</td></tr>`).join('')}
        </table>
        <p style="margin-bottom: 4px;"><strong>Bitte SOFORT prüfen:</strong></p>
        <ol style="margin-top: 4px;">
          ${schritte.map((s) => `<li>${s}</li>`).join('')}
        </ol>
      </div>
    </div>
  `;

  return { subject, html, text };
}

// Mail + (bei Erfolg) Alarm-Stempel + Audit-Row. Mail-Fehler ⇒ {ok:false,
// error} und KEIN Stempel — der Cron re-alarmiert beim nächsten Lauf. Der
// Fehlertext wandert in die 502-Antwort (Diagnose ohne Render-Log-Zugriff).
async function raiseAcceptanceSyncAlarm(
  supabase: any,
  lead: any,
  info: AcceptanceAlarmInfo,
): Promise<{ ok: boolean; error?: string }> {
  const template = buildAcceptanceSyncAlarmTemplate(lead, info);
  const res = await sendEmail(TEAM_NOTIFY_RECIPIENT, template, undefined, {
    extraBcc: ACCEPT_TEAM_NOTIFY_EXTRA_BCC,
  });
  if (!res.success) {
    console.error(`acceptance alarm mail failed (lead=${lead.id}, app=${info.application_id}):`, res.error);
    return { ok: false, error: res.error };
  }
  const appIdNum = Number(info.application_id);
  if (Number.isFinite(appIdNum)) {
    const { error: stampErr } = await supabase
      .from('lead_application_acceptances')
      .update({ mamamia_sync_alerted_at: new Date().toISOString() })
      .eq('lead_id', lead.id)
      .eq('application_id', appIdNum);
    if (stampErr) console.error('mamamia_sync_alerted_at stamp failed:', stampErr.message);
  }
  return { ok: true };
}

// ─── EIN kanonischer Vertrags-PDF (Michał 2026-07-21) ──────────────────────
// „Generować 1 PDF, wysyłać go do klienta, do nas i na serwer. 1 i ten sam,
// niezmieniany plik." — Der Vertrag wird GENAU EINMAL gerendert (beim Akzept),
// als Bytes im Storage-Bucket `contracts/<lead>/<app>.pdf` abgelegt und von
// dort überall identisch verwendet: Mail C (Kunde), Team-Mail, Mamamia-Upload
// (sync-acceptance/Cron) und Portal-Vertragskasten (/api/contract-pdf).
// Zeitstempel auf dem Dokument = Server-Moment der Unterschrift (signed_at)
// in Europe/Berlin — nie Browser-Label, nie Render-Zeit, nie UTC.
const CONTRACT_BUCKET = 'contracts';
const CONTRACT_FILENAME = 'Betreuungsvertrag_Primundus.pdf';

function contractObjectPath(leadId: string, applicationId: number): string {
  return `${leadId}/${applicationId}.pdf`;
}

type ContractAttachment = { filename: string; content: Buffer | string; contentType: string };

async function downloadCanonicalContractPdf(
  supabase: any,
  leadId: string,
  applicationId: number,
): Promise<Buffer | null> {
  try {
    const { data, error } = await supabase.storage
      .from(CONTRACT_BUCKET)
      .download(contractObjectPath(leadId, applicationId));
    if (error || !data) return null;
    const buf = Buffer.from(await data.arrayBuffer());
    return buf.subarray(0, 5).toString('latin1') === '%PDF-' ? buf : null;
  } catch {
    return null;
  }
}

// Kanon holen oder (einmalig) erzeugen: Bucket-Hit ⇒ exakt diese Bytes.
// Miss ⇒ EIN Render mit kanonischem signed_at-Label, echte PDFs landen im
// Bucket + sha256 in der Acceptance-Row. HTML-Fallback (Chromium down) wird
// NIE gespeichert — Mail bekommt ihn als Notlösung, der Kanon entsteht dann
// beim Cron-Retry über /api/contract-pdf (der ebenfalls Bucket-first liest).
async function getOrCreateCanonicalContract(
  supabase: any,
  leadId: string,
  applicationId: number | null,
  snapshot: Record<string, unknown>,
  signaturName: string,
  signedAtIso: string | null,
  legacyLabel: string | null,
): Promise<ContractAttachment | null> {
  if (applicationId != null) {
    const cached = await downloadCanonicalContractPdf(supabase, leadId, applicationId);
    if (cached) {
      return { filename: CONTRACT_FILENAME, content: cached, contentType: 'application/pdf' };
    }
  }
  let attachment: ContractAttachment;
  try {
    attachment = await buildVertragAttachmentPdf(snapshot as any, {
      signaturName,
      signedAt: (signedAtIso ? formatSignedAtBerlin(signedAtIso) : undefined) ?? legacyLabel ?? undefined,
      auditNote: 'Vertragsversion v1.2',
    });
  } catch (e) {
    console.error('buildVertragAttachmentPdf failed:', e instanceof Error ? e.message : String(e));
    return null;
  }
  const isRealPdf =
    attachment.contentType.startsWith('application/pdf') &&
    Buffer.isBuffer(attachment.content) &&
    attachment.content.subarray(0, 5).toString('latin1') === '%PDF-';
  if (isRealPdf && applicationId != null) {
    const bytes = attachment.content as Buffer;
    // upsert:false (hardening, Registry #27): istniejący kanon NIGDY nie
    // jest nadpisywany świeżym renderem. Wcześniejsze upsert:true mogło po
    // transient-fail downloadu podmienić bajty, które klient dostał mailem
    // i które leżą w Mamamii — od zmiany renderera (pdfkit vs puppeteer)
    // taka podmiana byłaby dodatkowo widoczna. Konflikt ⇒ re-download i
    // zwrot ISTNIEJĄCYCH bajtów; ponowny fail ⇒ świeży render idzie TYLKO
    // do maila (bez uploadu i bez stempla sha — kanon nietknięty).
    const { error: upErr } = await supabase.storage
      .from(CONTRACT_BUCKET)
      .upload(contractObjectPath(leadId, applicationId), bytes, {
        contentType: 'application/pdf',
        upsert: false,
      });
    if (upErr) {
      const isConflict = /exists|duplicate|409/i.test(upErr.message ?? '');
      if (isConflict) {
        const existing = await downloadCanonicalContractPdf(supabase, leadId, applicationId);
        if (existing) {
          return { filename: CONTRACT_FILENAME, content: existing, contentType: 'application/pdf' };
        }
      }
      console.error('contract canonical upload failed:', upErr.message ?? String(upErr));
    } else {
      const sha = createHash('sha256').update(bytes).digest('hex');
      const { error: shaErr } = await supabase
        .from('lead_application_acceptances')
        .update({ pdf_sha256: sha })
        .eq('lead_id', leadId)
        .eq('application_id', applicationId);
      if (shaErr) console.error('pdf_sha256 stamp failed:', shaErr.message);
    }
  }
  return attachment;
}

function extractCaregiverDisplay(metadata: any): CaregiverDisplay | null {
  if (!metadata || typeof metadata !== 'object') return null;
  // Accept both snake_case (matches CA-app `reportLeadEvent` payload) and
  // camelCase keys (matches existing CaregiverDisplay type) — defensive
  // because the caller (Mamamia hook, CA-app, manual test) might vary.
  const name = metadata.caregiver_name ?? metadata.caregiverName;
  if (!name || typeof name !== 'string' || !name.trim()) return null;
  return {
    name: name.trim(),
    badgeLevel: metadata.caregiver_badge_level ?? metadata.badgeLevel,
    yearsExperience: metadata.caregiver_years_experience ?? metadata.yearsExperience,
    einsatzCount: metadata.caregiver_einsatz_count ?? metadata.einsatzCount,
    age: metadata.caregiver_age ?? metadata.age,
    germanLevel: metadata.caregiver_german_level ?? metadata.germanLevel,
    photoUrl: metadata.caregiver_photo_url ?? metadata.photoUrl,
    aboutText: metadata.caregiver_about_text ?? metadata.aboutText,
  };
}

// Konditionen einer Bewerbung aus der Event-Metadata (von
// detect-caregiver-events gesetzt). Nur für application_received relevant —
// fehlt bei Interesse/Buchung, dann undefined.
function extractOffer(metadata: any): OfferInfo | undefined {
  if (!metadata || typeof metadata !== 'object') return undefined;
  const salary = metadata.offer_salary ?? metadata.offerSalary;
  const arrivalAt = metadata.offer_arrival_at ?? metadata.offerArrivalAt;
  const departureAt = metadata.offer_departure_at ?? metadata.offerDepartureAt;
  const arrivalFee = metadata.offer_arrival_fee ?? metadata.offerArrivalFee;
  const departureFee = metadata.offer_departure_fee ?? metadata.offerDepartureFee;
  if (salary == null && arrivalAt == null && departureAt == null && arrivalFee == null && departureFee == null) {
    return undefined;
  }
  return {
    salary: salary ?? null,
    arrivalAt: arrivalAt ?? null,
    departureAt: departureAt ?? null,
    arrivalFee: arrivalFee ?? null,
    departureFee: departureFee ?? null,
  };
}

function buildPortalUrl(lead: { token?: string | null }): string {
  const portalBase = PORTAL_BASIS;
  if (!portalBase || !lead.token) return '';
  return `${portalBase.replace(/\/$/, '')}/?token=${encodeURIComponent(lead.token)}`;
}

// appendJobParam (Multi-Job-Deeplink) importiert aus '@/lib/portal-url' —
// pure Modul, dort auch die Doku + der Hinweis aufs Edge-Fn-Duplikat.

// mamamia_job_offer_id (int, aus dem Event) → lead_jobs.id (uuid, was das
// Portal in ?job= erwartet). Fail-soft: kein Wiersz (Job noch nicht im
// Mirror — sollte seit dem Upsert-Vorziehen in detect selten sein) ⇒ null ⇒
// plain Link; der landet seit #406 ohnehin auf dem neuesten geplanten Job.
async function resolveLeadJobUuid(
  supabase: any,
  leadId: string,
  mamamiaJobOfferId: number | null,
): Promise<string | null> {
  if (mamamiaJobOfferId == null) return null;
  try {
    const { data } = await supabase
      .from('lead_jobs')
      .select('id')
      .eq('lead_id', leadId)
      .eq('mamamia_job_offer_id', mamamiaJobOfferId)
      .maybeSingle();
    return typeof data?.id === 'string' ? data.id : null;
  } catch (e) {
    console.warn('resolveLeadJobUuid failed:', e instanceof Error ? e.message : String(e));
    return null;
  }
}

// Server-zu-Server-Aufrufe (detect-caregiver-events) tragen den Service-Key als Bearer.
// Der Rest der Bridge ist per Lead-Token offen (Portal) — das Nachholen von Mail C nicht.
function istServiceRole(request: NextRequest): boolean {
  if (!supabaseServiceKey) return false;
  const geliefert = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(geliefert);
  const b = Buffer.from(supabaseServiceKey);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Plant Reaktions-Reminder nach dem ursprünglichen caregiver_interest_shown
// bzw. application_received-Event. Pflegekraft-Metadata wird mitgespeichert,
// damit die Edge Function beim Versand die richtige Mail bauen kann.
//
// caregiver_interest_shown → 1 Reminder nach 1h (interest_reminder).
// application_received → drei Erinnerungen vom Ende der Reservierung aus gerechnet
// (lib/erinnerungsplan.ts, Vorschau v2 26.09.2026): Ende − 52 h, − 24 h, − 8 h, nie
// nachts, die letzte sicher vor der automatischen Absage. Jede Zeile trägt
// `reserviert_bis` (seit Registry #197 nur noch für die Stopp-Regeln und den Wochentag
// des Eingangs; die Mail nennt keinen Countdown mehr), und `application_id`
// (Registry #136), damit Versand und Planung DIESE Bewerbung von einer früheren
// derselben Pflegekraft unterscheiden. Abbruch beim Versand (Edge Function):
// Reaktion auf die Bewerbung, beauftragt / nicht interessiert, Reservierung
// abgelaufen (stopRegeln.ts).
const REMINDER_DELAY_INTEREST_MIN = 60;

async function scheduleReactionReminder(
  supabaseAdmin: any,
  leadId: string,
  recipientEmail: string,
  triggerEvent: 'caregiver_interest_shown' | 'application_received',
  caregiver: CaregiverDisplay,
  caregiverId: number | string | undefined,
  jobOfferId: number | null,
  // Rohwert der Deutsch-Stufe aus der Event-Metadata. Muss durchgereicht
  // werden: das `metadata` des Requests ist in dieser Funktion nicht in
  // Reichweite — der Griff danach traf die lokale Konstante unten und
  // damit sich selbst (ReferenceError zur Laufzeit, Build-Stopp).
  germanySkillRoh: unknown,
  // Registry #136: mamamia application_id aus dem application_received-Ereignis.
  applicationId: number | string | null = null,
): Promise<void> {
  // Pflegekraft-Snapshot für den Mail-Build beim Versand. Photo-URL ist
  // eine presigned S3-URL mit 30 Min Gültigkeit — beim 1h/4h/12h-Reminder
  // also bereits abgelaufen. Edge Function versucht trotzdem einen Inline-
  // Fetch und fällt sauber auf Initialen-Avatar zurück wenn S3 mit 403
  // antwortet (PR #142/#148-Pattern).
  const metadata = {
    caregiver_id: caregiverId,
    caregiver_name: caregiver.name,
    caregiver_badge_level: caregiver.badgeLevel ?? null,
    caregiver_years_experience: caregiver.yearsExperience ?? null,
    caregiver_einsatz_count: caregiver.einsatzCount ?? null,
    caregiver_age: caregiver.age ?? null,
    // Rohwert mitschleifen, damit der Versand frisch beschriften kann
    // (Schnappschuss-Falle wie Registry-Bug #34).
    caregiver_germany_skill: germanySkillRoh ?? null,
    caregiver_german_level: caregiver.germanLevel ?? null,
    caregiver_photo_url: caregiver.photoUrl ?? null,
    caregiver_about_text: caregiver.aboutText ?? null,
    trigger_event: triggerEvent,
    // Multi-Job: which job this reminder belongs to (for future per-job
    // reminder handling; cancellation logic unchanged for now).
    mamamia_job_offer_id: jobOfferId,
    // Registry #136: die Bewerbung, an die erinnert wird (nur application_received).
    ...(triggerEvent === 'application_received' && applicationId != null ? { application_id: applicationId } : {}),
  };

  let zeilen: { emailType: string; scheduledFor: string; extra?: Record<string, unknown> }[];
  if (triggerEvent === 'caregiver_interest_shown') {
    // Nachtruhe (Martin, 19.08.): zwischen 21:00 und 08:00 Berliner Zeit auf 8:00.
    zeilen = [{ emailType: 'interest_reminder', scheduledFor: sendezeitIso(new Date(Date.now() + REMINDER_DELAY_INTEREST_MIN * 60 * 1000)) }];
  } else {
    // Ende der Reservierung wie Server und Portal: frühester echter Eingang DIESER Bewerbung
    // (ohne application_id: des Paars, wie bisher).
    const ende = await reservierungsEndeFuer(supabaseAdmin, leadId, caregiverId, jobOfferId, applicationId);
    // Schon geplant (dieselbe Bewerbung kam erneut an)? Dann nichts doppelt einplanen. Offene
    // Zeilen einer FRÜHEREN Bewerbung derselben Kraft zählen nicht (Registry #136) — die neue
    // Bewerbung bekommt ihre eigenen Erinnerungen.
    const { data: offen } = await supabaseAdmin
      .from('scheduled_emails')
      .select('id, metadata')
      .eq('lead_id', leadId)
      .eq('status', 'pending')
      .like('email_type', 'application_erinnerung_%')
      .filter('metadata->>caregiver_id', 'eq', String(caregiverId ?? ''));
    if (erinnerungenSchonOffen((offen ?? []) as { metadata?: Record<string, unknown> | null }[], applicationId)) return;
    zeilen = erinnerungsplan(ende, new Date()).map((z) => ({
      emailType: z.emailType,
      scheduledFor: z.scheduledFor.toISOString(),
      extra: { reserviert_bis: ende.toISOString() },
    }));
  }

  for (const { emailType, scheduledFor, extra } of zeilen) {
    try {
      await supabaseAdmin.from('scheduled_emails').insert({
        lead_id: leadId,
        email_type: emailType,
        recipient_email: recipientEmail,
        scheduled_for: scheduledFor,
        status: 'pending',
        metadata: { ...metadata, ...(extra ?? {}) },
      });
    } catch (e) {
      // Fire-and-forget — falls das Scheduling fehlschlägt, sollen weder
      // die ursprüngliche Mail (A/B) noch die anderen Erinnerungen blockiert sein.
      console.error(`scheduleReactionReminder ${emailType} failed:`, e instanceof Error ? e.message : String(e));
    }
  }
}

/** Ende der Reservierung einer Bewerbung: frühester echter (nicht `seeded`)
 *  application_received DIESER Bewerbung (Registry #136) + 72 h, abgerundet. Ohne
 *  application_id wie bisher des Paars (Pflegekraft, Job); jobfreie Ereignisse zählen
 *  mit (Altbestand, ein Job). Ohne Treffer: ab jetzt. */
async function reservierungsEndeFuer(
  supabaseAdmin: any, leadId: string, caregiverId: number | string | undefined, jobOfferId: number | null,
  applicationId: number | string | null = null,
): Promise<Date> {
  try {
    const { data } = await supabaseAdmin
      .from('lead_events')
      .select('created_at, metadata')
      .eq('lead_id', leadId)
      .eq('event_type', 'application_received')
      .filter('metadata->>caregiver_id', 'eq', String(caregiverId ?? ''));
    const anker = eingaengeDerBewerbung(
      (data ?? []) as { created_at: string; metadata?: Record<string, unknown> | null }[],
      { jobOfferId, applicationId },
    );
    const ende = reservierungsEnde(anker);
    if (ende) return ende;
  } catch (e) {
    console.warn('reservierungsEndeFuer failed:', e instanceof Error ? e.message : String(e));
  }
  return reservierungsEnde([Date.now()])!;
}

/** „Reservierung abgelaufen" nach der automatischen Absage (Vorschau v2, Mail 16). Der Name
 *  kommt aus dem letzten Eingang dieser Bewerbung — detect-caregiver-events schickt ihn nicht
 *  mit. Pro Bewerbung nur einmal (Registry #136: eine neue Bewerbung derselben Kraft auf
 *  demselben Job, die wieder abläuft, bekommt wieder eine Mail); ohne application_id wie
 *  bisher pro Lead, Pflegekraft und Job. Mehrere am selben Tag fasst die Edge Function beim
 *  Versand zu einer Mail zusammen. */
async function planeReservierungBeendet(
  supabaseAdmin: any, lead: { id: string; email?: string | null }, caregiverId: unknown, jobOfferId: number | null,
  applicationId: unknown = null,
): Promise<void> {
  if (caregiverId == null || !lead.email) return;
  const cg = String(caregiverId);
  const app = applicationId == null ? '' : String(applicationId);
  const { data: vorhanden } = await supabaseAdmin
    .from('scheduled_emails')
    .select('id, metadata')
    .eq('lead_id', lead.id)
    .eq('email_type', 'reservierung_beendet')
    .filter('metadata->>caregiver_id', 'eq', cg);
  // Zeilen ohne application_id stammen von vor #136, also von einer anderen (früheren)
  // Absage — detect sagt jede Bewerbung nur einmal ab.
  const doppelt = ((vorhanden ?? []) as { metadata?: Record<string, unknown> | null }[])
    .some((z) => app
      ? String(z.metadata?.application_id ?? '') === app
      : (z.metadata?.mamamia_job_offer_id ?? null) == jobOfferId);
  if (doppelt) return;
  const { data: eingang } = await supabaseAdmin
    .from('lead_events')
    .select('metadata')
    .eq('lead_id', lead.id)
    .eq('event_type', 'application_received')
    .filter('metadata->>caregiver_id', 'eq', cg)
    .order('created_at', { ascending: false })
    .limit(1);
  const name = String(((eingang ?? [])[0]?.metadata as Record<string, unknown> | undefined)?.caregiver_name ?? '').trim();
  if (!name) {
    console.warn(`reservierung_beendet: kein Name für Pflegekraft ${cg} (lead ${lead.id}) — keine Mail`);
    return;
  }
  await supabaseAdmin.from('scheduled_emails').insert({
    lead_id: lead.id,
    email_type: 'reservierung_beendet',
    recipient_email: lead.email,
    scheduled_for: sendezeitIso(new Date()),
    status: 'pending',
    metadata: {
      caregiver_id: caregiverId, caregiver_name: name, mamamia_job_offer_id: jobOfferId,
      ...(app ? { application_id: applicationId } : {}),
    },
  });
}

/** Anreise-Mail (Registry #119): Zeile in der Warteschlange, send-scheduled-emails baut die
 *  Mail. Ein Stand = Job + Confirmation + test/live. Offene Zeilen desselben Stands werden
 *  gecancelt (die Agentur hat vor dem Versand noch einmal geändert); „Geänderte Anreisedaten"
 *  heißt es nur, wenn zu diesem Stand schon eine Mail RAUS ist. Liefert die Fehlermeldung
 *  oder null. */
async function planeAnreise(
  supabaseAdmin: any, lead: { id: string; email: string }, jobOfferId: number, m: Record<string, unknown>, test: boolean,
): Promise<string | null> {
  const { data: zeilen, error } = await supabaseAdmin
    .from('scheduled_emails')
    .select('id, status, metadata')
    .eq('lead_id', lead.id)
    .eq('email_type', 'anreise')
    .filter('metadata->>confirmation_id', 'eq', String(m.confirmation_id));
  if (error) return error.message;
  const eigene = ((zeilen ?? []) as { id: string; status: string; metadata?: Record<string, unknown> | null }[])
    .filter((z) => Number(z.metadata?.mamamia_job_offer_id) === jobOfferId && (z.metadata?.test === true) === test);
  const offen = eigene.filter((z) => z.status === 'pending').map((z) => z.id);
  if (offen.length > 0) {
    await supabaseAdmin
      .from('scheduled_emails')
      .update({ status: 'cancelled', error_message: 'neuere Anreisedaten', updated_at: new Date().toISOString() })
      .in('id', offen)
      .eq('status', 'pending');
  }
  const { error: insErr } = await supabaseAdmin.from('scheduled_emails').insert({
    lead_id: lead.id,
    email_type: 'anreise',
    recipient_email: lead.email,
    scheduled_for: sendezeitIso(new Date()),
    status: 'pending',
    metadata: { ...m, geaendert: eigene.some((z) => z.status === 'sent') },
  });
  return insErr ? insErr.message : null;
}

/** Absage (Registry #225): offene Anreise-Mail derselben Buchung abräumen und das Team sofort informieren.
 *  Liefert die Fehlermeldung oder null. */
async function meldeAbsageDemTeam(
  supabaseAdmin: any, lead: any, m: Record<string, unknown>, ohneMail: 'vermittler' | 'keine_email' | null,
): Promise<string | null> {
  const { error: anreiseErr } = await supabaseAdmin
    .from('scheduled_emails')
    .update({ status: 'cancelled', error_message: 'Pflegekraft hat abgesagt', updated_at: new Date().toISOString() })
    .eq('lead_id', lead.id)
    .eq('email_type', 'anreise')
    .eq('status', 'pending')
    .filter('metadata->>confirmation_id', 'eq', String(m.confirmation_id));
  if (anreiseErr) return anreiseErr.message;
  const jetzt = new Date();
  const kundeAb = new Date(Math.max(Date.parse(String(m.kunde_ab)) || 0, jetzt.getTime()));
  const mail = absageTeamMail(
    { anrede: lead.anrede_text, vorname: lead.vorname, nachname: lead.nachname, telefon: lead.telefon, email: lead.email },
    {
      pflegekraft: typeof m.caregiver_name === 'string' ? m.caregiver_name : null,
      profilNr: Number(m.caregiver_id) || null,
      hatAbgesagt: m.pflegekraft_hat_abgesagt === true,
      abgesagtAm: new Date(Date.parse(String(m.abgesagt_am)) || jetzt.getTime()),
      anreise: typeof m.anreise === 'string' ? m.anreise : null,
      storniertVon: m.storniert_von === 'agentur' || m.storniert_von === 'sa_portal' ? m.storniert_von : null,
      grundOffen: m.grund_offen === true,
      sucheOffen: m.suche_offen === true,
      kundeAb: new Date(sendezeitIso(kundeAb)),
      ohneMail,
      adminUrl: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://kostenrechner.primundus.de'}/admin/leads/${lead.id}`,
    },
    jetzt,
  );
  const r = m.test === true
    ? await sendEmail(TESTPHASE_EMPFAENGER, { ...mail, subject: `[TEST] ${mail.subject}` }, undefined, { skipBcc: true })
    : await sendEmail(TEAM_NOTIFY_RECIPIENT, mail);
  return r.success ? null : (r.error ?? 'unknown').slice(0, 300);
}

/** Zeilen der Absage-Mail zu dieser Buchung, test und live getrennt. */
async function absageMailZeilen(supabaseAdmin: any, leadId: string, m: Record<string, unknown>) {
  const { data, error } = await supabaseAdmin
    .from('scheduled_emails')
    .select('id, status, error_message, metadata')
    .eq('lead_id', leadId)
    .eq('email_type', 'absage_nach_buchung')
    .filter('metadata->>confirmation_id', 'eq', String(m.confirmation_id));
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; status: string; error_message: string | null; metadata: Record<string, unknown> | null }[])
    .filter((z) => (z.metadata?.test === true) === (m.test === true));
}

/** Absage-Mail (Registry #225) schon bei der Absage in die Liste stellen: Das Team sieht sie und kann sie abwählen.
 *  Raus darf sie erst nach `gibAbsageFrei`. Steht sie schon da (neuer Versuch der Team-Mail), bleibt sie, wie sie ist. */
async function planeAbsage(
  supabaseAdmin: any, lead: { id: string; email: string }, m: Record<string, unknown>, abMs: number, freigegeben = false,
): Promise<void> {
  if ((await absageMailZeilen(supabaseAdmin, lead.id, m)).length > 0) return;
  const { error } = await supabaseAdmin.from('scheduled_emails').insert({
    lead_id: lead.id,
    email_type: 'absage_nach_buchung',
    recipient_email: lead.email,
    scheduled_for: sendezeitIso(new Date(abMs)),
    status: 'pending',
    metadata: { ...m, freigegeben },
  });
  if (error) throw new Error(error.message);
}

/** Frist vorbei: Mail darf raus. Eine abgewählte bleibt aus, bis das Team sie wieder anhakt. */
async function gibAbsageFrei(
  supabaseAdmin: any, lead: { id: string; email: string }, m: Record<string, unknown>,
): Promise<'abgewaehlt' | null> {
  const zeilen = await absageMailZeilen(supabaseAdmin, lead.id, m);
  if (zeilen.length === 0) {
    await planeAbsage(supabaseAdmin, lead, m, Date.now(), true);
    return null;
  }
  const { error } = await supabaseAdmin
    .from('scheduled_emails')
    .update({ metadata: { ...m, freigegeben: true }, scheduled_for: sendezeitIso(new Date()), updated_at: new Date().toISOString() })
    .in('id', zeilen.map((z) => z.id))
    .neq('status', 'sent');
  if (error) throw new Error(error.message);
  return zeilen.some((z) => z.status === 'cancelled' && z.error_message === ABSAGE_ABGEWAEHLT) ? 'abgewaehlt' : null;
}

/** Vor der Mail zu einer neuen Bewerbung oder einem Interesse: Steht noch eine Absage-Mail aus, geht sie JETZT raus, sonst
 *  weiß der Kunde nicht, warum er neue Pflegekräfte bekommt (Martin, 29.12.2026). false = sie ist noch nicht raus.
 *  Vom Team abgewählte Zeilen halten nichts auf. */
async function absageZuerst(supabaseAdmin: any, leadId: string): Promise<boolean> {
  const offene = async () => {
    const { data, error } = await supabaseAdmin
      .from('scheduled_emails')
      .select('id, status, updated_at, metadata')
      .eq('lead_id', leadId)
      .eq('email_type', 'absage_nach_buchung')
      .in('status', ['pending', 'processing']);
    if (error) throw new Error(error.message);
    return ((data ?? []) as { id: string; status: string; updated_at: string; metadata: Record<string, unknown> | null }[])
      .filter((z) => z.metadata?.test !== true)
      // Beim Senden hängen geblieben: hält die Bewerbung nicht für immer auf.
      .filter((z) => z.status === 'pending' || Date.now() - Date.parse(z.updated_at) < 10 * 60_000);
  };
  const zeilen = await offene();
  for (const z of zeilen.filter((x) => x.status === 'pending')) {
    const jetzt = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from('scheduled_emails')
      .update({ metadata: { ...z.metadata, freigegeben: true }, scheduled_for: jetzt, updated_at: jetzt })
      .eq('id', z.id);
    if (error) throw new Error(error.message);
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/send-scheduled-emails`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, Apikey: key },
      body: JSON.stringify({ nur: z.id }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`send-scheduled-emails HTTP ${res.status}`);
  }
  return zeilen.length === 0 || (await offene()).length === 0;
}

/** Der Kunde soll sie nicht mehr bekommen (Ersatz gebucht, dieselbe Kraft kommt doch, Grund beim Kunden …). */
async function stoppeAbsage(supabaseAdmin: any, leadId: string, m: Record<string, unknown>, grund: string): Promise<void> {
  const ids = (await absageMailZeilen(supabaseAdmin, leadId, m)).map((z) => z.id);
  if (ids.length === 0) return;
  const { error } = await supabaseAdmin
    .from('scheduled_emails')
    .update({ status: 'cancelled', error_message: grund, updated_at: new Date().toISOString() })
    .in('id', ids)
    .neq('status', 'sent');
  if (error) throw new Error(error.message);
}

const ABSAGE_OHNE_MAIL = ['kunde_hat_abgesagt', 'wieder_gebucht', 'ersatz_gebucht'];

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

// GET /api/lead-event?token=<magic-link-token>&types=caregiver_interest_shown,caregiver_declined
//
// Liefert lead_events für einen token-authenticated Lead. Wird vom Portal
// auf Mount aufgerufen um Interest-Origin + bearbeitete Interests aus
// der Historie zu rehydraten (überlebt F5, cross-device).
//
// Erlaubte Event-Typen werden auf die "öffentlichen" beschränkt — keine
// internen Tracking-Events (email_*_sent etc.) ausgeben.
const GET_PUBLIC_EVENT_TYPES = new Set([
  'caregiver_interest_shown',
  'caregiver_invited',
  'caregiver_declined',
  'caregiver_declined_undone',
  'application_received',
  'application_accepted_internal',
  'application_rejected',
  // Registry #139: Anreisedaten für die Gebucht-Seite — NUR die Felder der Anreise-Mail (oeffentlicheMetadata), nie die
  // Notiz der Agentur, Foto-URL oder Schlüssel.
  'caregiver_arrival_scheduled',
]);

/* Registry #170: geschlossener Lead (nicht_interessiert) speichert seinen
   Patientenbogen selbst ⇒ wieder offen, sonst findet ihn das Team nur über die
   Team-Mail. Rückkehr-Status in lib/wieder-oeffnen.ts. Das Update greift nur,
   solange der Lead noch geschlossen ist (zwei Speichern gleichzeitig öffnen ihn
   einmal). Gestoppte Mails bleiben gestoppt; was ab jetzt gilt, plant das
   Speichern selbst (Mail D, suche_stand_2tage). Den Kunden in mamamia öffnet der
   mamamia-proxy beim selben Speichern (updateCustomer). Wirft nie. */
async function leadWiederOeffnen(supabaseAdmin: any, lead: { id: string; status?: string | null }): Promise<boolean> {
  try {
    const { data: zuletzt } = await supabaseAdmin
      .from('lead_events')
      .select('event_type, metadata')
      .eq('lead_id', lead.id)
      .in('event_type', [...ABSCHLUSS_EREIGNISSE])
      .order('created_at', { ascending: false })
      .limit(1);
    const statusNeu = statusNachWiederOeffnen(Array.isArray(zuletzt) ? zuletzt[0] ?? null : null);
    const { data: geaendert, error } = await supabaseAdmin
      .from('leads')
      .update({ status: statusNeu })
      .eq('id', lead.id)
      .eq('status', 'nicht_interessiert')
      .select('id');
    if (error) {
      console.error(`lead-event wieder-offen: Status-Update fehlgeschlagen (lead ${lead.id}): ${error.message}`);
      return false;
    }
    if (!Array.isArray(geaendert) || geaendert.length === 0) return false;
    // /api/rueckmeldung liest das Ereignis (Abmelden gilt danach neu) — ein Fehler hier wird laut.
    const { error: eventFehler } = await supabaseAdmin.from('lead_events').insert({
      lead_id: lead.id,
      event_type: 'kunde_wieder_aktiv',
      metadata: { source: 'caapp', ausloeser: 'patient_data_saved', status_vorher: 'nicht_interessiert', status_neu: statusNeu },
    });
    if (eventFehler) console.error(`lead-event wieder-offen: Ereignis kunde_wieder_aktiv fehlt (lead ${lead.id}): ${eventFehler.message}`);
    lead.status = statusNeu;
    console.log(`lead-event wieder-offen: lead ${lead.id} nicht_interessiert → ${statusNeu} (Patientenbogen gespeichert)`);
    return true;
  } catch (e) {
    console.error(`lead-event wieder-offen: ${e instanceof Error ? e.message : String(e)} (lead ${lead.id})`);
    return false;
  }
}

async function handleGet(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get('token');
    const typesParam = request.nextUrl.searchParams.get('types') ?? '';
    if (!token || typeof token !== 'string') {
      return NextResponse.json({ error: 'token required' }, { status: 400, headers: corsHeaders });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: lead } = await supabase
      .from('leads')
      .select('id')
      .eq('token', token)
      .maybeSingle();

    if (!lead) {
      return NextResponse.json({ error: 'lead not found' }, { status: 404, headers: corsHeaders });
    }

    const requestedTypes = typesParam
      .split(',')
      .map((s) => s.trim())
      .filter((s) => GET_PUBLIC_EVENT_TYPES.has(s));
    const types = requestedTypes.length > 0 ? requestedTypes : Array.from(GET_PUBLIC_EVENT_TYPES);

    const { data: events, error } = await supabase
      .from('lead_events')
      .select('id, event_type, metadata, created_at')
      .eq('lead_id', lead.id)
      .in('event_type', types)
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500, headers: corsHeaders });
    }
    const oeffentlich = (events ?? []).map((e) => ({ ...e, metadata: oeffentlicheMetadata(e.event_type, e.metadata) }));
    return NextResponse.json({ events: oeffentlich }, { headers: corsHeaders });
  } catch (e) {
    console.error('lead-event GET error:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: 'failed' }, { status: 500, headers: corsHeaders });
  }
}

async function handlePost(request: NextRequest) {
  try {
    const body = await request.json();
    const { token, notify } = body;
    // `let`: die Nachhol-Ablage (application_accepted_nachgeholt) läuft danach als
    // application_accepted_internal mit den Daten aus der Akzept-Zeile weiter.
    let event = body.event;
    let metadata = body.metadata;

    if (!token || typeof token !== 'string') {
      return NextResponse.json({ error: 'token required' }, { status: 400, headers: corsHeaders });
    }
    if (!ALLOWED_EVENTS.includes(event)) {
      return NextResponse.json({ error: 'invalid event' }, { status: 400, headers: corsHeaders });
    }

    // Multi-Job: detect-caregiver-events transports the concrete Mamamia job
    // in metadata.mamamia_job_offer_id; we promote it to a dedicated column.
    // `notify: false` = silent seed pass (record the event for per-job dedup,
    // but send NO customer mail / team mail / reminder — used on the first scan
    // of a follow-up job to register pre-existing applications without spamming).
    const silent = notify === false;
    const jobOfferIdNum =
      metadata && typeof metadata === 'object' && (metadata as Record<string, unknown>).mamamia_job_offer_id != null
        ? Number((metadata as Record<string, unknown>).mamamia_job_offer_id)
        : null;
    const mamamiaJobOfferId = Number.isFinite(jobOfferIdNum as number) ? (jobOfferIdNum as number) : null;

    const supabase = createClient(supabaseUrl, supabaseServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    // Load the full lead row — needed for the team notification template (was
    // just `id` before, but the team mail uses kalkulation, contact data, etc.).
    const { data: lead } = await supabase
      .from('leads')
      .select('*')
      .eq('token', token)
      .maybeSingle();

    if (!lead) {
      return NextResponse.json({ error: 'lead not found' }, { status: 404, headers: corsHeaders });
    }

    // Mail C nachholen (docs/mm-events-plan.md §7): die Bridge ist nach dem Akzept-Upsert
    // ausgefallen (Fall pr-12009, 30.11.2026) — Mamamia hat die Buchung, der Kunde nie Mail C.
    // Nur detect-caregiver-events (Service-Key) darf das auslösen. Eigener Event-Name: ein alter
    // Kostenrechner antwortet darauf 400 statt die unterschriebene Akzept-Zeile zu überschreiben.
    // Daten kommen aus der Zeile (Vertrag, Unterschrift), nie aus dem Request; danach läuft der
    // normale Weg von application_accepted_internal ohne Upsert/Sync.
    let nachgeholt = false;
    if (event === 'application_accepted_nachgeholt') {
      if (!istServiceRole(request)) {
        return NextResponse.json({ error: 'nicht berechtigt' }, { status: 401, headers: corsHeaders });
      }
      const appId = Number((metadata as Record<string, unknown> | undefined)?.application_id);
      if (!Number.isFinite(appId)) {
        return NextResponse.json({ error: 'application_id required' }, { status: 400, headers: corsHeaders });
      }
      const { data: zeile } = await supabase
        .from('lead_application_acceptances')
        .select('application_id, caregiver_id, contract_patient, contract_contact, contract_snapshot, signatur')
        .eq('lead_id', lead.id)
        .eq('application_id', appId)
        .maybeSingle();
      if (!zeile || typeof zeile.signatur !== 'string' || !zeile.signatur.trim() || !zeile.contract_snapshot) {
        return NextResponse.json({ error: 'acceptance not found' }, { status: 404, headers: corsHeaders });
      }
      metadata = {
        ...((metadata as Record<string, unknown> | undefined) ?? {}),
        application_id: appId,
        caregiver_id: zeile.caregiver_id ?? (metadata as Record<string, unknown> | undefined)?.caregiver_id ?? null,
        contract_patient: zeile.contract_patient,
        contract_contact: zeile.contract_contact,
        contract: zeile.contract_snapshot,
        signatur: zeile.signatur,
        nachgeholt: true,
      };
      // Das Ereignis ist die Dedupe-Kotwica (Portal-Wiederholung, Annahme-Detektor): fehlt es,
      // wird es JETZT synchron geschrieben, bevor eine Mail rausgeht.
      const { data: vorhanden } = await supabase
        .from('lead_events')
        .select('id')
        .eq('lead_id', lead.id)
        .eq('event_type', 'application_accepted_internal')
        .eq('metadata->>application_id', String(appId))
        .limit(1);
      if (!Array.isArray(vorhanden) || vorhanden.length === 0) {
        const { error: insErr } = await supabase.from('lead_events').insert({
          lead_id: lead.id,
          event_type: 'application_accepted_internal',
          mamamia_job_offer_id: mamamiaJobOfferId,
          metadata: { source: 'nachgeholt', ...metadata },
        });
        if (insErr) {
          console.error(`nachgeholt: lead_events insert failed (lead=${lead.id}, app=${appId}):`, insErr.message);
          return NextResponse.json({ error: 'event insert failed' }, { status: 500, headers: corsHeaders });
        }
      }
      event = 'application_accepted_internal';
      nachgeholt = true;
    }

    // Phone sync: when the portal saves the patient form, it ships the
    // current phone in metadata.phone. We mirror it to leads.telefon so
    // the team-notification template + any later admin lookup see the
    // value the customer most recently entered (Mamamia Customer.phone is
    // the source of truth but leads.telefon is what kostenrechner-side
    // code reads). Runs even on dedupe-suppressed events so a re-save
    // with an edited number still propagates.
    if (
      event === 'patient_data_saved' &&
      metadata &&
      typeof metadata === 'object' &&
      typeof metadata.phone === 'string'
    ) {
      const newPhone = metadata.phone.trim();
      if (newPhone && newPhone !== lead.telefon) {
        const { error: updateErr } = await supabase
          .from('leads')
          .update({ telefon: newPhone })
          .eq('id', lead.id);
        if (updateErr) {
          console.error('leads.telefon update failed:', updateErr.message);
        } else {
          lead.telefon = newPhone;
        }
      }
    }

    // Name-Sync: analog zu phone — wenn der Patientenbogen einen Namen
    // mitgegeben hat (seit dem Name-im-Patientenbogen-Update Pflichtfeld
    // dort), zurück nach leads.vorname/nachname schreiben. Dadurch greifen
    // die Anreden in den späteren Mails (Buchungsbestätigung, Nachfass)
    // auch für Kunden, die im Kostenrechner-Kontaktformular keinen Namen
    // eingegeben hatten.
    if (
      event === 'patient_data_saved' &&
      metadata &&
      typeof metadata === 'object'
    ) {
      const m = metadata as Record<string, unknown>;
      const newVorname = typeof m.vorname === 'string' ? m.vorname.trim() : '';
      const newNachname = typeof m.nachname === 'string' ? m.nachname.trim() : '';
      const patch: { vorname?: string; nachname?: string } = {};
      if (newVorname && newVorname !== lead.vorname) patch.vorname = newVorname;
      if (newNachname && newNachname !== lead.nachname) patch.nachname = newNachname;
      if (Object.keys(patch).length > 0) {
        const { error: nameErr } = await supabase
          .from('leads')
          .update(patch)
          .eq('id', lead.id);
        if (nameErr) {
          console.error('leads.vorname/nachname update failed:', nameErr.message);
        } else {
          if (patch.vorname) lead.vorname = patch.vorname;
          if (patch.nachname) lead.nachname = patch.nachname;
        }
      }
    }

    // Team-Only-Resend-Modus: wenn metadata.team_only_resend === true,
    // dann wird KEIN DB-Update gemacht und KEINE Kunden-Mail verschickt —
    // nur die Team-Mail (mit Vertrags-PDF-Anhang, sofern Daten passen)
    // wird neu gesendet. Use-Case: Vertrag wurde mit HTML-Anhang versendet
    // (alter Bug, gefixt 11.06.2026) und das Team braucht nachträglich
    // die PDF-Version, ohne den Kunden erneut zu benachrichtigen.
    const teamOnlyResend = !!(metadata && typeof metadata === 'object'
      && (metadata as Record<string, unknown>).team_only_resend === true);

    // Registry #170: geschlossen + Bogen selbst gespeichert ⇒ wieder offen. Vor
    // Dedupe und Mails: gilt auch beim zweiten Speichern, und die Team-Mail
    // geht dann trotz Dedupe (shouldNotifyTeam).
    const wiederOffen = event === 'patient_data_saved' && !teamOnlyResend && !silent
      && lead.status === 'nicht_interessiert'
      && await leadWiederOeffnen(supabase, lead);

    // Acceptance persistence (application_accepted_internal): UPSERT a
    // dedicated row in lead_application_acceptances with the full contract
    // form data. Idempotent on (lead_id, application_id) — re-clicking
    // "Akzeptieren" doesn't duplicate. Frontend queries this table via
    // mamamia-proxy.listAcceptedApplications on portal load to flip the
    // matching app's status to 'accepted' → BookedScreen renders.
    // EIN kanonischer Vertrags-PDF für alle Kanäle (Kunde/Team/Mamamia/Portal)
    // — befüllt im Accept-Block (frischer Akzept) oder unten (Resend-Pfad).
    let contractAttachment: ContractAttachment | null = null;

    if (!teamOnlyResend && !nachgeholt && event === 'application_accepted_internal' && metadata && typeof metadata === 'object') {
      const m = metadata as Record<string, unknown>;
      const rawAppId = m.application_id;
      const appId = typeof rawAppId === 'number' ? rawAppId : Number(rawAppId);
      if (Number.isFinite(appId)) {
        // Ohne Vertrag und Unterschrift nie upserten: sonst überschreibt ein falscher Aufruf
        // (z. B. ein Nachhol-Versuch gegen alten Code) die unterschriebene Zeile mit Leerwerten.
        if (!(m.contract && typeof m.contract === 'object' && typeof m.signatur === 'string' && m.signatur.trim())) {
          return NextResponse.json({ error: 'contract and signatur required' }, { status: 400, headers: corsHeaders });
        }
        // Job des Akzepts an der Zeile (Zuordnung der Bestätigung, docs/mm-events-plan.md §7).
        const leadJobUuid = await resolveLeadJobUuid(supabase, lead.id, mamamiaJobOfferId);
        const rawCaregiverId = m.caregiver_id;
        const caregiverId = typeof rawCaregiverId === 'number'
          ? rawCaregiverId
          : (typeof rawCaregiverId === 'string' && rawCaregiverId
              ? Number(rawCaregiverId)
              : null);
        const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
          || request.headers.get('x-real-ip')
          || null;
        // Kanonischer Unterschrifts-Moment: EIN Server-Zeitpunkt für die Row
        // (signed_at) UND das Dokument-Label — nie zwei Uhren.
        const signedAtIso = new Date().toISOString();
        // EIN atomarer Upsert: Kern + Signatur-Audit + Snapshot + Version.
        // Der frühere Zwei-Statement-Split („best-effort", Schutz gegen fehlende
        // Migration) war gefährlich: die Buchung konnte OHNE Signatur/Snapshot
        // „gelingen" (Kunde sieht Erfolg, /api/contract-pdf 404t). Die Spalten
        // sind seit 06+07/2026 auf Staging UND Prod → Schutz obsolet.
        // Fehler ⇒ 500 — der bestehende acceptApp-Error-Pfad zeigt dem Kunden
        // Toast + Retry (Święta zasada nr 1: kein stiller Teilerfolg).
        const { error: accErr } = await supabase
          .from('lead_application_acceptances')
          .upsert({
            lead_id: lead.id,
            application_id: appId,
            caregiver_id: typeof caregiverId === 'number' && Number.isFinite(caregiverId) ? caregiverId : null,
            contract_patient: m.contract_patient ?? {},
            contract_contact: m.contract_contact ?? {},
            signatur: typeof m.signatur === 'string' ? m.signatur : null,
            signed_at: signedAtIso,
            signed_ip: clientIp,
            contract_snapshot: m.contract ?? null,
            contract_version: CONTRACT_VERSION,
            ...(leadJobUuid ? { job_id: leadJobUuid } : {}),
          }, { onConflict: 'lead_id,application_id' });
        if (accErr) {
          console.error('lead_application_acceptances upsert failed:', accErr.message);
          return NextResponse.json(
            { error: 'acceptance persistence failed' },
            { status: 500, headers: corsHeaders },
          );
        }

        // KANON: Vertrag GENAU EINMAL rendern (Zeitstempel = signedAtIso in
        // Europe/Berlin — derselbe Moment, der in der Row steht) und in den
        // Bucket legen — BEVOR der Sync feuert, damit auch ein sofortiger
        // Mamamia-Upload (Confirmation schon verarbeitet) dieselben Bytes
        // nimmt. Mails unten hängen exakt dieses Attachment an.
        if (m.contract && typeof m.contract === 'object' && typeof m.signatur === 'string' && m.signatur.trim()) {
          contractAttachment = await getOrCreateCanonicalContract(
            supabase,
            lead.id,
            appId,
            m.contract as Record<string, unknown>,
            (m.signatur as string).trim(),
            signedAtIso,
            typeof m.signed_at === 'string' ? (m.signed_at as string) : null,
          );
        }

        // Mamamia-Sync (Refactor 2026-07-22, Sequenz Michał):
        //   1. UpdateCustomer (Kontaktdaten) → 2. StoreConfirmation →
        //   3. Vertrag = KANON aus dem Bucket (oben gerade abgelegt) →
        //   4. Upload (nach Verarbeitung der Confirmation).
        // Läuft in der Edge Fn sync-acceptance (Agentur-Creds leben NUR dort).
        // Best-effort mit kurzem Timeout: schlägt der synchrone Versuch fehl
        // oder ist die Confirmation noch nicht verarbeitet, holt der
        // detect-caregiver-events-Cron (15 Min) alles nach — die Buchung
        // selbst steht bereits (Upsert oben). Mails (unten) laufen unverändert.
        // skip_confirm: Alt-Bundles feuern storeConfirmation noch selbst
        // (metadata.mamamia_accepted === true) — dann NICHT doppelt akzeptieren.
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 25_000);
          const syncRes = await fetch(`${supabaseUrl}/functions/v1/sync-acceptance`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${supabaseServiceKey}`,
            },
            body: JSON.stringify({
              lead_id: lead.id,
              application_id: appId,
              skip_confirm: m.mamamia_accepted === true,
            }),
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          const syncBody = await syncRes.json().catch(() => null);
          console.log(`[sync-acceptance] lead=${lead.id} app=${appId} http=${syncRes.status} result=${JSON.stringify(syncBody).slice(0, 400)}`);

          // Alarm-Policy (2026-07-21): PERMANENTER StoreConfirmation-Fehler
          // (Mamamia lehnt deterministisch ab — z.B. Bewerbung von der
          // Agentur zurückgezogen) ⇒ Team-Alarm SOFORT, nicht erst nach dem
          // Cron-Fenster. Der Kunde sieht gerade "Buchung bestätigt", ohne
          // dass in Mamamia etwas gebucht ist. Transiente Fehler alarmieren
          // hier NICHT (sync-acceptance hat intern schon 3× versucht; Cron
          // übernimmt, Alarm dort nach 5 Min). Audit-Row wird mitgeloggt.
          const confErr = syncBody && typeof syncBody === 'object'
            ? (syncBody as Record<string, any>).confirm_error
            : null;
          if (confErr && confErr.permanent === true) {
            const alarmInfo: AcceptanceAlarmInfo = {
              application_id: appId,
              caregiver_id: typeof caregiverId === 'number' && Number.isFinite(caregiverId) ? caregiverId : null,
              caregiver_name: typeof m.caregiver_name === 'string' ? m.caregiver_name : null,
              confirmed: false,
              pdf_uploaded: false,
              permanent: true,
              ursache: confErr.ursache === 'vertragsdaten' ? 'vertragsdaten' : null,
              error: typeof confErr.message === 'string' ? confErr.message : String(confErr.message ?? ''),
              age_minutes: 0,
              source: 'bridge',
            };
            const alarmRes = await raiseAcceptanceSyncAlarm(supabase, lead, alarmInfo);
            if (alarmRes.ok) {
              await supabase.from('lead_events').insert({
                lead_id: lead.id,
                event_type: 'acceptance_sync_alarm',
                metadata: { ...alarmInfo }, // trägt bereits source:'bridge'
              });
            }
            // alarmRes.ok=false ⇒ kein Stempel (raiseAcceptanceSyncAlarm) ⇒ der
            // Cron re-alarmiert (permanent ⇒ altersunabhängig) im nächsten Lauf.
          }
        } catch (e) {
          console.error(`[sync-acceptance] trigger failed (cron will retry): lead=${lead.id} app=${appId}:`, e instanceof Error ? e.message : String(e));
        }
      } else {
        console.warn('application_accepted_internal: missing/invalid application_id in metadata');
      }
    }

    // ⚠️ Contact-Alarm (Registry #52) — eigener Zweig VOR dem generischen
    // Dedupe/Insert: dedupe pro application_id, Mail VOR dem Insert
    // (Mail-Fehler ⇒ 502 ohne Row ⇒ nächster Sync-Durchlauf POSTet erneut).
    if (event === 'acceptance_contact_alarm') {
      const m = (metadata ?? {}) as Record<string, unknown>;
      const appId = m.application_id != null ? String(m.application_id) : null;
      if (!appId) {
        return NextResponse.json({ error: 'application_id required' }, { status: 400, headers: corsHeaders });
      }
      const { data: existing } = await supabase
        .from('lead_events')
        .select('id')
        .eq('lead_id', lead.id)
        .eq('event_type', event)
        .eq('metadata->>application_id', appId)
        .limit(1);
      if (existing && existing.length > 0) {
        return NextResponse.json({ ok: true, deduped: true }, { headers: corsHeaders });
      }
      const info: ContactAlarmInfo = {
        application_id: appId,
        caregiver_id: (m.caregiver_id as number | string | null | undefined) ?? null,
        error: typeof m.error === 'string' ? m.error : null,
        dropped: Array.isArray(m.dropped) ? (m.dropped as unknown[]).map(String) : [],
        dropped_values: m.dropped_values && typeof m.dropped_values === 'object' ? (m.dropped_values as Record<string, string>) : {},
        confirmed: m.confirmed === true,
      };
      const mail = await sendEmail(TEAM_NOTIFY_RECIPIENT, buildAcceptanceContactAlarmTemplate(lead, info), undefined, {
        extraBcc: ACCEPT_TEAM_NOTIFY_EXTRA_BCC,
      });
      if (!mail.success) {
        console.error(`contact alarm mail failed (lead=${lead.id}, app=${appId}):`, mail.error);
        return NextResponse.json(
          { error: `alarm mail failed: ${(mail.error ?? 'unknown').slice(0, 300)}` },
          { status: 502, headers: corsHeaders },
        );
      }
      await supabase.from('lead_events').insert({
        lead_id: lead.id,
        event_type: event,
        metadata: { source: 'acceptance-sync', ...m, application_id: appId },
      });
      return NextResponse.json({ ok: true }, { headers: corsHeaders });
    }

    // 🚐 Anreise-Mail (Registry #119) — eigener Zweig VOR dem generischen Dedupe:
    // Stand = (Job, Confirmation, arrival_key), test und live getrennt. Gleicher
    // Stand wie zuletzt ⇒ nichts. Sonst Mail einplanen, DANACH das Ereignis —
    // scheitert das Einplanen, fehlt das Ereignis und detect meldet im nächsten
    // Lauf erneut (planeAnreise räumt dann die alte offene Zeile ab, kein Doppel).
    // Vermittler (Registry #59) und Leads ohne Adresse bekommen keine Mail, aber
    // das Ereignis (seeded) — sonst fragt detect jede Viertelstunde wieder.
    if (event === 'caregiver_arrival_scheduled') {
      const m = (metadata ?? {}) as Record<string, unknown>;
      const confId = Number(m.confirmation_id);
      const key = typeof m.arrival_key === 'string' ? m.arrival_key : '';
      if (!Number.isFinite(confId) || !key || mamamiaJobOfferId == null) {
        return NextResponse.json(
          { error: 'confirmation_id, arrival_key, mamamia_job_offer_id required' },
          { status: 400, headers: corsHeaders },
        );
      }
      const test = m.test === true;
      const { data: vorher, error: vorherErr } = await supabase
        .from('lead_events')
        .select('metadata')
        .eq('lead_id', lead.id)
        .eq('event_type', event)
        .eq('mamamia_job_offer_id', mamamiaJobOfferId)
        .filter('metadata->>confirmation_id', 'eq', String(confId))
        .order('created_at', { ascending: false });
      if (vorherErr) {
        return NextResponse.json({ error: vorherErr.message }, { status: 500, headers: corsHeaders });
      }
      const letzter = ((vorher ?? []) as { metadata?: Record<string, unknown> | null }[])
        .find((v) => (v.metadata?.test === true) === test);
      if (letzter?.metadata?.arrival_key === key) {
        return NextResponse.json({ ok: true, deduped: true }, { headers: corsHeaders });
      }
      const ohneMail = lead.vermittler ? 'vermittler' : !lead.email ? 'keine_email' : null;
      if (!ohneMail) {
        const fehler = await planeAnreise(supabase, lead, mamamiaJobOfferId, m, test);
        if (fehler) {
          console.error(`anreise schedule failed (lead=${lead.id}, job=${mamamiaJobOfferId}):`, fehler);
          return NextResponse.json({ error: 'schedule failed' }, { status: 500, headers: corsHeaders });
        }
      }
      const { error: evErr } = await supabase.from('lead_events').insert({
        lead_id: lead.id,
        event_type: event,
        mamamia_job_offer_id: mamamiaJobOfferId,
        metadata: { source: 'detect', ...m, ...(ohneMail ? { seeded: true, skipped: ohneMail } : {}) },
      });
      if (evErr) {
        console.error(`anreise event insert failed (lead=${lead.id}):`, evErr.message);
        return NextResponse.json({ error: 'event insert failed' }, { status: 500, headers: corsHeaders });
      }
      return NextResponse.json({ ok: true, ...(ohneMail ? { skipped: ohneMail } : {}) }, { headers: corsHeaders });
    }

    // Registry #221, #225: Die gebuchte Pflegekraft kommt nicht (Regeln: detect-caregiver-events/absage.ts). Je
    // Confirmation eine Mail ans Team (sofort) und eine an den Kunden (nach der Frist), test und live getrennt.
    // Erst die Mail, DANN das Ereignis — wie bei der Anreise-Mail.
    if (event === 'caregiver_cancelled' || event === 'caregiver_cancelled_customer_info') {
      const m = (metadata ?? {}) as Record<string, unknown>;
      const confId = Number(m.confirmation_id);
      if (!Number.isFinite(confId) || confId <= 0 || mamamiaJobOfferId == null) {
        return NextResponse.json(
          { error: 'confirmation_id, mamamia_job_offer_id required' },
          { status: 400, headers: corsHeaders },
        );
      }
      const test = m.test === true;
      const { data: vorher, error: vorherErr } = await supabase
        .from('lead_events')
        .select('metadata')
        .eq('lead_id', lead.id)
        .eq('event_type', event)
        .filter('metadata->>confirmation_id', 'eq', String(confId));
      if (vorherErr) {
        return NextResponse.json({ error: vorherErr.message }, { status: 500, headers: corsHeaders });
      }
      if (((vorher ?? []) as { metadata?: Record<string, unknown> | null }[]).some((v) => (v.metadata?.test === true) === test)) {
        return NextResponse.json({ ok: true, deduped: true }, { headers: corsHeaders });
      }
      const keineAdresse = lead.vermittler ? 'vermittler' : !lead.email ? 'keine_email' : null;
      if (event === 'caregiver_cancelled') {
        // Vor der Team-Mail: Sie verweist auf das Häkchen in der Liste.
        if (!keineAdresse) {
          try {
            await planeAbsage(supabase, lead, m, Math.max(Date.parse(String(m.kunde_ab)) || 0, Date.now()));
          } catch (e) {
            console.error(`absage schedule failed (lead=${lead.id}, job=${mamamiaJobOfferId}):`, (e as Error).message);
            return NextResponse.json({ error: 'schedule failed' }, { status: 500, headers: corsHeaders });
          }
        }
        const fehler = await meldeAbsageDemTeam(supabase, lead, m, keineAdresse);
        if (fehler) {
          console.error(`absage team mail failed (lead=${lead.id}, job=${mamamiaJobOfferId}):`, fehler);
          return NextResponse.json({ error: 'team mail failed' }, { status: 502, headers: corsHeaders });
        }
      }
      let ohneMail: string | null = event === 'caregiver_cancelled' ? null
        : keineAdresse ?? (ABSAGE_OHNE_MAIL.includes(String(m.ohne_mail)) ? String(m.ohne_mail) : null);
      if (event === 'caregiver_cancelled_customer_info') {
        try {
          if (ohneMail) await stoppeAbsage(supabase, lead.id, m, ohneMail);
          else ohneMail = await gibAbsageFrei(supabase, lead, m);
        } catch (e) {
          console.error(`absage schedule failed (lead=${lead.id}, job=${mamamiaJobOfferId}):`, (e as Error).message);
          return NextResponse.json({ error: 'schedule failed' }, { status: 500, headers: corsHeaders });
        }
      }
      const { error: evErr } = await supabase.from('lead_events').insert({
        lead_id: lead.id,
        event_type: event,
        mamamia_job_offer_id: mamamiaJobOfferId,
        metadata: { source: 'detect', ...m, ...(ohneMail ? { seeded: true, skipped: ohneMail } : {}) },
      });
      if (evErr) {
        console.error(`absage event insert failed (lead=${lead.id}):`, evErr.message);
        return NextResponse.json({ error: 'event insert failed' }, { status: 500, headers: corsHeaders });
      }
      return NextResponse.json({ ok: true, ...(ohneMail ? { skipped: ohneMail } : {}) }, { headers: corsHeaders });
    }

    // Registry #207: Der Kunde kam über den Link der Bestätigungsmail des Rechners (`&m=best`) — der Klick
    // beweist das Postfach wie der Code. Zwei Folgen: (1) Hat ein abgemeldeter Kunde im Rechner „Ja, E-Mails
    // wieder erlauben“ gesagt, gilt die Einwilligung jetzt. (2) Die Anfrage, die auf die Bestätigung wartet,
    // geht ab — über dieselbe Route wie mit dem Code (Loopback mit Service-Key), damit Kalkulation, Mail 1,
    // Team-Mail und Mamamia denselben Weg nehmen. Das Portal lädt das Angebot erst nach dieser Antwort.
    if (event === 'rechner_link_geoeffnet') {
      // `fehler` = es gab eine wartende Anfrage, sie ist aber nicht angekommen: Das Portal zeigt dann die
      // Störungsseite statt des alten Angebots (kein stilles „dann eben das alte“).
      let status: 'uebernommen' | 'nichts' | 'fehler' = 'fehler';
      try {
        await mailAbmeldungAufheben(supabase, lead.id, 'link');
        status = await wartendeAnfrageAbsenden(supabase, lead.id, async (anfrage) => {
          const a = anfrage as { body?: unknown; ua?: unknown };
          const r = await fetch(`http://127.0.0.1:${process.env.PORT || '3000'}/api/angebot-anfordern`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${supabaseServiceKey}`,
              ...(typeof a.ua === 'string' ? { 'user-agent': a.ua } : {}),
            },
            body: JSON.stringify(a.body ?? {}),
          });
          const antwort = await r.json().catch(() => null);
          if (!r.ok || antwort?.success !== true) console.error(`Anfrage per Link nicht übernommen (lead=${lead.id}, http=${r.status})`);
          return r.ok && antwort?.success === true;
        });
      } catch (e) {
        console.error('Bestätigung per Link fehlgeschlagen:', e instanceof Error ? e.message : String(e));
      }
      return NextResponse.json({ ok: true, uebernommen: status === 'uebernommen', status }, { headers: corsHeaders });
    }

    // Dedupe rule per event:
    // - portal_opened / patient_data_saved → milestone (only first matters
    //   for Nachfass branching). Skip if already recorded.
    // - caregiver_invited / caregiver_interest_shown / application_received →
    //   multiple events per lead expected (different caregivers, mehrere
    //   Bewerbungen); insert every time so one mail goes per event.
    // - application_accepted_internal → dedupe pro APPLICATION, nicht pro
    //   Lead (Bug #25, Michał: „8 jobów rocznie i więcej") — der ZWEITE und
    //   jeder weitere Booking desselben Kunden muss Mail C + Team-Mail
    //   bekommen; re-Klick derselben Annahme bleibt dedupliziert.
    // Registry #225: erst die ausstehende Absage-Mail, dann die Mail zur neuen Pflegekraft. Klappt das nicht, bleibt das
    // Ereignis ungeschrieben: detect meldet es bei der nächsten Visite erneut, die Reihenfolge stimmt trotzdem.
    if ((event === 'application_received' || event === 'caregiver_interest_shown') && !silent && !teamOnlyResend) {
      let raus = false;
      try {
        raus = await absageZuerst(supabase, lead.id);
      } catch (e) {
        console.error(`absage zuerst failed (lead=${lead.id}, event=${event}):`, e instanceof Error ? e.message : String(e));
      }
      if (!raus) {
        return NextResponse.json({ error: 'absage mail pending' }, { status: 503, headers: corsHeaders });
      }
    }

    const isDeduped = !NON_DEDUPED_EVENTS.has(event);
    let isFirstOccurrence = true;
    // Nachholen: das Ereignis wurde oben schon geprüft bzw. geschrieben, die Mail soll raus.
    if (isDeduped && !nachgeholt) {
      const acceptAppId = event === 'application_accepted_internal'
        && metadata && typeof metadata === 'object'
        && (metadata as Record<string, unknown>).application_id != null
        ? String((metadata as Record<string, unknown>).application_id)
        : null;
      let query = supabase
        .from('lead_events')
        .select('id')
        .eq('lead_id', lead.id)
        .eq('event_type', event);
      if (acceptAppId != null) {
        query = query.eq('metadata->>application_id', acceptAppId);
      } else if (event === 'application_accepted_internal' && mamamiaJobOfferId != null) {
        // Annahme-Detektor (SA-Portal-Buchung) liefert keine application_id,
        // aber den Job → Dedupe pro Job (zweite Buchung auf NEUEM Job mailt).
        query = query.eq('mamamia_job_offer_id', mamamiaJobOfferId);
      }
      const { data: existing } = await query.limit(1);
      isFirstOccurrence = !existing || existing.length === 0;
    }

    if (!nachgeholt && (!isDeduped || isFirstOccurrence)) {
      const zeile = {
        lead_id: lead.id,
        event_type: event,
        mamamia_job_offer_id: mamamiaJobOfferId,
        metadata: metadata && typeof metadata === 'object'
          ? { source: 'caapp', ...metadata }
          : { source: 'caapp' },
      };
      let { error: insErr } = await supabase.from('lead_events').insert(zeile);
      // Für Bewerbung und Akzept ist diese Zeile die einzige Dedupe-Kotwica (detect liest sie beim
      // nächsten Lauf): fehlt sie, gingen Mail B / Mail C erneut raus. Einmal wiederholen; scheitert
      // es wieder, Mails trotzdem senden (der Kunde soll sie bekommen) und das Team alarmieren.
      if (insErr && (event === 'application_accepted_internal' || event === 'application_received')) {
        ({ error: insErr } = await supabase.from('lead_events').insert(zeile));
        if (insErr) {
          console.error(`lead_events insert failed twice (lead=${lead.id}, event=${event}):`, insErr.message);
          sendEmail(TEAM_NOTIFY_RECIPIENT, {
            subject: `⚠️ Ereignis nicht gespeichert: ${event} (${(lead as any).vorname ?? ''} ${(lead as any).nachname ?? ''})`.trim(),
            html: `<p>Das Ereignis <b>${event}</b> für Lead <code>${lead.id}</code> konnte nicht in lead_events gespeichert werden (${String(insErr.message)}). Die Kundenmail ging trotzdem raus; beim nächsten Lauf von detect-caregiver-events kann sie doppelt kommen. Bitte prüfen.</p>`,
            text: `Das Ereignis ${event} für Lead ${lead.id} konnte nicht gespeichert werden (${String(insErr.message)}). Die Kundenmail ging trotzdem raus; beim nächsten Lauf kann sie doppelt kommen. Bitte prüfen.`,
          }).catch((e) => console.error('insert alarm mail threw:', e instanceof Error ? e.message : String(e)));
        }
      } else if (insErr) {
        console.error(`lead_events insert failed (lead=${lead.id}, event=${event}):`, insErr.message);
      }
    }

    // 🚨 Acceptance-Sync-Alarm (Cron-Pfad): Team-Mail ist die EINZIGE Wirkung
    // dieses Events — keine Kundenmail, kein Reminder. Die Mail entscheidet
    // die Antwort: Fehler ⇒ 502 ⇒ der Cron stempelt mamamia_sync_alerted_at
    // NICHT und re-alarmiert im nächsten Lauf (15 Min).
    if (event === 'acceptance_sync_alarm') {
      const m = (metadata ?? {}) as Record<string, unknown>;
      const ok = await raiseAcceptanceSyncAlarm(supabase, lead, {
        application_id: (m.application_id as number | string | undefined) ?? '?',
        caregiver_id: (m.caregiver_id as number | string | null | undefined) ?? null,
        caregiver_name: typeof m.caregiver_name === 'string' ? m.caregiver_name : null,
        confirmed: m.confirmed === true,
        pdf_uploaded: m.pdf_uploaded === true,
        permanent: m.permanent === true,
        booking_not_visible: m.booking_not_visible === 'not_processed' ||
            m.booking_not_visible === 'foreign_confirmation'
          ? m.booking_not_visible
          : null,
        ursache: m.ursache === 'vertragsdaten' ? 'vertragsdaten' : null,
        error: typeof m.error === 'string' ? m.error : null,
        age_minutes: typeof m.age_minutes === 'number' ? m.age_minutes : null,
        // 'cron' (15-Min-Backstop) oder 'sync-retry' (Chain 15/30/60 s).
        source: typeof m.source === 'string' ? m.source : 'cron',
      });
      if (!ok.ok) {
        return NextResponse.json(
          { error: `alarm mail failed: ${(ok.error ?? 'unknown').slice(0, 300)}` },
          { status: 502, headers: corsHeaders },
        );
      }
      return NextResponse.json({ ok: true }, { headers: corsHeaders });
    }

    // Vertrags-Anhang für den RESEND-Pfad (teamOnlyResend — der Accept-Block
    // oben wurde übersprungen): Kanon aus dem Bucket; fehlt er (Alt-Buchung
    // vor dem Kanon-Refactor), EIN Render mit signed_at der Row (Europe/
    // Berlin) — der dann als Kanon gespeichert wird.
    if (contractAttachment === null && event === 'application_accepted_internal' && metadata && typeof metadata === 'object') {
      const m = metadata as Record<string, unknown>;
      if (m.contract && typeof m.contract === 'object' && typeof m.signatur === 'string' && m.signatur.trim()) {
        const rawAppId = Number(m.application_id);
        const appIdNum = Number.isFinite(rawAppId) ? rawAppId : null;
        let rowSignedAtIso: string | null = null;
        if (appIdNum != null) {
          const { data: accRow } = await supabase
            .from('lead_application_acceptances')
            .select('signed_at')
            .eq('lead_id', lead.id)
            .eq('application_id', appIdNum)
            .maybeSingle();
          rowSignedAtIso = typeof accRow?.signed_at === 'string' ? accRow.signed_at : null;
        }
        contractAttachment = await getOrCreateCanonicalContract(
          supabase,
          lead.id,
          appIdNum,
          m.contract as Record<string, unknown>,
          (m.signatur as string).trim(),
          rowSignedAtIso,
          typeof m.signed_at === 'string' ? (m.signed_at as string) : null,
        );
      }
    }

    // Team notification (fire-and-forget — never blocks the response).
    // - patient_data_saved → einmal pro Lead (Milestone, deduped)
    // - caregiver_invited / caregiver_interest_shown / application_received →
    //   pro Event eine Mail (kein DB-Dedupe), jede mit Pflegekraft-Name.
    // - teamOnlyResend bypasst die Dedup-Sperre, damit ein nachträglicher
    //   Re-Send (z.B. mit neuem PDF-Anhang nach Bugfix) die Team-Mail
    //   tatsächlich erneut auslöst — sonst würde sie wegen isDeduped +
    //   !isFirstOccurrence unterdrückt.
    const shouldNotifyTeam =
      !silent &&
      TEAM_NOTIFY_EVENTS.includes(event) &&
      (!isDeduped || isFirstOccurrence || teamOnlyResend || wiederOffen);

    if (shouldNotifyTeam) {
      const FEEDBACK_ANTWORT: Record<string, string> = {
        passt_nicht: 'Passt nicht',
        spaeter: 'Vielleicht später',
        loslegen: 'Interessant',
        // Bewertungs-Seite (/feedback): War Preis + Pflegekräfte vorab hilfreich?
        hilfreich: 'Hilfreich',
        teils: 'Teilweise hilfreich',
        nein: 'Nicht hilfreich',
      };
      const additionalData: Record<string, unknown> | undefined =
        (event === 'angebots_feedback' || event === 'bewertungs_feedback') && metadata && typeof metadata === 'object'
          ? {
              feedbackText: [
                FEEDBACK_ANTWORT[String((metadata as Record<string, unknown>).feedback_answer)]
                  ?? String((metadata as Record<string, unknown>).feedback_answer ?? '—'),
                (metadata as Record<string, unknown>).feedback_detail,
              ].filter(Boolean).join(' — '),
            }
          :
        TEAM_NOTIFY_CAREGIVER_EVENTS.has(event) && metadata && typeof metadata === 'object'
          ? { caregiverName: metadata.caregiver_name ?? metadata.caregiverName ?? '' }
          : (event === 'application_accepted_internal' && metadata && typeof metadata === 'object'
              ? {
                  caregiverName: metadata.caregiver_name ?? metadata.caregiverName ?? '',
                  caregiverId: metadata.caregiver_id ?? null,
                  applicationId: metadata.application_id ?? null,
                  contractPatient: metadata.contract_patient ?? null,
                  contractContact: metadata.contract_contact ?? null,
                  // Auto-Annahme (2026-07-15): true = StoreConfirmation in mamamia
                  // ist bereits durch (Buchung synchron), false = fehlgeschlagen →
                  // Team-Mail warnt „bitte manuell im SA-Portal annehmen".
                  // undefined (Detektor / ältere Clients) → kein Hinweis.
                  mamamiaAccepted: typeof (metadata as Record<string, unknown>).mamamia_accepted === 'boolean'
                    ? (metadata as Record<string, unknown>).mamamia_accepted
                    : undefined,
                  nachgeholt: nachgeholt || undefined,
                }
              : (event === 'patient_form_location_unresolved' && metadata && typeof metadata === 'object'
                  ? {
                      // Ohne diese Felder stünde in der Mail nur „Lead-Update" —
                      // das Team braucht die PLZ, um anrufen zu können.
                      PLZ: (metadata as Record<string, unknown>).plz || '(leer)',
                      Ort: (metadata as Record<string, unknown>).ort || '(leer)',
                      // Nur wenn zutreffend — sonst stünde in jeder Mail ein
                      // „false", das niemand braucht.
                      ...((metadata as Record<string, unknown>).lookup_down === '1'
                        ? { Hinweis: 'Die Ortssuche war nicht erreichbar — evtl. eine Störung, nicht die PLZ.' }
                        : {}),
                    }
                  : undefined));
      const teamTemplate = getTeamNotificationTemplate(lead as any, event, additionalData as any);
      // Nur die Accept-/Buchungs-Mail bekommt das erweiterte interne BCC.
      const teamMailOptions = event === 'application_accepted_internal'
        ? { extraBcc: ACCEPT_TEAM_NOTIFY_EXTRA_BCC }
        : undefined;
      sendEmail(TEAM_NOTIFY_RECIPIENT, teamTemplate, contractAttachment ? [contractAttachment] : undefined, teamMailOptions).catch((e) =>
        console.error('team notify send threw:', e instanceof Error ? e.message : String(e)),
      );
    }

    // Customer-facing mail (Mail A / Mail B / Mail C — Buchung bestätigt).
    // Fire-and-forget — Mamamia-Hooks / Portal-Trigger dürfen niemals durch
    // eine Mail-Latenz blockiert werden. Bei fehlenden Pflegekraft-Daten
    // loggen wir und überspringen die Mail — der lead_event wird trotzdem
    // aufgezeichnet.
    // Im Team-Only-Resend-Modus wird die Kunden-Mail komplett übersprungen.
    /* Vermittler-Lead: lead.email ist die Adresse eines Geschaeftspartners.
       Mail A/B/C/D und offer_updated sind an den betreuten Kunden
       geschrieben und tragen Links ins Kundenportal — sie duerfen dorthin
       nicht. Der eine Ort reicht: scheduleReactionReminder haengt im
       .then() dieser Versendung, also entfallen mit der Mail auch alle
       fuenf Reaktions-Reminder. Team-Mails laufen weiter — wir wollen jede
       Bewerbung sehen. */
    const istVermittlerLead = Boolean((lead as any)?.vermittler);
    // Mail C eines Akzepts aus dem Portal (Zeile in lead_application_acceptances): Ergebnis an der
    // Zeile (mail_c_status), damit detect einen nie verschickten Mail C nachholt (§7). Der
    // Annahme-Detektor schickt keine application_id — dort gibt es keine Zeile und keinen Status.
    const mailCAppIdRaw = event === 'application_accepted_internal' && !teamOnlyResend && !silent &&
      metadata && typeof metadata === 'object'
      ? Number((metadata as Record<string, unknown>).application_id)
      : NaN;
    const mailCAppId = Number.isFinite(mailCAppIdRaw) ? mailCAppIdRaw : null;
    const mailCErgebnis = (status: 'sent' | 'failed' | 'skipped_vermittler' | 'no_email') =>
      mailCAppId == null
        ? Promise.resolve()
        : supabase
          .rpc('mail_c_finish', { p_lead_id: lead.id, p_application_id: mailCAppId, p_status: status })
          .then(({ error }: { error: { message: string } | null }) => {
            if (error) console.error(`mail_c_finish(${status}) failed (lead=${lead.id}, app=${mailCAppId}):`, error.message);
          });
    if (istVermittlerLead && CUSTOMER_MAIL_EVENTS.has(event)) await mailCErgebnis('skipped_vermittler');
    // Automatische Absage nach 72 h ohne Antwort (detect-caregiver-events): Kunde
    // erfährt, dass die Reservierung abgelaufen ist und die Suche weiterläuft.
    if (
      event === 'application_rejected' && !istVermittlerLead && !teamOnlyResend && !silent &&
      metadata && typeof metadata === 'object' && (metadata as Record<string, unknown>).reason === 'auto_timeout_72h'
    ) {
      try {
        await planeReservierungBeendet(
          supabase, lead as any, (metadata as Record<string, unknown>).caregiver_id, mamamiaJobOfferId,
          (metadata as Record<string, unknown>).application_id ?? null,
        );
      } catch (e) {
        console.error('reservierung_beendet schedule failed:', e instanceof Error ? e.message : String(e));
      }
    }
    if (istVermittlerLead && CUSTOMER_MAIL_EVENTS.has(event)) {
      console.log(`[lead-event] ${event}: Vermittler-Lead ${lead.id} — keine Kundenmail, kein Reminder`);
    }
    if (!teamOnlyResend && !silent && !istVermittlerLead && CUSTOMER_MAIL_EVENTS.has(event)) {
      // patient_data_saved ist deduped (NON_DEDUPED_EVENTS enthält nur die
      // Caregiver-Events) — Mail nur beim ersten Speichern verschicken,
      // sonst spammen wir den Kunden bei jedem Patientendaten-Update.
      const shouldSendCustomerMail = !isDeduped || isFirstOccurrence;

      // Abmeldung (Abmelde-Link, Art. 21 DSGVO): keine automatisierten
      // Kundenmails mehr. Ausnahme: transaktionale Mails (Mail C /
      // Buchungsbestätigung, offer_updated / Preisänderung des eigenen
      // Angebots) — siehe TRANSACTIONAL_MAIL_EVENTS.
      let unsubscribed = false;
      if (!TRANSACTIONAL_MAIL_EVENTS.has(event)) {
        const { data: unsubEvt } = await supabase
          .from('lead_events')
          .select('id')
          .eq('lead_id', lead.id)
          .eq('event_type', 'email_unsubscribed')
          .limit(1);
        unsubscribed = Array.isArray(unsubEvt) && unsubEvt.length > 0;
      }

      if (!shouldSendCustomerMail) {
        console.log(`lead-event ${event}: dedupe — Customer-Mail skipped (lead ${lead.id})`);
      } else if (unsubscribed) {
        console.log(`lead-event ${event}: lead unsubscribed — Customer-Mail skipped (lead ${lead.id})`);
      } else if (!lead.email) {
        console.warn(`lead-event ${event}: lead has no email — mail skipped (lead ${lead.id})`);
        await mailCErgebnis('no_email');
      } else if (event === 'patient_data_saved') {
        // Mail D — kein Caregiver involviert, einfacher Action-CTA in
        // Richtung "Pflegekräfte ansehen + einladen".
        // ABER: konnte der Einsatzort nicht aufgelöst werden (Flag
        // location_unresolved vom Portal, z. B. österreichische PLZ ohne
        // Mamamia-Location), bleibt der Kunde in Mamamia Entwurf — dann wäre
        // "Pflegekräfte können sich bewerben" schlicht falsch. Mail
        // unterdrücken; das Team-Event patient_form_location_unresolved hat den
        // Fall bereits gemeldet, die übrigen patient_data_saved-Effekte
        // (Nudge-Stopp, Kontakt-Sync, Team-Notiz) bleiben.
        const locationUnresolved = !!(metadata && typeof metadata === 'object'
          && (metadata as Record<string, unknown>).location_unresolved);
        if (locationUnresolved) {
          console.log(`lead-event patient_data_saved: Einsatzort unresolved — Mail D unterdrückt (lead ${lead.id})`);
        } else {
          const portalUrl = buildPortalUrl(lead as any);
          // Testphase: Portal-Leads ans Team (Umleitung nur beim Versand).
          const umlD = testphaseUmleitung(lead as any, process.env.PORTAL_TESTPHASE, process.env.PORTAL_TESTPHASE_EMPFAENGER);
          // Bewertungsstand in der Kette, nicht davor: die Antwort an das
          // Portal wartet nicht auf primundus.de (holeBewertungsStand wirft nie).
          holeBewertungsStand()
            .then((bewertung) => {
              const template = getPatientDataSavedEmailTemplate(lead as any, portalUrl, bewertung);
              return sendEmail(umlD?.empfaenger ?? (lead as any).email, umlD ? { ...template, subject: umlD.betreffPraefix + template.subject } : template, undefined,
                umlD ? undefined : { cc: kundenEmpfaenger(lead as any).cc });
            })
            .catch((e) =>
              console.error('customer mail send threw:', e instanceof Error ? e.message : String(e)),
            );
          // „Noch keine Bewerbung? So geht es schneller" nach 48 h (Vorschau v2, Mail 08).
          // Entfällt beim Versand, wenn bis dahin eine Bewerbung oder ein Interesse kam.
          supabase.from('scheduled_emails').insert({
            lead_id: lead.id,
            email_type: 'suche_stand_2tage',
            recipient_email: (lead as any).email,
            scheduled_for: sendezeitIso(new Date(Date.now() + 48 * 60 * 60 * 1000)),
            status: 'pending',
            metadata: {},
          }).then(({ error }: { error: { message: string } | null }) => {
            if (error) console.error('suche_stand_2tage schedule failed:', error.message);
          });
        }
      } else if (event === 'offer_updated' || event === 'bonus_updated') {
        // Aktualisiertes Angebot — alter/neuer Preis + geänderte Angaben aus
        // der Metadata (vom SA-Portal gesetzt; die Kalkulation selbst wurde
        // dort bereits per Service-Key auf den Lead geschrieben) und/oder der
        // Anreisebonus der Familie (T-3570). Ohne plausiblen Preis und ohne
        // Bonus keine Mail — Event bleibt trotzdem aufgezeichnet.
        const m = (metadata ?? {}) as Record<string, unknown>;
        // null/'' = fehlt (Number(null) wäre 0 und stünde als „0 €" in der Mail).
        const zahl = (v: unknown) => (v == null || v === '' ? NaN : Number(v));
        const oldB = zahl(m.old_bruttopreis);
        const newB = zahl(m.new_bruttopreis);
        const eigen = zahl(m.new_eigenanteil);
        const preisOk = Number.isFinite(oldB) && Number.isFinite(newB) && newB > 0;
        // Bonus: null oder 0 = keiner; sonst muss der Betrag > 0 sein, sonst ist die Meldung kaputt (kein Raten).
        const betrag = (v: unknown) => (v == null || Number(v) === 0 ? null : Number(v));
        const bAlt = betrag(m.amount_old);
        const bNeu = betrag(m.amount_new);
        const bonus = m.paid_by === 'customer' && bAlt !== bNeu &&
          [bAlt, bNeu].every((b) => b === null || (Number.isFinite(b) && b > 0))
          ? { alt: bAlt, neu: bNeu }
          : null;
        if (!preisOk && !bonus) {
          console.warn(`lead-event ${event}: missing/invalid prices or bonus in metadata — mail skipped (lead ${lead.id})`);
        } else {
          const rawChanged = Array.isArray(m.changed) ? (m.changed as Array<Record<string, unknown>>) : [];
          const portalUrl = buildPortalUrl(lead as any);
          const umlO = testphaseUmleitung(lead as any, process.env.PORTAL_TESTPHASE, process.env.PORTAL_TESTPHASE_EMPFAENGER);
          holeBewertungsStand()
            .then((bewertung) => {
              const template = getOfferUpdatedEmailTemplate(
                lead as any,
                {
                  oldBruttopreis: preisOk ? oldB : null,
                  newBruttopreis: preisOk ? newB : null,
                  newEigenanteil: preisOk && Number.isFinite(eigen) ? eigen : null,
                  bonus,
                  changed: rawChanged.map((c) => ({
                    name: typeof c?.name === 'string' ? c.name : undefined,
                    alt: typeof c?.alt === 'string' ? c.alt : undefined,
                    neu: typeof c?.neu === 'string' ? c.neu : undefined,
                  })),
                },
                portalUrl,
                bewertung,
              );
              return sendEmail(umlO?.empfaenger ?? (lead as any).email, umlO ? { ...template, subject: umlO.betreffPraefix + template.subject } : template, undefined,
                umlO ? undefined : { cc: kundenEmpfaenger(lead as any).cc });
            })
            .catch((e) =>
              console.error('customer mail send threw:', e instanceof Error ? e.message : String(e)),
            );
        }
      } else {
        // Caregiver-Event-Mails (A/B/C) — Foto inline einbetten (CID) —
        // presigned S3-URLs laufen nach 30 Min ab, daher nicht zuverlässig
        // direkt im HTML referenzierbar.
        const caregiver = extractCaregiverDisplay(metadata);
        // Reservierung VOR dem Versand: ein zweiter Aufruf (Portal-Wiederholung, Nachholen) schickt
        // dann keinen zweiten Mail C.
        const mailCFrei = mailCAppId == null || !caregiver
          ? true
          : await supabase
            .rpc('mail_c_claim', { p_lead_id: lead.id, p_application_id: mailCAppId })
            .then(({ data, error }: { data: boolean | null; error: { message: string } | null }) => {
              if (error) console.error(`mail_c_claim failed (lead=${lead.id}, app=${mailCAppId}):`, error.message);
              // Fehler der Reservierung: lieber senden (so wie vor dieser Änderung) als still schlucken.
              return error ? true : data === true;
            });
        if (!caregiver) {
          console.warn(`lead-event ${event}: caregiver display data missing in metadata — mail skipped (lead ${lead.id})`);
          await mailCErgebnis('failed');
        } else if (!mailCFrei) {
          console.log(`lead-event ${event}: Mail C schon reserviert/verschickt — kein zweiter (lead ${lead.id}, app ${mailCAppId})`);
        } else {
          // Multi-Job (Bug #25): Mail über eine Bewerbung auf Job X öffnet das
          // Portal AUF Job X (&job=<lead_jobs.id>) — nicht auf dem Default-Job.
          const leadJobUuid = await resolveLeadJobUuid(supabase, lead.id, mamamiaJobOfferId);
          const portalUrl = appendJobParam(buildPortalUrl(lead as any), leadJobUuid);
          const caregiverIdRaw = metadata?.caregiver_id ?? metadata?.caregiverId;
          const offer = extractOffer(metadata);
          buildCustomerCaregiverMailWithInlinePhoto(
            event as CaregiverMailEvent,
            lead as any,
            caregiver,
            portalUrl,
            offer,
            !!contractAttachment,
          )
            .then(({ template, attachments }) => {
              // Mail C (Buchungsbestätigung): Vertrag-HTML zusätzlich anhängen.
              const umlC = testphaseUmleitung(lead as any, process.env.PORTAL_TESTPHASE, process.env.PORTAL_TESTPHASE_EMPFAENGER);
              return sendEmail(
                umlC?.empfaenger ?? (lead as any).email,
                umlC ? { ...template, subject: umlC.betreffPraefix + template.subject } : template,
                contractAttachment ? [...(attachments ?? []), contractAttachment] : attachments,
                umlC ? undefined : { cc: kundenEmpfaenger(lead as any).cc },
              );
            })
            .then(async (result) => {
              await mailCErgebnis(result?.success ? 'sent' : 'failed');
              // Reaktions-Reminder schedulen — 1h nach Mail A/B, falls
              // der Kunde bis dahin keine Reaktion (positiv ODER negativ)
              // gezeigt hat. Nur für die zwei zeitkritischen Events, nicht
              // für application_accepted_internal (= Endpunkt der Kette).
              if (
                result?.success &&
                (event === 'caregiver_interest_shown' || event === 'application_received')
              ) {
                scheduleReactionReminder(
                  supabase,
                  lead.id,
                  (lead as any).email,
                  event,
                  caregiver,
                  caregiverIdRaw,
                  mamamiaJobOfferId,
                  metadata && typeof metadata === 'object'
                    ? (metadata as Record<string, unknown>).caregiver_germany_skill ?? null
                    : null,
                  metadata && typeof metadata === 'object'
                    ? ((metadata as Record<string, unknown>).application_id as number | string | null | undefined) ?? null
                    : null,
                );
              }
            })
            .catch((e) => {
              console.error('customer mail send threw:', e instanceof Error ? e.message : String(e));
              return mailCErgebnis('failed');
            });
        }
      }
    }

    return NextResponse.json({ ok: true }, { headers: corsHeaders });
  } catch (error) {
    console.error('lead-event error:', error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: 'failed' }, { status: 500, headers: corsHeaders });
  }
}

// ─── Telemetria RAM (diagnoza OOM — plan 2026-08-09; format: [req] …) ───
import { withMem } from '@/lib/memlog';
export const GET = withMem('lead-event GET', handleGet);
export const POST = withMem('lead-event POST', handlePost);
