/* Partnerprogramm (Registry #176) — ALLE sichtbaren Texte an EINER Stelle.
 *
 * ⚠️ ENTWURF. Wortlaut der Materialien 1:1 aus seo-reports/analysen/partnerprogramm-2026-11-29/
 * texte-final.md Teil B (Fassung 2). Werbe-Ideen, Oberfläche und Mails sind neu geschrieben.
 * Alles braucht noch den OpenAI-Check und Martins Freigabe; die Kennzeichnungsregeln stammen aus
 * dem Bedingungen-Entwurf (Ziffer 6.2), den der Anwalt prüft. Bis dahin steht das Programm auf
 * PARTNER_PROGRAMM=aus bzw. test (lib/partner-programm.ts).
 *
 * Schreibregeln: Partner „empfehlen“, nie „vermitteln“ (nur „Keine Vermittlungsgebühr“), Sie-Form,
 * „ca.“ statt Tilde, Absender nach außen Marta Kapcio. Telefon, Mail und Firma kommen aus
 * lib/company.ts. Ein Test prüft die Regeln (src/__tests__/partnerTexte.test.ts).
 *
 * Platzhalter in den Materialien: [LINK] = persönlicher Link, [CODE] = Partner-Code,
 * [NAME] = Name bzw. Firma des Partners. [NAME DES EMPFÄNGERS] füllt der Partner selbst.
 */
import { COMPANY } from './company';
import { AUSSCHLUSS_ERWEITERT, BETREUUNG_TAGE, FRIST_BUCHUNG_TAGE, LOGIN_LINK_MINUTEN, PRAEMIE_CENT, PROGRAMM_NAME, euro } from './partner-programm';

export const TEXTE_STAND = 'Entwurf 2026-11-29, Fassung 2 (texte-final.md) mit Nachbesserung 2026-11-30 (B5 „Was kostet das?“, Beschreibung mit Kennzeichnung, Ausschlüsse 3.1/3.3/3.6), OpenAI-Check und Freigabe Martin offen';
/** Solange true, zeigt der Partnerbereich über den Texten den Hinweis „Entwurf“. */
export const IST_ENTWURF = true;
/** Du-Fassung der WhatsApp-Nachricht (T5): erst nach Martins Freigabe sichtbar. */
export const DU_FASSUNG_FREIGEGEBEN = false;

const TEL = COMPANY.telefon;
const MAIL = COMPANY.email;
const PRAEMIE = euro(PRAEMIE_CENT);

// ─── Materialien (texte-final.md Teil B) ───────────────────────────────────

export const MATERIAL_REGELN: readonly string[] = [
  'Die Kennzeichnung bleibt drin und bleibt vorn: „Werbung“ am Anfang eines Beitrags, der Satz zur Vergütung vor Ihrem Link.',
  'Sie sagen nichts in unserem Namen zu: keine Preise, Rabatte, Termine.',
  'Sie schicken Texte nur an Menschen, die Sie nach Hilfe gefragt haben oder die zugestimmt haben, und posten nur in Gruppen, die Werbung erlauben.',
  'Flyer legen Sie nicht in Kliniken, Arztpraxen, Apotheken, Pflegeheimen oder bei Pflegediensten aus, und Sie bitten das Personal dort nicht, Ihren Link oder Flyer weiterzugeben.',
];

export type MaterialId = 'B1' | 'B1-du' | 'B2' | 'B3' | 'B4' | 'B5';

export interface Material {
  id: MaterialId;
  titel: string;
  /** Wann und wie der Partner den Text nutzt. */
  hinweis: string;
  betreff?: string;
  vorschau?: string;
  text: string;
}

const B1: Material = {
  id: 'B1',
  titel: 'WhatsApp-Nachricht',
  hinweis: 'Als Antwort an jemanden, der Sie nach einer Betreuung zu Hause gefragt hat.',
  text: `Sie hatten nach einer Betreuung zu Hause gefragt. Vorab: Ich bin Primundus-Partner und erhalte eine Vergütung, wenn Sie über meinen Link buchen.
Hier sehen Sie in 2 Minuten, was die Betreuung bei Primundus kostet und welche Pflegekräfte verfügbar sind:
[LINK]
Keine Vermittlungsgebühr, täglich kündbar, Bestpreisgarantie, 6× Testsieger DIE WELT. Fragen beantworten Marta Kapcio und ihr Team, täglich 8–20 Uhr: ${TEL}. Wenn Sie anrufen, nennen Sie bitte meinen Code [CODE].`,
};

const B1_DU: Material = {
  id: 'B1-du',
  titel: 'WhatsApp-Nachricht für Freunde (Du-Fassung)',
  hinweis: 'Für Freunde, mit denen Sie sich duzen.',
  text: `Du hattest nach einer Betreuung zu Hause gefragt. Vorab: Ich bin Primundus-Partner und bekomme eine Vergütung, wenn ihr über meinen Link bucht.
Hier siehst du in 2 Minuten, was die Betreuung bei Primundus kostet und welche Pflegekräfte verfügbar sind:
[LINK]
Keine Vermittlungsgebühr, täglich kündbar, Bestpreisgarantie, 6× Testsieger DIE WELT. Fragen beantworten Marta Kapcio und ihr Team, täglich 8–20 Uhr: ${TEL}. Wenn ihr anruft, nennt bitte meinen Code [CODE].`,
};

const B2: Material = {
  id: 'B2',
  titel: 'Facebook-Beitrag (Gruppe oder eigenes Profil)',
  hinweis: 'Erste Zeile „Werbung“; zusätzlich das Label „Bezahlte Partnerschaft“, wenn Facebook es anbietet. Nur in Gruppen, die Werbung erlauben.',
  text: `Werbung · Ich bin Partner von Primundus und erhalte eine Vergütung, wenn eine Familie über meinen Link bucht.

Betreuung zu Hause gesucht? Über diesen Link sehen Sie in 2 Minuten, was eine 24-Stunden-Betreuung bei Primundus kostet und welche Pflegekräfte verfügbar sind:
[LINK]

• Preis und Profile mit Foto sehen Sie, bevor Sie etwas unterschreiben.
• Keine Vermittlungsgebühr, täglich kündbar, Bestpreisgarantie.
• Die Betreuungskräfte sind bei Primundus angestellt. Anreise in 3 Tagen möglich.
• 6× Testsieger DIE WELT.

Fragen beantworten Marta Kapcio, Pflegeberaterin bei Primundus, und ihr Team: täglich 8–20 Uhr unter ${TEL}, auch per WhatsApp. Wenn Sie anrufen, nennen Sie bitte den Code [CODE].

Einzelheiten zu Ihrer Pflegesituation besprechen Sie am besten direkt mit ihr und ihrem Team und nicht hier in den Kommentaren.`,
};

const B3: Material = {
  id: 'B3',
  titel: 'E-Mail an Bekannte',
  hinweis: 'Nur an Menschen, die Sie nach Hilfe gefragt haben oder die zugestimmt haben.',
  betreff: 'Betreuung zu Hause: Preis und Pflegekräfte in 2 Minuten ansehen',
  vorschau: 'Sie hatten nach einer Betreuung gefragt. Hier ist der Link zu Primundus.',
  text: `Guten Tag [NAME DES EMPFÄNGERS],

Sie hatten mich nach einer Betreuung zu Hause gefragt. Ich empfehle Ihnen Primundus. Vorab ein Hinweis: Ich bin Partner von Primundus und erhalte eine Vergütung, wenn Sie über meinen Link buchen.

Über diesen Link sehen Sie in 2 Minuten, was die Betreuung für Ihre Situation kostet und welche Pflegekräfte verfügbar sind:
[LINK]

Was Sie bei Primundus erwartet:
• Preis und Profile mit Foto sehen Sie, bevor Sie etwas unterschreiben. Den Vertrag schließen Sie erst, wenn Sie eine Betreuungskraft ausgewählt haben.
• Keine Vermittlungsgebühr, täglich kündbar, Bestpreisgarantie.
• Die Betreuungskräfte sind bei Primundus angestellt. Anreise in 3 Tagen möglich.
• DIE WELT hat Primundus sechs Jahre in Folge ausgezeichnet.

Fragen zu Preis, Betreuungskraft und Vertrag beantworten Marta Kapcio, Pflegeberaterin bei Primundus, und ihr Team: täglich 8–20 Uhr unter ${TEL}, auch per WhatsApp, oder per E-Mail an ${MAIL}. Wenn Sie anrufen, nennen Sie bitte meinen Code [CODE].

Viele Grüße
[NAME]`,
};

const B4: Material = {
  id: 'B4',
  titel: 'Flyer-Text (A5)',
  hinweis: 'Für Ihr eigenes Geschäft oder zum persönlichen Weitergeben. Den QR-Code laden Sie oben herunter; er gehört neben das Partnerfeld. Keine Bewertungssterne im Druck.',
  text: `VORDERSEITE
24-STUNDEN-PFLEGE ZU HAUSE
Passende Pflegekräfte sofort finden.
Sehen Sie in 2 Minuten, was es kostet und welche Pflegekräfte verfügbar sind. Anreise in 3 Tagen möglich.

QR-Code scannen: Pflegekräfte & Preis ansehen

Empfohlen von [NAME] · Partner-Code [CODE]. [NAME] erhält von Primundus eine Vergütung, wenn Sie über diese Empfehlung buchen. Nennen Sie den Code, wenn Sie anrufen.

6× Testsieger
DIE WELT
Preis & Qualität

RÜCKSEITE
Warum Primundus?
Die persönliche Alternative zum Pflegeheim. Mit eigener Betreuungskraft, im eigenen Zuhause.
✓ Preis und Pflegekräfte sofort sehen
✓ Kein Vertrag vor Ihrer Auswahl
✓ Keine Vermittlungsgebühr
✓ Täglich kündbar, taggenau abgerechnet
✓ Bestpreisgarantie
✓ 6× Testsieger DIE WELT

So geht es:
1. QR-Code scannen und Fragen zur Betreuung beantworten.
2. Preis und Profile verfügbarer Pflegekräfte ansehen.
3. Betreuungskraft auswählen. Erst dann unterschreiben Sie.

Marta Kapcio, Ihre Ansprechpartnerin. Marta Kapcio und ihr Team erreichen Sie täglich 8–20 Uhr · ${TEL}, auch WhatsApp · ${MAIL}

${COMPANY.firma}, ${COMPANY.ort} · primundus.de`,
};

export interface AntwortPunkt {
  frage: string;
  antwort: string;
}

/** B5: Was sage ich, wenn jemand fragt? */
export const ANTWORTLISTE: readonly AntwortPunkt[] = [
  {
    frage: '„Was ist Primundus?“',
    antwort: `Eine Pflegeagentur für 24-Stunden-Pflege zu Hause. Eine Betreuungskraft wohnt mit im Haus und hilft im Alltag. Die Betreuungskräfte sind bei der ${COMPANY.firma} in ${COMPANY.ort} angestellt.`,
  },
  {
    frage: '„Was kostet das?“',
    // Nachbesserung 30.11.: Vergütungssatz VOR dem Link (Kopierknopf kopiert die Antwortliste als Ganzes).
    antwort: 'Vorab: Ich bin Primundus-Partner und erhalte eine Vergütung, wenn Sie über meinen Link buchen. Der Preis hängt von der Situation ab, zum Beispiel von den Deutschkenntnissen und den Nächten. Den Preis für Ihre Situation zeigt der Rechner in 2 Minuten: [LINK]. Pflegegeld, Entlastungsbudget und Steuerermäßigung können Ihren Eigenanteil senken; das erklären Ihnen Marta Kapcio und ihr Team.',
  },
  {
    frage: '„Bekommen Sie dafür Geld?“',
    antwort: `Ja. Bucht Ihre Familie über meinen Link und wird 4 Wochen betreut, zahlt mir Primundus ${PRAEMIE}. Ihr Preis ist derselbe wie ohne meinen Link.`,
  },
  {
    frage: '„Muss ich mich gleich festlegen?“',
    antwort: 'Nein. Der Rechner ist kostenlos und unverbindlich. Den Vertrag schließen Sie erst, wenn Sie eine Betreuungskraft ausgewählt haben, und er ist täglich kündbar.',
  },
  {
    frage: '„Wie schnell kann jemand kommen?“',
    antwort: 'Eine Anreise in 3 Tagen ist möglich. Den Termin klären Sie mit Marta Kapcio und ihrem Team.',
  },
  {
    frage: '„Ist das legal?“',
    antwort: `Ja. Die Betreuungskräfte sind bei der ${COMPANY.firma} angestellt und in Polen sozialversichert. Das belegt die A1-Bescheinigung.`,
  },
  {
    frage: '„Können Sie mir einen Rabatt geben oder etwas zusagen?“',
    antwort: `Das kann ich nicht. Zu Preis, Betreuungskraft und Vertrag sprechen Sie mit Marta Kapcio und ihrem Team: täglich 8–20 Uhr, ${TEL}, auch per WhatsApp. Nennen Sie meinen Code [CODE].`,
  },
];

export const ANTWORT_TIPP = 'Schreibt Ihnen jemand Einzelheiten zur Pflege (Krankheit, Pflegegrad), schicken Sie den Link und behalten Sie die Nachricht für sich. Stellen Sie keine Anfrage für die Familie und geben Sie keine Daten an Primundus weiter.';

const B5: Material = {
  id: 'B5',
  titel: 'Antwortliste: Was sage ich, wenn jemand fragt?',
  hinweis: 'Jede Antwort endet beim Link oder bei Marta Kapcio und ihrem Team. Sagen Sie nichts in unserem Namen zu.',
  text: [...ANTWORTLISTE.map((p) => `${p.frage}\n${p.antwort}`), `Tipp: ${ANTWORT_TIPP}`].join('\n\n'),
};

/** Reihenfolge im Partnerbereich. Die Du-Fassung nur nach Freigabe (T5). */
export function materialien(duFassung = DU_FASSUNG_FREIGEGEBEN): Material[] {
  return [B1, ...(duFassung ? [B1_DU] : []), B2, B3, B4, B5];
}

/** Persönliche Werte einsetzen. [NAME DES EMPFÄNGERS] bleibt für den Partner stehen. */
export function materialEinsetzen(text: string, werte: { link: string; code: string; name: string }): string {
  return text
    .replace(/\[LINK\]/g, werte.link)
    .replace(/\[CODE\]/g, werte.code)
    .replace(/\[NAME\]/g, werte.name);
}

// ─── Kennzeichnung (Bedingungen Ziffer 6.2, Entwurf) ───────────────────────

export const KENNZEICHNUNG_EINLEITUNG = 'Sie erhalten Geld, wenn eine Familie über Ihre Empfehlung bucht. Deshalb ist jede Empfehlung Werbung und wird gekennzeichnet. Ein „#ad“, „#sponsored“ oder ein Hinweis erst am Ende des Beitrags reicht nicht.';

export const KENNZEICHNUNG: readonly { kanal: string; regel: string }[] = [
  { kanal: 'Facebook, Instagram, Gruppen', regel: 'Das Wort „Werbung“ am Anfang des Beitrags, sichtbar vor „Mehr anzeigen“. Bietet das Netzwerk „Bezahlte Partnerschaft“ an, nutzen Sie es zusätzlich.' },
  { kanal: 'Website, Blog, Newsletter', regel: '„Werbung“ über dem Text oder direkt am Link, dazu ein Satz wie: „Wenn Sie über diesen Link buchen, erhalte ich von Primundus eine Vergütung.“' },
  { kanal: 'Videos und Stories', regel: '„Werbung“ gut lesbar im Bild, solange es um Primundus geht, und zu Beginn gesprochen.' },
  { kanal: 'WhatsApp, E-Mail, Nachrichten', regel: 'Der Satz zur Vergütung vor Ihrem Link, z. B. „Vorab: Ich bin Primundus-Partner und erhalte eine Vergütung, wenn Sie über meinen Link buchen.“' },
  { kanal: 'Flyer', regel: 'Der Satz zur Vergütung neben Ihrem QR-Code.' },
  { kanal: 'Gespräch', regel: 'Sagen Sie dazu, dass Sie für eine Buchung eine Vergütung erhalten.' },
];

// ─── Werbe-Ideen (neu, abgeleitet aus Teil B und meta-regeln.md) ───────────

export const WERBE_IDEEN: readonly { titel: string; text: string }[] = [
  { titel: 'Antwort im Bekanntenkreis', text: 'Fragt Sie jemand nach einer Betreuung zu Hause, schicken Sie die WhatsApp-Nachricht. Der Satz zur Vergütung steht schon vor dem Link.' },
  { titel: 'Beitrag in einer Gruppe', text: 'Posten Sie den Facebook-Beitrag nur in Gruppen, deren Regeln Werbung erlauben. „Werbung“ steht in der ersten Zeile.' },
  { titel: 'Eigene Website oder Blog', text: 'Setzen Sie Ihren Link mit dem Baustein unten. Er trägt „Werbung“ und den Satz zur Vergütung; der Link ist als bezahlter Link markiert (rel="sponsored").' },
  { titel: 'Flyer im eigenen Geschäft', text: 'Legen Sie den Flyer mit Ihrem QR-Code im eigenen Laden oder Büro aus oder geben Sie ihn persönlich weiter.' },
  { titel: 'Newsletter an Ihre Kunden', text: 'Nur an Empfänger, die Ihrem Newsletter zugestimmt haben. „Werbung“ steht über dem Abschnitt, der Satz zur Vergütung vor dem Link.' },
];

export const WERBE_GRENZEN: readonly string[] = [
  // Bedingungen 7.2 (eigene Texte nach 8.2). Der Satz enthält „vermittle“; partnerTexte.test.ts nimmt genau ihn aus.
  'Preise, Bewertungen, Auszeichnungen und Garantien nennen Sie nur im Wortlaut unserer Texte. Schreiben Sie nicht, Primundus vermittle Pflegekräfte: Die Betreuungskräfte sind bei Primundus angestellt.',
  'Bezahlte Anzeigen mit Ihrem Link, z. B. bei Google, Facebook oder Instagram, schalten Sie nur nach Absprache mit uns.',
  'Anzeigen auf das Wort „Primundus“ und Domains oder Profilnamen mit „Primundus“ sind nicht erlaubt.',
  'Ihren Code veröffentlichen Sie nicht auf Gutschein-, Cashback- oder Rabattportalen.',
];

/** HTML-Baustein für die eigene Website: „Werbung“ und Vergütungssatz vor dem Link, rel="sponsored". */
export function websiteBaustein(link: string): string {
  return `<p><strong>Werbung</strong> · Wenn Sie über diesen Link buchen, erhalte ich von Primundus eine Vergütung.<br>
<a href="${link}" rel="sponsored">24-Stunden-Pflege: Preis und Pflegekräfte in 2 Minuten ansehen</a></p>`;
}

// ─── Beschreibung von Primundus (B5 „Was ist Primundus?“, Punkte wie B2) ───
// Neu zusammengesetzt, NICHT in texte-final.md Teil B: braucht Freigabe. Der Kopierknopf kopiert die
// Kennzeichnung mit (bezahlte Werbung, § 5a Abs. 4 UWG).

export const BESCHREIBUNG = {
  kennzeichnung: 'Werbung · Ich bin Partner von Primundus und erhalte eine Vergütung, wenn Sie über meinen Link buchen.',
  hinweis: 'Nur mit der ersten Zeile verwenden, zum Beispiel zusammen mit dem Baustein für Ihre Website.',
  absatz: `Primundus ist eine Pflegeagentur für 24-Stunden-Pflege zu Hause. Eine Betreuungskraft wohnt mit im Haus und hilft im Alltag. Die Betreuungskräfte sind bei der ${COMPANY.firma} in ${COMPANY.ort} angestellt.`,
  punkte: [
    'Preis und Profile mit Foto sehen Sie, bevor Sie etwas unterschreiben.',
    'Keine Vermittlungsgebühr, täglich kündbar, Bestpreisgarantie.',
    'Die Betreuungskräfte sind bei Primundus angestellt. Anreise in 3 Tagen möglich.',
    '6× Testsieger DIE WELT.',
  ],
  kontakt: `Fragen beantworten Marta Kapcio, Pflegeberaterin bei Primundus, und ihr Team: täglich 8–20 Uhr unter ${TEL}, auch per WhatsApp.`,
} as const;

// ─── Stand je Anfrage (lib/partner-status.ts) ──────────────────────────────

export const STUFEN_TEXTE = {
  eingegangen: 'Eingegangen',
  in_beratung: 'In Beratung',
  gebucht: 'Gebucht',
  praemie_faellig: 'Prämie fällig',
  ausgezahlt: 'Ausgezahlt',
  keine_praemie: 'Keine Prämie',
  keine_praemie_bekannt: 'Keine Prämie: Diese Anfrage war uns bereits bekannt.',
  keine_praemie_bedingungen: 'Keine Prämie: zählt nach den Teilnahmebedingungen nicht.',
  keine_praemie_nicht_gebucht: `Keine Prämie: nicht innerhalb von ${FRIST_BUCHUNG_TAGE} Tagen gebucht.`,
  keine_praemie_beendet: `Keine Prämie: Betreuung vor dem ${BETREUUNG_TAGE}. Tag beendet.`,
  /** Ohne Zwischenstufen (A6): gleicher Satz für „nicht gebucht“ und „vor dem 28. Tag beendet“. */
  keine_praemie_neutral: `Keine Prämie: Innerhalb von ${FRIST_BUCHUNG_TAGE} Tagen kam keine Betreuung von 4 Wochen zustande.`,
  test: 'Test-Anfrage (zählt nicht)',
} as const;

// ─── Partnerbereich /partner ───────────────────────────────────────────────

export const ARTEN = [
  { wert: 'privatperson', label: 'Privatperson' },
  { wert: 'firma', label: 'Firma' },
  { wert: 'website', label: 'Website oder Blog' },
  { wert: 'gruppe', label: 'Gruppe (z. B. Facebook-Gruppe)' },
] as const;

/** Ausgeschlossene Gruppen, sichtbar über dem Häkchen „beruf“ (Bedingungen 3.1 a–e im Wortlaut von
 *  texte-final.md Abschnitt 7; 3.3 nach Vorschlag E4, Schalter AUSSCHLUSS_ERWEITERT). Die Liste geht
 *  mit in den Zustimmungsnachweis. Ein Test prüft, dass jede Gruppe aus 3.1 vorkommt. */
export const AUSSCHLUSS_TITEL = 'Nicht teilnehmen können, auch für Empfehlungen im privaten Umfeld:';
export const AUSSCHLUSS_3_1: readonly string[] = [
  'Ärztinnen und Ärzte',
  'examinierte Pflegefachkräfte',
  'Mitarbeitende von Sozialdiensten und Entlassmanagement in Kliniken und Reha-Kliniken',
  'Pflegeberaterinnen und Pflegeberater der Pflegekassen, der Pflegestützpunkte und von compass sowie alle, die beruflich Beratungsbesuche bei Pflegegeld-Empfängern machen',
  'Mitarbeitende von Pflege- und Krankenkassen',
];
/** Bedingungen 3.3 (Vorschlag, MARTIN ENTSCHEIDET E4 / ANWALT PRÜFT A1). */
export const AUSSCHLUSS_3_3: readonly string[] = [
  'andere Heilberufe mit staatlich geregelter Ausbildung, z. B. Zahnärzte, Apotheker, Psychotherapeuten, Physio- und Ergotherapeuten, Logopäden, Hebammen, Pflegehilfs- und Pflegeassistenzkräfte',
  'ambulante Pflegedienste, Pflegeheime und Tagespflegen',
  'selbstständige Pflegeberaterinnen und Pflegeberater, auch ohne Auftrag einer Kasse',
  'Gutachterinnen und Gutachter des Medizinischen Dienstes, Mitarbeitende von Sozialämtern und anderen Behörden',
  'rechtliche Betreuer und Bevollmächtigte, soweit sie die Menschen empfehlen, die sie vertreten',
  'Mitarbeitende von Primundus, auch Betreuungskräfte im Einsatz',
  'Vermittlungsagenturen, Vergleichs- und Anfrageportale, Callcenter und Adresshändler',
];
export function ausschlussGruppen(erweitert = AUSSCHLUSS_ERWEITERT): string[] {
  return [...AUSSCHLUSS_3_1, ...(erweitert ? AUSSCHLUSS_3_3 : [])];
}

/** Die vier Pflicht-Häkchen (Bedingungen 3.4: Gruppen aus 3.1, 3.3 und 3.6). Genau diese Texte und
 *  die Liste darüber landen als Nachweis in partners.zustimmung. */
export const HAEKCHEN = {
  bedingungen: 'Ich habe die Teilnahmebedingungen gelesen und stimme ihnen zu.',
  beruf: 'Ich gehöre keiner der oben genannten Gruppen an.',
  kunde: 'Ich bin weder Kundin oder Kunde von Primundus noch Angehörige oder Angehöriger einer Kundin oder eines Kunden.',
  volljaehrig: 'Ich bin volljährig.',
} as const;

export const UI = {
  seitenTitel: `${PROGRAMM_NAME}: Partnerbereich`,
  entwurf: 'Entwurf: Diese Texte sind noch nicht freigegeben.',
  reiterAnmelden: 'Anmelden',
  reiterWerden: 'Partner werden',
  loginEinleitung: `Geben Sie Ihre E-Mail-Adresse ein. Wir schicken Ihnen einen Anmeldelink, der ${LOGIN_LINK_MINUTEN} Minuten gilt.`,
  loginKnopf: 'Anmeldelink senden',
  loginGesendet: 'Wenn die Adresse bei uns angemeldet ist, kommt der Link in wenigen Minuten. Schauen Sie auch im Spam-Ordner nach.',
  anmeldungEinleitung: 'Melden Sie sich an. Wir prüfen Ihre Anmeldung und schalten Ihren Zugang frei. Danach finden Sie hier Ihren Link, Ihren Code, Ihren QR-Code und fertige Texte.',
  feldName: 'Name bzw. Firma',
  feldEmail: 'E-Mail-Adresse',
  feldArt: 'Sie empfehlen als',
  bedingungenLink: 'Teilnahmebedingungen lesen',
  bedingungenFehlen: 'Die Teilnahmebedingungen werden noch veröffentlicht.',
  kundenHinweis: 'Kundinnen und Kunden von Primundus und ihre Angehörigen nehmen an diesem Programm nicht teil.',
  anmeldungKnopf: 'Partner-Link anfordern',
  datenschutzVor: 'Was wir mit Ihrem Namen und Ihrer E-Mail-Adresse tun, steht in unserer',
  datenschutzLink: 'Datenschutzerklärung',
  impressum: 'Impressum',
  datenschutz: 'Datenschutz',
  anmeldungGesendet: `Danke. Bitte bestätigen Sie Ihre Adresse: Wir haben Ihnen einen Link geschickt, der ${LOGIN_LINK_MINUTEN} Minuten gilt.`,
  fehlerAllgemein: 'Das hat gerade nicht geklappt. Bitte versuchen Sie es in einigen Minuten noch einmal.',
  nichtMoeglich: 'Die Anmeldung ist derzeit nicht möglich. Bitte versuchen Sie es später noch einmal.',
  sicherheitspruefung: 'Die Sicherheitsprüfung ist fehlgeschlagen. Bitte laden Sie die Seite neu.',
  wartetTitel: 'Ihre Anmeldung wird geprüft',
  wartetText: 'Sobald wir Ihren Zugang freigeschaltet haben, bekommen Sie eine E-Mail. Danach finden Sie hier Ihren Link, Ihren Code und die Materialien.',
  hallo: (name: string) => `Guten Tag, ${name}`,
  linkTitel: 'Ihr Partner-Link',
  codeTitel: 'Ihr Partner-Code',
  kopieren: 'Kopieren',
  kopiert: 'Kopiert',
  qrLaden: 'QR-Code herunterladen (PNG)',
  linkTesten: 'Link testen',
  testErklaerung: 'Öffnet den Kostenrechner mit Ihrem Link im Testmodus. Füllen Sie ihn aus und senden Sie ab: In Ihrer Liste erscheint eine Test-Anfrage, an Primundus geht nichts. Der Klick zählt als Test.',
  zaehlerTitel: 'Ihre Zahlen',
  zaehler: {
    klicks: 'Klicks',
    testKlicks: 'Test-Klicks',
    anfragen: 'Anfragen',
    testAnfragen: 'Test-Anfragen',
    gebucht: 'Gebucht',
    faellig: 'Prämie fällig',
    ausgezahlt: 'Ausgezahlt',
  },
  anfragenTitel: 'Anfragen über Ihren Link',
  anfragenLeer: 'Noch keine Anfrage über Ihren Link.',
  spalteDatum: 'Datum',
  spalteNummer: 'Nummer',
  spalteStand: 'Stand',
  anfragenDatenschutz: 'Namen, Adressen und Angaben zur Pflege sehen Sie hier nicht. Sie sehen nur Datum, Nummer und Stand der Anfrage.',
  praemieRegel: `${PRAEMIE} erhalten Sie für jede neue Familie, die innerhalb von ${FRIST_BUCHUNG_TAGE} Tagen nach ihrer Anfrage bucht, 4 Wochen betreut wird und die Rechnungen für diese 4 Wochen bezahlt hat. Die Auszahlung gibt unser Team frei.`,
  materialienLink: 'Texte und Materialien',
  zurUebersicht: 'Zur Übersicht',
  abmelden: 'Abmelden',
  materialienTitel: 'Texte und Materialien',
  materialienEinleitung: 'Ihr Link und Ihr Code sind schon eingesetzt. Kopieren Sie einen Text und schicken oder posten Sie ihn so, wie er ist.',
  regelnTitel: 'Vier Regeln für alle Materialien',
  kennzeichnungTitel: 'So kennzeichnen Sie Ihre Empfehlung',
  ideenTitel: 'Ideen für Ihre Empfehlung',
  grenzenTitel: 'Bitte nicht',
  bausteinTitel: 'Baustein für Ihre Website',
  beschreibungTitel: 'Primundus in wenigen Sätzen',
  textKopieren: 'Text kopieren',
  betreffLabel: 'Betreff',
  vorschauLabel: 'Vorschauzeile',
  kontaktZeile: `Fragen zum Partnerprogramm? Marta Kapcio und ihr Team, täglich 8–20 Uhr: ${TEL} · ${MAIL}`,
} as const;

// ─── Testmodus im Rechner ──────────────────────────────────────────────────

export const TESTMODUS = {
  banner: (code: string) => `Testmodus: Ihr Partner-Code ${code} wurde erkannt.`,
  hinweis: 'Im Testmodus geht keine Anfrage an Primundus. Wenn Sie absenden, erscheint eine Test-Anfrage in Ihrem Partnerbereich.',
  sendet: 'Test-Anfrage wird angelegt …',
  angelegt: (kennung: string) => `Test-Anfrage ${kennung} angelegt. Sie steht jetzt in Ihrem Partnerbereich.`,
  zumBereich: 'Zum Partnerbereich',
  limit: 'Für heute sind genug Test-Anfragen angelegt. Morgen geht es wieder.',
  fehler: 'Die Test-Anfrage hat nicht geklappt. Bitte laden Sie die Seite neu.',
  /** Antwort 409 von /api/angebot-anfordern (Testmodus, kein Lead). */
  sperre: 'Im Testmodus geht keine Anfrage an Primundus.',
} as const;

// ─── Seiten der Anmeldelinks (/api/partner/anmelden) ───────────────────────

export const ANMELDE_SEITE = {
  titel: 'Im Partnerbereich anmelden',
  text: 'Tippen Sie auf den Knopf, um sich anzumelden.',
  knopf: 'Jetzt anmelden',
  ungueltigTitel: 'Link ungültig',
  ungueltigText: `Dieser Anmeldelink ist abgelaufen oder wurde schon benutzt. Er gilt ${LOGIN_LINK_MINUTEN} Minuten und einmal. Fordern Sie im Partnerbereich einen neuen Link an.`,
  gesperrtTitel: 'Zugang gesperrt',
  gesperrtText: `Ihr Partnerzugang ist gesperrt. Fragen beantworten Marta Kapcio und ihr Team: ${TEL} · ${MAIL}`,
  fehlerTitel: 'Fehler',
  zurSeite: 'Zum Partnerbereich',
} as const;

// ─── Mails (lib/partner-mails.ts) ──────────────────────────────────────────

export const MAIL_TEXTE = {
  gruss: 'Viele Grüße\nMarta Kapcio und ihr Team',
  grund: `Sie erhalten diese E-Mail, weil Sie sich für das ${PROGRAMM_NAME} angemeldet haben.`,
  anmeldelink: {
    betreff: `Ihr Anmeldelink zum ${PROGRAMM_NAME}`,
    vorschau: 'Ein Klick meldet Sie im Partnerbereich an.',
    text: `mit diesem Link melden Sie sich im Partnerbereich an. Er gilt ${LOGIN_LINK_MINUTEN} Minuten und einmal.`,
    knopf: 'Im Partnerbereich anmelden',
    ignorieren: 'Haben Sie keinen Link angefordert? Dann ignorieren Sie diese E-Mail.',
  },
  freigeschaltet: {
    betreff: 'Ihr Partnerzugang ist freigeschaltet',
    vorschau: 'Ihr Link, Ihr Code und fertige Texte liegen im Partnerbereich.',
    text: (code: string) => `Ihr Partnerzugang ist freigeschaltet. Ihr Partner-Code lautet ${code}. Ihren Link, Ihren QR-Code und fertige Texte finden Sie im Partnerbereich.`,
    knopf: 'Zum Partnerbereich',
  },
  neueAnfrage: {
    betreff: 'Neue Anfrage über Ihren Partner-Link',
    vorschau: 'Den Stand sehen Sie im Partnerbereich.',
    text: (kennung: string, tag: string) => `eine neue Anfrage über Ihren Link ist eingegangen (Nummer ${kennung}, ${tag}). Den Stand sehen Sie im Partnerbereich.`,
    knopf: 'Zum Partnerbereich',
  },
  praemieFaellig: {
    betreff: 'Ihre Prämie ist fällig',
    vorschau: 'Für die Auszahlung meldet sich unser Team bei Ihnen.',
    text: (kennung: string, betrag: string) => `für die Anfrage ${kennung} ist Ihre Prämie von ${betrag} fällig. Für die Auszahlung melden sich Marta Kapcio und ihr Team bei Ihnen.`,
    knopf: 'Zum Partnerbereich',
  },
  teamAnmeldung: {
    betreff: (name: string) => `Neue Partner-Anmeldung: ${name}`,
    text: 'Neue Anmeldung zum Partnerprogramm, die E-Mail-Adresse ist bestätigt. Bitte im Admin prüfen und freischalten oder sperren.',
    knopf: 'Im Admin öffnen',
  },
} as const;
