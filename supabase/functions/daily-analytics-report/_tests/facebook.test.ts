/*
 * Registry #175/#182: Facebook & Instagram im Morgen-Report.
 * Formular-Kontakte aus der Anzeige sind KEINE Anfragen („erst wenn er den Preis
 * anfordert", Martin 29.11.2026). Registry #182: Weg 1 (Formular → Kostenrechner)
 * + Weg 2 (Klick → Kostenrechner) = Anfragen aus Facebook/Instagram.
 */
import { assert, assertEquals } from "@std/assert";
import { istFacebookQuelle, kanalVon, summiereMetaKosten, zaehleFacebook } from "../queries.ts";

const VON = "2026-11-21T23:00:00.000Z";       // 22.11. 00:00 Berlin
const GESTERN = "2026-11-27T23:00:00.000Z";   // 28.11. 00:00 Berlin
const BIS = "2026-11-28T23:00:00.000Z";       // 29.11. 00:00 Berlin

Deno.test("istFacebookQuelle: facebook/instagram, Groß-/Kleinschreibung egal, sonst nicht", () => {
  for (const q of ["facebook", "Instagram", " FB ", "ig"]) assert(istFacebookQuelle(q), q);
  for (const q of ["google", "", null, undefined, "facebook-ads"]) assert(!istFacebookQuelle(q), String(q));
});

Deno.test("zaehleFacebook: Weg 1 (Formular vorher) und Weg 2 (Klick), Kontakte, Preis angefordert; Tests und Fremde raus", () => {
  const r = zaehleFacebook({
    leads: [
      { id: "a", created_at: "2026-11-28T10:09:00Z", utm_source: "facebook", utm_medium: "lead_form", email: "a@web.de" }, // gestern, Weg 1 (Danke-Seite), Profil
      { id: "b", created_at: "2026-11-25T20:12:00Z", utm_source: "Instagram", utm_medium: "paid_social", email: "b@web.de" }, // Periode, Weg 2
      { id: "g", created_at: "2026-11-28T16:00:00Z", utm_source: "facebook", utm_medium: "paid_social", email: "Udo@T-Online.de" }, // gestern, Weg 1 per Adresse (Kontakt vorher)
      { id: "x", created_at: "2026-11-28T15:30:00Z", utm_source: "facebook", utm_medium: "lead_mail", email: "h@web.de" }, // gestern, Weg 1 (Mail + verknüpft), Profil
      { id: "w", created_at: "2026-11-28T08:00:00Z", utm_source: "facebook", utm_medium: "paid_social", email: "olga@web.de" }, // gestern, Weg 2: Kontakt kam erst danach
      { id: "c", created_at: "2026-11-28T11:00:00Z", utm_source: "google", email: "c@web.de" },            // keine FB-Quelle
      { id: "d", created_at: "2026-11-28T12:00:00Z", utm_source: "facebook", email: "test@meta.com" },     // Test-Adresse
      { id: "e", created_at: "2026-11-28T12:00:00Z", utm_source: "facebook", email: "e@web.de", ist_test: true },
      { id: "f", created_at: "2026-11-20T12:00:00Z", utm_source: "facebook", email: "f@web.de" },          // vor dem Fenster
    ],
    profilLeadIds: new Set(["a", "x"]),
    kontakte: [
      { created_time: "2026-11-28T09:04:46Z", name: "Udo Weber", email: "udo@t-online.de" },              // gestern, Preis per Adresse (g danach)
      { created_time: "2026-11-27T20:16:30Z", name: "Rita Schmitz", email: "Rita@gmail.com" },           // Periode, Preis per Mail-Treffer
      { created_time: "2026-11-28T15:00:00Z", name: "Hans", email: "h@web.de", lead_id: "x" },            // gestern, verknüpft
      { created_time: "2026-11-28T10:00:00Z", name: "Olga", email: "olga@web.de" },                      // gestern, Anfrage lag VOR dem Kontakt
      { created_time: "2026-11-20T10:00:00Z", name: "Alt", email: "alt@web.de" },                        // vor dem Fenster: zählt nicht als Kontakt
      { created_time: "2026-11-28T06:40:00Z", name: "<test lead: dummy>", email: "test@meta.com", status: "Test" },
    ],
    leadMails: new Map([
      ["rita@gmail.com", ["2026-11-28T07:30:00Z"]],
      ["olga@web.de", ["2026-11-28T08:00:00Z"]],
      ["udo@t-online.de", ["2026-11-28T16:00:00Z"]],
      ["h@web.de", ["2026-11-28T15:30:00Z"]],
    ]),
    von: VON, gesternVon: GESTERN, bis: BIS,
  });
  assertEquals(r.gestern, { leads: 4, mitProfil: 2, kontakte: 3, kontakteMitPreis: 2, weg1Anfragen: 3, weg1Profile: 2, weg2Anfragen: 1, weg2Profile: 0 });
  assertEquals(r.periode, { leads: 5, mitProfil: 2, kontakte: 4, kontakteMitPreis: 3, weg1Anfragen: 3, weg1Profile: 2, weg2Anfragen: 2, weg2Profile: 0 });
  // Weg 1 + Weg 2 = Anfragen aus Facebook/Instagram
  for (const z of [r.gestern, r.periode]) {
    assertEquals(z.weg1Anfragen + z.weg2Anfragen, z.leads);
    assertEquals(z.weg1Profile + z.weg2Profile, z.mitProfil);
  }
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

Deno.test("summiereMetaKosten: Summe der Tage, gestern getrennt, ungültige Werte zählen nicht", () => {
  const r = summiereMetaKosten([
    { spend: "36.04", date_start: "2026-12-01" },
    { spend: "40.10", date_start: "2026-11-30" },
    { spend: "abc", date_start: "2026-11-29" },
    { spend: 10, date_start: "2026-11-28" },
  ], "2026-12-01");
  assertEquals(r.yesterday, 36.04);
  assertEquals(Math.round(r.period * 100) / 100, 86.14);
});
