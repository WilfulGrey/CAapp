import { assertEquals } from "@std/assert";
import {
  aktuell,
  alter,
  jahreErfahrung,
  type Preise,
  preiseAus,
  type RohLiveKraft,
  waehleLive,
  zaehle,
} from "../auswahl.ts";
import { handleRequest } from "../index.ts";

const JETZT = new Date("2026-12-09T12:00:00Z");
const PREISE: Preise = { basis: 2150, weiblich: 100, deutsch: { grundlegend: 0, kommunikativ: 250, "sehr-gut": 450 } };

// Erfundene Testdaten (Repo ist öffentlich).
function kraft(p: Partial<RohLiveKraft> & { id: number }): RohLiveKraft {
  return {
    first_name: "Testa Maria", gender: "female", year_of_birth: 1970, germany_skill: "level_2",
    care_experience: "5", care_experience_outside_de: null, hp_total_days: null,
    available_from: "2026-12-15", update_availability_at: "2026-12-05T08:00:00Z",
    hp_total_jobs: 2, driving_license: "no", caregiver_status: { is_blocked: false },
    avatar_retouched_promo: { aws_url: "https://cdn/promo.jpg" }, avatar_retouched: null,
    ...p,
  };
}

Deno.test("Preis = Grundpreis + Betreuerin + Deutsch-Stufe, wie der Rechner", () => {
  const [g] = waehleLive([kraft({ id: 1, germany_skill: "level_1" })], PREISE, JETZT);
  const [m] = waehleLive([kraft({ id: 2, germany_skill: "level_2" })], PREISE, JETZT);
  const [s] = waehleLive([kraft({ id: 3, germany_skill: "level_3" })], PREISE, JETZT);
  assertEquals([g.preis, m.preis, s.preis], [2250, 2500, 2700]);
  assertEquals([g.deutsch, m.deutsch, s.deutsch], ["Grund", "Mittel", "Gut"]);
});

Deno.test("nur Betreuerinnen, nur Stufen 1–3, nur mit Foto, Vorname und Startdatum", () => {
  const raus = [
    kraft({ id: 1, gender: "male" }),
    kraft({ id: 2, germany_skill: "level_0" }),
    kraft({ id: 3, germany_skill: "level_4" }),
    kraft({ id: 4, germany_skill: null }),
    kraft({ id: 5, avatar_retouched_promo: null, avatar_retouched: null }),
    kraft({ id: 6, first_name: " " }),
    kraft({ id: 7, available_from: null }),
    kraft({ id: 8, caregiver_status: { is_blocked: true } }),
  ];
  assertEquals(waehleLive(raus, PREISE, JETZT), []);
  const z = zaehle([...raus, kraft({ id: 9 })], JETZT);
  assertEquals(z.hot, 9);
  assertEquals(z.gezeigt, 1);
});

Deno.test("Verfügbarkeit höchstens 14 Tage alt (Martin 09.12.)", () => {
  assertEquals(aktuell(kraft({ id: 1, update_availability_at: "2026-11-25T12:00:00Z" }), JETZT), true);
  assertEquals(aktuell(kraft({ id: 2, update_availability_at: "2026-11-25T11:59:00Z" }), JETZT), false);
  assertEquals(aktuell(kraft({ id: 3, update_availability_at: null }), JETZT), false);
  assertEquals(aktuell(kraft({ id: 4, update_availability_at: "kaputt" }), JETZT), false);
});

Deno.test("Start spätestens in 60 Tagen; früheres Datum bleibt drin", () => {
  const liste = waehleLive([
    kraft({ id: 1, first_name: "Anna", available_from: "2027-02-07" }),
    kraft({ id: 2, first_name: "Berta", available_from: "2027-02-08" }),
    kraft({ id: 3, first_name: "Clara", available_from: "2026-11-01" }),
  ], PREISE, JETZT);
  assertEquals(liste.map((k) => k.vorname).sort(), ["Anna", "Clara"]);
});

Deno.test("nach außen: Vorname, kein Nachname, keine mamamia-id", () => {
  const [k] = waehleLive([kraft({ id: 4711, first_name: "Testa Maria" })], PREISE, JETZT);
  assertEquals(k.vorname, "Testa");
  assertEquals(Object.keys(k).sort(), [
    "alter", "deutsch", "erfahrungJahre", "fotoUrl", "fuehrerschein", "nr", "preis", "verfuegbarAb", "vorname",
  ]);
  assertEquals(k.nr, 1);
  assertEquals(k.fotoUrl, "https://cdn/promo.jpg");
});

Deno.test("Reihenfolge wie im Portal: Jahre, dann Einsätze, dann früherer Start", () => {
  const liste = waehleLive([
    kraft({ id: 1, first_name: "Anna", care_experience: "3" }),
    kraft({ id: 2, first_name: "Berta", care_experience: "9", hp_total_jobs: 1 }),
    kraft({ id: 3, first_name: "Clara", care_experience: "9", hp_total_jobs: 4 }),
    kraft({ id: 4, first_name: "Dora", care_experience: "3", available_from: "2026-12-10" }),
  ], PREISE, JETZT);
  assertEquals(liste.map((k) => k.vorname), ["Clara", "Berta", "Dora", "Anna"]);
  assertEquals(liste.map((k) => k.nr), [1, 2, 3, 4]);
});

Deno.test("Erfahrung und Alter wie im Portal gerechnet", () => {
  assertEquals(jahreErfahrung(kraft({ id: 1, care_experience: "4", care_experience_outside_de: 2 }), 50), 6);
  assertEquals(jahreErfahrung(kraft({ id: 2, care_experience: null, care_experience_outside_de: null, hp_total_days: 800 }), 50), 2);
  assertEquals(jahreErfahrung(kraft({ id: 5, care_experience: "20", care_experience_outside_de: 18 }), 59), 25);
  assertEquals(jahreErfahrung(kraft({ id: 6, care_experience: "54" }), null), 0);
  assertEquals(alter(kraft({ id: 3, birth_date: "1961-05-01" }), new Date(2026, 4, 1)), 65);
  assertEquals(alter(kraft({ id: 3, birth_date: "1961-05-01" }), new Date(2026, 3, 30)), 64, "Geburtstag morgen");
  assertEquals(alter(kraft({ id: 4, birth_date: null, year_of_birth: null }), new Date(2026, 4, 1)), null);
  assertEquals(alter(kraft({ id: 7, birth_date: "2024-01-01" }), new Date(2026, 4, 1)), null, "nicht glaubhaft");
});

Deno.test("Führerschein: alles, was mit yes beginnt", () => {
  const [a, b] = waehleLive([
    kraft({ id: 1, first_name: "Anna", driving_license: "yes_manual", care_experience: "9" }),
    kraft({ id: 2, first_name: "Berta", driving_license: "no" }),
  ], PREISE, JETZT);
  assertEquals([a.fuehrerschein, b.fuehrerschein], [true, false]);
});

Deno.test("Preistabelle: unvollständig ⇒ null (kein Ersatzpreis)", () => {
  const zeilen = [
    { kategorie: "basis", antwort_key: "grundpreis", aufschlag_euro: 2150 },
    { kategorie: "geschlecht", antwort_key: "weiblich", aufschlag_euro: "100.00" },
    { kategorie: "deutschkenntnisse", antwort_key: "grundlegend", aufschlag_euro: 0 },
    { kategorie: "deutschkenntnisse", antwort_key: "kommunikativ", aufschlag_euro: 250 },
    { kategorie: "deutschkenntnisse", antwort_key: "sehr-gut", aufschlag_euro: 450 },
  ];
  assertEquals(preiseAus(zeilen), PREISE);
  assertEquals(preiseAus(zeilen.slice(1)), null);
});

Deno.test("Handler: Fehler ⇒ 200 mit fehler und leerer Liste", async () => {
  const r = await handleRequest(new Request("http://x/", { method: "GET" }), () => Promise.reject(new Error("weg")));
  assertEquals(r.status, 200);
  assertEquals(await r.json(), { kraefte: [], stand: null, fehler: true });
});

Deno.test("Handler: Liste und Zählwerte", async () => {
  const d = { at: JETZT.getTime(), kraefte: [kraft({ id: 1 }), kraft({ id: 2, gender: "male" })], preise: PREISE, poolGesamt: 2 };
  const r = await handleRequest(new Request("http://x/"), () => Promise.resolve(d), () => JETZT);
  const j = await r.json();
  assertEquals(j.kraefte.length, 1);
  assertEquals(j.stand, JETZT.toISOString());
  const s = await handleRequest(
    new Request("http://x/", { method: "POST", body: JSON.stringify({ stats: true }) }),
    () => Promise.resolve(d),
    () => JETZT,
  );
  const z = await s.json();
  assertEquals([z.hot, z.maennlich, z.gezeigt, z.poolGesamt], [2, 1, 1, 2]);
});
