// Reports customer milestones back to the kostenrechner lead so the Nachfass
// follow-up emails can branch (portal_opened → patient_data_saved →
// caregiver_invited) and so the team gets a notification mail when the lead
// progresses (patient profile filled / caregiver invited).
// Fire-and-forget: never blocks the UI, never throws.
// The kostenrechner /api/lead-event endpoint also dedupes server-side for
// portal_opened / patient_data_saved; caregiver_invited is intentionally NOT
// deduped on the server so each invite produces one team mail.

import type { GeraetKlasse } from './messWerte';

export const KOSTENRECHNER_URL =
  import.meta.env.VITE_KOSTENRECHNER_URL || 'https://kostenrechner.primundus.de';

export type LeadEvent =
  | 'portal_opened'
  | 'portal_reopened'             // JEDES Öffnen (auch aus Mails) — Server dedupliziert es nicht; reine Messung (07.09.2026)
  | 'patient_data_saved'
  | 'caregiver_invited'
  | 'caregiver_declined'           // customer hat eine Pflegekraft abgelehnt (matching ODER interest)
  | 'caregiver_declined_undone'    // customer hat die Ablehnung rückgängig gemacht (Undo)
  | 'application_rejected'        // customer Bewerbung abgelehnt
  | 'patient_form_step'           // Patientenbogen: Schritt erreicht (metadata.step) — Abbruch-Analyse; Server speichert jeden (nicht dedupliziert, Registry #109), Sitzungs-Schlüssel mit Schritt (Registry #122)
  | 'patient_form_save_failed'    // Patientenbogen: Server-Save gescheitert (metadata.error)
  | 'patient_form_location_unresolved' // Einsatzort nicht auf einen Mamamia-location_id auflösbar → Speichern abgelehnt (Registry #65); Team-Mail
  | 'angebots_feedback'           // Rückmeldung zum Angebot: ein Tap + optionales Detail
  // Unsichtbare Messpunkte (Registry #123, Martin 14.10.2026): nur aufzeichnen, nie eine Mail, nie ein Status-Wechsel.
  // Der Server dedupliziert sie nicht (NON_DEDUPED_EVENTS); einmal je Sitzung zählt der Schlüssel in `dedupeKey`.
  | Messpunkt;

/** Die unsichtbaren Messpunkte des Portals (Registry #123). Spiegel von `project 3/lib/messpunkte.ts` (MESSPUNKTE) —
 *  ein Test vergleicht beide Listen. */
export const MESSPUNKTE = [
  'profil_geoeffnet',         // Profil einer Pflegekraft geöffnet {caregiver_id, quelle, vor_speichern}
  'einladen_getippt',         // „Einladen" getippt, auch mit Schloss vor dem Speichern {caregiver_id, quelle, vor_speichern}
  'warum_geoeffnet',          // Pop-up „Warum erst die Pflegesituation?" geöffnet
  'bestpreis_geoeffnet',      // Pop-up Bestpreisgarantie geöffnet
  'kosten_aufgeklappt',       // „Alle Kosten im Überblick" aufgeklappt
  'faq_geoeffnet',            // eine Häufige Frage aufgeklappt {frage}
  'kalender_geoeffnet',       // Kalender des Startdatums geöffnet
  'kalender_zu_ohne_datum',   // Kalender zu, ohne dass ein Tag gewählt wurde und das Feld leer ist
  // Feld-Messung im Patientenbogen (Registry #132, Martin 16.10. „Ja“, 20.10. „mach was sinnvoll ist“):
  'formular_sichtbar',        // erstes Feld des Patientenbogens zur Hälfte im Bild {schritt, vor_speichern}
  'feld_beruehrt',            // ein Feld auf Seite 1 oder 3 angetippt oder fokussiert {schritt, feld, vor_speichern}
  'weiter_blockiert',         // „Weiter“/„Speichern“ getippt, Pflichtangaben fehlen {schritt, offen, vor_speichern}
  'zur_pflegesituation',      // Knopf oder Link ins Formular getippt {quelle, vor_speichern}
  // Kernmessung (Registry #144, Martin 02.11.): zeigt, ob Kunden nicht tippen oder etwas bricht.
  'weiter_getippt',           // Tipp auf „Weiter“/„Speichern“, vor jeder Prüfung {schritt, tipp, vor_speichern}
  'knopf_im_bild',            // „Weiter“/„Speichern“ zur Hälfte im Bild {schritt, vor_speichern}
  'feld_gewaehlt',            // Feld durch den Kunden von leer auf belegt {schritt, feld, vor_speichern}
  'hinweis_im_bild',          // nach gestopptem „Weiter“: erstes rotes Feld im Bild? {schritt, im_bild}
  'speichern_gestartet',      // Speichern beginnt {versuch, vor_speichern}
  'speichern_antwort',        // Ergebnis des Speicherns {versuch, ergebnis, fehler_art, dauer_ms, vor_speichern}
  'portal_verlassen',         // Seite versteckt oder verlassen {art, sekunden, schritt, formular_offen, vor_speichern}
  'portal_fehler',            // JS-Fehler {art, name, text} (ohne Werte, fehlerKurz)
  'portal_ladefehler',        // Laden gescheitert {quelle}
  'pflegekraefte_geladen',    // erste Liste {anzahl, mit_foto, dauer_ms, vor_speichern}
  // Pflegekräfte zuerst (Registry #145, Martin 03.11.): Vormerken vor dem Speichern, Einladen danach.
  'einladung_vorgemerkt',     // „Einladen" vor dem Speichern → Pflegekraft vorgemerkt {caregiver_id}, je Pflegekraft einmal
  'einladung_nach_speichern', // nach dem ersten Speichern automatisch eingeladen {anzahl: versucht, ok: davon eingeladen}
  // Minimal-Einstieg: Link „5 weitere Pflegekräfte anzeigen“ unter der Liste, höchstens zweimal {seite: 1 | 2}; aus dem Profil
  // („Weitere Pflegekräfte ansehen“, Registry #216) mit {quelle: 'profil'}.
  'weitere_pflegekraefte',
] as const;
export type Messpunkt = typeof MESSPUNKTE[number];

/** Woher ein Profil geöffnet wurde. */
export type ProfilQuelle = 'karte' | 'liste' | 'interesse' | 'bewerbung' | 'bearbeitet' | 'gebucht' | 'mail' | 'sonstige';
/** Wo „Einladen" getippt wurde. */
export type EinladenQuelle = 'karte' | 'interesse' | 'profil';
/** Welcher Weg ins Formular führte (Registry #132): Kasten über den Pflegekräften, Pop-up „Warum erst die
 *  Pflegesituation?", Karte einer Pflegekraft, „So geht es weiter", schwebende Frage, Mail-Link `goto=anfragen`,
 *  „Stand heute" nach dem Absenden. */
export type FormularQuelle = 'kasten' | 'warum' | 'karte' | 'schritte' | 'frage' | 'mail' | 'stand'
  // Registry #145: Knopf im Fenster „{Name} einladen" (Pflegekräfte zuerst).
  | 'einladen_fenster'
  // Registry #147: vom 08. bis 13.11.2026 der feste Knopf „Bewerbungen erhalten" im ersten Bild (mit #162 entfernt); seit
  // Registry #163 (14.11.2026) der grüne Knopf „Pflegesituation vervollständigen" im Kasten unter der Liste.
  | 'hauptknopf'
  // Registry #236: nur in der neuen Fassung des A/B-Tests, Knopf über den Pflegekräften.
  | 'oben';

// Mini-Snapshot der Nurse-Daten, die wir brauchen um eine declined-from-
// Interest Pflegekraft im bearbeitet-Bereich als virtuelle MatchCard zu
// rendern. Wird beim Dismissen einer Interest-Karte in lead_events
// gespeichert, weil Mamamia die Pflegekraft danach permanent aus den
// Interest-/Matching-Listen entfernt und wir sonst keine Daten mehr für
// Name/Foto/Erfahrung hätten.
export interface CaregiverSnapshot {
  name?: string;
  age?: number;
  image?: string;
  color?: string;
  experience?: string;
  experienceYears?: number;
  languageLevel?: string;
  languageBars?: number;
  historyAssignments?: number;
  historyAvgDurationMonths?: number;
}

export interface LeadEventMetadata {
  // portal_opened: Quell-Markierung aus dem Mail-Link (?m=pn1|pn2|pn3|wp) —
  // ordnet den Portal-Besuch der auslösenden Nachfass-Mail zu (14.08.).
  mail_source?: string;
  // portal_reopened: Referrer-Host (z. B. mail.google.com) — belegt Rückkehr aus
  // einer Mail, wenn kein ?m= im Link steckt. Ohne Referrer (iOS-Mail) fehlt es.
  referrer?: string;
  // patient_form_step: erreichter Schritt (0-basiert); patient_form_save_failed: Fehlertext.
  step?: number;
  error?: string;
  // caregiver_invited / caregiver_declined / application_rejected:
  // which caregiver (id + display name). Optional — older callers without
  // these fields still work.
  caregiver_id?: number | string;
  caregiver_name?: string;
  // application_rejected: Mamamia-Application-ID + optional Begründung des
  // Kunden — landet im lead_event-metadata für Audit.
  application_id?: string | number;
  reject_message?: string;
  // patient_data_saved: customer's current phone number from the form so
  // the kostenrechner endpoint can refresh leads.telefon (kept in sync with
  // Mamamia Customer.phone after a step-4 edit). Optional.
  phone?: string;
  // caregiver_declined (Interest-Dismiss-Pfad): Nurse-Snapshot damit die
  // declined Pflegekraft im bearbeitet-Bereich als virtual MatchCard
  // rekonstruiert werden kann nach Reload / cross-device.
  caregiver_snapshot?: CaregiverSnapshot;
  // caregiver_declined: Origin-Marker — 'interest' wenn aus Interest-
  // Dismiss-Pfad gekommen (= virtual declined MatchCard rendern),
  // 'matching' (oder undefined) wenn normal aus declineNurse.
  decline_origin?: 'interest' | 'matching';
  // patient_form_location_unresolved: die vom Kunden eingegebene PLZ + Ort,
  // die sich nicht auf einen Mamamia-location_id auflösen ließen.
  plz?: string;
  ort?: string;
  // patient_form_location_unresolved: gesetzt ('1'), wenn nicht Mamamia „kenne
  // ich nicht" gesagt hat, sondern der Lookup selbst scheiterte (Proxy/Netz).
  // Diese Variante geht mit notify=false raus — eine Störung ist Sache des
  // Monitorings, nicht des Postfachs (Registry #65).
  lookup_down?: string;
  // patient_data_saved: gesetzt ('1'), wenn der Einsatzort nicht aufgelöst
  // werden konnte. Seit Registry #65 setzt das Portal die Flagge nicht mehr
  // (ohne location_id wird gar nicht gespeichert); der Kostenrechner wertet
  // sie weiter aus, weil ein vor dem Deploy geöffneter Tab sie noch schickt.
  location_unresolved?: string;
  // angebots_feedback: die Antwort auf „Wie geht es bei Ihnen weiter?" und —
  // sofern der Kunde die Rückfrage nicht übersprungen hat — das Detail
  // (Grund bei „passt_nicht", Zeitpunkt bei „spaeter"). Das Detail kommt in
  // einem ZWEITEN Event nach; das erste trägt nur die Antwort.
  feedback_answer?: 'passt_nicht' | 'spaeter' | 'loslegen';
  feedback_detail?: string;
  // '1' = die ENDGÜLTIGE Meldung, an der die Team-Mail hängt. Der erste Tap
  // wird still aufgezeichnet (notify:false) und trägt die Markierung NICHT.
  // Ohne sie stünden in der Timeline zwei gleich aussehende Zeilen und
  // niemand wüsste, welche eine Mail ausgelöst hat (Lehre aus den Seed-
  // Events, Bug #25).
  feedback_final?: string;
  // Messpunkte (Registry #123) — keine Personendaten, nur Kennungen und Zustände.
  // profil_geoeffnet / einladen_getippt: woher, und ob die Pflegesituation noch nie gespeichert wurde.
  quelle?: ProfilQuelle | EinladenQuelle | FormularQuelle;
  vor_speichern?: boolean;
  // faq_geoeffnet: kurzer Schlüssel der Frage (FAQ_SCHLUESSEL in FaqListe), nie der Wortlaut.
  frage?: string;
  // Feld-Messung (Registry #132): Schritt des Patientenbogens (0-basiert), Schlüssel des Felds (`data-field`, z. B.
  // 'geschlecht'), offene Pflichtfelder als Schlüssel. Nie ein eingegebener Wert.
  schritt?: number;
  feld?: string;
  offen?: string[];
  // Kernmessung (Registry #144): nur Klassen, Zähler und Schlüssel, nie ein eingegebener Wert.
  geraet?: GeraetKlasse['geraet'];
  browser?: GeraetKlasse['browser'];
  in_app?: boolean;
  hoehe?: GeraetKlasse['hoehe'];
  tipp?: number;
  im_bild?: boolean;
  versuch?: number;
  ergebnis?: 'ok' | 'fehler' | 'einsatzort' | 'ohne_verbindung';
  fehler_art?: 'zugang' | 'netz' | 'sonst';
  dauer_ms?: number;
  art?: 'versteckt' | 'verlassen' | 'js' | 'promise';
  sekunden?: number;
  formular_offen?: boolean;
  name?: string;
  text?: string;
  quelle_laden?: 'lead' | 'stoerung' | 'sitzung' | 'abgelaufen' | 'kunde' | 'pflegekraefte';
  anzahl?: number;
  /** pflegekraefte_geladen (Registry #216): davon passend, offen und mit Foto (die Zahl in „5 von 267“). */
  mit_foto?: number;
  // einladung_nach_speichern (Registry #145): wie viele der versuchten Einladungen angekommen sind (Zahl, kein Name).
  ok?: number;
  /** weitere_pflegekraefte: die wievielte weitere Seite (1 oder 2). */
  seite?: number;
}

// Session-level dedupe so a re-render or repeated save doesn't spam the
// endpoint. For caregiver_invited we include the caregiver id in the key so
// inviting different caregivers in the same session each produces an event.
// For patient_form_step the step is part of the key (Registry #122).
// For patient_data_saved we include phone so a re-save with an edited
// number actually reaches the server (where leads.telefon gets refreshed).
const sent = new Set<string>();

function dedupeKey(token: string, event: LeadEvent, metadata?: LeadEventMetadata): string {
  if (event === 'caregiver_invited' && metadata?.caregiver_id != null) {
    return `${token}:${event}:${String(metadata.caregiver_id)}`;
  }
  if (event === 'patient_data_saved' && metadata?.phone) {
    return `${token}:${event}:${metadata.phone}`;
  }
  // Rückmeldung zum Angebot: Antwort UND Detail gehören in den Schlüssel.
  // Sonst schluckt der Sitzungs-Dedupe den zweiten Aufruf (erst der Tap, dann
  // das Detail) — das Detail käme nie am Server an, und wer seine Antwort
  // korrigiert, würde ebenfalls ignoriert.
  if (event === 'angebots_feedback') {
    return `${token}:${event}:${metadata?.feedback_answer ?? ''}:${metadata?.feedback_detail ?? ''}`;
  }
  // Einsatzort: PLZ UND die Störungs-Variante gehören in den Schlüssel. Ohne
  // die PLZ bliebe eine Korrektur („50348" → „50384", auch falsch) stumm; ohne
  // lookup_down würde ein Proxy-Ausfall (silent) den Schlüssel besetzen und die
  // spätere ECHTE Ablehnung derselben PLZ schlucken — also genau die Mail, für
  // die das Team-Ereignis existiert (Registry #65).
  if (event === 'patient_form_location_unresolved') {
    return `${token}:${event}:${metadata?.plz ?? ''}:${metadata?.lookup_down ?? ''}`;
  }
  // Patientenbogen: der erreichte Schritt gehört in den Schlüssel (Registry #122). Ohne ihn besetzte der erste Schritt
  // den Schlüssel, und je Seitenaufruf kam nur er beim Server an — obwohl der Server seit Registry #109 jeden Schritt
  // speichert. Wo im Bogen abgebrochen wird, war deshalb nicht messbar.
  if (event === 'patient_form_step') {
    return `${token}:${event}:${metadata?.step ?? ''}`;
  }
  // Messpunkte (Registry #123): je Pflegekraft einmal, getrennt vor und nach dem ersten Speichern (dieselbe Pflegekraft
  // nach dem Speichern noch einmal anzusehen ist eine eigene Aussage); je Frage einmal. Die übrigen einmal je Sitzung.
  if (event === 'profil_geoeffnet' || event === 'einladen_getippt') {
    return `${token}:${event}:${metadata?.caregiver_id ?? ''}:${metadata?.vor_speichern ? 1 : 0}`;
  }
  if (event === 'faq_geoeffnet') {
    return `${token}:${event}:${metadata?.frage ?? ''}`;
  }
  // Feld-Messung (Registry #132): je Feld einmal; „Weiter“ ohne Pflichtangaben je Schritt und Satz offener Felder
  // einmal (wer ein Feld nachträgt und wieder scheitert, ist eine neue Aussage).
  if (event === 'feld_beruehrt') {
    return `${token}:${event}:${metadata?.feld ?? ''}`;
  }
  if (event === 'weiter_blockiert') {
    return `${token}:${event}:${metadata?.schritt ?? ''}:${(metadata?.offen ?? []).join(',')}`;
  }
  // Weg ins Formular: je Quelle einmal (wer erst den Kasten, später den Karten-Knopf nimmt, zählt bei beiden).
  if (event === 'zur_pflegesituation') {
    return `${token}:${event}:${metadata?.quelle ?? ''}`;
  }
  // Kernmessung (Registry #144): je Tipp, je Schritt, je Feld, je Speicherversuch; Verlassen je Stand, damit Rückkehr
  // und erneutes Verlassen sichtbar bleiben; Fehler je Art und Text, Ladefehler je Quelle.
  if (event === 'weiter_getippt') return `${token}:${event}:${metadata?.schritt ?? ''}:${metadata?.tipp ?? ''}`;
  if (event === 'knopf_im_bild') return `${token}:${event}:${metadata?.schritt ?? ''}`;
  if (event === 'feld_gewaehlt') return `${token}:${event}:${metadata?.feld ?? ''}`;
  if (event === 'hinweis_im_bild') return `${token}:${event}:${metadata?.schritt ?? ''}:${metadata?.im_bild ? 1 : 0}`;
  if (event === 'speichern_gestartet' || event === 'speichern_antwort') return `${token}:${event}:${metadata?.versuch ?? ''}`;
  if (event === 'portal_verlassen') return `${token}:${event}:${metadata?.art ?? ''}:${metadata?.schritt ?? ''}:${metadata?.formular_offen ? 1 : 0}`;
  if (event === 'portal_fehler') return `${token}:${event}:${metadata?.art ?? ''}:${metadata?.name ?? ''}:${metadata?.text ?? ''}`;
  if (event === 'portal_ladefehler') return `${token}:${event}:${metadata?.quelle_laden ?? ''}`;
  // Pflegekräfte zuerst (Registry #145): Vormerken je Pflegekraft einmal; das Einladen nach dem Speichern einmal je Sitzung.
  if (event === 'einladung_vorgemerkt') return `${token}:${event}:${metadata?.caregiver_id ?? ''}`;
  // Weitere Pflegekräfte: je Seite einmal.
  if (event === 'weitere_pflegekraefte') return `${token}:${event}:${metadata?.seite ?? ''}`;
  return `${token}:${event}`;
}

export function reportLeadEvent(
  token: string | null | undefined,
  event: LeadEvent,
  metadata?: LeadEventMetadata,
  /** `false` = nur aufzeichnen, keine Mail (Bridge: `silent`). Gebraucht für
   *  Zwischenstände, die den Eintrag sichern sollen, ohne das Team zu
   *  benachrichtigen — z. B. der erste Tap der Angebots-Rückmeldung, bevor
   *  die endgültige Antwort feststeht. */
  notify?: boolean,
): void {
  // Vorschau (?preview=…, Token „preview-token"): nichts an den Server senden.
  if (!token || token === 'preview-token') return;
  const key = dedupeKey(token, event, metadata);
  if (sent.has(key)) return;
  sent.add(key);

  const body: Record<string, unknown> = { token, event };
  if (metadata && Object.keys(metadata).length > 0) {
    body.metadata = metadata;
  }
  if (notify === false) {
    body.notify = false;
  }

  fetch(`${KOSTENRECHNER_URL}/api/lead-event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    // Beim Verlassen bricht der Browser normale Anfragen ab.
    ...(event === 'portal_verlassen' ? { keepalive: true } : {}),
  }).catch(() => {
    // Fire-and-forget. On failure, drop the dedupe key so a later attempt
    // can retry (e.g. patient_data_saved fires again on the next save).
    sent.delete(key);
  });
}

/* Registry #207: Das Portal wurde über den Link der Bestätigungsmail des Rechners geöffnet (`&m=best`).
   Die Bridge schickt dann die Anfrage ab, die auf die Bestätigung wartet. Der Aufrufer wartet auf die Antwort,
   BEVOR er das Angebot lädt — sonst sähe der Kunde noch das alte. Ferngesteuerte Browser (Mail-Scanner, die
   Links ausführen) melden nichts.
   `false` = ungewiss, ob die neuen Angaben angekommen sind (Bridge meldet `fehler`, antwortet nicht oder mit
   5xx, oder braucht länger als 12 s): Der Aufrufer zeigt dann die Störungsseite, nicht das alte Angebot.
   Ein 4xx (Schlüssel unbekannt, Bridge kennt das Ereignis noch nicht) ist kein Fehler dieser Art — das klärt
   das Laden des Angebots danach. */
export async function rechnerLinkMelden(token: string): Promise<boolean> {
  if (!token || token === 'preview-token' || navigator.webdriver) return true;
  const antwort = await Promise.race([
    fetch(`${KOSTENRECHNER_URL}/api/lead-event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, event: 'rechner_link_geoeffnet' }),
    }).then(async (r) => (r.status >= 500 ? false : r.ok ? (await r.json())?.status !== 'fehler' : true)).catch(() => false),
    new Promise<boolean>((fertig) => setTimeout(() => fertig(false), 12000)),
  ]);
  return antwort;
}

// Fetch persistent lead_events for the given token. Used by the portal
// on mount to rehydrate Interest-Origin tracking + dismissed-Interest
// reconstruction (überlebt F5, cross-device). Best-effort — failures
// loggen + leeres Array zurückgeben damit das Portal-UI weiterläuft.
export interface FetchedLeadEvent {
  id: string;
  event_type: string;
  metadata: any;
  created_at: string;
}

export async function fetchLeadEvents(
  token: string | null | undefined,
  eventTypes?: LeadEvent[] | string[],
): Promise<FetchedLeadEvent[]> {
  return (await fetchLeadEventsOderNull(token, eventTypes)) ?? [];
}

/**
 * Wie fetchLeadEvents, aber null, wenn die Brücke nicht geantwortet hat (Netz, HTTP-Fehler, kaputtes JSON). Die
 * Gebucht-Seite braucht den Unterschied: Die Wartezeile „… sehen Sie hier, sobald …" steht nur nach einer echten
 * Antwort (Spezifikation 7, Regel 4).
 */
export async function fetchLeadEventsOderNull(
  token: string | null | undefined,
  eventTypes?: LeadEvent[] | string[],
): Promise<FetchedLeadEvent[] | null> {
  if (!token || token === 'preview-token') return null;
  const params = new URLSearchParams({ token });
  if (eventTypes && eventTypes.length > 0) params.set('types', eventTypes.join(','));
  try {
    const res = await fetch(`${KOSTENRECHNER_URL}/api/lead-event?${params}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    return Array.isArray(json?.events) ? (json.events as FetchedLeadEvent[]) : null;
  } catch {
    return null;
  }
}

// ─── Angebots-Rückmeldung: Ruhezeit ────────────────────────────────────────
// Nach einer Antwort (oder einem Wegklicken) ist für RUHEZEIT_TAGE Ruhe.
// Vorher galt das nur für die Sitzung — wer antwortete und neu lud, wurde
// sofort wieder gefragt (Martin, 12.08.). Danach darf die Frage wieder
// auftauchen: Nach einer Woche IST „Vielleicht später" eine neue Frage.
//
// Als reine Funktion, damit die Regel prüfbar ist statt nur im Effekt zu leben.
export const FEEDBACK_RUHEZEIT_TAGE = 7;

/** Liegt der Stempel (ms seit Epoche, als String aus localStorage) noch
 *  innerhalb der Ruhezeit? Unlesbare/fehlende/zukünftige Werte → false,
 *  also lieber fragen als für immer verstummen. */
export function feedbackInRuhezeit(
  stamp: string | null | undefined,
  now: number = Date.now(),
  tage: number = FEEDBACK_RUHEZEIT_TAGE,
): boolean {
  if (!stamp) return false;
  const t = Number(stamp);
  if (!Number.isFinite(t) || t <= 0) return false;
  const alter = now - t;
  if (alter < 0) return false; // Uhr verstellt / Stempel aus der Zukunft
  return alter < tage * 24 * 60 * 60 * 1000;
}
