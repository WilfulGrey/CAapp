import { describe, it, expect } from 'vitest';
import {
  mapPatientFormToUpdateCustomerInput,
  splitCustomerName,
  type PatientFormShape,
} from '../../lib/mamamia/patientFormMapper';

function makeForm(overrides: Partial<PatientFormShape> = {}): PatientFormShape {
  return {
    anzahl: '1',
    geschlecht: 'Weiblich',
    geburtsjahr: '1945',
    pflegegrad: 'Pflegegrad 3',
    gewicht: '70–90 kg',
    groesse: '155–165 cm',
    mobilitaet: 'Rollstuhlfähig',
    heben: 'Nein',
    demenz: 'Nein',
    inkontinenz: 'Nein',
    nacht: 'Nein',
    p2_geschlecht: '',
    p2_geburtsjahr: '',
    p2_pflegegrad: '',
    p2_gewicht: '',
    p2_groesse: '',
    p2_mobilitaet: '',
    p2_heben: '',
    p2_demenz: '',
    p2_inkontinenz: '',
    p2_nacht: '',
    diagnosen: '',
    plz: '10115',
    ort: 'Berlin',
    haushalt: 'Ehepartner/in',
    wohnungstyp: 'Einfamilienhaus',
    urbanisierung: 'Großstadt',
    familieNahe: 'Ja',
    pflegedienst: 'Nein',
    pflegedienstHaeufigkeit: '',
    pflegedienstAufgaben: '',
    internet: 'Ja',
    tiere: 'Keine',
    unterbringung: 'Zimmer in den Räumlichkeiten',
    badezimmer: 'Ja',
    aufgaben: '',
    wunschGeschlecht: 'Egal',
    rauchen: 'Nein',
    sonstigeWuensche: '',
    fuehrerschein: '',
    wunschGetriebe: '',
    name: '',
    phone: '',
    ...overrides,
  };
}

describe('splitCustomerName', () => {
  it('first token = Vorname, rest = Nachname', () => {
    expect(splitCustomerName('John Smith')).toEqual({ vorname: 'John', nachname: 'Smith' });
  });
  it('multi-word: first = Vorname, remainder joined as Nachname', () => {
    expect(splitCustomerName('Anna Maria Müller')).toEqual({ vorname: 'Anna', nachname: 'Maria Müller' });
  });
  it('single token → only Vorname', () => {
    expect(splitCustomerName('Madonna')).toEqual({ vorname: 'Madonna', nachname: '' });
  });
  it('trims + collapses inner whitespace', () => {
    expect(splitCustomerName('  John   Smith  ')).toEqual({ vorname: 'John', nachname: 'Smith' });
  });
  it('empty / nullish → both empty', () => {
    expect(splitCustomerName('')).toEqual({ vorname: '', nachname: '' });
    expect(splitCustomerName(null)).toEqual({ vorname: '', nachname: '' });
    expect(splitCustomerName(undefined)).toEqual({ vorname: '', nachname: '' });
  });
});

// Regression: Name aus Schritt 5 erreichte leads.vorname/nachname, aber NICHT
// Mamamia (Mapper ließ first_name/last_name fallen) → Kunden blieben namenlos.
describe('mapPatientFormToUpdateCustomerInput → first_name/last_name', () => {
  it('maps form.name → Customer.first_name/last_name', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ name: 'John Smith' }));
    expect(r.first_name).toBe('John');
    expect(r.last_name).toBe('Smith');
  });
  it('single-word name → first_name only, last_name omitted', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ name: 'Cher' }));
    expect(r.first_name).toBe('Cher');
    expect('last_name' in r).toBe(false);
  });
  it('empty name → neither set (never overwrites an existing Mamamia name with "")', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ name: '' }));
    expect('first_name' in r).toBe(false);
    expect('last_name' in r).toBe(false);
  });
});

describe('mapPatientFormToUpdateCustomerInput', () => {
  it('anzahl=1 → 1 patient', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm());
    expect(r.patients).toHaveLength(1);
  });

  it('anzahl=2 → 2 patients', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({
      anzahl: '2',
      p2_geschlecht: 'Männlich',
      p2_geburtsjahr: '1942',
      p2_pflegegrad: 'Pflegegrad 2',
      p2_mobilitaet: 'Gehfähig mit Hilfe',
      p2_heben: 'Nein',
      p2_demenz: 'Leichtgradig',
      p2_inkontinenz: 'Nein',
      p2_nacht: 'Nein',
    }));
    expect(r.patients).toHaveLength(2);
    expect(r.patients?.[1].gender).toBe('male');
    expect(r.patients?.[1].care_level).toBe(2);
    expect(r.patients?.[1].mobility_id).toBe(3);
    expect(r.patients?.[1].dementia).toBe('yes');
  });

  it('maps mobility labels → mobility_id', () => {
    for (const [label, expected] of [
      ['Selbstständig mobil', 1],
      ['Am Gehstock', 2],
      ['Rollatorfähig', 3],
      ['Gehfähig mit Hilfe', 3],
      ['Rollstuhlfähig', 4],
      ['Bettlägerig', 5],
    ] as const) {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({ mobilitaet: label }));
      expect(r.patients?.[0].mobility_id).toBe(expected);
    }
  });

  it('parses pflegegrad "Pflegegrad N" → N', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ pflegegrad: 'Pflegegrad 5' }));
    expect(r.patients?.[0].care_level).toBe(5);
  });

  it('maps gender Weiblich/Männlich → female/male', () => {
    const female = mapPatientFormToUpdateCustomerInput(makeForm({ geschlecht: 'Weiblich' }));
    const male = mapPatientFormToUpdateCustomerInput(makeForm({ geschlecht: 'Männlich' }));
    expect(female.patients?.[0].gender).toBe('female');
    expect(male.patients?.[0].gender).toBe('male');
  });

  it('dementia Nein → "no", else → "yes"', () => {
    for (const [v, expected] of [
      ['Nein', 'no'],
      ['Leichtgradig', 'yes'],
      ['Mittelgradig', 'yes'],
      ['Schwer', 'yes'],
    ] as const) {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({ demenz: v }));
      expect(r.patients?.[0].dementia).toBe(expected);
    }
  });

  it('incontinence → correct boolean triplet', () => {
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ inkontinenz: 'Nein' })).patients?.[0]).toMatchObject({
      incontinence: false, incontinence_feces: false, incontinence_urine: false,
    });
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ inkontinenz: 'Harninkontinenz' })).patients?.[0]).toMatchObject({
      incontinence: true, incontinence_urine: true, incontinence_feces: false,
    });
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ inkontinenz: 'Stuhlinkontinenz' })).patients?.[0]).toMatchObject({
      incontinence: true, incontinence_feces: true, incontinence_urine: false,
    });
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ inkontinenz: 'Beides' })).patients?.[0]).toMatchObject({
      incontinence: true, incontinence_feces: true, incontinence_urine: true,
    });
  });

  it('night operations: 4-option dropdown maps 1:1 to prod enum (verified vs DB 2026-04-27)', () => {
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ nacht: 'Nein' })).patients?.[0].night_operations).toBe('no');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ nacht: 'Bis zu 1 Mal' })).patients?.[0].night_operations).toBe('up_to_1_time');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ nacht: '1–2 Mal' })).patients?.[0].night_operations).toBe('1_2_times');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ nacht: 'Mehr als 2' })).patients?.[0].night_operations).toBe('more_than_2');
  });

  it('night operations: legacy "Gelegentlich"/"Regelmäßig" map to a value the panel can show (Registry #196)', () => {
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ nacht: 'Gelegentlich' })).patients?.[0].night_operations).toBe('up_to_1_time');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ nacht: 'Regelmäßig' })).patients?.[0].night_operations).toBe('up_to_1_time');
  });

  it('threads existingPatientIds into patient objects (required for persistence)', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({
      anzahl: '2',
      p2_geschlecht: 'Männlich',
      p2_geburtsjahr: '1942',
      p2_pflegegrad: 'Pflegegrad 2',
      p2_mobilitaet: 'Gehfähig mit Hilfe',
      p2_heben: 'Nein',
      p2_demenz: 'Nein',
      p2_inkontinenz: 'Nein',
      p2_nacht: 'Nein',
    }), { existingPatientIds: [12689, 12690] });
    expect(r.patients?.[0].id).toBe(12689);
    expect(r.patients?.[1].id).toBe(12690);
  });

  it('omits patient.id when no existing ids provided (new-patient flow)', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm());
    expect(r.patients?.[0].id).toBeUndefined();
  });

  it('weight/height: normalized (en-dash → ASCII, suffix stripped)', () => {
    // Bug #13a (en-dash → ASCII) + Bug #13f (strip " kg"/" cm"): Mamamia
    // stores raw bucket "70-90", "155-165" — no unit. Form labels keep
    // suffix for UX clarity; mapper strips on send.
    const r = mapPatientFormToUpdateCustomerInput(makeForm());
    expect(r.patients?.[0].weight).toBe('70-90');
    expect(r.patients?.[0].height).toBe('155-165');
  });

  it('Registry #131: nach einer Annahme kein Name/Anrede/Telefon der Kontaktperson im Patientenvertrag, Einsatzort schon', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ phone: '0151 1' }), {
      locationId: 1148,
      contact: { anrede: 'Frau', vorname: 'Anna', nachname: 'Probe' },
      vertragAusAnnahme: true,
    });
    expect(r.customer_contract).toEqual({ location_id: 1148, zip_code: '10115', city: 'Berlin' });
    expect(r.phone).toBe('0151 1');
  });

  it('location_id preferred over plz/ort custom_text + customer_contract rides along', () => {
    // Bug #13l: locationId triggers customer_contract (singular)
    // emission so Mamamia panel "Lokalizacja opieki" renders.
    const r = mapPatientFormToUpdateCustomerInput(makeForm(), { locationId: 1148 });
    expect(r.location_id).toBe(1148);
    expect(r.location_custom_text).toBeUndefined();
    // customer_contract trägt location_id + Adresse (zip/city aus dem Formular),
    // damit das Panel nicht nur location_id, sondern vollständige Adresse zeigt.
    expect(r.customer_contract).toEqual({ location_id: 1148, zip_code: '10115', city: 'Berlin' });
  });

  it('no resolved id → customer_contract trägt trotzdem zip/city (Adresse), Customer.location_custom_text als Fallback', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm());
    expect(r.location_custom_text).toBe('10115 Berlin');
    expect(r.location_id).toBeUndefined();
    // Ohne canonical location_id schreiben wir keinen customer_contract.location_id,
    // aber zip/city (Adresse) füllen das Panel teilweise statt gar nicht.
    expect(r.customer_contract).toEqual({ zip_code: '10115', city: 'Berlin' });
  });

  it('contact (Lead) → customer_contract salutation/first_name/last_name', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm(), {
      locationId: 1148,
      contact: { anrede: 'Frau', vorname: 'Anna', nachname: 'Schmidt' },
    });
    expect(r.customer_contract).toEqual({
      location_id: 1148, zip_code: '10115', city: 'Berlin',
      salutation: 'Mrs.', first_name: 'Anna', last_name: 'Schmidt',
    });
  });

  it('vermittler: Spiegel-Flags explizit, damit der Vermittler nicht in die Patientenzeile rutscht', () => {
    /* Registry #67: Das MM-Team fuellt diesen Bogen bei Vermittler-Faellen
       ueber den gespiegelten Token aus. Ohne die Flags defaultet Mamamia auf
       true und zieht beim naechsten UpdateCustomer die Daten der ersten
       Kontaktperson (= der Vermittler) in die Zeile des Patienten — der
       Server-Fix wuerde sich selbst zurueckdrehen. */
    const r = mapPatientFormToUpdateCustomerInput(makeForm(), {
      locationId: 1148,
      vermittler: true,
      contact: { anrede: 'Frau', vorname: 'Berta', nachname: 'Muster' },
    });
    expect(r.customer_contract).toEqual({
      location_id: 1148, zip_code: '10115', city: 'Berlin',
      salutation: 'Mrs.', first_name: 'Berta', last_name: 'Muster',
      is_same_as_first_patient: false, is_same_as_contact: false,
    });
  });

  it('ohne vermittler bleibt der Patch bitgleich — keine Flags fuer die uebrigen Kunden', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm(), {
      locationId: 1148,
      contact: { anrede: 'Frau', vorname: 'Anna', nachname: 'Schmidt' },
    });
    expect('is_same_as_first_patient' in (r.customer_contract ?? {})).toBe(false);
    expect('is_same_as_contact' in (r.customer_contract ?? {})).toBe(false);
  });

  it('maps familieNahe + internet yes/no (live-verified working enums)', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({
      familieNahe: 'Nein', internet: 'Ja',
    }));
    expect(r.has_family_near_by).toBe('no');
    expect(r.internet).toBe('yes');
  });

  it('maps accommodation (verified prod enum 2026-04-27)', () => {
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ wohnungstyp: 'Einfamilienhaus' })).accommodation).toBe('single_family_house');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ wohnungstyp: 'Wohnung in Mehrfamilienhaus' })).accommodation).toBe('apartment');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ wohnungstyp: 'Andere' })).accommodation).toBe('other');
  });

  it('derives other_people_in_house from haushalt (Ja/Nein), not from anzahl', () => {
    // haushalt='Ja' → yes (other non-care people in house)
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ haushalt: 'Ja' })).other_people_in_house).toBe('yes');
    // haushalt='Nein' → no
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ haushalt: 'Nein' })).other_people_in_house).toBe('no');
    // anzahl=2 (couple under care) does NOT imply other_people_in_house
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ anzahl: '2', haushalt: 'Nein' })).other_people_in_house).toBe('no');
  });

  it('maps wunschGetriebe → customer_caregiver_wish.driving_license_gearbox', () => {
    // Gearbox is only mapped when fuehrerschein='Ja' (license required).
    // Schaltung → manual; Automatik → automatic; Egal → automatic
    // (permissive — any licensed cg can drive auto). Empty omits the
    // field so the onboard default ('automatic') sticks.
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ fuehrerschein: 'Ja', wunschGetriebe: 'Schaltung' }))
      .customer_caregiver_wish?.driving_license_gearbox).toBe('manual');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ fuehrerschein: 'Ja', wunschGetriebe: 'Automatik' }))
      .customer_caregiver_wish?.driving_license_gearbox).toBe('automatic');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ fuehrerschein: 'Ja', wunschGetriebe: 'Egal' }))
      .customer_caregiver_wish?.driving_license_gearbox).toBe('automatic');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ fuehrerschein: 'Ja', wunschGetriebe: '' }))
      .customer_caregiver_wish?.driving_license_gearbox).toBeUndefined();
  });

  it('maps rauchen → customer_caregiver_wish.smoking (yes_outside / no)', () => {
    // Post-2026-04-28 audit: rauchen is a CAREGIVER preference, not a
    // customer attribute. It moved from smoking_household to wish.smoking.
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ rauchen: 'Ja' })).customer_caregiver_wish?.smoking).toBe('yes_outside');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ rauchen: 'Nein' })).customer_caregiver_wish?.smoking).toBe('no');
  });

  it('diagnosen + aufgaben + sonstigeWuensche split between job_description and wish row', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({
      diagnosen: 'Parkinson',
      aufgaben: 'Körperpflege',
      sonstigeWuensche: 'Tierlieb',
    }));
    // Medical diagnoses stay on customer.job_description.
    expect(r.job_description).toContain('Diagnosen: Parkinson');
    // Caregiver-side fields land on the wish row, not job_description.
    expect(r.job_description).not.toContain('Körperpflege');
    expect(r.job_description).not.toContain('Tierlieb');
    expect(r.customer_caregiver_wish?.tasks).toBe('Körperpflege');
    expect(r.customer_caregiver_wish?.other_wishes).toBe('Tierlieb');
  });

  it('Bug #13a: job_description always carries auto-summary even without diagnoses', () => {
    // Patient form has no "krótki opis sytuacji" free-text, but Mamamia
    // panel + caregiver listings render this prominently. Auto-summary
    // (DE) gives the agency a quick picture from the form data.
    const r = mapPatientFormToUpdateCustomerInput(makeForm({
      pflegegrad: 'Pflegegrad 4',
      mobilitaet: 'Rollstuhlfähig',
      demenz: 'Mittelgradig',
      inkontinenz: 'Harninkontinenz',
      nacht: '1–2 Mal',
    }));
    expect(r.job_description).toContain('24-Stunden-Betreuung gesucht');
    expect(r.job_description).toContain('Pflegegrad 4');
    expect(r.job_description).toContain('rollstuhlfähig');
    expect(r.job_description).toContain('Demenzdiagnose: mittelgradig');
    expect(r.job_description).toContain('Inkontinenz: harninkontinenz');
    expect(r.job_description).toContain('Nächtliche Unterstützung: 1–2 mal');
  });

  it('wish.shopping: without an answer nothing is sent (the advisor asks; until 09.12.2026 a silent "no")', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm());
    expect(r.customer_caregiver_wish).toBeDefined();
    expect(r.customer_caregiver_wish).not.toHaveProperty('shopping');
  });

  it('Bug #13a: equipment_ids = [1, 2] when badezimmer=Ja (TV always + Bathroom)', () => {
    // Panel "Ausstattung der Unterkunft" is required; TV (id=1) is always
    // included, Bathroom (id=2) added only when badezimmer=Ja.
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ badezimmer: 'Ja' }));
    expect(r.equipment_ids).toEqual([1, 2]);
  });

  it('equipment_ids = [1] when badezimmer=Nein (TV only, no Bathroom)', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ badezimmer: 'Nein' }));
    expect(r.equipment_ids).toEqual([1]);
  });

  it('Bug #13a: night_operations_description placeholder when nacht != Nein', () => {
    // Patient form doesn't have a free-text for night-time tasks, but
    // Mamamia panel renders the description field as empty without it.
    // Standard placeholder (3 locales) covers the gap.
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ nacht: 'Bis zu 1 Mal' }));
    expect(r.patients?.[0].night_operations_description).toBeTruthy();
    expect(r.patients?.[0].night_operations_description_de).toBeTruthy();
    // _en/_pl no longer mapped from the client — Mamamia backend AI
    // translator auto-fills them from the German source.
    expect(r.patients?.[0].night_operations_description_en).toBeUndefined();
    expect(r.patients?.[0].night_operations_description_pl).toBeUndefined();
  });

  it('Bug #13a: nacht=Nein → no night_operations_description (placeholder skipped)', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ nacht: 'Nein' }));
    expect(r.patients?.[0].night_operations).toBe('no');
    expect(r.patients?.[0].night_operations_description).toBeUndefined();
  });

  it('Bug #13b: tool_ids re-derive from mobility on every save (proxy PRESERVE_QUERY otherwise sticks stale)', () => {
    // Without this: Customer 7655 patient[1] had mobility_id=1 (mobile) +
    // tools=[4,6] (hoist+care-bed) — tools were inherited from couple
    // onboard (Person 1 bedridden) and proxy PRESERVE_QUERY re-injected
    // them every save because patientFormMapper didn't ship tool_ids.
    for (const [label, mobId, expectedTools] of [
      ['Bettlägerig', 5, [4, 6]],
      ['Rollstuhlfähig', 4, [3]],
      ['Rollatorfähig', 3, [2]],
      ['Am Gehstock', 2, [1]],
      // mobility=1 (Selbstständig mobil) → [] (no aid). User feedback
      // 2026-05-12: auto-adding Gehstock falsifies customer's "walks
      // independently" choice in Mamamia panel "Welche Hilfsmittel".
      ['Selbstständig mobil', 1, []],
    ] as const) {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({ mobilitaet: label }));
      expect(r.patients?.[0].mobility_id).toBe(mobId);
      expect(r.patients?.[0].tool_ids).toEqual(expectedTools);
    }
  });

  it('Bug #13e: pflegegrad="Kein/e" → care_level=null (Mamamia natywne "Keine")', () => {
    // Mamamia panel ma natywną opcję "Keine" zapisaną jako care_level=null.
    // Zweryfikowane live 2026-05-07 na Customer 7658. NIE wymyślamy
    // mapowania 1 + sentinel tag — care_level=null jest forwardowane verbatim.
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ pflegegrad: 'Kein/e' }));
    expect(r.patients?.[0].care_level).toBeNull();
    // job_description summary nadal wspomina "Kein offizieller Pflegegrad"
    // jako opisowy text dla agency (NIE jako round-trip sentinel).
    expect(r.job_description).toContain('Kein offizieller Pflegegrad');
  });

  it('Bug #13f: weight/height — strip " kg"/" cm" suffix before send (Mamamia stores raw bucket)', () => {
    // Verified live 2026-05-07 on Customer 7658 after manual panel pick:
    // weight="71-80" / height="171-180" (no suffix). Form labels keep
    // the unit suffix for UX clarity; mapper strips it on outbound.
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ gewicht: '71-80 kg', groesse: '171-180 cm' }));
    expect(r.patients?.[0].weight).toBe('71-80');
    expect(r.patients?.[0].height).toBe('171-180');
  });

  it('Bug #17b: edge buckets map to Mamamia-specific values (verified 8454 2026-05-12)', () => {
    // Mamamia panel stores edges with non-uniform conventions — sending
    // the raw form label silently drops the value (Mamamia stores nothing,
    // panel weight/height stays empty). Verified live on Customer 8454
    // via DevTools after manual panel picks.
    const lo = mapPatientFormToUpdateCustomerInput(makeForm({ gewicht: 'Unter 50 kg', groesse: 'Unter 151 cm' }));
    expect(lo.patients?.[0].weight).toBe('40-50');
    expect(lo.patients?.[0].height).toBe('140-150');

    const hi = mapPatientFormToUpdateCustomerInput(makeForm({ gewicht: 'Über 100 kg', groesse: 'Über 190 cm' }));
    expect(hi.patients?.[0].weight).toBe('> 100');
    expect(hi.patients?.[0].height).toBe('190+');
  });

  it('Bug #13f: legacy en-dash drafts still normalize to ASCII + suffix-strip', () => {
    // Old localStorage drafts saved with en-dash form options pre-2026-05-07.
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ gewicht: '70–90 kg', groesse: '165–175 cm' }));
    expect(r.patients?.[0].weight).toBe('70-90');
    expect(r.patients?.[0].height).toBe('165-175');
  });

  it('Bug #13c: lift_description placeholder when heben=Ja (lift_id=1)', () => {
    // Form has only Ja/Nein for "Heben erforderlich?" but Mamamia panel
    // "Kiedy potrzebne jest podnoszenie?" requires non-empty description.
    // Standard placeholder (3 locales) covers the gap — same pattern as
    // night_operations_description (Bug #13a #2).
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ heben: 'Ja' }));
    expect(r.patients?.[0].lift_id).toBe(1);
    expect(r.patients?.[0].lift_description).toBeTruthy();
    expect(r.patients?.[0].lift_description_de).toBeTruthy();
    // _en/_pl no longer mapped — Mamamia backend AI translator auto-fills.
    expect(r.patients?.[0].lift_description_en).toBeUndefined();
    expect(r.patients?.[0].lift_description_pl).toBeUndefined();
  });

  it('Bug #13c: heben=Nein → no lift_description (placeholder skipped)', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ heben: 'Nein' }));
    expect(r.patients?.[0].lift_id).toBe(2);
    expect(r.patients?.[0].lift_description).toBeUndefined();
  });

  it('Bug #13b: tool_ids omitted when mobility itself is empty (no overwrite)', () => {
    // Defensive — if user clears mobility (which shouldn't happen via UI
    // since it's required), don't blow away tool_ids by deriving from
    // unknown. Mapper already skips mobility_id in that case.
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ mobilitaet: '' }));
    expect(r.patients?.[0].mobility_id).toBeUndefined();
    expect(r.patients?.[0].tool_ids).toBeUndefined();
  });

  it('omits fields when source is empty (no stale null overwrite)', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({
      geschlecht: '', pflegegrad: '', mobilitaet: '',
    }));
    expect(r.patients?.[0].gender).toBeUndefined();
    expect(r.patients?.[0].care_level).toBeUndefined();
    expect(r.patients?.[0].mobility_id).toBeUndefined();
  });

  // ─── Bug #9: pflegedienst description on job_description ──────────────
  // Mamamia GraphQL UpdateCustomer doesn't expose
  // day_care_facility_description as a writable input — verified live on
  // beta 2026-05-05 by the deployed mutation failing with
  // "Internal server error" upstream. Workaround: append the description
  // to job_description as `Pflegedienst: {frequency}: {tasks}`, separated
  // from other segments (Diagnosen, etc.) by ` | `.

  // Bug #13k (2026-05-07): Mamamia UpdateCustomer mutation now accepts
  // dedicated `day_care_facility_description{,_de,_en,_pl}` args (verified
  // live via introspection + Customer 7659 sanity). Pre-Bug-#13k workaround
  // pakowało Pflegedienst frequency+tasks w job_description segment —
  // gone, dedicated fields used instead.
  describe('pflegedienst description on dedicated day_care_facility_description fields', () => {
    it('pflegedienst=Ja → dedicated fields populated in 3 lokal, NIE w job_description', () => {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({
        pflegedienst: 'Ja',
        pflegedienstHaeufigkeit: '2× pro Woche',
        pflegedienstAufgaben: 'Grundpflege (Körperpflege, Anziehen); Wundversorgung',
      }));
      expect(r.day_care_facility).toBe('yes');
      expect(r.day_care_facility_description).toBe(
        '2× pro Woche: Grundpflege (Körperpflege, Anziehen), Wundversorgung',
      );
      expect(r.day_care_facility_description_de).toBe(r.day_care_facility_description);
      // _en/_pl no longer mapped — Mamamia backend AI translator auto-fills.
      expect((r as Record<string, unknown>).day_care_facility_description_en).toBeUndefined();
      expect((r as Record<string, unknown>).day_care_facility_description_pl).toBeUndefined();
      // Bug #13k: job_description NIE zawiera już "Pflegedienst:" segment.
      expect(r.job_description).not.toContain('Pflegedienst:');
      expect(r.job_description).toContain('24-Stunden-Betreuung gesucht');
    });

    it('pflegedienst=Geplant treated like Ja (Mamamia has no third option)', () => {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({
        pflegedienst: 'Geplant',
        pflegedienstHaeufigkeit: 'Täglich',
        pflegedienstAufgaben: 'Medikamentengabe',
      }));
      expect(r.day_care_facility).toBe('yes');
      expect(r.day_care_facility_description).toBe('Täglich: Medikamentengabe');
    });

    it('diagnoses + pflegedienst — diagnoses w job_description, pflegedienst w dedykowanych polach', () => {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({
        diagnosen: 'Diabetes Typ 2',
        pflegedienst: 'Ja',
        pflegedienstHaeufigkeit: '1× pro Woche',
        pflegedienstAufgaben: 'Wundversorgung',
      }));
      // job_description: summary + Diagnosen (no Pflegedienst segment)
      expect(r.job_description).toMatch(
        /^24-Stunden-Betreuung gesucht\..* \| Diagnosen: Diabetes Typ 2$/,
      );
      // pflegedienst osobno
      expect(r.day_care_facility_description).toBe('1× pro Woche: Wundversorgung');
    });

    it('pflegedienst=Nein → dedicated fields NIE wysyłane (no overwrite of stale)', () => {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({
        pflegedienst: 'Nein',
        pflegedienstHaeufigkeit: 'Täglich', // stale leftover
        pflegedienstAufgaben: 'Medikamentengabe',
      }));
      expect(r.day_care_facility).toBe('no');
      expect(r.day_care_facility_description).toBeUndefined();
      expect(r.day_care_facility_description_de).toBeUndefined();
      expect(r.job_description).not.toContain('Pflegedienst:');
    });

    it('pflegedienst=Ja with empty follow-ups → Standard-Text (Felder aus dem Formular entfernt, mamamia verlangt Beschreibung)', () => {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({
        pflegedienst: 'Ja',
        pflegedienstHaeufigkeit: '',
        pflegedienstAufgaben: '',
      }));
      expect(r.day_care_facility).toBe('yes');
      expect(r.day_care_facility_description).toContain('Pflegedienst ist im Einsatz');
      expect(r.day_care_facility_description_de).toContain('Erstgespräch');
      expect(r.job_description).not.toContain('Pflegedienst:');
    });
  });

  describe('phone', () => {
    it('maps form.phone → patch.phone AND customer_contract.phone', () => {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({ phone: '+49 89 200 000 830' }));
      expect(r.phone).toBe('+49 89 200 000 830');
      // Mamamia panel reads from customer_contract.phone, not top-level.
      expect(r.customer_contract?.phone).toBe('+49 89 200 000 830');
    });

    it('phone + locationId share the same customer_contract object', () => {
      const r = mapPatientFormToUpdateCustomerInput(
        makeForm({ phone: '+49 89 123' }),
        { locationId: 13035 },
      );
      expect(r.customer_contract).toEqual({ location_id: 13035, zip_code: '10115', city: 'Berlin', phone: '+49 89 123' });
    });

    it('trims whitespace on both fields', () => {
      const r = mapPatientFormToUpdateCustomerInput(makeForm({ phone: '   +49 89 123   ' }));
      expect(r.phone).toBe('+49 89 123');
      expect(r.customer_contract?.phone).toBe('+49 89 123');
    });

    it('empty / whitespace-only phone → phone omitted (customer_contract still carries the address)', () => {
      const empty = mapPatientFormToUpdateCustomerInput(makeForm({ phone: '' }));
      expect(empty.phone).toBeUndefined();
      expect(empty.customer_contract?.phone).toBeUndefined();
      // makeForm has plz/ort → customer_contract carries zip/city regardless of phone.
      expect(empty.customer_contract).toEqual({ zip_code: '10115', city: 'Berlin' });
      const spaces = mapPatientFormToUpdateCustomerInput(makeForm({ phone: '   ' }));
      expect(spaces.phone).toBeUndefined();
      expect(spaces.customer_contract?.phone).toBeUndefined();
    });
  });
});

// ── SA-Abgleich (2026-07-08): Hilfsmittel, Nacht-Detail, Einkäufe, Raucherhaushalt ──
describe('SA-Abgleich: neue Formularfragen', () => {
  it('explizite Hilfsmittel überschreiben die Mobilitäts-Ableitung (tool_ids)', () => {
    const r = mapPatientFormToUpdateCustomerInput(
      makeForm({ hilfsmittel: 'Rollator, Pflegebett, Sonstiges' }),
    );
    expect((r.patients as Array<Record<string, unknown>>)[0].tool_ids).toEqual([2, 6, 7]);
  });

  it('ohne explizite Hilfsmittel bleibt die Ableitung aus der Mobilität', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ hilfsmittel: '' }));
    const tools = (r.patients as Array<Record<string, unknown>>)[0].tool_ids as number[];
    expect(Array.isArray(tools)).toBe(true);
    expect(tools.length).toBeGreaterThan(0); // Rollstuhlfähig → abgeleitete Tools
  });

  it('unbekannte Hilfsmittel-Labels werden ignoriert statt NaN zu senden', () => {
    const r = mapPatientFormToUpdateCustomerInput(
      makeForm({ hilfsmittel: 'Rollator, Quatschlabel' }),
    );
    expect((r.patients as Array<Record<string, unknown>>)[0].tool_ids).toEqual([2]);
  });

  it('Nacht-Detailtext ersetzt den Standard-Platzhalter', () => {
    const r = mapPatientFormToUpdateCustomerInput(
      makeForm({ nacht: '1–2 Mal', nachtDetail: 'Toilettengang und Umlagern' }),
    );
    const p = (r.patients as Array<Record<string, unknown>>)[0];
    expect(p.night_operations_description).toBe('Toilettengang und Umlagern');
    expect(p.night_operations_description_de).toBe('Toilettengang und Umlagern');
  });

  it('ohne Nacht-Detailtext bleibt der Standard-Platzhalter erhalten', () => {
    const r = mapPatientFormToUpdateCustomerInput(makeForm({ nacht: '1–2 Mal', nachtDetail: '' }));
    const p = (r.patients as Array<Record<string, unknown>>)[0];
    expect(String(p.night_operations_description)).toContain('Konkrete nächtliche Aufgaben');
  });

  it('Einkäufe Ja/Gelegentlich/Nein → wish.shopping yes/occasionally/no, unbeantwortet → nichts', () => {
    const ja = mapPatientFormToUpdateCustomerInput(makeForm({ einkaeufe: 'Ja' }));
    expect(ja.customer_caregiver_wish?.shopping).toBe('yes');
    const gel = mapPatientFormToUpdateCustomerInput(makeForm({ einkaeufe: 'Gelegentlich' }));
    expect(gel.customer_caregiver_wish?.shopping).toBe('occasionally');
    const nein = mapPatientFormToUpdateCustomerInput(makeForm({ einkaeufe: 'Nein' }));
    expect(nein.customer_caregiver_wish?.shopping).toBe('no');
    const leer = mapPatientFormToUpdateCustomerInput(makeForm({}));
    expect(leer.customer_caregiver_wish).not.toHaveProperty('shopping');
  });

  it('Einkäufe-Wie fließt in die Job-Beschreibung ein', () => {
    const r = mapPatientFormToUpdateCustomerInput(
      makeForm({ einkaeufe: 'Gelegentlich', einkaeufeWie: 'zu Fuß oder Taxi' }),
    );
    expect(String(r.job_description)).toContain('gelegentlich (zu Fuß oder Taxi)');
  });

  it('Raucherhaushalt mappt auf smoking_household, unbeantwortet bleibt weg', () => {
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ raucherhaushalt: 'Ja' })).smoking_household).toBe('yes');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ raucherhaushalt: 'Ja, nur draußen' })).smoking_household).toBe('yes_outside');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({ raucherhaushalt: 'Nein' })).smoking_household).toBe('no');
    expect(mapPatientFormToUpdateCustomerInput(makeForm({})).smoking_household).toBeUndefined();
  });
});
