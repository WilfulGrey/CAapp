// Registry #125: Der Versand fragt vor jeder Bewerbungs-Erinnerung bei mamamia nach, ob die
// Bewerbung noch steht. Pure Regeln + der kleine Client mit gefälschtem fetch.
import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import {
  _standTokenCacheLeeren,
  bewerbungStand,
  fotoAus,
  interesseStand,
  STAND_WIEDERHOLUNGEN,
  standAus,
  standDepsAusEnv,
  standNochmalUm,
} from "../bewerbungStand.ts";

Deno.test("standAus: Pflegekraft in der Liste ⇒ aktiv, sonst weg (Zahl und Text gleich)", () => {
  const liste = [{ id: 14789, caregiver_id: 32527 }, { id: 14746, caregiver_id: 15184 }];
  assertEquals(standAus(liste, 32527), "aktiv");
  assertEquals(standAus(liste, "32527"), "aktiv");
  assertEquals(standAus(liste, 36358), "weg");
  assertEquals(standAus([], 32527), "weg");
  assertEquals(standAus([{ id: 1, caregiver_id: null }], 32527), "weg");
});

Deno.test("standAus je Bewerbung (Registry #136): mit application_id zählt nur genau diese", () => {
  const liste = [{ id: 14746, caregiver_id: 15184 }];
  assertEquals(standAus(liste, 15184, 14746), "aktiv");
  assertEquals(standAus(liste, 15184, "14746"), "aktiv");
  // Die alte Bewerbung 14728 ist weg, auch wenn die Kraft mit der neuen in der Liste steht.
  assertEquals(standAus(liste, 15184, 14728), "weg");
  // Ohne application_id (Zeile von vor #136): wie bisher je Pflegekraft.
  assertEquals(standAus(liste, 15184, null), "aktiv");
  assertEquals(standAus(liste, 15184), "aktiv");
});

Deno.test("standNochmalUm: zehn Minuten später, höchstens dreimal, danach null (= wie bisher senden)", () => {
  const jetzt = new Date("2026-10-16T10:00:00Z");
  assertEquals(standNochmalUm(1, jetzt), "2026-10-16T10:10:00.000Z");
  assertEquals(standNochmalUm(STAND_WIEDERHOLUNGEN, jetzt), "2026-10-16T10:10:00.000Z");
  assertEquals(standNochmalUm(STAND_WIEDERHOLUNGEN + 1, jetzt), null);
});

Deno.test("standDepsAusEnv: alle vier Secrets nötig", () => {
  const voll: Record<string, string> = {
    MAMAMIA_ENDPOINT: "https://mm.test/graphql",
    MAMAMIA_AUTH_ENDPOINT: "https://mm.test/graphql/auth",
    MAMAMIA_AGENCY_EMAIL: "portal@test",
    MAMAMIA_AGENCY_PASSWORD: "geheim",
  };
  const deps = standDepsAusEnv((k) => voll[k]);
  assert(deps);
  assertEquals(deps.endpoint, "https://mm.test/graphql");
  for (const fehlt of Object.keys(voll)) {
    assertEquals(standDepsAusEnv((k) => (k === fehlt ? undefined : voll[k])), null, `ohne ${fehlt}`);
  }
});

type Aufruf = { url: string; body: Record<string, unknown>; auth: string | null };

function fakeFetch(antworten: (aufruf: Aufruf, nr: number) => Response | Promise<Response>) {
  const aufrufe: Aufruf[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const aufruf: Aufruf = {
      url: String(input),
      body: JSON.parse(String(init?.body ?? "{}")),
      auth: headers.get("authorization"),
    };
    aufrufe.push(aufruf);
    return await antworten(aufruf, aufrufe.length);
  }) as typeof fetch;
  return { f, aufrufe };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const DEPS = {
  endpoint: "https://mm.test/graphql",
  authEndpoint: "https://mm.test/graphql/auth",
  email: "portal@test",
  password: "geheim",
  timeoutMs: 1000,
};

Deno.test("bewerbungStand: Login, dann Liste des Jobs — aktiv / weg; Token wird je Instanz wiederverwendet", async () => {
  _standTokenCacheLeeren();
  const { f, aufrufe } = fakeFetch((a) => {
    if (a.url.endsWith("/auth")) return json({ data: { LoginAgency: { token: "tok-1" } } });
    const vars = a.body.variables as { job_offer_id: number };
    const data = vars.job_offer_id === 38118
      ? [
        { id: 14789, caregiver_id: 32527, caregiver: { avatar_retouched: { aws_url: "https://s3.test/32527-retouched" }, avatar: { aws_url: "https://s3.test/32527-roh" } } },
        { id: 14746, caregiver_id: 15184, caregiver: { avatar_retouched_promo: null, avatar_retouched: null, avatar: null } },
      ]
      : [];
    return json({ data: { JobOfferApplicationsWithPagination: { total: data.length, data } } });
  });
  // Registry #205: das frische Foto der gemeinten Bewerbung kommt mit (retouched vor Roh-Avatar)
  assertEquals(await bewerbungStand({ ...DEPS, fetchFn: f }, 38118, 32527), { stand: "aktiv", fotoUrl: "https://s3.test/32527-retouched" });
  assertEquals(await bewerbungStand({ ...DEPS, fetchFn: f }, 38118, 36358), { stand: "weg", fotoUrl: null });
  // Job-genau: dieselbe Pflegekraft auf einem anderen Job zählt nicht
  assertEquals((await bewerbungStand({ ...DEPS, fetchFn: f }, 38673, 32527)).stand, "weg");
  // Registry #136: Zeile kennt ihre Bewerbung — nur genau diese zählt; Kraft ohne Foto ⇒ null
  assertEquals(await bewerbungStand({ ...DEPS, fetchFn: f }, 38118, 15184, 14746), { stand: "aktiv", fotoUrl: null });
  assertEquals((await bewerbungStand({ ...DEPS, fetchFn: f }, 38118, 15184, 14728)).stand, "weg");
  const logins = aufrufe.filter((a) => a.url.endsWith("/auth"));
  assertEquals(logins.length, 1, "ein Login je warmer Instanz");
  const listen = aufrufe.filter((a) => !a.url.endsWith("/auth"));
  assertEquals(listen.length, 5);
  assertEquals(listen[0].auth, "Bearer tok-1");
  assertEquals((listen[0].body.variables as Record<string, unknown>).limit, 100);
  assertStringIncludes(String(listen[0].body.query), "JobOfferApplicationsWithPagination");
  assert(!String(listen[0].body.query).includes("rejected_at"), "rejected_at bricht auf PROD jede Abfrage (11.–13.07.)");
  for (const feld of ["hp_caregiver_id", "avatar_retouched_promo { aws_url }", "avatar_retouched { aws_url }", "avatar { aws_url }"]) {
    assertStringIncludes(String(listen[0].body.query), feld);
  }
});

Deno.test("bewerbungStand: Fehler werfen — HTTP, GraphQL-Fehler, Login ohne Token (nie „weg“ raten)", async () => {
  _standTokenCacheLeeren();
  const http500 = fakeFetch((a) =>
    a.url.endsWith("/auth") ? json({ data: { LoginAgency: { token: "t" } } }) : json({}, 500)
  );
  await assertRejects(() => bewerbungStand({ ...DEPS, fetchFn: http500.f }, 1, 1), Error, "HTTP 500");

  _standTokenCacheLeeren();
  const gql = fakeFetch((a) =>
    a.url.endsWith("/auth")
      ? json({ data: { LoginAgency: { token: "t" } } })
      : json({ errors: [{ message: "Internal server error" }] })
  );
  await assertRejects(() => bewerbungStand({ ...DEPS, fetchFn: gql.f }, 1, 1), Error, "Internal server error");

  _standTokenCacheLeeren();
  const ohneToken = fakeFetch(() => json({ data: { LoginAgency: { token: null } } }));
  await assertRejects(() => bewerbungStand({ ...DEPS, fetchFn: ohneToken.f }, 1, 1), Error, "ohne token");
});

Deno.test("bewerbungStand: abgelaufener Token ⇒ einmal neu anmelden", async () => {
  _standTokenCacheLeeren();
  let logins = 0;
  const { f } = fakeFetch((a) => {
    if (a.url.endsWith("/auth")) {
      logins += 1;
      return json({ data: { LoginAgency: { token: `tok-${logins}` } } });
    }
    if (a.auth === "Bearer tok-1") return json({}, 401);
    return json({ data: { JobOfferApplicationsWithPagination: { total: 1, data: [{ id: 1, caregiver_id: 7 }] } } });
  });
  assertEquals((await bewerbungStand({ ...DEPS, fetchFn: f }, 5, 7)).stand, "aktiv");
  assertEquals(logins, 2);
});

Deno.test("bewerbungStand: volle Seite ⇒ nächste Seite lesen", async () => {
  _standTokenCacheLeeren();
  const { f, aufrufe } = fakeFetch((a) => {
    if (a.url.endsWith("/auth")) return json({ data: { LoginAgency: { token: "t" } } });
    const page = (a.body.variables as { page: number }).page;
    const data = page === 1
      ? Array.from({ length: 100 }, (_, i) => ({ id: i + 1, caregiver_id: 1000 + i }))
      : [{ id: 101, caregiver_id: 42 }];
    return json({ data: { JobOfferApplicationsWithPagination: { total: 101, data } } });
  });
  assertEquals((await bewerbungStand({ ...DEPS, fetchFn: f }, 5, 42)).stand, "aktiv");
  assertEquals(aufrufe.filter((a) => !a.url.endsWith("/auth")).length, 2);
});

Deno.test("fotoAus: promo → retouched → Roh-Avatar, sonst null (Reihenfolge wie detect und Portal)", () => {
  const u = (aws_url: string | null) => ({ aws_url });
  assertEquals(fotoAus({ caregiver: { avatar_retouched_promo: u("p"), avatar_retouched: u("r"), avatar: u("a") } }), "p");
  assertEquals(fotoAus({ caregiver: { avatar_retouched_promo: u(null), avatar_retouched: u("r"), avatar: u("a") } }), "r");
  assertEquals(fotoAus({ caregiver: { avatar_retouched_promo: null, avatar_retouched: null, avatar: u("a") } }), "a");
  assertEquals(fotoAus({ caregiver: null }), null);
  assertEquals(fotoAus(null), null);
});

// Registry #205: interest_reminder fragt vor dem Versand nach dem Interesse (Interest::destroy hat kein Ereignis).
function interessenFetch(interests: unknown[] | null, bewerbungen: unknown[] = []) {
  return fakeFetch((a) => {
    if (a.url.endsWith("/auth")) return json({ data: { LoginAgency: { token: "t" } } });
    if (String(a.body.query).includes("StandListInterests")) {
      return json({ data: { JobOffer: interests === null ? null : { id: 7, interests } } });
    }
    return json({ data: { JobOfferApplicationsWithPagination: { total: bewerbungen.length, data: bewerbungen } } });
  });
}

Deno.test("interesseStand: Interesse steht ⇒ aktiv mit frischem Foto, eine Abfrage", async () => {
  _standTokenCacheLeeren();
  const { f, aufrufe } = interessenFetch([
    { id: 1, caregiver_id: 99, rejected_at: null, caregiver: { avatar_retouched_promo: { aws_url: "https://s3.test/99-promo" } } },
  ]);
  assertEquals(await interesseStand({ ...DEPS, fetchFn: f }, 7, 99), { stand: "aktiv", fotoUrl: "https://s3.test/99-promo" });
  const abfragen = aufrufe.filter((a) => !a.url.endsWith("/auth"));
  assertEquals(abfragen.length, 1);
  assertEquals(abfragen[0].body.variables, { id: 7 });
  for (const feld of ["interests", "rejected_at", "hp_caregiver_id", "avatar_retouched_promo { aws_url }"]) {
    assertStringIncludes(String(abfragen[0].body.query), feld);
  }
});

Deno.test("interesseStand: Interesse gelöscht oder abgelehnt ⇒ weg; daraus wurde eine Bewerbung ⇒ aktiv", async () => {
  _standTokenCacheLeeren();
  assertEquals(await interesseStand({ ...DEPS, fetchFn: interessenFetch([]).f }, 7, 99), { stand: "weg", fotoUrl: null });
  const abgelehnt = [{ id: 1, caregiver_id: 99, rejected_at: "2026-12-14 09:00:00" }];
  assertEquals((await interesseStand({ ...DEPS, fetchFn: interessenFetch(abgelehnt).f }, 7, 99)).stand, "weg");
  // dieselbe Regel wie der Sweep in detect: die Erinnerung lebt weiter, wenn die Kraft sich inzwischen beworben hat
  const beworben = interessenFetch([], [{ id: 500, caregiver_id: 99, caregiver: { avatar: { aws_url: "https://s3.test/99-roh" } } }]);
  assertEquals(await interesseStand({ ...DEPS, fetchFn: beworben.f }, 7, 99), { stand: "aktiv", fotoUrl: "https://s3.test/99-roh" });
});

Deno.test("interesseStand: mamamia liefert den Job nicht ⇒ Fehler (nie „weg“ raten)", async () => {
  _standTokenCacheLeeren();
  await assertRejects(() => interesseStand({ ...DEPS, fetchFn: interessenFetch(null).f }, 7, 99), Error, "JobOffer fehlt");
});

Deno.test("Quelltext-Wächter: der Versand fragt im Erinnerungs-Zweig nach und bricht bei „weg“ ab", async () => {
  const src = await Deno.readTextFile(new URL("../index.ts", import.meta.url));
  // Registry #205: beide Erinnerungsarten fragen nach und nehmen das frische Foto, nicht die URL aus den Metadaten
  assertStringIncludes(src, "await interesseStand(");
  assertEquals(src.split("fetchInlinePhotoDeno(fotoUrl)").length - 1, 2);
  assertStringIncludes(src, 'from "./bewerbungStand.ts"');
  assertStringIncludes(src, "await bewerbungStand(");
  assertStringIncludes(src, 'stand === "weg"');
  assertStringIncludes(src, 'quelle: "versand"');
  assertStringIncludes(src, "standNochmalUm(");
});
