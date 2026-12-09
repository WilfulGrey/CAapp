import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  type AppStatusEventRow,
  buildCaregiverMetadata,
  jahreErfahrung,
  type CaregiverNode,
  cleanAboutText,
  germanLevelLabel,
  type DetectSecrets,
  type DetectSupabase,
  type EventRow,
  handleRequest,
  JE_BEWERBUNG_AB,
  type LeadRow,
  mapHpToBadge,
} from "../index.ts";
import { _resetAgencyTokenCache } from "../../_shared/mamamiaClient.ts";
import type { LeadJobUpsertRow, RawJobOffer } from "../../_shared/leadJobsSync.ts";

// ─── Fixtures ──────────────────────────────────────────────────────────────

const SECRETS: DetectSecrets = {
  supabaseUrl: "https://supabase.test",
  supabaseServiceKey: "service-key",
  mamamiaEndpoint: "https://mamamia.test/graphql",
  mamamiaAuthEndpoint: "https://mamamia.test/graphql/auth",
  mamamiaAgencyEmail: "agency@test",
  mamamiaAgencyPassword: "secret",
  kostenrechnerUrl: "https://kr.test",
};

const VALID_LEAD: LeadRow = {
  id: "11111111-1111-1111-1111-111111111111",
  token: "tok-abc",
  email: "customer@test",
  mamamia_customer_id: 8569,
  mamamia_job_offer_id: 28156,
};

function makeCaregiver(overrides: Partial<CaregiverNode> = {}): CaregiverNode {
  return {
    id: 50001,
    first_name: "Helena",
    last_name: "Kowalski",
    year_of_birth: 1980,
    care_experience: 5,
    germany_skill: "level_3",
    hp_caregiver_id: 9001,
    hp_total_jobs: 7,
    hp_total_days: 800,
    hp_avg_mission_days: 60,
    avatar_retouched: { aws_url: "https://cdn.test/h.jpg" },
    about_de: "Erfahren mit Demenz.",
    ...overrides,
  };
}

type AppFixture = { id: number; caregiver_id: number | null; caregiver: CaregiverNode | null; salary?: number | null };
type InterestFixture = { id: number; caregiver_id: number | null; rejected_at: string | null; caregiver: CaregiverNode | null };

interface MamamiaPayload {
  apps?: AppFixture[];
  interests?: InterestFixture[];
  // Multi-Job: per-job applications/interests keyed by job_offer_id. When set,
  // DetectListApplications/DetectListInterests return the per-job list (else
  // they fall back to the flat apps/interests for single-job tests).
  appsByJob?: Record<number, AppFixture[]>;
  interestsByJob?: Record<number, InterestFixture[]>;
  // Sammelt application_ids, für die RejectApplication aufgerufen wurde
  // (Auto-Reject-Tests). Im Dry-Run muss dieser Recorder leer bleiben.
  rejectRecorder?: number[];
  // Multi-Job background sync: Customer.job_offers, die GetCustomerJobOffers
  // zurückgibt.
  jobOffers?: RawJobOffer[];
  // GetCustomerJobOffers antwortet mit GraphQL-Error (Discovery-Fehlerpfad).
  jobOffersError?: boolean;
  // Per-job application totals (LeadJobApplicationCount), keyed by job_offer_id.
  jobAppCounts?: Record<number, number>;
}

interface BridgeOptions {
  status?: number;
  recorder?: Array<{ event: string; metadata: Record<string, unknown>; notify?: boolean }>;
}

function makeFetch(mamamia: MamamiaPayload, bridge: BridgeOptions = {}): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : (input as Request).url;
    const rawBody = (init as { body?: BodyInit } | undefined)?.body;
    const body = typeof rawBody === "string" ? JSON.parse(rawBody) : {};

    if (url.includes("/graphql/auth")) {
      return new Response(
        JSON.stringify({
          data: {
            LoginAgency: { id: 1, name: "Agency", email: "a@b", token: "agency-jwt" },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url.includes("mamamia.test/graphql")) {
      const opName = (body.query.match(/(?:query|mutation)\s+(\w+)/) || [, ""])[1];
      if (opName === "DetectListApplications") {
        const apps = mamamia.appsByJob
          ? (mamamia.appsByJob[body.variables.job_offer_id as number] ?? [])
          : (mamamia.apps ?? []);
        return new Response(
          JSON.stringify({
            data: {
              JobOfferApplicationsWithPagination: { total: apps.length, data: apps },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (opName === "DetectListInterests") {
        const interests = mamamia.interestsByJob
          ? (mamamia.interestsByJob[body.variables.id as number] ?? [])
          : (mamamia.interests ?? []);
        return new Response(
          JSON.stringify({
            data: {
              JobOffer: { id: body.variables.id, interests },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (opName === "RejectApplication") {
        if (mamamia.rejectRecorder) mamamia.rejectRecorder.push(body.variables.id as number);
        return new Response(
          JSON.stringify({
            data: { RejectApplication: { id: body.variables.id, rejected_at: "2026-05-25T00:00:00Z", reject_message: body.variables.reject_message } },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (opName === "GetCustomerJobOffers") {
        if (mamamia.jobOffersError) {
          return new Response(
            JSON.stringify({ errors: [{ message: "boom (test)" }] }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            data: { Customer: { id: body.variables.id, job_offers: mamamia.jobOffers ?? [] } },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (opName === "LeadJobApplicationCount") {
        const total = (mamamia.jobAppCounts ?? {})[body.variables.job_offer_id as number] ?? 0;
        return new Response(
          JSON.stringify({ data: { JobOfferApplicationsWithPagination: { total } } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
    }

    if (url.includes("/api/lead-event")) {
      if (bridge.recorder) bridge.recorder.push({ event: body.event, metadata: body.metadata, notify: body.notify });
      return new Response(JSON.stringify({ ok: true }), { status: bridge.status ?? 200 });
    }

    return new Response("unexpected " + url, { status: 500 });
  };
}

function makeSupabase(
  lead: LeadRow | null,
  events: EventRow[] = [],
  appStatusEvents: AppStatusEventRow[] = [],
): DetectSupabase {
  return {
    fetchLead(_id) {
      return Promise.resolve(lead);
    },
    fetchActiveLeads() {
      return Promise.resolve(lead ? [lead] : []);
    },
    fetchPastEvents(_leadId) {
      return Promise.resolve(events);
    },
    fetchAppStatusEvents(_leadId) {
      return Promise.resolve(appStatusEvents);
    },
    refreshReminderPhotos(_leadId, _photoByCaregiver) {
      return Promise.resolve(0);
    },
  };
}

// Multi-lead supabase fake for batch mode tests.
function makeBatchSupabase(
  leads: LeadRow[],
  eventsByLead: Record<string, EventRow[]> = {},
): DetectSupabase {
  return {
    fetchLead(id) {
      return Promise.resolve(leads.find((l) => l.id === id) ?? null);
    },
    fetchActiveLeads() {
      return Promise.resolve(leads);
    },
    fetchPastEvents(leadId) {
      return Promise.resolve(eventsByLead[leadId] ?? []);
    },
    fetchAppStatusEvents(_leadId) {
      return Promise.resolve([]);
    },
    refreshReminderPhotos(_leadId, _photoByCaregiver) {
      return Promise.resolve(0);
    },
  };
}

function makeReq(body: unknown): Request {
  return new Request("https://x/functions/v1/detect-caregiver-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function resetCaches() {
  _resetAgencyTokenCache();
}

// ─── Tests ─────────────────────────────────────────────────────────────────

Deno.test("non-string lead_id → 400", async () => {
  resetCaches();
  const res = await handleRequest(makeReq({ lead_id: 123 }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({}),
  });
  assertEquals(res.status, 400);
});

Deno.test("empty body → batch mode (cron path)", async () => {
  resetCaches();
  const res = await handleRequest(
    new Request("https://x/functions/v1/detect-caregiver-events", {
      method: "POST",
    }),
    {
      secrets: SECRETS,
      supabase: makeBatchSupabase([]),
      fetchFn: makeFetch({}),
    },
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.mode, "batch");
  assertEquals(body.leads_processed, 0);
});

Deno.test("lead not found → 404", async () => {
  resetCaches();
  const res = await handleRequest(makeReq({ lead_id: "nope" }), {
    secrets: SECRETS,
    supabase: makeSupabase(null),
    fetchFn: makeFetch({}),
  });
  assertEquals(res.status, 404);
});

Deno.test("lead without mamamia_job_offer_id → 400", async () => {
  resetCaches();
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase({ ...VALID_LEAD, mamamia_job_offer_id: null }),
    fetchFn: makeFetch({}),
  });
  assertEquals(res.status, 400);
  assertStringIncludes(await res.text(), "not onboarded");
});

Deno.test("zero apps + zero interests → counts all 0, no bridge POSTs", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({}, { recorder }),
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.new_applications, 0);
  assertEquals(body.new_interests, 0);
  assertEquals(body.bridge_errors, 0);
  assertEquals(recorder.length, 0);
});

Deno.test("one app, zero seen → 1 bridge POST with full caregiver metadata", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const caregiver = makeCaregiver({ id: 50001, hp_total_jobs: 12 });
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch(
      { apps: [{ id: 1, caregiver_id: 50001, caregiver }] },
      { recorder },
    ),
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.new_applications, 1);
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].event, "application_received");
  assertEquals(recorder[0].metadata.caregiver_id, 50001);
  assertEquals(recorder[0].metadata.caregiver_name, "Helena K.");
  // 12 Einsätze = höchste Stufe (Schwellen 12/6/2/1 seit 12.08.2026 —
  // vorher 20/10/5/1, da war 12 noch "Gold").
  assertEquals(recorder[0].metadata.caregiver_badge_level, "Platin");
  assertEquals(recorder[0].metadata.caregiver_einsatz_count, 12);
});

// Registry #35: Dedupe-Schlüssel ist die application_id. Legacy-Historie (ohne
// id) kann "dieselbe" nicht von "neu" unterscheiden → EINMALIGER stiller Seed,
// keine Mail. Danach ist die id bekannt und der Fall ist exakt entscheidbar.
Deno.test("Legacy-Event ohne application_id → stiller Seed, KEINE Mail", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const seenEvents: EventRow[] = [
    { event_type: "application_received", caregiver_id: 50001 },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, seenEvents),
    fetchFn: makeFetch(
      { apps: [{ id: 1, caregiver_id: 50001, caregiver: makeCaregiver() }] },
      { recorder },
    ),
  });
  await res.json();
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].notify, false); // kein Kunden-Mail
  assertEquals(recorder[0].metadata.seeded, true);
  assertEquals(recorder[0].metadata.application_id, 1); // ab jetzt bekannt
});

Deno.test("Legacy-Paar, aber Bewerbung NACH der Umstellung (hohe id) → Mail, kein Seed", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  // Alt-Historie ohne application_id — die Bewerbung selbst ist aber neu
  // (id > PRE_SWITCH_MAX_APP_ID). Genau der Fall app11664/Robert S.: vorher
  // wurde er still geseedet und die Kundin erfuhr nichts.
  const seenEvents: EventRow[] = [
    { event_type: "application_received", caregiver_id: 50001 },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, seenEvents),
    fetchFn: makeFetch(
      { apps: [{ id: 99999, caregiver_id: 50001, salary: 2450, caregiver: makeCaregiver() }] },
      { recorder },
    ),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 1);
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].notify, true);
  assertEquals(recorder[0].metadata.seeded, undefined);
  assertEquals(recorder[0].metadata.application_id, 99999);
});

Deno.test("bekannte application_id → still (Idempotenz des 15-Minuten-Scans)", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const seenEvents: EventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, application_id: 1 },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, seenEvents),
    fetchFn: makeFetch(
      { apps: [{ id: 1, caregiver_id: 50001, caregiver: makeCaregiver() }] },
      { recorder },
    ),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 0);
  assertEquals(recorder.length, 0);
});

Deno.test("ERNEUTE Bewerbung derselben Pflegekraft auf demselben Job → Mail", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  // Historie: dieselbe Pflegekraft, derselbe Job, ANDERE Bewerbung (id 1).
  const seenEvents: EventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, application_id: 1 },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, seenEvents),
    fetchFn: makeFetch(
      // Neue Einstellung: id 2, anderer Satz — genau der Fall, der vorher
      // dauerhaft verschluckt wurde (Registry #35).
      { apps: [{ id: 2, caregiver_id: 50001, salary: 3050, caregiver: makeCaregiver() }] },
      { recorder },
    ),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 1);
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].notify, true);
  assertEquals(recorder[0].metadata.seeded, undefined);
  assertEquals(recorder[0].metadata.application_id, 2);
  assertEquals(recorder[0].metadata.offer_salary, 3050);
});

Deno.test("rejected interest → skipped, not POSTed", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch(
      {
        interests: [
          {
            id: 9,
            caregiver_id: 50002,
            rejected_at: "2026-05-19T10:00:00Z",
            caregiver: makeCaregiver({ id: 50002 }),
          },
        ],
      },
      { recorder },
    ),
  });
  const body = await res.json();
  assertEquals(body.new_interests, 0);
  assertEquals(recorder.length, 0);
});

Deno.test("interest where caregiver already shown as application_received → suppressed (stronger signal wins)", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, [
      { event_type: "application_received", caregiver_id: 50003 },
    ]),
    fetchFn: makeFetch(
      {
        interests: [
          {
            id: 11,
            caregiver_id: 50003,
            rejected_at: null,
            caregiver: makeCaregiver({ id: 50003 }),
          },
        ],
      },
      { recorder },
    ),
  });
  const body = await res.json();
  assertEquals(body.new_interests, 0);
  assertEquals(recorder.length, 0);
});

Deno.test("app caregiver missing name → skipped_no_caregiver_data, no POST", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch(
      {
        apps: [{
          id: 1,
          caregiver_id: 50004,
          caregiver: makeCaregiver({ id: 50004, first_name: null }),
        }],
      },
      { recorder },
    ),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 0);
  assertEquals(body.skipped_no_caregiver_data, 1);
  assertEquals(recorder.length, 0);
});

Deno.test("bridge returns 500 → bridge_errors increments, sweep continues", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch(
      {
        apps: [
          { id: 1, caregiver_id: 50001, caregiver: makeCaregiver({ id: 50001 }) },
          { id: 2, caregiver_id: 50002, caregiver: makeCaregiver({ id: 50002 }) },
        ],
      },
      { status: 500, recorder },
    ),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 0); // both failed
  assertEquals(body.bridge_errors, 2);
  assertEquals(recorder.length, 2); // both attempts recorded
});

Deno.test("mixed batch: 1 new app + 1 new interest + 1 dedupe → counts split correctly", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, [
      { event_type: "caregiver_interest_shown", caregiver_id: 50010 },
    ]),
    fetchFn: makeFetch(
      {
        apps: [
          { id: 1, caregiver_id: 50020, caregiver: makeCaregiver({ id: 50020, hp_total_jobs: 1 }) },
        ],
        interests: [
          { id: 9, caregiver_id: 50010, rejected_at: null, caregiver: makeCaregiver({ id: 50010 }) },
          { id: 11, caregiver_id: 50030, rejected_at: null, caregiver: makeCaregiver({ id: 50030, hp_total_jobs: 0 }) },
        ],
      },
      { recorder },
    ),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 1);
  assertEquals(body.new_interests, 1);
  assertEquals(recorder.length, 2);
  const events = recorder.map((r) => r.event).sort();
  assertEquals(events, ["application_received", "caregiver_interest_shown"]);
});

// ─── Helper unit tests ─────────────────────────────────────────────────────

Deno.test("batch mode: 2 active leads with apps → aggregate counts + per-lead bridge calls", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const leadA: LeadRow = { ...VALID_LEAD, id: "lead-a", token: "tok-a", mamamia_job_offer_id: 1001 };
  const leadB: LeadRow = { ...VALID_LEAD, id: "lead-b", token: "tok-b", mamamia_job_offer_id: 1002 };
  const res = await handleRequest(
    new Request("https://x/functions/v1/detect-caregiver-events", { method: "POST" }),
    {
      secrets: SECRETS,
      supabase: makeBatchSupabase([leadA, leadB]),
      // Both leads see the same fake Mamamia state (1 app each).
      fetchFn: makeFetch(
        { apps: [{ id: 1, caregiver_id: 50001, caregiver: makeCaregiver({ id: 50001 }) }] },
        { recorder },
      ),
    },
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.mode, "batch");
  assertEquals(body.leads_processed, 2);
  assertEquals(body.total_new_applications, 2);
  assertEquals(body.per_lead_errors, 0);
  // Each lead → 1 bridge POST, each with its own token.
  assertEquals(recorder.length, 2);
});

Deno.test("batch mode: one lead's job scan throws → isolated as job_scan_error, sweep continues", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const leadA: LeadRow = { ...VALID_LEAD, id: "lead-a", token: "tok-a", mamamia_job_offer_id: 1001 };
  const leadB: LeadRow = { ...VALID_LEAD, id: "lead-b", token: "tok-b", mamamia_job_offer_id: 9999 };

  // Custom fetchFn — lead B's job_offer_id triggers a GraphQL error.
  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : (input as Request).url;
    const rawBody = (init as { body?: BodyInit } | undefined)?.body;
    const reqBody = typeof rawBody === "string" ? JSON.parse(rawBody) : {};
    if (url.includes("/graphql/auth")) {
      return new Response(JSON.stringify({ data: { LoginAgency: { id: 1, name: "A", email: "a", token: "t" } } }), { status: 200 });
    }
    if (url.includes("mamamia.test/graphql")) {
      const opName = (reqBody.query.match(/(?:query|mutation)\s+(\w+)/) || [, ""])[1];
      const jobOfferId = reqBody.variables?.job_offer_id ?? reqBody.variables?.id;
      if (jobOfferId === 9999) {
        return new Response(JSON.stringify({ errors: [{ message: "boom" }] }), { status: 200 });
      }
      if (opName === "DetectListApplications") {
        return new Response(JSON.stringify({ data: { JobOfferApplicationsWithPagination: { total: 1, data: [{ id: 1, caregiver_id: 50001, caregiver: makeCaregiver({ id: 50001 }) }] } } }), { status: 200 });
      }
      if (opName === "DetectListInterests") {
        return new Response(JSON.stringify({ data: { JobOffer: { id: jobOfferId, interests: [] } } }), { status: 200 });
      }
    }
    if (url.includes("/api/lead-event")) {
      recorder.push({ event: reqBody.event, metadata: reqBody.metadata });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response("unexpected", { status: 500 });
  };

  const res = await handleRequest(
    new Request("https://x/functions/v1/detect-caregiver-events", { method: "POST" }),
    {
      secrets: SECRETS,
      supabase: makeBatchSupabase([leadA, leadB]),
      fetchFn,
    },
  );
  const body = await res.json();
  // Per-job isolation: lead B's job 9999 apps query errors, but that's caught
  // inside the per-job loop — the lead is still "processed", no per_lead_error.
  assertEquals(body.leads_processed, 2);
  assertEquals(body.per_lead_errors, 0);
  assertEquals(body.total_job_scan_errors, 1); // lead B's job 9999
  assertEquals(body.total_new_applications, 1); // lead A's app (default job notifies)
});

Deno.test("mapHpToBadge thresholds", () => {
  assertEquals(mapHpToBadge(null), null);
  assertEquals(mapHpToBadge(0), "Starter");
  assertEquals(mapHpToBadge(1), "Bronze");
  assertEquals(mapHpToBadge(5), "Silber");
  assertEquals(mapHpToBadge(10), "Gold");
  assertEquals(mapHpToBadge(20), "Platin");
  assertEquals(mapHpToBadge(100), "Platin");
});

// Registry #195: mamamia liefert `care_experience` als TEXT („5“, „30+“). Bis dahin prüfte der Code `typeof … ===
// "number"`, und die Jahre kamen nie in Mail A und Mail B an (0 von 299 Bewerbungsmails, gemessen 15.11.2026).
// Jetzt dieselbe Rechnung wie die Zeile im Kundenportal (src/lib/mamamia/badge.ts jahreErfahrung).
Deno.test("jahreErfahrung: Text aus mamamia, plus Ausland, sonst Einsatztage — wie im Kundenportal", () => {
  assertEquals(jahreErfahrung({ care_experience: "5" }), 5);
  assertEquals(jahreErfahrung({ care_experience: "30+" }), 30);
  assertEquals(jahreErfahrung({ care_experience: "5", care_experience_outside_de: 4 }), 9);
  assertEquals(jahreErfahrung({ care_experience: null, care_experience_outside_de: 3 }), 3);
  assertEquals(jahreErfahrung({ care_experience: 7 }), 7, "eine Zahl zählt auch");
  // „0“ ist ein Wert und fällt nicht auf die Einsatztage zurück.
  assertEquals(jahreErfahrung({ care_experience: "0", hp_total_days: 900 }), 0);
  assertEquals(jahreErfahrung({ care_experience: "", hp_total_days: 900 }), 2);
  assertEquals(jahreErfahrung({ care_experience: null, hp_total_days: 100 }), 1, "mindestens 1");
  assertEquals(jahreErfahrung({ care_experience: null, hp_total_days: null }), 0);
  assertEquals(jahreErfahrung({ care_experience: "abc" }), 0);
});

Deno.test("buildCaregiverMetadata: Jahre Erfahrung aus dem Text-Feld landen in den Mail-Daten", () => {
  const text = buildCaregiverMetadata(50002, makeCaregiver({ care_experience: "12" }));
  assertEquals(text.caregiver_years_experience, 12);
  const mitAusland = buildCaregiverMetadata(50003, makeCaregiver({ care_experience: "5", care_experience_outside_de: 4 }));
  assertEquals(mitAusland.caregiver_years_experience, 9);
  const ausTagen = buildCaregiverMetadata(50004, makeCaregiver({ care_experience: null, hp_total_days: 800 }));
  assertEquals(ausTagen.caregiver_years_experience, 2);
});

Deno.test("buildCaregiverMetadata initials + optional fields", () => {
  const meta = buildCaregiverMetadata(50001, makeCaregiver({
    first_name: "Helena",
    last_name: "Kowalski",
    care_experience: 0,         // 0 → omitted
    hp_total_jobs: null,         // null → no einsatz_count
    avatar_retouched: null,
    about_de: null,
  }));
  assertEquals(meta.caregiver_id, 50001);
  assertEquals(meta.caregiver_name, "Helena K.");
  assertEquals(meta.caregiver_badge_level, undefined);
  assertEquals(meta.caregiver_years_experience, undefined);
  assertEquals(meta.caregiver_einsatz_count, undefined);
  assertEquals(meta.caregiver_photo_url, undefined);
  assertEquals(meta.caregiver_about_text, undefined);
  // germany_skill level_3 (Fixture-Default) → "Gut" (Portal-Skala); year_of_birth 1980 → Alter
  assertEquals(meta.caregiver_german_level, "Gut");
  assertEquals(typeof meta.caregiver_age, "number");
});

Deno.test("buildCaregiverMetadata Foto-Queue: avatar_retouched_promo bevorzugt vor retouched", () => {
  const promo = buildCaregiverMetadata(50001, makeCaregiver({
    avatar_retouched_promo: { aws_url: "https://cdn.test/promo.jpg" },
    avatar_retouched: { aws_url: "https://cdn.test/retouched.jpg" },
  }));
  assertEquals(promo.caregiver_photo_url, "https://cdn.test/promo.jpg");
  // promo fehlt / leer → fällt auf retouched zurück
  const fallback = buildCaregiverMetadata(50001, makeCaregiver({
    avatar_retouched_promo: { aws_url: null },
    avatar_retouched: { aws_url: "https://cdn.test/retouched.jpg" },
  }));
  assertEquals(fallback.caregiver_photo_url, "https://cdn.test/retouched.jpg");
});

Deno.test("germanLevelLabel mappt germany_skill auf Portal-Skala (Grund/Mittel/Gut)", () => {
  assertEquals(germanLevelLabel("level_0"), "Grund");
  assertEquals(germanLevelLabel("level_1"), "Grund");
  assertEquals(germanLevelLabel("level_2"), "Mittel");
  assertEquals(germanLevelLabel("level_3"), "Gut");
  assertEquals(germanLevelLabel("level_4"), "Gut");
  assertEquals(germanLevelLabel(null), null);
  assertEquals(germanLevelLabel("weird"), null);
});

Deno.test("buildCaregiverMetadata missing first_name → no name field", () => {
  const meta = buildCaregiverMetadata(50001, makeCaregiver({ first_name: null }));
  assertEquals(meta.caregiver_name, undefined);
});

Deno.test("refreshReminderPhotos: detect übergibt frische Foto-URLs aus apps", async () => {
  resetCaches();
  let captured: Map<number, string> | null = null;
  const supa: DetectSupabase = {
    fetchLead: (_id) => Promise.resolve(VALID_LEAD),
    fetchActiveLeads: () => Promise.resolve([VALID_LEAD]),
    fetchPastEvents: (_l) => Promise.resolve(SEEN_50001), // app schon gesehen → kein neuer Event
    fetchAppStatusEvents: (_l) => Promise.resolve([]),
    refreshReminderPhotos: (_l, m) => {
      captured = m;
      return Promise.resolve(m.size);
    },
  };
  const caregiver = makeCaregiver({ id: 50001, avatar_retouched: { aws_url: "https://cdn.test/fresh-50001.jpg" } });
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: supa,
    fetchFn: makeFetch({ apps: [{ id: 1, caregiver_id: 50001, caregiver }] }),
  });
  assertEquals(res.status, 200);
  assertEquals(captured !== null, true);
  assertEquals(captured!.get(50001), "https://cdn.test/fresh-50001.jpg");
});

Deno.test("cleanAboutText filtert Mamamia-Platzhalter raus", () => {
  assertEquals(cleanAboutText("Bitte geben Sie den Text an, den Sie ins Deutsche übersetzen möchten."), null);
  assertEquals(cleanAboutText("  "), null);
  assertEquals(cleanAboutText(null), null);
  assertEquals(cleanAboutText("Ich betreue mit Herz und Geduld."), "Ich betreue mit Herz und Geduld.");
});

Deno.test("buildCaregiverMetadata: Platzhalter-about_de wird nicht übernommen", () => {
  const meta = buildCaregiverMetadata(50001, makeCaregiver({ about_de: "Bitte geben Sie den Text an, den Sie ins Deutsche übersetzen möchten." }));
  assertEquals(meta.caregiver_about_text, undefined);
});

// ─── 72h Auto-Reject ─────────────────────────────────────────────────────────
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

// Bewerbung schon als application_received "gesehen" (kein neuer Bridge-Event),
// damit der Test nur den Auto-Reject isoliert.
const SEEN_50001: EventRow[] = [{ event_type: "application_received", caregiver_id: 50001 }];

Deno.test("auto-reject DRY-RUN (Kill-Switch AUTO_REJECT_ENABLED=false): stale app → gezählt, KEIN Mamamia-Reject, KEIN bridge event", async () => {
  resetCaches();
  Deno.env.set("AUTO_REJECT_ENABLED", "false"); // Kill-Switch — Default ist sonst scharf
  try {
    const recorder: BridgeOptions["recorder"] = [];
    const rejectRecorder: number[] = [];
    const appStatus: AppStatusEventRow[] = [
      { event_type: "application_received", caregiver_id: 50001, created_at: hoursAgo(73) },
    ];
    const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
      secrets: SECRETS,
      supabase: makeSupabase(VALID_LEAD, SEEN_50001, appStatus),
      fetchFn: makeFetch({ apps: [{ id: 777, caregiver_id: 50001, caregiver: makeCaregiver() }], rejectRecorder }, { recorder }),
    });
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(body.auto_rejected, 1);
    assertEquals(rejectRecorder.length, 0); // Dry-Run: kein echter Reject
    assertEquals(recorder.filter((r) => r.event === "application_rejected").length, 0);
  } finally {
    Deno.env.delete("AUTO_REJECT_ENABLED");
  }
});

Deno.test("auto-reject DEFAULT (kein Env): stale app → SCHARF, Mamamia-Reject + bridge event", async () => {
  resetCaches();
  Deno.env.delete("AUTO_REJECT_ENABLED"); // Default = live
  const recorder: BridgeOptions["recorder"] = [];
  const rejectRecorder: number[] = [];
  const appStatus: AppStatusEventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, created_at: hoursAgo(73) },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, SEEN_50001, appStatus),
    fetchFn: makeFetch({ apps: [{ id: 777, caregiver_id: 50001, caregiver: makeCaregiver() }], rejectRecorder }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.auto_rejected, 1);
  assertEquals(rejectRecorder, [777]); // Default scharf → echter Reject
  assertEquals(recorder.filter((r) => r.event === "application_rejected").length, 1);
});

Deno.test("auto-reject: app jünger als 72h → nicht abgelehnt", async () => {
  resetCaches();
  const rejectRecorder: number[] = [];
  const appStatus: AppStatusEventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, created_at: hoursAgo(10) },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, SEEN_50001, appStatus),
    fetchFn: makeFetch({ apps: [{ id: 777, caregiver_id: 50001, caregiver: makeCaregiver() }], rejectRecorder }),
  });
  const body = await res.json();
  assertEquals(body.auto_rejected, 0);
  assertEquals(rejectRecorder.length, 0);
});

Deno.test("auto-reject: Kunde hat bereits reagiert → nicht abgelehnt", async () => {
  resetCaches();
  const rejectRecorder: number[] = [];
  const appStatus: AppStatusEventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, created_at: hoursAgo(73) },
    { event_type: "application_rejected", caregiver_id: 50001, created_at: hoursAgo(10) },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, SEEN_50001, appStatus),
    fetchFn: makeFetch({ apps: [{ id: 777, caregiver_id: 50001, caregiver: makeCaregiver() }], rejectRecorder }),
  });
  const body = await res.json();
  assertEquals(body.auto_rejected, 0);
  assertEquals(rejectRecorder.length, 0);
});

Deno.test("auto-reject: kein application_received-Event (nie informiert) → nicht abgelehnt", async () => {
  resetCaches();
  const rejectRecorder: number[] = [];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, SEEN_50001, []), // keine Status-Events
    fetchFn: makeFetch({ apps: [{ id: 777, caregiver_id: 50001, caregiver: makeCaregiver() }], rejectRecorder }),
  });
  const body = await res.json();
  assertEquals(body.auto_rejected, 0);
  assertEquals(rejectRecorder.length, 0);
});

Deno.test("auto-reject LIVE (AUTO_REJECT_ENABLED=true): stale app → Mamamia-Reject + bridge event mit reason", async () => {
  resetCaches();
  Deno.env.set("AUTO_REJECT_ENABLED", "true");
  try {
    const recorder: BridgeOptions["recorder"] = [];
    const rejectRecorder: number[] = [];
    const appStatus: AppStatusEventRow[] = [
      { event_type: "application_received", caregiver_id: 50001, created_at: hoursAgo(73) },
    ];
    const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
      secrets: SECRETS,
      supabase: makeSupabase(VALID_LEAD, SEEN_50001, appStatus),
      fetchFn: makeFetch({ apps: [{ id: 777, caregiver_id: 50001, caregiver: makeCaregiver() }], rejectRecorder }, { recorder }),
    });
    const body = await res.json();
    assertEquals(body.auto_rejected, 1);
    assertEquals(rejectRecorder, [777]); // echter Mamamia-Reject
    const rej = recorder.filter((r) => r.event === "application_rejected");
    assertEquals(rej.length, 1);
    assertEquals(rej[0].metadata.application_id, 777);
    assertEquals(rej[0].metadata.reason, "auto_timeout_72h");
  } finally {
    Deno.env.delete("AUTO_REJECT_ENABLED");
  }
});

Deno.test("batch: background-syncs lead_jobs from Customer.job_offers (Multi-Job)", async () => {
  resetCaches();
  const captured: Array<{ leadId: string; jobs: LeadJobUpsertRow[] }> = [];
  const supabase: DetectSupabase = {
    ...makeSupabase(VALID_LEAD),
    upsertLeadJobs(leadId, jobs) {
      captured.push({ leadId, jobs });
      return Promise.resolve();
    },
  };
  const res = await handleRequest(makeReq({}), {
    secrets: SECRETS,
    supabase,
    fetchFn: makeFetch({
      jobOffers: [
        // geplant → bewerbungen from the per-job count query, no pflegekraft
        { id: 16371, status: "search", arrival_at: "2026-06-15 00:00:00", departure_at: null, final_confirmation: null },
        // booked → pflegekraft from final_confirmation.caregiver (not geplant → no count)
        { id: 16356, status: "on_job", arrival_at: "2099-01-01 00:00:00", departure_at: "2099-12-31 00:00:00", final_confirmation: { id: 1, caregiver: { first_name: "Anna", last_name: "T." } } },
        { id: 99999, status: "some_unmapped_state", arrival_at: null, departure_at: null, final_confirmation: null },
      ],
      jobAppCounts: { 16371: 2 },
    }),
  });
  const body = await res.json();
  assertEquals(res.status, 200);
  // 2 mapped (search→geplant, on_job→gebucht), 1 unmapped → skipped + logged
  assertEquals(body.total_lead_jobs_synced, 2);
  assertEquals(captured.length, 1);
  assertEquals(captured[0].leadId, VALID_LEAD.id);
  assertEquals(captured[0].jobs, [
    { mamamia_job_offer_id: 16371, status: "geplant", anreise: "2026-06-15", abreise: null, pflegekraft: null, bewerbungen: 2 },
    { mamamia_job_offer_id: 16356, status: "gebucht", anreise: "2099-01-01", abreise: "2099-12-31", pflegekraft: "Anna T.", bewerbungen: null },
  ]);
});

Deno.test("batch: no upsertLeadJobs adapter → job sync skipped, no crash", async () => {
  resetCaches();
  // makeSupabase fake has NO upsertLeadJobs → the sync block is skipped entirely
  // (same shape as production before this feature). total stays 0.
  const res = await handleRequest(makeReq({}), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({
      jobOffers: [{ id: 1, status: "search", arrival_at: null, departure_at: null, final_confirmation: null }],
    }),
  });
  const body = await res.json();
  assertEquals(res.status, 200);
  assertEquals(body.total_lead_jobs_synced, 0);
});

// ─── Multi-Job per-job detection (Phase 2B) ─────────────────────────────────

const JOB_B = 16371; // a follow-up (non-default) job; default = VALID_LEAD.mamamia_job_offer_id
const searchJob = (id: number): RawJobOffer => ({ id, status: "search", arrival_at: "2099-01-01 00:00:00", departure_at: null, final_confirmation: null });
const appOn = (id: number, cg: number) => ({ id, caregiver_id: cg, caregiver: makeCaregiver({ id: cg }) });
// Standard-Job steht in Mamamias Jobliste des Kunden (sonst gilt er seit 01.12.2026 als gelöscht und wird übersprungen).
const DEF = VALID_LEAD.mamamia_job_offer_id as number;

Deno.test("multi-job: erste Bewerbung auf LIVE-geplantem Folge-Job → NOTIFY (Bug #25, Fall 9239)", async () => {
  resetCaches();
  // Regression Fall 9239: Folge-Job seit Tagen 'geplant', erste
  // Bewerbung kam — und wurde still geseedet (Kundin erfuhr NICHTS). Neu:
  // Live-Status 'geplant' ⇒ notify, auch ohne jede Event-Historie des Jobs.
  const recorder: BridgeOptions["recorder"] = [];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD), // no past events → JOB_B has no history
    fetchFn: makeFetch({ jobOffers: [searchJob(DEF), searchJob(JOB_B)], appsByJob: { [JOB_B]: [appOn(1, 60001)] } }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 1);
  assertEquals(body.jobs_scanned, 2); // default + JOB_B
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].event, "application_received");
  assertEquals(recorder[0].notify, true); // geplant ⇒ Kundin bekommt Mail B
  assertEquals(recorder[0].metadata.seeded, undefined); // kein Seed mehr
  assertEquals(recorder[0].metadata.mamamia_job_offer_id, JOB_B);
});

Deno.test("multi-job: first scan eines GEBUCHTEN Folge-Jobs SEEDS silently (Legacy-Eintritt)", async () => {
  resetCaches();
  // Silent-Seed bleibt NUR für gebucht-Jobs ohne Historie: Altbestand beim
  // ersten Mirror-Eintritt registrieren, ohne den Kunden nachzuspammen.
  const recorder: BridgeOptions["recorder"] = [];
  const bookedNoFc: RawJobOffer = { id: JOB_B, status: "on_job", arrival_at: "2099-01-01 00:00:00", departure_at: "2099-12-31 00:00:00", final_confirmation: null };
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [bookedNoFc], appsByJob: { [JOB_B]: [appOn(1, 60001)] } }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 1);
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].notify, false); // gebucht + keine Historie → seed
  assertEquals(recorder[0].metadata.seeded, true);
});

Deno.test("multi-job: follow-up job WITH history notifies a new application (notify=true)", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const past: EventRow[] = [{ event_type: "caregiver_interest_shown", caregiver_id: 70000, mamamia_job_offer_id: JOB_B }];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch({ jobOffers: [searchJob(DEF), searchJob(JOB_B)], appsByJob: { [JOB_B]: [appOn(1, 60001)] } }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 1);
  const appEvt = recorder.find((r) => r.event === "application_received");
  assertEquals(appEvt?.notify, true);
  assertEquals(appEvt?.metadata.mamamia_job_offer_id, JOB_B);
});

Deno.test("multi-job: same caregiver on default + follow-up → two events (one per job)", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [searchJob(DEF), searchJob(JOB_B)], appsByJob: { [def]: [appOn(1, 50001)], [JOB_B]: [appOn(2, 50001)] } }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 2);
  assertEquals(recorder.find((r) => r.metadata.mamamia_job_offer_id === def)?.notify, true); // default notifies
  assertEquals(recorder.find((r) => r.metadata.mamamia_job_offer_id === JOB_B)?.notify, true); // geplant follow-up notifies too (Bug #25)
});

Deno.test("multi-job: per-job dedup — past app on default suppresses default, fires on follow-up", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const past: EventRow[] = [{ event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: def, application_id: 1 }];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch({ jobOffers: [searchJob(DEF), searchJob(JOB_B)], appsByJob: { [def]: [appOn(1, 50001)], [JOB_B]: [appOn(2, 50001)] } }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 1); // default: id 1 bekannt → still; JOB_B feuert
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].metadata.mamamia_job_offer_id, JOB_B);
});

Deno.test("multi-job: legacy NULL-job past event maps onto the default job (dedups default)", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const past: EventRow[] = [{ event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: null, application_id: 1 }];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch({ appsByJob: { [def]: [appOn(1, 50001)] } }, { recorder }), // no jobOffers → default only
  });
  const body = await res.json();
  assertEquals(body.new_applications, 0); // NULL legacy → default job → dieselbe Bewerbung
  assertEquals(recorder.length, 0);
});

Deno.test("multi-job: interest→application suppression is per-job", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  // App on the DEFAULT job for cg 50001 must NOT suppress that caregiver's
  // interest on the follow-up job.
  const past: EventRow[] = [{ event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: def }];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch({
      jobOffers: [searchJob(DEF), searchJob(JOB_B)],
      interestsByJob: { [JOB_B]: [{ id: 5, caregiver_id: 50001, rejected_at: null, caregiver: makeCaregiver({ id: 50001 }) }] },
    }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.new_interests, 1);
  assertEquals(recorder.find((r) => r.event === "caregiver_interest_shown")?.metadata.mamamia_job_offer_id, JOB_B);
});

Deno.test("multi-job: backward compat — no mamamia_customer_id scans only the default job", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const lead: LeadRow = { ...VALID_LEAD, mamamia_customer_id: null };
  const res = await handleRequest(makeReq({ lead_id: lead.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(lead),
    fetchFn: makeFetch({ apps: [appOn(1, 50001)] }, { recorder }), // flat fallback
  });
  const body = await res.json();
  assertEquals(body.jobs_scanned, 1);
  assertEquals(body.lead_jobs_synced, 0);
  assertEquals(body.new_applications, 1);
  assertEquals(recorder[0].notify, true); // default job always notifies
  assertEquals(recorder[0].metadata.mamamia_job_offer_id, lead.mamamia_job_offer_id);
});

// ─── Annahme-Detektor (SA-Portal-Annahme → final_confirmation → Mail C) ─────
// Erkennt frische final_confirmations der gescannten Jobs und feuert das
// Bridge-Event application_accepted_internal (Mail C + Team-Buchungsmail baut
// route.ts). Dedupe lead-weit über lead_events (fetchPastEvents), 7-Tage-
// Cutoff gegen Altbestand, kein Feuern ohne notify (silent-seed Jobs).
// Frische-Anker: created_at (Buchungsmoment; final_confirmed_at ist auf
// beta UND prod immer null — Sonde 2026-08-05, Bug #26) mit
// final_confirmed_at als Fallback.

const daysAgoISO = (d: number) => new Date(Date.now() - d * 24 * 3_600_000).toISOString();

function bookedJob(
  id: number,
  confirmedAt: string | null,
  cg: { id?: number | null; first_name?: string | null; last_name?: string | null } | null = { id: 50001, first_name: "Helena", last_name: "Kowalski" },
  // Reale mamamia-Antworten stempeln created_at und lassen final_confirmed_at
  // null — Tests, die confirmedAt setzen, prüfen bewusst den Fallback-Pfad.
  createdAt: string | null = null,
): RawJobOffer {
  return {
    id,
    status: "on_job",
    arrival_at: "2099-01-01 00:00:00",
    departure_at: "2099-12-31 00:00:00",
    final_confirmation: { id: 900, created_at: createdAt, final_confirmed_at: confirmedAt, caregiver: cg },
  };
}

Deno.test("annahme (Bug #26): Panel-Buchung — created_at frisch, final_confirmed_at NULL → feuert Mail-C-Event", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  // Exakt die Antwortform beider Tenants (Marianna-Fall, Confirmation 667):
  // mamamia stempelt created_at im Buchungsmoment, final_confirmed_at bleibt null.
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [bookedJob(def, null, undefined, daysAgoISO(0.02))] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.accepted_detected, 1);
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].event, "application_accepted_internal");
  assertEquals(recorder[0].notify, true);
  assertEquals(recorder[0].metadata.caregiver_id, 50001);
  assertEquals(recorder[0].metadata.mamamia_job_offer_id, def);
});

Deno.test("annahme (Bug #26): created_at älter als 7 Tage, final_confirmed_at NULL → Altbestand, kein Call", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [bookedJob(def, null, undefined, daysAgoISO(8))] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.accepted_detected, 0);
  assertEquals(recorder.length, 0);
});

Deno.test("annahme: frische final_confirmation ohne vorhandenes Event → application_accepted_internal mit Caregiver + Job-Konditionen", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [bookedJob(def, daysAgoISO(1))] }, { recorder }),
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.accepted_detected, 1);
  assertEquals(recorder.length, 1);
  assertEquals(recorder[0].event, "application_accepted_internal");
  assertEquals(recorder[0].notify, true);
  assertEquals(recorder[0].metadata.caregiver_id, 50001);
  assertEquals(recorder[0].metadata.caregiver_name, "Helena K.");
  assertEquals(recorder[0].metadata.mamamia_job_offer_id, def);
  assertEquals(recorder[0].metadata.offer_arrival_at, "2099-01-01 00:00:00");
  assertEquals(recorder[0].metadata.offer_departure_at, "2099-12-31 00:00:00");
  assertEquals(recorder[0].metadata.seeded, undefined); // echte Annahme, kein Seed
});

Deno.test("annahme: Event existiert bereits (Portal-Annahme, NULL-Job) → kein Bridge-Call", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  // Legacy-Portal-Annahmen ohne mamamia_job_offer_id mappen auf den
  // Default-Job (Bug #25: Dedupe ist per (Job, Caregiver), nicht mehr
  // lead-weit) — für den Default-Job greift der Guard also weiterhin.
  const past: EventRow[] = [
    { event_type: "application_accepted_internal", caregiver_id: 50001 },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch({ jobOffers: [bookedJob(def, daysAgoISO(1))] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.accepted_detected, 0);
  assertEquals(recorder.length, 0);
});

Deno.test("annahme: final_confirmed_at älter als 7 Tage (Altbestand) → kein Bridge-Call", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [bookedJob(def, daysAgoISO(8))] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.accepted_detected, 0);
  assertEquals(recorder.length, 0);
});

Deno.test("annahme: fehlendes final_confirmed_at → kein Bridge-Call (kein Frische-Anker)", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [bookedJob(def, null)] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.accepted_detected, 0);
  assertEquals(recorder.length, 0);
});

Deno.test("annahme: zweiter Scan-Lauf (Event aus Lauf 1 in lead_events) → kein Doppel-Call", async () => {
  resetCaches();
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const offers = { jobOffers: [bookedJob(def, daysAgoISO(1))] };

  // Lauf 1: keine Events → feuert.
  const rec1: BridgeOptions["recorder"] = [];
  const res1 = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch(offers, { recorder: rec1 }),
  });
  assertEquals((await res1.json()).accepted_detected, 1);
  assertEquals(rec1.filter((r) => r.event === "application_accepted_internal").length, 1);

  // Lauf 2: die Bridge hat das Event inzwischen persistiert → Dedupe greift.
  const rec2: BridgeOptions["recorder"] = [];
  const past: EventRow[] = [
    { event_type: "application_accepted_internal", caregiver_id: 50001, mamamia_job_offer_id: def },
  ];
  const res2 = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch(offers, { recorder: rec2 }),
  });
  assertEquals((await res2.json()).accepted_detected, 0);
  assertEquals(rec2.length, 0);
});

Deno.test("annahme: Follow-up-Job ohne Historie (notify=false) → Event wird GAR NICHT gefeuert", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  // Gebuchter Nicht-Default-Job ohne jede Event-Historie → silent-seed-Modus.
  // Ein seeded Accepted-Event würde route.ts' Lead-Dedupe für spätere echte
  // Buchungen blockieren → hier darf überhaupt nichts gefeuert werden.
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [searchJob(DEF), bookedJob(JOB_B, daysAgoISO(1))] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.jobs_scanned, 2); // default + JOB_B wurden gescannt
  assertEquals(body.accepted_detected, 0);
  assertEquals(recorder.length, 0); // weder Annahme- noch Seed-Event
});

Deno.test("annahme: Follow-up-Job MIT Historie → feuert (notify=true)", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  // Historie: die Bewerbung wurde dem Kunden früher gemailt (application_received).
  const past: EventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: JOB_B },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch({ jobOffers: [searchJob(DEF), bookedJob(JOB_B, daysAgoISO(1))] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.accepted_detected, 1);
  const evt = recorder.find((r) => r.event === "application_accepted_internal");
  assertEquals(evt?.notify, true);
  assertEquals(evt?.metadata.mamamia_job_offer_id, JOB_B);
});

Deno.test("annahme: DIESELBE Pflegekraft erneut auf Folge-Job gebucht → feuert erneut (Mail C ohne Buchungs-Limit)", async () => {
  resetCaches();
  // Bug #25: acceptedJk ist per (Job, Caregiver) — die alte Buchung derselben
  // PK auf dem Default-Job darf den Annahme-Detektor für den Folge-Job NICHT
  // stumm schalten (Michał: „przecież możemy mieć i 8 jobów rocznie").
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const past: EventRow[] = [
    // Legacy-Buchung (NULL-Job → mappt auf Default) derselben Caregiverin
    { event_type: "application_accepted_internal", caregiver_id: 50001 },
    // Historie auf dem Folge-Job → notify=true für JOB_B
    { event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: JOB_B },
  ];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch({ jobOffers: [searchJob(DEF), bookedJob(JOB_B, daysAgoISO(1))] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.accepted_detected, 1); // def wäre geblockt, JOB_B feuert
  const evt = recorder.find((r) => r.event === "application_accepted_internal");
  assertEquals(evt?.metadata.caregiver_id, 50001);
  assertEquals(evt?.metadata.mamamia_job_offer_id, JOB_B);
});

Deno.test("annahme: Confirmation ohne caregiver.id → kein Call, Scan läuft weiter", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ jobOffers: [bookedJob(def, daysAgoISO(1), { first_name: "Helena", last_name: "Kowalski" })] }, { recorder }),
  });
  const body = await res.json();
  assertEquals(res.status, 200);
  assertEquals(body.accepted_detected, 0);
  assertEquals(recorder.length, 0);
});

// ─── Mail-Burst-Cap (Bug #25: max 3 Kunden-Mails pro Job & Run) ─────────────

Deno.test("cap: 5 frische Bewerbungen → nur die 3 NEUESTEN mailen, Rest tropft in Folge-Runs nach", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const apps = [appOn(1, 61001), appOn(2, 61002), appOn(3, 61003), appOn(4, 61004), appOn(5, 61005)];
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({ appsByJob: { [def]: apps } }, { recorder }),
  });
  const body = await res.json();
  // Nur 3 gepostet — Überzählige bekommen KEIN Event (auch kein Seed!),
  // sonst würde der Dedupe sie dauerhaft verschlucken (genau Fall 9239).
  assertEquals(body.new_applications, 3);
  assertEquals(recorder.length, 3);
  assertEquals(recorder.map((r) => r.metadata.caregiver_id), [61005, 61004, 61003]); // application.id desc = neueste zuerst
  for (const r of recorder) {
    assertEquals(r.notify, true);
    assertEquals(r.metadata.seeded, undefined);
  }

  // Folge-Run: die 3 gemailten sind jetzt Historie (mit application_id, so wie
  // der Lauf oben sie gestempelt hat) → die restlichen 2 kommen dran.
  const recorder2: BridgeOptions["recorder"] = [];
  const past: EventRow[] = [[61003, 3], [61004, 4], [61005, 5]].map(([cg, appId]) => (
    { event_type: "application_received" as const, caregiver_id: cg, mamamia_job_offer_id: def, application_id: appId }
  ));
  const res2 = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD, past),
    fetchFn: makeFetch({ appsByJob: { [def]: apps } }, { recorder: recorder2 }),
  });
  assertEquals((await res2.json()).new_applications, 2);
  assertEquals(recorder2.map((r) => r.metadata.caregiver_id), [61002, 61001]);
});

Deno.test("cap: Interests teilen sich das Budget mit Bewerbungen (Apps zuerst)", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const def = VALID_LEAD.mamamia_job_offer_id as number;
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({
      appsByJob: { [def]: [appOn(1, 61001), appOn(2, 61002), appOn(3, 61003)] },
      interestsByJob: { [def]: [
        { id: 9, caregiver_id: 62001, rejected_at: null, caregiver: makeCaregiver({ id: 62001 }) },
      ] },
    }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 3); // Budget von den Apps aufgebraucht
  assertEquals(body.new_interests, 0); // Interest wartet auf den nächsten Run
  assertEquals(recorder.filter((r) => r.event === "caregiver_interest_shown").length, 0);
});

Deno.test("cap: gilt NICHT für Seeds — gebuchter Job registriert seine Historie vollständig", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const bookedNoFc: RawJobOffer = { id: JOB_B, status: "on_job", arrival_at: "2099-01-01 00:00:00", departure_at: "2099-12-31 00:00:00", final_confirmation: null };
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: makeFetch({
      jobOffers: [bookedNoFc],
      appsByJob: { [JOB_B]: [appOn(1, 63001), appOn(2, 63002), appOn(3, 63003), appOn(4, 63004), appOn(5, 63005)] },
    }, { recorder }),
  });
  const body = await res.json();
  assertEquals(body.new_applications, 5); // alle 5 geseedet, kein Cap
  assertEquals(recorder.length, 5);
  for (const r of recorder) assertEquals(r.notify, false);
});

// ─── Follow-up Discovery (Bug #25: Status-Dziedziczenie aus Mamamia) ────────

function makeDiscoverySupabase(
  candidates: Array<LeadRow & { status?: string | null }>,
  rec: {
    upserts?: Array<{ leadId: string; jobs: LeadJobUpsertRow[] }>;
    stamped?: string[];
    marked?: Array<{ leadId: string; jobId: number }>;
  },
): DetectSupabase {
  return {
    fetchLead: () => Promise.resolve(null),
    fetchActiveLeads: () => Promise.resolve([]), // nur Discovery soll laufen
    fetchPastEvents: () => Promise.resolve([]),
    fetchAppStatusEvents: () => Promise.resolve([]),
    refreshReminderPhotos: () => Promise.resolve(0),
    upsertLeadJobs(leadId, jobs) {
      rec.upserts?.push({ leadId, jobs });
      return Promise.resolve();
    },
    fetchDiscoveryLeads: () => Promise.resolve(candidates),
    stampLeadJobsChecked(leadId) {
      rec.stamped?.push(leadId);
      return Promise.resolve();
    },
    markLeadFolgeEinsatz(leadId, jobId) {
      rec.marked?.push({ leadId, jobId });
      return Promise.resolve();
    },
  };
}

const CLOSED_LEAD: LeadRow & { status?: string | null } = {
  ...VALID_LEAD,
  status: "betreuung_beauftragt",
};

Deno.test("discovery: geschlossener Lead + neuer geplanter MM-Job → folge_einsatz + Mirror + Stempel", async () => {
  resetCaches();
  const upserts: Array<{ leadId: string; jobs: LeadJobUpsertRow[] }> = [];
  const stamped: string[] = [];
  const marked: Array<{ leadId: string; jobId: number }> = [];
  const res = await handleRequest(makeReq({}), {
    secrets: SECRETS,
    supabase: makeDiscoverySupabase([CLOSED_LEAD], { upserts, stamped, marked }),
    fetchFn: makeFetch({ jobOffers: [searchJob(33777)] }),
  });
  const body = await res.json();
  assertEquals(res.status, 200);
  assertEquals(body.discovery_probed, 1);
  assertEquals(body.discovery_folge_einsatz, 1);
  assertEquals(body.discovery_errors, 0);
  assertEquals(marked, [{ leadId: CLOSED_LEAD.id, jobId: 33777 }]);
  assertEquals(stamped, [CLOSED_LEAD.id]);
  assertEquals(upserts.length, 1); // Mirror aktualisiert (Admin-Card)
  assertEquals(upserts[0].jobs[0].mamamia_job_offer_id, 33777);
  assertEquals(upserts[0].jobs[0].status, "geplant");
});

Deno.test("discovery: geschlossener Lead ohne geplanten Job → NUR Stempel + Mirror, kein Statuswechsel", async () => {
  resetCaches();
  const upserts: Array<{ leadId: string; jobs: LeadJobUpsertRow[] }> = [];
  const stamped: string[] = [];
  const marked: Array<{ leadId: string; jobId: number }> = [];
  const gebucht: RawJobOffer = { id: 400, status: "on_job", arrival_at: "2099-01-01 00:00:00", departure_at: "2099-12-31 00:00:00", final_confirmation: null };
  const res = await handleRequest(makeReq({}), {
    secrets: SECRETS,
    supabase: makeDiscoverySupabase([CLOSED_LEAD], { upserts, stamped, marked }),
    fetchFn: makeFetch({ jobOffers: [gebucht] }),
  });
  const body = await res.json();
  assertEquals(body.discovery_probed, 1);
  assertEquals(body.discovery_folge_einsatz, 0);
  assertEquals(marked, []);
  assertEquals(stamped, [CLOSED_LEAD.id]); // 6h-Takt greift trotzdem
  assertEquals(upserts.length, 1);
});

Deno.test("discovery: Adapter ohne Discovery-Methoden (Legacy-Fake) → Phase übersprungen, kein Crash", async () => {
  resetCaches();
  const res = await handleRequest(makeReq({}), {
    secrets: SECRETS,
    supabase: makeBatchSupabase([]),
    fetchFn: makeFetch({}),
  });
  const body = await res.json();
  assertEquals(res.status, 200);
  assertEquals(body.discovery_probed, 0);
  assertEquals(body.discovery_folge_einsatz, 0);
});

Deno.test("discovery: Mamamia-Probe wirft → error gezählt, Stempel TROTZDEM gesetzt (Re-Probe in 6h)", async () => {
  resetCaches();
  const stamped: string[] = [];
  const marked: Array<{ leadId: string; jobId: number }> = [];
  const res = await handleRequest(makeReq({}), {
    secrets: SECRETS,
    supabase: makeDiscoverySupabase([CLOSED_LEAD], { stamped, marked }),
    fetchFn: makeFetch({ jobOffersError: true }),
  });
  const body = await res.json();
  assertEquals(body.discovery_errors, 1);
  assertEquals(body.discovery_folge_einsatz, 0);
  assertEquals(marked, []);
  assertEquals(stamped, [CLOSED_LEAD.id]); // Kompromiss: permanent kaputter Customer blockiert nicht jeden Run
});

Deno.test("multi-job: auto-reject is per-job; a seeded-only anchor is never rejected", async () => {
  resetCaches();
  const recorder: BridgeOptions["recorder"] = [];
  const rejectRecorder: number[] = [];
  const old = new Date(Date.now() - 73 * 3600 * 1000).toISOString();
  const statusEvents: AppStatusEventRow[] = [
    // real (mailed) anchor → reject-eligible
    { event_type: "application_received", caregiver_id: 50001, created_at: old, mamamia_job_offer_id: JOB_B },
    // seeded anchor (never mailed) → must NOT be rejected (guard 1)
    { event_type: "application_received", caregiver_id: 80002, created_at: old, mamamia_job_offer_id: JOB_B, seeded: true },
  ];
  // past events mark both caregivers as already seen so the scan doesn't re-fire.
  const past: EventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: JOB_B },
    { event_type: "application_received", caregiver_id: 80002, mamamia_job_offer_id: JOB_B },
  ];
  Deno.env.set("AUTO_REJECT_ENABLED", "true");
  try {
    const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
      secrets: SECRETS,
      supabase: makeSupabase(VALID_LEAD, past, statusEvents),
      fetchFn: makeFetch({
        jobOffers: [searchJob(DEF), searchJob(JOB_B)],
        appsByJob: { [JOB_B]: [appOn(777, 50001), appOn(888, 80002)] },
        rejectRecorder,
      }, { recorder }),
    });
    const body = await res.json();
    assertEquals(body.auto_rejected, 1); // only 777 (real anchor); 888 seeded → spared
    assertEquals(rejectRecorder, [777]);
    const rej = recorder.find((r) => r.event === "application_rejected");
    assertEquals(rej?.metadata.mamamia_job_offer_id, JOB_B);
    assertEquals(rej?.metadata.application_id, 777);
  } finally {
    Deno.env.delete("AUTO_REJECT_ENABLED");
  }
});

// ── Registry #136: Auto-Absage je Bewerbung ──────────────────────────────────
// Nachbau Kundin 52dc3e9d: dieselbe Pflegekraft bewirbt sich nach einer Absage NEU
// auf denselben (Folge-)Job. Die Portal-Absage trägt die application_id als Text und
// KEINEN Job — sie fällt auf den Standard-Job des Leads, nicht auf das Paar.
const neuNachAbsage = (alterNeuH: number): { status: AppStatusEventRow[]; past: EventRow[] } => ({
  status: [
    { event_type: "application_received", caregiver_id: 50001, created_at: hoursAgo(alterNeuH + 19), mamamia_job_offer_id: JOB_B, application_id: 777 },
    { event_type: "application_rejected", caregiver_id: 50001, created_at: hoursAgo(alterNeuH + 18), application_id: 777 },
    { event_type: "application_received", caregiver_id: 50001, created_at: hoursAgo(alterNeuH), mamamia_job_offer_id: JOB_B, application_id: 778 },
  ],
  past: [
    { event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: JOB_B, application_id: 777 },
    { event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: JOB_B, application_id: 778 },
  ],
});

async function autoRejectLauf(status: AppStatusEventRow[], past: EventRow[], apps: ReturnType<typeof appOn>[]) {
  resetCaches();
  const rejectRecorder: number[] = [];
  Deno.env.set("AUTO_REJECT_ENABLED", "true");
  try {
    const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
      secrets: SECRETS,
      supabase: makeSupabase(VALID_LEAD, past, status),
      fetchFn: makeFetch({ jobOffers: [searchJob(DEF), searchJob(JOB_B)], appsByJob: { [JOB_B]: apps }, rejectRecorder }),
    });
    const body = await res.json();
    return { auto_rejected: body.auto_rejected as number, rejectRecorder };
  } finally {
    Deno.env.delete("AUTO_REJECT_ENABLED");
  }
}

Deno.test("auto-reject je Bewerbung (#136): neue Bewerbung nach Absage zählt ab IHREM Eingang, nicht ab dem alten", async () => {
  // Neue Bewerbung 778 ist 60 h alt, die alte 777 kam vor 79 h. Je Paar wäre 778 jetzt fällig.
  const { status, past } = neuNachAbsage(60);
  const r = await autoRejectLauf(status, past, [appOn(778, 50001)]);
  assertEquals(r.auto_rejected, 0);
  assertEquals(r.rejectRecorder, []);
});

Deno.test("auto-reject je Bewerbung (#136): nach 72 h ab ihrem Eingang wird die neue Bewerbung abgesagt — die alte Absage schützt sie nicht", async () => {
  const { status, past } = neuNachAbsage(73);
  const r = await autoRejectLauf(status, past, [appOn(778, 50001)]);
  assertEquals(r.auto_rejected, 1);
  assertEquals(r.rejectRecorder, [778]);
});

Deno.test("auto-reject je Bewerbung (#136): Reaktion auf DIESE Bewerbung (gleiche id als Text, ohne Job) → nicht abgelehnt", async () => {
  const { status, past } = neuNachAbsage(73);
  status.push({ event_type: "application_rejected", caregiver_id: 50001, created_at: hoursAgo(1), application_id: 778 });
  const r = await autoRejectLauf(status, past, [appOn(778, 50001)]);
  assertEquals(r.auto_rejected, 0);
});

Deno.test("auto-reject je Bewerbung (#136): Annahme ohne id auf dem Paar NACH dem Eingang → nicht abgelehnt; davor → abgelehnt", async () => {
  const nachher = neuNachAbsage(73);
  nachher.status.push({ event_type: "application_accepted_internal", caregiver_id: 50001, created_at: hoursAgo(2), mamamia_job_offer_id: JOB_B });
  assertEquals((await autoRejectLauf(nachher.status, nachher.past, [appOn(778, 50001)])).auto_rejected, 0);
  const vorher = neuNachAbsage(73);
  vorher.status.push({ event_type: "application_accepted_internal", caregiver_id: 50001, created_at: hoursAgo(80), mamamia_job_offer_id: JOB_B });
  assertEquals((await autoRejectLauf(vorher.status, vorher.past, [appOn(778, 50001)])).auto_rejected, 1);
});

Deno.test("auto-reject je Bewerbung (#136): Bewerbung ohne eigenen Eingang erbt keinen fremden Anker (Guard 1)", async () => {
  // 779 wurde dem Kunden noch nicht gemeldet (z. B. Mail-Deckel); das Paar hat nur den Eingang von 777.
  const status: AppStatusEventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, created_at: hoursAgo(90), mamamia_job_offer_id: JOB_B, application_id: 777 },
  ];
  const past: EventRow[] = [{ event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: JOB_B, application_id: 777 }];
  const r = await autoRejectLauf(status, past, [appOn(779, 50001)]);
  assertEquals(r.rejectRecorder, []);
});

Deno.test("auto-reject je Bewerbung (#136): Übergang — Eingang vor JE_BEWERBUNG_AB behält die alte Regel je Paar (keine Absage-Welle)", async () => {
  // Wie PROD e94d428b/fa62c164: frühere Reaktion auf das Paar, neue Bewerbung im September,
  // seitdem keine Reaktion. Je Bewerbung wäre sie längst fällig — sie bleibt verschont.
  const status: AppStatusEventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, created_at: "2026-09-07T14:02:37Z", mamamia_job_offer_id: JOB_B, application_id: 777 },
    { event_type: "application_rejected", caregiver_id: 50001, created_at: "2026-09-08T10:00:00Z", mamamia_job_offer_id: JOB_B, application_id: 777 },
    { event_type: "application_received", caregiver_id: 50001, created_at: "2026-09-14T12:17:25Z", mamamia_job_offer_id: JOB_B, application_id: 778 },
  ];
  const past: EventRow[] = [
    { event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: JOB_B, application_id: 777 },
    { event_type: "application_received", caregiver_id: 50001, mamamia_job_offer_id: JOB_B, application_id: 778 },
  ];
  assert(Date.parse(status[2].created_at) < Date.parse(JE_BEWERBUNG_AB));
  const r = await autoRejectLauf(status, past, [appOn(778, 50001)]);
  assertEquals(r.auto_rejected, 0);
  assertEquals(r.rejectRecorder, []);
});

Deno.test("Standard-Job fehlt in Mamamias Jobliste (gelöscht) → kein Scan, kein Fehler; leere Liste → Scan wie bisher", async () => {
  resetCaches();
  const calls: number[] = [];
  const base = makeFetch({ jobOffers: [searchJob(JOB_B)], appsByJob: { [JOB_B]: [] } });
  const fetchFn: typeof fetch = async (input, init) => {
    const raw = (init as { body?: string } | undefined)?.body;
    const b = typeof raw === "string" ? JSON.parse(raw) : {};
    if (typeof b.query === "string" && b.query.includes("DetectListApplications")) calls.push(b.variables.job_offer_id);
    if (typeof b.query === "string" && b.query.includes("DetectListApplications") && b.variables.job_offer_id === DEF) {
      return new Response(JSON.stringify({ errors: [{ message: "Internal server error" }] }), { status: 200 });
    }
    return base(input, init);
  };
  const res = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), { secrets: SECRETS, supabase: makeSupabase(VALID_LEAD), fetchFn });
  const body = await res.json();
  assertEquals(calls.includes(DEF), false);
  assertEquals(body.job_scan_errors, 0);
  assertEquals(body.kompletny, true);

  resetCaches();
  calls.length = 0;
  const leer = makeFetch({ jobOffers: [] });
  const res2 = await handleRequest(makeReq({ lead_id: VALID_LEAD.id }), {
    secrets: SECRETS,
    supabase: makeSupabase(VALID_LEAD),
    fetchFn: async (input, init) => {
      const raw = (init as { body?: string } | undefined)?.body;
      const b = typeof raw === "string" ? JSON.parse(raw) : {};
      if (typeof b.query === "string" && b.query.includes("DetectListApplications")) calls.push(b.variables.job_offer_id);
      return leer(input, init);
    },
  });
  assertEquals((await res2.json()).jobs_scanned, 1);
  assertEquals(calls, [DEF]);
});
