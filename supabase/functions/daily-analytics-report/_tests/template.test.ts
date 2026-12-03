/*
 * Primundus Daily, Aufbau seit Registry #182 (Martin 02.12.2026):
 * oben alle Kanäle, darunter Google und Facebook/Instagram gleichwertig mit
 * Kosten, Anfragen, € je Anfrage, Profilen, € je Profil; die Summen gehen auf;
 * danach der Weg je Kanal; Verlauf 14 Tage.
 * Zahlen der Prüfung vom 01.12.2026: 6 = 1 Google + 3 Facebook/IG + 2 ohne Werbung,
 * 4 Profile = 1 + 2 + 1; 7 Tage 56 = 29 + 11 + 16; Google 616,03 € (21,24 € je Anfrage, 51,34 € je Profil).
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { buildReportEmail, FARBE, mitWochentag } from "../template.ts";
import type { BesucherKohorte, DailyStats, LeadKohorte, PeriodStats, ProfilKohorte, SocialTag } from "../queries.ts";

const tag = (over: Partial<DailyStats> = {}): DailyStats => ({
  visitors: 312, wizardStarted: 10, wizardCompleted: 6, wizardCompletedIncludingTests: 6,
  leadsEigene: 6, leadsEingekauft: 0, profileEigene: 4, profileEingekauft: 0,
  kostenEingekauft: 0, portaleOhnePreis: [],
  patientDataSaved: 4, googleLeads: 1, googleProfile: 1, facebookLeads: 3, facebookProfile: 2, ohneLeads: 2, ohneProfile: 1,
  caregiverInvited: 0, interestShown: 0, applicationReceived: 0,
  bookings: 0, deviceMobile: 40, deviceDesktop: 8, deviceTablet: 2,
  sourceDirect: 10, sourceReferral: 40, funnelStepViewed: {}, wizardOpenedBySource: {},
  leadsBySource: { rechner: 6 }, besucherJeSeite: {}, ...over,
});
const stat = (avg: number) => ({ avg, top: avg, topDate: "28.11." });
const periode = (over: Partial<PeriodStats["sums"]> = {}): PeriodStats => ({
  sums: {
    wizardCompleted: 56, leadsEigene: 56, leadsEingekauft: 0, patientDataSaved: 26, profileEigene: 26, profileEingekauft: 0,
    kostenEingekauft: 0, googleLeads: 29, googleProfile: 12, facebookLeads: 11, facebookProfile: 5, ohneLeads: 16, ohneProfile: 9, ...over,
  },
  tage: 7,
  visitors: stat(215), wizardStarted: stat(10), wizardCompleted: stat(8),
  patientDataSaved: stat(3.7), caregiverInvited: stat(0), interestShown: stat(0),
  applicationReceived: stat(0), bookings: stat(0),
  convLeadVisitor: 3.7, convProfilLead: 46, convInviteProfil: 0,
  convAppInvite: 0, convBookingApp: 0,
  leadsBySource: { rechner: 56 }, besucherJeSeite: {}, days: [],
});
const besucher: BesucherKohorte[] = [
  { label: "30.11.", iso: "2026-11-30", besucher: 200, ausAds: 60 },
  { label: "01.12.", iso: "2026-12-01", besucher: 311, ausAds: 80 },
];
const kohorten: LeadKohorte[] = [
  { label: "30.11.", iso: "2026-11-30", leads: 10, mitProfil: 4, google: 2, facebook: 5, ohne: 3, eingekauft: 0 },
  { label: "01.12.", iso: "2026-12-01", leads: 6, mitProfil: 4, google: 1, facebook: 3, ohne: 2, eingekauft: 0 },
];
const bauen = (opts: Partial<Parameters<typeof buildReportEmail>[0]> = {}) => buildReportEmail({
  yesterday: tag(), period: periode(), yesterdayLabel: "01.12.2026", periodLabel: "letzte 7 Tage",
  totalLeads: 900, bookedCustomers: 74, totalBookings: 137, siteUrl: "https://kostenrechner.primundus.de",
  adsSpend: { yesterday: 84.68, period: 616.03, periodDays: 7, clicksYesterday: 57, clicksPeriod: 410 },
  metaSpend: { yesterday: 36.04, period: 210.5, periodDays: 7 },
  besucherKohorten: besucher, leadKohorten: kohorten,
  buchungHealth: { offen: 0, rows: [] },
  facebook: {
    gestern: { leads: 3, mitProfil: 2, kontakte: 4, kontakteMitPreis: 3, weg1Anfragen: 3, weg1Profile: 2, weg2Anfragen: 0, weg2Profile: 0 },
    periode: { leads: 11, mitProfil: 5, kontakte: 14, kontakteMitPreis: 8, weg1Anfragen: 8, weg1Profile: 4, weg2Anfragen: 3, weg2Profile: 1 },
  },
  ...opts,
});
const karteVon = (html: string, titel: string) => {
  const i = html.indexOf(titel);
  assert(i > 0, `Karte ${titel} fehlt`);
  return html.slice(i, html.indexOf("</table>\n  </td></tr>", i));
};

Deno.test("Summen gehen auf: Alle Kanäle = Google + Facebook/IG + ohne Werbung (Anfragen und Profile)", () => {
  const { html, text } = bauen();
  assertStringIncludes(html, "1 + 3 + 2 = 6 Anfragen, 1 + 2 + 1 = 4 Profile");
  assertStringIncludes(text, "Summe: 1 + 3 + 2 = 6 Anfragen, 1 + 2 + 1 = 4 Profile");
  assert(!html.includes("Achtung: Die Kanäle ergeben"));
});

Deno.test("Summen gehen nicht auf ⇒ sichtbarer Hinweis statt stiller Abweichung", () => {
  const { html, text } = bauen({ yesterday: tag({ ohneLeads: 1 }) });
  assertStringIncludes(html, "Achtung: Die Kanäle ergeben 5 Anfragen");
  assertStringIncludes(text, "geht nicht auf");
});

Deno.test("Google-Karte: Kosten nur durch Anfragen und Profile aus Google (Registry #179), 7 Tage aus der Prüfung", () => {
  const k = karteVon(bauen().html, "Google-Anzeigen</td>");
  assertStringIncludes(k, "84,68&nbsp;€");
  assertStringIncludes(k, "7&nbsp;T: 616,03&nbsp;€");
  assertStringIncludes(k, ">84,68<");          // €/Anfrage gestern (1 Anfrage)
  assertStringIncludes(k, "7&nbsp;T: 21,24");   // 616,03 / 29
  assertStringIncludes(k, "7&nbsp;T: 51,34");   // 616,03 / 12
});

Deno.test("Facebook-Karte: Meta-Kosten je Anfrage und je Profil aus Facebook/Instagram", () => {
  const k = karteVon(bauen().html, "Facebook &amp; Instagram</td>");
  assertStringIncludes(k, "36,04&nbsp;€");
  assertStringIncludes(k, ">12,01<");   // 36,04 / 3
  assertStringIncludes(k, ">18,02<");   // 36,04 / 2
  assertStringIncludes(k, "7&nbsp;T: 19,14"); // 210,50 / 11
});

Deno.test("Alle Kanäle: Werbung gesamt, € je Anfrage und je Profil nur durch Anfragen aus Werbung", () => {
  const k = karteVon(bauen().html, "Alle Kanäle</td>");
  assertStringIncludes(k, "120,72&nbsp;€");   // 84,68 + 36,04
  assertStringIncludes(k, ">30,18<");         // 120,72 / 4 Anfragen aus Werbung
  assertStringIncludes(k, ">40,24<");         // 120,72 / 3 Profile aus Werbung
  assertStringIncludes(k, "aus Werbung: 4");
  assertStringIncludes(k, "Google 1");
  assertStringIncludes(k, "Facebook/Instagram 3");
  assertStringIncludes(k, "ohne Werbung 2");
});

Deno.test("Meta-Kosten nicht lesbar ⇒ sichtbar in der Karte, keine stille 0, kein Wert je Anfrage über alles", () => {
  const { html, text } = bauen({ metaSpend: { yesterday: 0, period: 0, periodDays: 7, error: "Meta antwortet 400: Token abgelaufen" } });
  assertStringIncludes(karteVon(html, "Facebook &amp; Instagram</td>"), "Meta-Kosten nicht lesbar: Meta antwortet 400");
  assertStringIncludes(karteVon(html, "Alle Kanäle</td>"), "ohne Meta (nicht lesbar)");
  assert(!karteVon(html, "Alle Kanäle</td>").includes(">30,18<"));
  assertStringIncludes(text, "nicht lesbar (Meta antwortet 400");
});

Deno.test("Eingekaufte Leads: Karte nur, wenn es welche gibt; Preise und fehlender Preis stehen dabei", () => {
  assert(!bauen().html.includes("Eingekaufte Leads (Portale)"));
  const { html } = bauen({
    yesterday: tag({ wizardCompleted: 8, leadsEingekauft: 2, profileEingekauft: 1, patientDataSaved: 5, kostenEingekauft: 74, portaleOhnePreis: ["pflegebund.eu"] }),
  });
  assertStringIncludes(html, "Eingekaufte Leads (Portale)");
  assertStringIncludes(html, "1 + 3 + 2 + 2 = 8 Anfragen, 1 + 2 + 1 + 1 = 5 Profile");
  assertStringIncludes(html, "Ohne hinterlegten Preis");
  assertStringIncludes(html, "pflegebund.eu");
});

/** Farben der Segmente EINES Balkens, oben nach unten, wie sie im HTML stehen. */
function segmente(html: string, karte: string, tagLabel: string): string[] {
  const block = html.slice(html.indexOf(karte), html.indexOf("</table>\n  </td></tr>", html.indexOf(karte)));
  const zelle = block.split('<td align="center"').find((z) => z.includes(`>${tagLabel}</p>`));
  assert(zelle, `Balken ${tagLabel} in ${karte} nicht gefunden`);
  return [...zelle!.slice(0, zelle!.indexOf("</td>")).matchAll(/<div style="height:\d+px;background:(#[0-9A-Fa-f]{3,6})/g)].map((m) => m[1].toUpperCase());
}

Deno.test("Anfragen je Tag: nach Kanal eingefärbt, Google unten (Balken füllt sich von unten)", () => {
  const farben = segmente(bauen().html, "Anfragen je Tag", "30.11");
  assertEquals(farben, [FARBE.ohne, FARBE.facebook, FARBE.google].map((f) => f.toUpperCase()));
});

Deno.test("Besucher je Tag: Anteil über Google-Anzeigen steht unten", () => {
  const farben = segmente(bauen().html, "Besucher je Tag", "30.11");
  assertEquals(farben, [FARBE.balkenLeise, FARBE.google].map((f) => f.toUpperCase()));
});

Deno.test("Besucher im Kopf = Besucher im Diagramm (Prüfung 01.12.: 312 gegen 311)", () => {
  const { html } = bauen();
  assertStringIncludes(html, "311 Besucher");
  assert(!html.includes("312 Besucher"));
});

Deno.test("Kopf, Betreff und Begriffe: Wochentag, Anfragen statt Leads", () => {
  assertEquals(mitWochentag("01.12.2026"), "Di, 01.12.2026");
  const { subject, html } = bauen();
  assertStringIncludes(subject, "Primundus Daily — 01.12.2026 · 6 Anfragen · 4 Profile");
  assertStringIncludes(html, "Di, 01.12.2026");
  assertStringIncludes(html, "Buchungs-Check: 0 offen.");
  assert(!html.includes("neue Leads"));
});

Deno.test("Facebook-Weg: Kontakt → Kostenrechner → Profil, Weg 1 + Weg 2 = Anfragen oben; Fehler sichtbar", () => {
  const { html, text } = bauen();
  const k = karteVon(html, "Facebook &amp; Instagram: vom Kontakt zum Profil");
  assertStringIncludes(k, "Weg 1: Formular in der Anzeige");
  assertStringIncludes(k, "Weg 2: Klick auf Anzeige oder Beitrag");
  assertStringIncludes(k, "gestern 3 + 0 = 3, 7 Tage 8 + 3 = 11");
  assertStringIncludes(text, "→ Kostenrechner ausgefüllt   3 / 8");
  const leer = { leads: 0, mitProfil: 0, kontakte: 0, kontakteMitPreis: 0, weg1Anfragen: 0, weg1Profile: 0, weg2Anfragen: 0, weg2Profile: 0 };
  const f = bauen({ facebook: { gestern: leer, periode: leer, error: "fb_leads: kaputt" } });
  assertStringIncludes(f.html, "Zahlen nicht lesbar: fb_leads: kaputt");
});

Deno.test("Google-Weg: Klicks → Kostenrechner → Profil", () => {
  const k = karteVon(bauen().html, "Google-Anzeigen: vom Klick zum Profil");
  assertStringIncludes(k, "Klicks auf Anzeigen");
  assertStringIncludes(k, ">57 <span");
});

Deno.test("Besucher, die eine Anfrage stellen: Balkenhöhe folgt der Quote", () => {
  const tage = (q: Array<[string, number, number]>) => q.map(([label, anfragen, bes]) => ({ label, stats: tag({ wizardCompleted: anfragen, visitors: bes }) }));
  const p = { ...periode(), days: tage([["01.12.2026", 6, 300], ["30.11.2026", 3, 100]]) };
  const { html } = bauen({ period: p, prevPeriod: { ...periode(), days: [] }, besucherKohorten: [] });
  const block = html.slice(html.indexOf("Besucher, die eine Anfrage stellen"));
  const hoehen = [...block.matchAll(/<div style="height:(\d+)px;background:#/g)].slice(0, 2).map((m) => Number(m[1]));
  // 30.11.: 3 % (höchster Wert) ⇒ volle Höhe 84 px; 01.12.: 2 % ⇒ 56 px
  assertEquals(hoehen, [84, 56]);
});


/* Registry #183 (Martin 03.12.2026): „wie viele Patientenprofile täglich reinkommen … in einem Balken“. */
const profilTage: ProfilKohorte[] = [
  { label: "01.12.", iso: "2026-12-01", gesamt: 3, google: 1, facebook: 2, ohne: 0, eingekauft: 0 },
  { label: "02.12.", iso: "2026-12-02", gesamt: 1, google: 0, facebook: 0, ohne: 1, eingekauft: 0 },
];

Deno.test("Profile je Tag: Diagramm nach Kanal, Google unten, Summen und Zählregel im Fußtext und in der Textfassung", () => {
  const { html, text } = bauen({ profilKohorten: profilTage, yesterdayLabel: "02.12.2026" });
  const i = html.indexOf("Patientenprofile je Tag");
  assert(i > 0, "Diagramm fehlt");
  assert(i > html.indexOf("Anfragen je Tag") && i < html.indexOf("Besucher je Tag"), "steht zwischen Anfragen und Besuchern");
  const k = html.slice(i, html.indexOf("</table>\n  </td></tr>", i));
  assertStringIncludes(k, "4 Profile in 2 Tagen: 1 über Google, 2 über Facebook/Instagram, 1 ohne Werbung.");
  assertStringIncludes(k, "Ein Profil zählt am Tag, an dem es ausgefüllt wurde, auch wenn die Anfrage älter ist.");
  // Balken 01.12.: Google unten, darüber Facebook (oben zuerst gezeichnet)
  const balken = k.slice(k.indexOf(`valign="bottom"`));
  assert(balken.indexOf(FARBE.facebook) < balken.indexOf(FARBE.google), "Facebook über Google");
  assertStringIncludes(text, "PATIENTENPROFILE JE TAG, am Tag des Ausfüllens (Google / Facebook / ohne Werbung = gesamt)");
  assertStringIncludes(text, "  02.12.  0 / 0 / 1 = 1");
});

Deno.test("Profile je Tag nicht lesbar ⇒ sichtbar im Diagramm und in der Textfassung", () => {
  const { html, text } = bauen({ profilKohorten: { error: "lead_events: timeout" } });
  assertStringIncludes(html, "Nicht lesbar: lead_events: timeout");
  assertStringIncludes(text, "PATIENTENPROFILE JE TAG: nicht lesbar: lead_events: timeout");
});

Deno.test("Profile-Kachel: Schnitt statt Quote (Profile zählen am Tag des Ausfüllens), Zählregel im Fußtext", () => {
  const { html } = bauen();
  const k = karteVon(html, "Alle Kanäle</td>");
  assertStringIncludes(k, "Ø 3,7");
  assert(!k.includes("&nbsp;% &middot; Ø"), "keine Quote Profile ÷ Anfragen mehr");
  assertStringIncludes(html, "Profil = Patientenprofil, gezählt am Tag, an dem es ausgefüllt wurde, auch wenn die Anfrage älter ist.");
  assertStringIncludes(html, "Profile am Tag des Ausfüllens. Ein Kontakt ohne Kostenrechner");
});

Deno.test("Einzahl bei genau 1: Betreff, Summenzeile, Textfassung", () => {
  const { subject, html, text } = bauen({ yesterday: tag({ wizardCompleted: 1, leadsEigene: 1, googleLeads: 1, facebookLeads: 0, ohneLeads: 0,
    patientDataSaved: 1, profileEigene: 1, googleProfile: 0, facebookProfile: 0, ohneProfile: 1 }) });
  assertStringIncludes(subject, "· 1 Anfrage · 1 Profil ·");
  assertStringIncludes(html, "1 + 0 + 0 = 1 Anfrage, 0 + 0 + 1 = 1 Profil.");
  assertStringIncludes(text, "Alle Kanäle: 1 Anfrage (Ø");
  assertStringIncludes(text, "Summe: 1 + 0 + 0 = 1 Anfrage, 0 + 0 + 1 = 1 Profil");
});

Deno.test("Leads über Facebook & Instagram je Tag: geteilt nach Plattform, Facebook unten, Summen im Fußtext, Textfassung, Fehler sichtbar", () => {
  const leer = { profilFacebook: 0, profilInstagram: 0 };
  const social: SocialTag[] = [
    { label: "01.12.", iso: "2026-12-01", gesamt: 3, kontakt: 1, rechner: 1, profil: 1, facebook: 1, instagram: 1, unbekannt: 1, ...leer, profilInstagram: 1 },
    { label: "02.12.", iso: "2026-12-02", gesamt: 2, kontakt: 2, rechner: 0, profil: 0, facebook: 2, instagram: 0, unbekannt: 0, ...leer },
  ];
  const { html, text } = bauen({ socialLeads: social, profilKohorten: profilTage });
  const i = html.indexOf("Leads über Facebook &amp; Instagram je Tag");
  assert(i > html.indexOf("Patientenprofile je Tag") && i < html.indexOf("Besucher je Tag"), "steht nach den Profilen");
  const k = html.slice(i, html.indexOf("</table>\n  </td></tr>", i));
  assertStringIncludes(k, "5 Leads in 2 Tagen: 3 Facebook, 1 Instagram, 1 nicht zuzuordnen.");
  assertStringIncludes(k, "Bis zum Kostenrechner kamen 2, bis zum Patientenprofil 1 (Facebook 0, Instagram 1).");
  assertStringIncludes(k, "Meta kennzeichnet diese Links für Facebook und Instagram gleich.");
  const balken = k.slice(k.indexOf(`valign="bottom"`));
  assert(balken.indexOf(FARBE.facebook) < balken.indexOf("#4267B2"), "Facebook (blau) unten, Instagram darüber");
  assertStringIncludes(text, "  01.12.  1 / 1 / 1 = 3; Profil 1");
  const ohneUnbekannt = bauen({ socialLeads: [social[1]] }).html;
  assert(!ohneUnbekannt.includes("nicht zuzuordnen"), "Legende und Satz nur, wenn es welche gibt");
  const fehler = bauen({ socialLeads: { error: "fb_leads: timeout" } });
  assertStringIncludes(fehler.html, "Nicht lesbar: fb_leads: timeout");
  assertStringIncludes(fehler.text, "LEADS ÜBER FACEBOOK & INSTAGRAM JE TAG: nicht lesbar: fb_leads: timeout");
});
