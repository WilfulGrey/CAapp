/* Partnerprogramm (Registry #176) — Server-Teil: Datenbank mit Service-Key, Sitzung, Mailversand,
 * Zuordnung beim Absenden, Stand je Anfrage. NICHT pur (Supabase, nodemailer über lib/email).
 *
 * Alle Partner-Tabellen haben RLS ohne Policies (Migration 20261130090000_partnerprogramm.sql):
 * Lesen und Schreiben nur hier, mit SUPABASE_SERVICE_ROLE_KEY. Pure Entscheidungen liegen in
 * lib/partner-zuordnung.ts, lib/partner-status.ts, lib/partner-sitzung.ts, lib/partner-mails.ts.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomBytes } from 'crypto';
import { sendEmail, type EmailTemplate } from './email';
import {
  ANMELDUNGEN_JE_STUNDE_IP,
  FRIST_BUCHUNG_TAGE,
  KLICK_SPERRE_MS,
  KLICKS_JE_STUNDE_MAX,
  LINKS_JE_STUNDE,
  LOGIN_LINK_MINUTEN,
  LOGIN_LINKS_JE_STUNDE_IP,
  MAIL_JE_ANFRAGE,
  NEUE_ANMELDUNGEN_JE_STUNDE,
  PROBE_JE_TAG,
  TOKEN_LOESCHEN_TAGE,
  UNBESTAETIGT_LOESCHEN_TAGE,
  berlinTag,
  programmModus,
  seitenBasis,
  tagText,
  type ProgrammModus,
} from './partner-programm';
import { neueKennung, neuerPartnerCode, normCode } from './partner-code';
import { absenderIp, absenderSchluessel, neuesLimit } from './partner-limit';
import { TURNSTILE_URL, turnstileFormular, turnstileOk } from './bewertungen';
import { PARTNER_SENDE_OPTIONEN, anmeldelinkMail, freigeschaltetMail, neueAnfrageMail, praemieFaelligMail, versandPlan } from './partner-mails';
import { SITZUNG_COOKIE, cookieAusHeader, ilikeExakt, neuerToken, originErlaubt, sitzungPruefen, tokenHash } from './partner-sitzung';
import { ANFRAGE_EREIGNISSE, EIGENE_ABSENDUNG_TOLERANZ_MS, gleicheAdresse, neuPruefung, type NeuPruefungErgebnis } from './partner-zuordnung';
import { partnerStufe, type AusschlussGrund, type StatusErgebnis, type StatusSignale } from './partner-status';
import { PROFIL_EREIGNISSE } from './wachstum';

const TAG_MS = 24 * 3600 * 1000;

/** Annahme im Portal bzw. Buchung im SA-Portal (Annahme-Detektor): Zeitpunkt der Buchung für den Stand. */
export const BUCHUNGS_EREIGNIS = 'application_accepted_internal';

// ─── Datenbank ─────────────────────────────────────────────────────────────

let client: SupabaseClient | null = null;
/** Lazy wie lib/lead-management.ts: ein fehlender Schlüssel sprengt nicht `next build`, sondern
 *  erst den Aufruf, laut. */
export function partnerDb(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('partner-server: SUPABASE_SERVICE_ROLE_KEY fehlt');
  client ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export function modus(): ProgrammModus {
  return programmModus(process.env.PARTNER_PROGRAMM);
}

export function istProduktion(): boolean {
  return process.env.NODE_ENV === 'production';
}

/** Basis für Links in Mails; wirft ohne NEXT_PUBLIC_SITE_URL (kein Ersatz auf Prod). */
export function basis(): string {
  return seitenBasis(process.env);
}

export function fehlerText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Admin wie middleware.ts `istAngemeldet`: ohne ADMIN_PASSWORD ist niemand angemeldet (kein Ersatzpasswort). */
export function adminAngemeldet(cookieHeader: string | null): boolean {
  const pw = process.env.ADMIN_PASSWORD;
  return !!pw && cookieAusHeader(cookieHeader, 'admin_auth') === pw;
}

// ─── Partner ───────────────────────────────────────────────────────────────

export type PartnerStatus = 'wartet' | 'aktiv' | 'gesperrt';

export interface PartnerZeile {
  id: string;
  code: string | null;
  status: PartnerStatus;
  name: string;
  email: string;
  art: string;
  zustimmung: unknown;
  email_bestaetigt_am: string | null;
  freigeschaltet_am: string | null;
  gesperrt_am: string | null;
  sperr_grund: string | null;
  notiz: string | null;
  sitzung_version: number;
  erstellt_am: string;
}

export const PARTNER_SPALTEN =
  'id, code, status, name, email, art, zustimmung, email_bestaetigt_am, freigeschaltet_am, gesperrt_am, sperr_grund, notiz, sitzung_version, erstellt_am';

export async function partnerNachId(id: string): Promise<PartnerZeile | null> {
  const { data, error } = await partnerDb().from('partners').select(PARTNER_SPALTEN).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as PartnerZeile | null) ?? null;
}

export async function partnerNachEmail(email: string): Promise<PartnerZeile | null> {
  const { data, error } = await partnerDb().from('partners').select(PARTNER_SPALTEN).ilike('email', ilikeExakt(email)).limit(5);
  if (error) throw new Error(error.message);
  return ((data ?? []) as PartnerZeile[]).find((p) => gleicheAdresse(p.email, email)) ?? null;
}

export async function partnerNachCode(code: string): Promise<PartnerZeile | null> {
  const { data, error } = await partnerDb().from('partners').select(PARTNER_SPALTEN).eq('code', code).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as PartnerZeile | null) ?? null;
}

/** Partner der Sitzung (Cookie pm_partner): Signatur, Ablauf, Status wartet/aktiv und
 *  sitzung_version müssen stimmen. Wirft SitzungsGeheimnisFehlt ohne PARTNER_SESSION_SECRET. */
export async function partnerAusSitzung(cookieHeader: string | null): Promise<PartnerZeile | null> {
  const wert = cookieAusHeader(cookieHeader, SITZUNG_COOKIE);
  const s = sitzungPruefen(wert, process.env.PARTNER_SESSION_SECRET, Date.now());
  if (!s) return null;
  const p = await partnerNachId(s.partnerId);
  if (!p || (p.status !== 'wartet' && p.status !== 'aktiv') || p.sitzung_version !== s.version) return null;
  return p;
}

// ─── Mails ─────────────────────────────────────────────────────────────────

/** Jede Mail des Programms (auch die Team-Mail) läuft hier durch: Modus aus/test/live, nie BCC. */
export async function sendePartnerMail(an: string, mail: EmailTemplate): Promise<{ gesendet: boolean; grund?: string }> {
  const plan = versandPlan(modus(), an, process.env.PARTNER_MAILS_TEST_AN);
  if (!plan.senden) {
    console.error(`[partner] Mail „${mail.subject}“ nicht gesendet: ${plan.grund}`);
    return { gesendet: false, grund: plan.grund };
  }
  const r = await sendEmail(plan.an, { ...mail, subject: plan.betreffPraefix + mail.subject }, undefined, PARTNER_SENDE_OPTIONEN);
  if (!r.success) {
    console.error(`[partner] Mail „${mail.subject}“ fehlgeschlagen: ${r.error ?? 'unbekannt'}`);
    return { gesendet: false, grund: r.error ?? 'Versand fehlgeschlagen' };
  }
  return { gesendet: true };
}

export function bereichUrl(): string {
  return `${basis()}/partner`;
}

/** Neuer Anmeldelink (30 Min., einmal) per Mail. Höchstens LINKS_JE_STUNDE je Stunde und Adresse:
 *  darüber wird still nichts gesendet (gleiche Antwort nach außen). Anrede mit Namen nur bei
 *  bestätigter Adresse: vorher stammt der Name von wem auch immer das Formular ausgefüllt hat. */
export async function anmeldelinkSenden(partner: PartnerZeile, zweck: 'anmeldung' | 'login'): Promise<{ gesendet: boolean; grund?: string }> {
  const db = partnerDb();
  const seit = new Date(Date.now() - 3600 * 1000).toISOString();
  const { count, error: zaehlFehler } = await db
    .from('partner_login_tokens')
    .select('id', { count: 'exact', head: true })
    .eq('partner_id', partner.id)
    .gte('erstellt_am', seit);
  if (zaehlFehler) throw new Error(zaehlFehler.message);
  if ((count ?? 0) >= LINKS_JE_STUNDE) {
    console.warn(`[partner] Linklimit erreicht für Partner ${partner.id}`);
    return { gesendet: false, grund: 'limit' };
  }
  const token = neuerToken();
  const { error } = await db.from('partner_login_tokens').insert({
    partner_id: partner.id,
    token_hash: tokenHash(token),
    zweck,
    gueltig_bis: new Date(Date.now() + LOGIN_LINK_MINUTEN * 60 * 1000).toISOString(),
  });
  if (error) throw new Error(error.message);
  const link = `${basis()}/api/partner/anmelden?token=${encodeURIComponent(token)}`;
  const empfaenger = { name: partner.email_bestaetigt_am ? partner.name : null, email: partner.email };
  return sendePartnerMail(partner.email, anmeldelinkMail(empfaenger, link, basis()));
}

// ─── Freischalten ──────────────────────────────────────────────────────────

const zufall = (n: number) => new Uint8Array(randomBytes(n));

/** Code vergeben (Kollision ⇒ neu würfeln), Status aktiv, Mail „freigeschaltet“. Ein schon
 *  vergebener Code bleibt (Entsperren nach einer Sperre). */
export async function freischalten(partner: PartnerZeile): Promise<{ partner: PartnerZeile; mail: { gesendet: boolean; grund?: string } }> {
  const db = partnerDb();
  let neu: PartnerZeile | null = null;
  for (let versuch = 0; versuch < 8 && !neu; versuch++) {
    const code = partner.code ?? neuerPartnerCode(zufall);
    const { data, error } = await db
      .from('partners')
      .update({ code, status: 'aktiv', freigeschaltet_am: partner.freigeschaltet_am ?? new Date().toISOString(), gesperrt_am: null, sperr_grund: null })
      .eq('id', partner.id)
      .select(PARTNER_SPALTEN)
      .maybeSingle();
    if (error) {
      if (error.code === '23505' && !partner.code) continue; // Code schon vergeben: neu würfeln
      throw new Error(error.message);
    }
    neu = data as PartnerZeile | null;
  }
  if (!neu) throw new Error('Freischalten fehlgeschlagen: kein freier Code gefunden');
  const mail = await sendePartnerMail(neu.email, freigeschaltetMail(neu, neu.code as string, bereichUrl(), basis()));
  return { partner: neu, mail };
}

// ─── Seitenweise lesen ─────────────────────────────────────────────────────

/** PostgREST kappt jede Antwort bei 1.000 Zeilen, ohne Fehler (Registry #47). Deshalb alles, was
 *  mehr werden kann, in Seiten zu 1.000 über `.range()` (stabile Reihenfolge im Aufrufer). */
export async function alleSeiten<T>(
  abfrage: (von: number, bis: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  groesse = 1000,
): Promise<T[]> {
  const aus: T[] = [];
  for (let von = 0; ; von += groesse) {
    const { data, error } = await abfrage(von, von + groesse - 1);
    if (error) throw new Error(error.message);
    const teil = (data ?? []) as T[];
    aus.push(...teil);
    if (teil.length < groesse) return aus;
  }
}

function stuecke<T>(liste: T[], groesse = 150): T[][] {
  const aus: T[][] = [];
  for (let i = 0; i < liste.length; i += groesse) aus.push(liste.slice(i, i + groesse));
  return aus;
}

// ─── Klicks ────────────────────────────────────────────────────────────────

/** Je Absender (gehashte IP, nur Arbeitsspeicher) und Code höchstens ein Klick in KLICK_SPERRE_MS. */
const klickSperre = neuesLimit(1, KLICK_SPERRE_MS);

/** Nur für Tests. */
export function _klickSperreLeeren(): void {
  klickSperre.leeren();
}

/** Klick zählen: nur Partner, Zeitpunkt, Test-Kennzeichen — keine IP, kein User-Agent. Echte Klicks
 *  sind begrenzt: derselbe Absender einmal je Minute und Code (`absender` = gehashte IP aus
 *  lib/partner-limit.ts, wird nie gespeichert), höchstens KLICKS_JE_STUNDE_MAX je Code und Stunde.
 *  Über der Grenze wird nicht gezählt (die Weiterleitung bleibt). */
export async function klickZaehlen(partnerId: string, test: boolean, absender: string | null = null): Promise<boolean> {
  const db = partnerDb();
  if (!test) {
    if (absender && !klickSperre.erlaubt(`${absender}|${partnerId}`, Date.now())) return false;
    const { count, error: ze } = await db
      .from('partner_clicks')
      .select('id', { count: 'exact', head: true })
      .eq('partner_id', partnerId)
      .eq('test', false)
      .gte('at', new Date(Date.now() - 3600 * 1000).toISOString());
    if (ze) throw new Error(ze.message);
    if ((count ?? 0) >= KLICKS_JE_STUNDE_MAX) {
      console.warn(`[partner] Klickgrenze je Stunde erreicht für Partner ${partnerId}`);
      return false;
    }
  }
  const { error } = await db.from('partner_clicks').insert({ partner_id: partnerId, test });
  if (error) throw new Error(error.message);
  return true;
}

async function anzahl(abfrage: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<number> {
  const { count, error } = await abfrage;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Klicks zählen statt Zeilen laden (Zählabfrage, head: true): zwei Abfragen, egal wie viele Zeilen. */
export async function klickZahlen(partnerId: string): Promise<{ klicks: number; testKlicks: number }> {
  const db = partnerDb();
  const [klicks, testKlicks] = await Promise.all([
    anzahl(db.from('partner_clicks').select('id', { count: 'exact', head: true }).eq('partner_id', partnerId).eq('test', false)),
    anzahl(db.from('partner_clicks').select('id', { count: 'exact', head: true }).eq('partner_id', partnerId).eq('test', true)),
  ]);
  return { klicks, testKlicks };
}

// ─── Zuordnung beim Absenden ───────────────────────────────────────────────

export interface ReferralZeile {
  id: string;
  partner_id: string;
  lead_id: string | null;
  kennung: string;
  quelle: 'link' | 'team';
  /** Probe-Anfrage aus „Link testen“: kein Lead, zählt nie, keine Prämie */
  test: boolean;
  angefragt_am: string;
  praemie_moeglich: boolean;
  ausschluss_grund: AusschlussGrund | null;
  gebucht_manuell_am: string | null;
  vier_wochen_manuell_am: string | null;
  team_gespraech_am: string | null;
  notiz: string | null;
  benachrichtigt_am: string | null;
  erstellt_am: string;
}

export const REFERRAL_SPALTEN =
  'id, partner_id, lead_id, kennung, quelle, test, angefragt_am, praemie_moeglich, ausschluss_grund, gebucht_manuell_am, vier_wochen_manuell_am, team_gespraech_am, notiz, benachrichtigt_am, erstellt_am';

export type ZuordnungsErgebnis =
  | { art: 'neu'; referral: ReferralZeile; partner: PartnerZeile }
  | { art: 'vorhanden'; referral: ReferralZeile; partner: PartnerZeile | null }
  | { art: 'unbekannt'; code: string };

/** Nur [A-Za-z0-9], höchstens 12 Zeichen: was als unbekannter Code ins Ereignis darf. */
export function codeFuerEreignis(roh: unknown): string | null {
  if (typeof roh !== 'string') return null;
  const c = roh.trim().slice(0, 12);
  return /^[A-Za-z0-9]{1,12}$/.test(c) ? c.toUpperCase() : null;
}

async function ereignis(leadId: string, typ: string, metadata: Record<string, unknown>): Promise<void> {
  const { error } = await partnerDb().from('lead_events').insert({ lead_id: leadId, event_type: typ, metadata });
  if (error) console.error(`[partner] lead_event ${typ} nicht gespeichert:`, error.message);
}

type LeadKurz = { id: string; email: string | null; status: string | null; created_at: string };

/** Alle Leads dieser Adresse (ilike mit Escaping, dann exakt ohne Groß/klein nachgeprüft). */
async function leadsDerAdresse(email: string): Promise<LeadKurz[]> {
  const { data, error } = await partnerDb().from('leads').select('id, email, status, created_at').ilike('email', ilikeExakt(email)).limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as LeadKurz[]).filter((l) => gleicheAdresse(l.email, email));
}

/** Alles, was die Neu-Prüfung über diese Adresse braucht (Service-Key, ilike mit Escaping). */
async function neuPruefungDaten(email: string) {
  const db = partnerDb();
  const muster = ilikeExakt(email);
  const leads = await leadsDerAdresse(email);
  const ids = leads.map((l) => l.id);
  const leer = { data: [] as never[], error: null };
  const [ann, jobs, evs, fb] = await Promise.all([
    ids.length ? db.from('lead_application_acceptances').select('lead_id').in('lead_id', ids) : Promise.resolve(leer),
    ids.length ? db.from('lead_jobs').select('lead_id, status, pflegekraft').in('lead_id', ids) : Promise.resolve(leer),
    ids.length ? db.from('lead_events').select('lead_id, event_type, created_at').in('lead_id', ids).in('event_type', ANFRAGE_EREIGNISSE) : Promise.resolve(leer),
    db.from('fb_leads').select('email, created_time').ilike('email', muster).limit(50),
  ]);
  for (const r of [ann, jobs, evs, fb]) if (r.error) throw new Error(r.error.message);
  return {
    leads,
    annahmenLeadIds: ((ann.data ?? []) as { lead_id: string }[]).map((a) => a.lead_id),
    jobs: (jobs.data ?? []) as { lead_id: string; status: string; pflegekraft: string | null }[],
    anfrageEreignisse: (evs.data ?? []) as { lead_id: string; event_type: string; created_at: string }[],
    fbLeads: (fb.data ?? []) as { email: string | null; created_time: string }[],
  };
}

async function referralFuerLead(leadId: string): Promise<ReferralZeile | null> {
  const { data, error } = await partnerDb().from('partner_referrals').select(REFERRAL_SPALTEN).eq('lead_id', leadId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ReferralZeile | null) ?? null;
}

/** „Erster Partner gewinnt“ für die FAMILIE, nicht nur für den Lead: findOrCreateLead legt für
 *  dieselbe Adresse oft einen neuen Lead an (nach `nicht_interessiert`, unbekanntem Status, anderer
 *  Groß-/Kleinschreibung). Hat ein anderer Lead derselben Adresse eine Zuordnung, deren 90-Tage-Frist
 *  zum Zeitpunkt dieser Anfrage noch läuft, gilt diese (früheste). */
async function familienReferral(andereLeadIds: string[], angefragtAm: Date): Promise<ReferralZeile | null> {
  if (!andereLeadIds.length) return null;
  const ab = angefragtAm.getTime() - FRIST_BUCHUNG_TAGE * TAG_MS;
  const treffer: ReferralZeile[] = [];
  for (const teil of stuecke(andereLeadIds)) {
    const { data, error } = await partnerDb().from('partner_referrals').select(REFERRAL_SPALTEN).in('lead_id', teil);
    if (error) throw new Error(error.message);
    treffer.push(...((data ?? []) as ReferralZeile[]));
  }
  return (
    treffer
      .filter((r) => !r.test && new Date(r.angefragt_am).getTime() >= ab)
      .sort((x, y) => (x.angefragt_am < y.angefragt_am ? -1 : 1))[0] ?? null
  );
}

/** Zeile anlegen; „erster Partner gewinnt“ über unique(lead_id). Kennung würfeln, Kollision ⇒ neu. */
async function referralAnlegen(z: Omit<ReferralZeile, 'id' | 'kennung' | 'erstellt_am' | 'benachrichtigt_am' | 'notiz' | 'gebucht_manuell_am' | 'vier_wochen_manuell_am' | 'test'> & { notiz?: string | null; test?: boolean }): Promise<{ neu: ReferralZeile } | { vorhanden: true }> {
  const db = partnerDb();
  for (let versuch = 0; versuch < 8; versuch++) {
    const { data, error } = await db.from('partner_referrals').insert({ ...z, kennung: neueKennung(zufall) }).select(REFERRAL_SPALTEN).single();
    if (!error && data) return { neu: data as ReferralZeile };
    if (error?.code === '23505') {
      if (/lead_id/.test(`${error.message} ${error.details ?? ''}`)) return { vorhanden: true };
      continue; // Kennung schon vergeben
    }
    throw new Error(error?.message ?? 'Insert ohne Zeile');
  }
  throw new Error('Zuordnung fehlgeschlagen: keine freie Kennung gefunden');
}

/** Schritt 3 in /api/angebot-anfordern (best-effort, der Aufrufer fängt Fehler). Nur bei
 *  PARTNER_PROGRAMM ≠ aus. Wiederholte Absendung derselben Familie findet die vorhandene Zeile —
 *  auch über einen anderen Lead derselben Adresse (familienReferral). */
export async function zuordnenNachAnfrage(p: {
  lead: { id: string; email: string };
  isNew: boolean;
  partnerCode: unknown;
  angefragtAm: Date;
}): Promise<ZuordnungsErgebnis | null> {
  if (modus() === 'aus') return null;
  const code = normCode(p.partnerCode);
  if (!code) {
    const roh = codeFuerEreignis(p.partnerCode);
    if (roh) {
      await ereignis(p.lead.id, 'partner_code_unbekannt', { code: roh });
      return { art: 'unbekannt', code: roh };
    }
    return null;
  }
  const vorhanden = await referralFuerLead(p.lead.id);
  if (vorhanden) return { art: 'vorhanden', referral: vorhanden, partner: await partnerNachId(vorhanden.partner_id) };

  const partner = await partnerNachCode(code);
  if (!partner || partner.status !== 'aktiv') {
    await ereignis(p.lead.id, 'partner_code_unbekannt', { code });
    return { art: 'unbekannt', code };
  }

  const daten = await neuPruefungDaten(p.lead.email);
  const familie = await familienReferral(daten.leads.map((l) => l.id).filter((id) => id !== p.lead.id), p.angefragtAm);
  if (familie) return { art: 'vorhanden', referral: familie, partner: await partnerNachId(familie.partner_id) };

  const pruefung = neuPruefung({ leadId: p.lead.id, leadEmail: p.lead.email, partnerEmail: partner.email, isNew: p.isNew, angefragtAm: p.angefragtAm, ...daten });
  const r = await referralAnlegen({
    partner_id: partner.id,
    lead_id: p.lead.id,
    quelle: 'link',
    angefragt_am: p.angefragtAm.toISOString(),
    team_gespraech_am: null,
    ...pruefung,
  });
  if ('vorhanden' in r) {
    const zeile = await referralFuerLead(p.lead.id);
    return zeile ? { art: 'vorhanden', referral: zeile, partner: await partnerNachId(zeile.partner_id) } : null;
  }
  // Nur die Kennung: Code, Quelle und Ausschlussgrund stehen in partner_referrals (RLS ohne Policies),
  // nicht in einer Lead-Tabelle.
  await ereignis(p.lead.id, 'partner_zugeordnet', { kennung: r.neu.kennung });
  return { art: 'neu', referral: r.neu, partner };
}

/** Zuordnung von Hand im Admin (Bedingungen 11.1 b / 11.2): gleiche Neu-Prüfung, quelle = team. */
export async function zuordnenVonHand(p: {
  lead: { id: string; email: string; created_at: string };
  partner: PartnerZeile;
  gespraechAm: string;
  angefragtAm: Date;
  notiz: string | null;
}): Promise<{ neu: ReferralZeile } | { vorhanden: ReferralZeile }> {
  const vorher = await referralFuerLead(p.lead.id);
  if (vorher) return { vorhanden: vorher };
  const daten = await neuPruefungDaten(p.lead.email);
  const familie = await familienReferral(daten.leads.map((l) => l.id).filter((id) => id !== p.lead.id), p.angefragtAm);
  if (familie) return { vorhanden: familie };
  // Fristbeginn = Anlage der Anfrage (bzw. das Datum, das das Team angibt). Was dieser Lead danach
  // tat, liegt hinter dem Zeitpunkt und zählt nicht; frühere Anfragen und andere Leads schon.
  const pruefung: NeuPruefungErgebnis = neuPruefung({
    leadId: p.lead.id,
    leadEmail: p.lead.email,
    partnerEmail: p.partner.email,
    isNew: true,
    angefragtAm: p.angefragtAm,
    ...daten,
  });
  const r = await referralAnlegen({
    partner_id: p.partner.id,
    lead_id: p.lead.id,
    quelle: 'team',
    angefragt_am: p.angefragtAm.toISOString(),
    team_gespraech_am: p.gespraechAm,
    notiz: p.notiz,
    ...pruefung,
  });
  if ('vorhanden' in r) {
    const zeile = await referralFuerLead(p.lead.id);
    if (!zeile) throw new Error('Zuordnung verschwunden');
    return { vorhanden: zeile };
  }
  await ereignis(p.lead.id, 'partner_zugeordnet', { kennung: r.neu.kennung });
  return { neu: r.neu };
}

/** Mail „Neue Anfrage über Ihren Link“ (nur Kennung und Tag), danach benachrichtigt_am. Nur bei
 *  MAIL_JE_ANFRAGE (Standard aus, A6) und nur, wenn eine Prämie möglich ist: bei einer bekannten
 *  Familie verriete schon die Mail, dass diese Person gerade wieder angefragt hat. */
export async function partnerBenachrichtigen(partner: PartnerZeile, referral: ReferralZeile): Promise<{ gesendet: boolean; grund?: string }> {
  if (!MAIL_JE_ANFRAGE) return { gesendet: false, grund: 'MAIL_JE_ANFRAGE aus' };
  if (!referral.praemie_moeglich && !referral.test) return { gesendet: false, grund: 'keine Prämie möglich' };
  const r = await sendePartnerMail(partner.email, neueAnfrageMail(partner, referral.kennung, tagText(referral.angefragt_am), bereichUrl(), basis()));
  if (!r.gesendet) return r;
  const { error } = await partnerDb().from('partner_referrals').update({ benachrichtigt_am: new Date().toISOString() }).eq('id', referral.id);
  if (error) console.error('[partner] benachrichtigt_am nicht gesetzt:', error.message);
  return r;
}

export async function praemieMailSenden(partner: PartnerZeile, kennung: string, payoutId: string, betragCent: number): Promise<{ gesendet: boolean; grund?: string }> {
  const r = await sendePartnerMail(partner.email, praemieFaelligMail(partner, kennung, betragCent, bereichUrl(), basis()));
  if (r.gesendet) {
    const { error } = await partnerDb().from('partner_payouts').update({ benachrichtigt_am: new Date().toISOString() }).eq('id', payoutId);
    if (error) console.error('[partner] payout benachrichtigt_am nicht gesetzt:', error.message);
  }
  return r;
}

// ─── Probe-Anfrage („Link testen“) ─────────────────────────────────────────

/** Probe-Anfrage: berührt NUR partner_referrals (test = true, lead_id null, keine Prämie). Kein Lead,
 *  keine Kunden- oder Team-Mail. Erscheint in der Liste des Partners als „Test-Anfrage“ und zählt
 *  weder bei Anfragen noch bei Prämien. Die Partner-Mail folgt derselben Regel wie echte Anfragen. */
export async function probeAnlegen(partner: PartnerZeile): Promise<{ referral: ReferralZeile; mail: { gesendet: boolean; grund?: string } } | { limit: true }> {
  const seit = new Date(Date.now() - TAG_MS).toISOString();
  const n = await anzahl(
    partnerDb().from('partner_referrals').select('id', { count: 'exact', head: true }).eq('partner_id', partner.id).eq('test', true).gte('erstellt_am', seit),
  );
  if (n >= PROBE_JE_TAG) return { limit: true };
  const r = await referralAnlegen({
    partner_id: partner.id,
    lead_id: null,
    quelle: 'link',
    test: true,
    angefragt_am: new Date().toISOString(),
    praemie_moeglich: false,
    ausschluss_grund: 'test',
    team_gespraech_am: null,
  });
  if ('vorhanden' in r) throw new Error('Probe-Anfrage ohne Lead kann nicht „vorhanden“ sein');
  const mail = await partnerBenachrichtigen(partner, r.neu);
  return { referral: r.neu, mail };
}

// ─── Stand je Anfrage ──────────────────────────────────────────────────────

export interface PayoutZeile {
  id: string;
  referral_id: string;
  partner_id: string;
  betrag_cent: number;
  status: 'freigegeben' | 'ausgezahlt' | 'storniert';
  freigegeben_am: string;
  ausgezahlt_am: string | null;
  referenz: string | null;
  notiz: string | null;
  benachrichtigt_am: string | null;
}

export const PAYOUT_SPALTEN = 'id, referral_id, partner_id, betrag_cent, status, freigegeben_am, ausgezahlt_am, referenz, notiz, benachrichtigt_am';

export interface AnfrageMitStand {
  referral: ReferralZeile;
  payout: PayoutZeile | null;
  stand: StatusErgebnis;
  /** Weitere Leads derselben Adresse, deren Signale mitzählen (nur Admin) */
  weitereLeadIds: string[];
}

type SignalJob = { lead_id: string } & StatusSignale['jobs'][number];

/** Mehrere Abfragen gleichzeitig, aber höchstens `breite` auf einmal. */
async function begrenzt<T, E>(liste: T[], breite: number, f: (x: T) => Promise<E>): Promise<E[]> {
  const aus: E[] = [];
  for (let i = 0; i < liste.length; i += breite) aus.push(...(await Promise.all(liste.slice(i, i + breite).map(f))));
  return aus;
}

/** Zuordnungen (eines Partners oder aller) mit Stand. Nur Server; an Partner gehen davon nur Tag,
 *  Kennung und Sicht (lib/partner-status.ts partnerSicht).
 *
 *  Signale (Jobs, Annahmen, Ereignisse) kommen vom zugeordneten Lead UND von weiteren Leads
 *  derselben Adresse, die in der 90-Tage-Frist entstanden sind und keine eigene Zuordnung haben:
 *  bucht die Familie über einen neuen Lead (nach „Kein Interesse“, andere Schreibweise der Adresse),
 *  bleibt die Buchung beim ersten Partner. Nur für Zuordnungen, bei denen es noch um die Prämie geht. */
export async function anfragenMitStand(partnerId: string | null, heute = berlinTag(new Date())): Promise<AnfrageMitStand[]> {
  const db = partnerDb();
  const referrals = await alleSeiten<ReferralZeile>((von, bis) => {
    let q = db.from('partner_referrals').select(REFERRAL_SPALTEN).order('angefragt_am', { ascending: false }).order('id').range(von, bis);
    if (partnerId) q = q.eq('partner_id', partnerId);
    return q;
  });
  const refIds = referrals.map((r) => r.id);

  const payouts: PayoutZeile[] = [];
  for (const teil of stuecke(refIds)) {
    const { data, error: pe } = await db.from('partner_payouts').select(PAYOUT_SPALTEN).in('referral_id', teil);
    if (pe) throw new Error(pe.message);
    payouts.push(...((data ?? []) as PayoutZeile[]));
  }
  const payoutVon = (id: string) => payouts.find((p) => p.referral_id === id) ?? null;

  // Familie: nur wo es noch um die Prämie geht (sonst hängt die Stufe nicht an den Signalen).
  const offen = referrals.filter((r) => {
    const p = payoutVon(r.id);
    return !r.test && r.lead_id && r.praemie_moeglich && (!p || p.status === 'storniert');
  });
  const familie = new Map<string, string[]>(); // referral.id → weitere Lead-IDs
  if (offen.length) {
    const eigene: LeadKurz[] = [];
    for (const teil of stuecke(offen.map((r) => r.lead_id as string))) {
      const { data, error } = await db.from('leads').select('id, email, status, created_at').in('id', teil);
      if (error) throw new Error(error.message);
      eigene.push(...((data ?? []) as LeadKurz[]));
    }
    const adressen = Array.from(new Set(eigene.map((l) => (l.email ?? '').trim().toLowerCase()).filter(Boolean)));
    const jeAdresse = new Map<string, LeadKurz[]>();
    await begrenzt(adressen, 8, async (a) => {
      jeAdresse.set(a, await leadsDerAdresse(a));
    });
    const kandidaten = new Set<string>();
    for (const r of offen) {
      const lead = eigene.find((l) => l.id === r.lead_id);
      const adresse = (lead?.email ?? '').trim().toLowerCase();
      if (!adresse) continue;
      const von = new Date(r.angefragt_am).getTime() - EIGENE_ABSENDUNG_TOLERANZ_MS;
      const bis = new Date(r.angefragt_am).getTime() + FRIST_BUCHUNG_TAGE * TAG_MS;
      const weitere = (jeAdresse.get(adresse) ?? []).filter((l) => {
        const t = new Date(l.created_at).getTime();
        return l.id !== r.lead_id && t >= von && t <= bis;
      });
      if (weitere.length) {
        familie.set(r.id, weitere.map((l) => l.id));
        weitere.forEach((l) => kandidaten.add(l.id));
      }
    }
    // Leads mit eigener Zuordnung (eines anderen Partners) gehören nicht dazu.
    if (kandidaten.size) {
      const mitZuordnung = new Set<string>();
      for (const teil of stuecke(Array.from(kandidaten))) {
        const { data, error } = await db.from('partner_referrals').select('lead_id').in('lead_id', teil);
        if (error) throw new Error(error.message);
        ((data ?? []) as { lead_id: string }[]).forEach((x) => mitZuordnung.add(x.lead_id));
      }
      familie.forEach((ids, refId) => familie.set(refId, ids.filter((id) => !mitZuordnung.has(id))));
    }
  }

  const alleLeadIds = Array.from(new Set([
    ...referrals.map((r) => r.lead_id).filter((x): x is string => !!x),
    ...Array.from(familie.values()).flat(),
  ]));
  const jobs: SignalJob[] = [];
  const annahmen: Array<{ lead_id: string; accepted_at: string }> = [];
  const ereignisse: Array<{ lead_id: string; event_type: string; created_at: string }> = [];
  for (const teil of stuecke(alleLeadIds)) {
    const [j, a, e] = await Promise.all([
      alleSeiten<SignalJob>((von, bis) => db.from('lead_jobs').select('lead_id, status, anreise, abreise, pflegekraft').in('lead_id', teil).order('id').range(von, bis)),
      alleSeiten<{ lead_id: string; accepted_at: string }>((von, bis) =>
        db.from('lead_application_acceptances').select('lead_id, accepted_at').in('lead_id', teil).order('lead_id').order('application_id').range(von, bis),
      ),
      alleSeiten<{ lead_id: string; event_type: string; created_at: string }>((von, bis) =>
        db.from('lead_events').select('lead_id, event_type, created_at').in('lead_id', teil).in('event_type', [...PROFIL_EREIGNISSE, BUCHUNGS_EREIGNIS]).order('id').range(von, bis),
      ),
    ]);
    jobs.push(...j);
    annahmen.push(...a);
    ereignisse.push(...e);
  }

  return referrals.map((referral) => {
    const weitere = familie.get(referral.id) ?? [];
    const ids = new Set([...(referral.lead_id ? [referral.lead_id] : []), ...weitere]);
    const payout = payoutVon(referral.id);
    const signale: StatusSignale = {
      jobs: jobs.filter((x) => ids.has(x.lead_id)),
      annahmen: annahmen.filter((x) => ids.has(x.lead_id)).map((x) => x.accepted_at),
      buchungsMeldungen: ereignisse.filter((x) => ids.has(x.lead_id) && x.event_type === BUCHUNGS_EREIGNIS).map((x) => x.created_at),
      ereignisse: ereignisse.filter((x) => ids.has(x.lead_id)).map((x) => x.event_type),
      payout: payout ? { status: payout.status, betrag_cent: payout.betrag_cent } : null,
    };
    return { referral, payout, stand: partnerStufe(referral, signale, heute), weitereLeadIds: weitere };
  });
}

// ─── Aufräumen (Speicherbegrenzung) ────────────────────────────────────────

/** Unbestätigte Anmeldungen nach UNBESTAETIGT_LOESCHEN_TAGE und abgelaufene Anmeldelinks nach
 *  TOKEN_LOESCHEN_TAGE löschen (Art. 5 Abs. 1 lit. e DSGVO). Best-effort bei jeder Anmeldung; ein
 *  Fehler wird geloggt und hält die Anmeldung nicht auf. Gesperrte und abgelehnte Partner bleiben
 *  (Nachweis, Abrechnung nach Bedingungen 14.4); deren Löschung entscheidet das Team. */
export async function aufraeumen(jetzt = Date.now()): Promise<void> {
  const db = partnerDb();
  try {
    const { error: e1 } = await db
      .from('partners')
      .delete()
      .eq('status', 'wartet')
      .is('email_bestaetigt_am', null)
      .lt('erstellt_am', new Date(jetzt - UNBESTAETIGT_LOESCHEN_TAGE * TAG_MS).toISOString());
    if (e1) throw new Error(e1.message);
    const { error: e2 } = await db
      .from('partner_login_tokens')
      .delete()
      .lt('gueltig_bis', new Date(jetzt - TOKEN_LOESCHEN_TAGE * TAG_MS).toISOString());
    if (e2) throw new Error(e2.message);
  } catch (e) {
    console.error('[partner] Aufräumen fehlgeschlagen:', fehlerText(e));
  }
}

// ─── Schutz der Anmeldung ──────────────────────────────────────────────────

/** Je Absender (gehashte IP, nur Arbeitsspeicher): Anmeldungen und Login-Links je Stunde. */
const anmeldeLimit = neuesLimit(ANMELDUNGEN_JE_STUNDE_IP, 3600 * 1000);
const loginLimit = neuesLimit(LOGIN_LINKS_JE_STUNDE_IP, 3600 * 1000);

/** Nur für Tests. */
export function _limitsLeeren(): void {
  anmeldeLimit.leeren();
  loginLimit.leeren();
  klickSperre.leeren();
}

function absender(request: Request): string | null {
  return absenderSchluessel(absenderIp((n) => request.headers.get(n)), process.env.PARTNER_SESSION_SECRET);
}

/** false ⇒ dieser Absender hat in der letzten Stunde schon genug Anmeldungen bzw. Links angefordert. */
export function absenderErlaubt(request: Request, art: 'anmeldung' | 'login'): boolean {
  const schluessel = absender(request);
  if (!schluessel) return true; // ohne IP greifen nur die Grenzen in der Datenbank
  return (art === 'anmeldung' ? anmeldeLimit : loginLimit).erlaubt(schluessel, Date.now());
}

/** Neue Zeilen in partners in der letzten Stunde (Gesamtgrenze gegen eine Flut fremder Adressen). */
export async function neueAnmeldungenMoeglich(): Promise<boolean> {
  const seit = new Date(Date.now() - 3600 * 1000).toISOString();
  const n = await anzahl(partnerDb().from('partners').select('id', { count: 'exact', head: true }).gte('erstellt_am', seit));
  return n < NEUE_ANMELDUNGEN_JE_STUNDE;
}

/** Cloudflare Turnstile im Anmeldeformular: an, sobald PARTNER_TURNSTILE_SITE_KEY gesetzt ist (der
 *  Schlüssel des Widgets muss den Host des Kostenrechners erlauben). Dann ist das Token Pflicht und
 *  wird mit TURNSTILE_SECRET_KEY geprüft (wie /api/bewertungen). Nicht gesetzt ⇒ kein Widget, kein
 *  Skript von Cloudflare auf der Seite. */
export function turnstileSiteKey(): string | null {
  return process.env.PARTNER_TURNSTILE_SITE_KEY?.trim() || null;
}

export type TurnstileErgebnis = 'aus' | 'ok' | 'abgelehnt' | 'ohne_geheimnis';

export async function turnstilePruefen(request: Request, token: unknown): Promise<TurnstileErgebnis> {
  if (!turnstileSiteKey()) return 'aus';
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return 'ohne_geheimnis';
  if (typeof token !== 'string' || !token || token.length > 2048) return 'abgelehnt';
  try {
    const res = await fetch(TURNSTILE_URL, {
      method: 'POST',
      body: turnstileFormular(secret, token, absenderIp((n) => request.headers.get(n))),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    return turnstileOk(await res.json()) ? 'ok' : 'abgelehnt';
  } catch (e) {
    console.error('[partner] Turnstile nicht erreichbar:', fehlerText(e));
    return 'abgelehnt';
  }
}

// ─── Antworten der Routen ──────────────────────────────────────────────────

/** POST nur von der eigenen Seite (Origin = Basis-Adresse oder eigener Host). */
export function herkunftOk(request: Request): boolean {
  let b: string | null = null;
  try {
    b = basis();
  } catch {
    b = null;
  }
  return originErlaubt(request.headers.get('origin'), { basis: b, host: request.headers.get('x-forwarded-host') ?? request.headers.get('host') });
}

/** PARTNER_SESSION_SECRET gesetzt (mind. 32 Zeichen)? Ohne Geheimnis keine Anmeldung. */
export function sitzungMoeglich(): boolean {
  return (process.env.PARTNER_SESSION_SECRET ?? '').trim().length >= 32;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

export function nichtGefunden(): Response {
  return json({ fehler: 'Nicht gefunden.' }, 404);
}
