// Rauchtests der neuen Kundenmails (Vorschau v2, Martin 26.09.2026) — jede Mail: Anrede,
// richtiger Knopf und Link, keine Platzhalter, Textfassung vorhanden, klein genug für Gmail.
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  absageFreigabe,
  absageMailAbbruch,
  absageNachBuchungMail,
  anreiseDatum,
  anreiseMail,
  anreiseZeit,
  angebotMail,
  type AngebotEingabe,
  type AngebotKraft,
  anreiseAusZeitraum,
  angebotsTag,
  eigenanteilAus,
  erinnerungMail,
  heimVergleich,
  type Kontext,
  kraftFakten,
  type KundenMail,
  KNOPF_WIEDER_OEFFNEN,
  nachfass2Mail,
  nachfass3Mail,
  neuePflegekraefteMail,
  PORTAL_ERKLAERUNG,
  NUDGE1_VORSCHAU,
  nudge1Betreff,
  nudge1Mail,
  nudge2Mail,
  portalLink,
  reservierungBeendetMail,
  sucheStandMail,
  UNVERBINDLICH_HAKEN,
  unverbindlichMail,
  VOR_PROFIL,
  wochentagBerlin,
} from "../kundenMails.ts";
import { RUECKMELDUNG_KNOEPFE } from "../kette.ts";
import { BESTPREIS_URL, MAIL_FARBEN, TELEFON_HREF, WHATSAPP_HREF } from "../mailBausteine.ts";
import { martaKarteHtml } from "../martaKarte.ts";

const PORTAL = "https://kundenportal.primundus.de";
const SITE = "https://kostenrechner.primundus.de";
const k = (token: string | null = "tok123"): Kontext => ({
  anrede: "Guten Tag Frau Müller",
  site: SITE,
  portal: (p) => portalLink(PORTAL, token, SITE, p),
  token,
  marta: "<p>Mit freundlichen Grüßen<br>Marta Kapcio</p>",
});
const kalk = {
  bruttopreis: 3050, eigenanteil: 1621.75,
  formularDaten: { betreuung_fuer: "ehepaar", pflegegrad: 4, mobilitaet: "rollstuhl", nachteinsaetze: "taeglich", deutschkenntnisse: "sehr-gut", geschlecht: "weiblich" },
};
const sichtbar = (html: string) => html.replace(/<div style="display:none[^>]*>[^<]*<\/div>/, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
/** Wie sichtbar, aber ohne die Lücke, die ein Tag vor Komma oder Punkt hinterlässt („830 ," → „830,"). */
const lesbar = (html: string) => sichtbar(html).replace(/ ([,.])/g, "$1").trim();

type Ausnahmen = { gedankenstrich?: boolean; inRuhe?: boolean; vorschauMax?: number };
function pruefe(name: string, m: KundenMail, knopf: string, link: string, o: Ausnahmen = {}) {
  assertStringIncludes(m.html, `>${knopf}</a>`, `${name}: Knopf`);
  grundregeln(name, m, link, o);
}

/** Was jede Kundenmail erfüllt, unabhängig von der Form des Knopfs. */
function grundregeln(name: string, m: KundenMail, link: string, o: Ausnahmen = {}) {
  assertStringIncludes(m.html, "Guten Tag Frau Müller,", `${name}: Anrede`);
  assertStringIncludes(m.text, "Guten Tag Frau Müller,", `${name}: Anrede Text`);
  assertStringIncludes(m.html, link, `${name}: Link`);
  assertStringIncludes(m.text, link, `${name}: Link im Text`);
  for (const f of [m.html, m.text, m.betreff, m.vorschau]) {
    assert(!/undefined|NaN|\[object Object\]/.test(f), `${name}: Platzhalter`);
  }
  const s = sichtbar(m.html);
  // „vervollständigen" ist seit dem Portal-Rückbau (02.10.2026) wieder Portal-Wortlaut („Pflegesituation vervollständigen").
  // Gedankenstrich nur dort erlaubt, wo Portal-Texte wörtlich stehen (Angebotsmail: Portal-FAQ, Martin 08.10.2026).
  // „in Ruhe" ebenso: nur in der Mail „Unverbindlich", die Schritt 3 des Portals zitiert („Sie wählen in Ruhe aus,
  // erst danach schließen Sie den Vertrag", EinstiegMinimal; Fassung 3 von Martin freigegeben am 10.12.2026).
  const verboten = ["Kostenrechner", "Betreuungskräfte", "4–7", ...(o.inRuhe ? [] : ["in Ruhe"]), "vorbereitet", "Hallo ", "Bewerbungen anfragen", ...(o.gedankenstrich ? [] : ["—"])];
  for (const wort of verboten) {
    assert(!s.includes(wort) && !m.text.includes(wort), `${name}: enthält „${wort}"`);
  }
  assert(m.html.length < 60_000, `${name}: ${m.html.length} Zeichen`);
  // Die Vorschauzeilen der fünf Mails vor dem Profil nennen Absender und Anlass und sind deshalb länger (bis 140).
  assert(m.vorschau.length > 20 && m.vorschau.length < (o.vorschauMax ?? 120), `${name}: Vorschautext (${m.vorschau.length} Zeichen)`);
  assertStringIncludes(m.html, m.vorschau.replace(/'/g, "&#39;").slice(0, 20));
}

Deno.test("Portal-Link: Token + Parameter, leere fallen weg, ohne Token die Website", () => {
  assertEquals(portalLink(PORTAL + "/", "a b", SITE, { goto: "anfragen", m: "eb", job: null }), `${PORTAL}/?token=a%20b&goto=anfragen&m=eb`);
  assertEquals(portalLink(PORTAL, null, SITE, { goto: "anfragen" }), SITE);
});

/* Kalkulation mit Zuschuss-Posten wie aus lib/calculation.ts (Ehepaar, Pflegegrad 4): 3.050 − 800 − 295 − 333 = 1.622 €. */
const kalkPosten = {
  ...kalk,
  "zuschüsse": { items: [
    { name: "pflegegeld", label: "Pflegegeld", betrag_monatlich: 800, betrag_jaehrlich: 9600, in_kalkulation: true },
    { name: "entlastungsbudget_neu", label: "Entlastungsbudget", betrag_monatlich: 294.92, betrag_jaehrlich: 3539, in_kalkulation: true },
    { name: "steuervorteil", label: "Steuervorteil", betrag_monatlich: 333.33, betrag_jaehrlich: 4000, in_kalkulation: true },
  ] },
};

/* Angebotsmail wie der Minimal-Einstieg des Portals (Registry #148, Martin 08.11.2026: „genauso wie im Portal“, Entwurf
   freigegeben mit „Ja, perfekt“). Standardfall eine Person mit Pflegegrad 3: 3.050 € − 599 − 295 − 333 = 1.823 €, im
   Pflegeheim 3.364 € → rund 1.541 € weniger. */
const kalkEine = {
  bruttopreis: 3050, eigenanteil: 1822.75,
  formularDaten: { betreuung_fuer: "1-person", pflegegrad: 3, mobilitaet: "rollator", nachteinsaetze: "gelegentlich", deutschkenntnisse: "kommunikativ", geschlecht: "weiblich" },
  "zuschüsse": { items: [
    { name: "pflegegeld", label: "Pflegegeld", betrag_monatlich: 599, betrag_jaehrlich: 7188, in_kalkulation: true },
    { name: "entlastungsbudget_neu", label: "Entlastungsbudget", betrag_monatlich: 294.92, betrag_jaehrlich: 3539, in_kalkulation: true },
    { name: "steuervorteil", label: "Steuervorteil", betrag_monatlich: 333.33, betrag_jaehrlich: 4000, in_kalkulation: true },
  ] },
};
const KRAEFTE: AngebotKraft[] = [
  { caregiverId: 11, vorname: "Maria", alter: 58, erfahrungJahre: 12, deutschWort: "Gut", cid: "kraft-0" },
  { caregiverId: 22, vorname: "Ewa", alter: null, erfahrungJahre: 1, deutschWort: null, cid: null },
];
const eingabe = (o: Partial<AngebotEingabe> = {}): AngebotEingabe =>
  ({ kalkulation: kalkEine, herkunft: null, portalBetreff: "X", resubmit: false, empfehlung: { sichtbar: 2, kraefte: KRAEFTE }, ...o });
const STERNE = { schnitt: "4,9", anzahl: 126 };
/** „Angebot & Pflegekräfte anzeigen" führt oben ins Portal (Registry #163, Martin 14.11.2026; bis dahin „Bewerbungen erhalten"
 *  ins Formular), „Alle Pflegekräfte anzeigen" zur Liste, „Ansehen" ins Profil. */
const KNOPF = `${PORTAL}/?token=tok123&m=eb`;
/** Der Knopftext, wie er im HTML steht (`&` maskiert) und in `lesbar` erscheint. */
const KNOPF_HTML = "Angebot &amp; Pflegekräfte anzeigen";
const ALLE = `${PORTAL}/?token=tok123&m=eb&goto=matches`;
const profil = (id: number) => `${PORTAL}/?token=tok123&cg=${id}&m=eb`;
const ERKLAERUNG = "Im Kundenportal sehen Sie Ihr Angebot und passende Pflegekräfte. Beschreiben Sie einmal kurz die Pflegesituation, das dauert etwa 2 Minuten. Danach können sich Pflegekräfte direkt bei Ihnen bewerben. Erste Rückmeldungen kommen häufig innerhalb von 60 Minuten.";
const zaehle = (html: string, teil: string) => html.split(teil).length - 1;

function inFolge(name: string, text: string, teile: string[]) {
  let ab = 0;
  for (const t of teile) {
    const i = text.indexOf(t, ab);
    assert(i >= 0, `${name}: „${t}" fehlt oder steht an falscher Stelle`);
    ab = i + t.length;
  }
}

/** Grundregeln plus der Knopf der Angebotsmail: zweizeilig, genau einmal, oben ins Portal. */
function pruefeAngebot(name: string, m: KundenMail) {
  grundregeln(name, m, KNOPF);
  assertEquals(zaehle(m.html, `href="${KNOPF}"`), 1, `${name}: genau ein Knopf ins Portal`);
  inFolge(`${name} Knopf`, m.html, [`href="${KNOPF}"`, `${KNOPF_HTML}&nbsp;&rarr;</span>`]);
  assertStringIncludes(m.text, `Angebot & Pflegekräfte anzeigen: ${KNOPF}`);
  // Registry #165 (Martin 14.11.2026): keine Zeile „100% kostenfrei & unverbindlich“ mehr unter dem Knopf.
  for (const t of [m.html, m.text]) assert(!/kostenfrei (&amp;|&) unverbindlich/.test(t), `${name}: Zeile unter dem Knopf`);
  // Der frühere Knopf und sein Sprung ins Formular sind weg.
  for (const alt of ["Bewerbungen erhalten", "goto=anfragen"]) {
    assert(!m.html.includes(alt) && !m.text.includes(alt), `${name}: enthält noch „${alt}"`);
  }
  // „Einladen" heißt in der Mail „Ansehen" (Martin 08.11.: „weil die das noch gar nicht verstehen, was Einladen bedeutet").
  for (const wort of ["Einladen", "einladen", "Eingeladen"]) {
    assert(!m.html.includes(wort) && !m.text.includes(wort), `${name}: enthält „${wort}"`);
  }
}

Deno.test("01 Angebot (#148): Inhalt und Reihenfolge wie der freigegebene Entwurf", () => {
  const m = angebotMail({ ...k(), bewertung: STERNE }, eingabe());
  pruefeAngebot("01", m);
  assertEquals(ERKLAERUNG, PORTAL_ERKLAERUNG.replace(/ /g, " "), "Erklärung zum Portal im freigegebenen Wortlaut");
  inFolge("HTML", lesbar(m.html), [
    "Guten Tag Frau Müller,",
    "vielen Dank für Ihre Anfrage. Hier ist Ihr Angebot zur 24-Stunden-Betreuung.",
    "Ihr persönliches Angebot", "3.050 € / Monat", "Nach Zuschüssen ca. 1.823 € im Monat", "rund 1.541 € weniger als im Pflegeheim",
    "Bestpreisgarantie", "Eigenes Personal mit A1-Schein", "Keine Vermittlungsgebühr", "Keine Mindestlaufzeit",
    "4,9", "126 Bewertungen", "20 Jahre Erfahrung", "6× in Folge Testsieger",
    "Passende Pflegekräfte 2",
    "Maria, 58", "12 Jahre Erfahrung", "Deutsch Gut", "3.050 €", "Ansehen",
    "Ewa", "1 Jahr Erfahrung", "3.050 €", "Ansehen",
    "Alle Pflegekräfte anzeigen",
    ERKLAERUNG,
    KNOPF_HTML,
    "Viele Grüße Marta Kapcio Pflegeberaterin bei Primundus",
    "Fragen? 089 200 000 830, täglich 8–20 Uhr, auch per WhatsApp.",
  ]);
  assertStringIncludes(m.html, "&#9733;".repeat(5));
  inFolge("Text", m.text, [
    "Guten Tag Frau Müller,\n\nvielen Dank für Ihre Anfrage. Hier ist Ihr Angebot zur 24-Stunden-Betreuung.\n\n",
    "IHR PERSÖNLICHES ANGEBOT\n3.050 € / Monat\nNach Zuschüssen ca. 1.823 € im Monat\nrund 1.541 € weniger als im Pflegeheim\n"
      + `✓ Bestpreisgarantie: ${BESTPREIS_URL}\n✓ Eigenes Personal mit A1-Schein\n✓ Keine Vermittlungsgebühr\n✓ Keine Mindestlaufzeit\n`
      + "★★★★★ 4,9 · 126 Bewertungen · 20 Jahre Erfahrung · 6× in Folge Testsieger\n\n",
    `PASSENDE PFLEGEKRÄFTE (2)\n- Maria, 58 · 12 Jahre Erfahrung · Deutsch Gut · 3.050 € · Ansehen: ${profil(11)}\n`
      + `- Ewa · 1 Jahr Erfahrung · 3.050 € · Ansehen: ${profil(22)}\nAlle Pflegekräfte anzeigen: ${ALLE}\n\n`,
    `${PORTAL_ERKLAERUNG}\n\nAngebot & Pflegekräfte anzeigen: ${KNOPF}\n\n`,
    "Viele Grüße\nMarta Kapcio\nPflegeberaterin bei Primundus",
    "Fragen? 089 200 000 830, täglich 8–20 Uhr, auch per WhatsApp (https://wa.me/4989200000830).",
  ]);
  // Links: Bestpreisgarantie, je Pflegekraft Foto/Name/„Ansehen" aufs Profil, die Liste, der Knopf, Telefon, WhatsApp.
  assertEquals(zaehle(m.html, `href="${BESTPREIS_URL}"`), 1);
  assertEquals(zaehle(m.html, `href="${profil(11)}"`), 3);
  assertEquals(zaehle(m.html, `href="${profil(22)}"`), 3);
  assertEquals(zaehle(m.html, `href="${ALLE}"`), 1);
  assertEquals(zaehle(m.html, "<a "), 1 + 6 + 1 + 1 + 2, "sonst keine Links");
  // Fotos als angehängte Bilder (cid), ohne Foto die Initiale.
  assertEquals(zaehle(m.html, 'src="cid:kraft-0"'), 2, "Outlook- und übrige Fassung");
  // Registry #195 (Martin 09.12.2026): Foto als Hochformat-Rechteck wie im Portal, nicht mehr rund. Grundmaß 56 × 72 px
  // (so breit wie das runde Foto vorher, damit auf 360-px-Handys nichts zusätzlich umbricht), ab 390 px Breite 72 × 93 px.
  assertStringIncludes(m.html, 'class="pk-foto-klein" src="cid:kraft-0" alt="Maria" width="56" height="72"');
  assertStringIncludes(m.html, "width:56px;height:72px;border-radius:12px;");
  assertStringIncludes(m.html, "object-fit:cover;object-position:center 20%;");
  assertStringIncludes(m.html, '<div class="pk-foto-klein" style="width:56px;height:72px;border-radius:12px;background-color:#B5A184;');
  assertEquals(zaehle(m.html, 'class="pk-foto-klein-zelle" width="56"'), 2, "je Kraft eine Foto-Zelle");
  assert(!m.html.includes("border-radius:28px"), "kein rundes Foto mehr");
  assertStringIncludes(m.html, ">E</div>");
  // Fällt weg: Chips, Testsieger-Satz, Ablauf, alter Knopf, Vertragszeile, Martas große Karte.
  for (const weg of ["Eine Person", "Pflegegrad", "Gerne übernehmen wir", "zum sechsten Mal in Folge", "So geht es weiter",
    "Häufige Fragen", "Angebot &amp; Pflegekräfte ansehen", "Kein Vertrag vor Ihrer Auswahl", "Mit freundlichen Grüßen", "MARTA"]) {
    assert(!m.html.includes(weg) && !m.text.includes(weg), `enthält noch „${weg}"`);
  }
  assert(!m.html.includes(k().marta), "ohne Martas große Karte");
  // Betreff und Vorschau wie vor #148.
  assertEquals(m.betreff, "Ihr Angebot und 2 passende Pflegekräfte");
  assertEquals(m.vorschau, "3.050 € im Monat, täglich kündbar. Zwei passende Pflegekräfte sind für Sie ausgewählt.");
});

Deno.test("01 Angebot: Telefon und WhatsApp mit denselben Links wie Martas Karte", () => {
  const m = angebotMail({ ...k(), bewertung: STERNE }, eingabe());
  const karte = martaKarteHtml({ fuer: "kunde", bewertung: STERNE, siteUrl: SITE, presseLogos: false });
  for (const href of [TELEFON_HREF, WHATSAPP_HREF]) {
    assertStringIncludes(m.html, `href="${href}"`);
    assertStringIncludes(karte, `href="${href}"`);
  }
});

Deno.test("01 Angebot: Ehepaar mit Zuschüssen wie im Portal, ohne Zuschüsse keine grüne Zeile und kein Heimvergleich", () => {
  const paar = angebotMail(k(), eingabe({ kalkulation: kalkPosten }));
  inFolge("Ehepaar", lesbar(paar.html), ["3.050 € / Monat", "Nach Zuschüssen ca. 1.622 € im Monat", "rund 1.742 € weniger als im Pflegeheim", "Bestpreisgarantie"]);
  assertStringIncludes(paar.text, "3.050 € / Monat\nNach Zuschüssen ca. 1.622 € im Monat\nrund 1.742 € weniger als im Pflegeheim\n✓ Bestpreisgarantie");
  // Das Portal zeigt keinen Satz zur Rechnung für eine Person, die Mail auch nicht.
  assert(!paar.html.includes("Gerechnet ist") && !paar.text.includes("Gerechnet ist"));

  const ohne = angebotMail(k(), eingabe({ kalkulation: kalk }));
  const s = lesbar(ohne.html);
  inFolge("ohne Zuschüsse", s, ["Ihr persönliches Angebot", "3.050 € / Monat", "Bestpreisgarantie", "Keine Mindestlaufzeit"]);
  for (const weg of ["Nach Zuschüssen", "weniger", "Pflegeheim"]) {
    assert(!s.includes(weg) && !ohne.text.includes(weg), `enthält „${weg}"`);
  }
  assertStringIncludes(ohne.text, "IHR PERSÖNLICHES ANGEBOT\n3.050 € / Monat\n✓ Bestpreisgarantie");
});

Deno.test("01 Angebot: Pflegekräfte höchstens fünf, Angaben nur wenn vorhanden, Name maskiert", () => {
  const sieben = Array.from({ length: 7 }, (_, i) => ({ ...KRAEFTE[0], caregiverId: 100 + i, vorname: `K${i}`, cid: null }));
  const m = angebotMail(k(), eingabe({ empfehlung: { sichtbar: 5, kraefte: sieben } }));
  assertEquals(zaehle(m.html, ">Ansehen</a>"), 5);
  assertStringIncludes(lesbar(m.html), "Passende Pflegekräfte 5");
  assert(!m.html.includes(profil(105)) && !m.text.includes(profil(105)), "die sechste fehlt");
  assertEquals(m.betreff, "Ihr Angebot und 5 passende Pflegekräfte");

  const knapp = angebotMail(k(), eingabe({ empfehlung: { sichtbar: 1, kraefte: [{ caregiverId: 7, vorname: "A<b>", alter: null, erfahrungJahre: 0, deutschWort: null, cid: null }] } }));
  assertStringIncludes(knapp.html, "A&lt;b&gt;");
  assert(!knapp.html.includes("A<b>"));
  assertStringIncludes(knapp.text, `- A<b> · 3.050 € · Ansehen: ${profil(7)}`);
  assertEquals(knapp.betreff, "Ihr Angebot und eine passende Pflegekraft");
  assertEquals(knapp.vorschau, "3.050 € im Monat, täglich kündbar. Eine passende Pflegekraft ist für Sie ausgewählt.");

  assertEquals(kraftFakten({ erfahrungJahre: 0, deutschWort: null }), []);
  assertEquals(kraftFakten({ erfahrungJahre: 1, deutschWort: "Gut" }), ["1 Jahr Erfahrung", "Deutsch Gut"]);
  assertEquals(kraftFakten({ erfahrungJahre: 12, deutschWort: null }), ["12 Jahre Erfahrung"]);
});

Deno.test("01 Angebot: ohne Pflegekräfte keine Karte, Erklärung und Knopf bleiben", () => {
  for (const empfehlung of [null, { sichtbar: 3 }, { sichtbar: 3, kraefte: [] }]) {
    const m = angebotMail(k(), eingabe({ empfehlung }));
    pruefeAngebot(`01 ohne Karte ${JSON.stringify(empfehlung)}`, m);
    for (const weg of ["Passende Pflegekräfte", "PASSENDE PFLEGEKRÄFTE", "Alle Pflegekräfte anzeigen", "goto=matches", "cg="]) {
      assert(!m.html.includes(weg) && !m.text.includes(weg), `enthält „${weg}"`);
    }
    inFolge("ohne Karte", lesbar(m.html), ["Keine Mindestlaufzeit", ERKLAERUNG, KNOPF_HTML]);
    assertEquals(zaehle(m.html, "<a "), 4, "Bestpreisgarantie, Knopf, Telefon, WhatsApp");
  }
  const ohne = angebotMail(k(), eingabe({ empfehlung: null }));
  assertEquals(ohne.betreff, "Ihr Angebot zur 24-Stunden-Betreuung – Primundus");
  assertEquals(ohne.vorschau, "3.050 € im Monat, täglich kündbar, ohne Vermittlungsgebühr.");
});

Deno.test("01 Angebot: erneute Anfrage und eingekaufter Lead", () => {
  const neu = angebotMail(k(), eingabe({ resubmit: true }));
  assertStringIncludes(lesbar(neu.html), "Guten Tag Frau Müller, vielen Dank für Ihre erneute Anfrage. Ich habe Ihre Angaben übernommen und Ihr Angebot angepasst. Ihr persönliches Angebot");
  assertStringIncludes(neu.text, "vielen Dank für Ihre erneute Anfrage. Ich habe Ihre Angaben übernommen und Ihr Angebot angepasst.");
  assertEquals(neu.betreff, "Ihr aktualisiertes Angebot und 2 passende Pflegekräfte");
  assertEquals(angebotMail(k(), eingabe({ resubmit: true, empfehlung: null })).betreff, "Ihr aktualisiertes Angebot zur 24-Stunden-Betreuung – Primundus");
  // Herkunft schlägt Resubmit: Portalname im Einstieg, eigener Betreff.
  const portal = angebotMail(k(), eingabe({ herkunft: "Pflegehilfe", portalBetreff: "Portal-Betreff", resubmit: true }));
  assertStringIncludes(lesbar(portal.html), "vielen Dank für Ihre Anfrage über Pflegehilfe. Hier ist Ihr Angebot zur 24-Stunden-Betreuung.");
  assertStringIncludes(portal.text, "vielen Dank für Ihre Anfrage über Pflegehilfe. Hier ist Ihr Angebot zur 24-Stunden-Betreuung.");
  assertEquals(portal.betreff, "Portal-Betreff");
  assertStringIncludes(angebotMail(k(), eingabe({ herkunft: "A<b>" })).html, "A&lt;b&gt;");
});

/* Hinweis zu den Angaben bei eingekauften Leads: Wortlaut aus herkunft.ts wie bis #148 live, nur der Gedankenstrich ist ein
   Punkt. Bedingungen wie bis #148: jede Herkunft; „vorsichtig angenommen", wenn `angenommene_felder` nicht leer ist oder
   fehlt, sonst „übernommen". */
const HINWEIS_ANGENOMMEN = "Diese Angaben haben wir aus Ihrer Anfrage bei Pflegehilfe übernommen und dort, wo uns etwas fehlte, vorsichtig angenommen. Im Kundenportal können Sie alles in einer Minute korrigieren. Der Preis passt sich sofort an.";
const HINWEIS_UEBERNOMMEN = "Diese Angaben haben wir aus Ihrer Anfrage bei Pflegehilfe übernommen. Stimmt etwas nicht, können Sie es im Kundenportal in einer Minute korrigieren. Der Preis passt sich sofort an.";

Deno.test("01 Angebot: eingekaufter Lead mit Annahmen, Hinweis klein direkt unter dem Kasten", () => {
  const ehepaar = { ...kalkPosten, angenommene_felder: ["betreuung_fuer", "nachteinsaetze"] };
  const m = angebotMail({ ...k(), bewertung: STERNE },
    eingabe({ kalkulation: ehepaar, herkunft: "Pflegehilfe", angenommeneFelder: ehepaar.angenommene_felder, portalBetreff: "Portal-Betreff" }));
  pruefeAngebot("01 Pflegehilfe", m);
  assertEquals(zaehle(m.html, "<a "), 11, "der Hinweis bringt keinen Link mit");
  inFolge("HTML", lesbar(m.html), [
    "vielen Dank für Ihre Anfrage über Pflegehilfe.", "Ihr persönliches Angebot", "Keine Mindestlaufzeit", "6× in Folge Testsieger",
    HINWEIS_ANGENOMMEN, "Passende Pflegekräfte", ERKLAERUNG, KNOPF_HTML,
  ]);
  inFolge("Text", m.text, ["IHR PERSÖNLICHES ANGEBOT\n3.050 € / Monat\n", "6× in Folge Testsieger\n\n",
    `${HINWEIS_ANGENOMMEN}\n\nPASSENDE PFLEGEKRÄFTE (2)\n`]);
  // Direkt nach dem Kasten, ohne etwas dazwischen; der Kasten rückt dafür näher heran.
  assert(/<\/table>\s*<p [^>]*>Diese Angaben haben wir/.test(m.html), "Hinweis direkt unter dem Kasten");
  assertStringIncludes(m.html, 'style="margin:0 0 10px;border:1px solid');
  // Kleine Schrift wie die Kontaktzeile: derselbe Stil, nur der Abstand darf anders sein.
  const stil = (anfang: string) => m.html.match(new RegExp(`<p style="([^"]*)">${anfang}`))?.[1].replace(/margin:[^;]*;/, "");
  assertEquals(stil("Diese Angaben haben wir"), stil("Fragen\\?"));
  assert(stil("Diese Angaben haben wir")?.includes("font-size:14.5px"));
  assertEquals(zaehle(m.html, "Diese Angaben haben wir"), 1, "einmal");
});

Deno.test("01 Angebot: Färbung des Hinweises nach angenommene_felder, Rechner-Leads ohne Hinweis", () => {
  const mit = (felder?: unknown) => angebotMail(k(), eingabe({ herkunft: "Pflegehilfe", angenommeneFelder: felder }));
  // Fehlt die Liste (Altbestand), gilt der vorsichtigere Text.
  for (const felder of [undefined, null, ["betreuung_fuer"]]) {
    const m = mit(felder);
    assertStringIncludes(lesbar(m.html), HINWEIS_ANGENOMMEN, `angenommen bei ${JSON.stringify(felder)}`);
    assertStringIncludes(m.text, HINWEIS_ANGENOMMEN);
  }
  const alles = mit([]);
  pruefeAngebot("01 Pflegehilfe ohne Annahmen", alles);
  assertStringIncludes(lesbar(alles.html), HINWEIS_UEBERNOMMEN);
  assertStringIncludes(alles.text, HINWEIS_UEBERNOMMEN);
  assert(!alles.html.includes("vorsichtig angenommen") && !alles.text.includes("vorsichtig angenommen"));
  // Ohne Preis kein Kasten; der Hinweis steht dann unter dem Einstieg (bis #148: bei jeder Herkunft).
  const ohnePreis = angebotMail(k(), eingabe({ kalkulation: null, herkunft: "Pflegehilfe", angenommeneFelder: [] }));
  inFolge("ohne Preis", lesbar(ohnePreis.html), ["über Pflegehilfe.", HINWEIS_UEBERNOMMEN, "Passende Pflegekräfte", KNOPF_HTML]);
  // Rechner-Leads (ohne Herkunft) sehen nichts davon, auch wenn eine Liste in der Kalkulation stünde.
  for (const felder of [undefined, [], ["betreuung_fuer"]]) {
    const r = angebotMail(k(), eingabe({ angenommeneFelder: felder }));
    assert(!r.html.includes("Diese Angaben") && !r.text.includes("Diese Angaben"), `Rechner-Lead ${JSON.stringify(felder)}`);
    assertStringIncludes(r.html, 'style="margin:0 0 14px;border:1px solid', "Kasten-Abstand wie ohne Hinweis");
  }
});

Deno.test("01 Angebot: ohne Bewertung keine Sterne, ohne Preis kein Kasten und keine Preise an den Pflegekräften", () => {
  const ohneSterne = angebotMail(k(), eingabe());
  assert(!ohneSterne.html.includes("Bewertungen") && !ohneSterne.html.includes("&#9733;"));
  assert(!ohneSterne.text.includes("★") && !ohneSterne.text.includes("Bewertungen"));
  inFolge("ohne Sterne", lesbar(ohneSterne.html), ["Keine Mindestlaufzeit", "20 Jahre Erfahrung", "6× in Folge Testsieger"]);
  assertStringIncludes(ohneSterne.text, "✓ Keine Mindestlaufzeit\n20 Jahre Erfahrung · 6× in Folge Testsieger\n");

  const leer = angebotMail(k(), eingabe({ kalkulation: null }));
  pruefeAngebot("01 ohne Kalkulation", leer);
  const s = lesbar(leer.html);
  assert(!/Ihr persönliches Angebot|€|Zuschüssen|Bestpreisgarantie/.test(s), s);
  assert(!/IHR PERSÖNLICHES ANGEBOT|€|Bestpreisgarantie/.test(leer.text));
  inFolge("ohne Kalkulation", s, ["Passende Pflegekräfte 2", "Maria, 58", "Ansehen", "Ewa", "Ansehen", ERKLAERUNG]);
  assertEquals(leer.vorschau, "Ihr persönliches Angebot zur 24-Stunden-Betreuung.");
});

Deno.test("Eigenanteil: nur mit lesbaren Posten und aufgehender Rechnung", () => {
  const e = eigenanteilAus(kalkPosten);
  assertEquals(e?.eigen, 1622);
  assertEquals(e?.posten.map((p) => p.wort), ["Pflegegeld", "Entlastungsbudget", "Steuerersparnis"]);
  assertEquals(e?.ehepaar, true);
  assertEquals(eigenanteilAus(kalk), null, "ohne Posten");
  assertEquals(eigenanteilAus({ ...kalkPosten, eigenanteil: 1700 }), null, "Abweichung über 2 €");
  const fremd = { ...kalkPosten, "zuschüsse": { items: [...kalkPosten["zuschüsse"].items, { name: "unbekannt", betrag_monatlich: 50, betrag_jaehrlich: 600, in_kalkulation: true }] } };
  assertEquals(eigenanteilAus(fremd), null, "unbekannter Posten");
  const ohnePg = { bruttopreis: 3050, eigenanteil: 2716.67, formularDaten: { betreuung_fuer: "1-person", pflegegrad: 0 }, "zuschüsse": { items: [
    { name: "steuervorteil", betrag_monatlich: 333.33, betrag_jaehrlich: 4000, in_kalkulation: true },
    { name: "pflegegeld", betrag_monatlich: 0, betrag_jaehrlich: 0, in_kalkulation: false },
  ] } };
  assertEquals(eigenanteilAus(ohnePg)?.posten.map((p) => p.name), ["steuervorteil"]);
  assertEquals(eigenanteilAus(kalkEine)?.eigen, 1823);
});

Deno.test("Heim-Vergleich nur mit echter Kalkulation unter dem Heim-Schnitt", () => {
  assertEquals(heimVergleich({ eigenanteil: 1621.75 }), { eigen: 1622, diff: 1742 });
  assertEquals(heimVergleich({ eigenanteil: 3500 }), null);
  assertEquals(heimVergleich(null), null);
});

// ── Registry #198 (Martin 10.12.2026, Fassung 3): die fünf Mails vor dem Profil ──────────────
// Wortlaut wie im Portal, grüner Knopf „Pflegesituation vervollständigen", ohne Druck. Mail 4 fragt
// mit den drei Antwortknöpfen, Mail 5 dankt und schließt ab.
const DIENSTAG = Date.parse("2026-12-08T10:00:00Z"); // Dienstag, 11:00 Uhr in Berlin
const nach = (stunden: number) => DIENSTAG + stunden * 3_600_000;
const VOR: Ausnahmen = { vorschauMax: 140 };
const GRUEN = 'bgcolor="#3D7A5C"';
const KORALLE = 'bgcolor="#E76F63"';
/** Was Martin am 09.12.2026 gestrichen hat: Druck, Frist, Verfügbarkeit einzelner Kräfte, der frühere Knopf. */
const DRUCK = ["nur 2 Minuten", "zum gewünschten Start frei", "Bewerbungen erhalten", "reserviert", "Frist", "letzte Frage", "stören", "nichts von Ihnen", "in einigen Wochen"];
function ohneDruck(name: string, m: KundenMail) {
  for (const wort of DRUCK) {
    for (const f of [sichtbar(m.html), m.text, m.betreff, m.vorschau]) assert(!f.includes(wort), `${name}: enthält „${wort}"`);
  }
  for (const f of [m.html, m.text, m.vorschau]) assertStringIncludes(f, "24-Stunden-Pflege", `${name}: nennt den Anlass`);
}
/** Der Knopf ins Formular ist grün wie im Portal, daneben steht kein zweiter Hauptknopf. */
function gruenerKnopf(name: string, m: KundenMail) {
  assertStringIncludes(m.html, GRUEN, `${name}: grüner Knopf`);
  assert(!m.html.includes(KORALLE), `${name}: kein Koralle-Knopf`);
}

Deno.test("angebotsTag: Wochentag der Angebotsmail nur, wenn er eindeutig ist", () => {
  assertEquals(angebotsTag(DIENSTAG, nach(28)), "Dienstag");
  assertEquals(angebotsTag(DIENSTAG, nach(72)), "Dienstag");
  assertEquals(angebotsTag(DIENSTAG, nach(4)), null, "am selben Tag");
  assertEquals(angebotsTag(DIENSTAG, nach(24 * 8)), null, "mehr als sechs Tage her");
  assertEquals(angebotsTag(nach(30), nach(28)), null, "Zukunft");
  assertEquals(angebotsTag(null, nach(28)), null);
  assertEquals(angebotsTag(NaN, nach(28)), null);
  // Dienstag 23:30 Uhr, Mail am Mittwoch 00:30 Uhr (Berlin): anderer Tag, also mit Wochentag
  assertEquals(angebotsTag(Date.parse("2026-12-08T22:30:00Z"), Date.parse("2026-12-08T23:30:00Z")), "Dienstag");
});

Deno.test("02 Nudge 1: Betreff nach Anzahl, Wortlaut des Portals, grüner Knopf", () => {
  assertEquals(nudge1Betreff(["Maria", "Ewa", "Jolanta", "Beata", "Irena"]), "Ihre Pflegekräfte-Auswahl: Maria, Ewa und drei weitere");
  assertEquals(nudge1Betreff(["Maria", "Ewa", "Jolanta"]), "Ihre Pflegekräfte-Auswahl: Maria, Ewa und eine weitere");
  assertEquals(nudge1Betreff(["Maria", "Ewa"]), "Ihre Pflegekräfte-Auswahl: Maria und Ewa");
  assertEquals(nudge1Betreff(["Maria"]), "Ihre Pflegekräfte-Auswahl: Maria");
  assertEquals(nudge1Betreff([]), "Ihre Angaben zur 24-Stunden-Pflege sind noch unvollständig");
  // Gleiche Vornamen stehen nur einmal im Betreff, die Zahl stimmt trotzdem.
  assertEquals(nudge1Betreff(["Anna", "Anna", "Ewa", "Beata", "Irena"]), "Ihre Pflegekräfte-Auswahl: Anna, Ewa und drei weitere");
  assertEquals(nudge1Betreff(["Anna", "Anna", "Ewa"]), "Ihre Pflegekräfte-Auswahl: Anna, Ewa und eine weitere");
  assertEquals(nudge1Betreff(["Anna", "Anna"]), "Ihre Pflegekräfte-Auswahl: Anna und eine weitere");
  assertEquals(nudge1Betreff(["Anna", "Anna", "Anna"]), "Ihre Pflegekräfte-Auswahl: Anna und zwei weitere");
  // Fehlt einer Kraft der Vorname (Ersatzwert „Ihre Pflegekraft“), steht er nicht im Betreff.
  assertEquals(nudge1Betreff(["Ihre Pflegekraft", "Ewa", "Jolanta", "Beata", "Irena"]), "Ihre Pflegekräfte-Auswahl: Ewa, Jolanta und drei weitere");
  assertEquals(nudge1Betreff(["Maria", "Ihre Pflegekraft"]), "Ihre Pflegekräfte-Auswahl: Maria und eine weitere");
  assertEquals(nudge1Betreff(["Ihre Pflegekraft", "Ihre Pflegekraft"]), "Ihre Angaben zur 24-Stunden-Pflege sind noch unvollständig");
  const mit = nudge1Mail(k(), { html: "<table>LISTE</table>", text: "LISTE", vornamen: ["Maria", "Ewa"] });
  pruefe("02", mit, VOR_PROFIL.knopf, `${PORTAL}/?token=tok123&goto=anfragen&m=pn1`, VOR);
  assertEquals(mit.vorschau, NUDGE1_VORSCHAU);
  assertStringIncludes(mit.html, "LISTE");
  const s = lesbar(mit.html);
  assertStringIncludes(s, "Sie haben von Primundus Ihr Angebot zur 24-Stunden-Pflege erhalten. Diese Pflegekräfte sind verfügbar und passen zu Ihrer Anfrage:");
  // Wortlaut des Portals seit Registry #218, Überschrift dunkel statt bernsteinfarben (kein Warnhinweis mehr).
  assertStringIncludes(s, "So finden Sie die richtige Pflegekraft Vervollständigen Sie Ihre Angaben, damit die Pflegekräfte verstehen, worauf es bei Ihnen ankommt. Das dauert ca. 2 Minuten. Dann laden Sie Ihre Favoriten ein, und alle anderen passenden Pflegekräfte können sich bewerben.");
  assertStringIncludes(mit.html, `color:${MAIL_FARBEN.ink};">So finden Sie die richtige Pflegekraft</p>`);
  assert(!s.includes("noch unvollständig"));
  assertStringIncludes(mit.text, "So finden Sie die richtige Pflegekraft\nVervollständigen Sie Ihre Angaben, damit die Pflegekräfte verstehen, worauf es bei Ihnen ankommt. Das dauert ca. 2 Minuten. Dann laden Sie Ihre Favoriten ein, und alle anderen passenden Pflegekräfte können sich bewerben.\n\n");
  // Telefon und WhatsApp direkt unter dem Knopf, antippbar (Martin 28.12.2026: „finde ich auch sehr wichtig“).
  assertStringIncludes(s, "Pflegesituation vervollständigen Lieber am Telefon? 089 200 000 830");
  assertStringIncludes(mit.html, TELEFON_HREF);
  assertStringIncludes(mit.html, WHATSAPP_HREF);
  assertStringIncludes(s, "Jede Bewerbung bekommen Sie per E-Mail, mit Anreisedatum und Preis. Ein Vertrag entsteht erst, wenn Sie zusagen.");
  gruenerKnopf("02", mit);
  ohneDruck("02", mit);
  const eine = nudge1Mail(k(), { html: "<table>LISTE</table>", text: "LISTE", vornamen: ["Maria"] });
  assertStringIncludes(lesbar(eine.html), "Diese Pflegekraft ist verfügbar und passt zu Ihrer Anfrage:");
  // Ohne Liste (Abruf fehlgeschlagen): kein Satz über eine Liste, die nicht da ist.
  const ohne = nudge1Mail(k(), null);
  pruefe("02 ohne Liste", ohne, VOR_PROFIL.knopf, "goto=anfragen&m=pn1", VOR);
  assert(!lesbar(ohne.html).includes("verfügbar"));
  assertStringIncludes(lesbar(ohne.html), "Sie haben von Primundus Ihr Angebot zur 24-Stunden-Pflege erhalten. So finden Sie die richtige Pflegekraft");
  gruenerKnopf("02 ohne Liste", ohne);
});

Deno.test("03 Nudge 2: Marta stellt sich vor und bietet an, die Angaben am Telefon einzutragen", () => {
  const m = nudge2Mail(k(), DIENSTAG, nach(28));
  pruefe("03", m, VOR_PROFIL.knopf, "goto=anfragen&m=pn2", VOR);
  assertEquals(m.betreff, "Soll ich die Angaben zur Pflege für Sie eintragen?");
  const s = lesbar(m.html);
  assertStringIncludes(s, "ich bin Marta Kapcio, Pflegeberaterin bei Primundus. Am Dienstag haben Sie von uns Ihr Angebot zur 24-Stunden-Pflege erhalten.");
  assertStringIncludes(s, "Einiges ist aus Ihren bisherigen Angaben schon übernommen. Den Rest gehe ich am Telefon mit Ihnen durch und trage alles für Sie ein.");
  assertStringIncludes(s, "täglich von 8 bis 20 Uhr, oder schreiben Sie mir per WhatsApp, wann es Ihnen passt.");
  assertStringIncludes(s, "Selbst eintragen können Sie die Angaben hier:");
  assertStringIncludes(m.html, TELEFON_HREF);
  assertStringIncludes(m.html, WHATSAPP_HREF);
  gruenerKnopf("03", m);
  ohneDruck("03", m);
  // Zeitpunkt der Angebotsmail unbekannt: derselbe Satz ohne Wochentag.
  assertStringIncludes(lesbar(nudge2Mail(k()).html), "Pflegeberaterin bei Primundus. Sie haben von uns Ihr Angebot zur 24-Stunden-Pflege erhalten.");
});

Deno.test("04 Unverbindlich: drei Haken aus dem Portal statt der vier Dinge", () => {
  const m = unverbindlichMail(k(), DIENSTAG, nach(48));
  pruefe("04", m, VOR_PROFIL.knopf, "goto=anfragen&m=wp", { ...VOR, inRuhe: true });
  assertEquals(m.betreff, "Unverbindlich, bis Sie einer Pflegekraft zusagen");
  const s = lesbar(m.html);
  assertStringIncludes(s, "das Angebot zur 24-Stunden-Pflege, das Sie am Dienstag von Primundus erhalten haben, verpflichtet Sie zu nichts. Das bleibt auch so, wenn sich Pflegekräfte bei Ihnen bewerben:");
  assertEquals(UNVERBINDLICH_HAKEN.length, 3);
  for (const t of UNVERBINDLICH_HAKEN) {
    assertStringIncludes(s, t);
    assertStringIncludes(m.text, `✓ ${t}`);
  }
  assertStringIncludes(s, "Passende Pflegekräfte bewerben sich dann bei Ihnen, mit Profil, Erfahrung und Anreisedatum.");
  for (const alt of ["Vier Dinge", "Vermittlungsgebühr", "Bestpreisgarantie", "Pflegeheim", "60.000", "Testsieger"]) {
    assert(!s.includes(alt) && !m.text.includes(alt), `04: enthält noch „${alt}"`);
  }
  gruenerKnopf("04", m);
  ohneDruck("04", m);
  assertStringIncludes(lesbar(unverbindlichMail(k()).html), "das Sie von Primundus erhalten haben, verpflichtet Sie zu nichts.");
});

Deno.test("05 Nachfrage: drei Antwortknöpfe, kein Knopf ins Formular", () => {
  const m = nachfass2Mail(k(), "Müller, Anna", DIENSTAG, nach(72));
  pruefe("05", m, RUECKMELDUNG_KNOEPFE.interesse, `${SITE}/rueckmeldung?token=tok123&knopf=interesse&m=nf2`, VOR);
  assertEquals(m.betreff, "Suchen Sie noch eine Pflegekraft für zu Hause?");
  assertEquals(m.vorschau, "Am Dienstag habe ich Ihnen das Angebot zur 24-Stunden-Pflege geschickt. Antworten Sie mir mit einem Klick, auch mit Nein.");
  const s = lesbar(m.html);
  assertStringIncludes(s, "am Dienstag habe ich Ihnen das Angebot zur 24-Stunden-Pflege von Primundus geschickt. Heute frage ich nach, ob es für Sie noch aktuell ist.");
  assertStringIncludes(s, "Suchen Sie noch eine Pflegekraft?");
  assertStringIncludes(s, "Ein Klick genügt. Auch ein Nein hilft mir weiter.");
  for (const knopf of ["aktuell-nicht", "nicht-relevant"] as const) {
    assertStringIncludes(m.html, `knopf=${knopf}&m=nf2`);
    assertStringIncludes(m.html, `>${RUECKMELDUNG_KNOEPFE[knopf]}</a>`);
    assertStringIncludes(m.text, `knopf=${knopf}&m=nf2`);
  }
  assert(!m.html.includes("goto=anfragen") && !m.html.includes(GRUEN), "05: kein Knopf ins Formular");
  ohneDruck("05", m);
  // Ohne Wochentag beginnt die Vorschau groß, der Satz nach der Anrede klein.
  const ohneTag = nachfass2Mail(k(), "Müller, Anna");
  assertEquals(ohneTag.vorschau, "Ich habe Ihnen das Angebot zur 24-Stunden-Pflege geschickt. Antworten Sie mir mit einem Klick, auch mit Nein.");
  assertStringIncludes(lesbar(ohneTag.html), "Guten Tag Frau Müller, ich habe Ihnen das Angebot zur 24-Stunden-Pflege von Primundus geschickt.");
  // ohne Token: Antwort per Mail an info@, nie ein toter Link
  assertStringIncludes(nachfass2Mail(k(null), "Müller, Anna").html, "mailto:info@primundus.de?subject=");
});

Deno.test("06 Dank und Abschluss: ein Knopf „Anfrage wieder öffnen“, keine Antwortknöpfe mehr", () => {
  const m = nachfass3Mail(k(), "Müller, Anna");
  pruefe("06", m, KNOPF_WIEDER_OEFFNEN, `${SITE}/rueckmeldung?token=tok123&knopf=interesse&m=nf3`, VOR);
  assertEquals(m.betreff, "Zum Abschluss: Danke für Ihre Anfrage");
  assertEquals(m.vorschau, "Bei Primundus schließe ich Ihre Anfrage zur 24-Stunden-Pflege nun ab. Sie bekommen von mir keine Erinnerungen mehr.");
  const s = lesbar(m.html);
  assertStringIncludes(s, "vielen Dank für Ihre Anfrage zur 24-Stunden-Pflege. Ich schließe sie bei Primundus nun ab und schicke Ihnen keine weiteren Erinnerungen. Ich wünsche Ihnen alles Gute.");
  assertStringIncludes(s, "Wenn Sie weiter eine Pflegekraft suchen, können Sie Ihre Anfrage hier wieder öffnen:");
  assertEquals((m.html.match(/border-radius:999px/g) ?? []).length, 1, "06: genau ein Knopf");
  for (const alt of Object.values(RUECKMELDUNG_KNOEPFE)) assert(!m.html.includes(alt) && !m.text.includes(alt), `06: enthält noch „${alt}"`);
  ohneDruck("06", m);
  assertStringIncludes(nachfass3Mail(k(null), "Müller, Anna").html, "mailto:info@primundus.de?subject=");
});

Deno.test("08, 09: Knopf und Ziel", () => {
  pruefe("08", sucheStandMail(k()), "Pflegekräfte einladen", "goto=matches&m=st2");
  pruefe("09", neuePflegekraefteMail(k()), "Neue Pflegekräfte ansehen", "goto=matches&m=npk");
});

Deno.test("12–14 Nachfragen zur Bewerbung: ohne Reservierung und Frist, Karte, Knopf öffnet die Bewerbung (Registry #197)", () => {
  const pk = { name: "Maria K.", alter: 62, deutsch: "Gut", jahre: 6, einsaetze: 14, foto: null };
  const angebot = { tagessatz: 102, zeitraum: "15.10.2026 – 10.12.2026", reisekosten: 125 };
  const url = `${PORTAL}/?token=tok123&job=u1&view=application&m=er1`;
  const jetztMs = Date.parse("2026-10-01T10:00:00Z");
  const eingangMs = Date.parse("2026-09-28T09:00:00Z"); // Montag
  const basis = { pk, angebot, url, eingangMs, jetztMs };

  const e1 = erinnerungMail(k(), { stufe: "1", ...basis });
  pruefe("12", e1, "Angebot prüfen", url);
  assertEquals(e1.betreff, "Passt Pflegekraft Maria zu Ihnen?");
  assertEquals(e1.vorschau, "Maria, 62, hat sich für Ihre 24-Stunden-Pflege beworben: 6 Jahre Erfahrung, Deutsch gut.");
  // Die Karte darunter behält die Schreibweise der Portal-Zeile.
  assertStringIncludes(sichtbar(e1.html), "Deutsch Gut");
  assertEquals(erinnerungMail(k(), { stufe: "1", ...basis, pk: { ...pk, deutsch: "Grund", jahre: 1 } }).vorschau,
    "Maria, 62, hat sich für Ihre 24-Stunden-Pflege beworben: 1 Jahr Erfahrung, Deutsch Grundkenntnisse.");
  assertEquals(erinnerungMail(k(), { stufe: "1", ...basis, pk: { ...pk, deutsch: "Mittel", jahre: null } }).vorschau,
    "Maria, 62, hat sich für Ihre 24-Stunden-Pflege beworben: Deutsch mittel.");
  assertStringIncludes(sichtbar(e1.html), "die Bewerbung von Maria K. liegt in Ihrem Portal. Haben Sie ihr Angebot schon gesehen? Wenn Maria passt, sagen Sie ihr zu. Auch ein Nein ist eine gute Antwort: Dann suche ich jemanden, der besser passt. Maria freut sich über eine schnelle Antwort.");
  assertStringIncludes(sichtbar(e1.html), "Fehlt Ihnen etwas für die Entscheidung? Schreiben Sie mir Ihre Frage, ich gebe sie an Maria weiter.");
  assertStringIncludes(sichtbar(e1.html), "102 € / Tag");
  assertStringIncludes(e1.html, "<strong", "Name fett");
  assertStringIncludes(e1.text, "die Bewerbung von Maria K. liegt in Ihrem Portal.");

  const e2 = erinnerungMail(k(), { stufe: "2", ...basis });
  assertEquals(e2.betreff, "Soll Pflegekraft Maria am 15. Oktober zu Ihnen kommen?");
  assertEquals(e2.vorschau, "Maria K. hat sich bei Ihnen beworben. Im Portal sagen Sie ihr zu oder ab.");
  assertStringIncludes(sichtbar(e2.html), "soll Maria K. ab 15. Oktober die Betreuung bei Ihnen übernehmen? Dann sagen Sie ihr im Portal zu. Mit Ihrer Zusage ist Maria für Sie gebucht, und ich stimme die Anreise mit ihr ab. Passt sie nicht, klicken Sie auf Absagen, und ich suche weiter.");
  assertStringIncludes(sichtbar(e2.html), "Möchten Sie vorher mit mir sprechen? Sie erreichen mich täglich von 8 bis 20 Uhr.");

  const e3 = erinnerungMail(k(), { stufe: "letzte", ...basis });
  assertEquals(e3.betreff, "Pflegekraft Maria: Kann ich bei der Entscheidung helfen?");
  assertEquals(e3.vorschau, "Vielleicht ist Marias Bewerbung im Alltag untergegangen. Möchten Sie, dass sie zu Ihnen kommt?");
  assertStringIncludes(sichtbar(e3.html), "am Montag hat sich Maria K. für Ihre 24-Stunden-Pflege beworben. Vielleicht ist ihre Bewerbung im Alltag untergegangen. Möchten Sie, dass Maria zu Ihnen kommt? Dann genügt Ihre Zusage im Portal. Sie bekommen von mir sofort die Bestätigung mit den nächsten Schritten.");
  assertStringIncludes(sichtbar(e3.html), "Sind Sie noch unsicher? Antworten Sie kurz auf diese E-Mail oder rufen Sie mich an.");

  // Martin 09.12.2026: keine Reservierung, keine Frist, kein Countdown, nichts Negatives
  // („andere Familie“, „vergeben“, „letzte E-Mail“) — in keiner Stufe, weder HTML noch Text noch Betreff.
  for (const m of [e1, e2, e3]) {
    for (const f of [sichtbar(m.html), m.text, m.betreff, m.vorschau]) {
      assert(!/reserviert|Reservierung|72 Stunden|noch \d+ (Stunden|Tage)|automatisch|andere Familie|anderen Familie|vergeben|letzte E-Mail|läuft ab|Frist/i.test(f), f.slice(0, 120));
    }
  }
  // Kein Satz steht in zwei Stufen (jede Stufe eigener Ton).
  const saetze = (m: { html: string }) => sichtbar(m.html).split("Neue Bewerbung")[0].split(/(?<=[.?!])\s+/).map((x) => x.trim()).filter((x) => x.length > 25);
  const [s1, s2, s3] = [saetze(e1), saetze(e2), saetze(e3)];
  for (const x of s1) assert(!s2.includes(x) && !s3.includes(x), `doppelt: ${x}`);
  for (const x of s2) assert(!s3.includes(x), `doppelt: ${x}`);

  // Fehlende Angaben: Sätze ohne Lücke, nichts erfunden.
  const karg = { tagessatz: null, zeitraum: null, reisekosten: null };
  const ohne2 = erinnerungMail(k(), { stufe: "2", pk, angebot: karg, url, eingangMs: null, jetztMs });
  assertEquals(ohne2.betreff, "Soll Pflegekraft Maria zu Ihnen kommen?");
  assertStringIncludes(sichtbar(ohne2.html), "soll Maria K. die Betreuung bei Ihnen übernehmen?");
  const ohne3 = erinnerungMail(k(), { stufe: "letzte", pk, angebot: karg, url, eingangMs: null, jetztMs });
  assertStringIncludes(sichtbar(ohne3.html), "Maria K. hat sich für Ihre 24-Stunden-Pflege beworben. Vielleicht");
  assert(!sichtbar(ohne3.html).includes("am Montag"));
  const ohne1 = erinnerungMail(k(), { stufe: "1", pk: { name: "Maria K.", foto: null }, angebot: karg, url, eingangMs: null, jetztMs });
  assertEquals(ohne1.vorschau, "Maria hat sich für Ihre 24-Stunden-Pflege beworben.");
  // Anreise schon vorbei: die zweite Nachfrage nennt kein Datum.
  const spaet = erinnerungMail(k(), { stufe: "2", ...basis, jetztMs: Date.parse("2026-10-16T08:00:00Z") });
  assertEquals(spaet.betreff, "Soll Pflegekraft Maria zu Ihnen kommen?");
});

Deno.test("Anreise aus dem Zeitraum und Wochentag in Berliner Zeit (Registry #197)", () => {
  const jetzt = Date.parse("2026-10-01T10:00:00Z");
  assertEquals(anreiseAusZeitraum("15.10.2026 – 10.12.2026", jetzt), "15. Oktober");
  assertEquals(anreiseAusZeitraum("ab 01.12.2026", jetzt), "1. Dezember");
  assertEquals(anreiseAusZeitraum("01.10.2026 – 10.12.2026", jetzt), "1. Oktober", "heute zählt noch");
  assertEquals(anreiseAusZeitraum("30.09.2026 – 10.12.2026", jetzt), null, "gestern nicht mehr");
  assertEquals(anreiseAusZeitraum(null, jetzt), null);
  assertEquals(anreiseAusZeitraum("bald", jetzt), null);
  // 22:30 UTC am Sonntag ist in Berlin schon Montag (Sommerzeit, +2 h).
  assertEquals(wochentagBerlin(Date.parse("2026-09-27T22:30:00Z")), "Montag");
  assertEquals(wochentagBerlin(Date.parse("2026-09-28T09:00:00Z")), "Montag");
});

Deno.test("16 Reservierung beendet: eine oder mehrere Pflegekräfte", () => {
  const eine = reservierungBeendetMail(k(), ["Maria"]);
  pruefe("16", eine, "Stand Ihrer Suche ansehen", "goto=anfragen&m=rb");
  assertEquals(eine.betreff, "Marias Reservierung ist abgelaufen – Ihre Suche läuft weiter");
  assertStringIncludes(sichtbar(eine.html), "Passte Maria nicht?");
  const zwei = reservierungBeendetMail(k(), ["Maria", "Ewa"]);
  assertStringIncludes(sichtbar(zwei.html), "Bewerbungen von Maria und Ewa sind abgelaufen");
  const niemand = reservierungBeendetMail(k(), []);
  assertEquals(niemand.betreff, "Reservierung abgelaufen – Ihre Suche läuft weiter");
});

// ── Anreise (Registry #119) ─────────────────────────────────────────────────
const anreise = {
  name: "Ewa Lis", fotoCid: "foto-1", datum: "2026-10-12", von: "14:00", bis: "18:00", verkehrsmittel: "Minibus",
  strasse: "Musterstraße 12", plzOrt: "80687 München", geaendert: false,
};

function ohnePlatzhalter(name: string, m: KundenMail) {
  for (const f of [m.html, m.text, m.betreff, m.vorschau]) assert(!/undefined|NaN|\[object Object\]|null/.test(f), `${name}: Platzhalter`);
  assert(new TextEncoder().encode(m.html).length < 90_000, `${name}: zu groß`);
}

Deno.test("Anreise: Datum mit Wochentag, Zeitfenster", () => {
  assertEquals(anreiseDatum("2026-10-12"), "Montag, 12.10.2026");
  assertEquals(anreiseDatum("2026-10-18"), "Sonntag, 18.10.2026");
  assertEquals(anreiseZeit("14:00", "18:00"), "14–18 Uhr");
  assertEquals(anreiseZeit("09:30", "12:00"), "9:30–12 Uhr");
  assertEquals(anreiseZeit("14:00", null), "ab 14 Uhr");
  assertEquals(anreiseZeit("14:00", "14:00"), "14 Uhr");
});

Deno.test("Anreise: Mail wie die Vorlage", () => {
  const m = anreiseMail(k(), anreise);
  ohnePlatzhalter("anreise", m);
  assertEquals(m.betreff, "Anreisedaten Ihrer Pflegekraft – Montag, 12.10.2026");
  assertEquals(m.vorschau, "Ihre Anreisedaten: Montag, 12.10.2026, 14–18 Uhr.");
  const s = sichtbar(m.html);
  for (const t of [
    "Guten Tag Frau Müller,", "wir haben die Anreise Ihrer Pflegekraft organisiert.", "Ihre Anreisedaten", "Ewa Lis",
    "Musterstraße 12", "80687 München", "Hierhin wird Ewa gebracht.", "Minibus", "Montag, 12.10.2026,", "14–18 Uhr",
    "089 200 000 830", "Ansonsten melde ich mich nach der Anreise",
    "Ich wünsche Ihnen und Ewa einen guten Start.", "Marta Kapcio",
  ]) assertStringIncludes(s, t);
  assertStringIncludes(m.html, 'src="cid:foto-1"');
  assert(!s.includes("Hinweis") && !m.text.includes("Hinweis"), "Hinweis bleibt draußen (Michał 09.10.)");
  for (const t of ["Guten Tag Frau Müller,", "Verkehrsmittel: Minibus", "Ankunft: Montag, 12.10.2026, 14–18 Uhr", "Mit freundlichen Grüßen"]) {
    assertStringIncludes(m.text, t);
  }
});

Deno.test("Anreise: geänderte Daten → anderer Betreff und Einstieg", () => {
  const m = anreiseMail(k(), { ...anreise, geaendert: true });
  assertEquals(m.betreff, "Geänderte Anreisedaten Ihrer Pflegekraft – Montag, 12.10.2026");
  assertStringIncludes(m.vorschau, "Geänderte Anreisedaten:");
  assertStringIncludes(sichtbar(m.html), "die Anreisedaten Ihrer Pflegekraft haben sich geändert.");
});

Deno.test("Anreise: Verkehrsmittel auf Deutsch, Unbekanntes wie geliefert", () => {
  assertStringIncludes(sichtbar(anreiseMail(k(), { ...anreise, verkehrsmittel: "Sindbad" }).html), "Reisebus (Sindbad)");
  const selbst = sichtbar(anreiseMail(k(), { ...anreise, verkehrsmittel: "Own transport" }).html);
  assertStringIncludes(selbst, "Eigene Anreise");
  assertStringIncludes(selbst, "Hierhin reist Ewa selbst an.");
  assert(!selbst.includes("gebracht"));
  assertStringIncludes(sichtbar(anreiseMail(k(), { ...anreise, verkehrsmittel: "Zug" }).html), "Zug");
});

Deno.test("Anreise: ohne Adresse und Foto fallen die Zeilen weg", () => {
  const m = anreiseMail(k(), { ...anreise, strasse: null, plzOrt: null, fotoCid: null });
  ohnePlatzhalter("anreise-leer", m);
  const s = sichtbar(m.html);
  for (const t of ["Adresse", "Hierhin"]) assert(!s.includes(t), t);
  assert(!m.html.includes("cid:"));
  assert(!m.text.includes("Adresse:"));
});

Deno.test("Anreise: Text aus mamamia wird maskiert", () => {
  const m = anreiseMail(k(), { ...anreise, strasse: "Weg <b>1</b>" });
  assertStringIncludes(m.html, "Weg &lt;b&gt;1&lt;/b&gt;");
  assert(!m.html.includes("<b>1</b>"));
});

// ── Absage nach der Buchung (Registry #221) ─────────────────────────────────
Deno.test("Absage: Pflegekraft hat abgesagt", () => {
  const m = absageNachBuchungMail(k(), { name: "Anna K.", pflegekraftHatAbgesagt: true });
  ohnePlatzhalter("absage", m);
  assertEquals(m.betreff, "Wichtige Information: Ihre Pflegekraft hat leider abgesagt");
  const saetze = [
    "Guten Tag Frau Müller,",
    "Ihre Pflegekraft Anna K. hat leider abgesagt. Das hat auch uns überrascht.",
    "Wir suchen bereits eine neue Pflegekraft für Sie und melden uns, sobald wir einen Vorschlag haben. Sie müssen im Moment nichts tun.",
    "Bitte entschuldigen Sie die Unannehmlichkeiten.",
    "089 200 000 830",
    "Marta Kapcio",
  ];
  for (const t of saetze) {
    assertStringIncludes(lesbar(m.html), t);
    assertStringIncludes(m.text, t);
  }
  assert(!m.html.includes("/?token="), "kein Portal-Knopf");
  assert(!/\b(ich|mich|mir|mein\w*)\b/i.test(m.text), "durchgehend wir");
});

Deno.test("Absage: neutraler Wortlaut, wenn der Grund nicht bei der Pflegekraft lag", () => {
  const m = absageNachBuchungMail(k(), { name: "Anna K.", pflegekraftHatAbgesagt: false });
  assertEquals(m.betreff, "Wichtige Information: Ihre Pflegekraft kann leider nicht kommen");
  assertStringIncludes(m.text, "Ihre Pflegekraft Anna K. kann leider nicht zu Ihnen kommen. Das hat auch uns überrascht.");
  assert(!/abgesagt|Absage/.test(m.text + m.html + m.betreff));
});

Deno.test("Absage: ohne Namen und mit Sonderzeichen", () => {
  const ohne = absageNachBuchungMail(k(), { name: null, pflegekraftHatAbgesagt: true });
  ohnePlatzhalter("absage-ohne-name", ohne);
  assertStringIncludes(ohne.text, "Ihre Pflegekraft hat leider abgesagt.");
  assertStringIncludes(absageNachBuchungMail(k(), { name: "A <b>", pflegekraftHatAbgesagt: true }).html, "A &lt;b&gt;");
});

Deno.test("Absage-Mail fällt nur weg, wenn der Kunde nicht mehr will oder Ersatz gebucht ist, nie wegen einer Bewerbung", () => {
  const e = (event_type: string) => ({ event_type });
  assertEquals(absageMailAbbruch(false, []), null);
  assertEquals(absageMailAbbruch(true, []), "nicht_interessiert");
  assertEquals(absageMailAbbruch(false, [e("application_received"), e("caregiver_interest_shown")]), null);
  assertEquals(absageMailAbbruch(false, [e("application_received"), e("application_accepted_internal")]), "neue_buchung");
});

Deno.test("Absage-Mail: erst nach der Freigabe; ohne Freigabe wartet sie bis zum Anreisetag, mindestens 48 h", () => {
  const jetzt = new Date("2026-12-29T13:32:00Z");
  const meta = { abgesagt_am: "2026-12-29T13:02:00Z", anreise: "2027-01-08" };
  assertEquals(absageFreigabe(meta, jetzt), "warten");
  assertEquals(absageFreigabe({ ...meta, freigegeben: false }, new Date("2027-01-08T22:59:00Z")), "warten");
  assertEquals(absageFreigabe(meta, new Date("2027-01-08T23:00:00Z")), "abgelaufen");
  assertEquals(absageFreigabe({ ...meta, anreise: "2026-12-29" }, new Date("2026-12-31T13:00:00Z")), "warten");
  assertEquals(absageFreigabe({ ...meta, anreise: "2026-12-29" }, new Date("2026-12-31T13:02:00Z")), "abgelaufen");
  assertEquals(absageFreigabe({ ...meta, freigegeben: true }, jetzt), "senden");
  assertEquals(absageFreigabe(null, jetzt), "abgelaufen");
});
