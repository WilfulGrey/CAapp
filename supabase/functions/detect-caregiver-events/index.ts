// Supabase Edge Function: detect-caregiver-events
// POST /functions/v1/detect-caregiver-events  body: { lead_id: string }
//
// Polls Mamamia for the lead's current Bewerbungen (applications) +
// Interest'y, diffs against past lead_events rows, and POSTs new ones to
// the kostenrechner /api/lead-event bridge (which inserts the event +
// fires the customer mail templates added in PR #114).
//
// Server-to-server: uses agency Mamamia credentials + Supabase service
// role. Customer session JWT is NOT involved (no portal interaction).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import {
  getOrRefreshAgencyToken,
  mamamiaRequest,
} from "../_shared/mamamiaClient.ts";
import {
  buildLeadJobRows,
  enrichBewerbungen,
  GET_CUSTOMER_JOB_OFFERS,
  GET_JOB_OFFER_APPLICATION_COUNT,
  type LeadJobUpsertRow,
  type RawJobOffer,
  todayISO,
} from "../_shared/leadJobsSync.ts";
import {
  type AcceptanceRow,
  syncAcceptance,
} from "../_shared/acceptanceSync.ts";
import { requireEnv } from "../_shared/env.ts";
import { glaubhafteJahre } from "../_shared/erfahrung.ts";
// @ts-ignore npm specifier (jak w daily-analytics-report)
import nodemailer from "npm:nodemailer@6.9.10";
import {
  istUeberfaellig,
  KOLEJKA_MAX_PROB,
  type LeadStan,
  type ListonoszFns,
  type ListonoszSupabase,
  mmEventsModus,
  type QueueRow,
  type RetryOpts,
  runEvents,
  runRetry,
} from "./listonosz.ts";
import {
  type ApplicationNode,
  type CaregiverNode,
  type InterestNode,
  LIST_APPLICATIONS,
  LIST_INTERESTS_FOR_OFFER,
  type ListApplicationsResponse,
  type ListInterestsResponse,
  REJECT_APPLICATION,
  type RejectApplicationResponse,
  GET_CUSTOMER_CANCELLATIONS,
  GET_JOB_OFFER_ARRIVAL,
} from "./queries.ts";
import { type AbsageDaten, absageAusJobs, type AbsageErledigt, type AbsageJob, absageModus, type Buchung } from "./absage.ts";
import {
  type AnreiseDaten,
  anreiseAusConfirmation,
  anreiseModus,
  type ArrivalConfirmation,
  berlinDatumMinus,
} from "./anreise.ts";

// ─── Types ─────────────────────────────────────────────────────────────────

export type EventType =
  | "caregiver_interest_shown"
  | "application_received"
  // Annahme-Detektor: Agentur akzeptiert im SA-Portal (mamamia setzt
  // final_confirmation am Job) → gleiche Mail-Kette wie eine Portal-Annahme
  // (Mail C + Team-Buchungsmail, beides baut route.ts /api/lead-event).
  | "application_accepted_internal";

export interface DetectSecrets {
  supabaseUrl: string;
  supabaseServiceKey: string;
  mamamiaEndpoint: string;
  mamamiaAuthEndpoint: string;
  mamamiaAgencyEmail: string;
  mamamiaAgencyPassword: string;
  kostenrechnerUrl: string;
}

export interface LeadRow {
  id: string;
  token: string | null;
  email: string | null;
  mamamia_customer_id: number | null;
  mamamia_job_offer_id: number | null;
  /** Gesetzt = Vermittler-Lead. Der Scan laeuft weiter (Ereignisse,
   *  lead_jobs-Spiegel, Admin-Karte), aber nichts, was fuer einen
   *  Endkunden gedacht ist, darf ihn treffen. */
  vermittler?: string | null;
}

export interface EventRow {
  event_type: EventType;
  caregiver_id: number | null;
  // Multi-Job: which job this event was for. NULL/undefined on legacy
  // (pre-migration) rows → treated as the lead's default job by the per-job
  // dedup. Optional so test fixtures can omit it.
  mamamia_job_offer_id?: number | null;
  // Identität DER Bewerbung (Registry #35). Vor der Umstellung stempelten wir
  // sie nicht — solche Zeilen liefern null und werden per (Job, Pflegekraft)
  // behandelt (siehe `seenApps`). Optional, damit Test-Fixtures sie weglassen.
  application_id?: number | null;
}

// Für den 72h-Auto-Reject: application_received (mit created_at als
// Alters-Anker) + Reaktions-Events (accept/reject) pro Pflegekraft.
export type AppStatusEventType =
  | "application_received"
  | "application_accepted_internal"
  | "application_rejected";

export interface AppStatusEventRow {
  event_type: AppStatusEventType;
  caregiver_id: number | null;
  created_at: string;
  // Multi-Job: NULL/undefined legacy → default job (per-job auto-reject anchor).
  mamamia_job_offer_id?: number | null;
  // Seeded events (silent first-scan of a follow-up job) were NEVER mailed to
  // the customer → auto-reject must NOT use them as the "informed" anchor
  // (guard 1). Derived from metadata.seeded. Optional (defaults to not-seeded).
  seeded?: boolean;
  // Registry #136: mamamia application_id aus metadata (Zahl oder Text). Anker und
  // Reaktion gelten je Bewerbung; null = Ereignis von vor Registry #35 bzw. Annahme
  // des Annahme-Detektors (trägt nur den Job). Optional, damit Fixtures sie weglassen.
  application_id?: number | null;
}

// Reminder-Mail-Typen in scheduled_emails — geteilt von Photo-Refresh und
// Orphan-Cancel-Sweep (Bewerbung aus mamamia verschwunden ⇒ offene Erinnerungen
// dieser Pflegekraft abbrechen).
//
// SPIEGEL von `ERINNERUNG_TYPEN` in
// `project 3/supabase/functions/send-scheduled-emails/stopRegeln.ts` plus
// `interest_reminder` — Edge Functions können nicht über Ordnergrenzen importieren
// (Muster appendJobParam / names.ts). Neue Erinnerungstypen IMMER in beiden Listen
// eintragen; `_tests/reminderTypes.test.ts` vergleicht die Kopien.
//
// Registry #124 (16.10.2026, Kundin Kopka): Die neuen Typen
// `application_erinnerung_1/2/letzte` (Registry #96/#97, seit 27.09.) fehlten hier.
// Folge: Zog die Agentur im SA-Portal eine Bewerbung zurück, blieben die drei
// Erinnerungen stehen und gingen raus („… noch 2 Tage für Sie reserviert“ zu einer
// Bewerbung, die es nicht mehr gab). Der Sweep hat seit dem 27.09. keine einzige
// neue Zeile mehr abgebrochen (0 Ereignisse `email_application_erinnerung_*_cancelled`
// mit reason application_no_longer_active auf PROD).
export const REMINDER_TYPES = [
  "interest_reminder",
  // neue Erinnerungen (Plan in project 3/lib/erinnerungsplan.ts)
  "application_erinnerung_1",
  "application_erinnerung_2",
  "application_erinnerung_letzte",
  // alte Zeilen aus der Warteschlange (+1 h / +4 h / +12 h / +70 h)
  "application_reminder",
  "application_reminder_4h",
  "application_reminder_12h",
  "application_last_chance",
];

export interface DetectSupabase {
  fetchLead(id: string): Promise<LeadRow | null>;
  fetchActiveLeads(): Promise<LeadRow[]>;
  fetchPastEvents(leadId: string): Promise<EventRow[]>;
  fetchAppStatusEvents(leadId: string): Promise<AppStatusEventRow[]>;
  // Reminder-Stopp (Martin, 2026-07-11): Bewerbungen, die
  // in mamamia nicht mehr aktiv sind (Panel-/SA-Ablehnung LOESCHT die
  // Application, Portal-Reject setzt rejected_at), duerfen keine weiteren
  // Reminder ausloesen. Cancelt pending Reminder-Rows, deren Pflegekraft
  // keine aktive Bewerbung (bzw. Interesse) mehr hat. Optional wie
  // upsertLeadJobs, damit Test-Fakes ohne die Methode kompilieren.
  cancelOrphanedReminders?(
    leadId: string,
    active: { apps: Set<number>; interests: Set<number> },
  ): Promise<number>;
  // Multi-Job (Phase 2A): mirror the customer's Mamamia job_offers into
  // lead_jobs (keyed lead_id + mamamia_job_offer_id). Optional so test fakes
  // that don't exercise the job sync can skip it — and when absent, detect()
  // skips the sync entirely (same shape as mamamia-proxy's ProxySupabase).
  upsertLeadJobs?(
    leadId: string,
    jobs: LeadJobUpsertRow[],
  ): Promise<void>;
  // Acceptance-Sync-Retry (Refactor 2026-07-22): unterschriebene Acceptances,
  // deren Mamamia-Sequenz (UpdateCustomer→StoreConfirmation→PDF-Upload) noch
  // unvollständig ist — die Bridge triggert sync-acceptance synchron, der
  // Cron ist der GARANT (final_confirmation-Bramka fürs PDF braucht oft den
  // zweiten Anlauf). Alle vier optional → bestehende Test-Fakes kompilieren;
  // fehlen sie, wird die Retry-Phase komplett übersprungen.
  selectPendingAcceptanceSyncs?(maxAgeDays: number): Promise<PendingAcceptanceSync[]>;
  stampAcceptanceConfirmed?(leadId: string, applicationId: number, confirmationId: number | null): Promise<void>;
  stampAcceptancePdfUploaded?(leadId: string, applicationId: number, sha256: string | null): Promise<void>;
  stampAcceptanceSyncAlerted?(leadId: string, applicationId: number): Promise<void>;
  /** Job der Bewerbung aus dem Akzept-Event (Guard-Weg 3, Registry #78). Optional wie die vier oben. */
  fetchAcceptanceJobOfferId?(leadId: string, applicationId: number): Promise<number | null>;
  // Follow-up Discovery (Bug #25): Leads außerhalb des Active-Sets, deren
  // Mamamia-Customer einen NEU eröffneten geplanten Job haben könnte.
  // Selbst-taktend via leads.mamamia_jobs_checked_at. Alle drei optional —
  // fehlen sie, wird die Discovery-Phase übersprungen (alte Test-Fakes).
  fetchDiscoveryLeads?(recheckHours: number, batchSize: number): Promise<Array<LeadRow & { status?: string | null }>>;
  stampLeadJobsChecked?(leadId: string): Promise<void>;
  markLeadFolgeEinsatz?(leadId: string, mamamiaJobOfferId: number): Promise<void>;
  // Anreise-Mail (Registry #119): gebuchte Jobs mit Anreise ab `abDatum`
  // (lead_jobs-Spiegel) + bisher gemeldete Anreise-Stände dieser Leads.
  // Optional — fehlen sie, macht der Modus "anreise" nichts.
  fetchAnreiseKandidaten?(abDatum: string, limit: number): Promise<AnreiseKandidat[]>;
  fetchAnreiseStand?(leadIds: string[]): Promise<AnreiseStandRow[]>;
  // Absage-Mail (Registry #221): Buchungen des Leads mit Anreise ab `abDatum` + schon gemeldete Absagen.
  // Optional — fehlen sie, macht der Schritt nichts.
  fetchAbsageBuchungen?(leadId: string, abDatum: string): Promise<Buchung[]>;
  fetchAbsageStand?(leadId: string): Promise<Array<{ event: string; confirmation_id: number | null; test: boolean }>>;
}

export interface AnreiseKandidat {
  lead_id: string;
  token: string;
  mamamia_job_offer_id: number;
}

// Ein gemeldeter Anreise-Stand (lead_events caregiver_arrival_scheduled),
// neueste zuerst. test=true stammt aus ANREISE_MAILS=test und zählt nur dort.
export interface AnreiseStandRow {
  mamamia_job_offer_id: number | null;
  confirmation_id: number | null;
  arrival_key: string | null;
  test: boolean;
}

// Pending-Row inkl. Lead-Anker (Join) — alles, was syncAcceptance braucht.
export interface PendingAcceptanceSync extends AcceptanceRow {
  accepted_at: string;
  mamamia_sync_alerted_at: string | null;
  lead_token: string | null;
  lead_mamamia_customer_id: number | null;
}

export interface DetectResult {
  lead_id: string;
  new_applications: number;
  new_interests: number;
  skipped_no_caregiver_data: number;
  bridge_errors: number;
  // 48h-Auto-Reject (PR: feat/auto-reject-48h-dryrun). auto_rejected zählt
  // tatsächlich (oder im Dry-Run: hypothetisch) abgelehnte Bewerbungen.
  auto_rejected: number;
  // Annahme-Detektor: wie viele frische final_confirmations in diesem Lauf
  // als application_accepted_internal an die Bridge gemeldet wurden.
  accepted_detected: number;
  // Multi-Job (Phase 2A): wie viele lead_jobs-Zeilen aus Mamamias
  // Customer.job_offers gespiegelt wurden (0 wenn kein Adapter / kein Sync).
  lead_jobs_synced: number;
  // Multi-Job (Phase 2B): wie viele Jobs des Leads gescannt wurden (>1 für
  // Multi-Job-Kunden) + wie viele davon mit Fehler abbrachen (isoliert).
  jobs_scanned: number;
  job_scan_errors: number;
  // Listonosz (docs/mm-events-plan.md §5 pkt 7): Bewerbungen/Interesse, die der
  // Cap (3 Mails/Job/Lauf) auf den nächsten Besuch verschoben hat.
  cap_deferred: number;
  // true = alles gelesen und gemeldet; false = ein Teil ist schiefgegangen
  // (Job-Liste, Job-Scan, Bridge, Annahme-Detektor) → der Lead kommt bald wieder.
  kompletny: boolean;
}

export interface BatchResult {
  mode: "batch";
  leads_processed: number;
  total_new_applications: number;
  total_new_interests: number;
  total_skipped_no_caregiver_data: number;
  total_bridge_errors: number;
  total_auto_rejected: number;
  total_accepted_detected: number;
  total_lead_jobs_synced: number;
  total_jobs_scanned: number;
  total_job_scan_errors: number;
  per_lead_errors: number;
  // Acceptance-Sync-Retry (Refactor 2026-07-22):
  acceptance_syncs_scanned: number;
  acceptance_syncs_completed: number;
  acceptance_sync_errors: number;
  acceptance_sync_alerts: number;
  // Follow-up Discovery (Bug #25): sondierte Leads / neu erkannte
  // Folge-Einsätze (status → folge_einsatz) / Fehler.
  discovery_probed: number;
  discovery_folge_einsatz: number;
  discovery_errors: number;
}

export interface HandlerDeps {
  secrets: DetectSecrets;
  supabase: DetectSupabase;
  fetchFn?: typeof fetch;
  /** Injectable für Tests — Backoff-Pausen der Confirm-Retries in acceptanceSync. */
  sleepFn?: (ms: number) => Promise<void>;
}

// ─── Handler ───────────────────────────────────────────────────────────────

export async function handleRequest(req: Request, deps: HandlerDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method !== "POST") return jsonError(405, "method not allowed");

  // Empty/{} body = batch mode (cron path). { lead_id } = single-lead path
  // (manual curl, useful for testing or one-off triggers). { mode: "anreise" }
  // = Anreise-Mails (eigener Cron-Aufruf: der Batch braucht schon ~110 s von
  // ~150 s, Registry #119).
  let body: { lead_id?: unknown; mode?: unknown } = {};
  try {
    const raw = await req.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return jsonError(400, "invalid json body");
  }

  if (body.mode === "anreise") {
    return new Response(JSON.stringify(await meldeAnreisen(deps)), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Listonosz (docs/mm-events-plan.md §4): Rotation + Kolejka (events, co minutę)
  // und Akzept-Retry (retry, co 5 min) — jeweils eigener pg_cron-Eintrag.
  if (body.mode === "events" || body.mode === "retry") {
    const fns: ListonoszFns = { detect, discoverLead, meldeAnreisenFuer, meldeAbsagenFuer, retryAcceptanceSyncs };
    const result = body.mode === "events"
      ? await runEvents(deps, fns, Date.now, mmEventsModus(Deno.env.get("MM_EVENTS")))
      : await runRetry(deps, fns);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  // Unbekannter Modus: nie als Batch behandeln (früher lief jedes unbekannte Body als Batch —
  // ein Tippfehler im Cron startete einen zweiten, parallelen Batch; Gotcha #16).
  if (body.mode != null) {
    return jsonError(400, `unknown mode`);
  }

  if (body.lead_id != null) {
    if (typeof body.lead_id !== "string") {
      return jsonError(400, "lead_id must be a string");
    }
    return await handleSingle(body.lead_id, deps);
  }

  return await handleBatch(deps);
}

async function handleSingle(leadId: string, deps: HandlerDeps): Promise<Response> {
  const lead = await deps.supabase.fetchLead(leadId);
  if (!lead) return jsonError(404, "lead not found");
  if (!lead.mamamia_job_offer_id) {
    return jsonError(400, "lead not onboarded yet (no mamamia_job_offer_id)");
  }
  if (!lead.token) {
    return jsonError(400, "lead has no token");
  }

  // Blokada leada (docs/mm-events-plan.md §2): nie równolegle z rotacją/retry.
  const lock = listonoszSupa(deps);
  const lockToken = lock ? await lock.detectLock(lead.id) : null;
  if (lock && !lockToken) return jsonError(409, "lead is being processed");
  try {
    const result = await detect(lead as LeadRow & { token: string; mamamia_job_offer_id: number }, deps);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } finally {
    if (lock && lockToken) await lock.detectRelease(lead.id, lockToken, "odroczone").catch(() => {});
  }
}

/** Metody Listonosza na adapterze (opcjonalne — stare fake'i testów ich nie mają). */
function listonoszSupa(deps: HandlerDeps): ListonoszSupabase | null {
  const s = deps.supabase as unknown as Partial<ListonoszSupabase>;
  return typeof s.detectLock === "function" && typeof s.detectRelease === "function"
    ? (s as ListonoszSupabase)
    : null;
}

async function handleBatch(deps: HandlerDeps): Promise<Response> {
  const leads = await deps.supabase.fetchActiveLeads();
  const batch: BatchResult = {
    mode: "batch",
    leads_processed: 0,
    total_new_applications: 0,
    total_new_interests: 0,
    total_skipped_no_caregiver_data: 0,
    total_bridge_errors: 0,
    total_auto_rejected: 0,
    total_accepted_detected: 0,
    total_lead_jobs_synced: 0,
    total_jobs_scanned: 0,
    total_job_scan_errors: 0,
    per_lead_errors: 0,
    acceptance_syncs_scanned: 0,
    acceptance_syncs_completed: 0,
    acceptance_sync_errors: 0,
    acceptance_sync_alerts: 0,
    discovery_probed: 0,
    discovery_folge_einsatz: 0,
    discovery_errors: 0,
  };

  // Ślad dla strażnika migracji crona (PR 4): „na prodzie chodzi już nowy kod”.
  const lock = listonoszSupa(deps);
  await lock?.runStart("batch", 1).catch(() => null);

  for (const lead of leads) {
    // fetchActiveLeads filter already enforces token + mamamia_job_offer_id non-null,
    // so the type cast is safe.
    if (!lead.token || !lead.mamamia_job_offer_id) continue;
    // Blokada leada: batch chodzi równolegle z rotacją tylko w oknie wdrożenia — bez
    // blokady oba przebiegi uznałyby tę samą Bewerbung za nową (dubel Mail B).
    const lockToken = lock ? await lock.detectLock(lead.id).catch(() => null) : null;
    if (lock && !lockToken) continue;
    // Wynik wizyty trafia do detect_lead_state (ok_at), inaczej po PR 4 pierwszy przebieg `events`
    // zgłosiłby fałszywy alarm „zaległe” dla leadów, które batch właśnie odwiedził.
    let wynik: "ok" | "fehler" = "fehler";
    try {
      const r = await detect(lead as LeadRow & { token: string; mamamia_job_offer_id: number }, deps);
      batch.leads_processed += 1;
      batch.total_new_applications += r.new_applications;
      batch.total_new_interests += r.new_interests;
      batch.total_skipped_no_caregiver_data += r.skipped_no_caregiver_data;
      batch.total_bridge_errors += r.bridge_errors;
      batch.total_auto_rejected += r.auto_rejected;
      batch.total_accepted_detected += r.accepted_detected;
      batch.total_lead_jobs_synced += r.lead_jobs_synced;
      batch.total_jobs_scanned += r.jobs_scanned;
      batch.total_job_scan_errors += r.job_scan_errors;
      if (r.kompletny) wynik = "ok";
    } catch (e) {
      console.error(`detect lead ${lead.id} threw:`, (e as Error).message);
      batch.per_lead_errors += 1;
    } finally {
      if (lock && lockToken) await lock.detectRelease(lead.id, lockToken, wynik).catch(() => {});
    }
  }

  // ── Acceptance-Sync-Retry (Refactor 2026-07-22) ──
  const rr = await retryAcceptanceSyncs(deps);
  batch.acceptance_syncs_scanned = rr.scanned;
  batch.acceptance_syncs_completed = rr.completed;
  batch.acceptance_sync_errors = rr.errors;
  batch.acceptance_sync_alerts = rr.alerts;

  // ── Follow-up Discovery (Bug #25) ──
  const disc = await discoverFolgeEinsaetze(deps);
  batch.discovery_probed = disc.probed;
  batch.discovery_folge_einsatz = disc.folgeEinsatz;
  batch.discovery_errors = disc.errors;

  return new Response(JSON.stringify(batch), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

// ─── Follow-up Discovery (Bug #25) ─────────────────────────────────────────
// „Sprawdzamy czy nie został otwarty nowy job w Mamamii i stamtąd
// dziedziczymy stan" (Michał 2026-08-04). Leady POZA active-setem (status
// zamknięty LUB wygasły token), które mają Mamamia-Customer: jeden tani
// GET_CUSTOMER_JOB_OFFERS → jest job 'geplant' ⇒ mirror lead_jobs +
// leads.status='folge_einsatz' + audit-event. Discovery NIC nie mailuje —
// maile robi normalny scan-pfad, gdy lead (od następnego runa) jest w
// active-secie. Selbst-taktend: re-probe per Lead frühestens alle
// DISCOVERY_RECHECK_HOURS, höchstens DISCOVERY_BATCH_SIZE Leads pro Run —
// gleichmäßige Mamamia-API-Last (Rate-Limit ~60 req/min, gotcha #9).
const DISCOVERY_RECHECK_HOURS = 6;
const DISCOVERY_BATCH_SIZE = 50;

export async function discoverFolgeEinsaetze(
  deps: HandlerDeps,
): Promise<{ probed: number; folgeEinsatz: number; errors: number }> {
  const out = { probed: 0, folgeEinsatz: 0, errors: 0 };
  const supa = deps.supabase;
  if (!supa.fetchDiscoveryLeads || !supa.stampLeadJobsChecked || !supa.markLeadFolgeEinsatz || !supa.upsertLeadJobs) {
    return out; // Adapter ohne Discovery-Support (alte Test-Fakes) → no-op
  }

  let candidates: Array<LeadRow & { status?: string | null }>;
  try {
    candidates = await supa.fetchDiscoveryLeads(DISCOVERY_RECHECK_HOURS, DISCOVERY_BATCH_SIZE);
  } catch (e) {
    console.error("discovery scan failed:", (e as Error).message);
    out.errors += 1;
    return out;
  }
  if (candidates.length === 0) return out;

  const fetcher = deps.fetchFn ?? globalThis.fetch;
  let agencyToken: string;
  try {
    agencyToken = await getOrRefreshAgencyToken({
      authEndpoint: deps.secrets.mamamiaAuthEndpoint,
      email: deps.secrets.mamamiaAgencyEmail,
      password: deps.secrets.mamamiaAgencyPassword,
      fetchFn: fetcher,
    });
  } catch (e) {
    console.error("discovery agency login failed:", (e as Error).message);
    out.errors += 1;
    return out;
  }

  for (const lead of candidates) {
    try {
      if (!lead.mamamia_customer_id) continue;
      const r = await discoverLead(lead, deps, agencyToken);
      out.probed += 1;
      if (r.folgeEinsatz) out.folgeEinsatz += 1;
    } catch (e) {
      out.errors += 1;
      console.error(`[discovery] lead=${lead.id} probe failed:`, (e as Error).message);
      // Stempel trotzdem setzen? NEIN — ohne Stempel probiert der nächste Run
      // erneut (transienter Mamamia-Fehler soll den Lead nicht 6h blocken)…
      // aber ein PERMANENT kaputter Customer würde dann jeden Run belegen.
      // Kompromiss: Stempel setzen, Fehler bleibt geloggt (Re-Probe in 6h).
      try {
        await supa.stampLeadJobsChecked(lead.id);
      } catch { /* bereits geloggt */ }
    }
  }
  return out;
}

// Discovery für EINEN Lead (aus discoverFolgeEinsaetze herausgezogen, damit die
// Rotation des Listonosz dasselbe pro Besuch tun kann — docs/mm-events-plan.md §5).
// Spiegel lead_jobs IMMER aktualisieren; geplanter Job ⇒ folge_einsatz; Stempel.
export async function discoverLead(
  lead: LeadRow & { status?: string | null },
  deps: HandlerDeps,
  agencyTokenIn?: string,
): Promise<{ folgeEinsatz: boolean }> {
  const supa = deps.supabase;
  if (!lead.mamamia_customer_id || !supa.upsertLeadJobs || !supa.markLeadFolgeEinsatz || !supa.stampLeadJobsChecked) {
    return { folgeEinsatz: false };
  }
  const fetcher = deps.fetchFn ?? globalThis.fetch;
  const agencyToken = agencyTokenIn ?? await getOrRefreshAgencyToken({
    authEndpoint: deps.secrets.mamamiaAuthEndpoint,
    email: deps.secrets.mamamiaAgencyEmail,
    password: deps.secrets.mamamiaAgencyPassword,
    fetchFn: fetcher,
  });
  const jr = await mamamiaRequest<{ Customer: { job_offers?: RawJobOffer[] | null } | null }>({
    endpoint: deps.secrets.mamamiaEndpoint,
    token: agencyToken,
    query: GET_CUSTOMER_JOB_OFFERS,
    variables: { id: lead.mamamia_customer_id },
    fetchFn: fetcher,
  });
  const built = buildLeadJobRows(jr.Customer?.job_offers ?? [], todayISO());
  // Mirror IMMER aktualisieren (Admin-Card zeigt frische Job-Stände,
  // auch wenn kein geplanter dabei ist).
  await supa.upsertLeadJobs(lead.id, built.rows);
  const planned = built.rows.find((r) => r.status === "geplant");
  if (planned) {
    await supa.markLeadFolgeEinsatz(lead.id, planned.mamamia_job_offer_id);
    console.log(
      `[discovery] lead=${lead.id} (status=${lead.status ?? "?"}) → folge_einsatz (neuer geplanter Job ${planned.mamamia_job_offer_id})`,
    );
  }
  await supa.stampLeadJobsChecked(lead.id);
  return { folgeEinsatz: !!planned };
}

// ─── Anreise-Mail (Registry #119) ──────────────────────────────────────────
// Die Agentur trägt die Anreise der Pflegekraft in mamamia ein
// (final_confirmation.arrival). Dieser Modus ({ mode: "anreise" }, eigener
// Cron-Aufruf) findet vollständige Einträge an gebuchten Jobs und meldet sie
// der Bridge — die legt die Kundenmail in die Warteschlange (Muster
// reservierung_beendet, route.ts planeAnreise). Neuer Schlüssel (Datum,
// Uhrzeit, Verkehrsmittel) ⇒ neue Meldung ⇒ Mail „Geänderte Anreisedaten".
//
// ANREISE_MAILS (Supabase-Secret, wirkt ohne Redeploy):
//   aus  (Standard) — nichts an die Bridge, nur Log (ohne Personendaten, #68)
//   test — ganze Kette, die Mail geht aber ans Team (metadata.test)
//   live — an die Kunden
// test- und live-Stände zählen getrennt: der Wechsel test → live schickt
// jedem Kunden seine Mail, auch wenn das Team sie schon gesehen hat.
const ANREISE_FENSTER_TAGE = 30;
// ponytail: höchstens 60 Jobs je Lauf (Okt. 2026: 46) — wird es mehr, die
// weit in der Zukunft liegenden abschneiden (Sortierung ist schon aufsteigend).
const ANREISE_KANDIDATEN_LIMIT = 60;

export interface AnreiseResult {
  mode: "anreise";
  modus: "aus" | "test" | "live";
  kandidaten: number;
  gemeldet: number;
  bekannt: number;
  uebersprungen: number;
  fehler: number;
}

export async function meldeAnreisen(deps: HandlerDeps, jetzt: Date = new Date()): Promise<AnreiseResult> {
  const supa = deps.supabase;
  if (!supa.fetchAnreiseKandidaten || !supa.fetchAnreiseStand) {
    return { mode: "anreise", modus: anreiseModus(Deno.env.get("ANREISE_MAILS")), kandidaten: 0, gemeldet: 0, bekannt: 0, uebersprungen: 0, fehler: 0 };
  }
  let kandidaten: AnreiseKandidat[] = [];
  try {
    kandidaten = await supa.fetchAnreiseKandidaten(berlinDatumMinus(jetzt, ANREISE_FENSTER_TAGE), ANREISE_KANDIDATEN_LIMIT);
  } catch (err) {
    console.error(`[anreise] scan failed: ${err instanceof Error ? err.message : String(err)}`);
    return { mode: "anreise", modus: anreiseModus(Deno.env.get("ANREISE_MAILS")), kandidaten: 0, gemeldet: 0, bekannt: 0, uebersprungen: 0, fehler: 1 };
  }
  const { frisch: _frisch, ...out } = await meldeAnreisenFuer(deps, kandidaten, jetzt);
  return out;
}

// Anreise für eine gegebene Kandidatenliste — vom Cron „anreise“ (alle gebuchten Jobs)
// und vom Listonosz pro Lead (docs/mm-events-plan.md §5 pkt 3). `frisch` = Einträge,
// die noch keine 10 Minuten unverändert sind (später wiederkommen).
export async function meldeAnreisenFuer(
  deps: HandlerDeps,
  kandidaten: AnreiseKandidat[],
  jetzt: Date = new Date(),
): Promise<AnreiseResult & { frisch: number }> {
  const modus = anreiseModus(Deno.env.get("ANREISE_MAILS"));
  const out: AnreiseResult & { frisch: number } = { mode: "anreise", modus, kandidaten: 0, gemeldet: 0, bekannt: 0, uebersprungen: 0, fehler: 0, frisch: 0 };
  const supa = deps.supabase;
  if (!supa.fetchAnreiseStand) return out;
  const fetcher = deps.fetchFn ?? globalThis.fetch;

  try {
    out.kandidaten = kandidaten.length;
    if (kandidaten.length > 0) {
      // Letzter gemeldeter Schlüssel je (Job, Confirmation) in DIESEM Modus.
      // Zeilen kommen neueste zuerst → der erste Treffer gewinnt.
      const stand = new Map<string, string>();
      for (const r of await supa.fetchAnreiseStand([...new Set(kandidaten.map((k) => k.lead_id))])) {
        if (r.test !== (modus === "test") || !r.arrival_key) continue;
        const k = `${r.mamamia_job_offer_id}:${r.confirmation_id}`;
        if (!stand.has(k)) stand.set(k, r.arrival_key);
      }

      const agencyToken = await getOrRefreshAgencyToken({
        authEndpoint: deps.secrets.mamamiaAuthEndpoint,
        email: deps.secrets.mamamiaAgencyEmail,
        password: deps.secrets.mamamiaAgencyPassword,
        fetchFn: fetcher,
      });

      for (const k of kandidaten) {
        const job = k.mamamia_job_offer_id;
        try {
          const r = await mamamiaRequest<{ JobOffer: { final_confirmation?: ArrivalConfirmation | null } | null }>({
            endpoint: deps.secrets.mamamiaEndpoint,
            token: agencyToken,
            query: GET_JOB_OFFER_ARRIVAL,
            variables: { id: job },
            fetchFn: fetcher,
          });
          const fc = r.JobOffer?.final_confirmation ?? null;
          const e = anreiseAusConfirmation(job, fc, jetzt);
          if (modus === "aus") {
            const d = "daten" in e ? e.daten : null;
            console.log(
              `[anreise][aus] lead=${k.lead_id} job=${job} conf=${fc?.id ?? "-"} arrival=${fc?.arrival ? "set" : "null"} ` +
                (d
                  ? `datum=${d.anreise_datum} von=${d.anreise_von} bis=${d.anreise_bis ?? "-"} typ=${d.verkehrsmittel} ` +
                    `hinweis_zeichen=${d.hinweis?.length ?? 0} strasse=${d.einsatzort_strasse ? "ja" : "nein"} ` +
                    `bekannt=${stand.get(`${job}:${d.confirmation_id}`) === d.arrival_key ? "ja" : "nein"}`
                  : `grund=${"grund" in e ? e.grund : "-"}`),
            );
          }
          if ("grund" in e) {
            out.uebersprungen += 1;
            if (e.grund === "frisch") out.frisch += 1;
            // Häufige, erwartbare Gründe nicht loggen — nur die, bei denen
            // jemand in mamamia nachsehen sollte.
            if (modus !== "aus" && ["format", "datum_konflikt", "unvollstaendig", "keine_pflegekraft"].includes(e.grund)) {
              console.warn(`[anreise] lead=${k.lead_id} job=${job} conf=${fc?.id ?? "-"} grund=${e.grund}`);
            }
            continue;
          }
          if (stand.get(`${job}:${e.daten.confirmation_id}`) === e.daten.arrival_key) {
            out.bekannt += 1;
            continue;
          }
          if (modus === "aus") continue;
          if (await postAnreise(deps, k, fc!, e.daten, modus === "test")) out.gemeldet += 1;
          else out.fehler += 1;
        } catch (err) {
          out.fehler += 1;
          console.error(`[anreise] lead=${k.lead_id} job=${job} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  } catch (err) {
    out.fehler += 1;
    console.error(`[anreise] scan failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // pg_net speichert die Antwort nicht — diese Zeile ist der Beleg des Laufs.
  console.log(
    `[anreise] modus=${out.modus} kandidaten=${out.kandidaten} gemeldet=${out.gemeldet} ` +
      `bekannt=${out.bekannt} uebersprungen=${out.uebersprungen} fehler=${out.fehler}`,
  );
  return out;
}

// Meldung an die Bridge (Muster postAcceptanceAlarm). Pflegekraft-Name und
// Foto kommen wie bei allen Kundenmails aus buildCaregiverMetadata.
async function postAnreise(
  deps: HandlerDeps,
  k: AnreiseKandidat,
  fc: ArrivalConfirmation,
  d: AnreiseDaten,
  test: boolean,
): Promise<boolean> {
  const cg = fc.caregiver!;
  const node: CaregiverNode = {
    id: cg.id as number,
    first_name: cg.first_name ?? null,
    last_name: cg.last_name ?? null,
    year_of_birth: null,
    care_experience: null,
    germany_skill: null,
    hp_caregiver_id: null,
    hp_total_jobs: null,
    hp_total_days: null,
    hp_avg_mission_days: null,
    avatar_retouched_promo: cg.avatar_retouched_promo ?? null,
    avatar_retouched: cg.avatar_retouched ?? null,
    avatar: cg.avatar ?? null,
    about_de: null,
  };
  const metadata: Record<string, unknown> = {
    ...buildCaregiverMetadata(node.id, node),
    // Vor- + Nachname statt Kurzname (Michał 09.10.: nach der Buchung soll der
    // Kunde wissen, wer kommt). Die API maskiert last_name heute zum Initial
    // („H.") — sobald mamamia entmaskiert, steht hier der volle Name.
    caregiver_name: [cg.first_name, cg.last_name].map((x) => (x ?? "").trim()).filter(Boolean).join(" "),
    ...d,
    mamamia_job_offer_id: k.mamamia_job_offer_id,
    ...(test ? { test: true } : {}),
  };
  const fetcher = deps.fetchFn ?? globalThis.fetch;
  try {
    const res = await fetcher(`${deps.secrets.kostenrechnerUrl.replace(/\/$/, "")}/api/lead-event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: k.token, event: "caregiver_arrival_scheduled", notify: true, metadata }),
    });
    if (!res.ok) {
      console.error(`[anreise] bridge HTTP ${res.status} (lead=${k.lead_id}, job=${k.mamamia_job_offer_id})`);
      return false;
    }
    console.log(`[anreise] gemeldet lead=${k.lead_id} job=${k.mamamia_job_offer_id} conf=${d.confirmation_id}${test ? " (test)" : ""}`);
    return true;
  } catch (err) {
    console.error(`[anreise] bridge threw (lead=${k.lead_id}): ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

// ─── Absage-Mail (Registry #221) ───────────────────────────────────────────
// Springt eine gebuchte Pflegekraft vor der Anreise ab, wird der Job neu
// ausgeschrieben und der Kunde bekommt Mails mit neuen Pflegekräften — ohne zu
// wissen, warum. Dieser Schritt (Listonosz, je Lead, VOR den Bewerbungen)
// meldet der Bridge zweierlei (Registry #225): sofort die Absage (Mail ans Team,
// Kundenmail steht ab da als geplant im Admin) und nach 30 Minuten, ob sie rausgehen darf.
// Vor jeder Mail zu einer neuen Bewerbung oder einem Interesse schickt die Bridge
// sie von selbst zuerst; deshalb läuft dieser Schritt vor den Bewerbungen.
//
// ABSAGE_MAILS (Supabase-Secret, wirkt ohne Redeploy) ist nur noch Notschalter:
// ohne Wert live, test = alles ans Team, aus = nur Log. test und live zählen getrennt.

/** Mail ans Team (sofort) bzw. Info-Mail an den Kunden (nach der Frist). */
type AbsageEreignis = "caregiver_cancelled" | "caregiver_cancelled_customer_info";
type AbsageMeldung =
  & Pick<AbsageDaten, "confirmation_id" | "mamamia_job_offer_id" | "caregiver_id" | "caregiver_name">
  & Partial<AbsageDaten>
  & { ohne_mail?: AbsageErledigt };

/** Einschaltzeit: Absagen von davor werden nicht nachträglich gemeldet, das Team hat diese Kunden schon gesprochen. */
const ABSAGE_START = "2026-12-29T09:40:00.000Z";

/** So lange nach der geplanten Anreise wird eine Buchung noch geprüft. */
const ABSAGE_NACHLAUF_TAGE = 3;

export interface AbsageResult {
  modus: "aus" | "test" | "live";
  buchungen: number;
  gemeldet: number;
  fehler: number;
  /** Frühester Zeitpunkt, zu dem ein wartender Fall wieder geprüft werden soll. */
  wiederAbMs: number | null;
}

export async function meldeAbsagenFuer(
  deps: HandlerDeps,
  lead: { id: string; token: string; mamamia_customer_id: number },
  jetzt: Date = new Date(),
): Promise<AbsageResult> {
  const modus = absageModus(Deno.env.get("ABSAGE_MAILS"));
  const out: AbsageResult = { modus, buchungen: 0, gemeldet: 0, fehler: 0, wiederAbMs: null };
  const supa = deps.supabase;
  if (!supa.fetchAbsageBuchungen || !supa.fetchAbsageStand) return out;
  const fetcher = deps.fetchFn ?? globalThis.fetch;
  try {
    const buchungen = await supa.fetchAbsageBuchungen(lead.id, berlinDatumMinus(jetzt, ABSAGE_NACHLAUF_TAGE));
    out.buchungen = buchungen.length;
    if (buchungen.length === 0) return out;

    const agencyToken = await getOrRefreshAgencyToken({
      authEndpoint: deps.secrets.mamamiaAuthEndpoint,
      email: deps.secrets.mamamiaAgencyEmail,
      password: deps.secrets.mamamiaAgencyPassword,
      fetchFn: fetcher,
    });
    const r = await mamamiaRequest<{ Customer: { job_offers?: AbsageJob[] | null } | null }>({
      endpoint: deps.secrets.mamamiaEndpoint,
      token: agencyToken,
      query: GET_CUSTOMER_CANCELLATIONS,
      variables: { id: lead.mamamia_customer_id },
      fetchFn: fetcher,
    });
    const jobs = r.Customer?.job_offers ?? [];
    let gemeldet: Set<string> | null = null;
    const schonGemeldet = async (event: AbsageEreignis, confirmationId: number) => {
      gemeldet ??= new Set(
        (await supa.fetchAbsageStand!(lead.id))
          .filter((s) => s.test === (modus === "test") && s.confirmation_id !== null)
          .map((s) => `${s.event}:${s.confirmation_id}`),
      );
      return gemeldet.has(`${event}:${confirmationId}`);
    };
    const melde = async (event: AbsageEreignis, d: AbsageMeldung) => {
      if (await schonGemeldet(event, d.confirmation_id)) return true;
      const ok = await postAbsage(deps, lead, event, d, modus === "test");
      if (ok) out.gemeldet += 1;
      else out.fehler += 1;
      return ok;
    };
    for (const b of buchungen) {
      const e = absageAusJobs(jobs, b, jetzt, parseMamamiaTimestamp);
      if ("grund" in e) {
        // Der Normalfall (niemand hat abgesagt) bleibt still.
        if (e.grund !== "keine_absage") {
          console.log(`[absage] modus=${modus} lead=${lead.id} job=${b.mamamia_job_offer_id} grund=${e.grund}`);
        }
        // Das Team hat die Absage schon bekommen, inzwischen hat sie sich erledigt: geplante Kundenmail stoppen.
        if ("confirmation_id" in e && modus !== "aus" && await schonGemeldet("caregiver_cancelled", e.confirmation_id)) {
          const { mamamia_job_offer_id, caregiver_id, caregiver_name } = b;
          await melde("caregiver_cancelled_customer_info", {
            confirmation_id: e.confirmation_id, mamamia_job_offer_id, caregiver_id, caregiver_name, ohne_mail: e.grund,
          });
        }
        continue;
      }
      const { daten, kunde } = e;
      if (daten.abgesagt_am < ABSAGE_START) continue;
      const stand = "warten" in kunde ? kunde.warten : "jetzt";
      if (modus === "aus") {
        console.log(
          `[absage][aus] lead=${lead.id} job=${b.mamamia_job_offer_id} conf=${daten.confirmation_id} ` +
            `pflegekraft=${daten.pflegekraft_hat_abgesagt ? "ja" : "neutral"} kunde=${stand}`,
        );
        continue;
      }
      // Erst das Team, dann der Kunde: Scheitert die Team-Mail, geht auch noch nichts an den Kunden.
      if (!(await melde("caregiver_cancelled", daten))) continue;
      if ("warten" in kunde) {
        console.log(`[absage] modus=${modus} lead=${lead.id} job=${b.mamamia_job_offer_id} warten=${kunde.warten}`);
        out.wiederAbMs = Math.min(out.wiederAbMs ?? kunde.abMs, kunde.abMs);
        continue;
      }
      await melde("caregiver_cancelled_customer_info", daten);
    }
  } catch (err) {
    out.fehler += 1;
    console.error(`[absage] lead=${lead.id} failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  return out;
}

async function postAbsage(
  deps: HandlerDeps,
  lead: { id: string; token: string },
  event: AbsageEreignis,
  d: AbsageMeldung,
  test: boolean,
): Promise<boolean> {
  const fetcher = deps.fetchFn ?? globalThis.fetch;
  const res = await fetcher(`${deps.secrets.kostenrechnerUrl.replace(/\/$/, "")}/api/lead-event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: lead.token,
      event,
      notify: true,
      metadata: { ...d, ...(test ? { test: true } : {}) },
    }),
  });
  if (!res.ok) {
    console.error(`[absage] bridge HTTP ${res.status} (lead=${lead.id}, job=${d.mamamia_job_offer_id})`);
    return false;
  }
  console.log(`[absage] ${event} lead=${lead.id} job=${d.mamamia_job_offer_id} conf=${d.confirmation_id}${test ? " (test)" : ""}`);
  return true;
}

// ─── Acceptance-Sync-Retry ─────────────────────────────────────────────────
// Dopycha niedokończone sekwencje (UpdateCustomer→Confirm→PDF-Upload) przez
// wspólny moduł _shared/acceptanceSync — te same guardy co ścieżka
// synchroniczna (sync-acceptance Edge Fn). Skanuje ≤30 dni wstecz.
//
// Alarm-Policy (Michał 2026-07-21: "retry przez 5 minut i potem od razu
// alarm"): der Kunde darf NIE glauben, eine Buchung stehe, wenn Mamamia sie
// nicht bestätigt hat (z.B. Bewerbung von der Agentur zurückgezogen).
//   - Confirm fehlt NACH dem Retry dieses Laufs und Row älter als 5 Min —
//     oder Confirm-Fehler ist PERMANENT (deterministisch abgelehnt), dann
//     altersunabhängig ⇒ ALARM: Team-Mail über die Bridge (Event
//     acceptance_sync_alarm) + console.error + einmaliger Stempel
//     mamamia_sync_alerted_at. Gestempelt wird NUR, wenn die Bridge-Mail
//     durchging — sonst re-alarmiert der nächste Lauf (15 Min).
//   - Confirm ok, nur PDF-Upload offen ⇒ Archiv-Thema ohne Kundenrisiko:
//     Alarm erst nach 24h (gleicher Kanal).
// Ein Row, den der Retry dieses Laufs gerade REPARIERT hat, ist kein
// Alarmfall. Der T+0-Pfad (Bridge nach synchronem sync-acceptance)
// alarmiert bei permanent SOFORT selbst — der Cron ist der Garant dahinter.

const ACCEPTANCE_SYNC_MAX_AGE_DAYS = 30;
const ACCEPTANCE_CONFIRM_ALERT_AFTER_MS = 5 * 60 * 1000;
const ACCEPTANCE_PDF_ALERT_AFTER_MS = 24 * 60 * 60 * 1000;
// Registry #82: Mamamia zeigt unsere Confirmation NICHT am Job der Bewerbung
// (Upload-Bramka hat nachgelesen). Buchungs-Problem, kein Archiv-Problem —
// eigene, kurze Schwelle statt der 24 h von pdfOverdue. Länger als die
// Retry-Chain (15/30/60 s) plus ein Cron-Intervall, damit der normale Fall
// "Mamamia braucht ein paar Sekunden" nicht alarmiert.
const ACCEPTANCE_BOOKING_ALERT_AFTER_MS = 15 * 60 * 1000;

// Team-Alarm über die Bridge — sie besitzt den SMTP-Transport. Das Event
// acceptance_sync_alarm ist in route.ts team-mail-only (nicht in
// GET_PUBLIC_EVENT_TYPES, keine Kundenmail) → erreicht NIE den Kunden.
async function postAcceptanceAlarm(
  deps: HandlerDeps,
  row: PendingAcceptanceSync,
  info: {
    confirmed: boolean;
    pdf_uploaded: boolean;
    permanent: boolean;
    booking_not_visible?: "not_processed" | "foreign_confirmation" | null;
    ursache?: "vertragsdaten" | null;
    error: string | null;
    age_minutes: number | null;
  },
): Promise<boolean> {
  if (!row.lead_token) return false;
  const fetcher = deps.fetchFn ?? globalThis.fetch;
  try {
    const res = await fetcher(`${deps.secrets.kostenrechnerUrl.replace(/\/$/, "")}/api/lead-event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: row.lead_token,
        event: "acceptance_sync_alarm",
        metadata: {
          application_id: row.application_id,
          caregiver_id: row.caregiver_id,
          confirmed: info.confirmed,
          pdf_uploaded: info.pdf_uploaded,
          permanent: info.permanent,
          booking_not_visible: info.booking_not_visible ?? undefined,
          ursache: info.ursache ?? undefined,
          error: info.error,
          age_minutes: info.age_minutes,
          source: "cron",
        },
      }),
    });
    if (!res.ok) {
      console.error(
        `acceptance alarm bridge POST failed: HTTP ${res.status} (lead=${row.lead_id}, app=${row.application_id})`,
      );
      return false;
    }
    return true;
  } catch (e) {
    console.error("acceptance alarm bridge POST threw:", (e as Error).message);
    return false;
  }
}

export async function retryAcceptanceSyncs(
  deps: HandlerDeps,
  // Tryb `retry` Listonosza (docs/mm-events-plan.md §4): kolejność, wiek, termin, blokada.
  // Bez opts = dawne zachowanie batcha (wszystkie wiersze, bez blokady).
  opts?: RetryOpts,
): Promise<{ scanned: number; completed: number; errors: number; alerts: number }> {
  const out = { scanned: 0, completed: 0, errors: 0, alerts: 0 };
  const supa = deps.supabase;
  if (
    !supa.selectPendingAcceptanceSyncs || !supa.stampAcceptanceConfirmed ||
    !supa.stampAcceptancePdfUploaded
  ) {
    return out; // Adapter ohne Retry-Support (z.B. alte Test-Fakes) → no-op
  }

  let pending: PendingAcceptanceSync[];
  try {
    pending = await supa.selectPendingAcceptanceSyncs(ACCEPTANCE_SYNC_MAX_AGE_DAYS);
  } catch (e) {
    console.error("acceptance-sync scan failed:", (e as Error).message);
    out.errors += 1;
    return out;
  }

  if (opts) {
    const jetzt = Date.now();
    const alter = (r: PendingAcceptanceSync) => jetzt - Date.parse(r.accepted_at);
    pending = pending
      .filter((r) => {
        const a = alter(r);
        if (!Number.isFinite(a) || a < opts.minAgeMs) return false; // łańcuch sync-acceptance jeszcze działa
        // Wiersze starsze niż godzina i po alarmie: tylko co kwadrans (UpdateCustomer
        // nadpisuje ręczne poprawki w panelu — nie co 5 minut przez 30 dni).
        if ((a > opts.hotMaxAgeMs || r.mamamia_sync_alerted_at) && !opts.alleZeilen) return false;
        return true;
      })
      // Najpierw bez potwierdzenia w MM, w nich najnowsze — świeży akcept nie czeka za starymi.
      .sort((a, b) =>
        Number(!!a.mamamia_confirmed_at) - Number(!!b.mamamia_confirmed_at) ||
        Date.parse(b.accepted_at) - Date.parse(a.accepted_at)
      );
  }

  for (const row of pending) {
    if (opts && Date.now() > opts.deadline) break;
    let lockToken: string | null = null;
    if (opts?.lock) {
      lockToken = await opts.lock(row.lead_id).catch(() => null);
      if (!lockToken) continue; // lead właśnie przetwarzany — następny przebieg
    }
    try {
    out.scanned += 1;
    // Frischer Zustand NACH dem Retry dieses Laufs — Alarm nur auf das,
    // was danach noch offen ist (Row-Spalten sind der Stand vor dem Retry).
    let confirmedNow = !!row.mamamia_confirmed_at;
    let pdfNow = !!row.mamamia_pdf_uploaded_at;
    let permanentConfirmError = false;
    let bookingNotVisible: "not_processed" | "foreign_confirmation" | null = null;
    let ursache: "vertragsdaten" | null = null;
    let lastError: string | null = null;
    try {
      const result = await syncAcceptance({
        lead: {
          id: row.lead_id,
          token: row.lead_token,
          mamamia_customer_id: row.lead_mamamia_customer_id,
        },
        row,
        secrets: {
          mamamiaEndpoint: deps.secrets.mamamiaEndpoint,
          kostenrechnerUrl: deps.secrets.kostenrechnerUrl,
          supabaseUrl: deps.secrets.supabaseUrl,
          supabaseServiceKey: deps.secrets.supabaseServiceKey,
        },
        supabase: {
          stampConfirmed: supa.stampAcceptanceConfirmed.bind(supa),
          stampPdfUploaded: supa.stampAcceptancePdfUploaded.bind(supa),
          fetchAcceptanceJobOfferId: (l, a) => supa.fetchAcceptanceJobOfferId?.(l, a) ?? Promise.resolve(null),
        },
        getAgencyToken: () =>
          getOrRefreshAgencyToken({
            authEndpoint: deps.secrets.mamamiaAuthEndpoint,
            email: deps.secrets.mamamiaAgencyEmail,
            password: deps.secrets.mamamiaAgencyPassword,
            fetchFn: deps.fetchFn,
          }),
        fetchFn: deps.fetchFn,
        sleepFn: deps.sleepFn,
      });
      confirmedNow = result.confirmed;
      pdfNow = result.pdf_uploaded;
      permanentConfirmError = result.confirm_error?.permanent === true;
      bookingNotVisible = result.booking_not_visible ?? null;
      ursache = result.confirm_error?.ursache ?? null;
      lastError = result.confirm_error?.message ?? null;
      if (result.confirmed && result.pdf_uploaded) out.completed += 1;
    } catch (e) {
      console.error(
        `acceptance-sync retry failed (lead=${row.lead_id}, app=${row.application_id}):`,
        (e as Error).message,
      );
      lastError = (e as Error).message;
      out.errors += 1;
    }

    const ageMs = Date.now() - Date.parse(row.accepted_at);
    const confirmOverdue = !confirmedNow &&
      (permanentConfirmError ||
        (Number.isFinite(ageMs) && ageMs > ACCEPTANCE_CONFIRM_ALERT_AFTER_MS));
    // Buchung nicht sichtbar (Registry #82) VOR pdfOverdue prüfen: derselbe
    // Row erfüllt beides (confirm ok, PDF offen), aber die Ursachen sind
    // verschieden — hier hat Mamamia unsere Confirmation nicht am Job, das ist
    // Kundenrisiko und darf nicht 24 h unter "PDF fehlt" warten.
    const bookingOverdue = !!bookingNotVisible && !confirmOverdue &&
      Number.isFinite(ageMs) && ageMs > ACCEPTANCE_BOOKING_ALERT_AFTER_MS;
    const pdfOverdue = confirmedNow && !pdfNow && !bookingOverdue &&
      Number.isFinite(ageMs) && ageMs > ACCEPTANCE_PDF_ALERT_AFTER_MS;
    if (
      (confirmOverdue || bookingOverdue || pdfOverdue) && !row.mamamia_sync_alerted_at &&
      supa.stampAcceptanceSyncAlerted
    ) {
      const ageMin = Number.isFinite(ageMs) ? Math.round(ageMs / 60000) : null;
      const bookingMsg = `Buchung NICHT in Mamamia sichtbar (${bookingNotVisible}, ` +
        `confirmation=${row.mamamia_confirmation_id ?? "?"}, alter=${ageMin ?? "?"}min) — ` +
        `Kunde hat "Neue Buchung" erhalten`;
      console.error(
        `🚨 ACCEPTANCE-SYNC ALARM: lead=${row.lead_id} app=${row.application_id} ` +
          (confirmOverdue
            ? `Buchung OHNE Mamamia-Bestätigung (permanent=${permanentConfirmError}, ` +
              `alter=${ageMin ?? "?"}min, error=${lastError ?? "—"})`
            : bookingOverdue
            ? bookingMsg
            : "Vertrags-PDF fehlt seit >24h") +
          " — Team-Mail via Bridge + SA-Portal prüfen.",
      );
      const mailed = await postAcceptanceAlarm(deps, row, {
        confirmed: confirmedNow,
        pdf_uploaded: pdfNow,
        permanent: permanentConfirmError,
        booking_not_visible: bookingNotVisible,
        ursache,
        error: bookingOverdue ? bookingMsg : lastError,
        age_minutes: ageMin,
      });
      // Ohne lead_token ist die Mail für immer unmöglich → trotzdem stempeln,
      // damit der Lauf nicht endlos spammt (console.error bleibt der Kanal).
      if (mailed || !row.lead_token) {
        try {
          await supa.stampAcceptanceSyncAlerted(row.lead_id, row.application_id);
          out.alerts += 1;
        } catch (e) {
          console.error("stampAcceptanceSyncAlerted failed:", (e as Error).message);
        }
      }
    }
    } finally {
      if (lockToken && opts?.unlock) await opts.unlock(row.lead_id, lockToken).catch(() => {});
    }
  }

  return out;
}

// ─── Core detect logic (testable) ──────────────────────────────────────────

export async function detect(
  lead: LeadRow & { token: string; mamamia_job_offer_id: number },
  deps: HandlerDeps,
): Promise<DetectResult> {
  const { secrets, supabase, fetchFn } = deps;
  const fetcher = fetchFn ?? globalThis.fetch;

  // Agency token (cached, refreshed on demand)
  const agencyToken = await getOrRefreshAgencyToken({
    authEndpoint: secrets.mamamiaAuthEndpoint,
    email: secrets.mamamiaAgencyEmail,
    password: secrets.mamamiaAgencyPassword,
    fetchFn: fetcher,
  });

  // ── Build the scan set: all of the lead's jobs (geplant/gebucht), plus the
  // default job as a guaranteed fallback. The Customer.job_offers fetch happens
  // ONCE here; its rows are reused for the lead_jobs sync at the end (no
  // double-fetch). Single-job leads — or any Customer-fetch failure — degrade to
  // scanning only the default job, identical to the pre-multi-job behavior.
  let jobRows: LeadJobUpsertRow[] = [];
  // Raw job_offers (inkl. final_confirmation) für den Annahme-Detektor unten.
  let rawOffers: RawJobOffer[] = [];
  const scanJobIds = new Set<number>([lead.mamamia_job_offer_id]);
  // Live-Status je Job aus Mamamia (geplant/gebucht/…). Fetch-Fehler ⇒ Map
  // bleibt leer ⇒ notify degradiert exakt aufs heutige Verhalten.
  const liveStatusByJob = new Map<number, string>();
  let jobOffersDegraded = false;
  if (lead.mamamia_customer_id) {
    try {
      const jr = await mamamiaRequest<{ Customer: { job_offers?: RawJobOffer[] | null } | null }>({
        endpoint: secrets.mamamiaEndpoint,
        token: agencyToken,
        query: GET_CUSTOMER_JOB_OFFERS,
        variables: { id: lead.mamamia_customer_id },
        fetchFn: fetcher,
      });
      rawOffers = jr.Customer?.job_offers ?? [];
      const built = buildLeadJobRows(rawOffers, todayISO());
      jobRows = built.rows;
      for (const s of built.skipped) {
        console.warn(`[detect][leadJobs] lead=${lead.id} jo=${s.id} unmapped status=${s.raw} — skipped`);
      }
      for (const r of jobRows) {
        // Only scan jobs that can still receive applications worth mailing.
        // abgeschlossen (departure past) is excluded; storniert/unmapped were
        // already dropped by buildLeadJobRows.
        if (r.status === "geplant" || r.status === "gebucht") scanJobIds.add(r.mamamia_job_offer_id);
        // Live-Status pro Job — Grundlage der notify-Entscheidung (Bug #25:
        // geplante Follow-up-Jobs mailen IMMER, auch die erste Bewerbung).
        liveStatusByJob.set(r.mamamia_job_offer_id, r.status);
      }
      // Standard-Job fehlt in der (erfolgreich geladenen) Jobliste des Kunden ⇒ in Mamamia gelöscht.
      // Mamamia antwortet auf JEDE Abfrage eines gelöschten Jobs mit „Internal server error“ — der Scan
      // schlüge bei jedem Besuch fehl und der Lead stünde dauerhaft auf „fehler“ (prod 01.12.: Kunde 9821,
      // Job 33206, Monate lang). Fehlt die Liste (Fehler oben) oder ist sie leer, bleibt es beim Scan wie
      // bisher — eine leere Liste könnte auch eine Lücke auf Mamamias Seite sein.
      if (rawOffers.length > 0 && !rawOffers.some((o) => o.id === lead.mamamia_job_offer_id)) {
        scanJobIds.delete(lead.mamamia_job_offer_id);
        console.warn(`[detect] lead=${lead.id} job=${lead.mamamia_job_offer_id} nicht mehr in Mamamia (Kunde ${lead.mamamia_customer_id}) — übersprungen`);
      }
    } catch (e) {
      console.warn(`[detect][leadJobs] lead=${lead.id} job_offers fetch failed: ${e instanceof Error ? e.message : String(e)}`);
      // degrade to scanning the default job only (already in scanJobIds)
      jobOffersDegraded = true;
    }
  }

  // ── Past events (lead-scoped) → per-(job, caregiver) dedup sets + per-job
  // history flags. Legacy events with NULL job map onto the lead's default job,
  // so default-job dedup is preserved while non-default jobs (no prior events)
  // start fresh. pastEvents failure fails the lead (caught by handleBatch);
  // statusEvents failure only disables auto-reject (best-effort, as before).
  const pastEvents = await supabase.fetchPastEvents(lead.id);
  let statusEvents: AppStatusEventRow[] = [];
  try {
    statusEvents = await supabase.fetchAppStatusEvents(lead.id);
  } catch (e) {
    console.error(`auto-reject: fetchAppStatusEvents failed (lead ${lead.id}):`, e instanceof Error ? e.message : String(e));
  }

  const jk = (job: number, cg: number) => `${job}:${cg}`;
  const seenApps = new Set<string>();
  const seenInterests = new Set<string>();
  // Annahme-Dedupe: pro (Job, Caregiver) — NICHT mehr lead-weit (Bug #25:
  // Folge-Einsätze buchen oft DIESELBE Pflegekraft erneut; lead-weites Set
  // hätte den Annahme-Detektor für jede weitere Buchung stumm geschaltet).
  // Legacy-Events ohne mamamia_job_offer_id mappen auf den Default-Job —
  // alte Buchungen blocken also weiterhin nur den ursprünglichen Job.
  const acceptedJk = new Set<string>();
  const jobsWithHistory = new Set<number>();
  // Bewerbungs-Dedupe: pro APPLICATION (Registry #35). `seenApps` (Paar
  // Job:Pflegekraft) bleibt daneben bestehen — aber nur noch als Marker
  // "für dieses Paar existiert Historie OHNE application_id", also für
  // Zeilen von vor der Umstellung. Erklärung der Auswertung: `freshApps`.
  const seenAppIds = new Set<number>();
  const pairsWithAppId = new Set<string>();
  for (const e of pastEvents) {
    if (e.caregiver_id == null) continue;
    const job = e.mamamia_job_offer_id ?? lead.mamamia_job_offer_id;
    jobsWithHistory.add(job);
    if (e.event_type === "application_received") seenApps.add(jk(job, e.caregiver_id));
    else if (e.event_type === "caregiver_interest_shown") seenInterests.add(jk(job, e.caregiver_id));
    else if (e.event_type === "application_accepted_internal") acceptedJk.add(jk(job, e.caregiver_id));
    if (e.event_type === "application_received" && e.application_id != null) {
      seenAppIds.add(e.application_id);
      pairsWithAppId.add(jk(job, e.caregiver_id));
    }
  }

  const counts = {
    new_applications: 0,
    new_interests: 0,
    skipped_no_caregiver_data: 0,
    bridge_errors: 0,
    auto_rejected: 0,
    accepted_detected: 0,
    jobs_scanned: 0,
    job_scan_errors: 0,
    reminders_cancelled: 0,
    cap_deferred: 0,
    annahme_errors: 0,
  };
  // Aktive Engagements (lead-weit, ueber alle gescannten Jobs) fuer den
  // Orphan-Cancel-Sweep: nur wer hier drinsteht, darf weiter Reminder
  // bekommen.
  const activeCg = { apps: new Set<number>(), interests: new Set<number>() };

  // Multi-Job (Phase 2A): mirror lead_jobs — BEWUSST VOR der Scan-Schleife
  // (Bug #25): die Bridge mappt mamamia_job_offer_id → lead_jobs.id für den
  // &job=-Deeplink in Kundenmails; der Wiersz muss also existieren, BEVOR der
  // erste Mail-POST dieses Jobs rausgeht. Best-effort; the on-demand sync in
  // mamamia-proxy/listLeadJobs is a top-up.
  let lead_jobs_synced = 0;
  if (supabase.upsertLeadJobs && jobRows.length > 0) {
    try {
      await enrichBewerbungen(jobRows, async (jobOfferId) => {
        const c = await mamamiaRequest<{ JobOfferApplicationsWithPagination?: { total?: number | null } | null }>({
          endpoint: secrets.mamamiaEndpoint,
          token: agencyToken,
          query: GET_JOB_OFFER_APPLICATION_COUNT,
          variables: { job_offer_id: jobOfferId },
          fetchFn: fetcher,
        });
        return c.JobOfferApplicationsWithPagination?.total ?? null;
      });
      await supabase.upsertLeadJobs(lead.id, jobRows);
      lead_jobs_synced = jobRows.length;
    } catch (e) {
      console.warn(`[detect][leadJobs] lead=${lead.id} upsert failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // ── Scan each job. Per-job try/catch isolates one failing job from the rest.
  for (const jobOfferId of scanJobIds) {
    try {
      await detectForJob(lead, jobOfferId, agencyToken, deps, fetcher, {
        seenApps,
        seenAppIds,
        pairsWithAppId,
        seenInterests,
        // Notify-Regel (Bug #25, Fall 9239):
        //   - DEFAULT-Job: immer (heutiges Verhalten — erste Bewerbung mailt).
        //   - Job mit Event-Historie: immer (auch geseedete Events zählen).
        //   - Job LIVE 'geplant': IMMER — ein geplanter Folge-Einsatz ist
        //     aktive Rekrutierung, seine erste Bewerbung MUSS mailen. Vorher
        //     wurde genau sie still geseedet (Kundin erfuhr nichts).
        //   Silent-Seed bleibt nur für den ersten Scan eines 'gebucht'-Jobs
        //   (Legacy-Eintritt in den Mirror — Altbestand nicht nachspammen).
        notify: jobsWithHistory.has(jobOfferId)
          || jobOfferId === lead.mamamia_job_offer_id
          || liveStatusByJob.get(jobOfferId) === "geplant",
        statusEvents,
        counts,
        activeCg,
        jk,
      });
      counts.jobs_scanned += 1;
    } catch (e) {
      console.error(`[detect] lead=${lead.id} job=${jobOfferId} scan failed: ${e instanceof Error ? e.message : String(e)}`);
      counts.job_scan_errors += 1;
    }
  }

  // ── Annahme-Detektor: Agentur akzeptiert eine Bewerbung im SA-Portal →
  // mamamia setzt final_confirmation am Job. Frische Confirmations werden als
  // application_accepted_internal an die Bridge gemeldet — dieselbe Kette wie
  // eine Portal-Annahme (Mail C + Team-Buchungsmail baut route.ts komplett).
  // Guards:
  //   1. Dedupe per (Job, Caregiver) über acceptedJk (Portal-Annahme ODER
  //      früherer Detektor-Lauf → nie doppelt feuern; Folge-Buchung derselben
  //      Pflegekraft auf NEUEM Job feuert wieder — Bug #25).
  //   2. Buchung älter als ACCEPTED_MAX_AGE_MS (oder ohne Zeitstempel) →
  //      Altbestand, beim ersten Scan KEINE Mails auslösen. Anker ist
  //      final_confirmation.created_at (= Buchungsmoment; live-verifiziert
  //      2026-08-05 auf beta UND prod). final_confirmed_at ist auf beiden
  //      Tenants IMMER null (Panel-Buchung wie Portal-Akzept) — deshalb hat
  //      der Detektor seit #379 nie gefeuert (Bug #26); es bleibt nur als
  //      Fallback, falls mamamia das Feld je zu stempeln beginnt.
  //   3. Job ohne Event-Historie (silent-seed, notify=false) → Event GAR NICHT
  //      feuern: application_accepted_internal ist in route.ts lead-weit
  //      deduped, ein seeded Event würde spätere echte Buchungsmails blocken.
  // Fail-soft: Fehler pro Job loggen, Scan nie brechen.
  for (const jo of rawOffers) {
    try {
      if (typeof jo.id !== "number" || !scanJobIds.has(jo.id)) continue;
      const fc = jo.final_confirmation;
      if (!fc) continue;
      const notify = jobsWithHistory.has(jo.id) || jo.id === lead.mamamia_job_offer_id;
      if (!notify) continue; // Guard 3 — Verhalten von application_received gespiegelt, nur ohne Seed-Event
      const cg = fc.caregiver ?? null;
      const cgId = typeof cg?.id === "number" ? cg.id : null;
      if (cgId == null) continue; // ohne caregiver_id kein Dedupe möglich → nicht feuern
      if (acceptedJk.has(jk(jo.id, cgId))) continue; // Guard 1 — per (Job, Caregiver), Bug #25
      const confirmedMs = parseMamamiaTimestamp(fc.created_at ?? fc.final_confirmed_at);
      if (confirmedMs == null || Date.now() - confirmedMs > ACCEPTED_MAX_AGE_MS) continue; // Guard 2
      const caregiverNode: CaregiverNode = {
        id: cgId,
        first_name: cg?.first_name ?? null,
        last_name: cg?.last_name ?? null,
        year_of_birth: null,
        care_experience: null,
        germany_skill: null,
        hp_caregiver_id: null,
        hp_total_jobs: null,
        hp_total_days: null,
        hp_avg_mission_days: null,
        avatar_retouched: null,
        about_de: null,
      };
      const ok = await fireBridgeEvent(
        "application_accepted_internal",
        lead.token,
        cgId,
        caregiverNode,
        jo.id,
        true,
        secrets.kostenrechnerUrl,
        counts,
        fetcher,
        // Konditionen des Jobs, sofern vorhanden (salary_offered wird in
        // GET_CUSTOMER_JOB_OFFERS bewusst NICHT selektiert — ungetestetes
        // Feld, Lehre vom 11.07.).
        {
          salary: null,
          arrival_at: jo.arrival_at ?? null,
          departure_at: jo.departure_at ?? null,
          arrival_fee: null,
          departure_fee: null,
        },
      );
      if (ok) {
        counts.accepted_detected += 1;
        acceptedJk.add(jk(jo.id, cgId)); // Guard gegen Doppel-Confirmations im selben Sweep
      }
    } catch (e) {
      console.error(`[detect][accepted] lead=${lead.id} jo=${jo.id} failed: ${e instanceof Error ? e.message : String(e)}`);
      counts.annahme_errors += 1;
    }
  }

  // Fotos der Erinnerungen: holt der Versand selbst frisch (send-scheduled-emails/bewerbungStand.ts,
  // Registry #205) — hier wird nichts mehr in scheduled_emails nachgetragen.

  // Reminder-Stopp fuer abgelehnte/verschwundene Bewerbungen — NUR wenn alle
  // Jobs fehlerfrei gescannt wurden: ein API-Schluckauf (leere App-Liste)
  // darf nicht faelschlich alle Reminder canceln.
  if (supabase.cancelOrphanedReminders && counts.job_scan_errors === 0 && counts.jobs_scanned > 0) {
    try {
      counts.reminders_cancelled += await supabase.cancelOrphanedReminders(lead.id, activeCg);
    } catch (e) {
      console.error(`cancelOrphanedReminders failed (lead ${lead.id}):`, e instanceof Error ? e.message : String(e));
    }
  }

  const { annahme_errors, ...rest } = counts;
  const kompletny = !jobOffersDegraded && counts.job_scan_errors === 0 &&
    counts.bridge_errors === 0 && annahme_errors === 0;
  return { lead_id: lead.id, ...rest, lead_jobs_synced, kompletny };
}

// ─── Annahme-Detektor: Konstanten + Zeitstempel-Parser ─────────────────────
// final_confirmed_at älter als 7 Tage = Altbestand: beim allerersten Scan
// eines Leads/Jobs dürfen historische Buchungen KEINE Mail-Kette auslösen.
const ACCEPTED_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// Mamamia liefert Timestamps teils als "YYYY-MM-DD HH:MM:SS" (kein ISO-T).
// Date.parse versteht das in V8, der Ersatz mit "T" ist der Fallback.
export function parseMamamiaTimestamp(raw: string | null | undefined): number | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  let ms = Date.parse(t);
  if (!Number.isFinite(ms)) ms = Date.parse(t.replace(" ", "T"));
  return Number.isFinite(ms) ? ms : null;
}

// Scan ONE of the lead's jobs: fetch its applications + interests, fire bridge
// events for new ones (per-(job,caregiver) dedup via the shared seen-sets), and
// run the 72h auto-reject for that job. On the FIRST scan of a job with no event
// history, events are SEEDED silently (notify=false) so the customer isn't
// burst-mailed about pre-existing applications.
async function detectForJob(
  lead: LeadRow & { token: string; mamamia_job_offer_id: number },
  jobOfferId: number,
  agencyToken: string,
  deps: HandlerDeps,
  fetcher: typeof fetch,
  ctx: {
    seenApps: Set<string>;
    seenAppIds: Set<number>;
    pairsWithAppId: Set<string>;
    seenInterests: Set<string>;
    notify: boolean;
    statusEvents: AppStatusEventRow[];
    counts: {
      new_applications: number;
      new_interests: number;
      skipped_no_caregiver_data: number;
      bridge_errors: number;
      auto_rejected: number;
      reminders_cancelled?: number;
      cap_deferred: number;
    };
    activeCg: { apps: Set<number>; interests: Set<number> };
    jk: (job: number, cg: number) => string;
  },
): Promise<void> {
  const { secrets } = deps;
  const { seenApps, seenAppIds, pairsWithAppId, seenInterests, notify, statusEvents, counts, activeCg, jk } = ctx;

  const [appsRes, interestsRes] = await Promise.all([
    mamamiaRequest<ListApplicationsResponse>({
      endpoint: secrets.mamamiaEndpoint,
      token: agencyToken,
      query: LIST_APPLICATIONS,
      variables: { job_offer_id: jobOfferId, limit: 100, page: 1 },
      fetchFn: fetcher,
    }),
    mamamiaRequest<ListInterestsResponse>({
      endpoint: secrets.mamamiaEndpoint,
      token: agencyToken,
      query: LIST_INTERESTS_FOR_OFFER,
      variables: { id: jobOfferId },
      fetchFn: fetcher,
    }),
  ]);
  const apps = appsRes.JobOfferApplicationsWithPagination?.data ?? [];
  const interests = interestsRes.JobOffer?.interests ?? [];

  // Mail-Burst-Cap (Bug #25): pro Job & Run maximal NOTIFY_CAP_PER_JOB_RUN
  // Kunden-Mails — schützt vor Fluten, wenn ein Job mit vielen aufgelaufenen
  // Bewerbungen in den Scan kommt (Discovery reaktivierter Leads, manueller
  // handleSingle, Cron-Downtime). Bewerbungen zuerst (höchste application.id
  // = neueste), Interests teilen sich das Budget. Bei notify=true werden
  // Überzählige in diesem Run GAR NICHT gepostet (kein Event ⇒ kein Dedup)
  // und tropfen in den Folge-Runs nach — nichts wird dauerhaft verschluckt.
  // Bei notify=false (Silent-Seed eines gebucht-Jobs) greift kein Cap:
  // Seeds sind mail-los und sollen die Historie VOLLSTÄNDIG registrieren.
  let notifyBudget = NOTIFY_CAP_PER_JOB_RUN;

  // Dedupe-Schlüssel ist die APPLICATION, nicht das Paar (Job, Pflegekraft)
  // (Registry #35). Vorher galt: eine Pflegekraft, die auf denselben Job schon
  // einmal beworben war, konnte NIE wieder eine Mail auslösen — die zweite
  // Einstellung derselben Pflegekraft (neue Bewerbung, typischerweise mit
  // anderem Satz und anderen Terminen) war für den Kunden unsichtbar.
  //
  // Drei Fälle, in dieser Reihenfolge:
  //   a) id ist bekannt          → still (Idempotenz des 15-Minuten-Scans;
  //                                DAS ist der eigentliche Zweck des Dedupe)
  //   b) Paar hat NUR Historie ohne application_id UND die Bewerbung ist selbst
  //      älter als die Umstellung (id <= PRE_SWITCH_MAX_APP_ID) → "dieselbe oder
  //      neu?" ist nicht entscheidbar. Deshalb EINMAL still registrieren (seed,
  //      keine Mail) statt zu raten; ab dann greift (a)/(c) exakt.
  //   c) alles andere            → neue Bewerbung ⇒ Mail (auch bei derselben
  //                                Pflegekraft auf demselben Job)
  const seedOnly = new Set<number>();
  const freshApps = apps
    .filter((a) => {
      if (a.caregiver_id == null) return false;
      if (a.id != null && seenAppIds.has(a.id)) return false; // (a)
      const pair = jk(jobOfferId, a.caregiver_id);
      if (
        seenApps.has(pair) && !pairsWithAppId.has(pair) &&
        a.id != null && a.id <= PRE_SWITCH_MAX_APP_ID
      ) {
        seedOnly.add(a.id); // (b)
      }
      return true; // (c)
    })
    .sort((a, b) => (b.id ?? 0) - (a.id ?? 0));

  for (const app of freshApps) {
    // Seed-Zeilen (Fall b) verbrauchen kein Notify-Budget und mailen nicht.
    const notifyThis = notify && !(app.id != null && seedOnly.has(app.id));
    if (notifyThis && notifyBudget <= 0) {
      console.warn(
        `[detect][cap] lead=${lead.id} job=${jobOfferId}: Notify-Budget (${NOTIFY_CAP_PER_JOB_RUN}) erschöpft — Bewerbung cg=${app.caregiver_id} wartet auf den nächsten Run`,
      );
      counts.cap_deferred += 1;
      continue; // kein Event ⇒ nächster Run holt sie mit frischem Budget nach
    }
    const ok = await fireBridgeEvent(
      "application_received",
      lead.token,
      app.caregiver_id as number,
      app.caregiver,
      jobOfferId,
      notifyThis,
      secrets.kostenrechnerUrl,
      counts,
      fetcher,
      {
        id: app.id,
        salary: app.salary,
        arrival_at: app.arrival_at,
        departure_at: app.departure_at,
        arrival_fee: app.arrival_fee,
        departure_fee: app.departure_fee,
      },
    );
    // Budget erst nach erfolgreicher Meldung: eine gescheiterte (Bridge-Fehler,
    // fehlende Pflegekraft-Daten) verbraucht keinen Platz.
    if (ok && notifyThis) notifyBudget -= 1;
    if (ok) {
      counts.new_applications += 1;
      const pair = jk(jobOfferId, app.caregiver_id as number);
      seenApps.add(pair); // guard against dup apps in one sweep
      // Ab jetzt trägt dieses Paar eine application_id — die Legacy-Regel (b)
      // greift nicht mehr, die nächste ANDERE Bewerbung derselben Pflegekraft
      // mailt also.
      if (app.id != null) {
        seenAppIds.add(app.id);
        pairsWithAppId.add(pair);
      }
    }
  }

  for (const interest of interests) {
    if (interest.rejected_at) continue;
    if (interest.caregiver_id == null) continue;
    if (seenInterests.has(jk(jobOfferId, interest.caregiver_id))) continue;
    // Per-job interest→application suppression: if the customer was already
    // pinged about this caregiver AS AN APPLICATION on THIS job, skip the
    // weaker interest signal.
    if (seenApps.has(jk(jobOfferId, interest.caregiver_id))) continue;
    if (notify && notifyBudget <= 0) {
      console.warn(
        `[detect][cap] lead=${lead.id} job=${jobOfferId}: Notify-Budget erschöpft — Interest cg=${interest.caregiver_id} wartet auf den nächsten Run`,
      );
      counts.cap_deferred += 1;
      continue;
    }
    const ok = await fireBridgeEvent(
      "caregiver_interest_shown",
      lead.token,
      interest.caregiver_id,
      interest.caregiver,
      jobOfferId,
      notify,
      secrets.kostenrechnerUrl,
      counts,
      fetcher,
    );
    if (ok && notify) notifyBudget -= 1;
    if (ok) {
      counts.new_interests += 1;
      seenInterests.add(jk(jobOfferId, interest.caregiver_id));
    }
  }

  for (const a of apps) {
    // Aktiv = vorhanden und nicht abgelehnt. Panel-/SA-Ablehnungen LOESCHEN
    // die Application (siehe Dashboard-Feed-Fix 2026-07-11) — die fehlt hier
    // dann einfach und faellt aus dem Set.
    if (a.caregiver_id != null && !a.rejected_at) activeCg.apps.add(a.caregiver_id);
  }
  for (const i of interests) {
    if (i.caregiver_id != null && !i.rejected_at) activeCg.interests.add(i.caregiver_id);
  }

  // 72h auto-reject for THIS job's stale applications.
  counts.auto_rejected += await autoRejectStaleApplications(lead, jobOfferId, apps, statusEvents, agencyToken, deps, fetcher, jk);
}

// ─── 72h Auto-Reject ───────────────────────────────────────────────────────
// Lehnt Bewerbungen automatisch ab, auf die der Kunde 72h nach der
// Bewerbungs-Mail (application_received) nicht reagiert hat. Die 70h-
// "Letzte Chance"-Mail (send-scheduled-emails) warnt ~2h vorher.
//
// Sicherheits-Guards:
//   1. Nur Bewerbungen mit bestätigtem application_received-Event ablehnen
//      (kein created_at ⇒ kein Reject) — wir lehnen nie etwas ab, worüber
//      der Kunde nie informiert wurde.
//   2. Nie ablehnen, wenn der Kunde auf DIESE Bewerbung bereits reagiert
//      hat (application_accepted_internal ODER application_rejected).
//   3. Erst ab Alter ≥ AUTO_REJECT_AFTER_HOURS.
//
// Je Bewerbung (Registry #136, 16.10.2026): Anker = frühester echter Eingang mit
// DERSELBEN application_id; Reaktion = gleiche application_id, oder vom Paar
// (Job, Pflegekraft) und NACH diesem Eingang (Annahmen des Annahme-Detektors
// tragen nur den Job). Vorher galt beides je Paar: eine nach einer Absage neu
// eingestellte Bewerbung derselben Kraft erbte den Eingang der alten — und wurde
// bis zu 72 h zu früh abgesagt, wenn die Absage (Portal, ohne Job im Ereignis)
// auf den Standard-Job fiel (Kundin 52dc3e9d, App 14746: Eingang 15.10. 09:18,
// Anker 14.10. 14:17). Bewerbungen ohne eigenen Eingang mit application_id
// (vor Registry #35) rechnen mit den Eingängen des Paars OHNE application_id und
// jeder Reaktion des Paars — wie bisher; hat das Paar nur Eingänge ANDERER
// Bewerbungen, gibt es keinen Anker (Guard 1: nie absagen, worüber der Kunde
// nicht informiert wurde). Bewerbungen mit Eingang vor `JE_BEWERBUNG_AB` behalten
// die alte Regel je Paar (Übergang ohne Absage-Welle).
//
// SCHARF per Default (Default-Live). Kill-Switch: Edge-Function-Secret
// AUTO_REJECT_ENABLED="false"|"0" → zurück in den Dry-Run (loggt nur
// "would reject", schreibt NICHTS). Alternativ AUTO_REJECT_DEFAULT_LIVE
// hier auf false + Deploy. Explizites Env überschreibt den Default in
// beide Richtungen.
const AUTO_REJECT_AFTER_HOURS = 72;

// Mail-Burst-Cap (Bug #25): maximale Kunden-Notifications pro Job & Run.
// Schützt reaktivierte Leads (Discovery/handleSingle/Cron-Downtime) vor
// einer Flut aufgelaufener Bewerbungen. Überzählige werden in DIESEM Run
// GAR NICHT gepostet (kein Event ⇒ kein Dedup-Eintrag) und tropfen in den
// Folge-Runs nach — 3 pro 15 Minuten, bis alles gemailt ist. Nichts wird
// dauerhaft verschluckt (Fall 9239).
const NOTIFY_CAP_PER_JOB_RUN = 3;

// Höchste application_id, die es zum Umstellungszeitpunkt auf application_id-
// Dedupe gab (Registry #35, prod 17.08.2026, live aus den Scan-Logs abgelesen).
// Mamamias application_id ist auto-increment, also gilt: alles DARÜBER ist nach
// der Umstellung entstanden und damit zweifelsfrei eine NEUE Bewerbung — die
// muss mailen, auch wenn das Paar (Job, Pflegekraft) nur id-lose Alt-Historie
// hat. Ohne diese Grenze hätte jedes Alt-Paar genau eine echte, neue Bewerbung
// still verschluckt (aufgefallen an app11664/Robert S., 2450 €).
// Die Konstante ist ein historischer Stempel und muss NICHT gepflegt werden:
// jede neue Bewerbung stempelt ihre id ins Event, damit läuft Fall (b) aus.
const PRE_SWITCH_MAX_APP_ID = 11652;

// Übergang für Registry #136 (Anker und Reaktion je Bewerbung): Die neue Regel gilt
// für Bewerbungen mit eigenem Eingang ab diesem Zeitpunkt (Tag der Änderung − 72 h,
// also jede Reservierung, die beim Umstellen noch lief). Ältere behalten die Regel je
// Paar — sonst sagte der erste Lauf nach dem Deploy auf einen Schlag Bewerbungen aus
// dem September ab, die bisher eine frühere Reaktion auf dasselbe Paar schützte (PROD
// 16.10.: 10 solche Bewerbungen, 4 davon bei Leads im Scan). Spiegel:
// `JE_BEWERBUNG_AB` in src/lib/reservierung.ts (Test vergleicht beide).
export const JE_BEWERBUNG_AB = "2026-10-13T00:00:00Z";
const JE_BEWERBUNG_AB_MS = Date.parse(JE_BEWERBUNG_AB);
const AUTO_REJECT_MESSAGE =
  "Automatische Absage — keine Rückmeldung des Kunden innerhalb 72 Stunden.";
const AUTO_REJECT_DEFAULT_LIVE = true;

function autoRejectIsLive(): boolean {
  const v = (Deno.env.get("AUTO_REJECT_ENABLED") ?? "").trim().toLowerCase();
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  return AUTO_REJECT_DEFAULT_LIVE;
}

async function autoRejectStaleApplications(
  lead: LeadRow & { token: string; mamamia_job_offer_id: number },
  jobOfferId: number,
  apps: ApplicationNode[],
  statusEvents: AppStatusEventRow[],
  agencyToken: string,
  deps: HandlerDeps,
  fetcher: typeof fetch,
  jk: (job: number, cg: number) => string,
): Promise<number> {
  const { secrets } = deps;
  /* Vermittler-Lead: die 72-Stunden-Uhr misst, ob DER KUNDE im Portal
     reagiert hat. Fuer diesen Lead gibt es kein Portal — der Partner
     bekommt die Kraefte per Mail und antwortet Marta. Ein automatisches
     Ablehnen wuerde also eine Bewerbung wegwerfen, auf die niemand
     reagieren KONNTE, waehrend die Vermittlung gerade laeuft. */
  if (lead.vermittler) return 0;
  const live = autoRejectIsLive();

  // Age anchors + reactions (Registry #136: per application, legacy per pair).
  // Legacy NULL-job events map onto the lead's default job. SEEDED
  // application_received events (silent first-scan, never mailed) are NOT
  // anchors — guard 1: never auto-reject what the customer was never told about.
  const receivedAtApp = new Map<number, number>(); // application_id → ms
  const receivedAtPairLegacy = new Map<string, number>(); // `${job}:${cg}` → ms (Eingänge ohne application_id)
  const receivedAtPair = new Map<string, number>(); // `${job}:${cg}` → ms (alle echten Eingänge, Regel vor #136)
  const reactionsAt = new Map<string, number[]>(); // `${job}:${cg}` → Zeitpunkte der Reaktionen
  const reactedAppIds = new Set<number>();
  const fruehester = <K,>(m: Map<K, number>, key: K, ms: number) => {
    const prev = m.get(key);
    if (prev == null || ms < prev) m.set(key, ms);
  };
  for (const ev of statusEvents) {
    if (ev.caregiver_id == null) continue;
    const job = ev.mamamia_job_offer_id ?? lead.mamamia_job_offer_id;
    const k = jk(job, ev.caregiver_id);
    const ms = Date.parse(ev.created_at);
    const appId = ev.application_id ?? null;
    if (ev.event_type === "application_received") {
      if (ev.seeded) continue; // seeded == never mailed → not a reject anchor
      if (!Number.isFinite(ms)) continue;
      fruehester(receivedAtPair, k, ms);
      if (appId != null) fruehester(receivedAtApp, appId, ms);
      else fruehester(receivedAtPairLegacy, k, ms);
    } else {
      // application_accepted_internal | application_rejected
      if (appId != null) reactedAppIds.add(appId);
      reactionsAt.set(k, [...(reactionsAt.get(k) ?? []), ms]);
    }
  }

  const cutoffMs = AUTO_REJECT_AFTER_HOURS * 60 * 60 * 1000;
  const now = Date.now();
  let rejected = 0;

  for (const app of apps) {
    if (app.caregiver_id == null) continue;
    const k = jk(jobOfferId, app.caregiver_id);
    const own = receivedAtApp.get(app.id);
    let received: number | undefined;
    if (own != null && own >= JE_BEWERBUNG_AB_MS) {
      received = own;
      const reagiert = reactedAppIds.has(app.id) ||
        (reactionsAt.get(k) ?? []).some((ms) => Number.isFinite(ms) && ms > own);
      if (reagiert) continue;                            // Guard 2 (je Bewerbung)
    } else if (own != null) {
      // Übergang: Eingang vor JE_BEWERBUNG_AB → alte Regel je Paar (eine Reaktion mit der
      // eigenen application_id schützt zusätzlich, auch wenn sie ohne Job auf den Standard-Job fiel).
      if (reactionsAt.has(k) || reactedAppIds.has(app.id)) continue; // Guard 2
      received = receivedAtPair.get(k);
    } else {
      if (reactionsAt.has(k)) continue;                  // Guard 2 (Altbestand je Paar)
      received = receivedAtPairLegacy.get(k);
    }
    if (received == null) continue;                      // Guard 1
    const ageMs = now - received;
    if (ageMs < cutoffMs) continue;                      // Guard 3

    const ageH = Math.round(ageMs / 3_600_000);
    if (!live) {
      console.log(`auto-reject [DRY-RUN] would reject application ${app.id} (caregiver ${app.caregiver_id}, lead ${lead.id}, job ${jobOfferId}, age ${ageH}h)`);
      rejected += 1;
      continue;
    }

    // Scharf: Mamamia RejectApplication + Bridge-Event application_rejected
    // (Letzteres lässt kostenrechner das Event aufzeichnen und cancelt die
    // noch offenen Reminder).
    try {
      await mamamiaRequest<RejectApplicationResponse>({
        endpoint: secrets.mamamiaEndpoint,
        token: agencyToken,
        query: REJECT_APPLICATION,
        variables: { id: app.id, reject_message: AUTO_REJECT_MESSAGE },
        fetchFn: fetcher,
      });
    } catch (e) {
      console.error(`auto-reject: RejectApplication failed (app ${app.id}, lead ${lead.id}):`, e instanceof Error ? e.message : String(e));
      continue;
    }

    try {
      await fetcher(`${secrets.kostenrechnerUrl.replace(/\/$/, "")}/api/lead-event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: lead.token,
          event: "application_rejected",
          metadata: {
            application_id: app.id,
            caregiver_id: app.caregiver_id,
            mamamia_job_offer_id: jobOfferId,
            reject_message: AUTO_REJECT_MESSAGE,
            reason: "auto_timeout_72h",
            source: "detect-caregiver-events",
          },
        }),
      });
    } catch (e) {
      // Mamamia-Reject ist schon durch — Bridge-Event-Fehler nur loggen.
      console.error(`auto-reject: bridge event failed (app ${app.id}, lead ${lead.id}):`, e instanceof Error ? e.message : String(e));
    }
    console.log(`auto-reject [LIVE] rejected application ${app.id} (caregiver ${app.caregiver_id}, lead ${lead.id}, job ${jobOfferId}, age ${ageH}h)`);
    rejected += 1;
  }

  return rejected;
}

// ─── Bridge POST + metadata mapper ─────────────────────────────────────────

async function fireBridgeEvent(
  event: EventType,
  token: string,
  caregiverId: number,
  caregiver: CaregiverNode | null,
  jobOfferId: number,
  notify: boolean,
  kostenrechnerUrl: string,
  counts: { skipped_no_caregiver_data: number; bridge_errors: number },
  fetchFn: typeof fetch,
  // `id` = application_id; optional, weil der Annahme-Detektor (Buchung im
  // Panel) keine Bewerbung in der Hand hat, nur den Job.
  offer?: Pick<ApplicationNode, "salary" | "arrival_at" | "departure_at" | "arrival_fee" | "departure_fee"> & { id?: number | null },
): Promise<boolean> {
  const metadata = buildCaregiverMetadata(caregiverId, caregiver);
  if (!metadata.caregiver_name) {
    counts.skipped_no_caregiver_data += 1;
    return false;
  }

  // Multi-Job: stamp the job; mark seeded (silent first-scan) events so the
  // bridge stores them but auto-reject never uses them as a "customer informed"
  // anchor.
  metadata.mamamia_job_offer_id = jobOfferId;
  if (!notify) metadata.seeded = true;

  // Konditionen der Bewerbung mitschicken (nur application_received) — Mail B
  // rendert daraus die Konditionen-Bühne (Tagessatz/Datum/Reisekosten).
  if (offer) {
    // Identität DER Bewerbung (Registry #35) — Grundlage des Dedupe im nächsten
    // Lauf. Ohne dieses Feld fällt das Paar zurück auf die Legacy-Regel.
    if (offer.id != null) metadata.application_id = offer.id;
    if (offer.salary != null) metadata.offer_salary = offer.salary;
    if (offer.arrival_at != null) metadata.offer_arrival_at = offer.arrival_at;
    if (offer.departure_at != null) metadata.offer_departure_at = offer.departure_at;
    if (offer.arrival_fee != null) metadata.offer_arrival_fee = offer.arrival_fee;
    if (offer.departure_fee != null) metadata.offer_departure_fee = offer.departure_fee;
  }

  try {
    // notify=false → bridge records the event but sends NO customer/team mail +
    // schedules NO reminder (seed pass).
    const res = await fetchFn(`${kostenrechnerUrl}/api/lead-event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, event, notify, metadata }),
    });
    if (!res.ok) {
      console.error(`bridge ${event} HTTP ${res.status}`);
      counts.bridge_errors += 1;
      return false;
    }
    return true;
  } catch (e) {
    console.error(`bridge ${event} threw:`, (e as Error).message);
    counts.bridge_errors += 1;
    return false;
  }
}

/** Jahre Erfahrung wie im Kundenportal (Kopie von `jahreErfahrung` in src/lib/mamamia/badge.ts, Edge Function kann
 *  nicht aus src/ importieren; dieselbe Kopie steht in send-scheduled-emails/empfehlung.ts `jahreVon`):
 *  `care_experience` (in Deutschland, Text wie „5“ oder „30+“) PLUS `care_experience_outside_de` (Zahl). Trägt keins der
 *  beiden Felder einen Wert, zählen die Einsatztage `hp_total_days` / 365 (mindestens 1), sonst 0. „0“ ist ein Wert und
 *  fällt nicht auf die Tage zurück. Danach greift `glaubhafteJahre` mit dem Alter. */
export function jahreErfahrung(
  cg: { care_experience?: string | number | null; care_experience_outside_de?: number | null; hp_total_days?: number | null },
  alter: number | null,
): number {
  const roh = cg.care_experience;
  const inDe = typeof roh === "number" && Number.isFinite(roh)
    ? String(roh)
    : typeof roh === "string" && roh.length > 0 ? roh : null;
  const ausland = typeof cg.care_experience_outside_de === "number" && Number.isFinite(cg.care_experience_outside_de)
    ? cg.care_experience_outside_de
    : null;
  if (inDe !== null || ausland !== null) {
    return glaubhafteJahre((inDe !== null ? parseInt(inDe, 10) || 0 : 0) + Math.max(0, ausland ?? 0), alter);
  }
  return cg.hp_total_days ? glaubhafteJahre(Math.max(1, Math.floor(cg.hp_total_days / 365)), alter) : 0;
}

export function buildCaregiverMetadata(
  caregiverId: number,
  caregiver: CaregiverNode | null,
): Record<string, unknown> {
  const meta: Record<string, unknown> = { caregiver_id: caregiverId };
  if (!caregiver) return meta;

  const first = (caregiver.first_name ?? "").trim();
  const last = (caregiver.last_name ?? "").trim();
  if (first) {
    const initial = last ? ` ${last[0]}.` : "";
    meta.caregiver_name = `${first}${initial}`;
  }

  const badge = mapHpToBadge(caregiver.hp_total_jobs);
  if (badge) meta.caregiver_badge_level = badge;

  // Dieselbe Zahl wie auf der Zeile im Kundenportal („N Jahre Erfahrung“, Registry #195).
  const jahrgang = caregiver.year_of_birth;
  const jahre = jahreErfahrung(
    caregiver,
    typeof jahrgang === "number" && jahrgang > 1900 ? new Date().getFullYear() - jahrgang : null,
  );
  if (jahre > 0) meta.caregiver_years_experience = jahre;
  if (typeof caregiver.hp_total_jobs === "number" && caregiver.hp_total_jobs > 0) {
    meta.caregiver_einsatz_count = caregiver.hp_total_jobs;
  }
  // Alter (aus year_of_birth) + Deutsch-Level (aus germany_skill) für die
  // einheitliche Pflegekraft-Box in den Kundenmails.
  if (typeof caregiver.year_of_birth === "number" && caregiver.year_of_birth > 1900) {
    const age = new Date().getFullYear() - caregiver.year_of_birth;
    if (age > 0 && age < 120) meta.caregiver_age = age;
  }
  // Rohwert UND Wort mitgeben — wie das Kundenportal es im nurse-Objekt
  // haelt (language.bucket + language.level). Der Rohwert ueberlebt jede
  // spaetere Aenderung der Beschriftung; wartende Mails koennen damit beim
  // Versand frisch beschriftet werden statt einen alten Text zu zeigen.
  if (caregiver.germany_skill) meta.caregiver_germany_skill = caregiver.germany_skill;
  const germanLevel = germanLevelLabel(caregiver.germany_skill);
  if (germanLevel) meta.caregiver_german_level = germanLevel;
  // Foto-Queue: promo → retouched → raw avatar (wie im Portal, mappers.ts).
  // Der Roh-Avatar als 3. Fallback verhindert die häufige Initialen-Kachel bei
  // Pflegekräften ohne retouched/promo-Foto (Martin, 18.08.).
  const photoUrl = caregiver.avatar_retouched_promo?.aws_url ?? caregiver.avatar_retouched?.aws_url ?? caregiver.avatar?.aws_url;
  if (photoUrl) {
    meta.caregiver_photo_url = photoUrl;
  }
  const about = cleanAboutText(caregiver.about_de);
  if (about) {
    meta.caregiver_about_text = about;
  }

  return meta;
}

// Mamamia liefert in about_de teils unübersetzte Platzhalter / Übersetzungs-
// Prompts statt einer echten Beschreibung (z.B. "Bitte geben Sie den Text an,
// den Sie ins Deutsche übersetzen möchten."). Solche Werte dürfen NIE als
// Pflegekraft-Zitat in einer Kundenmail landen → rausfiltern.
// Caregiver-Deutsch-Level aus germany_skill (level_0..level_4) → CEFR-Label,
// identisch zur Portal-Anzeige (src/lib/mamamia/mappers.ts GERMANY_SKILL_LEVELS).
// So steht in der Mail dasselbe wie im Pflegekraft-Profil.
export function germanLevelLabel(skill: string | null | undefined): string | null {
  // Vereinfachte 3-Stufen-Skala WORTGLEICH zum Kundenportal
  // (src/lib/mamamia/mappers.ts GERMANY_SKILL_LEVELS: Grund/Mittel/Gut) —
  // „für Kunden besser einzuordnen" als die 5 CEFR-Niveaus. Damit zeigt die
  // Pflegekraft-Kachel in Mail und Portal denselben Deutsch-Text.
  const map: Record<string, string> = {
    level_0: "Grund",
    level_1: "Grund",
    level_2: "Mittel",
    level_3: "Gut",
    level_4: "Gut",
  };
  return (skill && map[skill]) || null;
}

export function cleanAboutText(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  const lower = t.toLowerCase();
  const placeholderMarkers = [
    "übersetzen möchten",
    "bitte geben sie den text",
    "ins deutsche übersetzen",
    "lorem ipsum",
  ];
  if (placeholderMarkers.some((m) => lower.includes(m))) return null;
  return t;
}

// Schwellen-Spiegel von src/lib/mamamia/badge.ts (`badgeTier`) und
// mamamia-sadash `lib/caregiverBadge.js`. Basis überall: hp_total_jobs
// (abgeschlossene Einsätze über uns), Starter = keine Historie.
//
// 12.08.2026: Schwellen von 20/10/5/1 auf 12/6/2/1 korrigiert. Der Kommentar
// behauptete schon vorher „Mirror of frontend badge thresholds", die Zahlen
// waren aber eine dritte, eigene Reihe — dieselbe Pflegekraft konnte in der
// Mail Silber und im Portal eine Stufe höher sein.
//
// Die Namen bleiben vorerst metallisch, weil die Kundenmails sie mit
// Farbverlauf rendern (send-scheduled-emails `reminderBadgeStyle`); das
// Portal UND SA-Portal zeigen seit 12.08. Klartext (Bekannt / Bewährt /
// Stammkraft / Elite). Angleichen der Mail-Wortwahl ist eine eigene Entscheidung.
export function mapHpToBadge(
  hpTotalJobs: number | null | undefined,
): "Starter" | "Bronze" | "Silber" | "Gold" | "Platin" | null {
  if (hpTotalJobs == null) return null;
  if (hpTotalJobs >= 12) return "Platin";
  if (hpTotalJobs >= 6) return "Gold";
  if (hpTotalJobs >= 2) return "Silber";
  if (hpTotalJobs >= 1) return "Bronze";
  return "Starter";
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// ─── Real Supabase adapter ─────────────────────────────────────────────────

function makeRealSupabase(url: string, serviceKey: string): DetectSupabase & ListonoszSupabase {
  const client: SupabaseClient = createClient(url, serviceKey);
  return {
    async fetchLead(id: string) {
      const { data, error } = await client
        .from("leads")
        .select("id, token, email, mamamia_customer_id, mamamia_job_offer_id, vermittler")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(`supabase fetchLead: ${error.message}`);
      return (data ?? null) as LeadRow | null;
    },
    async fetchActiveLeads() {
      // Active = onboarded to Mamamia (has job_offer_id + token) AND token still
      // valid AND status not in terminal-converted/declined states. Same set of
      // exclusions as `send-scheduled-emails` uses for Nachfass cancellation.
      //
      // Multi-Job/Folge-Einsatz (Bug #25): Leads mit status='folge_einsatz'
      // sind IMMER aktiv — auch mit abgelaufenem Token (Michał: kein Auto-
      // Verlängern; Mails gehen mit dem alten Link, toter Link ⇒
      // ExpiredLinkScreen ⇒ Self-Service „Neuen Link senden" — funktioniert,
      // weil folge_einsatz kein CLOSED_STATUS ist). Seit Registry #215 (Martin,
      // 23.12.2026) verlängert die Datenbank einen noch GÜLTIGEN Link bei jedem
      // Besuch und jeder Mail, höchstens 90 Tage nach Ausgabe; ein abgelaufener
      // bleibt abgelaufen, für ihn gilt das Obige weiter.
      const { data, error } = await client
        .from("leads")
        .select("id, token, email, mamamia_customer_id, mamamia_job_offer_id, vermittler")
        .not("mamamia_job_offer_id", "is", null)
        .not("token", "is", null)
        .or(`and(token_expires_at.gt.${new Date().toISOString()},status.not.in.(vertrag_abgeschlossen,betreuung_beauftragt,nicht_interessiert)),status.eq.folge_einsatz`);
      if (error) throw new Error(`supabase fetchActiveLeads: ${error.message}`);
      return (data ?? []) as LeadRow[];
    },
    // ── Follow-up Discovery (Bug #25) ──
    // Leads AUSSERHALB des Active-Sets (geschlossene Status ODER abgelaufener
    // Token), die einen Mamamia-Customer haben: Kandidaten für „hat Mamamia
    // einen neuen Job eröffnet?". Selbst-taktend über mamamia_jobs_checked_at
    // (Re-Probe frühestens nach DISCOVERY_RECHECK_HOURS, max BATCH pro Run) —
    // gleichmäßige API-Last statt Stoßbetrieb.
    async fetchDiscoveryLeads(recheckHours: number, batchSize: number) {
      const cutoff = new Date(Date.now() - recheckHours * 3600_000).toISOString();
      const { data, error } = await client
        .from("leads")
        .select("id, token, email, mamamia_customer_id, mamamia_job_offer_id, status, vermittler")
        .not("mamamia_customer_id", "is", null)
        .not("mamamia_job_offer_id", "is", null)
        .not("token", "is", null)
        .neq("status", "nicht_interessiert")
        .neq("status", "folge_einsatz")
        .or(`status.in.(vertrag_abgeschlossen,betreuung_beauftragt),token_expires_at.lte.${new Date().toISOString()}`)
        .or(`mamamia_jobs_checked_at.is.null,mamamia_jobs_checked_at.lt.${cutoff}`)
        .order("mamamia_jobs_checked_at", { ascending: true, nullsFirst: true })
        .limit(batchSize);
      if (error) throw new Error(`supabase fetchDiscoveryLeads: ${error.message}`);
      return (data ?? []) as Array<LeadRow & { status?: string | null }>;
    },
    async stampLeadJobsChecked(leadId: string) {
      const { error } = await client
        .from("leads")
        .update({ mamamia_jobs_checked_at: new Date().toISOString() })
        .eq("id", leadId);
      if (error) throw new Error(`supabase stampLeadJobsChecked: ${error.message}`);
    },
    // Stan odziedziczony z Mamamii: neuer geplanter Job ⇒ Lead wird
    // 'folge_einsatz' + Audit-Event für die Admin-Timeline. KEINE Mails hier —
    // die schickt der normale Scan-Pfad, sobald der Lead (nächster Run) im
    // Active-Set ist.
    async markLeadFolgeEinsatz(leadId: string, mamamiaJobOfferId: number) {
      const { error } = await client
        .from("leads")
        .update({ status: "folge_einsatz" })
        .eq("id", leadId);
      if (error) throw new Error(`supabase markLeadFolgeEinsatz: ${error.message}`);
      const { error: evErr } = await client.from("lead_events").insert({
        lead_id: leadId,
        event_type: "folge_einsatz_detected",
        mamamia_job_offer_id: mamamiaJobOfferId,
        metadata: { source: "detect-discovery", mamamia_job_offer_id: mamamiaJobOfferId },
      });
      if (evErr) console.error(`folge_einsatz_detected event insert failed (lead ${leadId}):`, evErr.message);
    },
    // ── Acceptance-Sync-Retry (Refactor 2026-07-22) ──
    async selectPendingAcceptanceSyncs(maxAgeDays: number) {
      const cutoff = new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000).toISOString();
      // Join auf leads über den FK lead_id — liefert token + customer_id,
      // die syncAcceptance braucht. Partial-Index
      // idx_acceptances_mamamia_sync_pending deckt genau dieses WHERE.
      const { data, error } = await client
        .from("lead_application_acceptances")
        .select("lead_id, application_id, caregiver_id, signatur, contract_patient, contract_contact, contract_snapshot, mamamia_confirmed_at, mamamia_confirmation_id, mamamia_pdf_uploaded_at, pdf_sha256, accepted_at, mamamia_sync_alerted_at, leads!inner(token, mamamia_customer_id)")
        .not("signatur", "is", null)
        .gt("accepted_at", cutoff)
        .or("mamamia_confirmed_at.is.null,mamamia_pdf_uploaded_at.is.null");
      if (error) throw new Error(`supabase selectPendingAcceptanceSyncs: ${error.message}`);
      return (data ?? []).map((r: Record<string, unknown>) => {
        const lead = r.leads as { token?: string | null; mamamia_customer_id?: number | null } | null;
        return {
          lead_id: r.lead_id,
          application_id: r.application_id,
          caregiver_id: r.caregiver_id ?? null,
          signatur: r.signatur ?? null,
          contract_patient: r.contract_patient ?? null,
          contract_contact: r.contract_contact ?? null,
          contract_snapshot: r.contract_snapshot ?? null,
          mamamia_confirmed_at: r.mamamia_confirmed_at ?? null,
          mamamia_confirmation_id: r.mamamia_confirmation_id ?? null,
          mamamia_pdf_uploaded_at: r.mamamia_pdf_uploaded_at ?? null,
          pdf_sha256: r.pdf_sha256 ?? null,
          accepted_at: r.accepted_at,
          mamamia_sync_alerted_at: r.mamamia_sync_alerted_at ?? null,
          lead_token: lead?.token ?? null,
          lead_mamamia_customer_id: lead?.mamamia_customer_id ?? null,
        } as PendingAcceptanceSync;
      });
    },
    async stampAcceptanceConfirmed(leadId: string, applicationId: number, confirmationId: number | null) {
      const { error } = await client
        .from("lead_application_acceptances")
        .update({ mamamia_confirmed_at: new Date().toISOString(), mamamia_confirmation_id: confirmationId })
        .eq("lead_id", leadId)
        .eq("application_id", applicationId);
      if (error) throw new Error(`supabase stampAcceptanceConfirmed: ${error.message}`);
    },
    async stampAcceptancePdfUploaded(leadId: string, applicationId: number, sha256: string | null) {
      const { error } = await client
        .from("lead_application_acceptances")
        .update({ mamamia_pdf_uploaded_at: new Date().toISOString(), pdf_sha256: sha256 })
        .eq("lead_id", leadId)
        .eq("application_id", applicationId);
      if (error) throw new Error(`supabase stampAcceptancePdfUploaded: ${error.message}`);
    },
    // Kopie von sync-acceptance/acceptanceJobOfferIdFromEvents (Edge Fns
    // teilen keine Store-Module) — Änderungen synchron halten.
    async fetchAcceptanceJobOfferId(leadId: string, applicationId: number) {
      const { data, error } = await client
        .from("lead_events")
        .select("mamamia_job_offer_id")
        .eq("lead_id", leadId)
        .eq("event_type", "application_accepted_internal")
        .eq("metadata->>application_id", String(applicationId))
        .not("mamamia_job_offer_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`supabase fetchAcceptanceJobOfferId: ${error.message}`);
      const id = (data as { mamamia_job_offer_id?: unknown } | null)?.mamamia_job_offer_id;
      return typeof id === "number" ? id : null;
    },
    async stampAcceptanceSyncAlerted(leadId: string, applicationId: number) {
      const { error } = await client
        .from("lead_application_acceptances")
        .update({ mamamia_sync_alerted_at: new Date().toISOString() })
        .eq("lead_id", leadId)
        .eq("application_id", applicationId);
      if (error) throw new Error(`supabase stampAcceptanceSyncAlerted: ${error.message}`);
    },
    async fetchPastEvents(leadId: string) {
      // application_accepted_internal ist Dedupe-Quelle des Annahme-Detektors:
      // Portal-Annahmen UND frühere Detektor-Läufe landen hier — beide
      // verhindern ein erneutes Feuern.
      const { data, error } = await client
        .from("lead_events")
        .select("event_type, metadata, mamamia_job_offer_id")
        .eq("lead_id", leadId)
        .in("event_type", ["caregiver_interest_shown", "application_received", "application_accepted_internal"]);
      if (error) throw new Error(`supabase fetchPastEvents: ${error.message}`);
      return (data ?? []).map((row: { event_type: string; metadata: unknown; mamamia_job_offer_id: number | null }) => ({
        event_type: row.event_type as EventType,
        caregiver_id: extractCaregiverId(row.metadata),
        mamamia_job_offer_id: row.mamamia_job_offer_id ?? null,
        application_id: extractMetadataInt(row.metadata, "application_id"),
      }));
    },
    async fetchAppStatusEvents(leadId: string) {
      const { data, error } = await client
        .from("lead_events")
        .select("event_type, metadata, created_at, mamamia_job_offer_id")
        .eq("lead_id", leadId)
        .in("event_type", [
          "application_received",
          "application_accepted_internal",
          "application_rejected",
        ]);
      if (error) throw new Error(`supabase fetchAppStatusEvents: ${error.message}`);
      return (data ?? []).map((row: { event_type: string; metadata: unknown; created_at: string; mamamia_job_offer_id: number | null }) => ({
        event_type: row.event_type as AppStatusEventType,
        caregiver_id: extractCaregiverId(row.metadata),
        created_at: row.created_at,
        mamamia_job_offer_id: row.mamamia_job_offer_id ?? null,
        seeded: !!(row.metadata && typeof row.metadata === "object" && (row.metadata as Record<string, unknown>).seeded === true),
        application_id: extractMetadataInt(row.metadata, "application_id"),
      }));
    },
    async cancelOrphanedReminders(leadId: string, active: { apps: Set<number>; interests: Set<number> }) {
      const { data, error } = await client
        .from("scheduled_emails")
        .select("id, email_type, metadata")
        .eq("lead_id", leadId)
        .eq("status", "pending")
        .in("email_type", REMINDER_TYPES);
      if (error) throw new Error(`supabase cancelOrphanedReminders select: ${error.message}`);
      let cancelled = 0;
      for (const row of (data ?? []) as { id: string; email_type: string; metadata: unknown }[]) {
        const cgId = extractCaregiverId(row.metadata);
        if (cgId == null) continue;
        // Interest-Reminder bleiben auch am Leben, wenn aus dem Interesse
        // inzwischen eine aktive Bewerbung wurde.
        const stillActive = row.email_type === "interest_reminder"
          ? active.interests.has(cgId) || active.apps.has(cgId)
          : active.apps.has(cgId);
        if (stillActive) continue;
        const { error: uErr } = await client
          .from("scheduled_emails")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", row.id)
          .eq("status", "pending");
        if (uErr) {
          console.error(`cancelOrphanedReminders update row ${row.id} failed:`, uErr.message);
          continue;
        }
        await client.from("lead_events").insert({
          lead_id: leadId,
          event_type: `email_${row.email_type}_cancelled`,
          metadata: { caregiver_id: cgId, reason: "application_no_longer_active" },
        });
        cancelled += 1;
      }
      return cancelled;
    },
    // ── Anreise-Mail (Registry #119) ──
    async fetchAnreiseKandidaten(abDatum: string, limit: number) {
      const { data, error } = await client
        .from("lead_jobs")
        .select("lead_id, mamamia_job_offer_id, leads!inner(token)")
        .eq("status", "gebucht")
        .gte("anreise", abDatum)
        .order("anreise", { ascending: true })
        .limit(limit);
      if (error) throw new Error(`supabase fetchAnreiseKandidaten: ${error.message}`);
      const out: AnreiseKandidat[] = [];
      for (const r of (data ?? []) as Array<{ lead_id: string; mamamia_job_offer_id: number; leads: { token?: string | null } | null }>) {
        if (r.leads?.token) out.push({ lead_id: r.lead_id, token: r.leads.token, mamamia_job_offer_id: r.mamamia_job_offer_id });
      }
      return out;
    },
    async fetchAnreiseStand(leadIds: string[]) {
      if (leadIds.length === 0) return [];
      const { data, error } = await client
        .from("lead_events")
        .select("mamamia_job_offer_id, metadata")
        .in("lead_id", leadIds)
        .eq("event_type", "caregiver_arrival_scheduled")
        .order("created_at", { ascending: false });
      if (error) throw new Error(`supabase fetchAnreiseStand: ${error.message}`);
      return (data ?? []).map((row: { mamamia_job_offer_id: number | null; metadata: unknown }) => {
        const md = (row.metadata ?? {}) as Record<string, unknown>;
        return {
          mamamia_job_offer_id: row.mamamia_job_offer_id ?? extractMetadataInt(md, "mamamia_job_offer_id"),
          confirmation_id: extractMetadataInt(md, "confirmation_id"),
          arrival_key: typeof md.arrival_key === "string" ? md.arrival_key : null,
          test: md.test === true,
        };
      });
    },
    // ── Absage-Mail (Registry #221) ──
    async fetchAbsageBuchungen(leadId: string, abDatum: string) {
      const { data, error } = await client
        .from("lead_events")
        .select("mamamia_job_offer_id, metadata, created_at")
        .eq("lead_id", leadId)
        .eq("event_type", "application_accepted_internal")
        .order("created_at", { ascending: false });
      if (error) throw new Error(`supabase fetchAbsageBuchungen: ${error.message}`);
      const buchungen = new Map<string, Buchung>();
      for (const row of (data ?? []) as Array<{ mamamia_job_offer_id: number | null; metadata: unknown; created_at: string }>) {
        const job = row.mamamia_job_offer_id ?? extractMetadataInt(row.metadata, "mamamia_job_offer_id");
        const cg = extractMetadataInt(row.metadata, "caregiver_id");
        if (job === null || cg === null || buchungen.has(`${job}:${cg}`)) continue;
        const name = ((row.metadata ?? {}) as Record<string, unknown>).caregiver_name;
        buchungen.set(`${job}:${cg}`, {
          mamamia_job_offer_id: job,
          caregiver_id: cg,
          caregiver_name: typeof name === "string" && name.trim() ? name.trim() : null,
          created_at: row.created_at,
        });
      }
      if (buchungen.size === 0) return [];
      const { data: jobs, error: jobErr } = await client
        .from("lead_jobs")
        .select("mamamia_job_offer_id")
        .eq("lead_id", leadId)
        .gte("anreise", abDatum);
      if (jobErr) throw new Error(`supabase fetchAbsageBuchungen (lead_jobs): ${jobErr.message}`);
      const aktuell = new Set(((jobs ?? []) as Array<{ mamamia_job_offer_id: number }>).map((j) => j.mamamia_job_offer_id));
      return [...buchungen.values()].filter((b) => aktuell.has(b.mamamia_job_offer_id));
    },
    async fetchAbsageStand(leadId: string) {
      const { data, error } = await client
        .from("lead_events")
        .select("event_type, metadata")
        .eq("lead_id", leadId)
        .in("event_type", ["caregiver_cancelled", "caregiver_cancelled_customer_info"]);
      if (error) throw new Error(`supabase fetchAbsageStand: ${error.message}`);
      return ((data ?? []) as Array<{ event_type: string; metadata: unknown }>).map((row) => ({
        event: row.event_type,
        confirmation_id: extractMetadataInt(row.metadata, "confirmation_id"),
        test: ((row.metadata ?? {}) as Record<string, unknown>).test === true,
      }));
    },
    async upsertLeadJobs(leadId, jobs) {
      if (jobs.length === 0) return;
      const { error } = await client
        .from("lead_jobs")
        .upsert(
          jobs.map((j) => ({ lead_id: leadId, ...j })),
          { onConflict: "lead_id,mamamia_job_offer_id" },
        );
      if (error) throw new Error(`supabase upsertLeadJobs: ${error.message}`);
    },

    // ── Listonosz (docs/mm-events-plan.md §2, §8) ──
    async queueDue(limit) {
      const { data, error } = await client
        .from("detect_queue")
        .select("id, customer_pk, attempts")
        .is("processed_at", null)
        .lte("due_at", new Date().toISOString())
        .order("due_at")
        .limit(limit);
      if (error) throw new Error(`supabase queueDue: ${error.message}`);
      return (data ?? []) as QueueRow[];
    },
    async leadsFuerKunden(pks) {
      const { data, error } = await client
        .from("leads")
        .select("id, token, email, mamamia_customer_id, mamamia_job_offer_id, vermittler, status, token_expires_at")
        .in("mamamia_customer_id", pks);
      if (error) throw new Error(`supabase leadsFuerKunden: ${error.message}`);
      return (data ?? []) as Array<LeadStan & { mamamia_customer_id: number }>;
    },
    async queueClose(ids, fehler = null) {
      if (ids.length === 0) return;
      const { error } = await client
        .from("detect_queue")
        .update({ processed_at: new Date().toISOString(), last_error: fehler })
        .in("id", ids);
      if (error) throw new Error(`supabase queueClose: ${error.message}`);
    },
    async queueRetry(rows, fehler) {
      for (const r of rows) {
        const versuche = r.attempts + 1;
        const patch = versuche >= KOLEJKA_MAX_PROB
          ? { attempts: versuche, last_error: fehler, processed_at: new Date().toISOString() }
          : { attempts: versuche, last_error: fehler, due_at: new Date(Date.now() + 2 ** r.attempts * 60_000).toISOString() };
        const { error } = await client.from("detect_queue").update(patch).eq("id", r.id);
        if (error) throw new Error(`supabase queueRetry: ${error.message}`);
      }
    },
    async fetchLeadStan(leadId) {
      const { data, error } = await client
        .from("leads")
        .select("id, token, email, mamamia_customer_id, mamamia_job_offer_id, vermittler, status, token_expires_at")
        .eq("id", leadId)
        .maybeSingle();
      if (error) throw new Error(`supabase fetchLeadStan: ${error.message}`);
      return (data ?? null) as LeadStan | null;
    },
    async detectClaim() {
      const { data, error } = await client.rpc("detect_claim");
      if (error) throw new Error(`detect_claim: ${error.message}`);
      const row = Array.isArray(data) ? data[0] : null;
      return row ? { lead_id: row.lead_id as string, lock_token: row.lock_token as string } : null;
    },
    async detectLock(leadId) {
      const { data, error } = await client.rpc("detect_lock", { p_lead_id: leadId });
      if (error) throw new Error(`detect_lock: ${error.message}`);
      return (data as string | null) ?? null;
    },
    async detectRelease(leadId, token, wynik, nextAt) {
      const { error } = await client.rpc("detect_release", {
        p_lead_id: leadId,
        p_token: token,
        p_wynik: wynik,
        p_next_at: nextAt ? nextAt.toISOString() : null,
      });
      if (error) throw new Error(`detect_release: ${error.message}`);
    },
    async detectSyncState(aktivMin, discovery) {
      const { data, error } = await client.rpc("detect_sync_state", { p_aktiv_min: aktivMin, p_discovery: discovery });
      if (error) throw new Error(`detect_sync_state: ${error.message}`);
      const row = Array.isArray(data) ? data[0] : data;
      return { dodane: row?.dodane ?? 0, usuniete: row?.usuniete ?? 0, przyciete: row?.przyciete ?? 0 };
    },
    async odbiorStatus() {
      const { data, error } = await client
        .from("detect_queue_status")
        .select("last_ok_at, lag_ms, luka_at")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw new Error(`detect_queue_status: ${error.message}`);
      return (data as { last_ok_at: string | null; lag_ms: number | null; luka_at: string | null } | null) ?? null;
    },
    async runStart(mode, seconds) {
      const { data, error } = await client.rpc("detect_run_start", { p_mode: mode, p_seconds: seconds });
      if (error) throw new Error(`detect_run_start: ${error.message}`);
      return (data as string | null) ?? null;
    },
    async runEnd(mode, token, ok) {
      const { error } = await client.rpc("detect_run_end", { p_mode: mode, p_token: token, p_ok: ok });
      if (error) throw new Error(`detect_run_end: ${error.message}`);
    },
    async alarmClaim(klucz, minuten) {
      const { data, error } = await client.rpc("detect_alarm_claim", { p_klucz: klucz, p_minuten: minuten });
      if (error) throw new Error(`detect_alarm_claim: ${error.message}`);
      return data === true;
    },
    async alarmRelease(klucz) {
      const { error } = await client.rpc("detect_alarm_release", { p_klucz: klucz });
      if (error) throw new Error(`detect_alarm_release: ${error.message}`);
    },
    async fetchAnreiseKandidatenFuerLead(leadId, abDatum) {
      const { data, error } = await client
        .from("lead_jobs")
        .select("lead_id, mamamia_job_offer_id, leads!inner(token)")
        .eq("lead_id", leadId)
        .eq("status", "gebucht")
        .gte("anreise", abDatum);
      if (error) throw new Error(`supabase fetchAnreiseKandidatenFuerLead: ${error.message}`);
      const out: AnreiseKandidat[] = [];
      for (const r of (data ?? []) as Array<{ lead_id: string; mamamia_job_offer_id: number; leads: { token?: string | null } | null }>) {
        if (r.leads?.token) out.push({ lead_id: r.lead_id, token: r.leads.token, mamamia_job_offer_id: r.mamamia_job_offer_id });
      }
      return out;
    },
    async gesundheit() {
      const [stan, runs] = await Promise.all([
        client.from("detect_lead_state").select("lead_id, ok_at, next_at, interwal_min, fehler_n"),
        client.from("detect_runs").select("mode, last_ok_at"),
      ]);
      if (stan.error) throw new Error(`gesundheit state: ${stan.error.message}`);
      if (runs.error) throw new Error(`gesundheit runs: ${runs.error.message}`);
      const jetzt = Date.now();
      let ueberfaellig = 0, quarantaene = 0;
      const beispiele: string[] = [];
      // ponytail: liczone w Deno na ≤ ~1000 wierszach (limit PostgREST); przy większym zbiorze → RPC z count.
      for (const r of (stan.data ?? []) as Array<{ lead_id: string; ok_at: string; next_at: string; interwal_min: number; fehler_n: number }>) {
        if (r.fehler_n >= 12) {
          quarantaene += 1;
          if (beispiele.length < 10) beispiele.push(`${r.lead_id} (Quarantäne)`);
          continue;
        }
        if (istUeberfaellig(r, jetzt)) {
          ueberfaellig += 1;
          if (beispiele.length < 10) beispiele.push(r.lead_id);
        }
      }
      const lastOk: Record<string, string | null> = {};
      for (const r of (runs.data ?? []) as Array<{ mode: string; last_ok_at: string | null }>) lastOk[r.mode] = r.last_ok_at;
      return { ueberfaellig, ueberfaelligBeispiele: beispiele, quarantaene, lastOk };
    },
    async alarmMail(betreff, text) {
      // Eigene Adressaten (nicht der Morgen-Report); ohne Variable nur Log (nie die ganze Funktion stoppen).
      const to = (Deno.env.get("DETECT_ALARM_RECIPIENTS") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      if (to.length === 0) {
        console.error(`[listonosz][alarm] keine Empfänger (DETECT_ALARM_RECIPIENTS) — ${betreff}`);
        return false;
      }
      try {
        const { data, error } = await client.rpc("get_smtp_config");
        if (error) throw new Error(error.message);
        const transport = nodemailer.createTransport({
          host: data?.host,
          port: parseInt(data?.port || "587"),
          secure: false,
          auth: { user: data?.user, pass: data?.pass },
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 10_000,
        });
        await transport.sendMail({
          from: `"Primundus Listonosz" <${data?.from}>`,
          to: to.join(", "),
          subject: betreff,
          text,
        });
        return true;
      } catch (e) {
        console.error(`[listonosz][alarm] Mail fehlgeschlagen (${betreff}): ${(e as Error).message}`);
        return false;
      }
    },
  };
}

function extractMetadataInt(metadata: unknown, key: string): number | null {
  if (!metadata || typeof metadata !== "object") return null;
  const raw = (metadata as Record<string, unknown>)[key];
  if (typeof raw === "number") return raw;
  if (typeof raw === "string") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function extractCaregiverId(metadata: unknown): number | null {
  return extractMetadataInt(metadata, "caregiver_id");
}

// ─── Deno.serve bootstrap ──────────────────────────────────────────────────

if (import.meta.main) {
  // Fail-fast statt Soft-Fallback (Święta zasada 1, Registry #52): der alte
  // Default auf die Prod-URL hätte auf Staging Alarme an die falsche Bridge
  // geschickt; fehlt ein Secret, soll die Function beim Boot laut sterben.
  const secrets: DetectSecrets = {
    supabaseUrl: requireEnv("SUPABASE_URL"),
    supabaseServiceKey: requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    mamamiaEndpoint: requireEnv("MAMAMIA_ENDPOINT"),
    mamamiaAuthEndpoint: requireEnv("MAMAMIA_AUTH_ENDPOINT"),
    mamamiaAgencyEmail: requireEnv("MAMAMIA_AGENCY_EMAIL"),
    mamamiaAgencyPassword: requireEnv("MAMAMIA_AGENCY_PASSWORD"),
    kostenrechnerUrl: requireEnv("KOSTENRECHNER_URL"),
  };

  const deps: HandlerDeps = {
    secrets,
    supabase: makeRealSupabase(secrets.supabaseUrl, secrets.supabaseServiceKey),
  };

  Deno.serve((req) => handleRequest(req, deps));
}

// Re-export internal helpers for tests.
export { extractCaregiverId };
// Re-export node types so tests can construct them without re-importing from queries.ts.
export type { ApplicationNode, CaregiverNode, InterestNode };
