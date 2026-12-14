import { assertEquals } from "@std/assert";
import {
  bewerteAntwort,
  EREIGNIS_LEAD,
  EREIGNIS_PROFIL,
  eventsBody,
  type FbLeadZeile,
  formularMeldungen,
  klickMeldungen,
  type LeadZeile,
  metaCookieGueltig,
  normTelefon,
  STUFE_FORMULAR,
  STUFE_PROFIL,
  STUFE_RECHNER,
  verknuepfe,
} from "../capi.ts";

const JETZT = Date.parse("2026-12-14T12:00:00Z");
const FB_ID = "1234567890123457"; // 16 Stellen, über Number.MAX_SAFE_INTEGER hinaus wäre sie gerundet

function fb(o: Partial<FbLeadZeile> = {}): FbLeadZeile {
  return {
    id: FB_ID,
    created_time: "2026-12-12T09:00:00Z",
    name: "Erika Muster",
    email: "Erika@Beispiel.de",
    phone: "+49 176 1234 5678",
    lead_id: null,
    rechner_at: null,
    ...o,
  };
}

function lead(o: Partial<LeadZeile> = {}): LeadZeile {
  return {
    id: "lead-1",
    created_at: "2026-12-12T10:00:00Z",
    email: "erika@beispiel.de",
    telefon: null,
    vorname: "Erika",
    nachname: "Muster",
    ist_test: false,
    ...o,
  };
}

Deno.test("Formular-Lead ohne Anfrage: nur die erste Stufe, nur mit der Lead-ID von Meta", () => {
  const m = formularMeldungen(fb(), [], new Map(), JETZT);
  assertEquals(m.length, 1);
  assertEquals(m[0].schluessel, `fb:${FB_ID}`);
  assertEquals(m[0].ereignis, STUFE_FORMULAR);
  assertEquals(m[0].event, {
    event_name: "Formular-Lead",
    event_time: Date.parse("2026-12-12T09:00:00Z") / 1000,
    action_source: "system_generated",
    user_data: { lead_id: FB_ID },
    custom_data: { lead_event_source: "Primundus Kostenrechner", event_source: "crm" },
  });
});

Deno.test("Formular → Kostenrechner → Profil: drei Stufen in Reihenfolge, Zeiten aus Anfrage und erstem Profil", () => {
  const profile = new Map([["lead-1", "2026-12-13T08:30:00Z"]]);
  const m = formularMeldungen(fb(), [lead()], profile, JETZT);
  assertEquals(m.map((x) => x.ereignis), [STUFE_FORMULAR, STUFE_RECHNER, STUFE_PROFIL]);
  assertEquals(m[1].event.event_time, Date.parse("2026-12-12T10:00:00Z") / 1000);
  assertEquals(m[2].event.event_time, Date.parse("2026-12-13T08:30:00Z") / 1000);
});

Deno.test("Verknüpfung: fester Link vor E-Mail vor Telefon; nur Anfragen NACH dem Formular", () => {
  const frueher = lead({ id: "alt", created_at: "2026-12-01T10:00:00Z" });
  // Gleiche Adresse, aber vor dem Formular: zählt nicht (Morgenbericht-Regel, Registry #179).
  assertEquals(verknuepfe(fb(), [frueher]), null);
  // Fester Link auf eine ältere Anfrage: zählt ab dem Klick auf den Knopf.
  const v = verknuepfe(fb({ lead_id: "alt", rechner_at: "2026-12-12T11:00:00Z" }), [frueher]);
  assertEquals(v?.lead.id, "alt");
  assertEquals(v?.rechnerMs, Date.parse("2026-12-12T11:00:00Z"));
  // Andere Adresse, gleiche Nummer (Fall 30.11.): Telefon trägt.
  const perTelefon = lead({ id: "tel", email: "anders@beispiel.de", telefon: "0176 12345678" });
  assertEquals(verknuepfe(fb(), [perTelefon])?.lead.id, "tel");
  assertEquals(normTelefon("+49 176 1234 5678"), normTelefon("0176-12345678"));
});

Deno.test("Profil vor dem Formular (Person war schon Kundin) geht nicht als Stufe raus", () => {
  const alt = lead({ id: "alt", created_at: "2026-12-01T10:00:00Z" });
  const m = formularMeldungen(
    fb({ lead_id: "alt", rechner_at: "2026-12-12T11:00:00Z" }),
    [alt],
    new Map([["alt", "2026-12-02T10:00:00Z"]]),
    JETZT,
  );
  assertEquals(m.map((x) => x.ereignis), [STUFE_FORMULAR, STUFE_RECHNER]);
  assertEquals(STUFE_RECHNER, "Kostenrechner ausgefuellt");
});

Deno.test("Testanfragen und Testkontakte gehen nie raus", () => {
  assertEquals(formularMeldungen(fb({ email: "test@meta.com" }), [], new Map(), JETZT), []);
  assertEquals(formularMeldungen(fb({ name: "<test lead: dummy data for vollständiger_name>" }), [], new Map(), JETZT), []);
  const m = formularMeldungen(fb(), [lead({ ist_test: true })], new Map([["lead-1", "2026-12-13T08:30:00Z"]]), JETZT);
  assertEquals(m.map((x) => x.ereignis), [STUFE_FORMULAR]);
});

Deno.test("Zeitfenster: Stufen älter als 6 Tage gehen nicht mehr, die jüngeren schon", () => {
  const alt = fb({ created_time: "2026-12-01T09:00:00Z" });
  const spaet = lead({ created_at: "2026-12-01T10:00:00Z" });
  const m = formularMeldungen(alt, [spaet], new Map([["lead-1", "2026-12-13T08:00:00Z"]]), JETZT);
  assertEquals(m.map((x) => x.ereignis), [STUFE_PROFIL]);
});

Deno.test("Lead-ID bleibt Ziffer für Ziffer erhalten und steht als JSON-Zahl im Body", () => {
  const m = formularMeldungen(fb({ id: "12345678901234567" }), [], new Map(), JETZT);
  const body = eventsBody(m.map((x) => x.event));
  assertEquals(body.includes('"lead_id":12345678901234567'), true);
  assertEquals(body.includes('"lead_id":"'), false);
  assertEquals(eventsBody([], "TEST123").includes('"test_event_code":"TEST123"'), true);
});

Deno.test("Klick-Lead: Lead (gleiche event_id wie der Pixel) und Profil, nur Metas Cookies + User-Agent", () => {
  const l = lead({
    created_at: "2026-12-14T02:00:00Z",
    meta_fbc: "fb.1.1765620000000.IwAR2F4-dbP0l7Mn1IawQQ",
    meta_fbp: "fb.1.1765610000000.123456789",
    meta_ua: "Mozilla/5.0 (iPhone)",
  });
  const m = klickMeldungen(l, "2026-12-14T03:00:00Z", JETZT);
  assertEquals(m.map((x) => x.ereignis), [EREIGNIS_LEAD, EREIGNIS_PROFIL]);
  assertEquals(m[0].event.event_id, "lead-1");
  assertEquals(m[0].event.action_source, "website");
  assertEquals(m[0].event.custom_data, { value: 20, currency: "EUR" });
  assertEquals(m[1].event.event_id, "profil-lead-1");
  assertEquals(m[1].event.event_source_url, "https://kundenportal.primundus.de/");
  assertEquals(m[1].event.custom_data, { value: 90, currency: "EUR" });
  assertEquals(Object.keys(m[0].event.user_data as object).sort(), ["client_user_agent", "fbc", "fbp"]);
});

Deno.test("Klick-Lead: Lead nur bis 36 h (Pixel-Zusammenlegung), ohne Cookies oder User-Agent gar nichts", () => {
  const cookies = { meta_fbp: "fb.1.1765610000000.123456789", meta_ua: "Mozilla/5.0" };
  const alt = lead({ created_at: "2026-12-12T12:00:00Z", ...cookies });
  assertEquals(klickMeldungen(alt, "2026-12-13T12:00:00Z", JETZT).map((x) => x.ereignis), [EREIGNIS_PROFIL]);
  assertEquals(klickMeldungen(lead({ created_at: "2026-12-14T10:00:00Z" }), undefined, JETZT), []);
  assertEquals(klickMeldungen(lead({ created_at: "2026-12-14T10:00:00Z", meta_fbp: cookies.meta_fbp }), undefined, JETZT), []);
  assertEquals(metaCookieGueltig("fb.1.1765610000000.123456789"), true);
  assertEquals(metaCookieGueltig("GA1.2.3"), false);
  assertEquals(metaCookieGueltig("fb.1.123.<script>"), false);
});

Deno.test("Antwort: abgelaufener Zugang, Limit und Störung = später; kaputtes Ereignis = endgültig", () => {
  assertEquals(bewerteAntwort(200), "uploaded");
  assertEquals(bewerteAntwort(400, 190), "retry"); // Token abgelaufen
  assertEquals(bewerteAntwort(400, 200), "retry"); // Rechte fehlen
  assertEquals(bewerteAntwort(400, 17), "retry"); // Limit
  assertEquals(bewerteAntwort(500), "retry");
  assertEquals(bewerteAntwort(0), "retry");
  assertEquals(bewerteAntwort(400, 100), "permanent_failure"); // ungültiger Parameter
  assertEquals(bewerteAntwort(400), "permanent_failure");
});
