// Pflegesituation (Fassung 12/2026): Fragen, Antwortlisten und Regeln des Bogens, ohne Darstellung.
// Die Auswahl-WERTE bestehender Fragen bleiben, wie Mapper und mamamia sie kennen; neue Wortlaute sind nur Anzeige
// (`…_ANZEIGE`). Neue Fragen haben eigene Schlüssel und speichern lesbaren Text.
import type { PatientForm } from './shared';
import type { MamamiaCustomer } from '../../lib/mamamia/types';
import { mapMamamiaCustomerToPatientForm, standDerBeraterin } from '../../lib/mamamia/mappers';

// ── Seiten ─────────────────────────────────────────────────────────────────
// Vier Seiten wie im Bogen davor (08.12.2026; die Fassung mit acht Schritten ging nie live). Die Nummer steht auch in den
// Messpunkten (`schritt`, `patient_form_step`).
export const S_PERSON = 0;
export const S_PFLEGE = 1;
export const S_ZUHAUSE = 2;
export const S_WUNSCH = 3;
export const SEITEN: readonly number[] = [S_PERSON, S_PFLEGE, S_ZUHAUSE, S_WUNSCH];

const hat = (v: string | undefined) => !!v && v.trim() !== '';

/** Wie die Fragen die Kraft nennen (Wortlaut des abgestimmten Fragebogens). */
export const KRAFT = 'Betreuungskraft';

/** Der Abschnitt „Nacht“ entfällt, wenn dort nur die feste Antwort aus der Anfrage stünde (eine Person, keine Nachteinsätze). */
export const nachtOffen = (p: PatientForm): boolean => p.anzahl === '2' || (hat(p.nacht) && p.nacht !== 'Nein');

// ── Listen als Text ────────────────────────────────────────────────────────
// Mehrfachantworten stehen als lesbarer Text im Feld: neue Fragen mit „; “ (Antworten enthalten Kommas),
// `hilfsmittel`, `tiere` und `ausstattung` mit „, “ (wie `hilfsmittel` seit dem SA-Abgleich).
export const liste = (text: string | undefined, trenner: ',' | ';' = ';'): string[] =>
  (text ?? '').split(trenner).map(s => s.trim()).filter(Boolean);
export const alsText = (werte: string[], trenner: ',' | ';' = ';'): string => werte.join(`${trenner} `);

// ── Geburtsjahr ────────────────────────────────────────────────────────────
export const GEBURTSJAHR_MIN = 1920;
export const GEBURTSJAHR_MAX = 2010;
export const GEBURTSJAHR_START_ALTER = 75;

/** Birth years for the list, newest first, split at the year the list opens on (this year minus 75). */
export function geburtsjahre(diesesJahr: number): { juenger: string[]; aelter: string[] } {
  const start = Math.min(GEBURTSJAHR_MAX, Math.max(GEBURTSJAHR_MIN, diesesJahr - GEBURTSJAHR_START_ALTER));
  const jahre = (von: number, bis: number) => Array.from({ length: Math.max(0, von - bis + 1) }, (_, i) => String(von - i));
  return { juenger: jahre(GEBURTSJAHR_MAX, start + 1), aelter: jahre(start, GEBURTSJAHR_MIN) };
}

/** Heading above one person's questions (couples only): the form does not know which of the two comes first. */
export const personName = (i: number): string => `Person ${i + 1}`;

// ── Fragen der Beraterin (nicht im Kundenbogen, Martin 08. und 09.12.2026) ─
// Der Kundenbogen fragt nur, was der Kunde ohne Nachdenken antippen kann; den Rest nimmt die Beraterin im Gespräch auf.
// Die Listen bleiben hier, weil der Mapper diese Antworten weiter nach mamamia schreibt, wenn sie im Bogen stehen.
// Seit 08.12.: Anlass, Hilfe im Alltag, Hilfsmittel, Raucherhaushalt. Seit 09.12.: wer die betreute Person ist, wer außerdem
// im Haushalt lebt, wie genau gehoben wird, Alltag bei Demenz, Erkrankungen, medizinische Besonderheiten, Hilfe in der
// Nacht, Ausstattung der Unterkunft, wo die Kontaktperson wohnt, wer einkauft. Dritte Runde 09.12.: Größe, Pflegedienst,
// Familie in der Nähe, Aufgaben, Einkäufe (Ja/Nein) und sonstige Wünsche.
export const FUER_WEN = ['Meine Mutter', 'Mein Vater', 'Meine Partnerin / mein Partner', 'Ich selbst', 'Eine andere Person'];
export const MITBEWOHNER = ['Ehe- oder Lebenspartner(in)', 'Ich selbst', 'Tochter', 'Sohn', 'Schwester', 'Bruder', 'Andere'];
export const TRANSFER = [
  'Schafft es allein', 'Mit leichter Hilfe (Hand reichen)', 'Muss gestützt und angehoben werden, hilft mit',
  'Muss vollständig gehoben werden', 'Nur mit Patientenlifter',
];
const TRANSFER_SCHWER = TRANSFER.slice(2);
/** Das Ja/Nein zu „Heben erforderlich?“, das zu einer Antwort aus `TRANSFER` gehört ('' ohne Antwort). */
export const hebenAus = (transfer: string): 'Ja' | 'Nein' | '' =>
  !hat(transfer) ? '' : TRANSFER_SCHWER.includes(transfer) ? 'Ja' : 'Nein';
export const VERHALTEN = [
  'Fragt oft nach Tag oder Uhrzeit', 'Findet sich in der Wohnung nicht zurecht', 'Erkennt Angehörige nicht immer', 'Möchte weglaufen',
  'Wehrt sich bei der Körperpflege', 'Wird laut oder schimpft', 'Wird handgreiflich', 'Beschuldigt andere, z. B. des Diebstahls',
  'Sieht Dinge, die nicht da sind', 'Nichts davon',
];
export const BESONDERHEITEN = ['Nichts davon', 'Dauerkatheter', 'Stoma', 'Magensonde', 'Sauerstoff', 'Offene Wunde / Dekubitus'];
export const AUSSTATTUNG = ['Eigenes Bad', 'Eigenes WC', 'Eigene Küche', 'WLAN', 'Fernseher', 'Waschmaschine'];
export const FAMILIE_WO = ['Im selben Haus', 'Im selben Ort', 'Bis 20 km', 'Weiter weg'];
/** Das Ja/Nein zu „Familie in der Nähe (bis 20 km)“, das zu einer Antwort aus `FAMILIE_WO` gehört. */
export const familieNaheAus = (wo: string): 'Ja' | 'Nein' | '' => (!hat(wo) ? '' : wo === 'Weiter weg' ? 'Nein' : 'Ja');
export const EINKAUF_WER = ['Die Betreuungskraft', 'Die Familie', 'Lieferdienst'];
/** Das Ja/Nein zu „Muss die Betreuungskraft Einkäufe erledigen?“, das zu einer Antwort aus `EINKAUF_WER` gehört. */
export const einkaeufeAus = (wer: string): 'Ja' | 'Nein' | '' => (!hat(wer) ? '' : wer === 'Die Betreuungskraft' ? 'Ja' : 'Nein');
export const GRUENDE = [
  'Nach einem Sturz oder Knochenbruch', 'Nach einem Schlaganfall', 'Nach einem Krankenhausaufenthalt', 'Die Demenz nimmt zu',
  'Wird mit dem Alter schwächer', 'Die bisherige Pflegeperson schafft es nicht mehr', 'Anderer Grund',
];
export const HILFE_ZEILEN = [
  { k: 'waschen', l: 'Waschen / Duschen' }, { k: 'anziehen', l: 'An- und Ausziehen' }, { k: 'toilette', l: 'Toilettengang' },
  { k: 'essen', l: 'Essen' }, { k: 'trinken', l: 'Trinken' },
] as const;
export const HILFE_STUFEN = ['Selbst', 'Mit Erinnerung', 'Etwas Hilfe', 'Volle Hilfe'];
/** „Waschen / Duschen: Etwas Hilfe; Essen: Selbst“ aus { 'Waschen / Duschen': 'Etwas Hilfe', … } */
export function hilfeSchreiben(werte: Record<string, string>): string {
  return alsText(HILFE_ZEILEN.filter(z => hat(werte[z.l])).map(z => `${z.l}: ${werte[z.l]}`));
}
export const HILFSMITTEL = ['Pflegebett', 'Rollator', 'Rollstuhl', 'Patientenlifter', 'Toilettenstuhl', 'Duschstuhl', 'Treppenlift', 'Hausnotruf'];
export const RAUCHER_HAUSHALT = ['Nein', 'Ja, nur draußen', 'Ja'];

// ── Mobilität & Pflege ─────────────────────────────────────────────────────
export const MOBILITAET = ['Vollständig mobil', 'Am Gehstock', 'Rollatorfähig', 'Rollstuhlfähig', 'Bettlägerig'];
export const MOBILITAET_ANZEIGE: Record<string, string> = {
  'Vollständig mobil': 'Läuft ohne Hilfe', 'Selbstständig mobil': 'Läuft ohne Hilfe', 'Am Gehstock': 'Läuft mit Gehstock',
  'Rollatorfähig': 'Läuft mit Rollator', 'Rollstuhlfähig': 'Sitzt im Rollstuhl', 'Bettlägerig': 'Ist bettlägerig',
};
/** „Heben erforderlich?“ stellt sich nur, wenn die Person nicht ohne Hilfe läuft. */
export const nichtMobil = (m: string | undefined): boolean => hat(m) && m !== 'Vollständig mobil' && m !== 'Selbstständig mobil';

export const INKONTINENZ = ['Nein', 'Harninkontinenz', 'Stuhlinkontinenz', 'Beides'];
// Die Frage heißt „Kann die Person Blase und Darm kontrollieren?“, darum steht bei „keine Inkontinenz“ ein „Ja“.
export const INKONTINENZ_ANZEIGE: Record<string, string> = {
  Nein: 'Ja', Harninkontinenz: 'Blase nicht immer', Stuhlinkontinenz: 'Darm nicht immer', Beides: 'Beides nicht immer',
};

// ── Gesundheit & Gedächtnis ────────────────────────────────────────────────
export const DEMENZ = ['Nein', 'Vergesslich', 'Leichtgradig', 'Mittelgradig', 'Schwer'];
export const DEMENZ_ANZEIGE: Record<string, string> = {
  Nein: 'Keine Auffälligkeiten', Vergesslich: 'Etwas vergesslich', Leichtgradig: 'Leichte Demenz',
  Mittelgradig: 'Mittlere Demenz', Schwer: 'Schwere Demenz',
};
export const istDemenz = (d: string | undefined): boolean => d === 'Leichtgradig' || d === 'Mittelgradig' || d === 'Schwer';
export const istAuffaellig = (d: string | undefined): boolean => hat(d) && d !== 'Nein';

// ── Tag & Nacht ────────────────────────────────────────────────────────────
// Antworten wie bisher (mamamia-Stufen); nur die Anzeige folgt der neuen Frage „Wie oft muss nachts jemand aufstehen?“.
export const NACHT = ['Nein', 'Bis zu 1 Mal', '1–2 Mal', 'Mehr als 2'];
export const NACHT_ANZEIGE: Record<string, string> = {
  Nein: 'Nie', Gelegentlich: 'Nicht jede Nacht', 'Mehr als 2': 'Mehr als 2 Mal',
};

// ── Haushalt & Aufgaben ────────────────────────────────────────────────────
export const TIERE = ['Keine', 'Hund', 'Katze', 'Andere'];
export const AUFGABE_AUTO = 'Autofahren';
export const AUFGABE_SPAZIEREN = 'Spaziergänge';

// ── Wohnen & Unterkunft ────────────────────────────────────────────────────
export const LAGE = ['Großstadt', 'Kleinstadt', 'Dorf/Land'];
export const WOHNFORM = ['Einfamilienhaus', 'Wohnung in Mehrfamilienhaus', 'Andere'];
export const WOHNFORM_ANZEIGE: Record<string, string> = { Einfamilienhaus: 'Haus', 'Wohnung in Mehrfamilienhaus': 'Wohnung' };
export const UNTERBRINGUNG = ['Zimmer in den Räumlichkeiten', 'Gesamter Bereich'];
export const UNTERBRINGUNG_ANZEIGE: Record<string, string> = {
  'Zimmer in den Räumlichkeiten': 'Eigenes Zimmer',
  'Gesamter Bereich': 'Eigene Wohnung im Haus',
};

// ── Wünsche & Start ────────────────────────────────────────────────────────
export const FUEHRERSCHEIN_ANZEIGE: Record<string, string> = { Ja: 'Ja, unbedingt', Nein: 'Nein, nicht unbedingt' };
export const GETRIEBE = ['Automatik', 'Schaltung'];
export const RAUCHEN_PK = ['Egal', 'Ja (nur Draußen)', 'Nein'];
export const RAUCHEN_PK_ANZEIGE: Record<string, string> = { 'Ja (nur Draußen)': 'Nur draußen' };

// ── Vor dem Speichern ──────────────────────────────────────────────────────
/** Wer ohne Hilfe läuft, wird nicht nach dem Heben gefragt; „Heben erforderlich?“ ist dann Nein. */
export function mitAbgeleitetenFeldern(p: PatientForm): PatientForm {
  const heben = hat(p.mobilitaet) && !nichtMobil(p.mobilitaet) && !hat(p.heben) ? 'Nein' : p.heben;
  const p2 = p.anzahl === '2' && hat(p.p2_mobilitaet) && !nichtMobil(p.p2_mobilitaet) && !hat(p.p2_heben) ? 'Nein' : p.p2_heben;
  return heben === p.heben && p2 === p.p2_heben ? p : { ...p, heben, p2_heben: p2 };
}

/** Registry #196: the form to save against the advisor's current Mamamia state. Loaded and current state get the same
 *  derived answers as the form, so a derived „Nein“ to lifting is not mistaken for the customer's answer. */
export function bogenMitStandDerBeraterin(form: PatientForm, geladen: MamamiaCustomer | null, stand: MamamiaCustomer | null): PatientForm {
  if (!stand || stand === geladen) return form;
  const alsBogen = (c: MamamiaCustomer | null) => mitAbgeleitetenFeldern(mapMamamiaCustomerToPatientForm(c) as PatientForm);
  return standDerBeraterin(form, alsBogen(geladen), alsBogen(stand));
}

/** Schlüssel der neuen Fragen (stehen nicht in mamamia, sondern im zuletzt abgesendeten Bogen `leads.patient_form`). */
export const NEUE_FELDER = [
  'fuerWen', 'p2_fuerWen', 'mitbewohner', 'mbAndere', 'veraendert', 'p2_veraendert', 'entlassen', 'p2_entlassen', 'transfer', 'p2_transfer',
  'hilfe', 'p2_hilfe', 'verhalten', 'p2_verhalten', 'besonderheiten', 'p2_besonderheiten', 'p2_diagnosen', 'einkaufWer',
  'ausstattung', 'familieWo',
] as const;
/** Answers Mamamia does not hand back: without a local draft they come from the last submitted form. */
export const AUS_LETZTEM_BOGEN: readonly string[] = [...NEUE_FELDER, 'hilfsmittel', 'p2_hilfsmittel', 'diagnosen', 'einkaeufeWie'];
/** Registry #196: asked only by the advisor and stored in Mamamia; with Mamamia loaded they come from there alone ('' sends nothing). */
export const NUR_BERATERIN: readonly string[] = [
  'groesse', 'p2_groesse', 'pflegedienst', 'pflegedienstHaeufigkeit', 'pflegedienstAufgaben', 'familieNahe',
  'aufgaben', 'sonstigeWuensche', 'einkaeufe', 'hilfsmittel', 'p2_hilfsmittel',
];
