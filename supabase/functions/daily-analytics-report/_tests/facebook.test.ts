/*
 * Registry #175 (Martin 29.11.2026): Facebook & Instagram im Morgen-Report.
 * Formular-Kontakte aus der Anzeige sind KEINE Leads („erst wenn er den Preis
 * anfordert") — sie stehen getrennt und nie in „Leads".
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { istFacebookQuelle, kanalVon, zaehleFacebook } from "../queries.ts";
import { buildReportEmail } from "../template.ts";
import type { DailyStats, PeriodStats } from "../queries.ts";

const VON = "2026-11-21T23:00:00.000Z";       // 22.11. 00:00 Berlin
const GESTERN = "2026-11-27T23:00:00.000Z";   // 28.11. 00:00 Berlin
const BIS = "2026-11-28T23:00:00.000Z";       // 29.11. 00:00 Berlin

Deno.test("istFacebookQuelle: facebook/instagram, Groß-/Kleinschreibung egal, sonst nicht", () => {
  for (const q of ["facebook", "Instagram", " FB ", "ig"]) assert(istFacebookQuelle(q), q);
  for (const q of ["google", "", null, undefined, "facebook-ads"]) assert(!istFacebookQuelle(q), String(q));
});

Deno.test("zaehleFacebook: Leads je Fenster, Profile, Kontakte, Preis angefordert; Tests und Fremde raus", () => {
  const r = zaehleFacebook({
    leads: [
      { id: "a", created_at: "2026-11-28T10:09:00Z", utm_source: "facebook", email: "a@web.de" },          // gestern, Profil
      { id: "b", created_at: "2026-11-25T20:12:00Z", utm_source: "Instagram", email: "b@web.de" },         // Periode
      { id: "c", created_at: "2026-11-28T11:00:00Z", utm_source: "google", email: "c@web.de" },            // keine FB-Quelle
      { id: "d", created_at: "2026-11-28T12:00:00Z", utm_source: "facebook", email: "test@meta.com" },     // Test-Adresse
      { id: "e", created_at: "2026-11-28T12:00:00Z", utm_source: "facebook", email: "e@web.de", ist_test: true },
      { id: "f", created_at: "2026-11-20T12:00:00Z", utm_source: "facebook", email: "f@web.de" },          // vor dem Fenster
    ],
    profilLeadIds: new Set(["a"]),
    kontakte: [
      { created_time: "2026-11-28T09:04:46Z", name: "Udo Weber", email: "udo@t-online.de" },              // gestern, ohne Preis
      { created_time: "2026-11-27T20:16:30Z", name: "Rita Schmitz", email: "Rita@gmail.com" },           // Periode, Preis per Mail-Treffer
      { created_time: "2026-11-28T15:00:00Z", name: "Hans", email: "h@web.de", lead_id: "x" },            // gestern, verknüpft
      { created_time: "2026-11-28T10:00:00Z", name: "Olga", email: "olga@web.de" },                      // gestern, Anfrage lag VOR dem Kontakt
      { created_time: "2026-11-28T06:40:00Z", name: "<test lead: dummy>", email: "test@meta.com", status: "Test" },
    ],
    leadMails: new Map([["rita@gmail.com", ["2026-11-28T07:30:00Z"]], ["olga@web.de", ["2026-11-20T10:00:00Z"]]]),
    von: VON, gesternVon: GESTERN, bis: BIS,
  });
  // Registry #179: Olgas Anfrage lag vor dem Formular-Kontakt ⇒ zählt nicht als „Preis angefordert“
  assertEquals(r.gestern, { leads: 1, mitProfil: 1, kontakte: 3, kontakteMitPreis: 1 });
  assertEquals(r.periode, { leads: 2, mitProfil: 1, kontakte: 4, kontakteMitPreis: 2 });
});

/* Registry #179: dieselbe Kanalregel wie die Leiter im Morgenbericht (kanal_von). */
Deno.test("kanalVon: Facebook vor Google, sonst ohne Werbung", () => {
  assertEquals(kanalVon({ utm_source: "facebook", gclid: "x" }), "facebook");
  assertEquals(kanalVon({ utm_source: "Instagram" }), "facebook");
  assertEquals(kanalVon({ gclid: "x" }), "google");
  assertEquals(kanalVon({ wbraid: "x" }), "google");
  assertEquals(kanalVon({ gbraid: "x", utm_source: "google" }), "google");
  assertEquals(kanalVon({ utm_source: "newsletter" }), "ohne");
  assertEquals(kanalVon({}), "ohne");
});

const tag = (): DailyStats => ({
  visitors: 50, wizardStarted: 10, wizardCompleted: 5, wizardCompletedIncludingTests: 5,
  leadsEigene: 5, leadsEingekauft: 0, profileEigene: 1, profileEingekauft: 0,
  kostenEingekauft: 0, portaleOhnePreis: [],
  patientDataSaved: 1, googleLeads: 0, googleProfile: 0, caregiverInvited: 0, interestShown: 0, applicationReceived: 0,
  bookings: 0, deviceMobile: 40, deviceDesktop: 8, deviceTablet: 2,
  sourceDirect: 10, sourceReferral: 40, funnelStepViewed: {}, wizardOpenedBySource: {},
  leadsBySource: { rechner: 5 }, besucherJeSeite: {},
});
const stat = (avg: number) => ({ avg, top: avg, topDate: "28.11." });
const periode = (): PeriodStats => ({
  sums: { wizardCompleted: 33, leadsEigene: 30, leadsEingekauft: 3, patientDataSaved: 12, profileEigene: 11, profileEingekauft: 1, kostenEingekauft: 111, googleLeads: 20, googleProfile: 7 },
  tage: 7,
  visitors: stat(60), wizardStarted: stat(10), wizardCompleted: stat(5),
  patientDataSaved: stat(1.7), caregiverInvited: stat(0), interestShown: stat(0),
  applicationReceived: stat(0), bookings: stat(0),
  convLeadVisitor: 8.4, convProfilLead: 32, convInviteProfil: 0,
  convAppInvite: 0, convBookingApp: 0,
  leadsBySource: { rechner: 30 }, besucherJeSeite: {}, days: [],
});
const bauen = (facebook?: Parameters<typeof buildReportEmail>[0]["facebook"]) => buildReportEmail({
  yesterday: tag(), period: periode(), yesterdayLabel: "28.11.2026", periodLabel: "letzte 7 Tage",
  totalLeads: 400, bookedCustomers: 10, totalBookings: 12, siteUrl: "https://kostenrechner.primundus.de", facebook,
});

Deno.test("Template: Abschnitt Facebook & Instagram mit gestern / 7 Tage, Formular-Kontakte als „noch kein Lead“", () => {
  const { html, text } = bauen({
    gestern: { leads: 1, mitProfil: 1, kontakte: 1, kontakteMitPreis: 0 },
    periode: { leads: 3, mitProfil: 1, kontakte: 2, kontakteMitPreis: 0 },
  });
  assertStringIncludes(html, "Facebook &amp; Instagram");
  assertStringIncludes(html, "Formular-Kontakte (noch kein Lead)");
  assertStringIncludes(html, "zählen erst als Lead, wenn der Preis im Kostenrechner angefordert wurde");
  // Abschnitt steht unter „Woher kamen die Leads“.
  assert(html.indexOf("Facebook &amp; Instagram") > html.indexOf("Woher kamen die Leads"));
  assertStringIncludes(text, "FACEBOOK & INSTAGRAM (gestern / letzte 7 Tage)");
  assert(/Leads über Facebook\/Instagram\s+1 \/\s+3/.test(text), text);
  assert(/Formular-Kontakte \(noch kein Lead\)\s+1 \/\s+2/.test(text), text);
  assert(/davon Preis angefordert\s+0 \/\s+0/.test(text), text);
});

Deno.test("Template: ohne Facebook-Daten kein Abschnitt, mit Fehler eine sichtbare Fehlerzeile", () => {
  assert(!bauen().text.includes("FACEBOOK & INSTAGRAM"));
  assert(!bauen().html.includes("Facebook &amp; Instagram"));
  const leer = { leads: 0, mitProfil: 0, kontakte: 0, kontakteMitPreis: 0 };
  const mitFehler = bauen({ gestern: leer, periode: leer, error: "fb_leads: kaputt" });
  assertStringIncludes(mitFehler.text, "Zahlen nicht lesbar: fb_leads: kaputt");
  assertStringIncludes(mitFehler.html, "Zahlen nicht lesbar: fb_leads: kaputt");
});
