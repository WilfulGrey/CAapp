// Listonosz: rotacja, wizyta u leada, tryb retry, alarmy (docs/mm-events-plan.md, PR 3).
import { assert, assertEquals } from "@std/assert";
import {
  type Gesundheit,
  istAktiv,
  istDiscovery,
  type LeadStan,
  type ListonoszFns,
  type ListonoszSupabase,
  odswiez,
  przetworzKolejke,
  pruefeGesundheit,
  type QueueRow,
  type RetryOpts,
  runEvents,
  runRetry,
  type Wynik,
} from "../listonosz.ts";
import { type DetectResult, type DetectSecrets, handleRequest, type HandlerDeps } from "../index.ts";

const SECRETS: DetectSecrets = {
  supabaseUrl: "https://supabase.test",
  supabaseServiceKey: "k",
  mamamiaEndpoint: "https://mm.test/graphql",
  mamamiaAuthEndpoint: "https://mm.test/graphql/auth",
  mamamiaAgencyEmail: "a@test",
  mamamiaAgencyPassword: "p",
  kostenrechnerUrl: "https://kr.test",
};
const JETZT = new Date("2026-12-01T10:00:00Z");
const JUTRO = "2026-12-20T00:00:00Z";

function lead(over: Partial<LeadStan> = {}): LeadStan {
  return {
    id: "L1",
    token: "tok",
    email: "k@test",
    mamamia_customer_id: 100,
    mamamia_job_offer_id: 200,
    status: "angebot_requested",
    token_expires_at: JUTRO,
    ...over,
  };
}

function detectResult(over: Partial<DetectResult> = {}): DetectResult {
  return {
    lead_id: "L1",
    new_applications: 0,
    new_interests: 0,
    skipped_no_caregiver_data: 0,
    bridge_errors: 0,
    auto_rejected: 0,
    accepted_detected: 0,
    lead_jobs_synced: 0,
    jobs_scanned: 1,
    job_scan_errors: 0,
    cap_deferred: 0,
    kompletny: true,
    ...over,
  };
}

interface Zapis {
  zamkniete: Array<{ ids: number[]; blad: string | null }>;
  ponowione: Array<{ ids: number[] }>;
  releases: Array<{ lead: string; wynik: Wynik; nextAt: Date | null | undefined }>;
  runs: string[];
  alarme: string[];
  maile: string[];
}

function fakeSupa(opts: {
  leads?: Record<string, LeadStan>;
  kolejka?: string[];
  busyRuns?: string[];
  anreise?: Record<string, number[]>;
  g?: Partial<Gesundheit>;
  alarmFrei?: boolean;
  mailOk?: boolean;
  lockFrei?: boolean;
  kolejkaDue?: QueueRow[];
  busyLeads?: string[];
} = {}): { supa: ListonoszSupabase & Record<string, unknown>; zapis: Zapis } {
  const zapis: Zapis = { zamkniete: [], ponowione: [], releases: [], runs: [], alarme: [], maile: [] };
  const kolejka = [...(opts.kolejka ?? [])];
  const supa = {
    // minimalny DetectSupabase (router)
    fetchLead: (id: string) => Promise.resolve(opts.leads?.[id] ?? null),
    fetchActiveLeads: () => Promise.resolve([]),
    fetchPastEvents: () => Promise.resolve([]),
    fetchAppStatusEvents: () => Promise.resolve([]),
    refreshReminderPhotos: () => Promise.resolve(0),
    // Listonosz
    fetchLeadStan: (id: string) => Promise.resolve(opts.leads?.[id] ?? null),
    detectClaim: () => {
      const id = kolejka.shift();
      return Promise.resolve(id ? { lead_id: id, lock_token: `t-${id}` } : null);
    },
    detectLock: (id: string) => Promise.resolve(opts.lockFrei === false || opts.busyLeads?.includes(id) ? null : `t-${id}`),
    queueDue: () => Promise.resolve(opts.kolejkaDue ?? []),
    leadsFuerKunden: (pks: number[]) =>
      Promise.resolve(Object.values(opts.leads ?? {}).filter((l) => pks.includes(l.mamamia_customer_id as number))),
    queueClose: (ids: number[], blad: string | null = null) => {
      zapis.zamkniete.push({ ids, blad });
      return Promise.resolve();
    },
    queueRetry: (rows: QueueRow[]) => {
      zapis.ponowione.push({ ids: rows.map((r) => r.id) });
      return Promise.resolve();
    },
    detectRelease: (id: string, _t: string, wynik: Wynik, nextAt?: Date | null) => {
      zapis.releases.push({ lead: id, wynik, nextAt });
      return Promise.resolve();
    },
    detectSyncState: () => Promise.resolve({ dodane: 0, usuniete: 0, przyciete: 0 }),
    runStart: (mode: string) => {
      zapis.runs.push(`start:${mode}`);
      return Promise.resolve(opts.busyRuns?.includes(mode) ? null : `run-${mode}`);
    },
    runEnd: (mode: string, _t: string, ok: boolean) => {
      zapis.runs.push(`end:${mode}:${ok}`);
      return Promise.resolve();
    },
    alarmClaim: (k: string) => {
      zapis.alarme.push(k);
      return Promise.resolve(opts.alarmFrei !== false);
    },
    alarmRelease: (k: string) => {
      zapis.alarme.push(`release:${k}`);
      return Promise.resolve();
    },
    fetchAnreiseKandidatenFuerLead: (id: string) =>
      Promise.resolve((opts.anreise?.[id] ?? []).map((job) => ({ lead_id: id, token: "tok", mamamia_job_offer_id: job }))),
    gesundheit: () =>
      Promise.resolve({ ueberfaellig: 0, ueberfaelligBeispiele: [], quarantaene: 0, lastOk: {}, ...opts.g } as Gesundheit),
    alarmMail: (betreff: string) => {
      zapis.maile.push(betreff);
      return Promise.resolve(opts.mailOk !== false);
    },
  };
  return { supa: supa as unknown as ListonoszSupabase & Record<string, unknown>, zapis };
}

function fakeFns(over: Partial<ListonoszFns> = {}, wywolania: string[] = []): ListonoszFns {
  return {
    detect: (l) => {
      wywolania.push(`detect:${l.id}`);
      return Promise.resolve(detectResult({ lead_id: l.id }));
    },
    discoverLead: (l) => {
      wywolania.push(`discover:${l.id}`);
      return Promise.resolve({ folgeEinsatz: false });
    },
    meldeAnreisenFuer: (_d, k) => {
      wywolania.push(`anreise:${k.map((x) => x.mamamia_job_offer_id).join(",")}`);
      return Promise.resolve({ mode: "anreise", modus: "live", kandidaten: k.length, gemeldet: 0, bekannt: 0, uebersprungen: 0, fehler: 0, frisch: 0 });
    },
    retryAcceptanceSyncs: () => Promise.resolve({ scanned: 0, completed: 0, errors: 0, alerts: 0 }),
    ...over,
  };
}

const deps = (supa: unknown): HandlerDeps => ({ secrets: SECRETS, supabase: supa as HandlerDeps["supabase"] });

// ─── Filtry (muszą zgadzać się z fetchActiveLeads / fetchDiscoveryLeads / SQL) ──

Deno.test("istAktiv / istDiscovery: te same reguły co dotąd", () => {
  const t = JETZT.getTime();
  assert(istAktiv(lead(), t));
  assert(!istAktiv(lead({ token_expires_at: "2026-11-01T00:00:00Z" }), t), "wygasły token");
  assert(istAktiv(lead({ status: "folge_einsatz", token_expires_at: "2026-11-01T00:00:00Z" }), t), "folge_einsatz zawsze");
  assert(!istAktiv(lead({ status: "nicht_interessiert" }), t));
  assert(!istAktiv(lead({ mamamia_job_offer_id: null }), t));
  assert(istDiscovery(lead({ status: "betreuung_beauftragt" }), t));
  assert(istDiscovery(lead({ token_expires_at: "2026-11-01T00:00:00Z" }), t));
  assert(!istDiscovery(lead({ status: "nicht_interessiert", token_expires_at: "2026-11-01T00:00:00Z" }), t));
  assert(!istDiscovery(lead(), t), "aktywny nie jest kandydatem discovery");
});

// ─── odswiez ───────────────────────────────────────────────────────────────

Deno.test("odswiez: aktywny lead → detect, wynik ok", async () => {
  const w: string[] = [];
  const { supa } = fakeSupa();
  const r = await odswiez(lead(), deps(supa), fakeFns({}, w), JETZT);
  assertEquals(w, ["detect:L1"]);
  assertEquals(r.wynik, "ok");
  assertEquals(r.nextAt, null);
});

Deno.test("odswiez: nicht_interessiert → anreise tak, detect nie", async () => {
  const w: string[] = [];
  const { supa } = fakeSupa({ anreise: { L1: [300] } });
  const r = await odswiez(lead({ status: "nicht_interessiert" }), deps(supa), fakeFns({}, w), JETZT);
  assertEquals(w, ["anreise:300"]);
  assertEquals(r.wynik, "ok");
});

Deno.test("odswiez: zamknięty lead z nowym jobem → discovery, folge_einsatz i detect w tym samym przebiegu", async () => {
  const w: string[] = [];
  const { supa } = fakeSupa();
  const fns = fakeFns({
    discoverLead: (l) => {
      w.push(`discover:${l.id}`);
      return Promise.resolve({ folgeEinsatz: true });
    },
  }, w);
  const r = await odswiez(lead({ status: "betreuung_beauftragt" }), deps(supa), fns, JETZT);
  assertEquals(w, ["discover:L1", "detect:L1"]);
  assert(r.folgeEinsatz);
});

Deno.test("odswiez: zamknięty lead bez nowego joba → discovery, bez detect", async () => {
  const w: string[] = [];
  const { supa } = fakeSupa();
  await odswiez(lead({ status: "betreuung_beauftragt" }), deps(supa), fakeFns({}, w), JETZT);
  assertEquals(w, ["discover:L1"]);
});

Deno.test("odswiez: świeży wpis przyjazdu → wróć za 11 min", async () => {
  const { supa } = fakeSupa({ anreise: { L1: [300] } });
  const fns = fakeFns({
    meldeAnreisenFuer: () =>
      Promise.resolve({ mode: "anreise", modus: "live", kandidaten: 1, gemeldet: 0, bekannt: 0, uebersprungen: 1, fehler: 0, frisch: 1 }),
  });
  const r = await odswiez(lead(), deps(supa), fns, JETZT);
  assertEquals(r.nextAt?.getTime(), JETZT.getTime() + 11 * 60_000);
  assertEquals(r.wynik, "ok");
});

Deno.test("odswiez: cap odłożył Bewerbungi → wróć za 15 min", async () => {
  const { supa } = fakeSupa();
  const fns = fakeFns({ detect: () => Promise.resolve(detectResult({ cap_deferred: 2 })) });
  const r = await odswiez(lead(), deps(supa), fns, JETZT);
  assertEquals(r.nextAt?.getTime(), JETZT.getTime() + 15 * 60_000);
});

Deno.test("odswiez: detect niekompletny albo błąd anreise → wynik fehler", async () => {
  const { supa } = fakeSupa({ anreise: { L1: [300] } });
  const r1 = await odswiez(lead(), deps(supa), fakeFns({ detect: () => Promise.resolve(detectResult({ kompletny: false })) }), JETZT);
  assertEquals(r1.wynik, "fehler");
  const r2 = await odswiez(lead(), deps(supa), fakeFns({
    meldeAnreisenFuer: () => Promise.resolve({ mode: "anreise", modus: "live", kandidaten: 1, gemeldet: 0, bekannt: 0, uebersprungen: 0, fehler: 1, frisch: 0 }),
  }), JETZT);
  assertEquals(r2.wynik, "fehler");
});

// ─── runEvents ─────────────────────────────────────────────────────────────

Deno.test("runEvents: odwiedza leady z kolejki po kolei i zwalnia z wynikiem", async () => {
  const { supa, zapis } = fakeSupa({ leads: { A: lead({ id: "A" }), B: lead({ id: "B" }) }, kolejka: ["A", "B"] });
  const r = await runEvents(deps(supa), fakeFns());
  assertEquals(r.odwiedzone, 2);
  assertEquals(zapis.releases.map((x) => `${x.lead}:${x.wynik}`), ["A:ok", "B:ok"]);
  assert(zapis.runs.includes("end:events:true"));
});

Deno.test("runEvents: poprzedni przebieg trwa → busy, nikt nie odwiedzony", async () => {
  const { supa, zapis } = fakeSupa({ leads: { A: lead({ id: "A" }) }, kolejka: ["A"], busyRuns: ["events"] });
  const r = await runEvents(deps(supa), fakeFns());
  assertEquals(r.busy, true);
  assertEquals(zapis.releases, []);
});

Deno.test("runEvents: wyjątek w odswiez → fehler i zwolnienie, pętla idzie dalej", async () => {
  const { supa, zapis } = fakeSupa({ leads: { A: lead({ id: "A" }), B: lead({ id: "B" }) }, kolejka: ["A", "B"] });
  const fns = fakeFns({
    detect: (l) => l.id === "A" ? Promise.reject(new Error("boom")) : Promise.resolve(detectResult({ lead_id: l.id })),
  });
  const r = await runEvents(deps(supa), fns);
  assertEquals(zapis.releases.map((x) => `${x.lead}:${x.wynik}`), ["A:fehler", "B:ok"]);
  assertEquals(r.bledy, 1);
});

Deno.test("runEvents: po terminie nie bierze nowego leada", async () => {
  const { supa, zapis } = fakeSupa({ leads: { A: lead({ id: "A" }), B: lead({ id: "B" }) }, kolejka: ["A", "B"] });
  let t = 0;
  const fns = fakeFns({
    detect: (l) => {
      t += 80_000; // jeden lead zjada 80 s
      return Promise.resolve(detectResult({ lead_id: l.id }));
    },
  });
  await runEvents(deps(supa), fns, () => t);
  assertEquals(zapis.releases.map((x) => x.lead), ["A"]);
});

// ─── runRetry ──────────────────────────────────────────────────────────────

Deno.test("runRetry: opcje z blokadą leada, wiekiem i terminem; busy gdy trwa", async () => {
  const { supa } = fakeSupa();
  let dostal: RetryOpts | null = null;
  const fns = fakeFns({
    retryAcceptanceSyncs: (_d, o) => {
      dostal = o;
      return Promise.resolve({ scanned: 2, completed: 1, errors: 0, alerts: 0 });
    },
  });
  const r = await runRetry(deps(supa), fns, () => Date.parse("2026-12-01T10:22:00Z"));
  assertEquals(r.scanned, 2);
  assertEquals(dostal!.minAgeMs, 7 * 60_000);
  assertEquals(dostal!.alleZeilen, false, "minuta 22 → tylko gorące wiersze");
  assert(typeof dostal!.lock === "function");
  const r2 = await runRetry(deps(fakeSupa({ busyRuns: ["retry"] }).supa), fns);
  assertEquals(r2.busy, true);
});

// ─── Alarmy ────────────────────────────────────────────────────────────────

Deno.test("alarm: zaległe leady → jeden mail na klucz", async () => {
  const { supa, zapis } = fakeSupa({ g: { ueberfaellig: 3, ueberfaelligBeispiele: ["a", "b", "c"] } });
  const k = await pruefeGesundheit(supa);
  assertEquals(k, ["leads_ueberfaellig"]);
  assertEquals(zapis.maile.length, 1);
});

Deno.test("alarm: jeden zaległy lead → mail (bez progu)", async () => {
  const { supa, zapis } = fakeSupa({ g: { ueberfaellig: 1, ueberfaelligBeispiele: ["a"] } });
  assertEquals(await pruefeGesundheit(supa), ["leads_ueberfaellig"]);
  assertEquals(zapis.maile.length, 1);
});

Deno.test("alarm: lead w kwarantannie nie znika z alarmu", async () => {
  const { supa, zapis } = fakeSupa({ g: { ueberfaellig: 0, quarantaene: 1, ueberfaelligBeispiele: ["q (Quarantäne)"] } });
  assertEquals(await pruefeGesundheit(supa), ["leads_ueberfaellig"]);
  assertEquals(zapis.maile.length, 1);
});

Deno.test("alarm: zero zaległych i zero w kwarantannie → cisza", async () => {
  const { supa, zapis } = fakeSupa({});
  assertEquals(await pruefeGesundheit(supa), []);
  assertEquals(zapis.maile, []);
});

Deno.test("alarm: klucz już wysłany w tej godzinie → bez maila", async () => {
  const { supa, zapis } = fakeSupa({ g: { ueberfaellig: 1 }, alarmFrei: false });
  assertEquals(await pruefeGesundheit(supa), []);
  assertEquals(zapis.maile, []);
});

Deno.test("alarm: mail nie wyszedł → klucz zwolniony (następny przebieg spróbuje)", async () => {
  const { supa, zapis } = fakeSupa({ g: { ueberfaellig: 1 }, mailOk: false });
  assertEquals(await pruefeGesundheit(supa), []);
  assert(zapis.alarme.includes("release:leads_ueberfaellig"));
});

Deno.test("alarm: tryb retry stoi > 3× rytm → alarm; tryb jeszcze nie działał → cisza", async () => {
  const teraz = Date.parse("2026-12-01T10:00:00Z");
  const { supa } = fakeSupa({ g: { lastOk: { retry: "2026-12-01T09:40:00Z", events: null } } });
  assertEquals(await pruefeGesundheit(supa, () => teraz), ["run_retry"]);
  const { supa: s2 } = fakeSupa({ g: { lastOk: { retry: "2026-12-01T09:55:00Z", events: "2026-12-01T09:59:00Z" } } });
  assertEquals(await pruefeGesundheit(s2, () => teraz), []);
});

// ─── Router ────────────────────────────────────────────────────────────────

const req = (body: unknown) => new Request("https://x/f", { method: "POST", body: JSON.stringify(body) });

Deno.test("router: nieznany mode → 400 (nie batch)", async () => {
  const { supa } = fakeSupa();
  const res = await handleRequest(req({ mode: "eventz" }), deps(supa));
  assertEquals(res.status, 400);
});

Deno.test("router: {lead_id} przy zajętej blokadzie → 409", async () => {
  const { supa } = fakeSupa({ leads: { L1: lead() }, lockFrei: false });
  const res = await handleRequest(req({ lead_id: "L1" }), deps(supa));
  assertEquals(res.status, 409);
});

Deno.test("router: {mode:'events'} zwraca wynik trybu", async () => {
  const { supa } = fakeSupa();
  const res = await handleRequest(req({ mode: "events" }), deps(supa));
  assertEquals(res.status, 200);
  assertEquals((await res.json()).mode, "events");
});

// ─── Kolejka zdarzeń (plan §3/§5) ──────────────────────────────────────────

const DALEKO = Date.parse("2030-01-01T00:00:00Z");
const q = (id: number, customer_pk: number | null, attempts = 0): QueueRow => ({ id, customer_pk, attempts });

Deno.test("kolejka: aus nie dotyka kolejki", async () => {
  const { supa, zapis } = fakeSupa({ kolejkaDue: [q(1, 100)] });
  const r = await przetworzKolejke(supa, deps(supa), fakeFns(), "aus", DALEKO);
  assertEquals(r.wiersze, 0);
  assertEquals(zapis.zamkniete, []);
});

Deno.test("kolejka: schatten zamyka wszystkie due bez pracy", async () => {
  const w: string[] = [];
  const { supa, zapis } = fakeSupa({ leads: { L1: lead() }, kolejkaDue: [q(1, 100), q(2, null)] });
  const r = await przetworzKolejke(supa, deps(supa), fakeFns({}, w), "schatten", DALEKO);
  assertEquals(w, []);
  assertEquals(zapis.zamkniete, [{ ids: [1, 2], blad: null }]);
  assertEquals(r.zamkniete, 2);
});

Deno.test("kolejka live: zdarzenie klienta → odswiez jego leada, wiersze zamknięte, lead zwolniony ok", async () => {
  const w: string[] = [];
  const { supa, zapis } = fakeSupa({ leads: { L1: lead() }, kolejkaDue: [q(1, 100), q(2, 100)] });
  const r = await przetworzKolejke(supa, deps(supa), fakeFns({}, w), "live", DALEKO);
  assertEquals(w, ["detect:L1"]);
  assertEquals(zapis.zamkniete, [{ ids: [1, 2], blad: null }]);
  assertEquals(zapis.releases.map((x) => `${x.lead}:${x.wynik}`), ["L1:ok"]);
  assertEquals(r.leady, 1);
});

Deno.test("kolejka live: klient bez leada i zdarzenie bez klienta → zamknięte z powodem", async () => {
  const { supa, zapis } = fakeSupa({ leads: { L1: lead() }, kolejkaDue: [q(1, 999), q(2, null)] });
  const r = await przetworzKolejke(supa, deps(supa), fakeFns(), "live", DALEKO);
  assertEquals(zapis.zamkniete, [{ ids: [2], blad: "brak klienta w zdarzeniu" }, { ids: [1], blad: "kein lead" }]);
  assertEquals(r.bez_leada, 2);
});

Deno.test("kolejka live: lead zajęty → wiersze zostają na następną minutę", async () => {
  const w: string[] = [];
  const { supa, zapis } = fakeSupa({ leads: { L1: lead() }, kolejkaDue: [q(1, 100)], busyLeads: ["L1"] });
  await przetworzKolejke(supa, deps(supa), fakeFns({}, w), "live", DALEKO);
  assertEquals(w, []);
  assertEquals(zapis.zamkniete, []);
  assertEquals(zapis.ponowione, []);
});

Deno.test("kolejka live: odswiez niekompletny → ponowienie wierszy", async () => {
  const { supa, zapis } = fakeSupa({ leads: { L1: lead() }, kolejkaDue: [q(1, 100, 2)] });
  const fns = fakeFns({ detect: () => Promise.resolve(detectResult({ kompletny: false })) });
  const r = await przetworzKolejke(supa, deps(supa), fns, "live", DALEKO);
  assertEquals(zapis.ponowione, [{ ids: [1] }]);
  assertEquals(r.ponowione, 1);
});

Deno.test("kolejka live: zamknięty lead + job_offer.published → discovery i od razu detect (folge_einsatz)", async () => {
  const w: string[] = [];
  const { supa } = fakeSupa({ leads: { L1: lead({ status: "betreuung_beauftragt" }) }, kolejkaDue: [q(1, 100)] });
  const fns = fakeFns({
    discoverLead: (l) => {
      w.push(`discover:${l.id}`);
      return Promise.resolve({ folgeEinsatz: true });
    },
  }, w);
  await przetworzKolejke(supa, deps(supa), fns, "live", DALEKO);
  assertEquals(w, ["discover:L1", "detect:L1"]);
});

Deno.test("runEvents live: najpierw kolejka, potem rotacja", async () => {
  const w: string[] = [];
  const { supa } = fakeSupa({ leads: { L1: lead(), L2: lead({ id: "L2", mamamia_customer_id: 200 }) }, kolejkaDue: [q(1, 100)], kolejka: ["L2"] });
  const r = await runEvents(deps(supa), fakeFns({}, w), Date.now, "live");
  assertEquals(w, ["detect:L1", "detect:L2"]);
  assertEquals(r.kolejka?.zamkniete, 1);
});
