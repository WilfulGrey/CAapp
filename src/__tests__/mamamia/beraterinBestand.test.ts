import { describe, it, expect } from 'vitest';
import {
  mapPatientFormToUpdateCustomerInput,
  type MamamiaBestand,
  type PatientFormShape,
} from '../../lib/mamamia/patientFormMapper';
import { bestandAusMamamia, standDerBeraterin } from '../../lib/mamamia/mappers';
import type { MamamiaCustomer } from '../../lib/mamamia/types';

// Registry #196: what the advisor entered in Mamamia (SA portal or panel) survives a customer save.

function makeForm(overrides: Partial<PatientFormShape> = {}): PatientFormShape {
  return {
    anzahl: '1',
    geschlecht: 'Weiblich', geburtsjahr: '1945', pflegegrad: 'Pflegegrad 3', gewicht: '71-80 kg', groesse: '',
    mobilitaet: 'Rollatorfähig', heben: 'Ja', demenz: 'Mittelgradig', inkontinenz: 'Nein', nacht: 'Nein',
    p2_geschlecht: '', p2_geburtsjahr: '', p2_pflegegrad: '', p2_gewicht: '', p2_groesse: '',
    p2_mobilitaet: '', p2_heben: '', p2_demenz: '', p2_inkontinenz: '', p2_nacht: '',
    diagnosen: '', plz: '10115', ort: 'Berlin', haushalt: 'Nein', wohnungstyp: 'Einfamilienhaus',
    urbanisierung: 'Großstadt', familieNahe: '', pflegedienst: '', pflegedienstHaeufigkeit: '',
    pflegedienstAufgaben: '', internet: '', tiere: 'Keine', unterbringung: 'Zimmer in den Räumlichkeiten',
    badezimmer: 'Ja', aufgaben: '', wunschGeschlecht: 'Egal', rauchen: 'Nein', sonstigeWuensche: '',
    fuehrerschein: '', wunschGetriebe: '', name: '', phone: '',
    ...overrides,
  };
}

const SA_TEXT = 'Frau M. lebt allein, die Tochter wohnt 5 km entfernt.';

function bestand(overrides: Partial<MamamiaBestand> = {}, patient: Partial<MamamiaBestand['patients'][number]> = {}): MamamiaBestand {
  return {
    equipmentIds: [1, 2, 6],
    jobDescription: SA_TEXT,
    beraterinHatBearbeitet: true,
    patients: [{
      id: 501, mobilityId: 3, liftDescription: 'Wird mit Hilfe einer Person aus dem Bett gehoben.',
      demenz: 'Mittelgradig', dementiaDescription: 'Demenz mittel, wehrt sich bei der Körperpflege.', ...patient,
    }],
    ...overrides,
  };
}

const map = (form: PatientFormShape, b?: MamamiaBestand) =>
  mapPatientFormToUpdateCustomerInput(form, { existingPatientIds: [501], locationId: 14380, ...(b ? { bestand: b } : {}) });

describe('customer save keeps what the advisor entered (Registry #196)', () => {
  it('keeps the equipment in Mamamia instead of writing TV + bathroom', () => {
    expect(map(makeForm(), bestand()).equipment_ids).toBeUndefined();
  });

  it('writes the equipment while Mamamia has none', () => {
    expect(map(makeForm(), bestand({ equipmentIds: [] })).equipment_ids).toEqual([1, 2]);
  });

  it('keeps the aids when the mobility answer is unchanged', () => {
    expect(map(makeForm(), bestand()).patients?.[0]).not.toHaveProperty('tool_ids');
  });

  it('derives the aids again when the customer changes the mobility (Bug #13b)', () => {
    expect(map(makeForm({ mobilitaet: 'Rollstuhlfähig' }), bestand()).patients?.[0].tool_ids).toEqual([3]);
  });

  it('derives the aids for a second person Mamamia does not know yet', () => {
    const form = makeForm({ anzahl: '2', p2_mobilitaet: 'Bettlägerig', p2_geschlecht: 'Männlich' });
    expect(map(form, bestand()).patients?.[1].tool_ids).toEqual([4, 6]);
  });

  it('keeps the advisor text on lifting', () => {
    const p = map(makeForm(), bestand()).patients?.[0];
    expect(p).not.toHaveProperty('lift_description');
    expect(p?.lift_id).toBe(1);
  });

  it('writes the standard lifting text while Mamamia has none', () => {
    expect(map(makeForm(), bestand({}, { liftDescription: '' })).patients?.[0].lift_description).toBeTruthy();
  });

  it('keeps the advisor text on dementia while the answer is unchanged', () => {
    const p = map(makeForm(), bestand()).patients?.[0];
    expect(p).not.toHaveProperty('dementia_description');
    expect(p?.dementia).toBe('yes');
  });

  it('writes the dementia text when the customer changes the answer', () => {
    const p = map(makeForm({ demenz: 'Schwer' }), bestand()).patients?.[0];
    expect(p?.dementia_description).toBe('Demenzdiagnose: schwer.');
  });

  it('keeps the job description once an advisor has worked on the customer', () => {
    const r = map(makeForm(), bestand());
    expect(r).not.toHaveProperty('job_description');
    expect(r).not.toHaveProperty('job_description_de');
  });

  // Beta 10.12.2026: an advisor who only wrote the description lost it on the customer's next save.
  it('keeps a description someone else wrote, even with no health text from an advisor', () => {
    const r = map(makeForm(), bestand({ beraterinHatBearbeitet: false }));
    expect(r).not.toHaveProperty('job_description');
    expect(r).not.toHaveProperty('job_description_de');
  });

  it('rewrites the portal\'s own description while no advisor has worked on the customer', () => {
    const r = map(makeForm(), bestand({ beraterinHatBearbeitet: false, jobDescription: '24-Stunden-Betreuung gesucht. Pflegegrad 2. Mobilität: mobil.' }));
    expect(r.job_description).toMatch(/^24-Stunden-Betreuung gesucht\. Pflegegrad 3\./);
    expect(r.job_description_de).toBe(r.job_description);
  });

  it('rewrites the portal\'s description without a care level too', () => {
    const r = map(makeForm(), bestand({ beraterinHatBearbeitet: false, jobDescription: '24-Stunden-Betreuung gesucht. Kein offizieller Pflegegrad.' }));
    expect(r.job_description).toMatch(/^24-Stunden-Betreuung gesucht\. Pflegegrad 3\./);
  });

  it('writes the job description when Mamamia has none, even after an advisor', () => {
    expect(map(makeForm(), bestand({ jobDescription: '' })).job_description).toMatch(/^24-Stunden-Betreuung gesucht/);
  });

  it('without the Mamamia state the patch stays as before', () => {
    const r = map(makeForm());
    expect(r.equipment_ids).toEqual([1, 2]);
    expect(r.patients?.[0].tool_ids).toEqual([2]);
    expect(r.patients?.[0].dementia_description).toBe('Demenzdiagnose: mittelgradig.');
    expect(r.job_description).toBeTruthy();
  });
});

describe('pets without an answer', () => {
  it('sends nothing instead of "no pets"', () => {
    const r = map(makeForm({ tiere: '' }));
    expect(r).not.toHaveProperty('pets');
    expect(r).not.toHaveProperty('is_pet_dog');
  });

  it('still sends "no pets" when the customer picked it', () => {
    expect(map(makeForm({ tiere: 'Keine' })).pets).toBe('no');
  });
});

describe('bestandAusMamamia', () => {
  const kunde = (overrides: Partial<MamamiaCustomer> = {}): MamamiaCustomer => ({
    id: 10136,
    job_description: SA_TEXT,
    equipments: [{ id: 1 }, { id: 6 }],
    patients: [{
      id: 501, mobility_id: 3, dementia: 'yes', dementia_description: 'Demenzdiagnose: schwer.',
      lift_description: 'Mit Lifter.',
      features_condition: 'Herzinsuffizienz\n\nAngaben aus dem Pflegefragebogen:\n- Stürze in den letzten 6 Monaten? Einmal',
    }],
    ...overrides,
  } as MamamiaCustomer);

  it('reads equipment, job description and each patient', () => {
    expect(bestandAusMamamia(kunde())).toEqual({
      equipmentIds: [1, 6],
      jobDescription: SA_TEXT,
      beraterinHatBearbeitet: true,
      pflegedienstText: '', aufgaben: '', sonstigeWuensche: '',
      patients: [{ id: 501, mobilityId: 3, liftDescription: 'Mit Lifter.', nachtText: '', demenz: 'Schwer', dementiaDescription: 'Demenzdiagnose: schwer.' }],
    });
  });

  it('a patient without features_condition means no advisor has worked on the customer', () => {
    const b = bestandAusMamamia(kunde({ patients: [{ id: 501, mobility_id: 3, features_condition: '  ' }] } as Partial<MamamiaCustomer>));
    expect(b.beraterinHatBearbeitet).toBe(false);
  });
});

// The advisor edits Mamamia while the customer has the page open; the save compares with the state the page loaded.
describe('standDerBeraterin', () => {
  const geladen = { anzahl: '1', demenz: 'Nein', mobilitaet: 'Rollatorfähig', p2_mobilitaet: '' };

  it('takes what the advisor changed where the customer kept the loaded answer', () => {
    const frisch = { ...geladen, demenz: 'Mittelgradig' };
    expect(standDerBeraterin({ ...geladen, tiere: 'Hund' }, geladen, frisch)).toEqual({ ...geladen, demenz: 'Mittelgradig', tiere: 'Hund' });
  });

  it('keeps what the customer changed', () => {
    const frisch = { ...geladen, demenz: 'Mittelgradig' };
    expect(standDerBeraterin({ ...geladen, demenz: 'Leichtgradig' }, geladen, frisch).demenz).toBe('Leichtgradig');
  });

  it('a second person the advisor added comes along, so the save does not delete it', () => {
    const frisch = { ...geladen, anzahl: '2', p2_mobilitaet: 'Am Gehstock' };
    expect(standDerBeraterin(geladen, geladen, frisch)).toMatchObject({ anzahl: '2', p2_mobilitaet: 'Am Gehstock' });
  });

  it('a person the advisor removed stays removed', () => {
    const zwei = { ...geladen, anzahl: '2', p2_mobilitaet: 'Am Gehstock' };
    expect(standDerBeraterin(zwei, zwei, { ...zwei, anzahl: '1', p2_mobilitaet: '' })).toMatchObject({ anzahl: '1', p2_mobilitaet: '' });
  });

  it('an answer the advisor cleared goes out empty, so the mapper sends nothing for it', () => {
    const mitPflegedienst = { ...geladen, pflegedienst: 'Ja' };
    expect(standDerBeraterin(mitPflegedienst, mitPflegedienst, geladen).pflegedienst).toBe('');
  });

  it('without a state from page load, only empty answers are filled', () => {
    expect(standDerBeraterin({ ...geladen, demenz: 'Nein', nacht: '' }, {}, { demenz: 'Schwer', nacht: '1–2 Mal' }))
      .toMatchObject({ demenz: 'Nein', nacht: '1–2 Mal' });
  });
});
