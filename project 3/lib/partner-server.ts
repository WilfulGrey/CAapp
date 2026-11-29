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
  LINKS_JE_STUNDE,
  LOGIN_LINK_MINUTEN,
  berlinTag,
  programmModus,
  seitenBasis,
  tagText,
  type ProgrammModus,
} from './partner-programm';
import { neueKennung, neuerPartnerCode, normCode } from './partner-code';
import { PARTNER_SENDE_OPTIONEN, anmeldelinkMail, freigeschaltetMail, neueAnfrageMail, praemieFaelligMail, versandPlan } from './partner-mails';
import { SITZUNG_COOKIE, cookieAusHeader, ilikeExakt, neuerToken, originErlaubt, sitzungPruefen, tokenHash } from './partner-sitzung';
import { ANFRAGE_EREIGNISSE, gleicheAdresse, neuPruefung, type NeuPruefungErgebnis } from './partner-zuordnung';
import { partnerStufe, type AusschlussGrund, type StatusErgebnis, type StatusSignale } from './partner-status';
import { PROFIL_EREIGNISSE } from './wachstum';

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
 *  darüber wird still nichts gesendet (gleiche Antwort nach außen). */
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
  return sendePartnerMail(partner.email, anmeldelinkMail(partner, link, basis()));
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

// ─── Klicks ────────────────────────────────────────────────────────────────

export async function klickZaehlen(partnerId: string, test: boolean): Promise<void> {
  const { error } = await partnerDb().from('partner_clicks').insert({ partner_id: partnerId, test });
  if (error) throw new Error(error.message);
}

// ─── Zuordnung beim Absenden ───────────────────────────────────────────────

export interface ReferralZeile {
  id: string;
  partner_id: string;
  lead_id: string | null;
  kennung: string;
  quelle: 'link' | 'team';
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
  'id, partner_id, lead_id, kennung, quelle, angefragt_am, praemie_moeglich, ausschluss_grund, gebucht_manuell_am, vier_wochen_manuell_am, team_gespraech_am, notiz, benachrichtigt_am, erstellt_am';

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

/** Alles, was die Neu-Prüfung über diese Adresse braucht (Service-Key, ilike mit Escaping). */
async function neuPruefungDaten(email: string) {
  const db = partnerDb();
  const muster = ilikeExakt(email);
  const { data: leads, error: e1 } = await db.from('leads').select('id, email, status, created_at').ilike('email', muster).limit(200);
  if (e1) throw new Error(e1.message);
  const ids = ((leads ?? []) as { id: string }[]).map((l) => l.id);
  const leer = { data: [] as never[], error: null };
  const [ann, jobs, evs, fb] = await Promise.all([
    ids.length ? db.from('lead_application_acceptances').select('lead_id').in('lead_id', ids) : Promise.resolve(leer),
    ids.length ? db.from('lead_jobs').select('lead_id, status, pflegekraft').in('lead_id', ids) : Promise.resolve(leer),
    ids.length ? db.from('lead_events').select('lead_id, event_type, created_at').in('lead_id', ids).in('event_type', ANFRAGE_EREIGNISSE) : Promise.resolve(leer),
    db.from('fb_leads').select('email, created_time').ilike('email', muster).limit(50),
  ]);
  for (const r of [ann, jobs, evs, fb]) if (r.error) throw new Error(r.error.message);
  return {
    leads: (leads ?? []) as { id: string; email: string | null; status: string | null; created_at: string }[],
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

/** Zeile anlegen; „erster Partner gewinnt“ über unique(lead_id). Kennung würfeln, Kollision ⇒ neu. */
async function referralAnlegen(z: Omit<ReferralZeile, 'id' | 'kennung' | 'erstellt_am' | 'benachrichtigt_am' | 'notiz' | 'gebucht_manuell_am' | 'vier_wochen_manuell_am'> & { notiz?: string | null }): Promise<{ neu: ReferralZeile } | { vorhanden: true }> {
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
 *  PARTNER_PROGRAMM ≠ aus. Wiederholte Absendung derselben Familie findet die vorhandene Zeile. */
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
  await ereignis(p.lead.id, 'partner_zugeordnet', { kennung: r.neu.kennung, code, quelle: 'link', praemie_moeglich: r.neu.praemie_moeglich, ausschluss_grund: r.neu.ausschluss_grund });
  return { art: 'neu', referral: r.neu, partner };
}

/** Zuordnung von Hand im Admin (Bedingungen 11.1 b / 11.2): gleiche Neu-Prüfung, quelle = team. */
export async function zuordnenVonHand(p: {
  lead: { id: string; email: string; created_at: string };
  partner: PartnerZeile;
  gespraechAm: string | null;
  angefragtAm: Date;
  notiz: string | null;
}): Promise<{ neu: ReferralZeile } | { vorhanden: ReferralZeile }> {
  const vorher = await referralFuerLead(p.lead.id);
  if (vorher) return { vorhanden: vorher };
  const daten = await neuPruefungDaten(p.lead.email);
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
  await ereignis(p.lead.id, 'partner_zugeordnet', { kennung: r.neu.kennung, code: p.partner.code, quelle: 'team', praemie_moeglich: r.neu.praemie_moeglich, ausschluss_grund: r.neu.ausschluss_grund });
  return { neu: r.neu };
}

/** Mail „Neue Anfrage über Ihren Link“ (nur Kennung und Tag), danach benachrichtigt_am. */
export async function partnerBenachrichtigen(partner: PartnerZeile, referral: ReferralZeile): Promise<void> {
  const r = await sendePartnerMail(partner.email, neueAnfrageMail(partner, referral.kennung, tagText(referral.angefragt_am), bereichUrl(), basis()));
  if (!r.gesendet) return;
  const { error } = await partnerDb().from('partner_referrals').update({ benachrichtigt_am: new Date().toISOString() }).eq('id', referral.id);
  if (error) console.error('[partner] benachrichtigt_am nicht gesetzt:', error.message);
}

export async function praemieMailSenden(partner: PartnerZeile, kennung: string, payoutId: string, betragCent: number): Promise<{ gesendet: boolean; grund?: string }> {
  const r = await sendePartnerMail(partner.email, praemieFaelligMail(partner, kennung, betragCent, bereichUrl(), basis()));
  if (r.gesendet) {
    const { error } = await partnerDb().from('partner_payouts').update({ benachrichtigt_am: new Date().toISOString() }).eq('id', payoutId);
    if (error) console.error('[partner] payout benachrichtigt_am nicht gesetzt:', error.message);
  }
  return r;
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
}

function stuecke<T>(liste: T[], groesse = 150): T[][] {
  const aus: T[][] = [];
  for (let i = 0; i < liste.length; i += groesse) aus.push(liste.slice(i, i + groesse));
  return aus;
}

/** Zuordnungen (eines Partners oder aller) mit Stand. Nur Server; an Partner gehen davon nur Tag,
 *  Kennung und Sicht (lib/partner-status.ts partnerSicht). */
export async function anfragenMitStand(partnerId: string | null, heute = berlinTag(new Date())): Promise<AnfrageMitStand[]> {
  const db = partnerDb();
  let q = db.from('partner_referrals').select(REFERRAL_SPALTEN).order('angefragt_am', { ascending: false }).limit(1000);
  if (partnerId) q = q.eq('partner_id', partnerId);
  const { data: refs, error } = await q;
  if (error) throw new Error(error.message);
  const referrals = (refs ?? []) as ReferralZeile[];
  const leadIds = referrals.map((r) => r.lead_id).filter((x): x is string => !!x);
  const refIds = referrals.map((r) => r.id);

  const jobs: Array<{ lead_id: string } & StatusSignale['jobs'][number]> = [];
  const annahmen: Array<{ lead_id: string; accepted_at: string }> = [];
  const ereignisse: Array<{ lead_id: string; event_type: string }> = [];
  const payouts: PayoutZeile[] = [];
  for (const teil of stuecke(leadIds)) {
    const [j, a, e] = await Promise.all([
      db.from('lead_jobs').select('lead_id, status, anreise, abreise, pflegekraft, created_at').in('lead_id', teil),
      db.from('lead_application_acceptances').select('lead_id, accepted_at').in('lead_id', teil),
      db.from('lead_events').select('lead_id, event_type').in('lead_id', teil).in('event_type', PROFIL_EREIGNISSE),
    ]);
    for (const r of [j, a, e]) if (r.error) throw new Error(r.error.message);
    jobs.push(...((j.data ?? []) as typeof jobs));
    annahmen.push(...((a.data ?? []) as typeof annahmen));
    ereignisse.push(...((e.data ?? []) as typeof ereignisse));
  }
  for (const teil of stuecke(refIds)) {
    const { data, error: pe } = await db.from('partner_payouts').select(PAYOUT_SPALTEN).in('referral_id', teil);
    if (pe) throw new Error(pe.message);
    payouts.push(...((data ?? []) as PayoutZeile[]));
  }

  return referrals.map((referral) => {
    const lid = referral.lead_id;
    const payout = payouts.find((p) => p.referral_id === referral.id) ?? null;
    const signale: StatusSignale = {
      jobs: lid ? jobs.filter((x) => x.lead_id === lid) : [],
      annahmen: lid ? annahmen.filter((x) => x.lead_id === lid).map((x) => x.accepted_at) : [],
      ereignisse: lid ? ereignisse.filter((x) => x.lead_id === lid).map((x) => x.event_type) : [],
      payout: payout ? { status: payout.status, betrag_cent: payout.betrag_cent } : null,
    };
    return { referral, payout, stand: partnerStufe(referral, signale, heute) };
  });
}

export async function klicksVon(partnerId: string | null): Promise<Array<{ partner_id: string; test: boolean }>> {
  const zeilen: Array<{ partner_id: string; test: boolean }> = [];
  for (let von = 0; ; von += 1000) {
    let q = partnerDb().from('partner_clicks').select('partner_id, test').order('id').range(von, von + 999);
    if (partnerId) q = q.eq('partner_id', partnerId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    zeilen.push(...((data ?? []) as typeof zeilen));
    if (!data || data.length < 1000) return zeilen;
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
