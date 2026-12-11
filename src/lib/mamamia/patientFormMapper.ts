// Mapper PatientForm (CustomerPortalPage 4-step wizard) → UpdateCustomer input.
// Whitelist enforced again by mamamia-proxy `updateCustomer` action —
// anything not listed there is stripped server-side.

// NOTE: PatientForm type is intentionally duplicated (not imported) so this
// mapper has no circular dep on CustomerPortalPage. Shape must stay in sync.

export interface PatientFormShape {
  anzahl: '1' | '2' | '';
  geschlecht: string; geburtsjahr: string; pflegegrad: string; gewicht: string; groesse: string;
  mobilitaet: string; heben: string; demenz: string; inkontinenz: string; nacht: string;
  p2_geschlecht: string; p2_geburtsjahr: string; p2_pflegegrad: string; p2_gewicht: string; p2_groesse: string;
  p2_mobilitaet: string; p2_heben: string; p2_demenz: string; p2_inkontinenz: string; p2_nacht: string;
  diagnosen: string;
  plz: string; ort: string; haushalt: string; wohnungstyp: string; urbanisierung: string;
  familieNahe: string; pflegedienst: string; internet: string;
  // name: Kontaktname aus Schritt 5 (seit der Name im Kostenrechner optional
  // ist). Wird via splitCustomerName zu Customer.first_name/last_name.
  name: string;
  phone: string;
  // Pflegedienst follow-up — populated by AngebotCard step 2 when
  // pflegedienst='Ja'/'Geplant'. See buildDayCareFacilityDescription.
  pflegedienstHaeufigkeit: string;
  pflegedienstAufgaben: string;
  tiere: string; unterbringung: string; badezimmer: string; aufgaben: string;
  wunschGeschlecht: string; rauchen: string; sonstigeWuensche: string;
  // Führerschein: 'Ja'/'Nein'/'' — editable in the form, writes driving_license.
  fuehrerschein: string;
  // Getriebe — only shown when fuehrerschein='Ja'. Empty = no preference.
  wunschGetriebe: string;
  // ── SA-Abgleich (2026-07-08) — optional, damit Alt-Drafts und bestehende
  // Test-Literale ohne die Felder weiter kompilieren/laden.
  hilfsmittel?: string;      // CSV-Labels → patient.tool_ids (gewinnt gegen Ableitung)
  p2_hilfsmittel?: string;
  nachtDetail?: string;      // echter Text statt Standard-Platzhalter
  p2_nachtDetail?: string;
  einkaeufe?: string;        // Ja/Gelegentlich/Nein → wish.shopping
  einkaeufeWie?: string;     // fließt in die Job-Beschreibung ein
  raucherhaushalt?: string;  // → Customer.smoking_household
  // New care form (12/2026): answers without a Mamamia field of their own travel as readable text.
  fuerWen?: string; p2_fuerWen?: string; mitbewohner?: string; mbAndere?: string;
  veraendert?: string; p2_veraendert?: string; entlassen?: string; p2_entlassen?: string;
  transfer?: string; p2_transfer?: string; hilfe?: string; p2_hilfe?: string;
  verhalten?: string; p2_verhalten?: string; besonderheiten?: string; p2_besonderheiten?: string;
  p2_diagnosen?: string; einkaufWer?: string; ausstattung?: string; familieWo?: string;
}

// Mobility label → Mamamia mobility_id (SADASH docs + live-verified in K1).
const MOBILITY_BY_LABEL: Record<string, number> = {
  'Selbstständig mobil': 1,
  'Vollständig mobil': 1,
  'Am Gehstock': 2,
  'Gehfähig mit Hilfe': 3,
  'Rollatorfähig': 3,
  'Rollstuhlfähig': 4,
  'Bettlägerig': 5,
};

// Mamamia panel oferuje "Keine" jako natywną opcję — w bazie zapisana
// jako `care_level: null` (zweryfikowane live na Customer 7658 po
// ręcznym ustawieniu "brak" w panelu, 2026-05-07). Form label "Kein/e"
// → null verbatim. NIE wymyślamy mapowania na 1/0 + sentinel tagi —
// patrz CLAUDE.md "ŚWIĘTA ZASADA NR 1.5".
//
// Sygnatura zwraca:
//   - number 1-5: explicit Pflegegrad
//   - null: "Kein/e" (explicit no Pflegegrad — Mamamia "Keine")
//   - undefined: empty / unparseable label (don't touch field)
function parsePflegegrad(label: string): number | null | undefined {
  if (!label) return undefined;
  if (label === 'Kein/e') return null;
  const m = label.match(/\d/);
  return m ? Number(m[0]) : undefined;
}

function parseYear(year: string): number | null {
  const n = Number(year);
  return Number.isFinite(n) && n > 1900 && n < 2100 ? n : null;
}

function genderToApi(g: string): 'male' | 'female' | null {
  if (g === 'Männlich') return 'male';
  if (g === 'Weiblich') return 'female';
  return null;
}

function yesNoToApi(v: string): 'yes' | 'no' | null {
  if (v === 'Ja') return 'yes';
  if (v === 'Nein') return 'no';
  return null;
}

function yesNoToBool(v: string): boolean | null {
  if (v === 'Ja') return true;
  if (v === 'Nein') return false;
  return null;
}

// Dementia levels: form has Nein/Leichtgradig/Mittelgradig/Schwer.
// Mamamia known: "yes" + "no" persist. Any non-"Nein" → "yes".
function dementiaToApi(v: string): 'yes' | 'no' | null {
  if (!v) return null;
  // "Vergesslich" is forgetful without a diagnosis: dementia stays "no", the nuance goes into the description.
  return v === 'Nein' || v === 'Vergesslich' ? 'no' : 'yes';
}

// Incontinence string → triplet of booleans.
function incontinenceToApi(v: string): {
  incontinence?: boolean;
  incontinence_feces?: boolean;
  incontinence_urine?: boolean;
} {
  if (!v) return {};
  if (v === 'Nein') return { incontinence: false, incontinence_feces: false, incontinence_urine: false };
  if (v === 'Harninkontinenz') return { incontinence: true, incontinence_urine: true, incontinence_feces: false };
  if (v === 'Stuhlinkontinenz') return { incontinence: true, incontinence_feces: true, incontinence_urine: false };
  if (v === 'Beides') return { incontinence: true, incontinence_feces: true, incontinence_urine: true };
  return {};
}

// Night operations enum — verified vs Mamamia prod DB (2026-04-27):
//   "no" | "up_to_1_time" | "1_2_times" | "more_than_2" | "occasionally" (not in the panel dropdown)
// PatientForm dropdown options ['Nein','Bis zu 1 Mal','1–2 Mal','Mehr als 2']
// map 1:1; older 'Gelegentlich'/'Regelmäßig' values kept for legacy drafts.
function nachtToApi(v: string): string | null {
  if (!v) return null;
  if (v === 'Nein') return 'no';
  if (v === 'Bis zu 1 Mal') return 'up_to_1_time';
  if (v === '1–2 Mal' || v === '1-2 Mal') return '1_2_times';
  if (v === 'Mehr als 2') return 'more_than_2';
  // Legacy values from older drafts. 'occasionally' is stored but the panel cannot show it; same rule as onboard since 2026-05-12.
  if (v === 'Gelegentlich') return 'up_to_1_time';
  if (v === 'Regelmäßig') return 'up_to_1_time';
  return null;
}

// accommodation (wohnungstyp) enum — verified prod 2026-04-27.
function accommodationToApi(v: string): string | null {
  if (!v) return null;
  if (v === 'Einfamilienhaus') return 'single_family_house';
  if (v === 'Wohnung in Mehrfamilienhaus' || v === 'Wohnung') return 'apartment';
  if (v === 'Andere' || v === 'Sonstiges') return 'other';
  return null;
}

// urbanization_id (urbanisierung) — Mamamia lookup verified 2026-04-28:
//   1 = Village, 2 = City, 3 = Big city
function urbanizationIdToApi(v: string): number | null {
  if (v === 'Großstadt') return 3;
  if (v === 'Kleinstadt') return 2;
  if (v === 'Dorf/Land' || v === 'Dorf') return 1;
  return null;
}

// day_care_facility (pflegedienst) — boolean enum on Mamamia.
//   "Geplant" treated as "yes" because Mamamia has no third option.
function dayCareFacilityToApi(v: string): 'yes' | 'no' | null {
  if (v === 'Ja' || v === 'Geplant') return 'yes';
  if (v === 'Nein') return 'no';
  return null;
}

// Pflegedienst frequency — DE → en/pl translation table for the locales.
// AngebotCard ships these exact labels (Wie oft kommt der Pflegedienst?).
const PFLEGEDIENST_FREQ_TRANSLATIONS: Record<string, { en: string; pl: string }> = {
  '1× pro Woche': { en: 'Once a week', pl: '1× w tygodniu' },
  '2× pro Woche': { en: 'Twice a week', pl: '2× w tygodniu' },
  '3× pro Woche': { en: 'Three times a week', pl: '3× w tygodniu' },
  'Täglich': { en: 'Daily', pl: 'Codziennie' },
  'Mehrmals täglich': { en: 'Several times a day', pl: 'Kilka razy dziennie' },
};

// Pflegedienst tasks — DE → en/pl translation table. Match the exact
// checkbox labels rendered in AngebotCard so we can locate translations
// without parsing.
const PFLEGEDIENST_TASK_TRANSLATIONS: Record<string, { en: string; pl: string }> = {
  'Grundpflege (Körperpflege, Anziehen)': {
    en: 'Basic care (personal hygiene, dressing)',
    pl: 'Pielęgnacja podstawowa (higiena, ubieranie)',
  },
  'Medikamentengabe': { en: 'Medication administration', pl: 'Podawanie leków' },
  'Wundversorgung': { en: 'Wound care', pl: 'Opatrywanie ran' },
  'Injektionen / Blutzucker': { en: 'Injections / blood sugar', pl: 'Iniekcje / pomiar cukru' },
  'Behandlungspflege (z.B. Verbandwechsel)': {
    en: 'Treatment care (e.g. dressing changes)',
    pl: 'Pielęgnacja medyczna (np. zmiana opatrunków)',
  },
};

// Internal separator for the pflegedienstAufgaben form-state string. The
// task labels themselves contain commas inside parens (e.g.
// "Grundpflege (Körperpflege, Anziehen)"), so a plain `, ` separator can't
// be split back unambiguously. AngebotCard joins/splits with `; `; this
// mapper does the same.
const PFLEGEDIENST_TASKS_SEP = '; ';

// Build the day_care_facility_description string + 4 locales from the
// Pflegedienst follow-up answers. Mamamia panel form requires this when
// day_care_facility=yes — pre-2026-05-05 we shipped 'yes' without a
// description and Mamamia rejected the customer as incomplete.
// Returns null when the customer answered Nein (or the follow-ups are
// blank), so callers can skip the field entirely.
export function buildDayCareFacilityDescription(
  haeufigkeit: string,
  aufgaben: string,
): { de: string; en: string; pl: string } | null {
  const haeu = haeufigkeit.trim();
  const tasks = aufgaben
    .split(PFLEGEDIENST_TASKS_SEP)
    .map(s => s.trim())
    .filter(Boolean);
  if (!haeu && tasks.length === 0) return null;

  // Final description joins with `, ` for agency readability — no risk of
  // re-splitting because the consumer is free-text panel UI, not us.
  const tasksDe = tasks.join(', ');
  const tasksEn = tasks
    .map(t => PFLEGEDIENST_TASK_TRANSLATIONS[t]?.en ?? t)
    .join(', ');
  const tasksPl = tasks
    .map(t => PFLEGEDIENST_TASK_TRANSLATIONS[t]?.pl ?? t)
    .join(', ');

  const haeuEn = PFLEGEDIENST_FREQ_TRANSLATIONS[haeu]?.en ?? haeu;
  const haeuPl = PFLEGEDIENST_FREQ_TRANSLATIONS[haeu]?.pl ?? haeu;

  // Format: "{frequency}: {tasks}" — keeps the agency-readable string
  // compact and predictable. When only frequency is set (or only tasks),
  // drop the colon to avoid stray ": …" / "…: " strings.
  const join = (h: string, t: string) =>
    h && t ? `${h}: ${t}` : (h || t);

  return {
    de: join(haeu, tasksDe),
    en: join(haeuEn, tasksEn),
    pl: join(haeuPl, tasksPl),
  };
}

// pets (tiere) — pets enum + 3 boolean flags. Form distinguishes pet
// type while Mamamia tracks them separately.
function petsToApi(v: string): {
  pets?: string;
  is_pet_dog?: boolean;
  is_pet_cat?: boolean;
  is_pet_other?: boolean;
} {
  // No answer is unknown, not "no pets" (Registry #196).
  if (!v) return {};
  if (v === 'Keine') return { pets: 'no', is_pet_dog: false, is_pet_cat: false, is_pet_other: false };
  if (v === 'Hund') return { pets: 'yes', is_pet_dog: true, is_pet_cat: false, is_pet_other: false };
  if (v === 'Katze') return { pets: 'yes', is_pet_dog: false, is_pet_cat: true, is_pet_other: false };
  if (v === 'Andere') return { pets: 'yes', is_pet_dog: false, is_pet_cat: false, is_pet_other: true };
  // Several pets ("Hund, Katze"): Mamamia keeps one flag per kind.
  const arten = v.split(',').map(s => s.trim()).filter(Boolean);
  if (arten.length > 1 && arten.every(a => a === 'Hund' || a === 'Katze' || a === 'Andere')) {
    return { pets: 'yes', is_pet_dog: arten.includes('Hund'), is_pet_cat: arten.includes('Katze'), is_pet_other: arten.includes('Andere') };
  }
  return {};
}

// caregiver_accommodated (unterbringung) — verified prod 2026-04-28.
function caregiverAccommodatedToApi(v: string): string | null {
  if (v === 'Zimmer in den Räumlichkeiten') return 'room_premises';
  if (v === 'Gesamter Bereich') return 'area_premises';
  if (v === 'Zimmer extern') return 'room_other_premises';
  if (v === 'Bereich extern') return 'area_other_premises';
  return null;
}

// Lift / heben: Mamamia lifts lookup: 1=Yes, 2=No, 3=legacy.
// "Heben erforderlich?" Ja → patient needs hoist → lift_id=1.
// Nein → no hoist needed → lift_id=2.
function liftIdToApi(v: string): number | null {
  if (v === 'Ja') return 1;
  if (v === 'Nein') return 2;
  return null;
}

// Dementia gradation (Leichtgradig/Mittelgradig/Schwer) is lost on
// Mamamia.dementia (yes/no enum). Capture it in dementia_description
// instead, so the agency sees the severity. 4-locale set.
function dementiaDescriptionFromForm(v: string): {
  de: string;
  en: string;
  pl: string;
} | null {
  if (!v) return null;
  if (v === 'Nein') {
    return {
      de: 'Keine Demenzdiagnose.',
      en: 'No dementia diagnosis.',
      pl: 'Brak rozpoznania demencji.',
    };
  }
  if (v === 'Vergesslich') {
    return {
      de: 'Keine Demenzdiagnose, aber etwas vergesslich.',
      en: 'No dementia diagnosis, but somewhat forgetful.',
      pl: 'Brak rozpoznania demencji, ale lekkie zapominanie.',
    };
  }
  const grad: Record<string, { de: string; en: string; pl: string }> = {
    Leichtgradig: { de: 'leichtgradig', en: 'mild', pl: 'łagodna' },
    Mittelgradig: { de: 'mittelgradig', en: 'moderate', pl: 'umiarkowana' },
    Schwer: { de: 'schwer', en: 'severe', pl: 'ciężka' },
  };
  const g = grad[v];
  if (!g) return null;
  return {
    de: `Demenzdiagnose: ${g.de}.`,
    en: `Dementia diagnosis: ${g.en}.`,
    pl: `Rozpoznana demencja: ${g.pl}.`,
  };
}

// customer_caregiver_wish.gender (wunschGeschlecht) — preferred caregiver
// gender. NOT the patient gender (that comes from anrede).
function wishGenderToApi(v: string): 'female' | 'male' | 'not_important' | null {
  if (v === 'Weiblich') return 'female';
  if (v === 'Männlich') return 'male';
  if (v === 'Egal') return 'not_important';
  return null;
}

// customer_caregiver_wish.smoking — caregiver smoking preference (yes
// means "smoking caregiver is OK"). Form question is "Darf die
// Betreuungsperson rauchen?". Default to "yes_outside" for Ja since
// that's the prod-most-common positive answer (5169 vs 142 plain "yes").
function wishSmokingToApi(v: string): 'yes_outside' | 'no' | 'not_important' | null {
  if (v === 'Ja' || v === 'Ja (nur Draußen)') return 'yes_outside';
  if (v === 'Nein') return 'no';
  // Native Mamamia value (monolith CalculatorField::CaregiverSmoking, 1286 rows on beta 07.12.2026).
  if (v === 'Egal') return 'not_important';
  return null;
}

// driving_license itself is set by the calculator (formularDaten →
// onboard). The patient form lets the customer specify the gearbox
// preference (Automatik / Schaltung / Egal), which Mamamia stores as
// customer_caregiver_wish.driving_license_gearbox. "Egal" maps to
// 'automatic' — same permissive default the onboard pass writes.
function wishDrivingGearboxToApi(v: string): 'automatic' | 'manual' | null {
  if (v === 'Schaltung') return 'manual';
  if (v === 'Automatik') return 'automatic';
  // 'Egal' → 'automatic' (permissive — any licensed cg can drive auto)
  if (v === 'Egal') return 'automatic';
  return null;
}

// Bucket strings (e.g. "71-80 kg" / "171-180 cm") map to Mamamia panel's
// internal bucket strings. For middle ranges Mamamia stores the bare
// bucket without unit ("71-80", "171-180"). For edge buckets Mamamia
// uses non-uniform conventions (verified live 2026-05-12 on Customer
// 8454 via DevTools after manual panel picks):
//   weight  "Unter 50 kg"  → "40-50"   (closed range, not "<50" / "less_50")
//   weight  "Über 100 kg"  → "> 100"   (with space, NOT "100+" / ">100")
//   height  "Unter 151 cm" → "140-150" (closed range, not "<151" / "less_151")
//   height  "Über 190 cm"  → "190+"    (NO space, plus suffix, NOT "> 190")
// Sending the wrong edge string makes Mamamia silently store nothing —
// patient form save appears to succeed but weight/height stay blank in
// the panel.
//
// Defense: en-dash "–" → ASCII hyphen "-" for legacy localStorage drafts
// saved with en-dash form options pre-2026-05-07.
const WEIGHT_EDGE: Record<string, string> = {
  'Unter 50': '40-50',
  'Über 100': '> 100',
};
const HEIGHT_EDGE: Record<string, string> = {
  'Unter 151': '140-150',
  'Über 190': '190+',
};
function normalizeBucket(s: string): string {
  const stripped = s.replace(/–/g, '-').replace(/\s*(?:kg|cm)$/, '');
  return WEIGHT_EDGE[stripped] ?? HEIGHT_EDGE[stripped] ?? stripped;
}

// Tool ids derived from mobility — mirrors
// supabase/functions/onboard-to-mamamia/mappers.ts:mapToolIds. Patient
// form has no "Pomoce" multi-select; tool_ids derive from mobility_id
// every save so they stay in sync when user changes mobility (otherwise
// proxy.PRESERVE_QUERY re-injects stale tools — verified 2026-05-07
// on Customer 7655 patient[1]: mobility_id=1 mobile + tools=[4,6]
// hoist+bed because couple-onboard set [4,6] for both, then patient
// form changed mobility but tools weren't refreshed).
//   bedridden (5)  → [4 Patient hoist, 6 Care bed]
//   wheelchair (4) → [3 Wheelchair]
//   walker (3)     → [2 Rollator]
//   walking-stick (2) → [1 Walking stick]
//   mobile (1) → [] (independent — no mobility aid; auto-adding
//                Gehstock falsifies the customer's choice)
// NEVER include id 7 (Others) — selecting it triggers a required
// "Jakie inne narzędzia są używane?" free-text we cannot fill.
function deriveToolIds(mobilityId: number): number[] {
  switch (mobilityId) {
    case 5: return [4, 6];
    case 4: return [3];
    case 3: return [2];
    case 2: return [1];
    default: return [];
  }
}

// Standard placeholder for `night_operations_description` when the
// patient form reports any night work (calculator-side question doesn't
// surface details, but Mamamia panel UI shows the description field as
// empty if not populated). Generic enough to be true regardless of the
// actual mix of overnight tasks.
// Exportiert, damit der Reverse-Mapper (mappers.ts) den Platzhalter vom
// echten Nutzertext unterscheiden kann und ihn nicht ins Formularfeld
// „Was ist in der Nacht zu machen?" zurückspiegelt.
export const STANDARD_NIGHT_OPS_DE =
  'Konkrete nächtliche Aufgaben werden direkt mit der Pflegekraft abgestimmt — typischerweise Toilettenbegleitung, Lagerung oder Beruhigung.';

function standardNightOpsDescription(no: string): {
  de: string;
  en: string;
  pl: string;
} | null {
  if (no === 'no') return null;
  return {
    de: STANDARD_NIGHT_OPS_DE,
    en:
      'Specific night-time tasks will be coordinated directly with the caregiver — typically toilet assistance, repositioning, or reassurance.',
    pl:
      'Konkretne zadania nocne będą uzgadniane bezpośrednio z opiekunką — zazwyczaj towarzyszenie do toalety, zmiana pozycji lub uspokojenie.',
  };
}

// Standard placeholder for `lift_description` when the patient form
// reports lifting is required (Heben erforderlich = Ja → lift_id=1).
// Mamamia panel "Kiedy potrzebne jest podnoszenie?" shows empty without
// it. Skipped for lift_id=2 (No — no lift needed).
function standardLiftDescription(liftId: number): {
  de: string;
  en: string;
  pl: string;
} | null {
  if (liftId !== 1) return null;
  return {
    de:
      'Konkrete Hilfe beim Transfer (z.B. Aufstehen, Umsetzen, Bett↔Rollstuhl) wird direkt mit der Pflegekraft abgestimmt.',
    en:
      'Specific transfer assistance (e.g. standing up, repositioning, bed↔wheelchair) will be coordinated with the caregiver.',
    pl:
      'Konkretna pomoc przy transferze (np. wstawanie, zmiana pozycji, łóżko↔wózek) będzie uzgadniana z opiekunką.',
  };
}

// Build a single patient object for UpdateCustomer.patients[].
// Threading existing `patientId` is critical — Mamamia SILENTLY DROPS fields
// like night_operations and incontinence when patient is new (no id) inside
// UpdateCustomer. With id, the same fields persist correctly.
// Hilfsmittel-Labels (Formular-Chips) → Mamamia-Tools-IDs — identisch zum
// SA-Wizard (mamamia-sadash NewJobWizard.vue TOOLS 1–7).
const TOOL_ID_BY_LABEL: Record<string, number> = {
  Gehstock: 1,
  Rollator: 2,
  Rollstuhl: 3,
  Patientenlifter: 4,
  Treppenlift: 5,
  Pflegebett: 6,
  Sonstiges: 7,
};

function toolIdsFromCsv(csv?: string): number[] {
  if (!csv) return [];
  return csv
    .split(',')
    .map(s => TOOL_ID_BY_LABEL[s.trim()])
    .filter((n): n is number => typeof n === 'number');
}

// Multi answers of the new form: "a; b" (tools, pets and room equipment use "a, b").
const teile = (text: string | undefined, trenner: ',' | ';' = ';'): string[] =>
  (text ?? '').split(trenner).map(s => s.trim()).filter(Boolean);
const NICHTS_DAVON = 'Nichts davon';

/** Tools the customer ticked that Mamamia has no list entry for (never mapped to id 7 "Others"). */
export function toolsOhneMamamiaId(csv?: string): string[] {
  return teile(csv, ',').filter(l => TOOL_ID_BY_LABEL[l] === undefined);
}

/** "Was kommt im Alltag vor?" as one sentence, empty without a real answer. */
function alltagSatz(verhalten?: string): string {
  const v = teile(verhalten).filter(x => x !== NICHTS_DAVON);
  return v.length > 0 ? `Im Alltag: ${v.join('; ')}.` : '';
}

function buildPatient(
  gender: string,
  year: string,
  pflegegrad: string,
  mobility: string,
  nacht: string,
  heben: string,
  demenz: string,
  inkontinenz: string,
  gewicht: string,
  groesse: string,
  hilfsmittel: string,
  nachtDetail: string,
  patientId?: number,
  neu: { transfer?: string; verhalten?: string } = {},
): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (typeof patientId === 'number') p.id = patientId;

  const g = genderToApi(gender);
  if (g) p.gender = g;

  const y = parseYear(year);
  if (y) p.year_of_birth = y;

  // care_level: 1-5 = Pflegegrad N; null = "Keine" (explicit no PG);
  // undefined = field untouched. Mamamia akceptuje null natywnie.
  const pg = parsePflegegrad(pflegegrad);
  if (pg !== undefined) p.care_level = pg;

  const mob = MOBILITY_BY_LABEL[mobility];
  if (mob !== undefined) {
    p.mobility_id = mob;
    // Derive tool_ids every save so they stay in sync when mobility
    // changes (proxy PRESERVE_QUERY would otherwise re-inject stale tools
    // from a previous mobility — Bug #13b on Customer 7655 patient[1]).
    p.tool_ids = deriveToolIds(mob);
  }
  // Explizite Hilfsmittel-Auswahl aus dem Formular gewinnt gegen die
  // Mobilitäts-Ableitung — der Nutzer weiß, was wirklich im Haus ist.
  const explicitTools = toolIdsFromCsv(hilfsmittel);
  if (explicitTools.length > 0) {
    // The new tool list no longer offers the walking stick; the mobility answer already says it.
    p.tool_ids = mob === 2 && !explicitTools.includes(1) ? [1, ...explicitTools] : explicitTools;
  }

  const na = nachtToApi(nacht);
  if (na) p.night_operations = na;

  const dem = dementiaToApi(demenz);
  if (dem) p.dementia = dem;

  const inc = incontinenceToApi(inkontinenz);
  Object.assign(p, inc);

  // weight/height bucket — normalize en-dash to ASCII hyphen so Mamamia
  // panel dropdown matches its enum (verified 2026-05-07 on Customer 7653).
  if (gewicht) p.weight = normalizeBucket(gewicht);
  if (groesse) p.height = normalizeBucket(groesse);

  const lift = liftIdToApi(heben);
  if (lift !== null) {
    p.lift_id = lift;
    // lift_description: base + _de only. Mamamia backend AI translator
    // auto-fills _en/_pl from the German source — sending them ourselves
    // causes inconsistent state (verified live on customer 8528, 2026-05-15).
    // Base + _de matches what the Mamamia panel sends on manual agent save.
    const ldesc = standardLiftDescription(lift);
    if (ldesc) {
      // The customer's own answer ("Wie kommt die Person aus dem Bett …?") beats the placeholder.
      const transfer = neu.transfer?.trim();
      const text = transfer ? `Beim Aufstehen aus dem Bett oder vom Stuhl: ${transfer}.` : ldesc.de;
      p.lift_description = text;
      p.lift_description_de = text;
    }
  }

  // dementia_description: base + _de only. Captures gradation
  // (leichtgradig/mittelgradig/schwer) that Mamamia.dementia (yes/no)
  // doesn't carry on its own. See lift_description comment.
  const demDesc = dementiaDescriptionFromForm(demenz);
  if (demDesc) {
    const alltag = demenz === 'Nein' ? '' : alltagSatz(neu.verhalten);
    const text = alltag ? `${demDesc.de} ${alltag}` : demDesc.de;
    p.dementia_description = text;
    p.dementia_description_de = text;
  }

  // night_operations_description: base + _de only. Echter Nutzertext aus
  // „Was ist in der Nacht zu machen?" gewinnt gegen den Platzhalter.
  if (na && na !== 'no') {
    const userText = nachtDetail.trim();
    const text = userText || standardNightOpsDescription(na)?.de;
    if (text) {
      p.night_operations_description = text;
      p.night_operations_description_de = text;
    }
  }

  return p;
}

export interface CaregiverWishPatch {
  gender?: 'female' | 'male' | 'not_important';
  smoking?: 'yes_outside' | 'no' | 'not_important';
  shopping?: 'yes' | 'no' | 'occasionally';
  // Wish enum: "yes" = customer requires license, "not_important" = doesn't
  // care. Literal "no" is not a valid Mamamia value (would mean "I require
  // a caregiver WITHOUT a license") and crashes the resolver — see
  // mapper comment near where this is written.
  driving_license?: 'yes' | 'not_important';
  driving_license_gearbox?: 'automatic' | 'manual';
  tasks?: string;
  tasks_de?: string;
  other_wishes?: string;
  other_wishes_de?: string;
}

// MAMAMIA_WISH_ALLOWED in mamamia-proxy/actions.ts must include 'shopping'
// for this to actually reach Mamamia. Update there in tandem.

// Auto-summary for `Customer.job_description`. Patient form doesn't have
// a "krótki opis sytuacji" free-text — but Mamamia panel + caregiver
// listings render this prominently. Generate a one-liner from the form
// data so the agency / caregivers get a quick picture.
//
// Mamamia UpdateCustomer mutation only exposes `$job_description` (single
// string, no locale variants — verified 2026-05-05 via Bug #9 attempt
// that broke all updateCustomer calls). Stick to DE.
/** Every description the portal writes starts with this; anything else in Mamamia was written by a person. */
const PORTAL_KOPF = '24-Stunden-Betreuung gesucht.';

/** The portal's AI text with the portal's first sentence, so the next customer save still recognises it as the portal's. */
export function mitPortalKopf(text: string): string {
  const t = text.trim();
  return t.startsWith(PORTAL_KOPF) ? t : `${PORTAL_KOPF} ${t}`;
}

function buildJobDescriptionSummary(form: PatientFormShape): string {
  const parts: string[] = [];

  // Headline: 24h-Betreuung + Pflegegrad
  const pg = parsePflegegrad(form.pflegegrad);
  if (pg === null) {
    parts.push(`${PORTAL_KOPF} Kein offizieller Pflegegrad.`);
  } else if (pg) {
    parts.push(`${PORTAL_KOPF} Pflegegrad ${pg}.`);
  } else {
    parts.push(PORTAL_KOPF);
  }

  // Anzahl + Mobilität
  const couple = form.anzahl === '2';
  const mobLabel = form.mobilitaet ? form.mobilitaet.toLowerCase() : null;
  if (couple) {
    parts.push('Ehepaar — beide Personen benötigen Betreuung.');
  }
  if (mobLabel) {
    parts.push(`Mobilität: ${mobLabel}.`);
  }

  // Demenz (gradation if available)
  if (form.demenz === 'Vergesslich') {
    parts.push('Gedächtnis: etwas vergesslich, keine Demenzdiagnose.');
  } else if (form.demenz && form.demenz !== 'Nein') {
    parts.push(`Demenzdiagnose: ${form.demenz.toLowerCase()}.`);
  }

  // Inkontinenz
  if (form.inkontinenz && form.inkontinenz !== 'Nein') {
    parts.push(`Inkontinenz: ${form.inkontinenz.toLowerCase()}.`);
  }

  // Nachteinsätze
  if (form.nacht && form.nacht !== 'Nein') {
    parts.push(`Nächtliche Unterstützung: ${form.nacht.toLowerCase()}.`);
  }

  // Einkäufe — das „Wie" hat kein eigenes Mamamia-Feld (wish.shopping ist
  // nur das Enum), darum landet es hier in der Beschreibung.
  if (form.einkaeufe && form.einkaeufe !== 'Nein') {
    const wie = form.einkaeufeWie?.trim();
    parts.push(`Einkäufe durch die Betreuungskraft: ${form.einkaeufe === 'Gelegentlich' ? 'gelegentlich' : 'ja'}${wie ? ` (${wie})` : ''}.`);
  }

  return parts.join(' ');
}

// ── New care form (12/2026): answers without a Mamamia field, as readable job_description segments ──
// Who each cared-for person is to the contact person, one line per person.
const FUER_WEN_TEXT: Record<string, string> = {
  'Meine Mutter': 'Mutter der Kontaktperson',
  'Mein Vater': 'Vater der Kontaktperson',
  'Meine Partnerin / mein Partner': 'Partnerin oder Partner der Kontaktperson',
  'Ich selbst': 'die Kontaktperson selbst',
  'Eine andere Person': 'eine andere Person',
};

// Equipment ids verified on beta 07.12.2026 and hardcoded the same way in the monolith (HpMappingService::EQUIPMENT_MAP).
const EQUIPMENT_ID_BY_LABEL: Record<string, number> = { Fernseher: 1, 'Eigenes Bad': 2, 'Eigene Küche': 6 };

const klein = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const datumDe = (iso?: string): string => {
  const m = (iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
};

function personSegmente(
  titel: (t: string) => string,
  a: {
    veraendert?: string; entlassen?: string; transfer?: string; heben?: string; hilfe?: string;
    demenz?: string; verhalten?: string; besonderheiten?: string; hilfsmittel?: string;
  },
): string[] {
  const aus: string[] = [];
  const anlass = teile(a.veraendert);
  if (anlass.length > 0) {
    const tag = anlass.includes('Nach einem Krankenhausaufenthalt') ? datumDe(a.entlassen) : '';
    aus.push(`${titel('Anlass')}: ${anlass.join('; ')}${tag ? ` (Entlassung aus dem Krankenhaus am ${tag})` : ''}`);
  }
  // With "Heben erforderlich = Ja" the answer already sits in lift_description.
  const transfer = a.transfer?.trim();
  if (transfer && a.heben !== 'Ja') aus.push(`${titel('Aufstehen aus Bett oder Stuhl')}: ${klein(transfer)}`);
  const hilfe = teile(a.hilfe).map(t => {
    const i = t.lastIndexOf(': ');
    return i > 0 ? `${t.slice(0, i)} (${klein(t.slice(i + 2))})` : t;
  });
  if (hilfe.length > 0) aus.push(`${titel('Hilfe im Alltag')}: ${hilfe.join(', ')}`);
  // Without a dementia diagnosis the panel may hide dementia_description, so the everyday answers also go here.
  const alltag = a.demenz === 'Vergesslich' ? alltagSatz(a.verhalten) : '';
  if (alltag) aus.push(`${titel('Etwas vergesslich')}: ${alltag.slice('Im Alltag: '.length, -1)}`);
  const besonder = teile(a.besonderheiten).filter(x => x !== NICHTS_DAVON);
  if (besonder.length > 0) aus.push(`${titel('Medizinische Besonderheiten')}: ${besonder.join(', ')}`);
  const tools = toolsOhneMamamiaId(a.hilfsmittel);
  if (tools.length > 0) aus.push(`${titel('Weitere Hilfsmittel')}: ${tools.join(', ')}`);
  return aus;
}

/** Segments for the new answers; an old form without them yields none. */
export function neueAntwortenAlsText(form: PatientFormShape): string[] {
  const zwei = form.anzahl === '2';
  const aus: string[] = [];
  // One line per cared-for person; an answer that is not on the list is not written.
  [form.fuerWen, ...(zwei ? [form.p2_fuerWen] : [])].forEach((antwort, i) => {
    const wen = antwort ? FUER_WEN_TEXT[antwort] : undefined;
    if (wen) aus.push(`${zwei ? `Betreut wird (Person ${i + 1})` : 'Betreut wird'}: ${wen}`);
  });
  aus.push(...personSegmente(t => (zwei ? `${t} (Person 1)` : t), {
    veraendert: form.veraendert, entlassen: form.entlassen, transfer: form.transfer, heben: form.heben, hilfe: form.hilfe,
    demenz: form.demenz, verhalten: form.verhalten, besonderheiten: form.besonderheiten, hilfsmittel: form.hilfsmittel,
  }));
  if (zwei) {
    aus.push(...personSegmente(t => `${t} (Person 2)`, {
      veraendert: form.p2_veraendert, entlassen: form.p2_entlassen, transfer: form.p2_transfer, heben: form.p2_heben,
      hilfe: form.p2_hilfe, demenz: form.p2_demenz, verhalten: form.p2_verhalten,
      besonderheiten: form.p2_besonderheiten, hilfsmittel: form.p2_hilfsmittel,
    }));
  }
  const mit = teile(form.mitbewohner).map(m => {
    if (m === 'Ich selbst') return 'die Kontaktperson';
    const wer = form.mbAndere?.trim();
    return m === 'Andere' && wer ? `Andere (${wer})` : m;
  });
  if (mit.length > 0) aus.push(`Im Haushalt leben außerdem: ${mit.join(', ')}`);
  if (form.einkaufWer === 'Die Familie') aus.push('Einkäufe: erledigt die Familie');
  else if (form.einkaufWer === 'Lieferdienst') aus.push('Einkäufe: kommen per Lieferdienst');
  const raum = teile(form.ausstattung, ',');
  if (raum.length > 0) aus.push(`Für die Betreuungskraft vorhanden: ${raum.join(', ')}`);
  if (form.familieWo?.trim()) aus.push(`Nächste Kontaktperson aus der Familie: ${klein(form.familieWo.trim())}`);
  return aus;
}

/** Registry #196: what Mamamia holds when the customer saves. Derived values and placeholders of the
 *  portal never replace what the advisor (SA portal or panel) entered there. */
export interface MamamiaBestand {
  equipmentIds: number[];
  jobDescription: string;
  /** Someone wrote into a patient's features_condition; the portal never does, the SA portal and the panel do. */
  beraterinHatBearbeitet: boolean;
  /** Texts the customer form no longer asks (the advisor does); non-empty in Mamamia ⇒ not sent. */
  pflegedienstText?: string;
  aufgaben?: string;
  sonstigeWuensche?: string;
  patients: Array<{
    id: number;
    mobilityId: number | null;
    liftDescription: string;
    nachtText?: string;
    /** Dementia answer as the form reads it back from Mamamia. */
    demenz: string;
    dementiaDescription: string;
  }>;
}

/** Drops from the patch what the advisor entered and the customer did not change. */
function bestandBehalten(patch: MappedCustomerPatch, form: PatientFormShape, bestand: MamamiaBestand): void {
  if (bestand.equipmentIds.length > 0) delete patch.equipment_ids;
  const text = bestand.jobDescription.trim();
  const jobDescriptionDerBeraterin = text !== '' && (bestand.beraterinHatBearbeitet || !text.startsWith(PORTAL_KOPF));
  if (jobDescriptionDerBeraterin) {
    delete patch.job_description;
    delete patch.job_description_de;
  }
  // The SA portal writes some of these only to the base column, some only to _de: reading one and writing both would put an older text back.
  const vorhanden = (s: string | undefined) => (s ?? '').trim() !== '';
  if (vorhanden(bestand.pflegedienstText)) {
    delete patch.day_care_facility_description;
    delete patch.day_care_facility_description_de;
  }
  const wish = patch.customer_caregiver_wish;
  if (wish && vorhanden(bestand.aufgaben)) {
    delete wish.tasks;
    delete wish.tasks_de;
  }
  if (wish && vorhanden(bestand.sonstigeWuensche)) {
    delete wish.other_wishes;
    delete wish.other_wishes_de;
  }
  const antworten = [
    { mobilitaet: form.mobilitaet, demenz: form.demenz },
    { mobilitaet: form.p2_mobilitaet, demenz: form.p2_demenz },
  ];
  (patch.patients ?? []).forEach((p, i) => {
    const alt = bestand.patients.find(b => b.id === p.id);
    if (!alt) return;
    // Without tool_ids the proxy keeps the aids in Mamamia; a new mobility still derives them (Bug #13b).
    if (MOBILITY_BY_LABEL[antworten[i].mobilitaet] === alt.mobilityId) delete p.tool_ids;
    if (alt.liftDescription.trim() !== '') {
      delete p.lift_description;
      delete p.lift_description_de;
    }
    if (vorhanden(alt.nachtText)) {
      delete p.night_operations_description;
      delete p.night_operations_description_de;
    }
    if (alt.dementiaDescription.trim() !== '' && antworten[i].demenz === alt.demenz) {
      delete p.dementia_description;
      delete p.dementia_description_de;
    }
  });
}

export interface MappedCustomerPatch {
  // Fields that land on Customer root.
  // first_name/last_name: Customer-Identität → Mamamia-Panel "Kundenname".
  // Seit Marcin den Namen aus dem Kostenrechner (jetzt optional) in Schritt 5
  // des Portals verschoben hat, muss der Patientenbogen-Save den Namen an
  // Mamamia nachreichen — onboard setzt ihn nur einmal beim Portal-Open aus
  // lead.vorname/nachname, sonst bleibt der Customer namenlos
  // (Customer.first_name/last_name = null). Aus form.name via
  // splitCustomerName, nur wenn nicht leer (kein Überschreiben mit '').
  first_name?: string;
  last_name?: string;
  // job_description: base + _de mirror what the Mamamia panel sends on
  // manual agent save. Mamamia backend AI translator handles _en/_pl
  // from the German source automatically.
  job_description?: string;
  job_description_de?: string;
  other_people_in_house?: string;
  smoking_household?: 'yes' | 'yes_outside' | 'no';
  has_family_near_by?: 'yes' | 'no';
  internet?: 'yes' | 'no';
  accommodation?: string;
  location_id?: number;
  location_custom_text?: string;
  phone?: string;
  // ── Newly mapped (post-2026-04-28 audit) ──
  urbanization_id?: number;
  day_care_facility?: 'yes' | 'no';
  // Bug #13k (2026-05-07): mutation accepts dedicated description fields
  // (verified live via introspection + Customer 7659 sanity).
  // Base + _de only — _en/_pl auto-filled by Mamamia AI translator.
  day_care_facility_description?: string;
  day_care_facility_description_de?: string;
  pets?: string;
  is_pet_dog?: boolean;
  is_pet_cat?: boolean;
  is_pet_other?: boolean;
  caregiver_accommodated?: string;
  // Equipment ids ([Int]) — populated with sensible default (TV + Bathroom)
  // since the patient form doesn't ask. Mamamia panel "Wyposażenie
  // zakwaterowania" is a required-looking multi-select; an empty list
  // surfaces as missing config to the agency.
  equipment_ids?: number[];
  // Bug #13l: Mamamia panel "Lokalizacja opieki" reads z
  // customer_contract.location_id (NIE z Customer.location_id top-level).
  // phone: Mamamia panel "Dane kontaktowe" reads from customer_contract.phone,
  // NOT Customer.phone top-level (same trap as Bug #13l with location_id).
  // We write to both so panel renders + agency tooling that queries the
  // top-level field also sees the value.
  // Voll befüllt, weil das Mamamia-Panel "Lokalizacja opieki" UND die
  // Kontakt-/Adressdaten aus diesem (singularen patient_contact) Record liest.
  // Nur location_id+phone (alt) → Panel halb leer: zip/city/Name fehlen.
  // email wird bewusst NICHT geschrieben — Mamamia validiert
  // customer_contract.email streng (lehnt plus-adressierte/Test-Domains ab) und
  // eine abgelehnte Email lässt den GANZEN UpdateCustomer fehlschlagen → die
  // patients werden gewiped. Customer.email trägt die Email ohnehin.
  customer_contract?: {
    location_id?: number;
    location_custom_text?: string;
    phone?: string;
    zip_code?: string;
    city?: string;
    salutation?: string;
    first_name?: string;
    last_name?: string;
    // Nur bei Vermittler-Leads (Registry #67): ohne sie defaultet Mamamia auf
    // true und spiegelt beim naechsten UpdateCustomer die Daten der ersten
    // Kontaktperson in diese Zeile — das ist dort der Vermittler, womit
    // "Herr Bernd Walde" wieder unter der Adresse des Patienten stuende.
    is_same_as_first_patient?: boolean;
    is_same_as_contact?: boolean;
  };
  customer_caregiver_wish?: CaregiverWishPatch;
  // Patient array.
  patients?: Array<Record<string, unknown>>;
}

// Split a free-text contact name ("Anna Maria Müller") into Vorname/Nachname:
// first token = Vorname, the rest = Nachname (single token → only Vorname).
// Mirrors the split the portal uses for the leads.vorname/nachname bridge
// sync, so Mamamia Customer.first_name/last_name stays consistent with the
// lead row. Trims; returns '' for an absent part.
export function splitCustomerName(
  name: string | null | undefined,
): { vorname: string; nachname: string } {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    vorname: parts.length > 0 ? parts[0] : '',
    nachname: parts.length > 1 ? parts.slice(1).join(' ') : '',
  };
}

// Lead-Anrede (deutsch "Herr"/"Frau") → Mamamia salutation enum "Mr."/"Mrs.".
// Unbekannt/leer → undefined (kein falscher Default in den Vertrag schreiben).
function salutationToApi(anrede: string | null | undefined): 'Mr.' | 'Mrs.' | undefined {
  const v = (anrede ?? '').toString().trim().toLowerCase();
  if (v === 'frau' || v === 'mrs.' || v === 'mrs') return 'Mrs.';
  if (v === 'herr' || v === 'mr.' || v === 'mr') return 'Mr.';
  return undefined;
}

export function mapPatientFormToUpdateCustomerInput(
  form: PatientFormShape,
  opts: {
    locationId?: number | null;
    existingPatientIds?: number[];
    // Kontaktperson (Osoba Kontaktowa) aus dem Lead/Kostenrechner — füllt
    // customer_contract.salutation/first_name/last_name, damit das Panel die
    // Kontaktdaten zeigt (nicht nur Customer.first_name top-level).
    contact?: { anrede?: string | null; vorname?: string | null; nachname?: string | null };
    /* Vermittler-Lead: `contact` traegt dann den HAUSHALT (der Aufrufer
       waehlt ihn aus patient_*), und die Zeile bekommt die expliziten
       Spiegel-Flags. Bei allen uebrigen Kunden bleibt der Patch bitgleich. */
    vermittler?: boolean;
    /* Registry #131: ein Einsatz ist schon angenommen — Name, Anrede und Telefon
       der betreuten Person kommen dann aus dem Vertragsformular (acceptanceSync)
       und werden hier NICHT mehr mit der Kontaktperson ueberschrieben. Einsatzort
       (location_id, zip_code, city) schreibt der Bogen weiter. */
    vertragAusAnnahme?: boolean;
    /** Registry #196: Mamamia state at save time; without it the patch is the same as before. */
    bestand?: MamamiaBestand;
  } = {},
): MappedCustomerPatch {
  const patch: MappedCustomerPatch = {};
  const ids = opts.existingPatientIds ?? [];

  // Customer identity → Mamamia first_name/last_name (panel "Kundenname").
  // Seit 14.06.2026 ist `form.name` deprecated — der Name kommt jetzt aus
  // dem Kostenrechner und wird via onboard-to-mamamia gesetzt. Das Patient-
  // Form-UI fragt ihn nicht mehr ab, also ist `form.name` praktisch immer
  // leer und der if-Guard greift. Der Block bleibt für (a) Defensive bei
  // alten localStorage-Drafts mit gesetztem Wert und (b) Test-Kompatibilität
  // — die existierenden Tests sind so geschrieben, dass ein gesetzter
  // form.name das first_name/last_name-Mapping triggert.
  const { vorname, nachname } = splitCustomerName(form.name);
  if (vorname) patch.first_name = vorname;
  if (nachname) patch.last_name = nachname;

  // Patient 1 always present.
  const patients: Array<Record<string, unknown>> = [
    buildPatient(
      form.geschlecht,
      form.geburtsjahr,
      form.pflegegrad,
      form.mobilitaet,
      form.nacht,
      form.heben,
      form.demenz,
      form.inkontinenz,
      form.gewicht,
      form.groesse,
      form.hilfsmittel ?? '',
      form.nachtDetail ?? '',
      ids[0],
      { transfer: form.transfer, verhalten: form.verhalten },
    ),
  ];

  // Patient 2 when "anzahl=2".
  if (form.anzahl === '2') {
    patients.push(buildPatient(
      form.p2_geschlecht,
      form.p2_geburtsjahr,
      form.p2_pflegegrad,
      form.p2_mobilitaet,
      form.p2_nacht,
      form.p2_heben,
      form.p2_demenz,
      form.p2_inkontinenz,
      form.p2_gewicht,
      form.p2_groesse,
      form.p2_hilfsmittel ?? '',
      form.p2_nachtDetail ?? '',
      ids[1],
      { transfer: form.p2_transfer, verhalten: form.p2_verhalten },
    ));
  }

  patch.patients = patients;

  // customer_contract — das Mamamia-Panel liest "Lokalizacja opieki" UND die
  // Kontakt-/Adressdaten aus diesem singularen Record. VOLL befüllen, sonst ist
  // das Panel halb leer:
  //   - location_id (resolved PLZ) → Lokalizacja opieki
  //   - location_custom_text + zip_code/city (aus dem Formular) → Adresse
  //     vollständig (location_id allein lässt zip/city null = "nur teilweise")
  //   - salutation/first_name/last_name (Lead-Kontakt) → Kontaktdaten
  // phone wird unten (phone-Block) ergänzt; email NICHT (siehe Typ-Kommentar).
  const cc: NonNullable<MappedCustomerPatch['customer_contract']> = {};
  if (opts.locationId) {
    patch.location_id = opts.locationId;
    cc.location_id = opts.locationId;
  } else {
    const locText = `${form.plz ?? ''} ${form.ort ?? ''}`.trim();
    if (locText) patch.location_custom_text = locText;
  }
  const plzTrim = form.plz?.trim();
  if (plzTrim) cc.zip_code = plzTrim;
  const ortTrim = form.ort?.trim();
  if (ortTrim) cc.city = ortTrim;
  const kontakt = opts.vertragAusAnnahme ? undefined : opts.contact;
  const cSal = salutationToApi(kontakt?.anrede);
  if (cSal) cc.salutation = cSal;
  const cVor = kontakt?.vorname?.trim();
  if (cVor) cc.first_name = cVor;
  const cNach = kontakt?.nachname?.trim();
  if (cNach) cc.last_name = cNach;
  if (opts.vermittler) {
    cc.is_same_as_first_patient = false;
    cc.is_same_as_contact = false;
  }
  if (Object.keys(cc).length > 0) {
    patch.customer_contract = { ...(patch.customer_contract ?? {}), ...cc };
  }

  // ── Customer-level fields ────────────────────────────────────────────
  const acc = accommodationToApi(form.wohnungstyp);
  if (acc) patch.accommodation = acc;

  const urb = urbanizationIdToApi(form.urbanisierung);
  if (urb !== null) patch.urbanization_id = urb;

  const dcf = dayCareFacilityToApi(form.pflegedienst);
  if (dcf) patch.day_care_facility = dcf;
  // pflegedienst description: serialize frequency + tasks and stash on
  // `job_description` (the only writable free-text field on UpdateCustomer
  // — the dedicated day_care_facility_description column is read-only via
  // GraphQL). See `MappedCustomerPatch` comment for context.

  const petsObj = petsToApi(form.tiere);
  if (petsObj.pets) {
    patch.pets = petsObj.pets;
    patch.is_pet_dog = petsObj.is_pet_dog;
    patch.is_pet_cat = petsObj.is_pet_cat;
    patch.is_pet_other = petsObj.is_pet_other;
  }

  const cga = caregiverAccommodatedToApi(form.unterbringung);
  if (cga) patch.caregiver_accommodated = cga;

  // other_people_in_house — from form.haushalt ('Ja'/'Nein'), NOT from anzahl.
  // anzahl = how many people need care; haushalt = are there OTHER non-care
  // people in the household (maps from calculator's weitere_personen: ja/nein).
  if (form.haushalt === 'Ja') patch.other_people_in_house = 'yes';
  else if (form.haushalt === 'Nein') patch.other_people_in_house = 'no';

  const fam = yesNoToApi(form.familieNahe);
  if (fam) patch.has_family_near_by = fam;

  const net = yesNoToApi(form.internet);
  if (net) patch.internet = net;

  // Phone — Seit 14.06.2026 deprecated parallel zu form.name: das Telefon
  // kommt jetzt aus dem Kostenrechner via onboard-to-mamamia. Block bleibt
  // defensiv für alte localStorage-Drafts + Test-Kompatibilität.
  //
  // Write to both Customer.phone (top-level) AND customer_contract.phone.
  // The Mamamia panel's contact section renders contract.phone — top-level
  // alone leaves the panel blank (verified live 2026-05-18 on Customer
  // 8569: Customer.phone set, contract.phone null, panel showed empty).
  // Same pattern as Bug #13l for location_id.
  const phoneTrimmed = form.phone?.trim();
  if (phoneTrimmed) {
    patch.phone = phoneTrimmed;
    if (!opts.vertragAusAnnahme) {
      patch.customer_contract = { ...(patch.customer_contract ?? {}), phone: phoneTrimmed };
    }
  }

  // ── customer_caregiver_wish nested ───────────────────────────────────
  // wunschGeschlecht / rauchen / aufgaben / sonstigeWuensche all live
  // here — they are caregiver preferences, NOT customer attributes.
  // Pre-2026-04-28 audit they leaked into smoking_household + job_description.
  const wish: CaregiverWishPatch = {};
  const wg = wishGenderToApi(form.wunschGeschlecht);
  if (wg) wish.gender = wg;
  const ws = wishSmokingToApi(form.rauchen);
  if (ws) wish.smoking = ws;
  // Mamamia `customer_caregiver_wish.driving_license` is the CUSTOMER'S
  // REQUIREMENT toward the caregiver:
  //   "yes"           = customer requires a caregiver with a license
  //   "not_important" = customer doesn't care either way
  //   ("no" would mean "I require a caregiver WITHOUT a license" — nonsense;
  //    not a real enum value, Mamamia resolver NPE's on it.)
  // UI label "Nein" means "I don't need a driver", which semantically maps
  // to "not_important", not to a literal "no" requirement. This matches the
  // onboard mapper (mapDrivingLicense in onboard-to-mamamia/mappers.ts).
  if (form.fuehrerschein === 'Ja') wish.driving_license = 'yes';
  else if (form.fuehrerschein === 'Nein') wish.driving_license = 'not_important';
  const wgear = form.fuehrerschein === 'Ja' ? wishDrivingGearboxToApi(form.wunschGetriebe) : undefined;
  if (wgear) wish.driving_license_gearbox = wgear;
  if (form.aufgaben) {
    wish.tasks = form.aufgaben;
    wish.tasks_de = form.aufgaben;
  }
  if (form.sonstigeWuensche) {
    wish.other_wishes = form.sonstigeWuensche;
    wish.other_wishes_de = form.sonstigeWuensche;
  }
  // Einkäufe fragt seit 09.12.2026 die Beraterin: ohne Antwort geht nichts an mamamia (vorher stiller Default 'no').
  if (form.einkaeufe === 'Ja') wish.shopping = 'yes';
  else if (form.einkaeufe === 'Gelegentlich') wish.shopping = 'occasionally';
  else if (form.einkaeufe === 'Nein') wish.shopping = 'no';
  if (Object.keys(wish).length > 0) {
    patch.customer_caregiver_wish = wish;
  }

  // ── Raucherhaushalt → Customer.smoking_household (in der Proxy-Allow-
  // List enthalten; Enum wie onboard-to-mamamia/types.ts). Nur setzen wenn
  // beantwortet — kein Überschreiben mit einem stillen Default.
  if (form.raucherhaushalt === 'Ja') patch.smoking_household = 'yes';
  else if (form.raucherhaushalt === 'Ja, nur draußen') patch.smoking_household = 'yes_outside';
  else if (form.raucherhaushalt === 'Nein') patch.smoking_household = 'no';

  // ── equipment_ids: derived from form.badezimmer (Eigenes Badezimmer).
  // id=1 = Own TV (always included — assumed standard).
  // id=2 = Own Bathroom — included only when customer answers 'Ja'.
  // Mamamia panel "Wyposażenie zakwaterowania" shows "Bitte wählen" when
  // equipment_ids is empty; TV ensures the field is never blank.
  const equipIds = [1]; // own TV always
  if (form.badezimmer === 'Ja') equipIds.push(2);
  // New form asks "Was hat die Betreuungskraft für sich?": then only what was ticked, no assumed TV.
  const raum = teile(form.ausstattung, ',');
  patch.equipment_ids = raum.length > 0
    ? Object.keys(EQUIPMENT_ID_BY_LABEL).filter(l => raum.includes(l)).map(l => EQUIPMENT_ID_BY_LABEL[l])
    : equipIds;

  // ── Pflegedienst description — dedicated fields (Bug #13k) ────────────
  // Mamamia panel "Jak często i jakie zadania wykonuje Pflegedienst?" is
  // backed by `day_care_facility_description{,_de,_en,_pl}`. Schema
  // accepts these args on UpdateCustomer (verified live 2026-05-07 on
  // Customer 7659). Send 3 locales — Mamamia stores them independently.
  // The no-locale `day_care_facility_description` mirrors `_de` so panel
  // language fallback works.
  if (dcf === 'yes') {
    const desc = buildDayCareFacilityDescription(
      form.pflegedienstHaeufigkeit ?? '',
      form.pflegedienstAufgaben ?? '',
    );
    // Die Zusatzfelder (Häufigkeit/Aufgaben) wurden aus dem Portal-Formular
    // entfernt (Martin, 2026-07-08) — mamamia verlangt bei 'yes' aber weiter
    // eine Beschreibung (sonst Validierungs-Deadlock, siehe pre-2026-05-05).
    // Ohne Details deshalb ein ehrlicher Standard-Text.
    const de = desc?.de || 'Pflegedienst ist im Einsatz — Details (Häufigkeit/Aufgaben) bitte im Erstgespräch klären.';
    // base + _de only; _en/_pl auto-filled by Mamamia AI translator.
    patch.day_care_facility_description = de;
    patch.day_care_facility_description_de = de;
  }

  // ── job_description: auto-summary + medical diagnoses ─────────────────
  // Auto-summary gives caregivers / agency a quick picture of the
  // situation since the form doesn't have a "krótki opis sytuacji"
  // free-text. Diagnosen append. Pflegedienst details NO longer pakowane
  // tutaj — siedzą na dedykowanych polach (Bug #13k).
  const jobParts: string[] = [];
  jobParts.push(buildJobDescriptionSummary(form));
  // Since 12/2026 `diagnosen` belongs to person 1; a couple with a second list gets both labelled.
  const p2Diagnosen = form.anzahl === '2' ? form.p2_diagnosen?.trim() : '';
  if (form.diagnosen) {
    jobParts.push(`${p2Diagnosen ? 'Diagnosen (Person 1)' : 'Diagnosen'}: ${form.diagnosen}`);
  }
  if (p2Diagnosen) jobParts.push(`Diagnosen (Person 2): ${p2Diagnosen}`);
  jobParts.push(...neueAntwortenAlsText(form));
  // Send to both base and _de — matches what the Mamamia panel sends
  // on a manual agent save (verified live on customer 8528, 2026-05-15).
  // Mamamia backend AI translator fills _en/_pl from the German source.
  const jobDescription = jobParts.join(' | ');
  patch.job_description = jobDescription;
  patch.job_description_de = jobDescription;

  if (opts.bestand) bestandBehalten(patch, form, opts.bestand);
  return patch;
}
