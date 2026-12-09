// Shared types + pure helpers for portal components.
// Extracted from pages/CustomerPortalPage.tsx monolith.
//
// NOTE: No mock/fallback data lives here. See CLAUDE.md §1 — application
// data (nurses, bewerbungen, matchings) must come from Mamamia backend,
// never from inline seeds.

import type { Nurse } from '../../types';
import { badgeScore, badgeTier } from '../../lib/mamamia/badge';

// ─── Types ────────────────────────────────────────────────────────────────

export type AppStatus = 'new' | 'accepted' | 'declined';
export type NurseStatus = 'pending' | 'invited' | 'declined';

export interface OfferDetails {
  monatlicheKosten: number;
  anreisedatum: string;
  abreisedatum: string;
  anreisekosten: number;
  abreisekosten: number;
  reisetage: string;
  feiertagszuschlag: number;
  kuendigungsfrist: string;
  submittedAt: string;
}

export interface Application {
  id: string;
  nurse: Nurse;
  agencyName: string;
  appliedAt: string;
  status: AppStatus;
  // Mamamias `application.message` — Hinweis des Rekruters zur Bewerbung.
  // Geht seit 2026-07-22 VERBATIM an den Kunden (Registry #22) und wird als
  // „Hinweis der Agentur" in AppCard + AngebotPruefenModal gezeigt: z.B.
  // „Die Pflegekraft reist mit einem Hund". Keine Redaktion, kein Filter —
  // der Kunde muss den Hinweis VOR der Annahme sehen.
  message: string;
  offer: OfferDetails;
  isInvited?: boolean;
  // Preview-only: Vorstellungstext in den Design-Mocks (?preview=…). Echte
  // Portale zeigen `message`; dieses Feld ist der Fallback in den Previews,
  // die keine Mamamia-Daten laden.
  coverMessage?: string;
  /** true = aus contract_snapshot rekonstruierte "accepted"-App (Mamamia
   *  liefert sie nicht mehr). Wird jeden Render neu abgeleitet → Platzhalter-
   *  Karte upgradet aufs volle Profil, sobald getCaregiver lädt. */
  synthetic?: boolean;
}

export interface NurseStatuses {
  [index: number]: NurseStatus;
}

// ─── Helpers ──────────────────────────────────────────────────────────────

// Maps the experience badge tier to its UI presentation (label).
// Score + Schwellen leben in lib/mamamia/badge.ts — einzige Quelle,
// geteilt mit dem Matching-Ranking (rankComparator), dem „Bewährt+"-Trichter
// (MIN_BADGE_SCORE) und dem Erklär-Popup im Profil. Basis seit 12.08. ist
// allein die Zahl unserer Einsätze (Elite ≥12 / Stammkraft ≥6 / Bewährt ≥2 /
// Bekannt ≥1 / sonst kein Label) — gleiche Rechnung UND gleiche Wortwahl wie
// im SA-Portal (mamamia-sadash `lib/caregiverBadge.js`).
//
// `assignments` = Caregiver.hp_total_jobs. `experienceYears` wird NICHT in
// die STUFE eingerechnet — aber ohne Einsätze entscheidet es das Ersatz-Wort
// (siehe default-Zweig): Die Karte hätte sonst gar kein Label und im
// schlimmsten Fall nur einen Strich als Qualifikationszeile (Martin, 13.08.).
export function nurseLevel(experienceYears: number, assignments: number): {
  label: string;
  emoji: string;
  cls: string;
} {
  // Darstellung neutralisiert (Martin, 11.08.: „viel moderner und klarer").
  // Vorher: fünf Medaillen-Emojis und fünf Farbschemata (amber/yellow/slate/
  // amber/gray) — auf einer Karte neben Foto, Sprachbalken und CTA war das
  // Jahrmarkt, kein Qualitätssignal. Die Stufe steht jetzt im Wort.
  //
  // Wortwahl seit 12.08. auf Bekanntheit statt Erfahrung umgestellt: Die Zahl
  // sagt aus, wie oft jemand SCHON BEI UNS war — „sehr erfahren" hätte das als
  // allgemeines Können gelesen.
  // „Stammkraft" sitzt auf 6–11, NICHT auf der Spitze (Martin, 12.08.):
  // Das SA-Portal nennt seinen Gold-Rang (ebenfalls 6–11) schon so
  // („Gold — Stammkraft — 6–11 Einsätze über uns", caregiverBadge.js). Läge
  // das Wort im Portal auf ≥12, meinten Berater und Kunde bei „Stammkraft"
  // zwei verschiedene Stufen.
  //
  // Auch die Spitze kommt aus caregiverBadge.js: Der Platin-Rang heisst dort
  // „Elite — 12+ Einsätze über uns". Damit ist die GANZE Leiter mit dem
  // SA-Portal deckungsgleich, Wort für Wort und Schwelle für Schwelle.
  //
  // Zwei Wörter sind vorher durchgefallen: „Spitzenkraft" (Martin, 12.08.:
  // „Spitzenkräfte können die anderen doch auch sein" — gezählt wird, WIE OFT
  // jemand über uns im Einsatz war, nicht wie gut sie pflegt) und „Vielfach
  // gebucht" (richtig, aber blass). „Elite" macht keine NEUE Behauptung auf:
  // Es ist bereits unsere interne Bezeichnung für genau diese Stufe, und auf
  // der Karte steht die Einsatzzahl direkt daneben.
  switch (badgeTier(badgeScore(assignments))) {
    case 4:  return { label: 'Elite',      emoji: '', cls: '' };
    case 3:  return { label: 'Stammkraft', emoji: '', cls: '' };
    case 2:  return { label: 'Bewährt',    emoji: '', cls: '' };
    case 1:  return { label: 'Bekannt',    emoji: '', cls: '' };
    // Ohne Einsatz über uns: BEWUSST keine fünfte Stufe der Leiter, sondern
    // eine andere Achse — deshalb tauchen die beiden Wörter auch nicht im
    // Erklär-Popup auf (dort bleibt die Vier-Stufen-Leiter, ohne „Aktuell").
    //   Jahre > 0 → „Berufserfahren": Erfahrung ja, nur woanders gesammelt.
    //     Die Jahre sind Selbstauskunft (care_experience) — das Wort behauptet
    //     nichts Neues, es steht vor genau der Zahl, die eh auf der Karte steht.
    //   Jahre = 0 → „Neu bei Primundus". Hiess bis 08.09.2026 „Neu dabei" —
    //     das las sich wie „unerfahren", obwohl die Kraft zehn Jahre Pflege
    //     hinter sich haben kann und nur die JAHRE fehlen (Martin). Das neue
    //     Wort sagt genau das, was zutrifft: neu bei UNS.
    default: return experienceYears > 0
      ? { label: 'Berufserfahren',    emoji: '', cls: '' }
      : { label: 'Neu bei Primundus', emoji: '', cls: '' };
  }
}

// Erklärung der Erfahrungsstufe für GENAU diese Pflegekraft — sichtbar im
// Profil, nicht mehr nur im Popup hinter dem Chip (Martin, 08.09.2026: „nicht
// nur die Badges darstellen, sondern direkt eine schöne Erklärung warum").
//
// Regeln für den Wortlaut:
//   • Nur was zählbar ist: die Zahl abgeschlossener Einsätze über uns und die
//     selbst angegebenen Berufsjahre. Keine Aussage über Pflegequalität —
//     die Stufe misst Häufigkeit, nicht Können (siehe nurseLevel).
//   • Nie „vermitteln": Primundus beschäftigt die Kräfte selbst.
//   • Dieselben Schwellen wie nurseLevel, damit Wort und Erklärung nicht
//     auseinanderlaufen — deshalb wird hier auf dessen Label geschaltet.
export function badgeErklaerung(
  experienceYears: number,
  assignments: number,
  /** Gerade bei einem anderen Kunden im Einsatz (Registry #126) — dann nicht
   *  „Noch kein Einsatz über Primundus" behaupten, sondern das sagen. */
  imEinsatz = false,
): string {
  const n = assignments;
  // Wortlaut von Martin (08.09.2026) — woertlich uebernommen, nicht
  // umformuliert. Leitlinie dahinter: hochwertig und vertrauenswuerdig,
  // und die Stufen muessen sich sauber voneinander unterscheiden. Meine
  // eigenen Fassungen davor waren entweder werblich („ein fester Stamm ist
  // gewachsen") oder zu knapp; beides ist raus.
  //
  // Die Aussage „nach ueber 20 Jahren wissen wir, worauf wir achten" steht
  // BEWUSST nicht mehr hier: Sie gehoert als Primundus-Vertrauensargument an
  // eine zentrale Stelle, nicht in das Profil jeder einzelnen Kraft (Martin).
  const jahre = `${experienceYears} ${experienceYears === 1 ? 'Jahr' : 'Jahre'}`;

  switch (nurseLevel(experienceYears, assignments).label) {
    case 'Elite':
      return `Bereits ${einsaetzeText(n)} erfolgreich abgeschlossen. Eine unserer erfahrensten `
        + 'und zuverlässigsten Betreuungskräfte – mehrfach von Familien bestätigt und immer '
        + 'wieder für neue Einsätze verfügbar.';
    case 'Stammkraft':
      return `${einsaetzeText(n)} erfolgreich abgeschlossen. Eine bewährte Betreuungskraft, `
        + 'die regelmäßig mit uns arbeitet und von Familien immer wieder gerne eingesetzt wird.';
    case 'Bewährt':
      return `${einsaetzeText(n)} erfolgreich abgeschlossen. Ihre Arbeit hat sich in mehreren `
        + 'Familien bewährt – wir kennen ihre Stärken und ihre Arbeitsweise aus eigener Erfahrung.';
    case 'Bekannt':
      return `${einsaetzeText(n)} erfolgreich abgeschlossen. Wir haben bereits praktische `
        + 'Erfahrung mit ihrer Arbeit und kennen sie nicht nur aus Bewerbung und Gespräch.';
    case 'Berufserfahren':
      // Jahre sind Selbstauskunft (care_experience) — die Zahl steht dynamisch
      // hier, weil genau sie den Unterschied zu „Neu bei Primundus" macht.
      if (imEinsatz) {
        return `Derzeit im Einsatz bei einem anderen Kunden. Bereits ${jahre} Erfahrung in der `
          + 'Betreuung. Wir prüfen und sprechen jede Betreuungskraft persönlich, bevor wir sie einer Familie vorstellen.';
      }
      return `Noch kein Einsatz über Primundus, aber bereits ${jahre} Erfahrung in der `
        + 'Betreuung. Vor dem ersten Einsatz prüfen und sprechen wir jede Betreuungskraft persönlich.';
    default:
      // Kein Einsatz UND keine Jahre. Achtung: 0 Jahre heisst hier oft
      // „nicht angegeben", nicht „keine Erfahrung" — deshalb faellt hier
      // JEDE Aussage ueber ihre Erfahrung weg, statt sie zu verneinen.
      if (imEinsatz) {
        return 'Derzeit im Einsatz bei einem anderen Kunden. Die Betreuungskraft wurde von uns persönlich '
          + 'kennengelernt und geprüft, bevor wir sie einer Familie vorstellen.';
      }
      return 'Noch kein Einsatz über Primundus. Die Betreuungskraft wurde von uns persönlich '
        + 'kennengelernt und geprüft, bevor wir sie einer Familie vorstellen.';
  }
}

// Faktenzeile der Karte (nach dem fetten Label). Zentral, weil MatchCard und
// InterestCard sie bisher identisch dupliziert haben — und beide dieselben
// Löcher hatten: ohne `care_experience` stand dort wörtlich „—" als einzige
// Qualifikation, und ohne Einsätze fehlte nach „Neu bei Primundus" jeder Inhalt.
// Leere Teile werden gefiltert statt als Strich gerendert; ist NICHTS da,
// füllt ein kurzer, ehrlicher Satz die Zeile (Martin, 13.08.: „kurzen Text,
// weil Erfahrungsinfo eh fehlt").
// „x Einsatz/Einsätze über Primundus" — EIN Wortlaut für Karte und
// Profil-Modal (Martin, 03.09.2026). Ohne Durchschnittsdauer.
export function einsaetzeText(n: number): string {
  return `${n} ${n === 1 ? 'Einsatz' : 'Einsätze'} über Primundus`;
}

export function nurseFacts(nurse: {
  experience: string;
  history?: { assignments: number; avgDurationMonths: number };
}): string {
  const teile: string[] = [];
  if (nurse.experience && nurse.experience !== '—') teile.push(nurse.experience);
  if (nurse.history) {
    // Einzahl korrekt: „1 Einsätze" stand wörtlich so auf Prod (Martin,
    // 13.08., Screenshot Ewelina S.).
    //
    // KEINE Durchschnittsdauer mehr dahinter (Martin, 03.09.2026: „entferne
    // dahinter die durchschnittliche Einsatzdauer, sondern da schreibst du nur
    // x Einsätze über Primundus"). Die Zeile lautet damit: Stufe, Erfahrung,
    // Einsätze — und „über Primundus" sagt, WESSEN Einsätze das sind. Das
    // Ø war eine Zahl, die dem Kunden nichts sagte (und abgeschnitten als
    // „Ø 1…" schon einmal für Irritation sorgte, 11.08.).
    teile.push(einsaetzeText(nurse.history.assignments));
  }
  // Kein Versprechen, keine erfundene Qualifikation — nur, was der nächste
  // Schritt wäre. Verfügbarkeit steht separat als Chip auf der Karte.
  return teile.length > 0 ? teile.join(' · ') : 'bereit für den ersten Einsatz';
}

export function displayName(fullName: string): string {
  const parts = fullName.split(' ');
  return parts.map((p, i) => (i === parts.length - 1 ? `${p[0]}.` : p)).join(' ');
}

export function initials(fullName: string): string {
  return fullName
    .split(' ')
    .map((n) => n[0])
    .join('');
}

// ─── Foto der Pflegekraft ────────────────────────────────────────────────────
// Registry #193 (Martin 09.12.2026 zum Entwurf „Primundus LIVE“: „ich mochte die rechteckigen Fotos aber viel lieber“,
// am Vorher-Nachher-Bild freigegeben): Hochformat-Rechteck statt Kreis. EINE Quelle, damit Liste, Bewerbungskarte,
// „Angebot prüfen“ und Ablehnen-Fenster dieselbe Form behalten.
/** Form des Fotos in Liste, Karten und Fenstern: 96 × 124 px, Ecken 12 px, feiner Rand. Unter 390 px Breite 84 × 108 px,
 *  damit „12 Jahre Erfahrung“ auf schmalen Handys (360 px) in einer Zeile bleibt. Unter 360 px (320-px-Handys, iPhones
 *  mit vergrößerter Anzeige) 72 × 93 px: so breit wie der frühere Kreis, der Text bricht dort also nicht öfter um als vorher. */
export const KRAFT_FOTO =
  'h-[124px] w-[96px] flex-none rounded-[12px] ring-1 ring-pm-line max-[389px]:h-[108px] max-[389px]:w-[84px] max-[359px]:h-[93px] max-[359px]:w-[72px]';
/** Zusatz fürs Bild: Ausschnitt etwas über der Mitte. Die Fotos im System sind quadratisch (1024 × 1024) oder Hochformat
 *  (864 × 1225); beim Quadrat fallen links und rechts je ca. 11 % weg, das Gesicht bleibt ganz im Bild. */
export const KRAFT_FOTO_BILD = 'bg-pm-grund object-cover object-[center_20%]';
/** Ohne Foto: Initialen auf der Farbe der Kraft, im selben Rechteck (Schrift wie bisher im Kreis). */
export const KRAFT_FOTO_INITIALEN = 'flex items-center justify-center text-[18px] font-bold text-white';

// ─── Nurse mock profile (for CustomerNurseModal when real data not fetched) ───

function seed(name: string): number {
  return name.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
}

export function mockProfile(nurse: Nurse) {
  const s = seed(nurse.name);
  const hobbysPool = ['Kochen', 'Spazierengehen', 'Musik', 'Lesen', 'Gartenarbeit', 'Yoga', 'Handarbeiten', 'Backen'];
  const persPool = ['fürsorglich', 'geduldig', 'empathisch', 'zuverlässig', 'herzlich', 'ruhig', 'humorvoll', 'strukturiert'];
  const sprachenPool = [['Englisch'], ['Englisch', 'Russisch'], ['Ukrainisch'], ['Englisch', 'Ukrainisch'], ['Russisch']];
  const schwerpunktePool = [
    ['24h-Betreuung', 'Körperpflege', 'Demenzpflege', 'Medikamentengabe'],
    ['24h-Betreuung', 'Mobilisierung', 'Wundversorgung', 'Sturzprophylaxe'],
    ['24h-Betreuung', 'Palliativpflege', 'Ernährungsberatung', 'Körperpflege'],
    ['24h-Betreuung', 'Demenzpflege', 'Gedächtnisübungen', 'Beschäftigungstherapie'],
  ];
  const mobPool = [
    ['Mobil', 'Rollstuhl', 'Gehhilfe', 'Bettlägerig'],
    ['Mobil', 'Rollstuhl', 'Bettlägerig'],
    ['Mobil', 'Gehhilfe'],
    ['Alle'],
  ];
  const demenzPool = ['Keine', 'Leichtgradig', 'Mittelgradig', 'Leichtgradig'];
  const nachtPool = ['Ja', 'Gelegentlich', 'Nein', 'Unwichtig'];
  const unterbringungPool = ['Eigenes Zimmer', 'Eigenes Zimmer', 'Eigenes Bad', 'Eigenes Zimmer'];
  const urbanPool = ['Großstadt', 'Kleinstadt', 'Unwichtig', 'Großstadt'];
  const gewichtPool = ['51–60 kg', '61–70 kg', '61–70 kg', '71–80 kg', '51–60 kg'];
  const groessePool = ['151–160 cm', '161–170 cm', '161–170 cm', '161–170 cm', '151–160 cm'];

  return {
    schwerpunkte: schwerpunktePool[s % schwerpunktePool.length],
    nationalitaet: 'Polnisch',
    geburtsjahr: String(2026 - nurse.age),
    gewicht: gewichtPool[s % gewichtPool.length],
    groesse: groessePool[s % groessePool.length],
    hobbys: [hobbysPool[s % hobbysPool.length], hobbysPool[(s + 2) % hobbysPool.length], hobbysPool[(s + 4) % hobbysPool.length]],
    persoenlichkeit: [persPool[s % persPool.length], persPool[(s + 1) % persPool.length], persPool[(s + 3) % persPool.length], persPool[(s + 5) % persPool.length]],
    fuehrerschein: s % 3 !== 0,
    raucher: s % 4 === 0 ? 'Ja, draußen' : 'Nein',
    pflegeberuf: s % 2 === 0,
    krankenpflegeJahre: `${(s % 5) + 1} Jahre`,
    andereSpachen: sprachenPool[s % sprachenPool.length],
    mobilitaet: mobPool[s % mobPool.length],
    demenz: demenzPool[s % demenzPool.length],
    nacht: nachtPool[s % nachtPool.length],
    tiere: s % 3 === 0 ? 'Nein' : 'Unwichtig',
    unterbringung: unterbringungPool[s % unterbringungPool.length],
    urbanisierung: urbanPool[s % urbanPool.length],
    patienten: s % 3 === 0 ? '1 Patient' : 'Unwichtig',
    heben: s % 2 === 0,
  };
}

// ─── PatientForm (used by AngebotCard wizard) ─────────────────────────────

export interface PatientForm {
  anzahl: '1' | '2' | '';
  // Patient 1
  geschlecht: string; geburtsjahr: string; pflegegrad: string; gewicht: string; groesse: string;
  mobilitaet: string; heben: string; demenz: string; inkontinenz: string; nacht: string;
  // Patient 2
  p2_geschlecht: string; p2_geburtsjahr: string; p2_pflegegrad: string; p2_gewicht: string; p2_groesse: string;
  p2_mobilitaet: string; p2_heben: string; p2_demenz: string; p2_inkontinenz: string; p2_nacht: string;
  // Shared
  diagnosen: string;
  plz: string; ort: string; haushalt: string; wohnungstyp: string; urbanisierung: string;
  familieNahe: string; pflegedienst: string; internet: string;
  // ─── Kontakt-Daten ehemals auf Step 5 ─────────────────────────────
  // Rückrollung 14.06.2026: Name + Telefon wurden zurück in den Kostenrechner
  // verlegt (siehe project 3/components/calculator/MultiStepForm.tsx). Hier
  // bleiben sie als optionale Felder bestehen, damit:
  //  - alte localStorage-Drafts mit gesetzten Werten weiterhin laden
  //  - PatientFormMapper-Tests weiterhin compilen (Mapping zu Mamamia ist
  //    parallel zur Frontend-Änderung entfernt worden)
  // Step 5 UI rendert sie NICHT mehr — Lead hat sie schon vom Funnel.
  /** @deprecated kommt jetzt aus dem Kostenrechner (lead.vorname/nachname). */
  name: string;
  /** @deprecated kommt jetzt aus dem Kostenrechner (lead.telefon). */
  phone: string;
  // Voraussichtliches Startdatum — optional, ISO YYYY-MM-DD. Wird auf
  // Step 5 (Kontakt) abgefragt. Kann ans Mamamia Customer.arrival_at
  // weitergegeben werden (Matching-relevant); wenn der Mapper das Feld
  // nicht setzt, bleibt es im PatientForm-State (localStorage) erhalten.
  startDate: string;
  // Pflegedienst follow-up: required by Mamamia panel form when
  // pflegedienst='Ja'/'Geplant' (otherwise the customer is incomplete and
  // can't be matched). Frequency = how often, tasks = which tasks the
  // Pflegedienst handles. Combined into customer.day_care_facility_description
  // (with _de/_en/_pl locales) on the patient-form save.
  // pflegedienstAufgaben holds a comma-separated list of the user-picked
  // task labels (e.g. "Grundpflege, Wundversorgung").
  pflegedienstHaeufigkeit: string;
  pflegedienstAufgaben: string;
  tiere: string; unterbringung: string; badezimmer: string; aufgaben: string;
  // PK-Wünsche
  wunschGeschlecht: string; rauchen: string; sonstigeWuensche: string;
  // Führerschein Ja/Nein — editable, writes customer_caregiver_wish.driving_license.
  fuehrerschein: string;
  // Getriebe — only shown when fuehrerschein='Ja'. Maps to driving_license_gearbox.
  wunschGetriebe: string;
  // ── SA-Abgleich (2026-07-08): Fragen aus dem SA-Neuanlage-Wizard ──────
  // Hilfsmittel je Patient — comma-separierte Labels („Gehstock, Rollator");
  // Labels = Mamamia-Tools 1–7, identisch zum SA-Wizard. Explizite Auswahl
  // gewinnt im Mapper gegen die Ableitung aus der Mobilität.
  hilfsmittel: string;
  p2_hilfsmittel: string;
  // „Was ist in der Nacht zu machen?" — nur sichtbar wenn nacht ≠ Nein;
  // ersetzt den Standard-Platzhalter in night_operations_description.
  nachtDetail: string;
  p2_nachtDetail: string;
  // Einkäufe → customer_caregiver_wish.shopping (war bisher hart 'no').
  einkaeufe: string;
  einkaeufeWie: string;
  // Raucherhaushalt → Customer.smoking_household.
  raucherhaushalt: string;
  // ── Pflegesituation neu (12/2026) ─────────────────────────────────────
  // Neue Fragen, optional (alte Entwürfe und Tests kennen sie nicht). Mehrfachantworten als lesbarer Text mit „; “
  // (`ausstattung` mit „, “). Listen und Regeln: pflegesituation.ts.
  /** Wer die betreute Person für den Kunden ist (`FUER_WEN`), je Person. Fragt die Beraterin, nicht der Kundenbogen. */
  fuerWen?: string; p2_fuerWen?: string;
  /** „Wer lebt außerdem im Haushalt?“ (neutrale Werte, z. B. „Tochter; Andere“) + „Wer genau?“ */
  mitbewohner?: string;
  mbAndere?: string;
  /** „Warum wird jetzt eine Betreuung gebraucht?“ + Entlassung aus dem Krankenhaus (ISO-Datum). */
  veraendert?: string; p2_veraendert?: string;
  entlassen?: string; p2_entlassen?: string;
  /** „Wie kommt die Person aus dem Bett oder vom Stuhl hoch?“ — `heben` (Ja/Nein) folgt daraus. */
  transfer?: string; p2_transfer?: string;
  /** „Wobei braucht die Person Hilfe?“ als „Waschen / Duschen: Etwas Hilfe; Essen: Selbst“. */
  hilfe?: string; p2_hilfe?: string;
  /** „Was kommt im Alltag vor?“ (bei Vergesslichkeit oder Demenz). */
  verhalten?: string; p2_verhalten?: string;
  /** „Gibt es medizinische Besonderheiten?“ */
  besonderheiten?: string; p2_besonderheiten?: string;
  /** Erkrankungen der zweiten Person (`diagnosen` gehört seitdem zu Person 1). */
  p2_diagnosen?: string;
  /** „Wer erledigt die Einkäufe?“ — `einkaeufe` (Ja/Nein) folgt daraus. */
  einkaufWer?: string;
  /** „Was hat die Betreuungskraft für sich?“ — `badezimmer` und `internet` folgen daraus. */
  ausstattung?: string;
  /** „Wo wohnt die nächste Kontaktperson aus der Familie?“ — `familieNahe` folgt daraus. */
  familieWo?: string;
}

// Seiten des Bogens (Fassung 12/2026, vier wie davor). Nummern: `SEITEN` in pflegesituation.ts.
export const STEP_LABELS = ['Zur Person', 'Pflegebedarf', 'Wohnen & Haushalt', 'Wünsche & Start'];

// Grobes E-Mail-Format (ein @, Domain mit Punkt, keine Leerzeichen). Spiegel von
// cleanEmail() in supabase/functions/_shared/acceptanceSync.ts — Registry #52.
export const isEmail = (v: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

// ─── Einsatzort ────────────────────────────────────────────────────────────
// Registry #65. Der Einsatzort zählt erst als angegeben, wenn Mamamia daraus
// eine `location_id` machen kann — nur die trägt das Panel-Feld „Einsatzort"
// (`customer_contract.location_id`, Bug #13l). Ohne sie stempelt Mamamia einen
// Platzhalter (prod: id 16480 für JEDE unauflösbare PLZ), kippt den Kunden auf
// `status='active'` und das Portal zeigt „Vollständig" für ein Profil, das
// nirgends steht.
//
// Der einzige Weg zu einer `location_id` ist die Auswahl aus der
// Vorschlagsliste: `ort` setzt ausschließlich `pickPlz` (bzw. der Prefill aus
// Mamamia), und die Liste filtert `country_code === 'DE'`.
export interface EinsatzortStand {
  /** patient.plz */
  plz: string;
  /** patient.ort */
  ort: string;
  /** Roher Feldtext — unterscheidet „Ort getippt" von „PLZ getippt". */
  eingabe: string;
  /** Ortssuche nicht erreichbar (Debounce-catch ODER Save-Wall). */
  lookupFehler: boolean;
  /** 5-stellige PLZ, Mamamia antwortete mit []. */
  keinTreffer: boolean;
  /** Ortsname getippt (ohne volle PLZ), die Ortssuche kennt ihn nicht — z. B. ein Stadtteil. */
  keinOrt: boolean;
  /** Diese PLZ hat der Save-Wall bereits abgelehnt. */
  abgelehnt: boolean;
}

const HAT_BUCHSTABEN = /[a-zA-ZäöüÄÖÜß]/;

/**
 * `null` = Einsatzort in Ordnung. Sonst der Satz, der beim Feld steht.
 *
 * Jede Zeile sagt, was wir BEOBACHTET haben — keine rät. Insbesondere fällt der
 * Satz über Deutschland ausschließlich dann, wenn Mamamia wirklich „kenne ich
 * nicht" geantwortet hat, nie aufgrund der Ziffernzahl: Mamamias Katalog ist
 * DE-only, aus den Daten lässt sich „Österreich" nicht von „Tippfehler"
 * unterscheiden (Święta zasada 1.5).
 */
export function einsatzortHinweis(s: EinsatzortStand): string | null {
  if (s.lookupFehler) {
    return 'Die Ortssuche ist gerade nicht erreichbar. Bitte versuchen Sie es in einem Moment noch einmal.';
  }
  const plz = s.plz.trim();
  if (!/^\d{5}$/.test(plz)) {
    // Wer den Ortsnamen tippt, hat ein sichtbar volles Feld — „bitte PLZ
    // eingeben" wäre dort eine Falschaussage (Fix vom 12.08.2026).
    // Kennt die Suche den Namen nicht, gibt es keine Liste zum Wählen (08.12.2026).
    if (s.keinOrt && HAT_BUCHSTABEN.test(s.eingabe)) {
      return 'Diesen Ort finden wir nicht. Bitte geben Sie die Postleitzahl ein.';
    }
    return HAT_BUCHSTABEN.test(s.eingabe)
      ? 'Bitte wählen Sie Ihren Ort aus der Vorschlagsliste — wir brauchen die Postleitzahl.'
      : 'Bitte geben Sie eine 5-stellige Postleitzahl ein.';
  }
  if (s.keinTreffer || s.abgelehnt) {
    // Wortlaut A-R5.4 (texte_final.md, 13.10.): ohne „vermitteln“ (Primundus beschäftigt die Kräfte selbst).
    return `Zu der Postleitzahl ${plz} kennen wir keinen Einsatzort. Unsere Pflegekräfte sind nur in Deutschland im Einsatz. Bitte prüfen Sie die Postleitzahl. Bei Fragen hilft Ihnen Marta Kapcio gern.`;
  }
  if (s.ort.trim() === '') return 'Bitte wählen Sie Ihren Ort aus der Vorschlagsliste.';
  return null;
}
