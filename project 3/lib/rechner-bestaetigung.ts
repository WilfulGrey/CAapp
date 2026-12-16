/* Registry #207: Wer den Rechner mit einer E-Mail-Adresse abschickt, zu der es schon ein Kundenportal gibt,
   bestätigt erst das Postfach: Link in der Mail ODER der 4-stellige Code aus derselben Mail. Vorher gab die
   Antwort jedem, der die Adresse kannte, den Portal-Schlüssel zurück (offen seit Registry #107).

   Diese Datei ist frei von Server-Importen: Rechner (Client), Route und Tests teilen Status und Wortlaut. */

export type BestaetigungStatus =
  | 'gesendet'            // Mail mit Link + Code ist raus
  | 'warten'              // letzte Mail ist jünger als eine Minute, keine neue
  | 'einwilligung_noetig' // Kunde hat Mails abbestellt: erst fragen, dann senden
  | 'code_falsch'
  | 'code_abgelaufen'
  | 'gesperrt'            // fünf falsche Versuche auf diesen Code
  | 'zu_viele'            // fünf Codes in einer Stunde oder zehn an einem Tag
  | 'mail_fehler'
  | 'nicht_moeglich'      // Vermittler-Lead: der Portal-Link geht nie an den Partner
  | 'fehler';

export const CODE_LAENGE = 4;
export const CODE_MINUTEN = 15;
export const CODES_JE_STUNDE = 5;
export const CODES_JE_TAG = 10;
export const NEUER_CODE_NACH_SEKUNDEN = 60;
/** Marke im Portal-Link der Bestätigungsmail (`&m=best`): Die Bridge prüft damit, ob eine Abmeldung endet. */
export const MAIL_MARKE = 'best';

/** Nur Ziffern, genau vier — sonst leer. Zahlen zählen nicht: `0042` käme als 42 an. */
export function codeSauber(eingabe: unknown): string {
  if (typeof eingabe !== 'string') return '';
  const ziffern = eingabe.replace(/\D/g, '');
  return ziffern.length === CODE_LAENGE ? ziffern : '';
}

/** In diesen Zuständen liegt eine Mail mit Code im Postfach — nur dann sagt das Fenster das auch. */
export const MAIL_IST_DA: BestaetigungStatus[] = ['gesendet', 'warten', 'code_falsch', 'code_abgelaufen', 'gesperrt', 'zu_viele'];
/** In diesen Zuständen gibt es keinen neuen Versand. */
export const OHNE_NEUEN_VERSAND: BestaetigungStatus[] = ['zu_viele', 'nicht_moeglich'];

// „E\u2011Mail“ mit geschütztem Bindestrich (U+2011): Am schmalen Handy bräche das Wort sonst am Strich um.
// Telefon mit Zeiten wie im Kundenportal („089 200 000 830 (täglich 8–20 Uhr)“).
const TELEFON = '089 200 000 830 (täglich 8–20\u00A0Uhr)';
const FRAGE = 'Sind Sie einverstanden, dass Primundus Ihnen wieder E\u2011Mails zu Ihrer Anfrage schickt, zum Beispiel Ihr Angebot und Bewerbungen von Pflegekräften?';
const JA = 'Ja, E\u2011Mails wieder erlauben';

/** Einwilligung nach Art. 7 DSGVO: protokolliert wird genau die gezeigte Frage und der getippte Knopf. */
export const MAIL_EINWILLIGUNG = { version: '2026-12', text: FRAGE, knopf: JA };

export const BESTAETIGUNG_TEXTE = {
  titel: 'Bitte bestätigen Sie Ihre neue Anfrage',
  bekannt: (email: string) => `Zu ${email} gibt es bereits ein Kundenportal.`,
  mailDa: `Wir haben Ihnen eine E\u2011Mail mit einem Link und einem ${CODE_LAENGE}\u2011stelligen Code geschickt. Öffnen Sie den Link in der E\u2011Mail oder geben Sie den Code hier ein. Dann übernehmen wir Ihre neuen Angaben.`,
  spam: 'Keine E\u2011Mail da? Bitte schauen Sie auch im Spam\u2011Ordner nach.',
  feld: 'Code aus der E\u2011Mail',
  knopf: 'Code bestätigen',
  erneut: 'Neuen Code senden',
  nochmalSenden: 'E\u2011Mail noch einmal senden',
  abbrechen: 'Abbrechen',

  einwilligungTitel: 'Dürfen wir Ihnen wieder E\u2011Mails schicken?',
  einwilligung: 'Sie erhalten derzeit keine E\u2011Mails von uns. Zum Bestätigen schicken wir Ihnen einen Link und einen Code per E\u2011Mail.',
  einwilligungFrage: FRAGE,
  einwilligungKnopf: JA,
  einwilligungTelefon: `Oder rufen Sie uns an: ${TELEFON}.`,
  /** Nach „Neuen Code senden“, wenn wirklich eine neue Mail rausging. */
  neuGesendet: 'Wir haben Ihnen eine neue E\u2011Mail geschickt. Es gilt nur der Code aus der neuesten E\u2011Mail.',
  hinweis: {
    warten: 'Die E\u2011Mail ist unterwegs. Einen neuen Code können Sie in einer Minute anfordern.',
    code_falsch: 'Der Code stimmt nicht. Bitte prüfen Sie die Ziffern. Es gilt nur der Code aus der neuesten E\u2011Mail.',
    code_abgelaufen: 'Der Code ist abgelaufen. Bitte fordern Sie einen neuen an.',
    gesperrt: 'Der Code wurde zu oft falsch eingegeben. Bitte fordern Sie einen neuen Code an.',
    zu_viele: `Wir haben Ihnen schon mehrere E\u2011Mails geschickt. Bitte nutzen Sie den Code oder den Link aus der neuesten E\u2011Mail oder rufen Sie uns an: ${TELEFON}.`,
    mail_fehler: `Die E\u2011Mail konnte gerade nicht verschickt werden. Bitte versuchen Sie es gleich noch einmal oder rufen Sie uns an: ${TELEFON}.`,
    nicht_moeglich: `Bitte rufen Sie uns an: ${TELEFON}. Wir helfen Ihnen gern weiter.`,
    fehler: `Das hat leider nicht geklappt. Bitte versuchen Sie es noch einmal oder rufen Sie uns an: ${TELEFON}.`,
  } as Partial<Record<BestaetigungStatus, string>>,
};
