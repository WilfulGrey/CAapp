import { describe, it, expect } from 'vitest';
import {
  mapPatientFormToUpdateCustomerInput,
  neueAntwortenAlsText,
  toolsOhneMamamiaId,
  type PatientFormShape,
} from '../../lib/mamamia/patientFormMapper';
import { mapMamamiaCustomerToPatientForm } from '../../lib/mamamia/mappers';
import type { MamamiaCustomer } from '../../lib/mamamia/types';
import {
  FUER_WEN, HILFSMITTEL, AUSSTATTUNG, DEMENZ, RAUCHEN_PK, TIERE, LAGE, WOHNFORM, UNTERBRINGUNG, NACHT, INKONTINENZ,
  MOBILITAET, GETRIEBE, RAUCHER_HAUSHALT, TRANSFER, hebenAus, alsText, hilfeSchreiben,
} from '../../components/portal/pflegesituation';

// Old form (before 12/2026): none of the new keys.
function altesFormular(overrides: Partial<PatientFormShape> = {}): PatientFormShape {
  return {
    anzahl: '1',
    geschlecht: 'Weiblich', geburtsjahr: '1945', pflegegrad: 'Pflegegrad 3', gewicht: '61-70 kg', groesse: '',
    mobilitaet: 'Rollatorfähig', heben: 'Nein', demenz: 'Nein', inkontinenz: 'Nein', nacht: 'Nein',
    p2_geschlecht: '', p2_geburtsjahr: '', p2_pflegegrad: '', p2_gewicht: '', p2_groesse: '',
    p2_mobilitaet: '', p2_heben: '', p2_demenz: '', p2_inkontinenz: '', p2_nacht: '',
    diagnosen: '', plz: '10115', ort: 'Berlin', haushalt: 'Nein', wohnungstyp: 'Einfamilienhaus', urbanisierung: 'Großstadt',
    familieNahe: 'Ja', pflegedienst: 'Nein', pflegedienstHaeufigkeit: '', pflegedienstAufgaben: '', internet: 'Ja',
    tiere: 'Keine', unterbringung: 'Zimmer in den Räumlichkeiten', badezimmer: 'Ja', aufgaben: '',
    wunschGeschlecht: 'Egal', rauchen: 'Nein', sonstigeWuensche: '', fuehrerschein: 'Nein', wunschGetriebe: '',
    name: '', phone: '',
    ...overrides,
  };
}

const map = (o: Partial<PatientFormShape> = {}) => mapPatientFormToUpdateCustomerInput(altesFormular(o), { existingPatientIds: [11, 12] });

function kunde(o: Record<string, unknown> = {}, patient: Record<string, unknown> = {}): MamamiaCustomer {
  return {
    id: 1, customer_id: 'ts-1', status: 'active', first_name: null, last_name: null, email: null, phone: null,
    location_id: null, location_custom_text: null, job_description: null, arrival_at: null, departure_at: null,
    care_budget: null, gender: null, year_of_birth: null, accommodation: null, caregiver_accommodated: null,
    other_people_in_house: null, has_family_near_by: null, smoking_household: null, internet: null, urbanization_id: null,
    pets: null, is_pet_dog: null, is_pet_cat: null, is_pet_other: null, day_care_facility: null,
    patients: [{
      id: 11, gender: 'female', year_of_birth: 1945, care_level: 3, mobility_id: 3, weight: null, height: null,
      night_operations: 'no', dementia: null, dementia_description: null, incontinence: null, incontinence_feces: null,
      incontinence_urine: null, smoking: null, lift_id: 2, ...patient,
    }],
    customer_caregiver_wish: null, customer_contract: null,
    ...o,
  } as unknown as MamamiaCustomer;
}

describe('Pflegesituation 12/2026: bisherige Felder bleiben, wie sie waren', () => {
  it('ein Formular ohne die neuen Antworten bekommt keinen zusätzlichen Text und die bisherige Ausstattung', () => {
    const r = map({ diagnosen: 'Diabetes' });
    expect(neueAntwortenAlsText(altesFormular())).toEqual([]);
    expect(r.job_description).toBe('24-Stunden-Betreuung gesucht. Pflegegrad 3. Mobilität: rollatorfähig. | Diagnosen: Diabetes');
    expect(r.equipment_ids).toEqual([1, 2]);
    expect(r.patients?.[0].tool_ids).toEqual([2]);
  });

  it('jede Antwort der bisherigen Listen hat weiter ein Ziel in mamamia', () => {
    for (const v of MOBILITAET) expect(map({ mobilitaet: v }).patients?.[0].mobility_id, v).toEqual(expect.any(Number));
    for (const v of INKONTINENZ) expect(map({ inkontinenz: v }).patients?.[0].incontinence, v).toEqual(expect.any(Boolean));
    for (const v of NACHT) expect(map({ nacht: v }).patients?.[0].night_operations, v).toEqual(expect.any(String));
    for (const v of DEMENZ) expect(['yes', 'no'], v).toContain(map({ demenz: v }).patients?.[0].dementia);
    for (const v of LAGE) expect(map({ urbanisierung: v }).urbanization_id, v).toEqual(expect.any(Number));
    for (const v of WOHNFORM) expect(map({ wohnungstyp: v }).accommodation, v).toEqual(expect.any(String));
    for (const v of UNTERBRINGUNG) expect(map({ unterbringung: v }).caregiver_accommodated, v).toEqual(expect.any(String));
    for (const v of RAUCHER_HAUSHALT) expect(map({ raucherhaushalt: v }).smoking_household, v).toEqual(expect.any(String));
    for (const v of RAUCHEN_PK) expect(map({ rauchen: v }).customer_caregiver_wish?.smoking, v).toEqual(expect.any(String));
    for (const v of TIERE) expect(map({ tiere: v }).pets, v).toEqual(expect.any(String));
    for (const v of GETRIEBE) {
      expect(map({ fuehrerschein: 'Ja', wunschGetriebe: v }).customer_caregiver_wish?.driving_license_gearbox, v).toEqual(expect.any(String));
    }
    for (const v of TRANSFER) expect([1, 2], v).toContain(map({ transfer: v, heben: hebenAus(v) }).patients?.[0].lift_id);
  });
});

describe('Pflegesituation 12/2026: Gedächtnis', () => {
  it('„Etwas vergesslich“ ist keine Demenz; der Hinweis steht in Beschreibung und Zusammenfassung', () => {
    const r = map({ demenz: 'Vergesslich', verhalten: 'Fragt oft nach Tag oder Uhrzeit; Möchte weglaufen' });
    expect(r.patients?.[0].dementia).toBe('no');
    expect(r.patients?.[0].dementia_description_de)
      .toBe('Keine Demenzdiagnose, aber etwas vergesslich. Im Alltag: Fragt oft nach Tag oder Uhrzeit; Möchte weglaufen.');
    expect(r.job_description).toContain('Gedächtnis: etwas vergesslich, keine Demenzdiagnose.');
    expect(r.job_description).not.toContain('Demenzdiagnose: vergesslich');
    expect(r.job_description).toContain('Etwas vergesslich: Fragt oft nach Tag oder Uhrzeit; Möchte weglaufen');
  });

  it('kommt auf einem anderen Gerät als „Vergesslich“ zurück, eine schlichte Verneinung als „Nein“', () => {
    const p = map({ demenz: 'Vergesslich' }).patients?.[0] as Record<string, unknown>;
    expect(mapMamamiaCustomerToPatientForm(kunde({}, { dementia: p.dementia, dementia_description: p.dementia_description })).demenz)
      .toBe('Vergesslich');
    const n = map({ demenz: 'Nein' }).patients?.[0] as Record<string, unknown>;
    expect(mapMamamiaCustomerToPatientForm(kunde({}, { dementia: n.dementia, dementia_description: n.dementia_description })).demenz)
      .toBe('Nein');
  });

  it('bei Demenz hängt „Was kommt im Alltag vor?“ an der Beschreibung, der Grad bleibt lesbar', () => {
    const r = map({ demenz: 'Leichtgradig', verhalten: 'Wird laut oder schimpft; Beschuldigt andere, z. B. des Diebstahls' });
    const p = r.patients?.[0] as Record<string, unknown>;
    expect(p.dementia).toBe('yes');
    expect(p.dementia_description_de)
      .toBe('Demenzdiagnose: leichtgradig. Im Alltag: Wird laut oder schimpft; Beschuldigt andere, z. B. des Diebstahls.');
    expect(mapMamamiaCustomerToPatientForm(kunde({}, { dementia: 'yes', dementia_description: p.dementia_description })).demenz)
      .toBe('Leichtgradig');
  });

  it('„Nichts davon“ und eine alte Antwort bei „Nein“ erzeugen keinen Satz', () => {
    expect(map({ demenz: 'Schwer', verhalten: 'Nichts davon' }).patients?.[0].dementia_description_de).toBe('Demenzdiagnose: schwer.');
    expect(map({ demenz: 'Nein', verhalten: 'Möchte weglaufen' }).patients?.[0].dementia_description_de).toBe('Keine Demenzdiagnose.');
  });
});

describe('Pflegesituation 12/2026: Haustiere, Rauchen, Hilfsmittel, Aufstehen', () => {
  it('mehrere Haustiere setzen je Art ein Kennzeichen und kommen als Liste zurück', () => {
    const r = map({ tiere: 'Hund, Katze' });
    expect(r).toMatchObject({ pets: 'yes', is_pet_dog: true, is_pet_cat: true, is_pet_other: false });
    expect(mapMamamiaCustomerToPatientForm(kunde({ pets: 'yes', is_pet_dog: true, is_pet_cat: true, is_pet_other: false })).tiere)
      .toBe('Hund, Katze');
    expect(mapMamamiaCustomerToPatientForm(kunde({ pets: 'yes', is_pet_dog: true })).tiere).toBe('Hund');
  });

  it('eine Liste mit unbekannter Art wird nicht geraten', () => {
    expect(map({ tiere: 'Hund, Papagei' }).pets).toBeUndefined();
  });

  it('„Egal“ beim Rauchen ist mamamias not_important, hin und zurück', () => {
    expect(map({ rauchen: 'Egal' }).customer_caregiver_wish?.smoking).toBe('not_important');
    const zurueck = mapMamamiaCustomerToPatientForm(kunde({ customer_caregiver_wish: { smoking: 'not_important' } }));
    expect(zurueck.rauchen).toBe('Egal');
    expect(mapMamamiaCustomerToPatientForm(kunde({ customer_caregiver_wish: { smoking: 'yes_outside' } })).rauchen).toBe('Ja (nur Draußen)');
  });

  it('Hilfsmittel ohne Eintrag in mamamias Liste stehen als Text da, nie als „Sonstiges“ (7)', () => {
    const r = map({ hilfsmittel: 'Rollator, Toilettenstuhl, Duschstuhl, Hausnotruf' });
    expect(r.patients?.[0].tool_ids).toEqual([2]);
    expect(r.job_description).toContain('Weitere Hilfsmittel: Toilettenstuhl, Duschstuhl, Hausnotruf');
    for (const h of HILFSMITTEL) {
      const ids = map({ hilfsmittel: h, mobilitaet: 'Vollständig mobil' }).patients?.[0].tool_ids as number[];
      expect(ids, h).not.toContain(7);
      expect(ids.length === 1 || toolsOhneMamamiaId(h).length === 1, h).toBe(true);
    }
  });

  it('wer am Gehstock läuft, behält den Gehstock, auch wenn weitere Hilfsmittel angekreuzt sind', () => {
    expect(map({ mobilitaet: 'Am Gehstock', hilfsmittel: 'Pflegebett' }).patients?.[0].tool_ids).toEqual([1, 6]);
    expect(map({ mobilitaet: 'Am Gehstock', hilfsmittel: 'Duschstuhl' }).patients?.[0].tool_ids).toEqual([1]);
  });

  it('muss gehoben werden: die Antwort ersetzt den Platzhalter in lift_description', () => {
    const t = 'Muss gestützt und angehoben werden, hilft mit';
    const r = map({ transfer: t, heben: hebenAus(t) });
    expect(r.patients?.[0].lift_id).toBe(1);
    expect(r.patients?.[0].lift_description_de).toBe(`Beim Aufstehen aus dem Bett oder vom Stuhl: ${t}.`);
    expect(r.job_description).not.toContain('Aufstehen aus Bett oder Stuhl');
  });

  it('muss nicht gehoben werden: die Antwort steht in der Zusammenfassung, lift_description bleibt leer', () => {
    const t = 'Mit leichter Hilfe (Hand reichen)';
    const r = map({ transfer: t, heben: hebenAus(t) });
    expect(r.patients?.[0].lift_id).toBe(2);
    expect(r.patients?.[0].lift_description).toBeUndefined();
    expect(r.job_description).toContain('Aufstehen aus Bett oder Stuhl: mit leichter Hilfe (Hand reichen)');
  });
});

describe('Pflegesituation 12/2026: Ausstattung der Unterkunft', () => {
  it('nur Angekreuztes mit Eintrag in mamamia wird gemeldet, alles steht zusätzlich als Text', () => {
    const r = map({ ausstattung: alsText(AUSSTATTUNG, ','), badezimmer: 'Ja', internet: 'Ja' });
    expect(r.equipment_ids).toEqual([1, 2, 6]);
    expect(r.internet).toBe('yes');
    expect(r.job_description).toContain('Für die Betreuungskraft vorhanden: Eigenes Bad, Eigenes WC, Eigene Küche, WLAN, Fernseher, Waschmaschine');
  });

  it('ohne angekreuzten Fernseher wird keiner behauptet', () => {
    expect(map({ ausstattung: 'WLAN, Waschmaschine', badezimmer: 'Nein', internet: 'Ja' }).equipment_ids).toEqual([]);
    expect(map({ ausstattung: 'Eigenes Bad', badezimmer: 'Ja', internet: 'Nein' }).equipment_ids).toEqual([2]);
  });
});

describe('Pflegesituation 12/2026: Antworten ohne eigenes Feld als lesbarer Text', () => {
  it('eine Person: alle neuen Antworten, in fester Reihenfolge', () => {
    const r = map({
      fuerWen: 'Meine Mutter',
      veraendert: 'Nach einem Sturz oder Knochenbruch; Nach einem Krankenhausaufenthalt', entlassen: '2026-12-18',
      transfer: 'Schafft es allein', heben: 'Nein',
      hilfe: hilfeSchreiben({ 'Waschen / Duschen': 'Etwas Hilfe', 'Essen': 'Selbst' }),
      besonderheiten: 'Dauerkatheter; Sauerstoff',
      diagnosen: 'Diabetes',
      haushalt: 'Ja', mitbewohner: 'Tochter; Ich selbst; Andere', mbAndere: 'Enkel',
      einkaufWer: 'Die Familie', einkaeufe: 'Nein',
      ausstattung: 'Eigenes Bad, WLAN',
      familieWo: 'Im selben Ort',
    });
    expect(r.job_description).toBe([
      '24-Stunden-Betreuung gesucht. Pflegegrad 3. Mobilität: rollatorfähig.',
      'Diagnosen: Diabetes',
      'Betreut wird: Mutter der Kontaktperson',
      'Anlass: Nach einem Sturz oder Knochenbruch; Nach einem Krankenhausaufenthalt (Entlassung aus dem Krankenhaus am 18.12.2026)',
      'Aufstehen aus Bett oder Stuhl: schafft es allein',
      'Hilfe im Alltag: Waschen / Duschen (etwas Hilfe), Essen (selbst)',
      'Medizinische Besonderheiten: Dauerkatheter, Sauerstoff',
      'Im Haushalt leben außerdem: Tochter, die Kontaktperson, Andere (Enkel)',
      'Einkäufe: erledigt die Familie',
      'Für die Betreuungskraft vorhanden: Eigenes Bad, WLAN',
      'Nächste Kontaktperson aus der Familie: im selben Ort',
    ].join(' | '));
    expect(r.job_description_de).toBe(r.job_description);
    expect(r.customer_caregiver_wish?.shopping).toBe('no');
  });

  it('Ehepaar: je Person beschriftet, Erkrankungen getrennt', () => {
    const r = map({
      anzahl: '2', fuerWen: 'Meine Partnerin / mein Partner', p2_fuerWen: 'Ich selbst',
      p2_geschlecht: 'Weiblich', p2_geburtsjahr: '1947', p2_pflegegrad: 'Pflegegrad 2', p2_mobilitaet: 'Vollständig mobil',
      p2_heben: 'Nein', p2_demenz: 'Nein', p2_inkontinenz: 'Nein', p2_nacht: 'Nein',
      veraendert: 'Nach einem Schlaganfall', p2_veraendert: 'Wird mit dem Alter schwächer',
      besonderheiten: 'Nichts davon', p2_besonderheiten: 'Stoma',
      diagnosen: 'Schlaganfall', p2_diagnosen: 'Herzschwäche',
      p2_hilfsmittel: 'Hausnotruf',
    });
    const teile = (r.job_description ?? '').split(' | ');
    expect(teile).toContain('Diagnosen (Person 1): Schlaganfall');
    expect(teile).toContain('Diagnosen (Person 2): Herzschwäche');
    expect(teile).toContain('Betreut wird (Person 1): Partnerin oder Partner der Kontaktperson');
    expect(teile).toContain('Betreut wird (Person 2): die Kontaktperson selbst');
    expect(teile).toContain('Anlass (Person 1): Nach einem Schlaganfall');
    expect(teile).toContain('Anlass (Person 2): Wird mit dem Alter schwächer');
    expect(teile).toContain('Medizinische Besonderheiten (Person 2): Stoma');
    expect(teile).toContain('Weitere Hilfsmittel (Person 2): Hausnotruf');
    expect(teile.some(t => t.startsWith('Medizinische Besonderheiten (Person 1)'))).toBe(false);
    expect(r.patients).toHaveLength(2);
  });

  it('jede Antwort auf die erste Frage hat einen Wortlaut, je Person eine Zeile; die zweite Antwort zählt nur bei zwei Personen', () => {
    for (const w of FUER_WEN) {
      expect(neueAntwortenAlsText(altesFormular({ fuerWen: w, p2_fuerWen: w })).filter(t => t.startsWith('Betreut')), w)
        .toEqual([expect.stringMatching(/^Betreut wird: \S/)]);
      expect(neueAntwortenAlsText(altesFormular({ fuerWen: w, p2_fuerWen: w, anzahl: '2' })).slice(0, 2), w).toEqual([
        expect.stringMatching(/^Betreut wird \(Person 1\): \S/), expect.stringMatching(/^Betreut wird \(Person 2\): \S/),
      ]);
    }
    // Nur eine der beiden beantwortet, oder eine Antwort, die nicht auf der Liste steht (alter Entwurf).
    expect(neueAntwortenAlsText(altesFormular({ p2_fuerWen: 'Mein Vater', anzahl: '2' }))[0]).toBe('Betreut wird (Person 2): Vater der Kontaktperson');
    expect(neueAntwortenAlsText(altesFormular({ fuerWen: 'Meine Eltern', anzahl: '2' })).join(' | ')).not.toMatch(/Betreut w/);
  });

  it('Lieferdienst und die Betreuungskraft selbst', () => {
    expect(map({ einkaufWer: 'Lieferdienst', einkaeufe: 'Nein' }).job_description).toContain('Einkäufe: kommen per Lieferdienst');
    const selbst = map({ einkaufWer: 'Die Betreuungskraft', einkaeufe: 'Ja', einkaeufeWie: 'zu Fuß' });
    expect(selbst.customer_caregiver_wish?.shopping).toBe('yes');
    expect(selbst.job_description).toContain('Einkäufe durch die Betreuungskraft: ja (zu Fuß).');
    expect(selbst.job_description).not.toContain('Einkäufe: ');
  });
});
