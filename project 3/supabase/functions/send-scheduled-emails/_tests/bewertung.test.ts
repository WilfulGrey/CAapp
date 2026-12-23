import { assertEquals, assertRejects, assertStringIncludes } from "https://deno.land/std@0.208.0/assert/mod.ts";
import {
  BEWERTUNG_MAX_TAGE,
  BEWERTUNG_STICHTAG,
  bewertungAusschlussgrund,
  bewertungFensterStart,
  bewertungsSperren,
  getBewertungKundeTemplate,
  getBewertungsanfrageTemplate,
  imBewertungsfenster,
  inTeilen,
  kundenBewertungGrund,
  kundenEinsatzStand,
  type BewertungsLead,
  type KundenInfo,
} from "../bewertung.ts";

const basis: BewertungsLead = {
  id: "l1", vorname: "Christina", nachname: "Kutz", anrede_text: "Frau",
  token: "tok123", email: "k@example.org", status: "angebot_erstellt",
  created_at: "2026-08-14T09:00:00.000Z",
};
const jetzt = new Date("2026-08-21T10:30:00.000Z");

Deno.test("faellig: 7 Tage alt, aktiver Status, keine Bewerbungsphase", () => {
  assertEquals(bewertungAusschlussgrund(basis, [], jetzt), null);
});

Deno.test("zu frisch: unter 7 Tagen", () => {
  const l = { ...basis, created_at: "2026-08-18T09:00:00.000Z" };
  assertEquals(bewertungAusschlussgrund(l, [], jetzt), "zu_frisch");
});

Deno.test("vor Stichtag: Bestand bleibt unberuehrt", () => {
  const l = { ...basis, created_at: "2026-08-01T09:00:00.000Z" };
  assertEquals(bewertungAusschlussgrund(l, [], jetzt), "vor_stichtag");
});

Deno.test("nicht_interessiert: hartes Sende-Stopp", () => {
  const l = { ...basis, status: "nicht_interessiert" };
  assertEquals(bewertungAusschlussgrund(l, [], jetzt), "nicht_interessiert");
});

Deno.test("Kunde: gehoert zu Trigger 2, nicht Tag 7", () => {
  for (const s of ["vertrag_abgeschlossen", "betreuung_beauftragt", "folge_einsatz"]) {
    assertEquals(bewertungAusschlussgrund({ ...basis, status: s }, [], jetzt), "kunde_trigger2");
  }
});

Deno.test("Bewerbungsphase: pending application_* verschiebt", () => {
  assertEquals(
    bewertungAusschlussgrund(basis, ["application_reminder_4h"], jetzt),
    "bewerbungsphase",
  );
});

Deno.test("ohne Token oder E-Mail: kein Versand", () => {
  assertEquals(bewertungAusschlussgrund({ ...basis, token: null }, [], jetzt), "kein_kontakt");
  assertEquals(bewertungAusschlussgrund({ ...basis, email: null }, [], jetzt), "kein_kontakt");
});

Deno.test("Fenster: 10:30 Berlin drin, 14:00 draussen", () => {
  assertEquals(imBewertungsfenster(new Date("2026-08-21T08:30:00.000Z")), true);  // 10:30 Berlin (CEST)
  assertEquals(imBewertungsfenster(new Date("2026-08-21T12:00:00.000Z")), false); // 14:00 Berlin
  assertEquals(imBewertungsfenster(new Date("2026-08-21T23:30:00.000Z")), false); // 01:30 Berlin
});

Deno.test("Template: Betreff, drei Antwort-Links mit Token, Anrede", () => {
  const tpl = getBewertungsanfrageTemplate(basis, "https://kostenrechner.primundus.de");
  assertEquals(tpl.subject, "Wie fanden Sie unser Angebot?");
  for (const a of ["hilfreich", "teils", "nein"]) {
    assertStringIncludes(tpl.html, `/feedback?token=tok123&a=${a}`);
  }
  assertStringIncludes(tpl.html, "Guten Tag Frau Kutz");
  assertStringIncludes(tpl.text, "/feedback?token=tok123");
});

Deno.test("Stichtag ist der 14.08. (Martin: nur Neuanfragen)", () => {
  assertEquals(BEWERTUNG_STICHTAG, "2026-08-14");
});

Deno.test("Vermittler-Lead bekommt keine Bewertungsanfrage", () => {
  /* Diese Runde laeuft AUSSERHALB der Warteschlange (index.ts ruft sie in
     jedem Takt), die Bremse in lead-event sieht sie also nie. Ohne diese
     Zeile bekaeme der Partner sieben Tage nach JEDER Anfrage eine Mail
     "wie hilfreich war unsere Beratung?" — bei zwanzig Anfragen zwanzigmal. */
  const jetzt = new Date("2026-09-20T10:00:00Z");
  const basis = {
    id: "l1", email: "b.walde@pflegena.com", token: "t",
    vorname: "Bernd", nachname: "Walde", anrede_text: "Herr",
    status: "angebot_requested", created_at: "2026-09-01T10:00:00Z",
  };
  assertEquals(bewertungAusschlussgrund({ ...basis, vermittler: "pflegena.com" }, [], jetzt), "vermittler");
  // Gegenprobe: derselbe Lead ohne Vermittler-Kennzeichen laeuft durch.
  assertEquals(bewertungAusschlussgrund(basis, [], jetzt), null);
});

/* Fenster statt „alle seit dem Stichtag“ (23.12.2026): Die Runde las die 200
   ÄLTESTEN Leads seit dem 14.08. Ende September waren die alle erledigt, und
   kein neuer Lead kam mehr in die Auswahl. */
Deno.test("Fenster: liest nur Anfragen der letzten 21 Tage", () => {
  const j = new Date("2026-12-23T09:30:00.000Z");
  assertEquals(BEWERTUNG_MAX_TAGE, 21);
  assertEquals(bewertungFensterStart(j), "2026-12-02T09:30:00.000Z");
});

Deno.test("Fenster: nie vor dem Stichtag", () => {
  assertEquals(bewertungFensterStart(new Date("2026-08-25T09:30:00.000Z")), BEWERTUNG_STICHTAG);
});

Deno.test("zu alt: Anfrage liegt über 21 Tage zurück", () => {
  const j = new Date("2026-12-23T09:30:00.000Z");
  const l = { ...basis, created_at: "2026-11-20T09:00:00.000Z" };
  assertEquals(bewertungAusschlussgrund(l, [], j), "zu_alt");
  assertEquals(bewertungAusschlussgrund({ ...l, created_at: "2026-12-10T09:00:00.000Z" }, [], j), null);
});

Deno.test("abgemeldet: keine Bewertungsmail nach Klick auf Abmelden", () => {
  assertEquals(bewertungAusschlussgrund(basis, [], jetzt, { abgemeldet: true }), "abgemeldet");
});

Deno.test("abgemeldet geht vor allem anderen, auch vor Kunde", () => {
  assertEquals(
    bewertungAusschlussgrund({ ...basis, status: "folge_einsatz" }, [], jetzt, { abgemeldet: true, kunde: true }),
    "abgemeldet",
  );
});

Deno.test("Kunde laut Einsatz: Status 'angebot_requested', aber gebucht", () => {
  const l = { ...basis, status: "angebot_requested" };
  assertEquals(bewertungAusschlussgrund(l, [], jetzt, { kunde: true }), "kunde_trigger2");
});

Deno.test("pausiert: Kunde bat auf /rueckmeldung um Ruhe", () => {
  assertEquals(bewertungAusschlussgrund(basis, [], jetzt, { pausiert: true }), "pausiert");
});

Deno.test("ohne Signale bleibt der Lead fällig", () => {
  assertEquals(bewertungAusschlussgrund(basis, [], jetzt, {}), null);
  assertEquals(bewertungAusschlussgrund(basis, [], jetzt, { abgemeldet: false, pausiert: false, kunde: false }), null);
});

// ─── Sperren der Runde (Registry #211) ───────────────────────────────────────

Deno.test("inTeilen: liest in Teilen zu 150 und setzt alles zusammen", async () => {
  const ids = Array.from({ length: 320 }, (_, i) => `l${i}`);
  const groessen: number[] = [];
  const out = await inTeilen<{ lead_id: string }>(ids, (teil) => {
    groessen.push(teil.length);
    return Promise.resolve({ data: teil.map((lead_id) => ({ lead_id })) });
  });
  assertEquals(groessen, [150, 150, 20]);
  assertEquals(out.length, 320);
});

Deno.test("inTeilen: Fehler einer Teilabfrage wirft, statt still leer zu liefern", async () => {
  const ids = Array.from({ length: 200 }, (_, i) => `l${i}`);
  let n = 0;
  await assertRejects(
    () => inTeilen(ids, () => Promise.resolve(++n === 2
      ? { data: null, error: { message: "timeout" } }
      : { data: [] })),
    Error,
    "timeout",
  );
});

Deno.test("Sperren: Versand-Ereignis sperrt auch ohne scheduled_emails-Zeile", () => {
  const s = bewertungsSperren({
    gesendet: [{ lead_id: "a" }],
    pending: [],
    einsaetze: [],
    ereignisse: [{ lead_id: "b", event_type: "email_bewertungsanfrage_sent", created_at: "2026-12-20T10:00:00Z" }],
  }, new Date("2026-12-23T10:00:00Z"));
  assertEquals([...s.schon].sort(), ["a", "b"]);
});

Deno.test("Sperren: Abmeldung, Einsatz und offene Mails je Lead", () => {
  const s = bewertungsSperren({
    gesendet: [],
    pending: [{ lead_id: "a", email_type: "application_reminder" }, { lead_id: "a", email_type: "nachfass_2" }],
    einsaetze: [{ lead_id: "k" }],
    ereignisse: [{ lead_id: "x", event_type: "email_unsubscribed", created_at: "2026-12-20T10:00:00Z" }],
  }, new Date("2026-12-23T10:00:00Z"));
  assertEquals(s.pending.get("a"), ["application_reminder", "nachfass_2"]);
  assertEquals([...s.kunde], ["k"]);
  assertEquals([...s.abgemeldet], ["x"]);
});

Deno.test("Sperren: unsere eigene Bewertungsmail hebt eine Pause nicht auf, Aktivität des Kunden schon", () => {
  const jetzt = new Date("2026-12-23T10:00:00Z");
  const pause = { event_type: "kunde_pausiert", created_at: "2026-12-10T10:00:00Z", metadata: { bis: "2027-01-15T00:00:00Z" } };
  const nurMail = bewertungsSperren({
    gesendet: [], pending: [], einsaetze: [],
    ereignisse: [
      { lead_id: "p", ...pause },
      { lead_id: "p", event_type: "email_bewertungsanfrage_sent", created_at: "2026-12-12T10:00:00Z" },
    ],
  }, jetzt);
  assertEquals([...nurMail.pausiert], ["p"]);
  const aktiv = bewertungsSperren({
    gesendet: [], pending: [], einsaetze: [],
    ereignisse: [
      { lead_id: "p", ...pause },
      { lead_id: "p", event_type: "patient_data_saved", created_at: "2026-12-12T10:00:00Z" },
    ],
  }, jetzt);
  assertEquals([...aktiv.pausiert], []);
});

// ─── Kunden in Betreuung ─────────────────────────────────────────────────────

const kunde: BewertungsLead = { ...basis, status: "folge_einsatz", created_at: "2026-10-01T09:00:00.000Z" };
const imEinsatz: KundenInfo = { abgemeldet: false, schonGesendet: false, pausiert: false, laufend: true, ersteAnreise: "2026-11-20" };
const am23 = new Date("2026-12-23T10:00:00.000Z");

Deno.test("Kunde: laufende Betreuung seit mehr als 14 Tagen darf die Mail bekommen", () => {
  assertEquals(kundenBewertungGrund(kunde, imEinsatz, am23), null);
});

Deno.test("Kunde: erste Anreise vor weniger als 14 Tagen ist zu früh", () => {
  assertEquals(kundenBewertungGrund(kunde, { ...imEinsatz, ersteAnreise: "2026-12-15" }, am23), "unter_14_tagen");
  assertEquals(kundenBewertungGrund(kunde, { ...imEinsatz, ersteAnreise: "2026-12-09" }, am23), null);
});

Deno.test("Kunde: Sperren in der Reihenfolge abgemeldet, Vermittler, nicht interessiert, schon gesendet, Pause, keine Betreuung", () => {
  assertEquals(kundenBewertungGrund({ ...kunde, token: null }, imEinsatz, am23), "kein_kontakt");
  assertEquals(kundenBewertungGrund(kunde, { ...imEinsatz, abgemeldet: true, schonGesendet: true }, am23), "abgemeldet");
  assertEquals(kundenBewertungGrund({ ...kunde, vermittler: "pflegena" }, imEinsatz, am23), "vermittler");
  assertEquals(kundenBewertungGrund({ ...kunde, status: "nicht_interessiert" }, imEinsatz, am23), "nicht_interessiert");
  assertEquals(kundenBewertungGrund(kunde, { ...imEinsatz, schonGesendet: true }, am23), "schon_gesendet");
  assertEquals(kundenBewertungGrund(kunde, { ...imEinsatz, pausiert: true }, am23), "pausiert");
  assertEquals(kundenBewertungGrund(kunde, { ...imEinsatz, laufend: false }, am23), "keine_laufende_betreuung");
});

Deno.test("Einsatz: läuft nur gebucht mit Anreise bis heute und offener oder späterer Abreise", () => {
  const heute = "2026-12-23";
  assertEquals(kundenEinsatzStand([{ status: "gebucht", anreise: "2026-11-20", abreise: null }], heute),
    { laufend: true, ersteAnreise: "2026-11-20" });
  assertEquals(kundenEinsatzStand([{ status: "gebucht", anreise: "2026-11-20", abreise: "2026-12-22" }], heute).laufend, false);
  assertEquals(kundenEinsatzStand([{ status: "gebucht", anreise: "2026-12-28", abreise: null }], heute).laufend, false);
  assertEquals(kundenEinsatzStand([{ status: "geplant", anreise: "2026-11-01", abreise: null }], heute),
    { laufend: false, ersteAnreise: null });
  // Erste Anreise zählt über alle gebuchten und abgeschlossenen Einsätze.
  assertEquals(kundenEinsatzStand([
    { status: "abgeschlossen", anreise: "2026-09-01", abreise: "2026-10-30" },
    { status: "gebucht", anreise: "2026-10-30T00:00:00Z", abreise: null },
    { status: "storniert", anreise: "2026-08-01", abreise: null },
  ], heute), { laufend: true, ersteAnreise: "2026-09-01" });
});

Deno.test("Kunden-Mail: Betreff, Frage, Knöpfe auf dieselbe Feedback-Seite, eigene Fußzeile", () => {
  const t = getBewertungKundeTemplate(kunde, "https://kostenrechner.primundus.de");
  assertEquals(t.subject, "Sind Sie mit Ihrer 24-Stunden-Betreuung zufrieden?");
  assertStringIncludes(t.html, "Guten Tag Frau Kutz,");
  assertStringIncludes(t.html, "Sind Sie mit Ihrer Betreuung zufrieden?");
  assertStringIncludes(t.html, "/feedback?token=tok123&a=hilfreich");
  assertStringIncludes(t.html, "/feedback?token=tok123&a=teils");
  assertStringIncludes(t.html, "/feedback?token=tok123&a=nein");
  assertStringIncludes(t.html, "/abmelden?token=tok123");
  assertStringIncludes(t.html, "Ihre 24-Stunden-Betreuung bei Primundus gebucht haben.");
  assertStringIncludes(t.html, "Eine kurze Frage von Marta Kapcio");
  assertEquals(t.html.includes("Kalkulation"), false);
  assertStringIncludes(t.text, "Ja, zufrieden: https://kostenrechner.primundus.de/feedback?token=tok123&a=hilfreich");
});

Deno.test("Kunden-Mail: ohne Anrede oder ohne Nachname nur „Guten Tag“, nie der Vorname", () => {
  const ohneAnrede = getBewertungKundeTemplate({ ...kunde, anrede_text: null }, "https://x.de");
  assertStringIncludes(ohneAnrede.html, ">Guten Tag,</p>");
  const ohneNachname = getBewertungKundeTemplate({ ...kunde, anrede_text: "Herr", nachname: null }, "https://x.de");
  assertStringIncludes(ohneNachname.text, "Guten Tag,\n");
  assertEquals(ohneNachname.html.includes("Christina"), false);
});

Deno.test("Lead-Mail bleibt wie sie war (gemeinsamer Baukörper)", () => {
  const t = getBewertungsanfrageTemplate(basis, "https://kostenrechner.primundus.de");
  assertEquals(t.subject, "Wie fanden Sie unser Angebot?");
  assertStringIncludes(t.html, "Ja, das war hilfreich");
  assertStringIncludes(t.html, "weil Sie eine Kalkulation auf primundus.de angefordert haben.");
  assertEquals(t.html.includes("display:none;max-height:0"), false);
});
