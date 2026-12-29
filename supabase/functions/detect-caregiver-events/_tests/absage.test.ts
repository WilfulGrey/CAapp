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

// Montag, 04.01.2027, 12:00 Berlin.
const JETZT = new Date("2027-01-04T11:00:00Z");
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
/** Stand der Kundenmail: "jetzt" oder worauf gewartet wird. */
const kunde = (e: AbsageErgebnis) =>
  !("kunde" in e) ? JSON.stringify(e) : "warten" in e.kunde ? e.kunde.warten : "jetzt";
const DATEN = {
  confirmation_id: 4711,
  mamamia_job_offer_id: 33001,
  caregiver_id: 501,
  caregiver_name: "Anna K.",
  pflegekraft_hat_abgesagt: true,
  abgesagt_am: vorMin(30),
  anreise: "2027-01-08",
  storniert_von: "agentur",
  grund_offen: false,
  suche_offen: true,
  kunde_ab: vorMin(0),
};

Deno.test("Pflegekraft sagt ab, Job ist wieder offen → nach 30 Minuten Mail an den Kunden", () => {
  assertEquals(pruefe([job()]) as unknown, { daten: DATEN, kunde: { jetzt: true } });
});

Deno.test("in den ersten 30 Minuten: Team erfährt es, Kunde noch nicht", () => {
  for (const [min, reject_category] of [[0, null], [1, "caregiver"], [29, "caregiver"], [29, "unknown"]] as const) {
    const e = pruefe([job({}, { rejected_at: vorMin(min), reject_category })]);
    assert("daten" in e);
    assertEquals(e.kunde, { warten: "frist", abMs: JETZT.getTime() + (30 - min) * 60_000 });
    assertEquals(e.daten.kunde_ab, vorMin(min - 30));
  }
});

Deno.test("neuer Job statt des alten → Mail, solange einer der Jobs offen ist", () => {
  const e = pruefe([job({ visibility: "hide" }), { id: 33050, status: "search", visibility: "public_limited", final_confirmation: null }]);
  assert("daten" in e);
});

Deno.test("Grund bei Einsatz oder Agentur → Mail mit neutralem Wortlaut", () => {
  const e = pruefe([job({}, { reject_category: "vitanas" })]);
  assert("daten" in e);
  assertEquals([e.daten.pflegekraft_hat_abgesagt, kunde(e)], [false, "jetzt"]);
});

Deno.test("Kunde hat selbst abgesagt → keine Mail, auch nicht ans Team", () => {
  assertEquals(grund(pruefe([job({}, { reject_category: "family" })])), "kunde_hat_abgesagt");
});

Deno.test("Kategorie bleibt unklar: Agentur der Pflegekraft → neutrale Mail, SA-Portal → wartet auf die nächste Bewerbung", () => {
  const cga = pruefe([job({}, { reject_category: "unknown" })]);
  assert("daten" in cga);
  assertEquals([cga.daten.pflegekraft_hat_abgesagt, cga.daten.grund_offen, kunde(cga)], [false, false, "jetzt"]);
  for (const [reject_type, von] of [["serviceAgency", "sa_portal"], [null, null]] as const) {
    const sa = pruefe([job({}, { reject_category: null, reject_type })]);
    assert("daten" in sa);
    assertEquals([sa.daten.storniert_von, sa.daten.grund_offen, kunde(sa)], [von, true, "grund_offen"]);
  }
});

Deno.test("Storno im SA-Portal mit klarem Grund → Mail", () => {
  const e = pruefe([job({}, { reject_type: "serviceAgency" })]);
  assert("daten" in e);
  assertEquals([e.daten.grund_offen, kunde(e)], [false, "jetzt"]);
});

Deno.test("Job noch nicht wieder offen → warten; nach 48 h Schluss", () => {
  const zu = pruefe([job({ visibility: "hide" })]);
  assert("daten" in zu);
  assertEquals([zu.daten.suche_offen, kunde(zu)], [false, "keine_offene_suche"]);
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
  assertEquals(grund(pruefe([job({}, { arrival_date: "2027-01-03" })])), "nach_anreise");
  assert("daten" in pruefe([job({}, { arrival_date: "2027-01-04 00:00:00" })]));
});

Deno.test("nur die Buchung, die der Kunde kennt", () => {
  assertEquals(grund(pruefe([job({}, { caregiver_id: 999 })])), "keine_absage");
  assertEquals(grund(pruefe([job({ reject_confirmations: [] })])), "keine_absage");
  assertEquals(grund(pruefe([job({}, { rejected_at: "2026-12-10T08:00:00Z" })])), "keine_absage", "Storno vor dieser Buchung");
  assertEquals(grund(pruefe([job({ id: 1 })])), "kein_job");
  assertEquals(grund(pruefe([job({}, { arrival_date: null })])), "format");
});

Deno.test("absageModus: ohne Wert an, unbekannter Wert aus", () => {
  assertEquals([undefined, "", "1", "aus", "test", " LIVE "].map(absageModus), ["live", "live", "aus", "aus", "test", "live"]);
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
  stand?: Array<{ event: string; confirmation_id: number | null; test: boolean }>;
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
  const r = await melde("aus", a);
  assertEquals([a.graphql, a.bridge.length, r.gemeldet, r.modus], [[{ id: 100 }], 0, 0, "aus"]);
});

const TEAM = "caregiver_cancelled";
const KUNDE = "caregiver_cancelled_customer_info";
const gemeldet = (event: string, test = false) => ({ event, confirmation_id: 4711, test });
const frisch = (min = 1) => [job({}, { rejected_at: vorMin(min), reject_category: null })];

Deno.test("frische Absage → sofort ans Team, Termin für den Kunden nach 30 Minuten", async () => {
  const a = aufbau({ jobs: frisch() });
  const r = await melde(null, a); // kein Secret gesetzt = eingeschaltet
  assertEquals([a.bridge.map((x) => x.event), r.gemeldet, r.wiederAbMs], [[TEAM], 1, JETZT.getTime() + 29 * 60_000]);
});

Deno.test("nach 30 Minuten → Meldung für den Kunden, das Team nicht noch einmal", async () => {
  const a = aufbau({ stand: [gemeldet(TEAM)] });
  const r = await melde("live", a);
  assertEquals([r.gemeldet, r.fehler], [1, 0]);
  assertEquals(a.bridge, [{ token: "tok-1", event: KUNDE, notify: true, metadata: DATEN }] as unknown as typeof a.bridge);
});

Deno.test("spät entdeckt → erst Team, dann Kunde", async () => {
  const a = aufbau();
  await melde("live", a);
  assertEquals(a.bridge.map((x) => x.event), [TEAM, KUNDE]);
});

Deno.test("Team-Mail scheitert → auch der Kunde bekommt noch nichts", async () => {
  const a = aufbau({ bridgeStatus: 502 });
  const r = await melde("live", a);
  assertEquals([a.bridge.map((x) => x.event), r.gemeldet, r.fehler], [[TEAM], 0, 1]);
});

Deno.test("Grund bleibt unklar → keine Freigabe nach Zeit, die Mail wartet auf die nächste Bewerbung", async () => {
  const a = aufbau({ stand: [gemeldet(TEAM)], jobs: [job({}, { reject_type: "serviceAgency", reject_category: null })] });
  const r = await melde("live", a);
  assertEquals([a.bridge.length, r.fehler, r.wiederAbMs], [0, 0, JETZT.getTime() + 30 * 60_000]);
});

Deno.test("nach der Team-Mail erledigt (Kunde wollte nicht mehr, Ersatz gebucht) → geplante Kundenmail stoppen", async () => {
  const familie = [job({}, { reject_category: "family" })];
  const ersatz = [job({ final_confirmation: { id: 1, created_at: vorMin(5), caregiver_id: 777 } })];
  for (const [jobs, grund] of [[familie, "kunde_hat_abgesagt"], [ersatz, "ersatz_gebucht"]] as const) {
    const a = aufbau({ jobs, stand: [gemeldet(TEAM)] });
    assertEquals((await melde("live", a)).gemeldet, 1);
    assertEquals([a.bridge[0].event, a.bridge[0].metadata.ohne_mail, a.bridge[0].metadata.confirmation_id], [KUNDE, grund, 4711]);
    for (const [modus, stand] of [["live", []], ["live", [gemeldet(TEAM), gemeldet(KUNDE)]], ["aus", [gemeldet(TEAM)]]] as const) {
      const still = aufbau({ jobs, stand: [...stand] });
      await melde(modus, still);
      assertEquals(still.bridge.length, 0);
    }
  }
});

Deno.test("beides gemeldet → still; Test-Meldungen sperren live nicht", async () => {
  const live = aufbau({ stand: [gemeldet(TEAM), gemeldet(KUNDE)] });
  assertEquals([(await melde("live", live)).gemeldet, live.bridge.length], [0, 0]);
  const nachTest = aufbau({ stand: [gemeldet(TEAM, true), gemeldet(KUNDE, true)] });
  assertEquals((await melde("live", nachTest)).gemeldet, 2);
  const test = aufbau();
  await melde("test", test);
  assertEquals(test.bridge.map((x) => x.metadata.test), [true, true]);
});

Deno.test("Absage von vor dem Einschalten → niemand bekommt eine Mail", async () => {
  const a = aufbau({ jobs: [job({}, { rejected_at: "2026-12-29T08:00:00Z" })] });
  _resetAgencyTokenCache();
  const r = await meldeAbsagenFuer(a.deps, LEAD, new Date("2026-12-29T12:00:00Z"));
  assertEquals([a.graphql.length, a.bridge.length, r.fehler], [1, 0, 0]);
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
  const r = await melde("live", aufbau({ stand: [gemeldet(TEAM)], jobs: frisch(20) }));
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

Deno.test("Visite: Absage-Schritt scheitert → Bewerbungen warten auf die nächste Visite; ausgeschaltet zählt der Fehler nicht", async () => {
  const live = await visite({ modus: "live", fehler: 1 });
  assertEquals([live.ablauf, live.r.wynik], [["absage"], "fehler"]);
  const aus = await visite({ modus: "aus", fehler: 1 });
  assertEquals([aus.ablauf, aus.r.wynik], [["absage", "detect"], "ok"]);
});

Deno.test("Visite: Kunde hat kein Interesse mehr → kein Absage-Schritt", async () => {
  assertEquals((await visite({ modus: "live" }, "nicht_interessiert")).ablauf, []);
});
