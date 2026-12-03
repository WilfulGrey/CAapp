/*
 * Registry #175/#182: Facebook & Instagram im Morgen-Report.
 * Formular-Kontakte aus der Anzeige sind KEINE Anfragen („erst wenn er den Preis
 * anfordert", Martin 29.11.2026). Registry #182: Weg 1 (Formular → Kostenrechner)
 * + Weg 2 (Klick → Kostenrechner) = Anfragen aus Facebook/Instagram.
 */
import { assert, assertEquals } from "@std/assert";
import { erstesSpeichernImFenster, istFacebookQuelle, kanalVon, profileJeKanal, profileJeTag, socialLeadsJeTag, socialPlattform, summiereMetaKosten, metaKostenJeTag, zaehleFacebook } from "../queries.ts";
import type { ProfilEingang } from "../queries.ts";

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
      { id: "g", created_at: "2026-11-28T16:00:00Z", utm_source: "facebook", utm_medium: "paid_social", email: "K1@T-Online.de" }, // gestern, Weg 1 per Adresse (Kontakt vorher)
      { id: "x", created_at: "2026-11-28T15:30:00Z", utm_source: "facebook", utm_medium: "lead_mail", email: "h@web.de" }, // gestern, Weg 1 (Mail + verknüpft), Profil
      { id: "w", created_at: "2026-11-28T08:00:00Z", utm_source: "facebook", utm_medium: "paid_social", email: "olga@web.de" }, // gestern, Weg 2: Kontakt kam erst danach
      { id: "c", created_at: "2026-11-28T11:00:00Z", utm_source: "google", email: "c@web.de" },            // keine FB-Quelle
      { id: "d", created_at: "2026-11-28T12:00:00Z", utm_source: "facebook", email: "test@meta.com" },     // Test-Adresse
      { id: "e", created_at: "2026-11-28T12:00:00Z", utm_source: "facebook", email: "e@web.de", ist_test: true },
      { id: "f", created_at: "2026-11-20T12:00:00Z", utm_source: "facebook", email: "f@web.de" },          // vor dem Fenster
    ],
    // Profile am Tag des Ausfüllens (Registry #183): a und x gestern; b füllt erst nach dem Fenster aus;
    // f (Anfrage vor dem Fenster, Weg 2) füllt gestern aus ⇒ Profil zählt, Anfrage nicht.
    profilZeiten: new Map([["a", "2026-11-28T10:30:00Z"], ["x", "2026-11-28T16:00:00Z"], ["b", "2026-11-29T09:00:00Z"], ["f", "2026-11-28T09:00:00Z"]]),
    kontakte: [
      { created_time: "2026-11-28T09:00:00Z", name: "Kontakt Eins", email: "k1@t-online.de" },              // gestern, Preis per Adresse (g danach)
      { created_time: "2026-11-27T20:00:00Z", name: "Kontakt Zwei", email: "K2@gmail.com" },           // Periode, Preis per Mail-Treffer
      { created_time: "2026-11-28T15:00:00Z", name: "Hans", email: "h@web.de", lead_id: "x" },            // gestern, verknüpft
      { created_time: "2026-11-28T10:00:00Z", name: "Olga", email: "olga@web.de" },                      // gestern, Anfrage lag VOR dem Kontakt
      { created_time: "2026-11-20T10:00:00Z", name: "Alt", email: "alt@web.de" },                        // vor dem Fenster: zählt nicht als Kontakt
      { created_time: "2026-11-28T06:40:00Z", name: "<test lead: dummy>", email: "test@meta.com", status: "Test" },
    ],
    leadMails: new Map([
      ["k2@gmail.com", ["2026-11-28T07:30:00Z"]],
      ["olga@web.de", ["2026-11-28T08:00:00Z"]],
      ["k1@t-online.de", ["2026-11-28T16:00:00Z"]],
      ["h@web.de", ["2026-11-28T15:30:00Z"]],
    ]),
    von: VON, gesternVon: GESTERN, bis: BIS,
  });
  assertEquals(r.gestern, { leads: 4, mitProfil: 3, kontakte: 3, kontakteMitPreis: 2, weg1Anfragen: 3, weg1Profile: 2, weg2Anfragen: 1, weg2Profile: 1 });
  assertEquals(r.periode, { leads: 5, mitProfil: 3, kontakte: 4, kontakteMitPreis: 3, weg1Anfragen: 3, weg1Profile: 2, weg2Anfragen: 2, weg2Profile: 1 });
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

Deno.test("metaKostenJeTag (#185): jeder angefragte Tag genau einmal, Tage ohne Meta-Zeile mit 0, fremde Tage fallen weg", () => {
  const r = metaKostenJeTag([
    { spend: "36.04", date_start: "2026-12-01" },
    { spend: "abc", date_start: "2026-11-30" },
    { spend: "5.5", date_start: "2026-11-20" },
  ], ["2026-11-29", "2026-11-30", "2026-12-01"]);
  assertEquals(r, [
    { tag: "2026-11-29", kosten: 0 },
    { tag: "2026-11-30", kosten: 0 },
    { tag: "2026-12-01", kosten: 36.04 },
  ]);
});

/* Registry #183 (Martin 03.12.2026): Ein Lead fragte am 01.12. um 22:22 an und füllte das Profil am 02.12. um
   17:25 aus. Bis dahin zählte das Profil am Tag der Anfrage — der Bericht für den 01.12. war da schon verschickt,
   der für den 02.12. zählte nur Anfragen vom 02.12. Das Profil stand in keinem Bericht. */
const VON_0212 = "2026-12-01T23:00:00.000Z";
const spaet: ProfilEingang = {
  leadId: "spaet", zeit: "2026-12-02T16:25:41Z",
  lead: { id: "spaet", created_at: "2026-12-01T21:22:53Z", source: "website:ort-bayern-kopf", email: "spaet@web.de" },
};

Deno.test("erstesSpeichernImFenster: frühestes Speichern je Lead, wer schon vorher gespeichert hat, zählt nicht neu", () => {
  const m = erstesSpeichernImFenster([
    { lead_id: "spaet", created_at: "2026-12-02T16:25:41Z" },
    { lead_id: "spaet", created_at: "2026-12-02T16:40:00Z" },   // nochmal gespeichert = bearbeitet
    { lead_id: "alt", created_at: "2026-12-02T09:00:00Z" },    // hatte schon am 30.11. gespeichert
    { lead_id: "neu", created_at: "2026-12-02T12:00:00Z" },
    { lead_id: "neu", created_at: "2026-12-02T08:00:00Z" },
  ], new Set(["alt"]));
  assertEquals([...m.entries()].sort(), [["neu", "2026-12-02T08:00:00Z"], ["spaet", "2026-12-02T16:25:41Z"]]);
});

Deno.test("Profile je Kanal und je Tag: Kanal von der Anfrage, Tag des Ausfüllens (später Lead ⇒ 02.12., ohne Werbung)", () => {
  const eingaenge: ProfilEingang[] = [
    spaet,
    { leadId: "g", zeit: "2026-12-02T08:00:00Z", lead: { id: "g", created_at: "2026-11-30T08:00:00Z", gclid: "abc" } },
    { leadId: "f", zeit: "2026-12-01T22:59:00Z", lead: { id: "f", created_at: "2026-12-01T20:00:00Z", utm_source: "facebook", gclid: "abc" } },
    { leadId: "p", zeit: "2026-12-02T10:00:00Z", lead: { id: "p", created_at: "2026-12-02T09:00:00Z", source: "portal:pflegehilfe.org" } },
  ];
  assertEquals(profileJeKanal(eingaenge), { google: 1, facebook: 1, ohne: 1, eingekauft: 1 });
  const tage = profileJeTag(eingaenge, [{ label: "01.12.", iso: "2026-12-01" }, { label: "02.12.", iso: "2026-12-02" }]);
  // 22:59 UTC am 01.12. = 23:59 Berlin ⇒ 01.12.; später Lead 16:25 UTC am 02.12. ⇒ 02.12.
  assertEquals(tage, [
    { label: "01.12.", iso: "2026-12-01", gesamt: 1, google: 0, facebook: 1, ohne: 0, eingekauft: 0 },
    { label: "02.12.", iso: "2026-12-02", gesamt: 3, google: 1, facebook: 0, ohne: 1, eingekauft: 1 },
  ]);
  assert(VON_0212 < spaet.zeit && spaet.lead.created_at < VON_0212, "Anfrage vor dem Tag, Profil im Tag");
});

/* Registry #183 (Martin 03.12.2026): „Verlauf von Leads, die über Social Media reinkommen“. */
Deno.test("socialLeadsJeTag: jede Person einmal am Tag des ersten Auftretens, Stufe bis heute", () => {
  const tage = [{ label: "01.12.", iso: "2026-12-01" }, { label: "02.12.", iso: "2026-12-02" }];
  const r = socialLeadsJeTag({
    kontakte: [
      { created_time: "2026-12-01T08:00:00Z", name: "Kontakt A", email: "a@web.de", platform: "ig" },               // 01.12., später Kostenrechner + Profil (per Adresse)
      { created_time: "2026-12-01T09:00:00Z", name: "Kontakt B", email: "b@web.de", lead_id: "lb", platform: "fb" }, // 01.12., verknüpft, Kostenrechner am 02.12.
      { created_time: "2026-12-01T10:00:00Z", name: "Kontakt C", email: "c@web.de", platform: "fb" },               // 01.12., nur Formular
      { created_time: "2026-12-01T11:00:00Z", name: "Kontakt E", email: "e1@web.de", phone: "+49 170 1234567" }, // 01.12., Kostenrechner mit anderer Adresse, gleiche Nummer
      { created_time: "2026-12-02T10:00:00Z", name: "Kontakt C", email: "C@web.de" },               // dieselbe Person nochmal: zählt nicht neu
      { created_time: "2026-12-02T07:00:00Z", name: "<test lead: dummy>", email: "test@meta.com", status: "Test" },
    ],
    leads: [
      { id: "la", created_at: "2026-12-01T12:00:00Z", utm_source: "facebook", utm_medium: "lead_form", email: "A@web.de" },
      { id: "lb", created_at: "2026-12-02T09:00:00Z", utm_source: "facebook", email: "anders@web.de" },
      { id: "ld", created_at: "2026-12-02T15:00:00Z", utm_source: "facebook", utm_medium: "paid_social", email: "d@web.de" },  // Weg 2: Klick, ohne Formular ⇒ nicht zuzuordnen
      { id: "le", created_at: "2026-12-01T11:05:00Z", utm_source: "facebook", utm_medium: "paid_social", email: "e2@gmx.de", telefon: "01701234567" }, // = Kontakt E
      { id: "lg", created_at: "2026-12-02T15:00:00Z", utm_source: "google", email: "g@web.de" },     // kein Social
      { id: "lt", created_at: "2026-12-02T15:00:00Z", utm_source: "facebook", email: "t@web.de", ist_test: true },
    ],
    profilLeadIds: new Set(["la", "lg"]),
    tage,
  });
  assertEquals(r, [
    // A ig (Profil), B fb, C fb, E ohne Plattform im Formular ⇒ aus der Anfrage (facebook + paid_social) nicht zuzuordnen
    { label: "01.12.", iso: "2026-12-01", gesamt: 4, kontakt: 1, rechner: 2, profil: 1, facebook: 2, instagram: 1, unbekannt: 1, profilFacebook: 0, profilInstagram: 1 },
    { label: "02.12.", iso: "2026-12-02", gesamt: 1, kontakt: 0, rechner: 1, profil: 0, facebook: 0, instagram: 0, unbekannt: 1, profilFacebook: 0, profilInstagram: 0 },
  ]);
});

Deno.test("socialPlattform: Formular zuerst, dann utm_source; Anzeigen-Klick mit utm_source=facebook ist nicht zuzuordnen", () => {
  assertEquals(socialPlattform({ platform: "ig", utm_source: "facebook" }), "instagram");
  assertEquals(socialPlattform({ platform: "fb" }), "facebook");
  assertEquals(socialPlattform({ utm_source: "Instagram" }), "instagram");
  assertEquals(socialPlattform({ utm_source: "ig", utm_medium: "paid_social" }), "instagram");
  assertEquals(socialPlattform({ utm_source: "fb", utm_medium: "paid_social" }), "facebook");
  assertEquals(socialPlattform({ utm_source: "facebook", utm_medium: "social" }), "facebook");      // Link auf der Facebook-Seite
  assertEquals(socialPlattform({ utm_source: "facebook", utm_medium: "paid_social" }), "unbekannt");
  assertEquals(socialPlattform({ utm_source: "facebook", utm_medium: "lead_form" }), "unbekannt");  // Danke-Seite ohne gefundenes Formular
});
