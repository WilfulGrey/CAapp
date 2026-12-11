import { describe, it, expect } from 'vitest';
import {
  mapPatientFormToUpdateCustomerInput,
  mitPortalKopf,
  type PatientFormShape,
} from '../../lib/mamamia/patientFormMapper';
import { bestandAusMamamia, mapMamamiaCustomerToPatientForm } from '../../lib/mamamia/mappers';
import { bogenMitStandDerBeraterin, mitAbgeleitetenFeldern } from '../../components/portal/pflegesituation';
import type { MamamiaCustomer } from '../../lib/mamamia/types';
import type { PatientForm } from '../../components/portal/shared';

// Registry #196 edge cases: the advisor edits Mamamia between page load and the customer's save.

function makeForm(overrides: Partial<PatientFormShape> = {}): PatientFormShape {
  return {
    anzahl: '1',
    geschlecht: 'Weiblich', geburtsjahr: '1945', pflegegrad: 'Pflegegrad 3', gewicht: '71-80 kg', groesse: '',
    mobilitaet: 'Rollatorfähig', heben: 'Ja', demenz: 'Nein', inkontinenz: 'Nein', nacht: 'Nein',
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

const kunde = (o: Record<string, unknown>, patient: Record<string, unknown> = {}): MamamiaCustomer => ({
  id: 7, status: 'active', job_description: '', equipments: [{ id: 1 }],
  patients: [{ id: 501, mobility_id: 3, lift_id: 2, ...patient }],
  ...o,
}) as unknown as MamamiaCustomer;

// AngebotCard.speichern → CustomerPortalPage.onSaveToMamamia, reduced to the merge and the mapper.
function speichern(form: PatientFormShape, geladen: MamamiaCustomer, stand: MamamiaCustomer) {
  const ausKarte = mitAbgeleitetenFeldern(form as unknown as PatientForm) as unknown as PatientFormShape;
  const zuSpeichern = bogenMitStandDerBeraterin(ausKarte as unknown as PatientForm, geladen, stand) as unknown as PatientFormShape;
  return mapPatientFormToUpdateCustomerInput(zuSpeichern, {
    existingPatientIds: (stand.patients ?? []).map(p => p.id), locationId: 14380, bestand: bestandAusMamamia(stand),
  });
}

describe('heben, das die Karte nur ableitet, schlägt die Beraterin nicht', () => {
  // The customer kept "Selbstständig mobil" from Mamamia; the form never asked about lifting, so heben is derived as "Nein".
  // Meanwhile the advisor sets wheelchair + lifting required in the SA portal (and the profile goes active).
  it.each([
    ['Entwurf beim Laden, aktiv beim Speichern', 'draft', 'active'],
    ['Entwurf beim Laden und beim Speichern', 'draft', 'draft'],
  ])('%s', (_name, statusLaden, statusStand) => {
    const geladen = kunde({ status: statusLaden }, { mobility_id: 1, lift_id: 2 });
    const stand = kunde({ status: statusStand }, { mobility_id: 4, lift_id: 1, lift_description: 'Mit Lifter, zwei Personen.' });
    // 'Selbstständig mobil' is what pick() takes over from Mamamia for mobility_id 1.
    const form = makeForm({ mobilitaet: 'Selbstständig mobil', heben: '' });

    const patch = speichern(form, geladen, stand);

    expect(patch.patients?.[0].mobility_id).toBe(4);
    expect(patch.patients?.[0].lift_id).not.toBe(2);
  });
});

describe('job_description der Beraterin', () => {
  it('bleibt, wenn die Beraterin sie geschrieben hat, aber keinen Gesundheitstext', () => {
    const stand = kunde({ job_description: 'Frau M. braucht Hilfe beim Duschen, Tochter kommt abends. (Beraterin)' }, { features_condition: null });
    const patch = speichern(makeForm(), stand, stand);
    expect(patch.job_description).toBeUndefined();
  });

  // The portal's AI overlay replaces its summary after a save; without the first sentence it would read as an advisor's text and never update again.
  it('der KI-Text des Portals bleibt als Text des Portals erkennbar und wird beim nächsten Speichern neu geschrieben', () => {
    const kiText = mitPortalKopf('Die 85-jährige Frau geht mit dem Rollator und braucht nachts selten Hilfe.');
    expect(kiText).toBe('24-Stunden-Betreuung gesucht. Die 85-jährige Frau geht mit dem Rollator und braucht nachts selten Hilfe.');
    const stand = kunde({ job_description: kiText }, { features_condition: null });
    expect(speichern(makeForm(), stand, stand).job_description).toMatch(/^24-Stunden-Betreuung gesucht\. Pflegegrad 3\./);
  });

  it('ein KI-Text, der schon so anfängt, bekommt den Satz nicht doppelt', () => {
    expect(mitPortalKopf('24-Stunden-Betreuung gesucht. Frau, 85 Jahre.')).toBe('24-Stunden-Betreuung gesucht. Frau, 85 Jahre.');
    expect(mitPortalKopf('  Frau, 85 Jahre. ')).toBe('24-Stunden-Betreuung gesucht. Frau, 85 Jahre.');
  });
});

describe('Felder, die das SA-Portal nur ohne Sprachendung schreibt', () => {
  // SA portal writes day_care_facility_description / night_operations_description (base) and wish.tasks_de only.
  it('Pflegedienst: weder die ältere _de noch etwas anderes geht mit, mamamia behält den Text der Beraterin', () => {
    const stand = kunde({
      day_care_facility: 'yes',
      day_care_facility_description: 'Täglich: Insulin (Beraterin, neu)',
      day_care_facility_description_de: 'Pflegedienst ist im Einsatz — Details (Häufigkeit/Aufgaben) bitte im Erstgespräch klären.',
    });
    const form = { ...makeForm(), ...mapMamamiaCustomerToPatientForm(stand) } as PatientFormShape;
    const patch = speichern(form, stand, stand);
    expect(patch.day_care_facility_description).toBeUndefined();
    expect(patch.day_care_facility_description_de).toBeUndefined();
  });

  it('Nacht: weder die ältere _de noch etwas anderes geht mit, mamamia behält den Text der Beraterin', () => {
    const stand = kunde({}, {
      night_operations: '1_2_times',
      night_operations_description: 'Toilettengang, Lagern (Beraterin, neu)',
      night_operations_description_de: 'Hilfe beim Toilettengang (alt)',
    });
    const form = { ...makeForm(), ...mapMamamiaCustomerToPatientForm(stand) } as PatientFormShape;
    const p = speichern(form, stand, stand).patients?.[0];
    expect(p?.night_operations).toBe('1_2_times');
    expect(p).not.toHaveProperty('night_operations_description');
    expect(p).not.toHaveProperty('night_operations_description_de');
  });

  it('Nacht ohne Text in mamamia: der Platzhalter geht weiter mit', () => {
    const stand = kunde({}, { night_operations: '1_2_times' });
    const form = { ...makeForm(), ...mapMamamiaCustomerToPatientForm(stand) } as PatientFormShape;
    expect(speichern(form, stand, stand).patients?.[0].night_operations_description).toMatch(/^Konkrete nächtliche Aufgaben/);
  });

  it('Aufgaben: ein älteres tasks überschreibt nicht das tasks_de der Beraterin', () => {
    const stand = kunde({ customer_caregiver_wish: { tasks: 'Kochen (alt, Portal)', tasks_de: 'Kochen, Wäsche, Spaziergänge (Beraterin)' } });
    const form = { ...makeForm(), ...mapMamamiaCustomerToPatientForm(stand) } as PatientFormShape;
    const wish = speichern(form, stand, stand).customer_caregiver_wish as Record<string, unknown> | undefined;
    expect(wish?.tasks_de ?? 'nichts gesendet').not.toBe('Kochen (alt, Portal)');
  });
});

describe('Pflegedienst-Text der Beraterin bleibt unverändert (wird nicht neu geschrieben)', () => {
  it.each([
    'Morgens: Medikamente; abends Kompressionsstrümpfe',
    '2x täglich: Insulin, Wundversorgung',
    'Kommt dreimal die Woche',
    'Mo/Mi/Fr: Duschen: mit zwei Personen',
  ])('%s', (text) => {
    const stand = kunde({ day_care_facility: 'yes', day_care_facility_description: text, day_care_facility_description_de: text });
    const form = { ...makeForm(), ...mapMamamiaCustomerToPatientForm(stand) } as PatientFormShape;
    const patch = speichern(form, stand, stand);
    expect(patch.day_care_facility).toBe('yes');
    expect(patch.day_care_facility_description).toBeUndefined();
  });
});

describe('Bestand: was gleich bleibt', () => {
  it('Person 2 von der Beraterin entfernt, Kunde hatte zwei: geht mit einer Person raus', () => {
    const zwei = kunde({}, {});
    (zwei.patients as unknown[]).push({ id: 502, mobility_id: 2, lift_id: 2 });
    const eine = kunde({});
    const form = { ...makeForm(), ...mapMamamiaCustomerToPatientForm(zwei) } as PatientFormShape;
    const patch = speichern(form, zwei, eine);
    expect(patch.patients?.map(p => p.id)).toEqual([501]);
  });

  it('Person 2 von der Beraterin angelegt: geht mit ihrer id raus', () => {
    const eine = kunde({});
    const zwei = kunde({}, {});
    (zwei.patients as unknown[]).push({ id: 502, mobility_id: 2, lift_id: 2, gender: 'male' });
    const form = { ...makeForm(), ...mapMamamiaCustomerToPatientForm(eine) } as PatientFormShape;
    const patch = speichern(form, eine, zwei);
    expect(patch.patients?.map(p => p.id)).toEqual([501, 502]);
  });

  it('Mobilität und Hilfsmittel der Beraterin bleiben, wenn der Kunde die Mobilität nicht geändert hat', () => {
    const geladen = kunde({}, { mobility_id: 3 });
    const stand = kunde({}, { mobility_id: 4, lift_id: 1 });
    const form = { ...makeForm(), ...mapMamamiaCustomerToPatientForm(geladen) } as PatientFormShape;
    const p = speichern(form, geladen, stand).patients?.[0];
    expect(p?.mobility_id).toBe(4);
    expect(p).not.toHaveProperty('tool_ids');
    expect(p?.lift_id).toBe(1);
  });
});
