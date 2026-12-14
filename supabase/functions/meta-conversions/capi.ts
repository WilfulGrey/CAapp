// Pure Logik für die Meta Conversions API (Facebook + Instagram) — ohne I/O,
// in _tests/ ohne Netz testbar. Registry #202, Doku: docs/meta-ads-tracking.md
// §„Rückmeldung an Meta“.
//
// Zwei Wege, ein Ziel (Martin 12.12.2026: „Nur Lead, dann Kostenrechner und dann
// Profil ausgefüllt. Das reicht.“):
//
// 1. Formular-Leads (Sofortformular in der Anzeige, Tabelle fb_leads) —
//    „Conversion Leads“: je Stufe ein CRM-Ereignis mit der Lead-ID von Meta.
//    Meta kennt die Person schon aus dem eigenen Formular; wir schicken NUR die
//    Lead-ID, keine Personendaten. Stufen: Formular-Lead → Kostenrechner
//    ausgefüllt → Profil gespeichert.
// 2. Klick-Leads (Anzeige → Kostenrechner): Web-Ereignisse `Lead` (gleiche
//    event_id wie der Pixel = leadId, Meta zählt sie einmal) und
//    `CompleteRegistration` = Profil gespeichert. Nur für Leads mit Metas
//    eigenen Cookies `_fbc`/`_fbp` — die gibt es nur mit Marketing-Einwilligung.
//    Keine E-Mail, kein Telefon, kein Name.

import { isRealLead, istTestAnfrage } from "../_shared/echterLead.ts";

/** Datensatz „Primundus Kostenrechner“ im Events Manager (= Pixel-ID, project 3/lib/meta-pixel.ts). */
export const META_PIXEL_ID = "2358395084910089";
export const GRAPH_URL = "https://graph.facebook.com/v21.0";

/** Meta nimmt Ereignisse höchstens 7 Tage zurück; wir bleiben einen Tag darunter. */
export const MAX_ALTER_TAGE = 6;
/** Pixel und Server werden nur innerhalb von 48 h nach dem ersten Eingang zusammengelegt.
 *  Darum geht `Lead` (hat ein Pixel-Gegenstück) nur bis 36 h nach der Anfrage. */
export const LEAD_MAX_STUNDEN = 36;
/** Bis so lange nach dem Formular gilt eine Anfrage derselben Person als „aus dem Formular“. */
export const VERKNUEPFUNG_MAX_TAGE = 45;

/** Stufen der Formular-Leads (frei benennbar bei Conversion Leads, Meta zeigt sie so an).
 *  Bewusst ohne Umlaute: Metas Ereignisnamen sind sonst ein unnötiges Risiko. */
export const STUFE_FORMULAR = "Formular-Lead";
export const STUFE_RECHNER = "Kostenrechner ausgefuellt";
export const STUFE_PROFIL = "Profil gespeichert";
/** Name des Systems, aus dem die Stufen kommen (Pflichtfeld `lead_event_source`). */
export const LEAD_EVENT_SOURCE = "Primundus Kostenrechner";

/** Web-Ereignisse der Klick-Leads. Werte wie Pixel (Anfrage 20 €) bzw. Google (Profil 90 €). */
export const EREIGNIS_LEAD = "Lead";
export const EREIGNIS_PROFIL = "CompleteRegistration";
export const WERT_ANFRAGE_EUR = 20;
export const WERT_PROFIL_EUR = 90;
export const URL_RECHNER = "https://kostenrechner.primundus.de/";
export const URL_PORTAL = "https://kundenportal.primundus.de/";

/** Lead-IDs von Meta sind 15–17-stellige Zahlen. */
const META_LEAD_ID = /^\d{10,20}$/;

export interface FbLeadZeile {
  id: string;
  created_time: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  lead_id: string | null;
  rechner_at: string | null;
}

export interface LeadZeile {
  id: string;
  created_at: string;
  email: string | null;
  telefon: string | null;
  vorname: string | null;
  nachname: string | null;
  ist_test: boolean | null;
  meta_fbc?: string | null;
  meta_fbp?: string | null;
  meta_ua?: string | null;
}

/** Ein zu meldendes Ereignis: Schlüssel + Ereignis sind der Merker in meta_conversion_uploads. */
export interface Meldung {
  schluessel: string;
  ereignis: string;
  event: Record<string, unknown>;
}

const ms = (iso: string | null | undefined): number => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? t : NaN;
};

export function istImFenster(zeitMs: number, jetztMs: number, maxMs = MAX_ALTER_TAGE * 86_400_000): boolean {
  if (!Number.isFinite(zeitMs)) return false;
  if (zeitMs > jetztMs + 10 * 60_000) return false;
  return jetztMs - zeitMs <= maxMs;
}

/** Testkontakt aus dem Formular (Lead-Ads-Testtool: „<test lead: dummy data …>“, test@meta.com) — gleiche Regel wie Anfragen. */
export function istTestFormular(f: Pick<FbLeadZeile, "name" | "email">): boolean {
  return !isRealLead({ vorname: f.name, email: f.email });
}

export const normMail = (m: string | null | undefined): string => String(m ?? "").trim().toLowerCase();
/** Telefon: letzte 9 Ziffern (wie der Morgenbericht) — `+49 176…` == `0176…`. */
export function normTelefon(t: string | null | undefined): string {
  const z = String(t ?? "").replace(/\D/g, "");
  return z.length >= 9 ? z.slice(-9) : "";
}

/**
 * Formular-Lead → Anfrage derselben Person. Reihenfolge wie im Morgenbericht:
 * 1. fester Link (fb_leads.lead_id, Knopf der Bestätigungsmail, Registry #172),
 * 2. gleiche E-Mail, 3. gleiche Telefonnummer — jeweils die ERSTE echte Anfrage,
 * die NACH dem Formular entstand (höchstens VERKNUEPFUNG_MAX_TAGE später).
 * Testanfragen zählen nie.
 */
export function verknuepfe(fb: FbLeadZeile, leads: LeadZeile[]): { lead: LeadZeile; rechnerMs: number } | null {
  const fbMs = ms(fb.created_time);
  if (!Number.isFinite(fbMs)) return null;
  const echt = leads.filter((l) => !istTestAnfrage(l));

  if (fb.lead_id) {
    const l = echt.find((x) => x.id === fb.lead_id);
    if (l) {
      // Der Link kann auf eine ältere Anfrage derselben Person zeigen; dann zählt der Klick auf den Knopf.
      const t = Math.max(ms(l.created_at), ms(fb.rechner_at));
      if (Number.isFinite(t) && t >= fbMs) return { lead: l, rechnerMs: t };
    }
  }

  const bis = fbMs + VERKNUEPFUNG_MAX_TAGE * 86_400_000;
  const danach = echt
    .filter((l) => { const t = ms(l.created_at); return t >= fbMs && t <= bis; })
    .sort((a, b) => ms(a.created_at) - ms(b.created_at));

  const mail = normMail(fb.email);
  if (mail) {
    const l = danach.find((x) => normMail(x.email) === mail);
    if (l) return { lead: l, rechnerMs: ms(l.created_at) };
  }
  const tel = normTelefon(fb.phone);
  if (tel) {
    const l = danach.find((x) => normTelefon(x.telefon) === tel);
    if (l) return { lead: l, rechnerMs: ms(l.created_at) };
  }
  return null;
}

function crmEvent(stufe: string, zeitMs: number, metaLeadId: string): Record<string, unknown> {
  return {
    event_name: stufe,
    event_time: Math.floor(zeitMs / 1000),
    action_source: "system_generated",
    user_data: { lead_id: metaLeadId },
    custom_data: { lead_event_source: LEAD_EVENT_SOURCE, event_source: "crm" },
  };
}

/**
 * Stufen eines Formular-Leads, die jetzt fällig sind. Eine Stufe geht nur, wenn
 * ihr Zeitpunkt im Fenster liegt und nicht vor dem Formular — sonst verwirft
 * Meta sie ohnehin. `erstesProfil` = erstes patient_data_saved der Anfrage.
 */
export function formularMeldungen(
  fb: FbLeadZeile,
  leads: LeadZeile[],
  erstesProfil: Map<string, string>,
  jetztMs: number,
): Meldung[] {
  if (!META_LEAD_ID.test(fb.id) || istTestFormular(fb)) return [];
  const fbMs = ms(fb.created_time);
  if (!Number.isFinite(fbMs)) return [];
  const schluessel = `fb:${fb.id}`;
  const out: Meldung[] = [];
  const dazu = (stufe: string, zeitMs: number) => {
    if (zeitMs >= fbMs && istImFenster(zeitMs, jetztMs)) {
      out.push({ schluessel, ereignis: stufe, event: crmEvent(stufe, zeitMs, fb.id) });
    }
  };

  dazu(STUFE_FORMULAR, fbMs);
  const v = verknuepfe(fb, leads);
  if (!v) return out;
  dazu(STUFE_RECHNER, v.rechnerMs);
  // Profil vor dem Formular (dieselbe Person war schon Kundin) geht nicht als Folge der Anzeige raus.
  const profil = erstesProfil.get(v.lead.id);
  if (profil) dazu(STUFE_PROFIL, ms(profil));
  return out;
}

/** _fbc / _fbp wie Meta sie setzt: `fb.<Zahl>.<Zeit ms>.<Wert>` (Wert ggf. mit Zusatz nach Punkt). */
const META_COOKIE = /^fb\.\d{1,2}\.\d{10,16}\.[A-Za-z0-9_.-]{1,500}$/;
export function metaCookieGueltig(w: string | null | undefined): boolean {
  return typeof w === "string" && w.length <= 600 && META_COOKIE.test(w);
}

/** Web-Ereignisse eines Klick-Leads: `Lead` (bis 36 h, Pixel-Dublette wird zusammengelegt) und Profil. */
export function klickMeldungen(lead: LeadZeile, erstesProfil: string | undefined, jetztMs: number): Meldung[] {
  if (istTestAnfrage(lead)) return [];
  const fbc = metaCookieGueltig(lead.meta_fbc) ? lead.meta_fbc! : null;
  const fbp = metaCookieGueltig(lead.meta_fbp) ? lead.meta_fbp! : null;
  const ua = String(lead.meta_ua ?? "").trim();
  // client_user_agent ist bei Web-Ereignissen Pflicht — ohne ihn kein Ereignis (keine erfundenen Werte).
  if ((!fbc && !fbp) || !ua) return [];
  const user_data: Record<string, string> = { client_user_agent: ua.slice(0, 500) };
  if (fbc) user_data.fbc = fbc;
  if (fbp) user_data.fbp = fbp;

  const out: Meldung[] = [];
  const leadMs = ms(lead.created_at);
  if (istImFenster(leadMs, jetztMs, LEAD_MAX_STUNDEN * 3_600_000)) {
    out.push({
      schluessel: lead.id,
      ereignis: EREIGNIS_LEAD,
      event: {
        event_name: EREIGNIS_LEAD,
        event_time: Math.floor(leadMs / 1000),
        event_id: lead.id,
        action_source: "website",
        event_source_url: URL_RECHNER,
        user_data,
        custom_data: { value: WERT_ANFRAGE_EUR, currency: "EUR" },
      },
    });
  }
  const profilMs = ms(erstesProfil);
  if (istImFenster(profilMs, jetztMs)) {
    out.push({
      schluessel: lead.id,
      ereignis: EREIGNIS_PROFIL,
      event: {
        event_name: EREIGNIS_PROFIL,
        event_time: Math.floor(profilMs / 1000),
        event_id: `profil-${lead.id}`,
        action_source: "website",
        event_source_url: URL_PORTAL,
        user_data,
        custom_data: { value: WERT_PROFIL_EUR, currency: "EUR" },
      },
    });
  }
  return out;
}

/**
 * Body für POST /{pixel}/events. Metas Lead-IDs haben bis zu 17 Stellen und
 * passen nicht verlustfrei in eine JS-Zahl — darum stehen sie als Text im Objekt
 * und werden hier als JSON-Zahl ausgeschrieben, Ziffer für Ziffer.
 */
export function eventsBody(events: Record<string, unknown>[], testEventCode?: string): string {
  const body: Record<string, unknown> = { data: events };
  if (testEventCode) body.test_event_code = testEventCode;
  return JSON.stringify(body).replace(/"lead_id":"(\d{10,20})"/g, '"lead_id":$1');
}

/**
 * Antwort der Graph API bewerten. 2xx = angenommen. Zugang, Rechte, Limits,
 * Meta-Störung, Netz = später noch einmal (sonst würde ein abgelaufener Token
 * alle Ereignisse für immer als gescheitert markieren). Sonst ist das Ereignis
 * selbst ungültig ⇒ endgültig, nicht alle 30 Minuten wieder.
 */
export function bewerteAntwort(status: number, fehlerCode?: number | null): "uploaded" | "permanent_failure" | "retry" {
  if (status >= 200 && status < 300) return "uploaded";
  if (status === 0 || status === 429 || status >= 500) return "retry";
  const c = Number(fehlerCode);
  const vorlaeufig = [1, 2, 4, 10, 17, 32, 102, 190, 341, 368, 613, 80004];
  if (Number.isFinite(c) && (vorlaeufig.includes(c) || (c >= 200 && c <= 299))) return "retry";
  if (status === 401 || status === 403) return "retry";
  return "permanent_failure";
}
