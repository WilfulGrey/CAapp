import type { Lead, OnboardResult } from "./types.ts";
import type { SessionPayload } from "../_shared/sessionTypes.ts";
import {
  buildCustomerInput,
  buildJobOfferTitle,
  computeArrivalDate,
  extractPlzFromLead,
  mapCareLevel,
  mapDrivingLicense,
  mapGender,
  mapGermanySkill,
  mapLiftId,
  mapMobilityToId,
  mapNightOperations,
  mapOtherPeopleInHouse,
  mapToolIds,
  detailFelderNachMamamia,
  panelIdentitaet,
} from "./mappers.ts";
import { getOrRefreshAgencyToken, mamamiaRequest } from "../_shared/mamamiaClient.ts";
import { loginAsAgency, panelMutateAsCustomer } from "../_shared/mamamiaPanelClient.ts";

// ─── Supabase-like interface (dependency injection for testability) ────────

export interface SupabaseLike {
  fetchLead(token: string): Lead | null | Promise<Lead | null>;
  updateLead(id: string, patch: Partial<Lead>): void | Promise<void>;
  // Multi-Job (Variant A): resolve a specific job of the lead by its
  // lead_jobs.id. The leadId filter IS the ownership check — returns null for
  // an unknown/foreign job_id, so the caller falls back to the lead's default
  // job (never cross-lead). Optional: a SupabaseLike without it simply ignores
  // job_id (→ default), keeping old callers / tests working.
  fetchLeadJob?(
    jobId: string,
    leadId: string,
  ): Promise<{ mamamia_job_offer_id: number } | null>;
  // Multi-Job (Opcja B, Dachs 8899): der NEUESTE 'geplant'-Job des Leads aus
  // lead_jobs (Spiegel via detect-Cron). Einstieg OHNE ?job= landet auf ihm —
  // der Kunde sieht den AKTIVEN Einsatz (neue Bewerbungen) statt des alten
  // gebuchten Jobs. Optional wie fetchLeadJob (alte Fakes kompilieren).
  fetchNewestPlannedJob?(
    leadId: string,
  ): Promise<{ mamamia_job_offer_id: number } | null>;
  // Registry #140 (Martin 27.10.2026: „laufender Einsatz zuerst“): der gebuchte
  // Job des Leads, der heute läuft oder als nächster beginnt — `gebucht`,
  // Abreise fehlt oder ≥ `heute` (Berliner Kalendertag), früheste Anreise.
  // Hat Vorrang vor fetchNewestPlannedJob. Optional wie die anderen.
  fetchCurrentBookedJob?(
    leadId: string,
    heute: string,
  ): Promise<{ mamamia_job_offer_id: number } | null>;
  // Registry #54 — atomowy claim: JEDEN UPDATE `... where id=$1 and
  // mamamia_customer_id is null and (mamamia_onboarding_started_at is null or
  // < staleBefore)`. true = ten wołający tworzy klienta; false = ktoś inny
  // właśnie to robi (czekamy na jego wynik zamiast zakładać drugiego klienta).
  // Optional: fake bez tej metody = stare zachowanie (bez claimu).
  claimOnboarding?(leadId: string, staleBefore: string): Promise<boolean>;
  // Registry #55 — Admin-Resync adressiert den Lead per id, NICHT per Token:
  // die Korrektur alter Leads (Token 14 Tage) darf den Kundenlink nicht
  // töten. Bewusst OHNE token_expires_at-Filter. Nur hinter der
  // service_role-Bramka in index.ts erreichbar. Optional: alte Fakes.
  fetchLeadById?(id: string): Promise<Lead | null>;
}

// Claim starszy niż to = padnięty proces (edge fn ubita w trakcie) → wolno przejąć.
const CLAIM_STALE_MS = 2 * 60 * 1000;
// Czekanie na cudzy onboard: onboard trwa 2–10 s (LoginAgency + Locations +
// StoreCustomer + StoreJobOffer + panel push), 25 s to komfortowy margines.
const WAIT_POLL_MS = 1000;
const WAIT_MAX_POLLS = 25;

// ─── Secrets bundle ─────────────────────────────────────────────────────────

export interface OnboardSecrets {
  supabaseUrl: string;
  supabaseServiceKey: string;
  mamamiaEndpoint: string;
  mamamiaAuthEndpoint: string;
  mamamiaAgencyEmail: string;
  mamamiaAgencyPassword: string;
  sessionJwtSecret: string;
  // Panel (Sanctum) base URL, e.g. https://beta.mamamia.app/backend. Used to
  // mirror the portal token onto the Mamamia customer via the panel-only
  // UpdateCustomerToken mutation (same auth path as inviteCaregiver in proxy).
  mamamiaPanelUrl: string;
}

// ─── Options ────────────────────────────────────────────────────────────────

export interface OnboardOptions {
  leadToken: string;
  /** Multi-Job (Variant A): optional lead_jobs.id to scope the session to a
   *  specific job. Omitted (every old token / magic-link without &job) → the
   *  lead's default job (lead.mamamia_job_offer_id) — 100% backward compatible. */
  jobId?: string;
  /** Server-to-server only (lead-regenerate-token): refresh the portal-token
   *  mirror on the Mamamia customer even on a cache hit. The browser never
   *  sets it — a push costs 3 panel round-trips (csrf → LoginAgency →
   *  mutation, no session cache) and must not run on every portal open. */
  mirrorToken?: boolean;
  secrets: OnboardSecrets;
  supabase: SupabaseLike;
  fetchFn?: typeof fetch;
  now?: () => Date;
  /** Test hook — czekanie na cudzy onboard (Registry #54). */
  sleep?: (ms: number) => Promise<void>;
}

// ─── GraphQL mutations ─────────────────────────────────────────────────────
// Bug #13 refactor (2026-05-07): minimal StoreCustomer payload — only fields
// the calculator actually collects (or business defaults that aren't pytania
// do klienta). Customer lands as status='draft'; patient form save flips it
// to 'active' via UpdateCustomer. Contracts (customer_contract /
// invoice_contract / customer_contacts) populated at acceptance time via
// StoreConfirmation. See docs/customer-portal-flow.md §5 ⑤.

const STORE_CUSTOMER = /* GraphQL */ `
  mutation StoreCustomer(
    $first_name: String, $last_name: String, $email: String, $phone: String,
    $location_id: Int, $language_id: Int,
    $care_budget: Float, $monthly_salary: Float, $commission_agent_salary: Float,
    $arrival_at: String,
    $visibility: String,
    $other_people_in_house: String,
    $internet: String,
    $gender: String,
    $patients: [PatientInputType],
    $customer_caregiver_wish: CustomerCaregiverWishInputType
  ) {
    StoreCustomer(
      first_name: $first_name, last_name: $last_name, email: $email, phone: $phone,
      location_id: $location_id, language_id: $language_id,
      care_budget: $care_budget, monthly_salary: $monthly_salary,
      commission_agent_salary: $commission_agent_salary,
      arrival_at: $arrival_at,
      visibility: $visibility,
      other_people_in_house: $other_people_in_house,
      internet: $internet,
      gender: $gender,
      patients: $patients,
      customer_caregiver_wish: $customer_caregiver_wish
    ) { id customer_id status }
  }
`;

const LOCATIONS_QUERY = /* GraphQL */ `
  query Locations($search: String!) {
    Locations(search: $search) { id zip_code location country_code }
  }
`;

// Resolve a Mamamia location_id from a German PLZ. Returns null if no
// match or no PLZ supplied — caller falls back to location_custom_text.
async function lookupLocationId(args: {
  endpoint: string;
  token: string;
  plz: string | null;
  fetchFn: typeof fetch;
}): Promise<number | null> {
  if (!args.plz) return null;
  try {
    const r = await mamamiaRequest<{
      Locations: Array<{ id: number; zip_code: string; location: string; country_code: string }>;
    }>({
      endpoint: args.endpoint,
      token: args.token,
      query: LOCATIONS_QUERY,
      variables: { search: args.plz },
      fetchFn: args.fetchFn,
    });
    // Exakte PLZ und DE — `search` matcht PRÄFIXE (Sonde 11.09.2026: '503'
    // liefert 50321 Brühl, 50354 Hürth, …). „Erster Treffer" hiess also, dass
    // eine unvollständige PLZ still eine fremde Stadt bekam; und ein
    // nicht-deutscher Treffer wäre ohnehin kein Einsatzort für uns
    // (Registry #65).
    return r.Locations.find(l => l.country_code === "DE" && l.zip_code === args.plz)?.id ?? null;
  } catch (_) {
    // Lookup failure is non-fatal — fallback to custom_text.
    return null;
  }
}

const STORE_JOB_OFFER = /* GraphQL */ `
  mutation StoreJobOffer(
    $customer_id: Int, $service_agency_id: Int,
    $title: String, $description: String,
    $salary_offered: Float, $salary_commission: Float,
    $visibility: String,
    $arrival_at: String
  ) {
    StoreJobOffer(
      customer_id: $customer_id, service_agency_id: $service_agency_id,
      title: $title, description: $description,
      salary_offered: $salary_offered, salary_commission: $salary_commission,
      visibility: $visibility,
      arrival_at: $arrival_at
    ) { id job_offer_id title status }
  }
`;

// Panel-only mutation (nie ma jej na agency /graphql) — mirror portalowego
// tokenu na rekord klienta w Mamamii, żeby zespół MM mógł wejść po tokenie do
// portalu klienta (?token=…) i pomóc wypełnić formularz pacjenta.
const UPDATE_CUSTOMER_TOKEN = /* GraphQL */ `
  mutation UpdateCustomerToken($id: Int!, $token: String) {
    UpdateCustomerToken(id: $id, token: $token) { id token }
  }
`;

// Primundus ServiceAgency id w Mamamia — per-tenant, zawsze z env.
//   beta.mamamia.app:           id = 18 (Primundus beta, used by STAGING)
//   backend.prod.mamamia.app:   id = 3  (Primundus prod, used by PROD)
// IDs są per-tenant — beta i prod to oddzielne bazy. Dla switch'a
// środowiska: query `{ ServiceAgency { id name } }` żeby potwierdzić
// aktualny id (singleton — zwraca rekord przypisany do zalogowanego
// agency user'a).
//
// MUST be set as Supabase secret per environment:
//   prod:    MAMAMIA_AGENCY_ID=3
//   staging: MAMAMIA_AGENCY_ID=18
// Throw on missing per Święta zasada nr 1 (NO SOFT FALLBACKS) — wrong
// agency_id silently routes new customers to wrong tenant.
//
// Read lazily (NOT at module load) so test files can import this module
// without needing the env var, and so cold-start errors surface in the
// onboard request handler (visible to the caller) rather than blowing
// up the function before any traffic arrives.
export function loadPrimundusAgencyId(): number {
  const raw = Deno.env.get("MAMAMIA_AGENCY_ID");
  const parsed = raw ? parseInt(raw, 10) : NaN;
  if (!Number.isFinite(parsed)) {
    throw new Error(
      "MAMAMIA_AGENCY_ID env var required (3 for prod Mamamia tenant, 18 for staging/beta tenant)",
    );
  }
  return parsed;
}

// Best-effort push tokenu portalu na klienta w Mamamii (panel-only mutation,
// sesja agency Sanctum — ta sama ścieżka co inviteCaregiver). Cel: zespół MM
// może otworzyć portal klienta po tokenie i pomóc wypełnić formularz pacjenta.
// NIGDY nie rzuca — awaria panelu nie może zablokować wejścia do portalu.
async function pushCustomerToken(args: {
  panelBaseUrl: string;
  agencyEmail: string;
  agencyPassword: string;
  customerId: number;
  token: string;
  fetchFn: typeof fetch;
}): Promise<void> {
  try {
    const session = await loginAsAgency(
      { baseUrl: args.panelBaseUrl, fetchFn: args.fetchFn },
      args.agencyEmail,
      args.agencyPassword,
    );
    const res = await panelMutateAsCustomer<{ UpdateCustomerToken: { id: number; token: string | null } }>(
      { baseUrl: args.panelBaseUrl, fetchFn: args.fetchFn },
      session,
      UPDATE_CUSTOMER_TOKEN,
      { id: args.customerId, token: args.token },
      "UpdateCustomerToken",
    );
    // Log what Mamamia ECHOED BACK, not what we sent — that is the only proof
    // the value landed. "No error" alone doesn't distinguish a stored token
    // from a silently ignored one.
    console.log(
      `[onboard] token mirrored for customer ${args.customerId}: stored=${(res?.UpdateCustomerToken?.token ?? "").slice(0, 8)}… sent=${args.token.slice(0, 8)}…`,
    );
  } catch (e) {
    console.warn(
      `[onboard] pushCustomerToken failed for customer ${args.customerId}: ${(e as Error).message}`,
    );
  }
}

// Multi-Job (Variant A): pick the session's job_offer_id. With no jobId
// (every old token / link without &job) it's the lead's default job —
// identical to pre-multi-job behaviour. With a jobId we scope to that
// lead_jobs row IF it belongs to the lead (ownership via leadId); an
// unknown/foreign job_id falls back to the default (safe — never cross-lead;
// robust — stale deep-links don't break the portal).
// Kalendertag in Berlin als YYYY-MM-DD — so vergleicht lead_jobs.abreise (date).
function berlinTag(d: Date): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
}

async function resolveScopedJobOfferId(
  supabase: SupabaseLike,
  leadId: string,
  defaultJobOfferId: number,
  jobId: string | undefined,
  heute: string,
): Promise<number> {
  // Einstieg OHNE expliziten ?job=, Reihenfolge seit Registry #140:
  // 1. laufender oder nächster GEBUCHTER Job — wer betreut wird, sieht seinen
  //    Einsatz mit Anreise und Notfallnummer (Gebucht-Seite, #139). Vorher
  //    landeten Gebuchte auf der Suche nach dem Folgeeinsatz oder auf ihrem
  //    ersten, schon beendeten Job (prod 27.10.: 15 von 22). Die Suche
  //    erreichen sie über den Schritt „Folgeeinsatz“ der Seite.
  // 2. Opcja B (Dachs 8899, 2026-07-22): neuester 'geplant' aus lead_jobs —
  //    noch nicht gebuchte Kunden sehen den neuen Einsatz mit seinen
  //    Bewerbungen (der alte bleibt über ?view=jobs / ?job= erreichbar).
  // 3. Default-Job des Leads.
  // Fail-soft: jeder Fehler ⇒ nächste Stufe — der Portal-Eintritt darf NIE brechen.
  if (!jobId) {
    if (supabase.fetchCurrentBookedJob) {
      try {
        const booked = await supabase.fetchCurrentBookedJob(leadId, heute);
        if (booked && Number.isInteger(booked.mamamia_job_offer_id)) {
          return booked.mamamia_job_offer_id;
        }
      } catch (e) {
        console.warn(
          `[onboard] fetchCurrentBookedJob failed for lead ${leadId}: ${(e as Error).message} — trying planned job`,
        );
      }
    }
    if (!supabase.fetchNewestPlannedJob) return defaultJobOfferId;
    try {
      const planned = await supabase.fetchNewestPlannedJob(leadId);
      if (planned && Number.isInteger(planned.mamamia_job_offer_id)) {
        return planned.mamamia_job_offer_id;
      }
    } catch (e) {
      console.warn(
        `[onboard] fetchNewestPlannedJob failed for lead ${leadId}: ${(e as Error).message} — falling back to default job`,
      );
    }
    return defaultJobOfferId;
  }
  if (!supabase.fetchLeadJob) return defaultJobOfferId;
  // Best-effort: job_id only selects WHICH job to show. A lookup failure
  // (lead_jobs not yet migrated on this env, transient DB error, …) must NOT
  // break portal entry — onboard is the gateway. Any problem → degrade to the
  // lead's default job. Old tokens (no job_id) never reach here.
  try {
    const leadJob = await supabase.fetchLeadJob(jobId, leadId);
    if (leadJob && Number.isInteger(leadJob.mamamia_job_offer_id)) {
      return leadJob.mamamia_job_offer_id;
    }
    console.warn(
      `[onboard] job_id ${jobId} not found for lead ${leadId} — falling back to default job`,
    );
  } catch (e) {
    console.warn(
      `[onboard] fetchLeadJob failed for ${jobId}/${leadId}: ${(e as Error).message} — falling back to default job`,
    );
  }
  return defaultJobOfferId;
}

// ─── Main flow ─────────────────────────────────────────────────────────────

export async function onboardLead(opts: OnboardOptions): Promise<OnboardResult & { lead_id: string; email: string }> {
  const {
    leadToken, jobId, mirrorToken, secrets, supabase, fetchFn = globalThis.fetch, now = () => new Date(),
    sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  } = opts;

  // 1. Lookup lead
  const lead = await supabase.fetchLead(leadToken);
  if (!lead) {
    throw new Error("lead token expired or invalid");
  }

  // 2. Validate token not expired (defense in depth; fetchLead should filter too)
  if (lead.token_expires_at) {
    const expiresAt = new Date(lead.token_expires_at).getTime();
    if (expiresAt < now().getTime()) {
      throw new Error("lead token expired or invalid");
    }
  }

  // 3. Cache hit?
  if (lead.mamamia_customer_id && lead.mamamia_job_offer_id) {
    // Token rotated (lead-regenerate-token, any source) → refresh the mirror on
    // the Mamamia customer, otherwise MM staff keep the token from the FIRST
    // portal visit and their "open the customer's portal" link is dead.
    if (mirrorToken) {
      await pushCustomerToken({
        panelBaseUrl: secrets.mamamiaPanelUrl,
        agencyEmail: secrets.mamamiaAgencyEmail,
        agencyPassword: secrets.mamamiaAgencyPassword,
        customerId: lead.mamamia_customer_id,
        token: leadToken,
        fetchFn,
      });
    }
    return {
      customer_id: lead.mamamia_customer_id,
      job_offer_id: await resolveScopedJobOfferId(
        supabase, lead.id, lead.mamamia_job_offer_id, jobId, berlinTag(now()),
      ),
      lead_id: lead.id,
      email: lead.email,
    };
  }

  // 3b. Claim (Registry #54): przeglądarka (redirect z kalkulatora) i
  //     send-scheduled-emails (Empfehlungs-Mail) wołają onboard w tej samej
  //     sekundzie; bez claimu oba robią cache-miss → DWÓCH klientów w MM
  //     (prod 2026-09-07: 10693 + 10694, MM nie ma delete). Przegrany czeka
  //     na wynik zwycięzcy i zwraca go jak cache-hit.
  if (supabase.claimOnboarding) {
    const staleBefore = new Date(now().getTime() - CLAIM_STALE_MS).toISOString();
    const claimed = await supabase.claimOnboarding(lead.id, staleBefore);
    if (!claimed) {
      const done = await waitForOnboarded(supabase, leadToken, sleep);
      if (!done) throw new Error("onboarding in progress");
      console.log(`[onboard] lead ${lead.id}: joined concurrent onboard → customer ${done.mamamia_customer_id}`);
      return {
        customer_id: done.mamamia_customer_id,
        job_offer_id: await resolveScopedJobOfferId(
          supabase, done.id, done.mamamia_job_offer_id, jobId, berlinTag(now()),
        ),
        lead_id: done.id,
        email: done.email,
      };
    }
  }

  try {
    return await createCustomerAndJob({ lead, leadToken, jobId, secrets, supabase, fetchFn, now });
  } catch (e) {
    // Błąd → zwolnij claim, żeby odświeżenie strony mogło spróbować od razu
    // (inaczej 2 min blokady z "onboarding in progress").
    if (supabase.claimOnboarding) {
      try { await supabase.updateLead(lead.id, { mamamia_onboarding_started_at: null }); } catch { /* best-effort */ }
    }
    throw e;
  }
}

async function waitForOnboarded(
  supabase: SupabaseLike,
  leadToken: string,
  sleep: (ms: number) => Promise<void>,
): Promise<(Lead & { mamamia_customer_id: number; mamamia_job_offer_id: number }) | null> {
  for (let i = 0; i < WAIT_MAX_POLLS; i++) {
    await sleep(WAIT_POLL_MS);
    const l = await supabase.fetchLead(leadToken);
    if (l?.mamamia_customer_id && l.mamamia_job_offer_id) {
      return l as Lead & { mamamia_customer_id: number; mamamia_job_offer_id: number };
    }
  }
  return null;
}

async function createCustomerAndJob(args: {
  lead: Lead;
  leadToken: string;
  jobId?: string;
  secrets: OnboardSecrets;
  supabase: SupabaseLike;
  fetchFn: typeof fetch;
  now: () => Date;
}): Promise<OnboardResult & { lead_id: string; email: string }> {
  const { lead, leadToken, jobId, secrets, supabase, fetchFn, now } = args;

  // 4. Login as agency (cached)
  const agencyToken = await getOrRefreshAgencyToken({
    authEndpoint: secrets.mamamiaAuthEndpoint,
    email: secrets.mamamiaAgencyEmail,
    password: secrets.mamamiaAgencyPassword,
    fetchFn,
  });

  // 5. Resolve location_id — primarily from lead.patient_zip (set during
  //    Primundus stage-B "Betreuung beauftragen" form), with formularDaten
  //    fallback. Lookup is best-effort: in MVP stage B never runs, so PLZ is
  //    null and we ship StoreCustomer without location_id; patient form save
  //    propagates location via UpdateCustomer (Bug #13 refactor).
  const plz = extractPlzFromLead(lead);
  const locationId = await lookupLocationId({
    endpoint: secrets.mamamiaEndpoint,
    token: agencyToken,
    plz,
    fetchFn,
  });

  // 6. StoreCustomer — minimal payload (Bug #13: no UX-fake defaults)
  const nowISO = now().toISOString();
  const customerInput = buildCustomerInput(lead, locationId, nowISO);

  const customerResp = await mamamiaRequest<{
    StoreCustomer: { id: number; customer_id: string; status: string };
  }>({
    endpoint: secrets.mamamiaEndpoint,
    token: agencyToken,
    query: STORE_CUSTOMER,
    variables: customerInput as unknown as Record<string, unknown>,
    fetchFn,
  });

  const mamamiaCustomerId = customerResp.StoreCustomer.id;
  const careBudget = lead.kalkulation?.bruttopreis ?? null;
  const fd = lead.kalkulation?.formularDaten ?? {};

  // 7. StoreJobOffer — arrival_at must match Customer.arrival_at (set above)
  const arrivalAt = computeArrivalDate(lead.care_start_timing, nowISO);
  const title = buildJobOfferTitle(lead);

  const joResp = await mamamiaRequest<{
    StoreJobOffer: { id: number; job_offer_id: string; title: string; status: string };
  }>({
    endpoint: secrets.mamamiaEndpoint,
    token: agencyToken,
    query: STORE_JOB_OFFER,
    variables: {
      customer_id: mamamiaCustomerId,
      service_agency_id: loadPrimundusAgencyId(),
      title,
      // Portal-Leads (Registry #43): der Kontextblock aus der Portal-Mail
      // (Beziehung, Lebenssituation, Dauer, Zimmer, Gewicht, Krankheiten …)
      // — die Agentur sieht die Details ab der ersten Minute im Job.
      description: typeof fd?.portal_details === "string" && fd.portal_details
        ? `Auto-created from Primundus kostenrechner\n\n${fd.portal_details}`
        : "Auto-created from Primundus kostenrechner",
      salary_offered: careBudget,
      salary_commission: 0,     // keine SA-Provision (300 → 10 am 2026-05-11, 10 → 0 am 2026-09-24)
      visibility: "public",
      arrival_at: arrivalAt,
    },
    fetchFn,
  });

  const mamamiaJobOfferId = joResp.StoreJobOffer.id;

  // 7. Persist cache in Supabase
  await supabase.updateLead(lead.id, {
    mamamia_customer_id: mamamiaCustomerId,
    mamamia_job_offer_id: mamamiaJobOfferId,
    // Kein mamamia_user_token mehr: das war der Agentur-Token von Mamamia, nie
    // gelesen — und über den offenen Anon-Zugriff auf leads für jeden lesbar.
    mamamia_onboarded_at: now().toISOString(),
  });

  // 8. Mirror the portal token onto the Mamamia customer (best-effort, panel-only)
  //    so MM staff can open the customer's portal and help fill the patient form.
  await pushCustomerToken({
    panelBaseUrl: secrets.mamamiaPanelUrl,
    agencyEmail: secrets.mamamiaAgencyEmail,
    agencyPassword: secrets.mamamiaAgencyPassword,
    customerId: mamamiaCustomerId,
    token: leadToken,
    fetchFn,
  });

  return {
    customer_id: mamamiaCustomerId,
    job_offer_id: await resolveScopedJobOfferId(
      supabase, lead.id, mamamiaJobOfferId, jobId, berlinTag(now()),
    ),
    lead_id: lead.id,
    email: lead.email,
  };
}

// Build session payload ready for JWT signing (used by handler after onboarding)
export function sessionPayloadFromResult(
  result: OnboardResult & { lead_id: string; email: string },
): SessionPayload {
  return {
    customer_id: result.customer_id,
    job_offer_id: result.job_offer_id,
    lead_id: result.lead_id,
    email: result.email,
  };
}

// ─── Admin-Resync (Registry #55) ─────────────────────────────────────────────
// Der Kostenrechner-Admin korrigiert Kalkulator-Angaben eines Leads (Fall
// Rapp: „Ehepaar“ war eine Portal-Annahme, es ist EINE Person). Supabase ist
// dann die Wahrheit, der Mamamia-Kunde (cache-hit, nie wieder angefasst) läuft
// auseinander. Dieser Pfad schreibt NUR die Felder nach Mamamia, die der Admin
// tatsächlich geändert hat (`felder`) — alles andere (Patientenbogen des
// Kunden, Agentur-Einstellungen wie germany_skill=level_4, Wish-Freitexte)
// bleibt unangetastet. Mamamia-Semantik, auf die hier alles aufbaut:
//   • patients[] ist REPLACE per id — fehlende id = Patient gelöscht (der
//     einzige Löschweg, es gibt keine DeletePatient-Mutation); Scalars eines
//     Stubs {id, …} werden gemergt (gesendet = überschrieben, weggelassen =
//     bleibt). tool_ids MÜSSEN je Stub zurück (gotcha #13b), equipment_ids
//     ebenfalls (omitted ⇒ Wipe, gotcha #3).
//   • customer_caregiver_wish ist REPLACE pro Objekt ⇒ gelesenen Wish komplett
//     zurückreichen (ohne id/customer_id/customer, ohne null-Werte) und nur
//     den geänderten Key überlagern.
//   • Nicht gesendete Mutation-Args lassen den Rest unangetastet (live belegt:
//     mamamia-proxy updateJobDescription, Customer 8506); `variables` werden
//     daher per `if (x !== undefined)` gebaut — ein `null` würde gesendet und
//     z. B. care_budget nullen (JSON.stringify lässt nur undefined weg).
//   • Neue Patienten ohne id verlieren still Scalars (gotcha #4) ⇒ nach einem
//     1→2 zweiter Pass mit der neuen id.

export const RESYNC_FELDER = [
  "betreuung_fuer",
  "pflegegrad",
  "mobilitaet",
  "nachteinsaetze",
  "weitere_personen",
  "deutschkenntnisse",
  "fuehrerschein",
  "geschlecht",
] as const;
export type ResyncFeld = typeof RESYNC_FELDER[number];

// Felder, die Patienten-Rows anfassen. Bei >2 Patienten in MM (von der
// Agentur per Hand ergänzt) verweigern wir — wir überschreiben keinen Dritten
// blind und kürzen keine Liste, die wir nicht kennen.
const PER_PATIENT_FELDER: ReadonlySet<string> = new Set([
  "betreuung_fuer", "pflegegrad", "mobilitaet", "nachteinsaetze",
]);

export class ResyncConflictError extends Error {
  patientIds: number[];
  constructor(patientIds: number[]) {
    super(`Mamamia-Kunde hat ${patientIds.length} Patienten (${patientIds.join(", ")}) — Personenzahl/Patientenfelder nur im MM-Panel ändern`);
    this.name = "ResyncConflictError";
    this.patientIds = patientIds;
  }
}

export interface ResyncResult {
  patients_before: number;
  patients_after: number;
  removed_ids: number[];
  felder: string[];
  /* Nur im Identitaets-Zweig (Vermittler + details). Traegt den Zustand des
     Kunden VOR und NACH dem Schreiben — die Antwort des Aufrufs ist damit
     zugleich der Beweis: der Proxy liest keine Kontaktpersonen, das Agentur-
     Passwort liest niemand aus. Beide Schluessel sind BEDINGT gesetzt, nie
     `undefined` — assertEquals unterscheidet das. */
  identity?: { before: unknown; after?: unknown; hinweis?: string };
  identity_error?: string;
  /* Nur mit `jobPreis` (Registry #113): Ergebnis für den Preis des Jobs. */
  job?: JobPreisErgebnis;
  /* Nur mit `notiz` (Registry #113): Notiz in den Kunden-Aktivitäten. Best effort —
     ein Fehler hier macht den Abgleich nicht rückgängig und nicht zum Fehler. */
  notiz?: "gespeichert" | "fehler";
  notiz_error?: string;
}

interface ResyncPatientRow {
  id: number;
  care_level: number | null;
  mobility_id: number | null;
  lift_id: number | null;
  night_operations: string | null;
  tools: Array<{ id: number }> | null;
}

interface ResyncReadData {
  Customer: {
    id: number;
    status?: string | null;
    equipments: Array<{ id: number }> | null;
    location_id: number | null;
    customer_contract: { location_id: number | null } | null;
    patients: ResyncPatientRow[] | null;
    customer_caregiver_wish: Record<string, unknown> | null;
  } | null;
}

// Alle Keys von CaregiverWishInput (types.ts) — der Wish ist REPLACE pro
// Objekt, ein nicht gelesener Key wäre nach dem Zurückreichen weg.
const RESYNC_READ = /* GraphQL */ `
  query ResyncCustomer($id: Int!) {
    Customer(id: $id) {
      id status
      equipments { id }
      location_id
      customer_contract { location_id }
      patients { id care_level mobility_id lift_id night_operations tools { id } }
      customer_caregiver_wish {
        is_open_for_all gender germany_skill alternative_germany_skill
        driving_license driving_license_gearbox smoking shopping
        shopping_be_done shopping_be_done_de shopping_be_done_en shopping_be_done_pl
        tasks tasks_de tasks_en tasks_pl
        night_operations night_operations_de night_operations_en night_operations_pl
        other_wishes other_wishes_de other_wishes_en other_wishes_pl
      }
    }
  }
`;

// Alle Variablen nullable ohne Default — nicht gesetzte werden nicht
// mitgesendet und lassen das Feld in Mamamia unangetastet.
const RESYNC_CUSTOMER = /* GraphQL */ `
  mutation ResyncCustomer(
    $id: Int
    $patients: [PatientInputType]
    $equipment_ids: [Int]
    $other_people_in_house: String
    $customer_caregiver_wish: CustomerCaregiverWishInputType
    $care_budget: Float
    $monthly_salary: Float
    # Detailfelder aus dem Vermittler-Anhang (Registry #60). Sie stehen
    # laengst in der Mutation des Patientenbogens (mamamia-proxy) — hier
    # fehlten sie nur, weil dieser schmale Pfad sie nie brauchte.
    $pets: String
    $is_pet_dog: Boolean
    $is_pet_cat: Boolean
    $is_pet_other: Boolean
    $accommodation: String
    $day_care_facility: String
    $has_family_near_by: String
  ) {
    UpdateCustomer(
      id: $id
      patients: $patients
      equipment_ids: $equipment_ids
      other_people_in_house: $other_people_in_house
      customer_caregiver_wish: $customer_caregiver_wish
      care_budget: $care_budget
      monthly_salary: $monthly_salary
      pets: $pets
      is_pet_dog: $is_pet_dog
      is_pet_cat: $is_pet_cat
      is_pet_other: $is_pet_other
      accommodation: $accommodation
      day_care_facility: $day_care_facility
      has_family_near_by: $has_family_near_by
    ) { id customer_id }
  }
`;

/* ─── Jobpreis nachziehen (Registry #113) ──────────────────────────────────
   Der Preis, den der Kunde sieht (leads.kalkulation.bruttopreis), muss auch der
   Preis des Jobs in Mamamia sein — sonst suchen SA-Portal und Pflegekräfte mit
   dem alten Preis (Martin 06.10.2026, Kunde 11228: Portal 2.800 €, Job 2.600 €).
   `budget` im Resync setzte bisher nur care_budget/monthly_salary am KUNDEN;
   das SA-Portal und die Bewerbungen lesen aber JobOffer.salary_offered.

   Weg und Felder 1:1 wie das SA-Portal („Job bearbeiten",
   mamamia-sadash JobOfferController::update, täglich produktiv):
   Fetch-Merge — UpdateJobOffer verlangt bei JEDEM Update customer_id + title +
   salary_offered + arrival_at; visibility und die CGA-Liste MÜSSEN mit, sonst
   leert Mamamia die Liste (QA 02.09., Job 35894); departure_at nur, wenn
   gesetzt; description wird nicht gesendet (bleibt). Geändert wird nur
   salary_offered. Gebuchter Job (final_confirmation ohne rejected_at): nichts
   anfassen — die Buchung hat ihren eigenen Preis.

   Registry #204 — Entwurf (Kunde `draft`, Bogen noch nie gespeichert): Mamamia
   liefert für dessen Job IMMER visibility "hide" und merkt sich die gewollte
   Sichtbarkeit getrennt (temp_visibility; beta 14.12.2026, Job 34469). Das
   gelesene "hide" zurückzuschreiben überschreibt genau diesen Merker — nach dem
   ersten Speichern des Bogens ist der Kunde `active`, der Job bleibt verborgen:
   keine Agentur sieht ihn, Einladen scheitert mit „Unauthorized", das SA-Portal
   sortiert ihn in die Historie (prod 14.12.2026, Kunde 12351). Für einen
   Entwurf geht deshalb die Sichtbarkeit raus, die er nach dem Speichern haben
   soll: mit CGA-Liste public_limited, sonst public (Regel wie
   mamamia-proxy/wiederOeffnen.ts:jobOeffnenVariablen). */
const RESYNC_JOB_READ = /* GraphQL */ `
  query ResyncJobRead($id: Int!) {
    JobOffer(id: $id) {
      id customer_id title salary_offered salary_commission
      arrival_at departure_at visibility
      visible_caregiver_agencies { id }
      final_confirmation { id rejected_at }
    }
  }
`;

const RESYNC_JOB_PREIS = /* GraphQL */ `
  mutation ResyncJobPreis(
    $id: Int!, $customer_id: Int, $title: String,
    $salary_offered: Float, $salary_commission: Float,
    $arrival_at: String, $departure_at: String, $visibility: String,
    $visible_caregiver_agency_ids: [Int]
  ) {
    UpdateJobOffer(
      id: $id, customer_id: $customer_id, title: $title,
      salary_offered: $salary_offered, salary_commission: $salary_commission,
      arrival_at: $arrival_at, departure_at: $departure_at, visibility: $visibility,
      visible_caregiver_agency_ids: $visible_caregiver_agency_ids
    ) { id salary_offered visibility }
  }
`;

interface JobPreisRead {
  JobOffer: {
    id: number;
    customer_id: number;
    title: string | null;
    salary_offered: number | null;
    salary_commission: number | null;
    arrival_at: string | null;
    departure_at: string | null;
    visibility: string | null;
    visible_caregiver_agencies?: Array<{ id: number }> | null;
    final_confirmation?: { id: number; rejected_at: string | null } | null;
  } | null;
}

export interface JobPreisErgebnis {
  /** aktualisiert | unveraendert (Preis stimmt schon) | gebucht (nicht angefasst)
   *  | ohne_anreise (kein arrival_at — Mamamia verlangt es, nicht raten) */
  status: "aktualisiert" | "unveraendert" | "gebucht" | "ohne_anreise";
  job_offer_id: number;
  alt: number | null;
  neu: number;
}

const nurDatum = (v: string | null | undefined) => (v ? v.slice(0, 10) : null);

export async function jobPreisNachziehen(args: {
  jobOfferId: number;
  preis: number;
  token: string;
  endpoint: string;
  fetchFn: typeof fetch;
  /** Kunde ist `draft` — siehe Registry #204 oben. */
  entwurf?: boolean;
}): Promise<JobPreisErgebnis> {
  const { jobOfferId, preis, token, endpoint, fetchFn, entwurf } = args;
  const job = (await mamamiaRequest<JobPreisRead>({
    endpoint, token, query: RESYNC_JOB_READ, variables: { id: jobOfferId }, fetchFn,
  })).JobOffer;
  if (!job) throw new Error(`JobOffer ${jobOfferId} nicht gefunden`);
  const alt = job.salary_offered ?? null;
  const basis = { job_offer_id: jobOfferId, alt, neu: preis };
  if (job.final_confirmation && !job.final_confirmation.rejected_at) return { status: "gebucht", ...basis };
  if (alt !== null && Math.round(alt) === Math.round(preis)) return { status: "unveraendert", ...basis };
  const anreise = nurDatum(job.arrival_at);
  if (!anreise) return { status: "ohne_anreise", ...basis };

  const vars: Record<string, unknown> = {
    id: jobOfferId,
    customer_id: job.customer_id,
    title: job.title,
    salary_offered: preis,
    salary_commission: job.salary_commission,
    arrival_at: anreise,
  };
  const cga = (job.visible_caregiver_agencies ?? []).map((a) => a.id).filter((id) => Number.isInteger(id) && id > 0);
  if (cga.length) vars.visible_caregiver_agency_ids = cga;
  // ponytail: ein Entwurf, dessen Job jemand bewusst verbergen wollte, wird so
  // beim Aktivieren sichtbar — exakt wäre temp_visibility zu lesen (auf prod
  // als GraphQL-Feld nicht belegt; erst dort prüfen, dann umstellen).
  vars.visibility = entwurf && job.visibility === "hide"
    ? (cga.length ? "public_limited" : "public")
    : job.visibility;
  const abreise = nurDatum(job.departure_at);
  if (abreise) vars.departure_at = abreise;

  await mamamiaRequest<{ UpdateJobOffer: { id: number } }>({
    endpoint, token, query: RESYNC_JOB_PREIS, variables: vars, fetchFn,
  });
  return { status: "aktualisiert", ...basis };
}

/* Notiz in den Kunden-Aktivitäten (Registry #113, Martin 06.10.2026: „Anfrage
   erneut gemacht und Angebot aktualisiert" muss in der SA-Historie stehen — zentral
   in Mamamia, keine Ablage daneben). Derselbe Weg wie das SA-Portal für Notizen und
   für „💶 Angebot angepasst" (mamamia-sadash CustomerNoteController::store,
   OfferAdjustController): StoreCustomerSaContact mit contact "note_only". Der Text
   kommt vom Kostenrechner, die Zeile zum Job hängt diese Funktion an. */
const RESYNC_NOTIZ = /* GraphQL */ `
  mutation StoreCustomerSaContact($customer_id: Int, $contact: String, $message: String) {
    StoreCustomerSaContact(customer_id: $customer_id, contact: $contact, message: $message) { id }
  }
`;

const euroDe = (n: number) => `${new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 }).format(Math.round(n))} €`;

export function notizJobZeile(job: JobPreisErgebnis | undefined): string {
  if (!job) return "";
  switch (job.status) {
    case "aktualisiert": return ` — Job in Mamamia: ${job.alt != null ? euroDe(job.alt) : "–"} → ${euroDe(job.neu)}`;
    case "unveraendert": return ` — Job hatte schon ${euroDe(job.neu)}`;
    case "gebucht": return " — Job ist gebucht, Preis dort nicht geändert";
    case "ohne_anreise": return " — Job ohne Anreisedatum, Preis dort nicht geändert";
  }
}

/* ─── Identitaet eines Vermittler-Falls (Registry #67) ────────────────────
   Beim Vermittler traegt der Mamamia-Kunde bisher den Ansprechpartner der
   Agentur — bei Pflegena acht Mal "Bernd Walde". Diese Mutation setzt den
   Haushalt: Customer-Name, die Patienten-Contract-Zeile (Anrede, Name,
   Strasse, PLZ/Ort, Einsatzort) und den Vermittler als Kontaktperson.

   Form 1:1 aus _shared/acceptanceSync.ts (UPDATE_CUSTOMER_CONTRACT +
   Variablenbau) — dort seit 07/2026 auf beiden Tenants produktiv.

   ZWEITE Mutation, nicht in die Detail-Mutation gemischt: Kontaktzeilen
   sind Kosmetik, und eine von Mamamia abgelehnte Adresse darf den
   funktionierenden Detail-Sync nicht mitreissen (Registry #52). */
const RESYNC_IDENTITAET = /* GraphQL */ `
  mutation ResyncIdentitaet(
    $id: Int
    $patients: [PatientInputType]
    $equipment_ids: [Int]
    $first_name: String
    $last_name: String
    $patient_contracts: [CustomerContractInputType]
    $customer_contacts: [CustomerContactInputType]
  ) {
    UpdateCustomer(
      id: $id
      patients: $patients
      equipment_ids: $equipment_ids
      first_name: $first_name
      last_name: $last_name
      patient_contracts: $patient_contracts
      customer_contacts: $customer_contacts
    ) { id customer_id }
  }
`;

/* Eigenes Read-Query, NUR im Identitaets-Zweig. Bewusst NICHT in
   RESYNC_READ: das laeuft bei JEDEM Resync, auch bei den Admin-
   Preiskorrekturen (Registry #55) — ein Feld, das prod nicht kennt, legte
   dort alles lahm.

   Selektiert wird deshalb nur, was prod heute schon taeglich liest (Proxy
   GET_CUSTOMER bei jedem Portalbesuch, mamamia-proxy/operations.ts):
   der SINGULARE customer_contract. Die Flags (contact_type/is_same_as_*) werden geschrieben, hier aber
   nicht gelesen. */
const RESYNC_IDENTITY_READ = /* GraphQL */ `
  query ResyncIdentity($id: Int!) {
    Customer(id: $id) {
      id first_name last_name status location_id
      patients { id tools { id } }
      equipments { id }
      customer_contract {
        salutation first_name last_name phone email
        street_number zip_code city location_id
      }
      customer_contacts { salutation first_name last_name email }
    }
  }
`;

interface IdentityContactRow {
  salutation?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  [k: string]: unknown;
}
interface IdentityReadData {
  Customer: {
    id: number;
    first_name: string | null;
    last_name: string | null;
    status: string | null;
    location_id: number | null;
    patients: Array<{ id: number; tools: Array<{ id: number }> | null }> | null;
    equipments: Array<{ id: number }> | null;
    customer_contract: IdentityContactRow | null;
    customer_contacts: IdentityContactRow[] | null;
  } | null;
}

/* Mamamia kennt nur "Mr."/"Mrs.", der Parser liefert "Herr"/"Frau".
   Unbekannt ⇒ weglassen — mapSalutation() defaultet still auf "Mr." und
   waere hier eine erfundene Angabe (Święta zasada nr 1). */
function anredeNachMamamia(anrede: string | null | undefined): "Mr." | "Mrs." | undefined {
  const v = (anrede ?? "").trim().toLowerCase();
  if (v === "herr") return "Mr.";
  if (v === "frau") return "Mrs.";
  return undefined;
}

/* Gehoert eine bestehende Zeile UNS? patient_contracts und
   customer_contacts sind REPLACE — was ein Mensch im Panel eingetragen
   hat, darf ein Automat nicht ueberschreiben.

   Das Praedikat ist bewusst "gehoert uns", nicht "ist gleich unserem
   Wert": eine von uns verursachte "Walde"-Zeile (alter Patientenbogen
   oder ein Spiegel) hat einen anderen Namen als der Patient und waere
   sonst fuer immer eingefroren. Vorname ZUSAETZLICH, damit eine von Hand
   korrigierte Zeile (Nachname gelassen, Vorname berichtigt) fremd bleibt. */
function zeileGehoertUns(
  row: IdentityContactRow | null | undefined,
  lead: Lead,
): boolean {
  if (!row) return true;
  const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const passt = (wert: unknown, unsere: Array<string | null | undefined>) => {
    const w = norm(wert);
    return w === "" || unsere.some((u) => norm(u) === w);
  };
  return passt(row.last_name, [lead.patient_nachname, lead.nachname])
    && passt(row.first_name, [lead.patient_vorname, lead.vorname]);
}

type PatientStub = Record<string, unknown> & { id?: number; tool_ids: number[] };

function toolIdsOf(p: ResyncPatientRow): number[] {
  return (p.tools ?? []).map((t) => t.id);
}

export async function resyncCustomerFromLead(args: {
  lead: Lead;
  felder: readonly string[];
  budget?: number;
  /** Zusaetzlich die preisfreien Detailfelder aus dem Anhang mitschicken
   *  (Groesse, Inkontinenz, Tiere, Wohnung, Rauchen, Getriebe,
   *  Pflegedienst, Familie in der Naehe) — Registry #60. Unabhaengig von
   *  `felder`: das sind keine Kalkulator-Angaben und werden nicht gediffed,
   *  sie stehen einfach im Dokument oder eben nicht. */
  details?: boolean;
  /** Registry #113: `budget` zusätzlich als Preis des Jobs
   *  (lead.mamamia_job_offer_id) setzen — Weg wie das SA-Portal, siehe
   *  jobPreisNachziehen. Ohne `budget` wirkungslos. */
  jobPreis?: boolean;
  /** Registry #113: Text für eine Notiz in den Kunden-Aktivitäten (Weg wie das
   *  SA-Portal); die Zeile zum Job wird angehängt. Best effort. */
  notiz?: string;
  secrets: OnboardSecrets;
  fetchFn?: typeof fetch;
}): Promise<ResyncResult> {
  const { lead, felder, budget, details, jobPreis, notiz, secrets, fetchFn = globalThis.fetch } = args;
  const customerId = lead.mamamia_customer_id;
  if (!customerId) throw new Error("lead not onboarded (no mamamia_customer_id)");
  const fd = lead.kalkulation?.formularDaten;
  if (!fd) throw new Error("lead has no kalkulation.formularDaten");
  const has = (k: ResyncFeld) => felder.includes(k);

  // Präsenz-Check VOR den Mappern — die defaulten still (mobility 1, care 2,
  // night 'no', other_people 'no'); ein fehlender Wert darf nicht als
  // „Korrektur“ nach Mamamia laufen (Święta zasada 1). pflegegrad 0 = „Keine“
  // ist ein gültiger Wert und MUSS passieren.
  for (const k of ["betreuung_fuer", "mobilitaet", "nachteinsaetze", "weitere_personen"] as const) {
    if (has(k) && (fd[k] == null || fd[k] === "")) {
      throw new Error(`formularDaten.${k} fehlt — Resync verweigert (kein Soft-Default)`);
    }
  }
  if (has("pflegegrad")) {
    const v = fd.pflegegrad;
    if (!(typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 5)) {
      throw new Error(`formularDaten.pflegegrad ungültig (${JSON.stringify(v)}) — Resync verweigert`);
    }
  }
  if (has("deutschkenntnisse")) mapGermanySkill(fd); // wirft bei unbekanntem Wert (z. B. sehr-gut-sa)

  const agencyToken = await getOrRefreshAgencyToken({
    authEndpoint: secrets.mamamiaAuthEndpoint,
    email: secrets.mamamiaAgencyEmail,
    password: secrets.mamamiaAgencyPassword,
    fetchFn,
  });
  const read = async () => {
    const data = await mamamiaRequest<ResyncReadData>({
      endpoint: secrets.mamamiaEndpoint,
      token: agencyToken,
      query: RESYNC_READ,
      variables: { id: customerId },
      fetchFn,
    });
    const patients = [...(data.Customer?.patients ?? [])].sort((a, b) => a.id - b.id);
    return { data, patients };
  };
  const first = await read();
  const existing = first.patients;
  const equipmentIds = (first.data.Customer?.equipments ?? []).map((e) => e.id);

  if (existing.length > 2 && felder.some((k) => PER_PATIENT_FELDER.has(k))) {
    throw new ResyncConflictError(existing.map((p) => p.id));
  }

  // (a) Stubs aus dem Read — Liste unverändert, tools preserved.
  let patients: PatientStub[] = existing.map((p) => ({ id: p.id, tool_ids: toolIdsOf(p) }));
  let removed: number[] = [];
  let clone: PatientStub | null = null;

  // (b) betreuung_fuer ändert die LISTE.
  if (has("betreuung_fuer")) {
    const target = fd.betreuung_fuer === "ehepaar" ? 2 : 1;
    if (target === 1 && patients.length > 1) {
      removed = patients.slice(1).map((p) => p.id as number);
      patients = patients.slice(0, 1);
    } else if (target === 2 && patients.length === 1) {
      // Klon des GELESENEN Patienten 1 (nicht aus fd — der Kunde kann p1 im
      // Patientenbogen längst geändert haben). Nulls weglassen: für einen
      // neuen Patienten ist „nicht gesetzt“ dasselbe wie null.
      const p1 = existing[0];
      clone = { tool_ids: toolIdsOf(p1) };
      if (p1.care_level != null) clone.care_level = p1.care_level;
      if (p1.mobility_id != null) clone.mobility_id = p1.mobility_id;
      if (p1.lift_id != null) clone.lift_id = p1.lift_id;
      if (p1.night_operations != null) clone.night_operations = p1.night_operations;
      patients.push(clone);
    } else if (patients.length === 0) {
      throw new Error("Mamamia-Kunde hat keine Patienten — Personenzahl nicht korrigierbar");
    }
  }

  // (c) Per-Patient-Felder auf JEDES Element der Liste aus (b).
  // ponytail: Kalkulator kennt EINE Person, p2 erbt — wie Onboard.
  const applyPerPatient = (p: PatientStub): PatientStub => {
    if (has("pflegegrad")) p.care_level = mapCareLevel(fd);
    if (has("mobilitaet")) {
      const m = mapMobilityToId(fd);
      p.mobility_id = m;
      p.lift_id = mapLiftId(m);
      p.tool_ids = mapToolIds(m);
    }
    if (has("nachteinsaetze")) p.night_operations = mapNightOperations(fd);
    return p;
  };
  const detail = details
    ? detailFelderNachMamamia(fd as unknown as Record<string, unknown>)
    : { customer: {}, patient: {}, wish: {} };
  /* Die Detailfelder gelten fuer JEDEN Patienten-Stub — der Kalkulator
     kennt eine Person, und beim Ehepaar hat das Dokument keine getrennten
     Angaben. Dieselbe Regel wie bei den Per-Patient-Feldern oben. */
  patients = patients.map((p) => ({ ...applyPerPatient(p), ...detail.patient }));

  const vars: Record<string, unknown> = { id: customerId, patients, equipment_ids: equipmentIds };
  Object.assign(vars, detail.customer);
  if (has("weitere_personen")) vars.other_people_in_house = mapOtherPeopleInHouse(fd);
  if (has("deutschkenntnisse") || has("fuehrerschein") || has("geschlecht") || Object.keys(detail.wish).length) {
    const wish: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(first.data.Customer?.customer_caregiver_wish ?? {})) {
      if (v != null && k !== "id" && k !== "customer_id" && k !== "customer") wish[k] = v;
    }
    if (has("deutschkenntnisse")) wish.germany_skill = mapGermanySkill(fd);
    if (has("fuehrerschein")) wish.driving_license = mapDrivingLicense(fd);
    if (has("geschlecht")) wish.gender = mapGender(fd) ?? "not_important";
    Object.assign(wish, detail.wish);
    vars.customer_caregiver_wish = wish;
  }
  if (budget !== undefined) {
    vars.care_budget = budget;
    vars.monthly_salary = budget;
  }

  const mutate = (variables: Record<string, unknown>) =>
    mamamiaRequest<{ UpdateCustomer: { id: number } }>({
      endpoint: secrets.mamamiaEndpoint,
      token: agencyToken,
      query: RESYNC_CUSTOMER,
      variables,
      fetchFn,
    });
  await mutate(vars);

  let after = patients.length;
  if (clone) {
    // Zweiter Pass (gotcha #4): der neue Patient hat jetzt eine id — Scalars
    // erneut mit id senden, sonst fehlen night_operations & Co. still.
    const now = (await read()).patients;
    after = now.length;
    const known = new Set(existing.map((p) => p.id));
    const fresh = now.find((p) => !known.has(p.id));
    if (fresh) {
      const pass2: PatientStub[] = now.map((p) =>
        known.has(p.id)
          ? { id: p.id, tool_ids: toolIdsOf(p) }
          : applyPerPatient({ ...clone, id: p.id, tool_ids: clone!.tool_ids })
      );
      await mutate({ id: customerId, patients: pass2, equipment_ids: equipmentIds });
    } else {
      console.warn(`[onboard] resync customer=${customerId}: zweiter Patient nach Mutation nicht sichtbar (patients=${now.length})`);
    }
  }

  const ergebnis: ResyncResult = {
    patients_before: existing.length,
    patients_after: after,
    removed_ids: removed,
    felder: [...felder],
  };

  // Registry #113: Preis des Jobs nach dem Kunden — ein Fehler hier wirft
  // (502 beim Aufrufer ⇒ mamamia_sync_pending, Retry wiederholt beides; das
  // UpdateCustomer ist idempotent).
  if (jobPreis && budget !== undefined && lead.mamamia_job_offer_id) {
    ergebnis.job = await jobPreisNachziehen({
      jobOfferId: lead.mamamia_job_offer_id,
      preis: budget,
      token: agencyToken,
      endpoint: secrets.mamamiaEndpoint,
      fetchFn,
      entwurf: first.data.Customer?.status === "draft",
    });
  }

  if (notiz) {
    try {
      await mamamiaRequest<{ StoreCustomerSaContact: { id: number } }>({
        endpoint: secrets.mamamiaEndpoint,
        token: agencyToken,
        query: RESYNC_NOTIZ,
        variables: { customer_id: customerId, contact: "note_only", message: `${notiz}${notizJobZeile(ergebnis.job)}` },
        fetchFn,
      });
      ergebnis.notiz = "gespeichert";
    } catch (e) {
      ergebnis.notiz = "fehler";
      ergebnis.notiz_error = (e as Error).message;
      console.warn(`[onboard] resync notiz customer=${customerId} failed: ${(e as Error).message}`);
    }
  }

  /* ─── Identitaet (Registry #67) ──────────────────────────────────────────
     Nur fuer Vermittler-Leads MIT Patientennamen und nur wenn `details`
     gesetzt ist. `details` kommt ausschliesslich vom Vermittler-Eingang
     (und vom Backfill) — die Admin-Preiskorrektur ruft Resync mit `felder`
     und darf von Hand gepflegte Namen/Adressen nicht ueberschreiben.

     LETZTE Mutation der Funktion, nach Pass 2: `patients[]` ist REPLACE per
     id, und die Variable `patients` traegt nach einem Ehepaar-Klon einen
     Eintrag OHNE id — dieselbe Liste erneut gesendet wuerde den in Pass 2
     angelegten Patienten loeschen (Mamamia hat kein Delete). Deshalb Stubs
     aus einem FRISCHEN Read. Dass die Contract-Zeile in der letzten Mutation
     entsteht, schuetzt sie ausserdem vor dem Spiegel aus gotcha #12, der
     beim NAECHSTEN UpdateCustomer zuschlaegt. */
  const ident = panelIdentitaet(lead);
  if (ident.istPatient && details) {
    try {
      const vorher = (await mamamiaRequest<IdentityReadData>({
        endpoint: secrets.mamamiaEndpoint,
        token: agencyToken,
        query: RESYNC_IDENTITY_READ,
        variables: { id: customerId },
        fetchFn,
      })).Customer;
      // Sofort festhalten: schlaegt die Mutation fehl, ist `before` der
      // einzige Beleg, in welchem Zustand der Kunde steht.
      ergebnis.identity = { before: vorher };

      const stubs = (vorher?.patients ?? []).map((pt) => ({
        id: pt.id,
        tool_ids: (pt.tools ?? []).map((t) => t.id),
      }));
      const iVars: Record<string, unknown> = {
        id: customerId,
        // equipments MUESSEN zurueckgereicht werden (omitted ⇒ Wipe, gotcha #3);
        // patients non-empty, sonst lehnt beta ab (gotcha #12).
        patients: stubs,
        equipment_ids: (vorher?.equipments ?? []).map((e) => e.id),
        // `first_name: null` ist ABSICHT, wenn der Haushalt keinen Vornamen
        // hat — sonst bliebe "Bernd" vor "Maier" stehen.
        first_name: ident.first_name,
        last_name: ident.last_name,
      };

      const hinweise: string[] = [];
      const anrede = anredeNachMamamia(lead.patient_anrede);
      // BEKANNTE GRENZE (Registry #131): `vorher.customer_contract` ist der
      // Singular — nach einer Annahme liefert Mamamia hier oft die Zeile des
      // Auftraggebers (contract_contact). Dann prüft „gehört uns" die falsche
      // Zeile und location_id kann die des AG sein. Betrifft nur den
      // Identitäts-Resync (Vermittler-Eingang/Backfill, details: true), der
      // praktisch vor der ersten Annahme läuft. Gleiches gilt für
      // `customer_contract { location_id }` in RESYNC_READ (dort nicht genutzt).
      // Richtig wäre `customer_contracts` nach contact_type — nicht umgebaut.
      if (zeileGehoertUns(vorher?.customer_contract, lead)) {
        const locationId = vorher?.customer_contract?.location_id ?? vorher?.location_id ?? null;
        iVars.patient_contracts = [{
          contact_type: "patient_contact",
          // Flags IMMER explizit: ohne sie defaultet Mamamia auf true und
          // spiegelt beim naechsten UpdateCustomer die Daten der ersten
          // Kontaktperson (= ab hier der Vermittler) in diese Zeile.
          is_same_as_first_patient: false,
          is_same_as_contact: false,
          ...(anrede ? { salutation: anrede } : {}),
          ...(ident.first_name ? { first_name: ident.first_name } : {}),
          ...(ident.last_name ? { last_name: ident.last_name } : {}),
          ...(lead.patient_street ? { street_number: lead.patient_street } : {}),
          ...(typeof fd.plz === "string" && fd.plz.trim() ? { zip_code: fd.plz.trim() } : {}),
          ...(typeof fd.ort === "string" && fd.ort.trim() ? { city: fd.ort.trim() } : {}),
          ...(locationId != null ? { location_id: locationId } : {}),
          // KEIN email: Mamamia validiert die im Contract streng, ein Reject
          // killt die ganze Mutation (Registry #52).
        }];
      } else {
        hinweise.push("customer_contract von Hand gepflegt — nicht ersetzt");
      }

      const kpAnrede = anredeNachMamamia(lead.anrede ?? lead.anrede_text);
      const kpVor = lead.vorname?.trim();
      const kpNach = lead.nachname?.trim();
      if ((vorher?.customer_contacts ?? []).every((row) => zeileGehoertUns(row, lead))) {
        if (kpVor || kpNach) {
          // Der Vermittler bleibt sichtbar — sonst stuende in Mamamia nur noch
          // der Haushalt und niemand wuesste, wer die Anfrage geschickt hat.
          iVars.customer_contacts = [{
            is_same_as_first_patient: false,
            ...(kpAnrede ? { salutation: kpAnrede } : {}),
            ...(kpVor ? { first_name: kpVor } : {}),
            ...(kpNach ? { last_name: kpNach } : {}),
          }];
        }
      } else {
        hinweise.push("customer_contacts von Hand gepflegt — nicht ersetzt");
      }

      await mamamiaRequest<{ UpdateCustomer: { id: number } }>({
        endpoint: secrets.mamamiaEndpoint,
        token: agencyToken,
        query: RESYNC_IDENTITAET,
        variables: iVars,
        fetchFn,
      });

      const nachher = (await mamamiaRequest<IdentityReadData>({
        endpoint: secrets.mamamiaEndpoint,
        token: agencyToken,
        query: RESYNC_IDENTITY_READ,
        variables: { id: customerId },
        fetchFn,
      })).Customer;

      ergebnis.identity.after = nachher;
      if (hinweise.length) ergebnis.identity.hinweis = hinweise.join("; ");
    } catch (e) {
      // Kosmetik darf den Detail-Sync nicht mitreissen (Registry #52) — aber
      // still ist sie auch nicht: der Aufrufer protokolliert identity_error.
      ergebnis.identity_error = e instanceof Error ? e.message : String(e);
      console.error(`[onboard] resync identity customer=${customerId} failed: ${ergebnis.identity_error}`);
    }
  }

  console.log(
    `[onboard] resync customer=${customerId} felder=${felder.join(",")} patients ${existing.length}→${after} removed=${removed.join(",") || "-"} budget=${budget ?? "-"} identity=${ergebnis.identity_error ? "error" : ergebnis.identity ? "ok" : "-"}`,
  );
  return ergebnis;
}
