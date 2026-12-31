import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  baueEmpfehlung,
  empfehlungHtml,
  empfehlungText,
  holeEmpfehlung,
  anforderungenAusAnfrage,
  anzeigeName,
  haken,
  HAKEN_WUNSCHPROFIL,
  HAKEN_VERFUEGBAR,
  KORALLE,
  kundenFakten,
  textAusblenden,
  vorstellungstext,
  stufenWort,
  stufenZusatz,
  waehleFuenf,
  jahreVon,
  deutschStufeFuerListe,
  type CaregiverExtra,
  type Matching,
} from "../empfehlung.ts";

const JETZT = new Date("2026-09-01T10:00:00Z");

function cg(over: Partial<Matching["caregiver"]> & { id: number }): Matching {
  return {
    caregiver: {
      first_name: "Maria",
      gender: "female",
      year_of_birth: 1972,
      germany_skill: "level_2",
      care_experience: "7",
      available_from: "2026-09-14T00:00:00Z",
      last_contact_at: "2026-08-30T00:00:00Z",
      hp_total_jobs: 3,
      avatar: { aws_url: "https://s3/foto.jpg" },
      ...over,
    },
  };
}

// ── Auswahl der fünf ──────────────────────────────────────────────────────

Deno.test("waehleFuenf: nie mehr als fünf — das Portal zeigt genau fünf", () => {
  const viele = Array.from({ length: 12 }, (_, i) => cg({ id: i + 1 }));
  assertEquals(waehleFuenf(viele, "kommunikativ", JETZT).length, 5);
});

Deno.test("waehleFuenf: Sprachwunsch filtert strikt auf die gewählte Stufe", () => {
  const liste = [
    cg({ id: 1, germany_skill: "level_2" }),
    cg({ id: 2, germany_skill: "level_4" }), // teurer als bezahlt → raus
    cg({ id: 3, germany_skill: "level_1" }), // schwächer → raus
  ];
  const ids = waehleFuenf(liste, "kommunikativ", JETZT).map((m) => m.caregiver.id);
  assertEquals(ids, [1]);
});

Deno.test("waehleFuenf: unbekannte Deutschstufe fliegt NICHT raus", () => {
  const liste = [cg({ id: 1, germany_skill: null })];
  assertEquals(waehleFuenf(liste, "kommunikativ", JETZT).length, 1);
});

Deno.test("waehleFuenf: is_show=false wird ausgeblendet", () => {
  const liste: Matching[] = [{ ...cg({ id: 1 }), is_show: false }, cg({ id: 2 })];
  assertEquals(waehleFuenf(liste, null, JETZT).map((m) => m.caregiver.id), [2]);
});

Deno.test("waehleFuenf: Duplikate derselben Pflegekraft nur einmal", () => {
  const liste = [cg({ id: 7 }), cg({ id: 7 }), cg({ id: 8 })];
  assertEquals(waehleFuenf(liste, null, JETZT).length, 2);
});

Deno.test("waehleFuenf: über 60 kommt rein, wenn sonst keine fünf da sind", () => {
  const liste = [cg({ id: 1, year_of_birth: 1950 }), cg({ id: 2 })];
  const ids = waehleFuenf(liste, null, JETZT).map((m) => m.caregiver.id);
  assertEquals(ids.length, 2);
  assert(ids.includes(1), "Rückfall greift nicht — Liste wäre zu kurz");
});

Deno.test("waehleFuenf: über 60 fliegt raus, sobald fünf jüngere da sind", () => {
  const liste = [
    cg({ id: 99, year_of_birth: 1950 }),
    ...Array.from({ length: 5 }, (_, i) => cg({ id: i + 1 })),
  ];
  const ids = waehleFuenf(liste, null, JETZT).map((m) => m.caregiver.id);
  assertEquals(ids.includes(99), false);
});

// Registry #166 (Martin 14.11.2026: „die besten mit Foto und viele Jahre Erfahrung") — dieselbe Reihenfolge wie das
// Portal (rankComparator): Foto, dann Jahre, dann Einsätze; kein Nach-oben-Ziehen der meisten Einsätze mehr.
Deno.test("waehleFuenf: Foto vor Einsätzen — 20 Einsätze ohne Foto stehen hinter 13 mit Foto", () => {
  const liste = [
    cg({ id: 2, hp_total_jobs: 20, avatar: null }),
    cg({ id: 1, hp_total_jobs: 13, avatar: { aws_url: "https://s3/a.jpg" } }),
  ];
  assertEquals(waehleFuenf(liste, null, JETZT).map((m) => m.caregiver.id), [1, 2]);
});

Deno.test("waehleFuenf: mehr Jahre vor mehr Einsätzen, beide mit Foto", () => {
  const liste = [
    cg({ id: 1, care_experience: "2", hp_total_jobs: 14 }),
    cg({ id: 2, care_experience: "15", hp_total_jobs: 0 }),
    cg({ id: 3, care_experience: "8", hp_total_jobs: 0 }),
  ];
  assertEquals(waehleFuenf(liste, null, JETZT).map((m) => m.caregiver.id), [2, 3, 1]);
});

Deno.test("waehleFuenf: kein Einsätze-Filter mehr — 2 Einsätze ohne Jahre verdrängen keine Kraft mit Jahren", () => {
  const liste = [
    ...Array.from({ length: 5 }, (_, i) => cg({ id: 10 + i, care_experience: "", hp_total_jobs: 2 })),
    cg({ id: 1, care_experience: "12", hp_total_jobs: 0 }),
  ];
  // Bis #166 kamen bei fünf Kräften mit ≥ 2 Einsätzen nur diese fünf in die Mail.
  assertEquals(waehleFuenf(liste, null, JETZT)[0].caregiver.id, 1);
});

Deno.test("waehleFuenf: gleiche Jahre → mehr Einsätze zuerst", () => {
  const liste = [cg({ id: 1, hp_total_jobs: 1 }), cg({ id: 2, hp_total_jobs: 6 })];
  assertEquals(waehleFuenf(liste, null, JETZT).map((m) => m.caregiver.id), [2, 1]);
});

Deno.test("jahreVon: Jahre in DE plus außerhalb DE, wie das SA-Portal", () => {
  assertEquals(jahreVon({ care_experience: "0", care_experience_outside_de: 20 }), 20);
  assertEquals(jahreVon({ care_experience: null, care_experience_outside_de: 12, hp_total_days: 4000 }), 12);
  assertEquals(jahreVon({ care_experience: "5", care_experience_outside_de: 3 }), 8);
  assertEquals(jahreVon({ care_experience: "20+", care_experience_outside_de: null }), 20);
  // Registry #233: höchstens 25, passend zum Alter
  assertEquals(jahreVon({ care_experience: "19", care_experience_outside_de: 19, year_of_birth: 1967 }, new Date(2026, 6, 1)), 25);
  assertEquals(jahreVon({ care_experience: "54" }, new Date(2026, 6, 1)), 0);
  assertEquals(jahreVon({ care_experience: "20", year_of_birth: 1996 }, new Date(2026, 6, 1)), 0);
  assertEquals(jahreVon({ care_experience: null, care_experience_outside_de: 0, hp_total_days: 800 }), 0);
});

Deno.test("deutschStufeFuerListe: mamamia vor Rechner, not_important/level_0 = kein Filter, sehr-gut-sa = level_4", () => {
  assertEquals(deutschStufeFuerListe("level_3", "kommunikativ"), "level_3");
  assertEquals(deutschStufeFuerListe("not_important", "kommunikativ"), null);
  assertEquals(deutschStufeFuerListe("level_0", "kommunikativ"), null);
  assertEquals(deutschStufeFuerListe(null, "kommunikativ"), "level_2");
  assertEquals(deutschStufeFuerListe(undefined, "sehr-gut-sa"), "level_4");
});

Deno.test("jahreVon: wie die Portal-Zeile — care_experience, sonst Tage / 365, „0“ fällt nicht zurück", () => {
  assertEquals(jahreVon({ care_experience: "9", hp_total_days: 4000 }), 9);
  assertEquals(jahreVon({ care_experience: "", hp_total_days: 800 }), 2);
  assertEquals(jahreVon({ care_experience: null, hp_total_days: 100 }), 1);
  assertEquals(jahreVon({ care_experience: "0", hp_total_days: 800 }), 0);
  assertEquals(jahreVon({ care_experience: null, hp_total_days: null }), 0);
});

Deno.test("waehleFuenf: Jahre aus den Einsatztagen zählen für die Reihenfolge", () => {
  const liste = [
    cg({ id: 1, care_experience: "3" }),
    cg({ id: 2, care_experience: null, hp_total_days: 365 * 6 }),
  ];
  assertEquals(waehleFuenf(liste, null, JETZT)[0].caregiver.id, 2);
});

Deno.test("waehleFuenf: leere Eingabe → leeres Ergebnis, kein Absturz", () => {
  assertEquals(waehleFuenf([], "kommunikativ", JETZT).length, 0);
});

// ── Die drei Haken ────────────────────────────────────────────────────────

Deno.test("haken: Punkt 1 steht immer, nie mehr als drei", () => {
  const l = haken(cg({ id: 1 }).caregiver, null, {}, JETZT);
  assertEquals(l[0], HAKEN_WUNSCHPROFIL);
  assert(l.length <= 3);
});

Deno.test("haken: greift die Anforderungen aus der Anfrage auf", () => {
  const l = haken(
    cg({ id: 1 }).caregiver, null,
    { mobilitaet: "rollstuhl", nachteinsaetze: "gelegentlich" },
    JETZT,
  );
  assertEquals(l, [
    HAKEN_WUNSCHPROFIL,
    "Erfahrung mit Rollstuhlpatienten",
    "Erfahrung mit nächtlichen Einsätzen",
  ]);
});

Deno.test("haken: höchstens zwei Punkte aus der Anfrage, dann ist Schluss", () => {
  const l = haken(
    cg({ id: 1 }).caregiver, null,
    { mobilitaet: "bettlaegerig", nachteinsaetze: "taeglich", betreuung_fuer: "ehepaar", pflegegrad: 5 },
    JETZT,
  );
  assertEquals(l.length, 3);
  assertEquals(l.includes("Erfahrung in der Betreuung von Ehepaaren"), false);
});

/* Ohne Anforderung aus der Anfrage bleiben es ZWEI Haken: passt zum Profil,
   ist verfuegbar. Vorher fuellten Deutsch und Fuehrerschein auf — und
   „Entspricht Ihrem Wunschprofil" ueber „Deutschkenntnisse wie gewuenscht"
   las sich wie derselbe Satz zweimal (Martin, 31.08.). */
Deno.test("haken: ohne besondere Anforderungen nur Profil + Verfügbarkeit", () => {
  const l = haken(
    cg({ id: 1, germany_skill: "level_2" }).caregiver,
    { driving_license: "yes" },
    { deutschkenntnisse: "kommunikativ", fuehrerschein: "ja" },
    JETZT,
  );
  assertEquals(l, [HAKEN_WUNSCHPROFIL, HAKEN_VERFUEGBAR]);
});

/* „Ab sofort" steht IMMER — unabhaengig von available_from, weil das Feld
   nicht gepflegt wird (Martin, 31.08.). Weder ein spaeteres Datum noch ein
   fehlendes darf den Haken veraendern. */
Deno.test("haken: Verfügbarkeit ist unabhängig von available_from", () => {
  for (const datum of [null, "2026-12-24T00:00:00Z", "unlesbar"]) {
    const l = haken(
      cg({ id: 1, available_from: datum }).caregiver,
      null, { deutschkenntnisse: "kommunikativ" }, JETZT,
    );
    assertEquals(l, [HAKEN_WUNSCHPROFIL, HAKEN_VERFUEGBAR]);
  }
});

Deno.test("haken: mit Anforderung füllt die Verfügbarkeit den dritten Platz", () => {
  const l = haken(
    cg({ id: 1, available_from: "2026-12-24T00:00:00Z" }).caregiver,
    null, { mobilitaet: "rollstuhl" }, JETZT,
  );
  assertEquals(l, [HAKEN_WUNSCHPROFIL, "Erfahrung mit Rollstuhlpatienten", HAKEN_VERFUEGBAR]);
});

Deno.test("haken: Führerschein nur, wenn der Kunde ihn wollte UND die Kraft einen hat", () => {
  const ohneWunsch = haken(
    cg({ id: 1 }).caregiver, { driving_license: "yes" }, { fuehrerschein: "nein" }, JETZT,
  );
  assertEquals(ohneWunsch.includes("Führerschein vorhanden"), false);

  const ohneNachweis = haken(
    cg({ id: 1, germany_skill: null, available_from: null }).caregiver,
    { driving_license: null },
    { fuehrerschein: "ja" },
    JETZT,
  );
  assertEquals(ohneNachweis.includes("Führerschein vorhanden"), false);
});

Deno.test("haken: kein Deutsch-Punkt, wenn die Stufe unbekannt ist", () => {
  const l = haken(
    cg({ id: 1, germany_skill: null, available_from: null }).caregiver,
    null, { deutschkenntnisse: "kommunikativ" }, JETZT,
  );
  assertEquals(l.includes("Deutschkenntnisse wie gewünscht"), false);
});

Deno.test("anforderungenAusAnfrage: bettlägerig schlägt Rollstuhl, Rollator kommt zuletzt", () => {
  assertEquals(anforderungenAusAnfrage({ mobilitaet: "bettlaegerig" })[0], "Erfahrung mit bettlägerigen Patienten");
  assertEquals(anforderungenAusAnfrage({ mobilitaet: "rollstuhl" })[0], "Erfahrung mit Rollstuhlpatienten");
  const beides = anforderungenAusAnfrage({ mobilitaet: "rollator", nachteinsaetze: "mehrmals" });
  assertEquals(beides[0], "Erfahrung mit nächtlichen Einsätzen");
});

Deno.test("anforderungenAusAnfrage: 'nein' bei Nachteinsätzen ist keine Anforderung", () => {
  assertEquals(anforderungenAusAnfrage({ nachteinsaetze: "nein" }), []);
});

// ── Anzeige ───────────────────────────────────────────────────────────────

Deno.test("stufenWort trifft die Schwellen des Portals", () => {
  assertEquals(stufenWort(12), "Elite");
  assertEquals(stufenWort(6), "Stammkraft");
  assertEquals(stufenWort(2), "Bewährt");
  assertEquals(stufenWort(1), "Bekannt");
  assertEquals(stufenWort(0, 4), "Berufserfahren");
  assertEquals(stufenWort(0, 0), "Neu bei Primundus");
});

Deno.test("empfehlungHtml: Foto per CID, nie die ablaufende S3-URL", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 42 }), null, {}, 4, JETZT);
  const html = empfehlungHtml(empfehlung, "foto@primundus.de", "https://p/?token=t&cg=42", "https://p/?token=t", 4);
  assertStringIncludes(html, 'src="cid:foto@primundus.de"');
  assertEquals(html.includes("s3/foto.jpg"), false);
});

Deno.test("empfehlungHtml: ohne Foto Initialen statt kaputtem Bild", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 42 }), null, {}, 4, JETZT);
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://p", 4);
  assertEquals(html.includes("<img"), false);
  assertStringIncludes(html, ">M</div>");
});

Deno.test("empfehlungHtml: Zähler oben und im Sekundärlink, beide dynamisch", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 42 }), null, {}, 5, JETZT);
  const fuenf = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  assertStringIncludes(fuenf, "5 passende Betreuungskräfte für Sie");
  assertStringIncludes(fuenf, "Alle 5 Betreuungskräfte ansehen");
  // Der lange Erklärabsatz ist ersatzlos raus.
  assertEquals(fuenf.includes("ist eine von"), false);
  assertEquals(fuenf.includes("Weitere"), false);

  // Genau eine Kraft: Einzahl oben, kein Sekundärlink.
  const eine = empfehlungHtml(empfehlung, null, "https://p", "https://a", 1);
  assertStringIncludes(eine, "1 passende Betreuungskraft für Sie");
  assertEquals(eine.includes("Alle 1"), false);
});

Deno.test("empfehlungHtml: keine Überschrift über den Haken", () => {
  const { empfehlung } = baueEmpfehlung(
    cg({ id: 42 }), null, { mobilitaet: "rollstuhl" }, 5, JETZT,
  );
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  assertStringIncludes(html, HAKEN_WUNSCHPROFIL);
  assertEquals(/Warum .* zu Ihren Angaben passt|Passt besonders gut/.test(html), false);
});

Deno.test("empfehlungHtml: keine interne Kennzahl in der Darstellung", () => {
  const { empfehlung } = baueEmpfehlung(
    cg({ id: 42, hp_total_jobs: 9, hp_avg_mission_days: 84 }), null, {}, 5, JETZT,
  );
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  assertEquals(html.includes("Ø"), false);
  assertEquals(html.includes("pro Einsatz"), false);
});

Deno.test("empfehlungHtml: zeigt die Bausteine der Profil-Detailseite", () => {
  const { empfehlung } = baueEmpfehlung(
    cg({ id: 42, first_name: "Maria", last_name: "Kowalska", hp_total_jobs: 9 }),
    { about_de: "Maria betreut seit sieben Jahren ältere Menschen zu Hause und legt besonderen Wert auf einen ruhigen, verlässlichen Tagesablauf." },
    {}, 5, JETZT,
  );
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  assertStringIncludes(html, "Erfahrung");
  assertStringIncludes(html, "Deutschkenntnisse");
  assertStringIncludes(html, "7 J. Erfahrung");
  assertStringIncludes(html, "Über Maria");
  assertStringIncludes(html, "Stammkraft");
});

Deno.test("empfehlungHtml: CTA in Korallrot wie Website und Portal", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 42 }), null, {}, 5, JETZT);
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  assertEquals(KORALLE, "#E76F63");
  assertStringIncludes(html, 'bgcolor="#E76F63"');
  // Kein gruener Knopf mehr — gruen bleibt fuer Haken und Verfuegbarkeit.
  assertEquals(html.includes("#2A9D5C"), false);
});

Deno.test("empfehlungHtml: langer Text laeuft aus statt hart abzubrechen", () => {
  const lang = "Maria ".repeat(90);
  const { empfehlung } = baueEmpfehlung(cg({ id: 42 }), { about_de: lang }, {}, 5, JETZT);
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  assertStringIncludes(html, "#A9A9B0");
  assertStringIncludes(html, "…");
});

Deno.test("empfehlungHtml: Sprache und Schreibweise wie im Portal", () => {
  const { empfehlung } = baueEmpfehlung(
    cg({ id: 42, first_name: "Maria", last_name: "Kowalska", hp_total_jobs: 9 }), null, {}, 5, JETZT,
  );
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  assertStringIncludes(html, "Unsere Empfehlung");
  assertStringIncludes(html, "Maria K.");
  assertStringIncludes(html, "Mittel");
});

Deno.test("empfehlungHtml: Button trägt den Vornamen und zeigt aufs Profil", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 42, first_name: "Grazyna" }), null, {}, 3, JETZT);
  const html = empfehlungHtml(empfehlung, null, "https://portal/?token=t&cg=42", "https://portal/?token=t", 3);
  assertStringIncludes(html, "Grazyna ansehen");
  assertStringIncludes(html, 'href="https://portal/?token=t&cg=42"');
});

Deno.test("empfehlungHtml: Initiale ja, ausgeschriebener Nachname nie", () => {
  const { empfehlung } = baueEmpfehlung(
    cg({ id: 42, first_name: "Maria", last_name: "Kowalska" }), null, {}, 3, JETZT,
  );
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 3);
  assertStringIncludes(html, "Maria K.");
  assertEquals(html.includes("Kowalska"), false);
});

Deno.test("kundenFakten: ohne Zahlen ein ehrlicher Satz statt eines Strichs", () => {
  assertEquals(
    kundenFakten({ id: 1, care_experience: null, hp_total_jobs: 0 }),
    "bereit für den ersten Einsatz",
  );
});

Deno.test("kundenFakten: Einzahl bleibt Einzahl", () => {
  assertEquals(
    kundenFakten({ id: 1, care_experience: "1", hp_total_jobs: 1 }),
    "1 Jahr Erfahrung · 1 Primundus-Einsatz",
  );
});

Deno.test("anzeigeName: ohne Nachname bleibt der Vorname allein stehen", () => {
  assertEquals(anzeigeName("Maria", null), "Maria");
  assertEquals(anzeigeName("Maria", "Kowalska"), "Maria K.");
});

Deno.test("empfehlungText: trägt dieselben Aussagen wie das HTML", () => {
  const { empfehlung } = baueEmpfehlung(
    cg({ id: 42, hp_total_jobs: 7 }),
    { smoking: "no" } as CaregiverExtra,
    { deutschkenntnisse: "kommunikativ" },
    4,
    JETZT,
  );
  const txt = empfehlungText(empfehlung, "https://p", "https://a", 4);
  assertStringIncludes(txt, "4 PASSENDE BETREUUNGSKRÄFTE FÜR SIE");
  assertStringIncludes(txt, "Maria, 54");
  assertStringIncludes(txt, "UNSERE EMPFEHLUNG");
  assertStringIncludes(txt, "Alle 4 Betreuungskräfte ansehen");
});

Deno.test("baueEmpfehlung: unplausibles Geburtsjahr → kein Alter statt Unsinn", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 1, year_of_birth: 2020 }), null, {}, 2, JETZT);
  assertEquals(empfehlung.alter, null);
});

Deno.test("baueEmpfehlung: Alter taggenau wie im Portal, nicht schon ab 1. Januar", () => {
  const alterAm = (tag: Date) =>
    baueEmpfehlung(cg({ id: 1, year_of_birth: 1970, birth_date: "1970-05-05" }), null, {}, 2, tag).empfehlung.alter;
  assertEquals(alterAm(new Date(2026, 11, 31)), 56);
  assertEquals(alterAm(new Date(2027, 0, 1)), 56);
  assertEquals(alterAm(new Date(2027, 4, 5)), 57);
});

Deno.test("empfehlungHtml: keine Herkunftszeile — steht auch im Portal nicht", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 1 }), null, {}, 3, JETZT);
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 3);
  assertEquals(/Polen|Polnisch|Nationalit/.test(html), false);
});

// ── Datenbeschaffung: jeder Ausfall endet in null, nie in einem Halbbild ──

Deno.test("holeEmpfehlung: ohne Token sofort null", async () => {
  const r = await holeEmpfehlung({
    supabaseUrl: "https://s", key: "k", token: "", jobOfferId: null, formularDaten: {},
    fetchFn: () => { throw new Error("darf nicht rufen"); },
  });
  assertEquals(r, null);
});

Deno.test("holeEmpfehlung: ohne job_offer und mit abgeschaltetem Onboarding → null, kein mamamia-Write", async () => {
  let gerufen = false;
  const r = await holeEmpfehlung({
    supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: null, formularDaten: {},
    darfOnboarden: false,
    fetchFn: () => { gerufen = true; throw new Error("nicht erwartet"); },
  });
  assertEquals(r, null);
  assertEquals(gerufen, false, "Onboarding wurde trotz Schalter gerufen");
});

Deno.test("holeEmpfehlung: Onboarding-Fehler → null, Mail läuft weiter", async () => {
  const r = await holeEmpfehlung({
    supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, formularDaten: {},
    fetchFn: () => Promise.resolve(new Response("boom", { status: 500 })),
  });
  assertEquals(r, null);
});

Deno.test("holeEmpfehlung: keine Matches → null (Ersatztext statt leerem Kasten)", async () => {
  const r = await holeEmpfehlung({
    supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, formularDaten: {},
    fetchFn: (url) => {
      const u = String(url);
      if (u.includes("onboard")) {
        return Promise.resolve(Response.json({ session_token: "jwt", job_offer_id: 1 }));
      }
      return Promise.resolve(Response.json({ data: { JobOfferMatchingsWithPagination: { data: [] } } }));
    },
  });
  assertEquals(r, null);
});

Deno.test("holeEmpfehlung: Glücksfall — beste Kraft plus Gründe", async () => {
  const rufe: string[] = [];
  let limit: unknown = null;
  const r = await holeEmpfehlung({
    supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, now: JETZT,
    formularDaten: { deutschkenntnisse: "kommunikativ", geschlecht: "weiblich", fuehrerschein: "ja" },
    fetchFn: (url, init) => {
      const u = String(url);
      if (u.includes("onboard")) {
        rufe.push("onboard");
        return Promise.resolve(Response.json({ session_token: "jwt", job_offer_id: 1 }));
      }
      const body = JSON.parse(String((init as RequestInit).body));
      rufe.push(body.action);
      if (body.action === "listMatchings") {
        limit = body.variables?.limit;
        return Promise.resolve(Response.json({
          data: {
            JobOfferMatchingsWithPagination: {
              data: [cg({ id: 5, hp_total_jobs: 4 }), cg({ id: 9, hp_total_jobs: 11 })],
            },
          },
        }));
      }
      return Promise.resolve(Response.json({
        data: { Caregiver: { smoking: "no", driving_license: "yes" } },
      }));
    },
  });
  assert(r !== null);
  assertEquals(r!.empfehlung.caregiverId, 9, "nicht die erfahrenste Kraft empfohlen");
  assertEquals(r!.sichtbarGesamt, 2);
  assertEquals(r!.empfehlung.gruende, [HAKEN_WUNSCHPROFIL, HAKEN_VERFUEGBAR]);
  assertEquals(rufe, ["onboard", "listMatchings", "getCustomer", "getCaregiver"]);
  assertEquals(limit, 1000, "wie das Portal (Registry #166)");
});

Deno.test("holeEmpfehlung: getCaregiver-Ausfall kostet Gründe, nicht die Empfehlung", async () => {
  const r = await holeEmpfehlung({
    supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, now: JETZT,
    formularDaten: { deutschkenntnisse: "kommunikativ" },
    fetchFn: (url, init) => {
      const u = String(url);
      if (u.includes("onboard")) return Promise.resolve(Response.json({ session_token: "jwt" }));
      const body = JSON.parse(String((init as RequestInit).body));
      if (body.action === "listMatchings") {
        return Promise.resolve(Response.json({
          data: { JobOfferMatchingsWithPagination: { data: [cg({ id: 5 })] } },
        }));
      }
      return Promise.resolve(new Response("nope", { status: 500 }));
    },
  });
  assert(r !== null);
  assertEquals(r!.empfehlung.caregiverId, 5);
  assertStringIncludes(r!.empfehlung.gruende.join(" "), HAKEN_WUNSCHPROFIL);
});


// ── Vorstellungstext ──────────────────────────────────────────────────────

Deno.test("vorstellungstext: about_de hat Vorrang, dann motivation", () => {
  assertEquals(
    vorstellungstext(cg({ id: 1 }).caregiver, { about_de: "Echt.", motivation: "Zweitrangig." }, "Maria"),
    "Echt.",
  );
  assertEquals(
    vorstellungstext(cg({ id: 1 }).caregiver, { about_de: "  ", motivation: "Zweitrangig." }, "Maria"),
    "Zweitrangig.",
  );
});

Deno.test("vorstellungstext: ohne Text ein Satz aus echten Feldern, nichts Erfundenes", () => {
  const t = vorstellungstext(cg({ id: 1, hp_total_jobs: 9 }).caregiver, null, "Maria");
  assertStringIncludes(t, "7 Jahre Erfahrung");
  assertStringIncludes(t, "mittlerem Niveau");
  // Die Einsatzzahl steht hier NICHT mehr (08.09.2026): Der Satz war fuer jede
  // Kraft wortgleich — bei 2 wie bei 20 Einsaetzen „bewaehrte Praxiserfahrung".
  // Die Aussage zur Stufe steht jetzt differenziert neben dem Chip
  // (stufenZusatz), die Zahl in der Zeile darunter.
  assertEquals(t.includes("erfolgreich abgeschlossenen"), false);
});

Deno.test("stufenZusatz: jede Stufe sagt etwas anderes, kein Satz doppelt", () => {
  const faelle: Array<[number, number, string]> = [
    [14, 6, "unsere erfahrensten Kräfte"],
    [8, 5, "regelmäßig im Einsatz"],
    [3, 4, "mehrfach bestätigt"],
    [1, 3, "wir kennen ihre Arbeit"],
    [0, 9, "persönlich geprüft"],
    [0, 0, "persönlich geprüft"],
  ];
  for (const [jobs, jahre, erwartet] of faelle) {
    assertEquals(stufenZusatz(jobs, jahre), erwartet);
  }
  // Die vier Stufen MIT Einsaetzen muessen sich unterscheiden — sonst traegt
  // die Leiter im Kopf der Karte nichts.
  const mitEinsaetzen = [14, 8, 3, 1].map((n) => stufenZusatz(n, 5));
  assertEquals(new Set(mitEinsaetzen).size, 4);
});

Deno.test("vorstellungstext: ohne jede Zahl bleibt er leer statt zu behaupten", () => {
  assertEquals(
    vorstellungstext({ id: 1, care_experience: null, germany_skill: null, hp_total_jobs: 0 }, null, "Maria"),
    "",
  );
});

Deno.test("textAusblenden: kurzer Text bleibt ganz, langer laeuft in zwei Stufen aus", () => {
  const kurz = textAusblenden("Ein kurzer Satz.");
  assertEquals(kurz.gekuerzt, false);
  assertEquals(kurz.blass, "");

  const lang = textAusblenden("Wort ".repeat(120));
  assertEquals(lang.gekuerzt, true);
  assert(lang.klar.length > 0 && lang.blass.length > 0);
  // An Wortgrenzen geschnitten — kein abgehacktes Wort am Ende.
  assertEquals(lang.klar.endsWith("Wort"), true);
});

Deno.test("empfehlungHtml: keine eigene Verfügbarkeitszeile — nur der Haken", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 42 }), null, {}, 5, JETZT);
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  // Die gruene „Verfügbar ab …"-Zeile bleibt draussen (Martin, 31.08.).
  assertEquals(/Verfügbar ab/.test(html), false);
  // Die Aussage steht genau einmal — als Haken.
  assertEquals((html.match(/Ab sofort verfügbar/g) ?? []).length, 1);
});

Deno.test("empfehlungHtml: Überschrift und Zähler stehen IM Kasten, nicht darüber", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 42 }), null, {}, 5, JETZT);
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  const kastenAuf = html.indexOf("border:2px solid #8B7355");
  const kopf = html.indexOf("Unsere Empfehlung");
  const satz = html.indexOf("passende Betreuungskräfte für Sie");
  assert(kastenAuf >= 0, "Kasten fehlt");
  assert(kopf > kastenAuf, "Überschrift steht noch ausserhalb des Kastens");
  // Der Satz mit der Zahl gehoert bewusst DAVOR.
  assert(satz < kastenAuf, "Überschrift steht nicht mehr ueber dem Kasten");
  /* Die Zahl steht nur einmal — nicht noch einmal in der Kopfleiste als
     „N Kräfte verfügbar". Das Wort „verfügbar" allein reicht als Probe
     nicht mehr: es steht jetzt auch im Verfügbarkeits-Haken. */
  assertEquals(/Kr(ä|ae)fte verfügbar/.test(html), false);
});

Deno.test("empfehlungHtml: keine Karte in der Karte", () => {
  const { empfehlung } = baueEmpfehlung(
    cg({ id: 42 }), { about_de: "Ein langer Vorstellungstext. ".repeat(12) }, {}, 5, JETZT,
  );
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  // Genau EIN gerahmter Aussenkasten; die zwei Kacheln zaehlen nicht als Karte.
  assertEquals((html.match(/border:2px solid #8B7355/g) ?? []).length, 1);
  // Der "Ueber"-Abschnitt steht auf Weiss, nicht in einem grauen Kasten.
  // (#F5F5F6 allein reicht als Probe nicht — die Stufen-Plakette nutzt
  // denselben Ton als Pillen-Hintergrund; gesucht ist der KASTEN.)
  assertEquals(/border-radius:16px;background:#F5F5F6/.test(html), false);
  assertEquals(html.includes("Über Maria"), true);
});

Deno.test("empfehlungHtml: Profil-Link am Namen zeigt auf dieselbe Seite wie der Knopf", () => {
  const { empfehlung } = baueEmpfehlung(cg({ id: 42 }), null, {}, 5, JETZT);
  const html = empfehlungHtml(empfehlung, null, "https://portal/?token=t&cg=42", "https://a", 5);
  assertStringIncludes(html, 'class="profil-link" href="https://portal/?token=t&cg=42"');
  assertStringIncludes(html, "Zum Profil");
  // Beide Wege fuehren zum selben Ziel — sonst landet der Kunde je nach
  // Klick woanders.
  const ziele = [...html.matchAll(/href="([^"]*cg=42[^"]*)"/g)].map((m) => m[1]);
  assertEquals(new Set(ziele).size, 1);
  assertEquals(ziele.length, 2);
});

Deno.test("empfehlungHtml: Einsaetze stehen unter der Stufe, auf eigener Zeile", () => {
  const { empfehlung } = baueEmpfehlung(
    cg({ id: 42, hp_total_jobs: 13, care_experience: "13" }), null, {}, 5, JETZT,
  );
  const html = empfehlungHtml(empfehlung, null, "https://p", "https://a", 5);
  assertStringIncludes(html, "Elite");
  assertStringIncludes(html, "13 Einsätze");
  // Reihenfolge: erst die Stufe, dann die Zahl.
  assert(html.indexOf("Elite") < html.indexOf("13 Einsätze"));
  /* „über Primundus" steht in der Mail NICHT mehr hinter der Zahl: neben dem
     Foto sind ~200 px Spaltenbreite, mit Suffix braucht die Zeile ~252 px und
     bricht um (gemessen 08.09.2026). Der Absender ist in der Mail ohnehin
     eindeutig; im Portal bleibt der volle Wortlaut. */
  assertEquals(html.includes("über Primundus"), false);
  /* Stufe, Zahl und Aussage stehen in EINER Zeile — seit 08.09.2026 nicht
     mehr dreifach verteilt (Chip am Namen, Zahl darunter, Aussage nochmal).
     Das Stufenwort darf deshalb nur EINMAL im Kopfbereich vorkommen. */
  const bisKacheln = html.slice(0, html.indexOf("Deutschkenntnisse"));
  assertEquals(bisKacheln.split("Elite").length - 1, 1);
  /* Die Zeile steht unter dem Namen (Martin, 08.09.2026: „das passt doch
     unter den Namen") — also VOR „Zum Profil" im Markup, in derselben Spalte
     wie der Name. */
  assert(html.indexOf("Elite") < html.indexOf("13 Einsätze"));
  // Mit Einsatzzahl traegt die Zahl die Zeile allein: Zahl UND Aussage passen
  // auf dem Handy nicht nebeneinander (gemessen 320/375/414 px).
  assertEquals(html.includes("unsere erfahrensten Kräfte"), false);
  // Die Stufe ist gefuellt, nicht blass — sie ist das Signal der Karte.
  assertStringIncludes(html, "background:#8B7355");
});

Deno.test("empfehlungHtml: ein Einsatz bleibt Einzahl, null Einsaetze schweigen", () => {
  const eins = baueEmpfehlung(cg({ id: 1, hp_total_jobs: 1 }), null, {}, 3, JETZT).empfehlung;
  assertStringIncludes(empfehlungHtml(eins, null, "https://p", "https://a", 3), "1 Einsatz");

  const keins = baueEmpfehlung(cg({ id: 1, hp_total_jobs: 0 }), null, {}, 3, JETZT).empfehlung;
  const html = empfehlungHtml(keins, null, "https://p", "https://a", 3);
  assertEquals(/\d+ Eins(atz|ätze)/.test(html), false);
  // Die Stufe steht trotzdem da.
  assertStringIncludes(html, "Berufserfahren");
});
