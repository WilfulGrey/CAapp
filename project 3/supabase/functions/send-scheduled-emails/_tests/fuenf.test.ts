/* Fünf-Liste in der Nudge-Mail (+4 h) — Martin, 03.09.2026: "alle 5
 * Pflegekräfte zeigen und Fokus darauf setzen, ob der Kunde sich schon alle
 * angeschaut hat". Der Unterbau ist derselbe wie bei der Empfehlung der
 * Angebotsmail (holeMatchings) — hier nur ohne getCaregiver je Zeile. */
import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import {
  holeFuenf, holeFuenfStreng, fuenfListeHtml, fuenfListeText, fotoBudget, zahlwort,
  HAKEN_VERFUEGBAR, type Empfehlung,
  kundenFakten,
  kraefteWort,
  fuenfBetreff,
  fotoImg,
} from "../empfehlung.ts";

const JETZT = new Date("2026-09-03T10:00:00Z");

function cg(over: Record<string, unknown>) {
  return {
    is_show: true,
    caregiver: {
      id: 1, first_name: "Anna", last_name: "Kowalska", gender: "female", year_of_birth: 1975,
      germany_skill: "level_2", care_experience: "5", available_from: "2026-09-01 00:00:00",
      hp_total_jobs: 3, avatar: { aws_url: "https://s3/x.jpg" },
      ...over,
    },
  };
}

function e(over: Partial<Empfehlung> = {}): Empfehlung {
  return {
    caregiverId: 1, vorname: "Anna", anzeigeName: "Anna K.", fakten: "5 Jahre Erfahrung · 3 Primundus-Einsätze",
    alter: 51, deutschWort: "Mittel", erfahrungJahre: 5, einsaetze: 3, stufe: "Bewährt", stufeZusatz: "mehrfach bestätigt", fotoUrl: "https://s3/x.jpg",
    gruende: [HAKEN_VERFUEGBAR], deutschBalken: 2, erfahrungKurz: "5 J. Erfahrung", vorstellung: "",
    ...over,
  };
}

Deno.test("holeFuenf: liefert ALLE gewählten Kräfte in Portal-Reihenfolge, ohne getCaregiver", async () => {
  const rufe: string[] = [];
  const r = await holeFuenf({
    supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, now: JETZT,
    formularDaten: { deutschkenntnisse: "kommunikativ" },
    fetchFn: (url, init) => {
      const u = String(url);
      if (u.includes("onboard")) { rufe.push("onboard"); return Promise.resolve(Response.json({ session_token: "jwt", job_offer_id: 1 })); }
      const body = JSON.parse(String((init as RequestInit).body)); rufe.push(body.action);
      return Promise.resolve(Response.json({ data: { JobOfferMatchingsWithPagination: { data: [
        cg({ id: 5, hp_total_jobs: 4 }), cg({ id: 9, hp_total_jobs: 11 }), cg({ id: 2, hp_total_jobs: 2 }),
      ] } } }));
    },
  });
  assert(r, "Ergebnis fehlt");
  assertEquals(r.sichtbarGesamt, 3);
  assertEquals(r.fuenf.map((x) => x.caregiverId), [9, 5, 2]);
  // getCustomer liest nur den Deutschwunsch bei mamamia (wie das Portal, Registry #166) — kein getCaregiver je Zeile.
  assertEquals(rufe, ["onboard", "listMatchings", "getCustomer"], "kein getCaregiver je Zeile");
});

Deno.test("holeFuenf: Deutschwunsch bei mamamia gewinnt über den Rechnerwert — wie im Portal (Registry #166)", async () => {
  const antwort = (action: string) => action === "getCustomer"
    ? { data: { Customer: { customer_caregiver_wish: { germany_skill: "level_3" } } } }
    : { data: { JobOfferMatchingsWithPagination: { data: [
      cg({ id: 2, germany_skill: "level_2" }), cg({ id: 3, germany_skill: "level_3" }),
    ] } } };
  const r = await holeFuenf({
    supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, now: JETZT,
    formularDaten: { deutschkenntnisse: "kommunikativ" },
    fetchFn: (url, init) => {
      if (String(url).includes("onboard")) return Promise.resolve(Response.json({ session_token: "jwt", job_offer_id: 1 }));
      return Promise.resolve(Response.json(antwort(JSON.parse(String((init as RequestInit).body)).action)));
    },
  });
  assertEquals(r?.fuenf.map((x) => x.caregiverId), [3]);
});

Deno.test("holeFuenf: getCustomer scheitert → Rechnerwert gilt, Liste kommt trotzdem", async () => {
  const r = await holeFuenf({
    supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, now: JETZT,
    formularDaten: { deutschkenntnisse: "kommunikativ" },
    fetchFn: (url, init) => {
      if (String(url).includes("onboard")) return Promise.resolve(Response.json({ session_token: "jwt", job_offer_id: 1 }));
      if (JSON.parse(String((init as RequestInit).body)).action === "getCustomer") return Promise.resolve(new Response("x", { status: 502 }));
      return Promise.resolve(Response.json({ data: { JobOfferMatchingsWithPagination: { data: [
        cg({ id: 2, germany_skill: "level_2" }), cg({ id: 3, germany_skill: "level_3" }),
      ] } } }));
    },
  });
  assertEquals(r?.fuenf.map((x) => x.caregiverId), [2]);
});

Deno.test("holeFuenf: kein Token / keine Matches → null (Rückfall auf alten Text)", async () => {
  assertEquals(await holeFuenf({ supabaseUrl: "https://s", key: "k", token: "", jobOfferId: 1, formularDaten: {},
    fetchFn: () => { throw new Error("nicht rufen"); } }), null);
  assertEquals(await holeFuenf({ supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, formularDaten: {},
    fetchFn: (url) => String(url).includes("onboard")
      ? Promise.resolve(Response.json({ session_token: "jwt" }))
      : Promise.resolve(Response.json({ data: { JobOfferMatchingsWithPagination: { data: [] } } })) }), null);
});

Deno.test("fuenfListeHtml: je Kraft die Zeile wie im Portal, Foto per CID oder Initialen, keine Ø-Dauer", () => {
  const fuenf = [e({ caregiverId: 1, anzeigeName: "Anna K.", vorname: "Anna" }), e({ caregiverId: 2, anzeigeName: "Beata M.", vorname: "Beata", alter: null })];
  const html = fuenfListeHtml(fuenf, ["cid-1", null], ["https://p/1", "https://p/2"], "https://p/alle");
  assertStringIncludes(html, 'src="cid:cid-1"');
  assertStringIncludes(html, ">BM<");                    // Initialen-Kachel für die zweite
  // Vorname wie auf der Zeile im Portal (Registry #195), nicht mehr „Anna K.“
  assertStringIncludes(html, ">Anna</a>");
  assertStringIncludes(html, ">Beata</a>");
  assertStringIncludes(html, "Für Sie vorbereitet");
  assertStringIncludes(html, 'href="https://p/1"');
  assertStringIncludes(html, 'href="https://p/2"');
  assertStringIncludes(html, "Alle 2 Profile im Portal ansehen");
  assertEquals((html.match(/class="pk-foto-zelle"/g) ?? []).length, 2, "je Kraft eine Zeile");
  assertEquals((html.match(/border-top:1px solid #E5E3DF;margin:14px 0 14px;/g) ?? []).length, 1, "feine Linie zwischen den Zeilen");
  // Je Kraft ein umrandeter Knopf „Profil ansehen“ (Martin 09.12.2026: „wo du viele hast … nur umrandet … mit Mouse
  // over … füllbar, aber nicht gefüllt“), kein gefüllter Knopf in der Liste.
  assertEquals((html.match(/class="pk-knopf" bgcolor="#ffffff"/g) ?? []).length, 2, "je Kraft ein umrandeter Knopf");
  assertEquals((html.match(/>Profil ansehen<\/a>/g) ?? []).length, 2);
  assert(!html.includes('bgcolor="#E76F63"'), "kein gefüllter Knopf in der Liste");
  assert(!html.includes("Profil ansehen&nbsp;"), "nicht mehr die alte Zeile „Profil ansehen ›“");
  assert(!html.includes("Ø"), "keine Durchschnittsdauer");
  assert(!html.includes("https://s3/"), "nie die rohe S3-URL");
});
Deno.test("fuenfListeHtml/Text: leer bei null Kräften", () => {
  assertEquals(fuenfListeHtml([], [], [], "x"), "");
  assertEquals(fuenfListeText([], [], "x"), "");
});

Deno.test("fuenfListeText: nummeriert, dieselben Angaben wie das Profil, mit Profil-Link je Kraft", () => {
  const t = fuenfListeText([e(), e({ caregiverId: 2, anzeigeName: "Beata M.", einsaetze: 0 })], ["https://p/1", "https://p/2"], "https://p/alle");
  assertStringIncludes(t, "1. Anna, 51\n     5 Jahre Erfahrung · Deutsch Mittel");
  assertStringIncludes(t, "2. Beata, 51\n     5 Jahre Erfahrung · Deutsch Mittel");
  assert(!/Bewährt|Neu bei|Einsätze|Einsatz|Berufserfahr/.test(t), "keine Stufe, keine Einsätze (Registry #195)");
  assertStringIncludes(t, "Profil: https://p/2");
});
Deno.test("fotoBudget: je Foto und in Summe, obere zuerst", () => {
  // Echte Avatar-Groessen (gemessen 03.09.2026): 45-180 KB als PNG. Alle
  // fuenf muessen passen — die erste Fassung liess nur 120 KB je Bild zu,
  // und der Kunde sah fuenf Initialen-Kacheln statt Gesichtern.
  assertEquals(fotoBudget([150_000, 116_000, 177_000, 164_000, 45_000]), [true, true, true, true, true]);
  assertEquals(fotoBudget([400_000, 50_000]), [false, true], "ein Ausreisser faellt heraus");
  assertEquals(fotoBudget([290_000, 290_000, 290_000, 290_000, 290_000]), [true, true, true, true, false], "Summe begrenzt");
  assertEquals(fotoBudget([null, 0, 30_000]), [false, false, true]);
});

Deno.test("zahlwort: eins bis fünf als Wort, darüber Ziffer", () => {
  assertEquals(zahlwort(5), "fünf"); assertEquals(zahlwort(5, true), "Fünf");
  assertEquals(zahlwort(1), "eine"); assertEquals(zahlwort(7), "7");
});

// Der Kunde las „1 Jahr Erfahrung &middot; 3 Primundus-Einsätze" (Martin,
// 03.09.2026): kundenFakten lieferte die HTML-Entität, und esc() machte aus
// dem „&" ein „&amp;". Seitdem steht dort das echte Zeichen — in HTML UND in
// der Nur-Text-Fassung.
Deno.test("Fakten tragen das echte Mittelpunkt-Zeichen, nie eine HTML-Entitaet", () => {
  const f = kundenFakten({ id: 1, care_experience: "4", hp_total_jobs: 9 } as never);
  assertEquals(f, "4 Jahre Erfahrung · 9 Primundus-Einsätze");
  const html = fuenfListeHtml([e({ fakten: f })], [null], ["https://p/1"], "https://p/alle");
  assert(!html.includes("&amp;"), "doppelt escaped");
  assert(!fuenfListeText([e({ fakten: f })], ["https://p/1"], "x").includes("&middot;"), "Entität im Text");
});
// Wie die Zeile im Kundenportal (PflegekraftZeile, Registry #195, Martin 09.12.2026: „in den mails steht noch oft die
// alte optik und auch NEU bei uns etc. Das muss angepasst werden auf das vom kundenportal mit Jahre Erfahrung“):
// „Vorname, Alter“, darunter „N Jahre Erfahrung“, dann „Deutsch Mittel“. Keine Stufe, keine Einsätze, keine Punkte.
Deno.test("Zeile wie im Portal: Jahre Erfahrung, dann Deutsch; keine Stufe, keine Einsätze bei uns", () => {
  const html = fuenfListeHtml([e(), e({ caregiverId: 2, anzeigeName: "Beata M.", einsaetze: 0 })],
    [null, null], ["https://p/1", "https://p/2"], "https://p/alle");
  assert(html.indexOf(">Anna</a>") < html.indexOf("5 Jahre Erfahrung"), "Name über den Angaben");
  assert(html.indexOf("5 Jahre Erfahrung") < html.indexOf("Deutsch Mittel"), "Erfahrung über Deutsch");
  const sichtbar = html.replace(/<[^>]+>/g, " ");
  assert(!/Elite|Stammkraft|Bewährt|Bekannt|Neu bei|Einsätze|Einsatz|Berufserfahr/.test(sichtbar), "keine Stufe, keine Einsätze");
  assert(!html.includes("über Primundus"), "alte Faktenzeile");
  assert(!html.includes("border-radius:999px"), "keine Stufen-Pille");
  assert(!html.includes("width:9px;height:9px"), "keine Deutsch-Punkte");
  assert(!html.includes("#F6EFE4"), "kein beiger Kasten");
});
// Bei nur einer Kraft stand „Eine Pflegekraefte zur Auswahl" und „eine
// Pflegekraefte haben wir vorbereitet" (aufgefallen 03.09.2026 in der
// Vorschau). Zahl und Wort gehoeren zusammen.
Deno.test("Singular: eine Pflegekraft, nicht eine Pflegekraefte", () => {
  assertEquals(kraefteWort(1), "eine Pflegekraft");
  assertEquals(kraefteWort(1, true), "Eine Pflegekraft");
  assertEquals(kraefteWort(5), "fünf Pflegekräfte");
  assertEquals(fuenfBetreff(1), "Eine Pflegekraft zur Auswahl – soll sie es sein?");
  assertEquals(fuenfBetreff(5), "Fünf Pflegekräfte zur Auswahl – wer soll es sein?");
});


// Outlook Desktop kennt kein object-fit: ein Hochformat wuerde dort auf ein
// Quadrat gequetscht — und die Haelfte der Avatare IST Hochformat (gemessen
// 03.09.2026). Deshalb bekommt Outlook das Bild proportional, alle anderen
// den quadratischen Beschnitt. Eine Funktion fuer Empfehlungs-Karte UND Liste.
Deno.test("fotoImg: Outlook proportional, alle anderen quadratisch beschnitten", () => {
  const h = fotoImg("cid-1", "Anna K.", 56, 12);
  const mso = h.slice(h.indexOf("[if mso]"), h.indexOf("<![endif]"));
  assertStringIncludes(mso, 'width="56"');
  assert(!mso.includes('height="56"'), "Outlook darf KEINE feste Hoehe bekommen");
  assert(!mso.includes("object-fit"), "Outlook kennt object-fit nicht");
  const rest = h.slice(h.indexOf("[if !mso]"));
  assertStringIncludes(rest, 'height="56"');
  assertStringIncludes(rest, "object-fit:cover");
  assertStringIncludes(rest, "border-radius:12px");
  assertStringIncludes(rest, "-ms-interpolation-mode:bicubic");
  // Nie die rohe S3-URL — sie ist nach ~30 Min tot.
  assert(!h.includes("http"), "kein externer Bildpfad");
  assertEquals((h.match(/cid:cid-1/g) ?? []).length, 2, "beide Fassungen zeigen dasselbe Bild");
});

Deno.test("Liste: Foto Outlook-sicher — proportional in Outlook, sonst Hochformat-Rechteck 96 × 124 wie im Portal", () => {
  const h = fuenfListeHtml([e()], ["cid-1"], ["https://p/1"], "https://p/alle");
  const mso = h.slice(h.indexOf("[if mso]"), h.indexOf("<![endif]"));
  assertStringIncludes(mso, 'src="cid:cid-1"');
  assert(!mso.includes("height="), "Outlook darf KEINE feste Höhe bekommen");
  const rest = h.slice(h.indexOf("[if !mso]"));
  assertStringIncludes(rest, 'width="96" height="124"');
  assertStringIncludes(rest, "width:96px;height:124px;border-radius:12px");
  assertStringIncludes(rest, "object-fit:cover;object-position:center 20%");
  assertEquals((h.match(/cid:cid-1/g) ?? []).length, 2, "beide Fassungen zeigen dasselbe Bild");
});
Deno.test("holeFuenfStreng: Ausfall wirft, leere Liste ist [] — ein Timeout ist kein „keine Kräfte“ (Vermittler-Lead)", async () => {
  const deps = { supabaseUrl: "https://s", key: "k", token: "t", jobOfferId: 1, formularDaten: {} };
  const onboardOk = () => Promise.resolve(Response.json({ session_token: "jwt" }));
  await assertRejects(
    () => holeFuenfStreng({ ...deps, fetchFn: (url) => String(url).includes("onboard") ? onboardOk() : Promise.resolve(new Response("x", { status: 502 })) }),
    Error, "listMatchings HTTP 502",
  );
  await assertRejects(
    () => holeFuenfStreng({ ...deps, fetchFn: (url) => String(url).includes("onboard") ? onboardOk() : Promise.reject(new DOMException("Signal timed out.", "TimeoutError")) }),
    DOMException, "Signal timed out.",
  );
  await assertRejects(() => holeFuenfStreng({ ...deps, fetchFn: () => Promise.resolve(new Response("x", { status: 500 })) }), Error, "onboard HTTP 500");
  assertEquals(await holeFuenfStreng({ ...deps, fetchFn: (url) => String(url).includes("onboard") ? onboardOk()
    : Promise.resolve(Response.json({ data: { JobOfferMatchingsWithPagination: { data: [] } } })) }), []);
});
