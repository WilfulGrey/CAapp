// Absage-Mail (Registry #221): Regeln, Meldung an die Bridge und Einbau in die Lead-Visite.
import { assert, assertEquals } from "@std/assert";
import {
  type AbsageConfirmation,
  type AbsageErgebnis,
  type AbsageJob,
  absageAusJobs,
  absageModus,
  type Buchung,
} from "../absage.ts";
import { type DetectSecrets, type DetectSupabase, meldeAbsagenFuer, parseMamamiaTimestamp } from "../index.ts";
import { type ListonoszFns, odswiez } from "../listonosz.ts";
import { _resetAgencyTokenCache } from "../../_shared/mamamiaClient.ts";

// Montag, 28.12.2026, 12:00 Berlin.
const JETZT = new Date("2026-12-28T11:00:00Z");
const vorMin = (m: number) => new Date(JETZT.getTime() - m * 60_000).toISOString();
const BUCHUNG: Buchung = { mamamia_job_offer_id: 33001, caregiver_id: 501, caregiver_name: "Anna K.", created_at: "2026-12-10T09:00:00Z" };

const absage = (over: Partial<AbsageConfirmation> = {}): AbsageConfirmation => ({
  id: 4711,
  rejected_at: vorMin(30),
  reject_type: "caregiverAgency",
  reject_category: "caregiver",
  arrival_date: "2027-01-08",
  caregiver_id: 501,
  ...over,
});
const job = (over: Partial<AbsageJob> = {}, a: Partial<AbsageConfirmation> = {}): AbsageJob => ({
  id: 33001,
  status: "search",
  visibility: "public",
  final_confirmation: null,
  reject_confirmations: [absage(a)],
  ...over,
});
const pruefe = (jobs: AbsageJob[], b = BUCHUNG): AbsageErgebnis => absageAusJobs(jobs, b, JETZT, parseMamamiaTimestamp);
const grund = (e: AbsageErgebnis) => "grund" in e ? e.grund : JSON.stringify(e);
const warten = (e: AbsageErgebnis) => "warten" in e ? e.warten : JSON.stringify(e);

Deno.test("Pflegekraft sagt ab, Job ist wieder offen → Mail", () => {
  assertEquals(pruefe([job()]), {
    daten: {
      confirmation_id: 4711,
      mamamia_job_offer_id: 33001,
      caregiver_id: 501,
      caregiver_name: "Anna K.",
      pflegekraft_hat_abgesagt: true,
      abgesagt_am: vorMin(30),
    },
  });
});

Deno.test("neuer Job statt des alten → Mail, solange einer der Jobs offen ist", () => {
  const e = pruefe([job({ visibility: "hide" }), { id: 33050, status: "search", visibility: "public_limited", final_confirmation: null }]);
  assert("daten" in e);
});

Deno.test("Grund bei Einsatz oder Agentur → Mail mit neutralem Wortlaut", () => {
  const e = pruefe([job({}, { reject_category: "vitanas" })]);
  assert("daten" in e);
  assertEquals([e.daten.pflegekraft_hat_abgesagt, e.daten.ohne_mail], [false, undefined]);
});

Deno.test("Kunde hat selbst abgesagt → keine Mail", () => {
  assertEquals(grund(pruefe([job({}, { reject_category: "family" })])), "kunde_hat_abgesagt");
});

Deno.test("erst nach 15 Minuten, ohne Kategorie nach 60", () => {
  assertEquals(warten(pruefe([job({}, { rejected_at: vorMin(14) })])), "frisch");
  for (const reject_category of [null, "unknown"]) {
    const e = pruefe([job({}, { rejected_at: vorMin(30), reject_category })]);
    assertEquals(e, { warten: "kategorie_offen", abMs: JETZT.getTime() + 30 * 60_000 });
  }
});

Deno.test("Kategorie bleibt unklar: Agentur der Pflegekraft → neutrale Mail, SA-Portal → nur Eintrag", () => {
  const cga = pruefe([job({}, { rejected_at: vorMin(61), reject_category: "unknown" })]);
  assert("daten" in cga);
  assertEquals([cga.daten.pflegekraft_hat_abgesagt, cga.daten.ohne_mail], [false, undefined]);
  for (const reject_type of ["serviceAgency", null]) {
    const sa = pruefe([job({}, { rejected_at: vorMin(61), reject_category: null, reject_type })]);
    assert("daten" in sa);
    assertEquals(sa.daten.ohne_mail, "grund_unklar");
  }
});

Deno.test("Storno im SA-Portal mit klarem Grund → Mail", () => {
  const e = pruefe([job({}, { reject_type: "serviceAgency" })]);
  assert("daten" in e);
  assertEquals(e.daten.ohne_mail, undefined);
});

Deno.test("Job noch nicht wieder offen → warten; nach 48 h Schluss", () => {
  assertEquals(warten(pruefe([job({ visibility: "hide" })])), "keine_offene_suche");
  assertEquals(grund(pruefe([job({ visibility: "hide" }, { rejected_at: vorMin(48 * 60 + 1) })])), "alt");
  assertEquals(grund(pruefe([job({}, { rejected_at: vorMin(48 * 60 + 1) })])), "alt");
});

Deno.test("wieder gebucht oder Ersatz da → keine Mail", () => {
  const danach = vorMin(10);
  assertEquals(grund(pruefe([job({ final_confirmation: { id: 1, created_at: danach, caregiver_id: 501 } })])), "wieder_gebucht");
  assertEquals(grund(pruefe([job({ final_confirmation: { id: 1, created_at: danach, caregiver_id: 777 } })])), "ersatz_gebucht");
  const neuerJob = (cg: number, created_at: string) => ({ id: 33050, status: "accepted", visibility: "hide", final_confirmation: { id: 2, created_at, caregiver_id: cg } });
  assertEquals(grund(pruefe([job(), neuerJob(501, danach)])), "wieder_gebucht");
  assertEquals(grund(pruefe([job(), neuerJob(777, danach)])), "ersatz_gebucht");
  // Eine ältere Buchung an einem anderen Einsatz ist kein Ersatz.
  assert("daten" in pruefe([job(), neuerJob(777, "2026-12-01T10:00:00Z")]));
});

Deno.test("Pflegekraft war schon vor Ort → keine Mail; Absage am Anreisetag → Mail", () => {
  assertEquals(grund(pruefe([job({}, { arrival_date: "2026-12-27" })])), "nach_anreise");
  assert("daten" in pruefe([job({}, { arrival_date: "2026-12-28 00:00:00" })]));
});

Deno.test("nur die Buchung, die der Kunde kennt", () => {
  assertEquals(grund(pruefe([job({}, { caregiver_id: 999 })])), "keine_absage");
  assertEquals(grund(pruefe([job({ reject_confirmations: [] })])), "keine_absage");
  assertEquals(grund(pruefe([job({}, { rejected_at: "2026-12-10T08:00:00Z" })])), "keine_absage", "Storno vor dieser Buchung");
  assertEquals(grund(pruefe([job({ id: 1 })])), "kein_job");
  assertEquals(grund(pruefe([job({}, { arrival_date: null })])), "format");
});

Deno.test("absageModus: nur test/live schalten ein", () => {
  assertEquals([undefined, "", "1", "aus", "test", " LIVE "].map(absageModus), ["aus", "aus", "aus", "aus", "test", "live"]);
});

// ─── Meldung an die Bridge ─────────────────────────────────────────────────

const SECRETS: DetectSecrets = {
  supabaseUrl: "https://supabase.test",
  supabaseServiceKey: "k",
  mamamiaEndpoint: "https://mamamia.test/graphql",
  mamamiaAuthEndpoint: "https://mamamia.test/graphql/auth",
  mamamiaAgencyEmail: "a@test",
  mamamiaAgencyPassword: "p",
  kostenrechnerUrl: "https://kr.test/",
};
const LEAD = { id: "lead-1", token: "tok-1", mamamia_customer_id: 100 };

function aufbau(o: {
  jobs?: AbsageJob[] | "error";
  buchungen?: Buchung[];
  stand?: Array<{ confirmation_id: number | null; test: boolean }>;
  bridgeStatus?: number;
} = {}) {
  const bridge: Array<{ event: string; token: string; metadata: Record<string, unknown> }> = [];
  const graphql: unknown[] = [];
  const supabase = {
    fetchAbsageBuchungen: () => Promise.resolve(o.buchungen ?? [BUCHUNG]),
    fetchAbsageStand: () => Promise.resolve(o.stand ?? []),
  } as unknown as DetectSupabase;
  const fetchFn: typeof fetch = (input, init) => {
    const url = String(input);
    const body = JSON.parse(String((init as { body?: string } | undefined)?.body ?? "{}"));
    if (url.endsWith("/graphql/auth")) {
      return Promise.resolve(Response.json({ data: { LoginAgency: { id: 1, name: "A", email: "a@b", token: "jwt" } } }));
    }
    if (url.endsWith("/graphql")) {
      graphql.push(body.variables);
      return Promise.resolve(Response.json(
        o.jobs === "error" ? { errors: [{ message: "boom" }] } : { data: { Customer: { id: 100, job_offers: o.jobs ?? [job()] } } },
      ));
    }
    assertEquals(url, "https://kr.test/api/lead-event");
    bridge.push(body);
    return Promise.resolve(new Response("{}", { status: o.bridgeStatus ?? 200 }));
  };
  return { deps: { secrets: SECRETS, supabase, fetchFn }, bridge, graphql };
}

async function melde(modus: string | null, a: ReturnType<typeof aufbau>) {
  _resetAgencyTokenCache();
  if (modus) Deno.env.set("ABSAGE_MAILS", modus);
  try {
    return await meldeAbsagenFuer(a.deps, LEAD, JETZT);
  } finally {
    Deno.env.delete("ABSAGE_MAILS");
  }
}

Deno.test("Schalter aus → gelesen, aber nichts gemeldet", async () => {
  const a = aufbau();
  const r = await melde(null, a);
  assertEquals([a.graphql, a.bridge.length, r.gemeldet, r.modus], [[{ id: 100 }], 0, 0, "aus"]);
});

Deno.test("live → eine Meldung mit allem, was die Mail braucht", async () => {
  const a = aufbau();
  const r = await melde("live", a);
  assertEquals([r.gemeldet, r.fehler], [1, 0]);
  assertEquals(a.bridge, [{
    token: "tok-1",
    event: "caregiver_cancelled",
    notify: true,
    metadata: {
      confirmation_id: 4711,
      mamamia_job_offer_id: 33001,
      caregiver_id: 501,
      caregiver_name: "Anna K.",
      pflegekraft_hat_abgesagt: true,
      abgesagt_am: vorMin(30),
    },
  }] as unknown as typeof a.bridge);
});

Deno.test("schon gemeldet → still; eine Test-Meldung sperrt live nicht", async () => {
  const live = aufbau({ stand: [{ confirmation_id: 4711, test: false }] });
  assertEquals([(await melde("live", live)).gemeldet, live.bridge.length], [0, 0]);
  const nachTest = aufbau({ stand: [{ confirmation_id: 4711, test: true }] });
  assertEquals((await melde("live", nachTest)).gemeldet, 1);
  const test = aufbau();
  await melde("test", test);
  assertEquals(test.bridge[0].metadata.test, true);
});

Deno.test("keine Buchung → mamamia wird nicht gefragt", async () => {
  const a = aufbau({ buchungen: [] });
  await melde("live", a);
  assertEquals(a.graphql.length, 0);
});

Deno.test("Fehler von mamamia oder Bridge → gezählt, nichts verloren", async () => {
  assertEquals((await melde("live", aufbau({ jobs: "error" }))).fehler, 1);
  const r = await melde("live", aufbau({ bridgeStatus: 500 }));
  assertEquals([r.gemeldet, r.fehler], [0, 1]);
});

Deno.test("wartender Fall nennt den nächsten Zeitpunkt", async () => {
  const r = await melde("live", aufbau({ jobs: [job({}, { rejected_at: vorMin(5) })] }));
  assertEquals([r.gemeldet, r.wiederAbMs], [0, JETZT.getTime() + 10 * 60_000]);
});

// ─── Einbau in die Visite ──────────────────────────────────────────────────

async function visite(absageErgebnis: { modus: "aus" | "live"; fehler?: number; wiederAbMs?: number | null }, status = "folge_einsatz") {
  const ablauf: string[] = [];
  const fns = {
    detect: () => {
      ablauf.push("detect");
      return Promise.resolve({ kompletny: true, cap_deferred: 0 });
    },
    discoverLead: () => Promise.resolve({ folgeEinsatz: false }),
    meldeAbsagenFuer: () => {
      ablauf.push("absage");
      return Promise.resolve({ buchungen: 1, gemeldet: 0, fehler: 0, wiederAbMs: null, ...absageErgebnis });
    },
  } as unknown as ListonoszFns;
  const supabase = { detectClaim: () => Promise.resolve(null), fetchAnreiseKandidatenFuerLead: () => Promise.resolve([]) } as unknown as DetectSupabase;
  const r = await odswiez(
    { id: "L1", token: "tok", email: "k@test", mamamia_customer_id: 100, mamamia_job_offer_id: 200, status, token_expires_at: null },
    { secrets: SECRETS, supabase },
    fns,
    JETZT,
  );
  return { ablauf, r };
}

Deno.test("Visite: Absage vor den Bewerbungen, Termin zum Wiederkommen", async () => {
  const { ablauf, r } = await visite({ modus: "live", wiederAbMs: JETZT.getTime() + 600_000 });
  assertEquals(ablauf, ["absage", "detect"]);
  assertEquals([r.wynik, r.nextAt?.getTime()], ["ok", JETZT.getTime() + 660_000]);
});

Deno.test("Visite: Fehler zählt nur, wenn die Mail eingeschaltet ist", async () => {
  assertEquals((await visite({ modus: "live", fehler: 1 })).r.wynik, "fehler");
  assertEquals((await visite({ modus: "aus", fehler: 1 })).r.wynik, "ok");
});

Deno.test("Visite: Kunde hat kein Interesse mehr → kein Absage-Schritt", async () => {
  assertEquals((await visite({ modus: "live" }, "nicht_interessiert")).ablauf, []);
});
