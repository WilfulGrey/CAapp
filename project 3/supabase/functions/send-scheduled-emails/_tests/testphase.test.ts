/* Deno-Test der Testphase-Umleitung — Spiegel des vitest-Tests
 * (src/__tests__/portalSchutz.test.ts). Logik-Kopie: siehe testphase.ts. */
import { assertEquals } from "jsr:@std/assert";
import { anreiseTestUmleitung, testphaseUmleitung, TESTPHASE_EMPFAENGER } from "../testphase.ts";

Deno.test("Flag an + Portal-Lead → Team-Adressen + Betreff-Praefix", () => {
  const u = testphaseUmleitung({ source: "portal:pflegehilfe.org", email: "kunde@example.org" }, "1");
  assertEquals(u?.empfaenger, TESTPHASE_EMPFAENGER);
  assertEquals(u?.betreffPraefix, "[TESTPHASE → kunde@example.org] ");
});

Deno.test("Flag aus → keine Umleitung", () => {
  assertEquals(testphaseUmleitung({ source: "portal:pflegehilfe.org", email: "k@x.de" }, undefined), null);
  assertEquals(testphaseUmleitung({ source: "portal:pflegehilfe.org", email: "k@x.de" }, "0"), null);
});

Deno.test("Flag an, kein Portal-Lead → keine Umleitung", () => {
  assertEquals(testphaseUmleitung({ source: "rechner", email: "k@x.de" }, "1"), null);
  assertEquals(testphaseUmleitung({ source: null, email: "k@x.de" }, "1"), null);
});

/* Registry #50: Domain-Liste statt globalem Schalter — ein Portal allein
 * in der Testphase, waehrend die anderen scharf laufen. */
Deno.test("Domain-Liste: nur das genannte Portal wird umgeleitet, '1' bleibt alle", () => {
  const helfer = { source: "portal:pflege-helfer24.de", email: "k@x.de" };
  const hilfe = { source: "portal:pflegehilfe.org", email: "k@x.de" };
  assertEquals(testphaseUmleitung(helfer, "pflege-helfer24.de")?.empfaenger, TESTPHASE_EMPFAENGER);
  assertEquals(testphaseUmleitung(hilfe, "pflege-helfer24.de"), null);
  assertEquals(testphaseUmleitung(hilfe, "pflege-helfer24.de, pflegehilfe.org")?.empfaenger, TESTPHASE_EMPFAENGER);
  assertEquals(testphaseUmleitung(hilfe, "1")?.empfaenger, TESTPHASE_EMPFAENGER);
});

Deno.test("Testphase: Ziel ist ueberschreibbar (ein Durchlauf, eine Adresse)", () => {
  const lead = { source: "portal:pflegena.com", email: "b.walde@pflegena.com" };
  // Ohne Override bleibt das Team-Postfach.
  assertEquals(testphaseUmleitung(lead, "pflegena.com")?.empfaenger, TESTPHASE_EMPFAENGER);
  // Mit Override zielt der Lauf auf genau eine Adresse — sonst bekaeme die
  // halbe Firma Testpost, nur weil jemand eine Quelle scharfschaltet.
  assertEquals(
    testphaseUmleitung(lead, "pflegena.com", "m.kepinski@mamamia.app")?.empfaenger,
    "m.kepinski@mamamia.app",
  );
  // Leerer/blanker Wert zaehlt als nicht gesetzt.
  assertEquals(testphaseUmleitung(lead, "pflegena.com", "   ")?.empfaenger, TESTPHASE_EMPFAENGER);
});

/* Registry #119: Anreise-Mail im Test (ANREISE_MAILS=test) geht ans Team. */
Deno.test("Anreise-Test: nur Typ anreise mit metadata.test wird umgeleitet", () => {
  const u = anreiseTestUmleitung("anreise", { test: true }, "kunde@example.org");
  assertEquals(u?.empfaenger, TESTPHASE_EMPFAENGER);
  assertEquals(u?.betreffPraefix, "[TEST Anreise → kunde@example.org] ");
  assertEquals(anreiseTestUmleitung("anreise", { test: true }, "k@x.de", "michal@example.org")?.empfaenger, "michal@example.org");
  assertEquals(anreiseTestUmleitung("anreise", {}, "k@x.de"), null);
  assertEquals(anreiseTestUmleitung("anreise", null, "k@x.de"), null);
  assertEquals(anreiseTestUmleitung("nachfass_2", { test: true }, "k@x.de"), null);
});

/* Registry #219: dieselbe Umleitung für die Absage-Mail (ABSAGE_MAILS=test). */
Deno.test("Absage-Test: metadata.test geht ans Team, live an den Kunden", () => {
  const u = anreiseTestUmleitung("absage_nach_buchung", { test: true }, "kunde@example.org");
  assertEquals([u?.empfaenger, u?.betreffPraefix], [TESTPHASE_EMPFAENGER, "[TEST Absage → kunde@example.org] "]);
  assertEquals(anreiseTestUmleitung("absage_nach_buchung", {}, "k@x.de"), null);
});
