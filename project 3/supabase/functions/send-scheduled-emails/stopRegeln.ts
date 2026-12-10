// Stopp- und Zeitregeln der Kundenmails (Martin 26.09.2026: „mach die Mails", Funktion und
// Conversion prüfen). Pure Funktionen, separat wegen Testbarkeit (_tests/stopRegeln.test.ts);
// index.ts liest die Lage aus der Datenbank und fragt hier, was mit der Zeile passiert.
//
// Was vorher schief lief:
//  - „Vier Dinge", Nachfass 2 und Nachfass 3 liefen weiter, obwohl die Pflegesituation schon
//    abgesendet war („kann ich Ihnen beim Ausfüllen helfen?" an jemanden, der fertig ist).
//  - Die Erinnerungen +1 h / +4 h / +12 h landeten bei Abend- und Nachtbewerbungen gebündelt um
//    8 Uhr, die letzte (+70 h) fiel bei Nachtbewerbungen hinter die automatische Absage.
//  - „Neue Pflegekräfte" ging nachts raus und auch dann, wenn gerade eine Bewerbung reserviert war.
import type { LeadMilestone } from "./meilenstein.ts";
import { ausDerNachtruhe, inNachtruhe } from "./quietHours.ts";

const STUNDE = 60 * 60 * 1000;

/** Muss zu AUTO_REJECT_AFTER_HOURS in detect-caregiver-events und src/lib/reservierung.ts passen. */
export const RESERVIERUNG_STUNDEN = 72;

// ── Mails vor dem Absenden ────────────────────────────────────────────────

/** Diese Mails bitten darum, die Pflegesituation zu beschreiben. Steht sie, sind sie erledigt. */
export const VOR_DEM_ABSENDEN: ReadonlySet<string> = new Set(["warum_primundus", "nachfass_2", "nachfass_3"]);

export function vorAbsendenStopp(lage: {
  beauftragt: boolean;
  nichtInteressiert: boolean;
  meilenstein: LeadMilestone;
}): string | null {
  if (lage.meilenstein === "caregiver_invited") return "caregiver_invited";
  if (lage.meilenstein === "patient_data_saved") return "patient_data_saved";
  if (lage.nichtInteressiert) return "nicht_interessiert";
  if (lage.beauftragt) return "betreuung_beauftragt";
  return null;
}

// ── Abschluss-Mail (nachfass_3) ───────────────────────────────────────────

/** Antworten des Kunden auf die Nachfrage (Rückmeldeseite, Registry #198): „Ja, ich habe noch
 *  Interesse" bzw. „Anfrage wieder öffnen" (kunde_interesse_mail) und „Rückruf anfordern"
 *  (rueckruf_erbeten_mail). „Später" und „Nicht mehr relevant" laufen über Pause und Status. */
export const ANTWORT_AUF_NACHFRAGE = ["kunde_interesse_mail", "rueckruf_erbeten_mail"] as const;

/** Die Abschluss-Mail („ich schließe Ihre Anfrage ab") entfällt, wenn der Kunde seit dem Einplanen
 *  geantwortet hat. Die Rückmeldeseite cancelt die Zeile schon selbst; diese Prüfung fängt den
 *  Fall ab, dass der Cancel dort scheiterte oder die Zeile gerade in Arbeit war (dafür schreibt
 *  die Seite das Ereignis VOR ihrer Team-Mail). Ohne lesbaren Zeitpunkt des Einplanens zählt
 *  jede Antwort (im Zweifel keine Abschluss-Mail). */
export function abschlussStopp(
  ereignisse: { event_type: string; created_at: string }[],
  eingeplantIso: string | null | undefined,
): string | null {
  const ab = Date.parse(eingeplantIso ?? "");
  const geantwortet = ereignisse.some((e) =>
    (ANTWORT_AUF_NACHFRAGE as readonly string[]).includes(e.event_type)
    && (!Number.isFinite(ab) || Date.parse(e.created_at) >= ab)
  );
  return geantwortet ? "kunde_hat_geantwortet" : null;
}

// ── Erinnerungen an eine Bewerbung ────────────────────────────────────────

/** Neue Typen (Plan in lib/erinnerungsplan.ts). Präfix `application_` bleibt: bewertung.ts hält
 *  die Bewertungsanfrage zurück, solange solche Mails offen sind. */
export const ERINNERUNG_NEU = ["application_erinnerung_1", "application_erinnerung_2", "application_erinnerung_letzte"] as const;
/** Alte Typen aus der Warteschlange: laufen durch denselben neuen Baustein. */
export const ERINNERUNG_ALT = ["application_reminder", "application_reminder_4h", "application_reminder_12h", "application_last_chance"] as const;
export const ERINNERUNG_TYPEN: ReadonlySet<string> = new Set<string>([...ERINNERUNG_NEU, ...ERINNERUNG_ALT]);

export type ErinnerungStufe = "1" | "2" | "letzte";

export function erinnerungStufe(typ: string): ErinnerungStufe | null {
  switch (typ) {
    case "application_erinnerung_1":
    case "application_reminder":
    case "application_reminder_4h":
    case "application_reminder_12h":
      return "1";
    case "application_erinnerung_2":
      return "2";
    case "application_erinnerung_letzte":
    case "application_last_chance":
      return "letzte";
    default:
      return null;
  }
}

/** Ende der Reservierung: frühestes echtes `application_received` des Paars + 72 h, auf die
 *  volle Stunde ABgerundet — dieselbe Regel wie der Countdown im Portal (src/lib/reservierung.ts).
 *  Ohne Anker kein Ende (nicht raten). */
export function reservierungsEnde(eingaengeMs: number[]): Date | null {
  const gueltig = eingaengeMs.filter((ms) => Number.isFinite(ms));
  if (gueltig.length === 0) return null;
  return new Date(Math.floor((Math.min(...gueltig) + RESERVIERUNG_STUNDEN * STUNDE) / STUNDE) * STUNDE);
}

/** `metadata.reserviert_bis` der Zeile (neue Zeilen) hat Vorrang, sonst aus den Eingängen. */
export function reserviertBisAus(metaBis: unknown, eingaengeMs: number[]): Date | null {
  if (typeof metaBis === "string") {
    const t = Date.parse(metaBis);
    if (Number.isFinite(t)) return new Date(t);
  }
  return reservierungsEnde(eingaengeMs);
}

/** Unter einer Stunde Rest kommt keine Erinnerung mehr (der Kunde schafft es nicht mehr, und
 *  die Mail käme womöglich nach der Absage an). */
export const MIN_REST_MS = 1 * STUNDE;
/** Mindestabstand zwischen zwei Mails zur selben Bewerbung (Mail B oder Erinnerung). */
export const MIN_ABSTAND_MS = 6 * STUNDE;

/**
 * Soll diese Erinnerung entfallen?
 *  - `reservierung_abgelaufen`: weniger als 1 h Reservierung übrig.
 *  - `zu_dicht`: vor weniger als 6 h kam schon eine Mail zu dieser Bewerbung. Beendet den
 *    8-Uhr-Stau der alten +1 h/+4 h/+12 h-Zeilen. Gilt nicht für die letzte Erinnerung — die ist
 *    die wichtigste, der Plan hält den Abstand selbst ein.
 *  - `doppelt`: die letzte Erinnerung ging zu dieser Bewerbung schon raus.
 */
export function erinnerungStopp(o: {
  stufe: ErinnerungStufe;
  restMs: number | null;
  seitLetzterMailMs: number | null;
  letzteSchonGesendet: boolean;
}): "reservierung_abgelaufen" | "zu_dicht" | "doppelt" | null {
  if (o.restMs != null && o.restMs < MIN_REST_MS) return "reservierung_abgelaufen";
  if (o.stufe === "letzte") return o.letzteSchonGesendet ? "doppelt" : null;
  if (o.seitLetzterMailMs != null && o.seitLetzterMailMs < MIN_ABSTAND_MS) return "zu_dicht";
  return null;
}

/** „noch 2 Tage" / „noch 24 Stunden" / „noch 1 Stunde" — auf die volle Stunde gerundet. Das
 *  Ende ist schon abgerundet, die echte Absage kommt also nie früher als hier genannt. */
export function reserviertRest(restMs: number): string {
  const h = Math.max(1, Math.round(restMs / STUNDE));
  if (h >= 48) return "noch 2 Tage";
  return h === 1 ? "noch 1 Stunde" : `noch ${h} Stunden`;
}

/** „Marias" / „Agnes'" — Genitiv eines Vornamens. */
export function genitiv(vorname: string): string {
  const v = vorname.trim();
  return /(s|ß|x|z|ce)$/i.test(v) ? `${v}'` : `${v}s`;
}

// ── Neue Pflegekräfte, Stand nach 2 Tagen ─────────────────────────────────

export type Entscheidung =
  | { aktion: "senden" }
  | { aktion: "abbrechen"; grund: string }
  | { aktion: "verschieben"; bis: Date };

/** „Neue Pflegekräfte verfügbar" (+24 h nach der letzten Einladung). */
export function neuePflegekraefteEntscheidung(o: {
  jetzt: Date;
  beauftragt: boolean;
  nichtInteressiert: boolean;
  reagiertSeitAnlage: boolean;
  reservierungAktiv: boolean;
}): Entscheidung {
  if (o.nichtInteressiert) return { aktion: "abbrechen", grund: "nicht_interessiert" };
  if (o.beauftragt) return { aktion: "abbrechen", grund: "betreuung_beauftragt" };
  if (o.reagiertSeitAnlage) return { aktion: "abbrechen", grund: "reaction_received" };
  // Während eine Bewerbung reserviert ist, soll der Kunde über DIESE entscheiden.
  if (o.reservierungAktiv) return { aktion: "abbrechen", grund: "reservierung_aktiv" };
  if (inNachtruhe(o.jetzt)) return { aktion: "verschieben", bis: ausDerNachtruhe(o.jetzt) };
  return { aktion: "senden" };
}

/** „Noch keine Bewerbung? So geht es schneller" (+48 h nach dem Absenden). */
export function sucheStandStopp(o: {
  beauftragt: boolean;
  nichtInteressiert: boolean;
  bewerbungDa: boolean;
  interesseSeitAnlage: boolean;
}): string | null {
  if (o.nichtInteressiert) return "nicht_interessiert";
  if (o.beauftragt) return "betreuung_beauftragt";
  if (o.bewerbungDa) return "bewerbung_da";
  if (o.interesseSeitAnlage) return "interesse_da";
  return null;
}

// ── Reaktion je Bewerbung (Registry #136) ─────────────────────────────────
//
// Bis 16.10.2026 hieß „der Kunde hat reagiert": irgendein Zu- oder Absage-Ereignis zu dieser
// PFLEGEKRAFT. Bewirbt sich dieselbe Kraft nach einer Absage neu (neue `application_id`,
// Registry #35: neue Bewerbung = neue Mail), galt die alte Absage auch für die neue Bewerbung —
// ihre Erinnerungen fielen als `customer_reacted` weg (Kundin 52dc3e9d, App 14728 abgesagt am
// 14.10., App 14746 am 15.10. ohne eine einzige Erinnerung).
//
// Regel jetzt: Eine Reaktion zählt für eine Bewerbung nur, wenn sie dieselbe `application_id`
// trägt oder zeitlich NACH dem Eingang dieser Bewerbung liegt (Annahmen des Annahme-Detektors
// tragen keine `application_id`, nur den Job). Kennt die Zeile ihre Bewerbung nicht (Altzeilen
// ohne `application_id`), bleibt es bei der alten Regel je Pflegekraft. Ist der Eingang der
// Bewerbung nicht zu finden, ebenfalls — im Zweifel keine Mail (Muster `hasReactionForCaregiver`).

export type LeadEreignis = { event_type: string; created_at: string; metadata?: Record<string, unknown> | null };

const REAKTION_AUF_BEWERBUNG: ReadonlySet<string> = new Set(["application_accepted_internal", "application_rejected"]);

function idText(v: unknown): string {
  return v == null ? "" : String(v);
}

/** Frühester echter (nicht `seeded`) Eingang einer Bewerbung, `null` ohne Treffer. */
export function eingangDerBewerbung(ereignisse: LeadEreignis[], applicationId: number | string): number | null {
  const app = idText(applicationId);
  if (!app) return null;
  const ms = ereignisse
    .filter((e) => e.event_type === "application_received" && e.metadata?.seeded !== true && idText(e.metadata?.application_id) === app)
    .map((e) => Date.parse(e.created_at))
    .filter((t) => Number.isFinite(t));
  return ms.length ? Math.min(...ms) : null;
}

/** Hat der Kunde auf DIESE Bewerbung reagiert (zu- oder abgesagt)? Ereignisse wie aus
 *  lead_events, alle Pflegekräfte gemischt. Ohne `applicationId`: alte Regel je Pflegekraft. */
export function reaktionAufBewerbung(
  ereignisse: LeadEreignis[],
  bewerbung: { caregiverId: number | string; applicationId?: number | string | null },
): boolean {
  const cg = idText(bewerbung.caregiverId);
  const reaktionen = ereignisse.filter((e) => REAKTION_AUF_BEWERBUNG.has(e.event_type) && idText(e.metadata?.caregiver_id) === cg);
  if (reaktionen.length === 0) return false;
  const app = idText(bewerbung.applicationId);
  if (!app) return true;
  const eingang = eingangDerBewerbung(ereignisse, app);
  if (eingang == null) return true;
  return reaktionen.some((r) => idText(r.metadata?.application_id) === app || Date.parse(r.created_at) > eingang);
}

/** Aktive Reservierung: eine echte Bewerbung der letzten 72 h, auf die der Kunde noch nicht
 *  reagiert hat (weder zu- noch abgesagt) — je Bewerbung, siehe `reaktionAufBewerbung`.
 *  Ereignisse wie aus lead_events. */
export function reservierungAktiv(ereignisse: LeadEreignis[], jetzt: Date): boolean {
  return ereignisse.some((e) => {
    if (e.event_type !== "application_received" || e.metadata?.seeded === true) return false;
    const cg = idText(e.metadata?.caregiver_id);
    if (!cg) return false;
    if (reaktionAufBewerbung(ereignisse, { caregiverId: cg, applicationId: (e.metadata?.application_id ?? null) as number | string | null })) return false;
    const t = Date.parse(e.created_at);
    return Number.isFinite(t) && jetzt.getTime() - t < RESERVIERUNG_STUNDEN * STUNDE;
  });
}
