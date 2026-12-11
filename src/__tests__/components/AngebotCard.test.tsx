import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Lead } from '../../lib/supabase';
import {
  ENTWURF_EHEPAAR, ENTWURF_EINE_PERSON, SCHRITTE, SCHRITTE_OHNE_NACHT,
  schrittName, weiterBisSchritt, weiterBisZumLetztenSchritt,
} from '../helpers/pflegesituation';

vi.mock('../../lib/leadEvents', () => ({ reportLeadEvent: vi.fn() }));
vi.mock('../../lib/mamamia/client', () => ({ callMamamia: vi.fn(async () => ({ LocationsWithPagination: { data: [] } })) }));

import { AngebotCard } from '../../components/portal/AngebotCard';
import { reportLeadEvent } from '../../lib/leadEvents';

const TOKEN = 'angebot-test';
const lead = { token: TOKEN, telefon: '0170 1234567' } as unknown as Lead;

// Vollständiger Entwurf für eine Person: alle Pflichtfelder. Ohne Nachteinsätze entfällt auf „Pflegebedarf“ der Abschnitt „Nacht“.
const VOLL = ENTWURF_EINE_PERSON;
// Bogen im Stand vor Registry #195: ohne die neue Pflichtfrage `unterbringung`.
const VOLL_ALT = {
  _isDraft: true,
  anzahl: '1', geschlecht: 'Weiblich',
  mobilitaet: 'Rollatorfähig', heben: 'Nein', demenz: 'Nein', nacht: 'Nein',
  plz: '80331', ort: 'München',
  wohnungstyp: 'Einfamilienhaus', urbanisierung: 'Großstadt', startDate: '2099-12-01',
  wunschGeschlecht: 'Weiblich', fuehrerschein: 'Nein',
};

const entwurf = (daten: Record<string, unknown>) =>
  localStorage.setItem(`patient_${TOKEN}`, JSON.stringify(daten));
const gespeichert = () => JSON.parse(localStorage.getItem(`patient_${TOKEN}`)!);

const weiter = () => userEvent.click(screen.getByRole('button', { name: 'Weiter →' }));
const schritt = (n: number, von = SCHRITTE_OHNE_NACHT) => expect(screen.getByText(`Schritt ${n} von ${von}`)).toBeInTheDocument();
const bisZumEnde = () => weiterBisZumLetztenSchritt();

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  vi.mocked(reportLeadEvent).mockClear();
});

describe('AngebotCard – Pflichtfelder', () => {
  it('Zur Person: Fehler erst nach „Weiter", mit Feldname über den Knöpfen', async () => {
    render(<AngebotCard lead={lead} />);
    schritt(1);
    expect(screen.queryByText('Bitte eine Antwort wählen')).toBeNull();

    await weiter();
    schritt(1);
    expect(screen.getByRole('button', { name: 'Geschlecht fehlt' })).toBeInTheDocument();
    expect(screen.getAllByText('Bitte eine Antwort wählen')).toHaveLength(1);

    // Ausfüllen lässt Hinweis und Feldfehler sofort verschwinden.
    await userEvent.click(screen.getByRole('button', { name: 'Weiblich' }));
    expect(screen.queryByText('Geschlecht fehlt')).toBeNull();
    expect(screen.queryByText('Bitte eine Antwort wählen')).toBeNull();
    await weiter();
    schritt(2);
  });

  it('Geburtsjahr, Gewicht, Größe und Pflegegrad bleiben optional', async () => {
    entwurf({ _isDraft: true, anzahl: '1', geschlecht: 'Männlich' });
    render(<AngebotCard lead={lead} />);
    schritt(1);
    await weiter();
    schritt(2);
  });

  it('Geburtsjahr ist eine Auswahlliste: unter der leeren Zeile beginnt sie mit diesem Jahr minus 75; ein gespeichertes Jahr außerhalb 1920–2010 hält den Schritt auf', async () => {
    entwurf({ _isDraft: true, anzahl: '1', geschlecht: 'Männlich', geburtsjahr: '1915' });
    render(<AngebotCard lead={lead} />);
    schritt(1);
    const jahr = screen.getByRole('combobox', { name: 'Geburtsjahr' }) as HTMLSelectElement;
    expect(jahr).toHaveValue('1915');
    await weiter();
    schritt(1);
    expect(screen.getByRole('button', { name: 'Geburtsjahr prüfen' })).toBeInTheDocument();
    expect(screen.getByText('Bitte ein Jahr zwischen 1920 und 2010 wählen')).toBeInTheDocument();

    const start = new Date().getFullYear() - 75;
    const zeilen = Array.from(jahr.options).map(o => o.value);
    const leer = zeilen.indexOf('');
    expect(jahr.options[leer].textContent).toBe('Bitte wählen');
    expect(zeilen[leer + 1]).toBe(String(start));
    expect(zeilen[leer - 1]).toBe(String(start + 1));
    expect(zeilen[zeilen.length - 1]).toBe('1920');

    await userEvent.selectOptions(jahr, '1948');
    expect(jahr).toHaveValue('1948');
    expect(Array.from(jahr.options).map(o => o.value)).not.toContain('1915');
    await weiter();
    schritt(2);
    expect(gespeichert().geburtsjahr).toBe('1948');
  });

  it('zwei Personen: die Bänder heißen „Person 1“ und „Person 2“, das Geschlecht der zweiten Person ist Pflicht', async () => {
    entwurf({ _isDraft: true, anzahl: '2', geschlecht: 'Weiblich' });
    render(<AngebotCard lead={lead} />);
    schritt(1, SCHRITTE);
    expect(screen.getByText('Person 1')).toBeInTheDocument();
    expect(screen.getByText('Person 2')).toBeInTheDocument();
    await weiter();
    expect(screen.getByRole('button', { name: 'Geschlecht (Person 2) fehlt' })).toBeInTheDocument();
  });

  // „Wer ist die zu betreuende Person?“ fragt die Beraterin (Martin 09.12.2026): im Kundenbogen steht die Frage nirgends.
  it('zwei Personen: je Person nur das Geschlecht als Pflicht, keine Frage, wer die Person für den Kunden ist; eine mitgebrachte Antwort bleibt im Entwurf', async () => {
    const feld = (name: string) => document.querySelector(`[data-field="${name}"]`) as HTMLElement;
    const tippe = (name: string, antwort: string) => userEvent.click(within(feld(name)).getByRole('button', { name: antwort }));

    entwurf({ _isDraft: true, anzahl: '2', fuerWen: 'Meine Mutter', p2_fuerWen: 'Mein Vater' });
    render(<AngebotCard lead={lead} />);
    expect(screen.queryByText('Wer ist die zu betreuende Person?')).toBeNull();
    expect(feld('fuerWen')).toBeNull();
    expect(feld('p2_fuerWen')).toBeNull();
    // Aus „Meine Mutter“ folgt kein Geschlecht mehr: beide sind offen.
    for (const k of ['geschlecht', 'p2_geschlecht']) {
      for (const b of within(feld(k)).getAllByRole('button')) expect(b).toHaveAttribute('aria-pressed', 'false');
    }
    await weiter();
    schritt(1, SCHRITTE);
    expect(screen.getByRole('button', {
      name: '2 Angaben offen: Geschlecht (Person 1), Geschlecht (Person 2)',
    })).toBeInTheDocument();
    await tippe('geschlecht', 'Weiblich');
    expect(screen.getByRole('button', { name: 'Geschlecht (Person 2) fehlt' })).toBeInTheDocument();
    await tippe('p2_geschlecht', 'Männlich');
    await weiter();
    schritt(2, SCHRITTE);
    expect(gespeichert()).toMatchObject({ fuerWen: 'Meine Mutter', geschlecht: 'Weiblich', p2_fuerWen: 'Mein Vater', p2_geschlecht: 'Männlich' });
  });

  it('zwei Personen, schon abgesendet: nur das Geschlecht von Person 2 ist Pflicht', async () => {
    entwurf({ _isDraft: true, anzahl: '2', geschlecht: 'Weiblich' });
    render(<AngebotCard lead={lead} schonAbgesendet />);
    schritt(1, SCHRITTE);
    expect(screen.getByText('Person 2')).toBeInTheDocument();
    await weiter();
    schritt(1, SCHRITTE);
    expect(screen.getByRole('button', { name: 'Geschlecht (Person 2) fehlt' })).toBeInTheDocument();
  });

  it('Pflegebedarf: „Heben erforderlich?“ (Ja/Nein) ist Pflicht, wenn die Person nicht ohne Hilfe läuft; bei zwei Personen auch Mobilität und Heben der zweiten', async () => {
    entwurf({ ...ENTWURF_EHEPAAR, heben: '', p2_mobilitaet: '', p2_heben: '' });
    const { container } = render(<AngebotCard lead={lead} />);
    const feld = (k: string) => within(container.querySelector(`[data-field="${k}"]`) as HTMLElement);
    await weiterBisSchritt('Pflegebedarf');
    // Wie genau geholfen wird, fragt die Beraterin (Martin 09.12.2026).
    expect(container.querySelector('[data-field="transfer"]')).toBeNull();
    await weiter();
    expect(screen.getByRole('button', {
      name: '2 Angaben offen: Heben erforderlich (Person 1), Mobilität (Person 2)',
    })).toBeInTheDocument();

    // Läuft auch die zweite Person nicht ohne Hilfe, wird bei ihr ebenfalls nach dem Heben gefragt.
    await userEvent.click(feld('p2_mobilitaet').getByRole('button', { name: 'Läuft mit Rollator' }));
    expect(screen.getByRole('button', {
      name: '2 Angaben offen: Heben erforderlich (Person 1), Heben erforderlich (Person 2)',
    })).toBeInTheDocument();

    await userEvent.click(feld('heben').getByRole('button', { name: 'Nein' }));
    await userEvent.click(feld('p2_heben').getByRole('button', { name: 'Ja' }));
    expect(gespeichert()).toMatchObject({ heben: 'Nein', p2_heben: 'Ja' });
    await weiter();
    expect(schrittName()).toBe('Wohnen & Haushalt');
  });

  it('Pflegebedarf: wer ohne Hilfe läuft, wird nicht nach dem Heben gefragt; gespeichert wird dann „Nein“', async () => {
    entwurf({ ...VOLL, mobilitaet: 'Selbstständig mobil', heben: '' });
    const onSave = vi.fn(async () => {});
    const { container } = render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} />);
    await weiterBisSchritt('Pflegebedarf');
    expect(container.querySelector('[data-field="heben"]')).toBeNull();
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ mobilitaet: 'Selbstständig mobil', heben: 'Nein' });
  });

  // Martin 09.12.2026: so wenig wie möglich. Was der Kunde nicht antippen kann, ohne nachzudenken, fragt die Beraterin.
  it('der Kundenbogen stellt die Fragen der Beraterin nicht: Haushalt, Größe, Erkrankungen, Besonderheiten, Alltag, Hilfe in der Nacht, Pflegedienst, Ausstattung, Familie, Aufgaben, Einkäufe, sonstige Wünsche', async () => {
    entwurf({ ...VOLL, haushalt: 'Ja', mobilitaet: 'Bettlägerig', heben: 'Ja', demenz: 'Mittelgradig', nacht: 'Gelegentlich', tiere: 'Hund' });
    const { container } = render(<AngebotCard lead={lead} />);
    const feld = (k: string) => container.querySelector(`[data-field="${k}"]`);
    const fehlen = (...felder: string[]) => { for (const k of felder) expect(feld(k), k).toBeNull(); };
    fehlen('mitbewohner', 'mbAndere', 'fuerWen', 'groesse');
    expect(screen.queryByText(/Wer lebt außerdem im Haushalt/)).toBeNull();
    expect(screen.queryByText(/Läuft gerade ein Antrag/)).toBeNull();

    await weiterBisSchritt('Pflegebedarf');
    fehlen('transfer', 'verhalten', 'diagnosen', 'besonderheiten', 'nachtDetail', 'pflegedienst');
    for (const k of ['mobilitaet', 'heben', 'inkontinenz', 'demenz', 'nacht']) expect(feld(k), k).not.toBeNull();

    await weiterBisSchritt('Wohnen & Haushalt');
    fehlen('ausstattung', 'familieWo', 'einkaufWer', 'einkaeufeWie', 'familieNahe', 'aufgaben', 'einkaeufe');
    for (const k of ['plz', 'urbanisierung', 'wohnungstyp', 'unterbringung', 'tiere']) expect(feld(k), k).not.toBeNull();
    // Nichts davon wird ohne Zutun des Kunden gesetzt (früher: „Demenz / Alzheimer“ bei den Erkrankungen, „Umlagern“ nachts).
    const stand = gespeichert();
    for (const k of [
      'diagnosen', 'nachtDetail', 'verhalten', 'ausstattung', 'familieWo', 'einkaufWer', 'mitbewohner',
      'groesse', 'pflegedienst', 'familieNahe', 'aufgaben', 'einkaeufe', 'sonstigeWuensche',
    ]) {
      expect(stand[k] ?? '', k).toBe('');
    }

    await weiterBisSchritt('Wünsche & Start');
    fehlen('sonstigeWuensche');
    for (const k of ['startDate', 'wunschGeschlecht', 'fuehrerschein', 'rauchen']) expect(feld(k), k).not.toBeNull();
  });

  it('Antworten der Beraterin bleiben stehen, solange sie zur Antwort des Kunden passen, und gehen sonst mit', async () => {
    entwurf({
      ...ENTWURF_EHEPAAR, mobilitaet: 'Rollstuhlfähig', heben: 'Ja', transfer: 'Muss vollständig gehoben werden',
      demenz: 'Mittelgradig', verhalten: 'Möchte weglaufen', p2_nacht: 'Bis zu 1 Mal', p2_nachtDetail: 'Toilettengang',
      familieNahe: 'Ja', familieWo: 'Im selben Ort', einkaeufe: 'Nein', einkaufWer: 'Die Familie',
    });
    const { container } = render(<AngebotCard lead={lead} />);
    const tippe = (k: string, antwort: string) =>
      userEvent.click(within(container.querySelector(`[data-field="${k}"]`) as HTMLElement).getByRole('button', { name: antwort }));
    await weiterBisSchritt('Pflegebedarf');
    // Eine andere Stufe der Demenz lässt alles stehen.
    await tippe('demenz', 'Schwere Demenz');
    expect(gespeichert()).toMatchObject({
      transfer: 'Muss vollständig gehoben werden', verhalten: 'Möchte weglaufen', p2_nachtDetail: 'Toilettengang',
    });
    await tippe('heben', 'Nein');
    expect(gespeichert()).toMatchObject({ heben: 'Nein', transfer: '', verhalten: 'Möchte weglaufen' });
    await tippe('demenz', 'Keine Auffälligkeiten');
    expect(gespeichert()).toMatchObject({ demenz: 'Nein', verhalten: '', p2_nachtDetail: 'Toilettengang' });
    // Nacht steht bei Person 1 aus der Anfrage fest; antippen kann der Kunde sie bei Person 2.
    await tippe('p2_nacht', 'Nie');
    expect(gespeichert()).toMatchObject({ p2_nacht: 'Nein', p2_nachtDetail: '' });

    // Familie und Einkäufe fragt nur noch die Beraterin: der Kunde kann daran nichts ändern, es bleibt stehen.
    expect(gespeichert()).toMatchObject({ familieNahe: 'Ja', familieWo: 'Im selben Ort', einkaeufe: 'Nein', einkaufWer: 'Die Familie' });
  });

  it('Pflegebedarf: die Angabe zum Gedächtnis ist Pflicht, bei zwei Personen für beide', async () => {
    entwurf({ ...ENTWURF_EHEPAAR, demenz: '', p2_demenz: '' });
    render(<AngebotCard lead={lead} />);
    await weiterBisSchritt('Pflegebedarf');
    await weiter();
    expect(schrittName()).toBe('Pflegebedarf');
    expect(screen.getByRole('button', {
      name: '2 Angaben offen: Angabe zum Gedächtnis (Person 1), Angabe zum Gedächtnis (Person 2)',
    })).toBeInTheDocument();
  });

  it('Pflegebedarf, Nacht: bei zwei Personen ist die Angabe für die zweite Person Pflicht', async () => {
    entwurf({ ...ENTWURF_EHEPAAR, p2_nacht: '' });
    render(<AngebotCard lead={lead} />);
    await weiterBisSchritt('Pflegebedarf');
    await weiter();
    expect(schrittName()).toBe('Pflegebedarf');
    expect(screen.getByRole('button', { name: 'Angabe zur Nacht (Person 2) fehlt' })).toBeInTheDocument();
  });

  it('Pflegebedarf, Nacht: eine Person ohne Nachteinsätze sieht den Abschnitt nicht, mit Nachteinsätzen steht er da', async () => {
    const feld = (k: string) => document.querySelector(`[data-field="${k}"]`);
    entwurf(VOLL);
    const { unmount } = render(<AngebotCard lead={lead} />);
    await weiterBisSchritt('Pflegebedarf');
    expect(feld('demenz')).not.toBeNull();
    expect(feld('nacht')).toBeNull();
    unmount();

    entwurf({ ...VOLL, nacht: 'Gelegentlich' });
    render(<AngebotCard lead={lead} />);
    await weiterBisSchritt('Pflegebedarf');
    expect(feld('nacht')).not.toBeNull();
  });

  it('Wohnen & Haushalt: Einsatzort, Lage, Wohnform und Unterkunft', async () => {
    entwurf({ ...VOLL, plz: '', ort: '', wohnungstyp: '', urbanisierung: '', unterbringung: '' });
    render(<AngebotCard lead={lead} />);
    const wohnen = await weiterBisSchritt('Wohnen & Haushalt');
    await weiter();
    schritt(wohnen);
    expect(screen.getByRole('button', {
      name: '4 Angaben offen: Einsatzort, Lage, Wohnform, Unterkunft',
    })).toBeInTheDocument();
  });

  it('Wünsche & Start: Startdatum, Telefon, gewünschtes Geschlecht und Führerschein', async () => {
    entwurf({ ...VOLL, startDate: '', wunschGeschlecht: '', fuehrerschein: '' });
    render(<AngebotCard lead={{ token: TOKEN } as unknown as Lead} />);
    const letzter = await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    schritt(letzter);
    expect(screen.getByRole('button', {
      name: '4 Angaben offen: Startdatum, Telefonnummer, Gewünschtes Geschlecht, Führerschein',
    })).toBeInTheDocument();
    expect(screen.getByText('Bitte eine Telefonnummer eintragen')).toBeInTheDocument();
  });
});

describe('AngebotCard – Startdatum beim Ändern', () => {
  // Wie auf einem anderen Gerät: kein lokaler Startdatum-Wert. Das Datum steht im letzten Schritt.
  const OHNE_START = { ...VOLL, startDate: '' };

  it('übernimmt das Datum aus dem zuletzt abgesendeten Formular', async () => {
    entwurf(OHNE_START);
    const onSave = vi.fn(async () => {});
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} gewaehlterStart="2099-11-15" />);
    schritt(await bisZumEnde());
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ startDate: '2099-11-15' });
  });

  it('ohne gewähltes Datum (noch nicht abgesendet) bleibt das Feld leer', async () => {
    entwurf(OHNE_START);
    render(<AngebotCard lead={lead} />);
    const letzter = await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    schritt(letzter);
    expect(screen.getByText('Bitte ein Datum wählen. Eine Schätzung reicht.')).toBeInTheDocument();
  });

  it('ein vergangenes Datum wird nicht vorbelegt', async () => {
    entwurf(OHNE_START);
    render(<AngebotCard lead={lead} gewaehlterStart="2020-01-15" />);
    const letzter = await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    schritt(letzter);
    expect(screen.getByText('Bitte ein Datum wählen. Eine Schätzung reicht.')).toBeInTheDocument();
  });

  it('ein Datum auf diesem Gerät hat Vorrang', async () => {
    entwurf(VOLL);
    const onSave = vi.fn(async () => {});
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} gewaehlterStart="2099-11-15" />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ startDate: '2099-12-01' });
  });
});

describe('AngebotCard – Auswahl-Beschriftungen', () => {
  it('Pflegegrad-Chip „3" speichert „Pflegegrad 3", Gewicht „71–80" speichert „71-80 kg"', async () => {
    entwurf({ _isDraft: true, anzahl: '1', geschlecht: 'Weiblich' });
    render(<AngebotCard lead={lead} />);
    await weiterBisSchritt('Zur Person');
    await userEvent.click(screen.getByRole('button', { name: '3' }));
    await userEvent.click(screen.getByRole('button', { name: '71–80' }));
    expect(gespeichert().pflegegrad).toBe('Pflegegrad 3');
    expect(gespeichert().gewicht).toBe('71-80 kg');
  });

  // Größe, Pflegedienst, Familie, Aufgaben, Einkäufe und sonstige Wünsche fragt die Beraterin (Martin 09.12.2026).
  // Stehen ihre Antworten schon im Bogen, gehen sie beim Speichern des Kunden unverändert mit.
  it('Antworten der Beraterin zu Größe, Pflegedienst, Familie, Aufgaben, Einkäufen und Wünschen gehen beim Speichern mit', async () => {
    const beraterin = {
      groesse: '161-170 cm', pflegedienst: 'Ja', familieNahe: 'Ja', aufgaben: 'Kochen, Wäsche',
      einkaeufe: 'Gelegentlich', sonstigeWuensche: 'ruhige Person',
    };
    entwurf({ ...VOLL, phone: '0170 1234567', ...beraterin });
    const onSave = vi.fn(async () => {});
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject(beraterin);
  });

  // Registry #196: the advisor's answers live in Mamamia; nothing older in the browser may replace them.
  describe('Stand der Beraterin in mamamia (Registry #196)', () => {
    const KUNDE_HAT = [...Object.keys(VOLL).filter(k => !k.startsWith('_')), 'phone'];
    const kundeMitBeraterin = (patient: Record<string, unknown> = {}) => ({
      id: 7, patients: [{ id: 501, ...patient }],
      customer_caregiver_wish: { shopping: 'no', tasks: 'Kochen, Wäsche' },
    }) as never;
    const absenden = async (mm: never) => {
      const onSave = vi.fn(async () => {});
      render(<AngebotCard lead={lead} mmCustomer={mm} mamamiaEnabled onSaveToMamamia={onSave} />);
      await bisZumEnde();
      await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
      return onSave.mock.calls[0][0] as Record<string, string>;
    };

    it('Fragen der Beraterin kommen nur aus mamamia, nicht aus einer älteren Kopie im Browser', async () => {
      entwurf({ ...VOLL, phone: '0170 1234567', einkaeufe: 'Ja', aufgaben: 'Alt', groesse: '161-170 cm', _geaendert: KUNDE_HAT });
      const form = await absenden(kundeMitBeraterin());
      // „Nein“ zu Einkäufen liest der Bogen nicht zurück: leer, der Mapper schickt dann nichts.
      expect(form).toMatchObject({ einkaeufe: '', aufgaben: 'Kochen, Wäsche', groesse: '' });
    });

    it('ein Entwurf gewinnt nur bei Antworten, die der Kunde geändert hat', async () => {
      entwurf({ ...VOLL, phone: '0170 1234567', demenz: 'Nein', _geaendert: KUNDE_HAT.filter(k => k !== 'demenz') });
      const form = await absenden(kundeMitBeraterin({ dementia: 'yes', dementia_description: 'Demenzdiagnose: mittelgradig.' }));
      expect(form.demenz).toBe('Mittelgradig');
    });

    it('ein Entwurf von vor dieser Regel gilt als ganz vom Kunden', async () => {
      entwurf({ ...VOLL, phone: '0170 1234567', demenz: 'Nein' });
      const form = await absenden(kundeMitBeraterin({ dementia: 'yes', dementia_description: 'Demenzdiagnose: mittelgradig.' }));
      expect(form.demenz).toBe('Nein');
    });

    // Beta 09.12.2026, Kunde 10181: der Live-Code ließ nach jedem Speichern `_isDraft: true` zurück.
    describe('Kopie, die nach dem letzten Absenden liegen blieb', () => {
      const MITTELGRADIG = { dementia: 'yes', dementia_description: 'Demenzdiagnose: mittelgradig.' };
      const absendenMitLead = async (leadDaten: Record<string, unknown>) => {
        const onSave = vi.fn(async () => {});
        const mitBogen = { ...lead, ...leadDaten } as unknown as Lead;
        render(<AngebotCard lead={mitBogen} mmCustomer={kundeMitBeraterin(MITTELGRADIG)} mamamiaEnabled onSaveToMamamia={onSave} />);
        await bisZumEnde();
        await userEvent.click(screen.getByRole('button', { name: /Bewerbungen erhalten|Änderungen speichern/ }));
        await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
        return onSave.mock.calls[0][0] as Record<string, string>;
      };

      it('eine Antwort, die schon so abgesendet wurde, weicht der Beraterin', async () => {
        const abgesendet = { ...VOLL, phone: '0170 1234567', demenz: 'Nein' };
        entwurf({ ...abgesendet, _isDraft: true });
        const form = await absendenMitLead({ patient_form: abgesendet, patient_form_at: '2026-12-09T15:00:00Z' });
        expect(form.demenz).toBe('Mittelgradig');
      });

      it('eine Antwort, die der Kunde nach dem Absenden geändert hat, bleibt', async () => {
        entwurf({ ...VOLL, phone: '0170 1234567', demenz: 'Nein', _isDraft: true });
        const form = await absendenMitLead({ patient_form: { ...VOLL, demenz: 'Schwer' }, patient_form_at: '2026-12-09T15:00:00Z' });
        expect(form.demenz).toBe('Nein');
      });

      it('ein Entwurf von vor dem letzten Absenden (anderes Gerät) weicht ganz', async () => {
        entwurf({ ...VOLL, phone: '0170 1234567', demenz: 'Nein', _isDraft: true, _geaendert: ['demenz'], _stand: '2026-12-09T14:00:00.000Z' });
        const form = await absendenMitLead({ patient_form: { ...VOLL, demenz: 'Schwer' }, patient_form_at: '2026-12-09T15:00:00+00:00' });
        expect(form.demenz).toBe('Mittelgradig');
      });
    });

    it('merkt sich im Entwurf, welche Antworten der Kunde geändert hat', async () => {
      entwurf({ _isDraft: true, anzahl: '1', geschlecht: 'Weiblich', _geaendert: ['geschlecht'] });
      render(<AngebotCard lead={lead} />);
      await weiterBisSchritt('Zur Person');
      await userEvent.click(screen.getByRole('button', { name: '3' }));
      expect(gespeichert()._geaendert).toEqual(expect.arrayContaining(['geschlecht', 'pflegegrad']));
      expect(gespeichert()._geaendert).not.toContain('anzahl');
    });
  });

  // Anlass, Hilfe im Alltag, Hilfsmittel und Raucherhaushalt fragt die Beraterin, nicht der Kundenbogen (Martin 08.12.2026).
  it('vier Seiten beim Ehepaar: keine der Fragen der Beraterin', async () => {
    entwurf(ENTWURF_EHEPAAR);
    render(<AngebotCard lead={lead} />);
    const felder = new Set<string>();
    const sammle = () => document.querySelectorAll('[data-field]').forEach(f => felder.add(f.getAttribute('data-field')!));
    const namen: string[] = [];
    for (const seite of ['Zur Person', 'Pflegebedarf', 'Wohnen & Haushalt', 'Wünsche & Start']) {
      namen.push(String(await weiterBisSchritt(seite)));
      sammle();
    }
    expect(namen).toEqual(['1', '2', '3', '4']);
    expect([...felder]).toEqual(expect.arrayContaining(['gewicht', 'p2_gewicht', 'plz', 'startDate']));
    for (const k of [
      'veraendert', 'entlassen', 'hilfe', 'hilfsmittel', 'p2_hilfsmittel', 'raucherhaushalt',
      'groesse', 'p2_groesse', 'pflegedienst', 'familieNahe', 'aufgaben', 'einkaeufe', 'sonstigeWuensche',
    ]) {
      expect(felder.has(k), k).toBe(false);
    }
  });

  it('stellt einen Entwurf wieder her', async () => {
    entwurf({ _isDraft: true, anzahl: '1', geschlecht: 'Weiblich', pflegegrad: 'Pflegegrad 2', geburtsjahr: '1939' });
    render(<AngebotCard lead={lead} />);
    await weiterBisSchritt('Zur Person');
    expect(screen.getByRole('button', { name: 'Weiblich' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('combobox', { name: 'Geburtsjahr' })).toHaveValue('1939');
  });
});

describe('AngebotCard – Schritte und Speichern', () => {
  it('meldet patient_form_step je Schritt genau einmal', async () => {
    entwurf(VOLL);
    render(<AngebotCard lead={lead} />);
    const gemeldet = () => vi.mocked(reportLeadEvent).mock.calls
      .filter(c => c[1] === 'patient_form_step')
      .map(c => (c[2] as { step: number }).step);
    await weiter();
    await userEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    await weiter();
    await weiter();
    expect(gemeldet()).toEqual([1, 2]);
    // Gemeldet wird die Nummer der Seite (0–3), wie im Bogen davor.
    await bisZumEnde();
    expect(gemeldet()).toEqual([1, 2, 3]);
  });

  it.each([
    ['eine Person ohne Nachteinsätze', ENTWURF_EINE_PERSON, SCHRITTE_OHNE_NACHT],
    ['ein Ehepaar (mit dem Abschnitt „Nacht“)', ENTWURF_EHEPAAR, SCHRITTE],
  ])('vollständiger Entwurf, %s: %i Seiten bis zum Absenden', async (_wer, daten, anzahl) => {
    entwurf(daten);
    const onSave = vi.fn(async () => {});
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} />);
    expect(await bisZumEnde()).toBe(anzahl);
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });

  it('„Bewerbungen erhalten" ist immer aktiv und zeigt, was fehlt, statt abzusenden', async () => {
    entwurf({ ...VOLL, wunschGeschlecht: '' });
    const onSave = vi.fn(async () => {});
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} />);
    schritt(await bisZumEnde());
    const speichern = screen.getByRole('button', { name: 'Bewerbungen erhalten' });
    expect(speichern).toBeEnabled();
    await userEvent.click(speichern);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Gewünschtes Geschlecht fehlt' })).toBeInTheDocument();
  });

  it('speichert einen vollständigen Bogen und meldet „gespeichert" nach oben', async () => {
    entwurf(VOLL);
    const onSave = vi.fn(async () => {});
    const onPatientSaved = vi.fn();
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} onPatientSaved={onPatientSaved} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      geschlecht: 'Weiblich', heben: 'Nein', plz: '80331', phone: '0170 1234567',
    });
    expect(onPatientSaved).toHaveBeenLastCalledWith(true);
    // Nach Erfolg ist der Entwurf als fertig markiert.
    await waitFor(() => expect(gespeichert()._isDraft).toBe(false));
  });

  it('Registry #196: der Bogen gilt als fertig, auch wenn die Seite ihn beim Speichern ausblendet', async () => {
    // Beta 09.12.2026, Kunde 10181: der Entwurf blieb `_isDraft: true` und überschrieb beim nächsten Speichern die Demenz der Beraterin.
    entwurf(VOLL);
    const onSave = vi.fn(async () => {});
    function Seite() {
      const [weg, setWeg] = useState(false);
      return weg ? <p>Ihre Suche läuft</p> : (
        <AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} onPatientSaved={v => { if (v) setWeg(true); }} />
      );
    }
    render(<Seite />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await screen.findByText('Ihre Suche läuft');
    expect(gespeichert()._isDraft).toBe(false);
    expect(gespeichert()._geaendert).toBeUndefined();
    expect(gespeichert().geschlecht).toBe('Weiblich');
  });

  it('Registry #131: Einsatzort aus dem zuletzt abgesendeten Bogen, nicht aus der Zeile des Auftraggebers', async () => {
    // Neues Gerät: Entwurf ohne Einsatzort. Mamamia liefert als Singular die AG-Zeile (München).
    const { plz: _plz, ort: _ort, ...ohneOrt } = VOLL;
    entwurf(ohneOrt);
    const mitBogen = { ...lead, patient_form: { plz: '94428', ort: 'Eichendorf' } } as unknown as Lead;
    const agZeile = { id: 1, patients: [], customer_contract: { contact_type: 'contract_contact', zip_code: '80331', city: 'München' } };
    const onSave = vi.fn(async () => {});
    render(<AngebotCard lead={mitBogen} mmCustomer={agZeile as never} mamamiaEnabled onSaveToMamamia={onSave} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ plz: '94428', ort: 'Eichendorf' });
  });

  it('springt nach dem Absenden ohne Animation nach oben (Safari blieb sonst unten stehen, Registry #102)', async () => {
    entwurf(VOLL);
    const onSave = vi.fn(async () => {});
    const scrollTo = vi.mocked(window.scrollTo);
    scrollTo.mockClear();
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    // Martin 28.09.: „wenn ich das speichere, dann lande ich unten“ — weiches Scrollen brach in WebKit ab,
    // sobald das Formular zuklappte. Jetzt nach dem Umbau (Timer) und ohne `behavior: 'smooth'`.
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 0 }));
    expect(scrollTo.mock.calls.some(([arg]) => (arg as ScrollToOptions | undefined)?.behavior === 'smooth')).toBe(false);
  });

  it('zeigt den Hinweis zum lokalen Speichern', () => {
    render(<AngebotCard lead={lead} />);
    expect(screen.getByText('Ihre Eingaben bleiben auf diesem Gerät gespeichert.')).toBeInTheDocument();
  });
});

describe('AngebotCard – letzter Schritt', () => {
  it('sagt, was das Absenden bedeutet, und führt „Zurück" als Link', async () => {
    entwurf(VOLL);
    render(<AngebotCard lead={lead} />);
    const letzter = await bisZumEnde();
    // Wortlaut seit Registry #109 (Martin 02.10.), direkt über „Bewerbungen erhalten“.
    expect(screen.getByText(
      'Kostenlos und unverbindlich. Ein Vertrag entsteht erst, wenn Sie eine Bewerbung annehmen und im Portal unterschreiben.',
    )).toBeInTheDocument();
    expect(screen.queryByText(/72 Stunden/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Bewerbungen erhalten' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zurück' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: `Zurück zu Schritt ${letzter - 1}` }));
    schritt(letzter - 1);
  });
});

describe('AngebotCard – Angaben ändern nach dem Absenden', () => {
  it('schon abgeschickt: „Änderungen speichern“ statt „Bewerbungen erhalten“, kein Satz über dem Knopf', async () => {
    entwurf({ ...VOLL, _isDraft: false });
    const onAbgesendet = vi.fn();
    render(<AngebotCard lead={lead} onAbgesendet={onAbgesendet} />);
    await bisZumEnde();
    expect(screen.queryByRole('button', { name: 'Bewerbungen erhalten' })).toBeNull();
    expect(screen.queryByText(/Kostenlos und unverbindlich/)).toBeNull();
    expect(screen.queryByText(/Vertrag entsteht/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Änderungen speichern' }));
    expect(onAbgesendet).toHaveBeenCalledWith(true);
  });

  // Die neuen Pflichtfragen (Registry #195) gelten vor dem ersten Absenden; wer vorher abgesendet hat, bleibt an ihnen nicht hängen.
  it('schon abgeschickt mit einem Bogen von vor Registry #195: die neuen Pflichtfragen halten nicht auf', async () => {
    entwurf({ ...VOLL_ALT, _isDraft: false });
    const onAbgesendet = vi.fn();
    render(<AngebotCard lead={lead} onAbgesendet={onAbgesendet} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Änderungen speichern' }));
    expect(onAbgesendet).toHaveBeenCalledWith(true);
  });
});

// Rückbau Registry #122: vor dem ersten Speichern (EinstiegVorSpeichern) Formularschluss und Wortlaut wie im Stand 75b8df8.
describe('AngebotCard – Stand 75b8df8 (stand75b8df8)', () => {
  it('letzter Schritt: „Speichern“ mit „Zurück“ als Knopf daneben, kein Satz darüber, Ladetext „Speichern…“', async () => {
    entwurf(VOLL);
    let fertig: () => void = () => {};
    const onSave = vi.fn(() => new Promise<void>((r) => { fertig = r; }));
    render(<AngebotCard lead={lead} stand75b8df8 mamamiaEnabled onSaveToMamamia={onSave} />);
    const letzter = await bisZumEnde();
    schritt(letzter);
    const speichern = screen.getByRole('button', { name: 'Speichern' });
    const zurueck = screen.getByRole('button', { name: 'Zurück' });
    expect(zurueck.parentElement).toBe(speichern.parentElement);
    expect(speichern.className).not.toMatch(/whitespace-nowrap|\bpx-2\b/);
    expect(screen.queryByRole('button', { name: 'Bewerbungen erhalten' })).toBeNull();
    expect(screen.queryByRole('button', { name: `Zurück zu Schritt ${letzter - 1}` })).toBeNull();
    expect(screen.queryByText(/Kostenlos und unverbindlich/)).toBeNull();
    await userEvent.click(speichern);
    expect(await screen.findByRole('button', { name: 'Speichern…' })).toBeDisabled();
    fertig();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });

  it('fester Wert aus der Anfrage: „Aus Ihrem Kostenrechner übernommen“ (heute „Aus Ihrer Anfrage übernommen“)', () => {
    const { unmount } = render(<AngebotCard lead={lead} stand75b8df8 />);
    expect(screen.getAllByText('Aus Ihrem Kostenrechner übernommen').length).toBeGreaterThan(0);
    expect(screen.queryByText('Aus Ihrer Anfrage übernommen')).toBeNull();
    unmount();
    render(<AngebotCard lead={lead} />);
    expect(screen.getAllByText('Aus Ihrer Anfrage übernommen').length).toBeGreaterThan(0);
  });
});

// Messpunkte des Kalenders (Registry #123): AngebotCard macht aus Öffnen/Schließen des DateField die zwei Meldungen.
// Das Startdatum steht seit Registry #195 im letzten Schritt („Wünsche & Start“).
describe('AngebotCard – Kalender-Messpunkte', () => {
  const zumKalender = async (start: string) => {
    entwurf({ ...VOLL, startDate: start });
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    await weiterBisSchritt('Wünsche & Start');
    return onMesspunkt;
  };
  const feld = () => screen.getByRole('button', { name: /Datum wählen|\d{2}\.\d{2}\.\d{4}/ });
  // Seit Registry #132 meldet ein Tipp ins Datumsfeld auch `feld_beruehrt` — hier zählen nur die Kalender-Meldungen.
  const kalender = (m: ReturnType<typeof vi.fn>) => m.mock.calls.filter(([p]) => String(p).startsWith('kalender'));

  it('Feld leer: geöffnet, dann zu ohne Tag → „kalender_zu_ohne_datum“', async () => {
    const onMesspunkt = await zumKalender('');
    await userEvent.click(feld());
    expect(kalender(onMesspunkt)).toEqual([['kalender_geoeffnet']]);
    await userEvent.click(feld());
    expect(kalender(onMesspunkt)).toEqual([['kalender_geoeffnet'], ['kalender_zu_ohne_datum']]);
  });

  it('Tag gewählt: keine Meldung „zu ohne Datum“', async () => {
    const onMesspunkt = await zumKalender('');
    await userEvent.click(feld());
    await userEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }));
    await userEvent.click(screen.getAllByRole('button', { name: '15' })[0]);
    expect(feld()).toHaveTextContent(/^15\.\d{2}\.\d{4}$/);
    expect(kalender(onMesspunkt)).toEqual([['kalender_geoeffnet']]);
  });

  it('Datum schon gesetzt: nur angesehen und zu → keine Meldung „zu ohne Datum“', async () => {
    const onMesspunkt = await zumKalender('2099-12-01');
    await userEvent.click(feld());
    await userEvent.click(feld());
    expect(kalender(onMesspunkt)).toEqual([['kalender_geoeffnet']]);
  });

  it('Kalender offen, Schritt verlassen („Zurück“), Feld leer → „kalender_zu_ohne_datum“', async () => {
    const onMesspunkt = await zumKalender('');
    await userEvent.click(feld());
    // Im letzten Schritt ist „Zurück“ der Textlink unter dem Knopf.
    await userEvent.click(screen.getByRole('button', { name: /^Zurück zu Schritt \d+$/ }));
    expect(schrittName()).toBe('Wohnen & Haushalt');
    expect(kalender(onMesspunkt)).toEqual([['kalender_geoeffnet'], ['kalender_zu_ohne_datum']]);
  });

  it('ohne Rückruf passiert nichts (und reportLeadEvent bekommt keine Kalender-Meldung)', async () => {
    entwurf({ ...VOLL, startDate: '' });
    render(<AngebotCard lead={lead} />);
    await weiterBisSchritt('Wünsche & Start');
    await userEvent.click(feld());
    await userEvent.click(feld());
    expect(vi.mocked(reportLeadEvent).mock.calls.map((c) => c[1])).not.toContain('kalender_geoeffnet');
  });
});

// Feld-Messung (Registry #132): erstes Feld im Bild, angetippte Felder in „Zur Person“, „Wohnen & Haushalt“ und
// „Wünsche & Start“, „Weiter“ mit offenen Pflichtfeldern. `schritt` ist die Nummer der Seite (0–3), wie im Bogen davor.
// Gemeldet werden nur Schlüssel (`data-field`, Pflichtfeld-Namen), nie ein eingegebener Wert.
describe('AngebotCard – Feld-Messung', () => {
  const meldungen = (m: ReturnType<typeof vi.fn>, punkt: string) => m.mock.calls.filter(([p]) => p === punkt);

  it('Tipp auf ein Feld in „Zur Person“ → „feld_beruehrt“ mit Seite und Feldschlüssel', async () => {
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    await userEvent.click(screen.getByRole('button', { name: 'Männlich' }));
    expect(meldungen(onMesspunkt, 'feld_beruehrt')).toContainEqual(
      ['feld_beruehrt', { schritt: 0, feld: 'geschlecht', vor_speichern: true }],
    );
  });

  it('„Wohnen & Haushalt“ meldet, „Pflegebedarf“ nicht', async () => {
    entwurf(VOLL);
    const onMesspunkt = vi.fn();
    const { container } = render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    await weiterBisSchritt('Pflegebedarf');
    // Jeweils eine noch nicht gewählte Antwort: ein Tipp auf die gewählte würde sie abwählen.
    await userEvent.click(within(container.querySelector('[data-field="heben"]') as HTMLElement).getAllByRole('button')[0]);
    expect(meldungen(onMesspunkt, 'feld_beruehrt')).toEqual([]);
    await weiterBisSchritt('Wohnen & Haushalt');
    await userEvent.click(within(container.querySelector('[data-field="wohnungstyp"]') as HTMLElement).getAllByRole('button')[1]);
    expect(meldungen(onMesspunkt, 'feld_beruehrt').map(([, m]) => m)).toContainEqual(
      { schritt: 2, feld: 'wohnungstyp', vor_speichern: true },
    );
  });

  it('„Weiter“ mit offenem Pflichtfeld → „weiter_blockiert“ mit den offenen Schlüsseln', async () => {
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    await weiter();
    expect(meldungen(onMesspunkt, 'weiter_blockiert')).toEqual([
      ['weiter_blockiert', { schritt: 0, offen: ['geschlecht'], vor_speichern: true }],
    ]);
  });

  it('„Bewerbungen erhalten“ mit offenem Pflichtfeld → „weiter_blockiert“ statt Absenden', async () => {
    entwurf({ ...VOLL, wunschGeschlecht: '' });
    const onMesspunkt = vi.fn();
    const onSave = vi.fn(async () => {});
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} onMesspunkt={onMesspunkt} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(meldungen(onMesspunkt, 'weiter_blockiert')).toEqual([
      ['weiter_blockiert', { schritt: 3, offen: ['wunschGeschlecht'], vor_speichern: true }],
    ]);
  });

  it('erstes Feld zur Hälfte im Bild → „formular_sichtbar“ genau einmal', async () => {
    const beobachter: Array<(e: Array<{ isIntersecting: boolean }>) => void> = [];
    const vorher = (window as unknown as { IntersectionObserver?: unknown }).IntersectionObserver;
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
      constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) { beobachter.push(cb); }
      observe() {}
      disconnect() {}
      unobserve() {}
    };
    try {
      const onMesspunkt = vi.fn();
      render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
      expect(beobachter.length).toBeGreaterThan(0);
      beobachter.at(-1)!([{ isIntersecting: false }]);
      expect(meldungen(onMesspunkt, 'formular_sichtbar')).toEqual([]);
      beobachter.at(-1)!([{ isIntersecting: true }]);
      beobachter.at(-1)!([{ isIntersecting: true }]);
      expect(meldungen(onMesspunkt, 'formular_sichtbar')).toEqual([
        ['formular_sichtbar', { schritt: 0, vor_speichern: true }],
      ]);
    } finally {
      (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = vorher;
    }
  });

  it('nach dem ersten Absenden: vor_speichern ist false', async () => {
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} schonAbgesendet onMesspunkt={onMesspunkt} />);
    await userEvent.click(screen.getByRole('button', { name: 'Weiblich' }));
    expect(meldungen(onMesspunkt, 'feld_beruehrt')[0]?.[1]).toMatchObject({ vor_speichern: false });
  });
});

// Kernmessung (Registry #144): zeigt, ob Kunden nicht tippen oder etwas bricht. Nur Schlüssel und Zähler.
describe('AngebotCard – Kernmessung', () => {
  const meldungen = (m: ReturnType<typeof vi.fn>, punkt: string) => m.mock.calls.filter(([p]) => p === punkt).map(([, d]) => d);
  const knopf = () => screen.getByRole('button', { name: /^Weiter/ });

  it('Tipp auf „Weiter“ wird vor der Prüfung gemeldet und je Schritt gezählt', async () => {
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    await userEvent.click(knopf());
    await userEvent.click(knopf());
    expect(meldungen(onMesspunkt, 'weiter_getippt')).toEqual([
      { schritt: 0, tipp: 1, vor_speichern: true },
      { schritt: 0, tipp: 2, vor_speichern: true },
    ]);
    const reihenfolge = onMesspunkt.mock.calls.map(([p]) => p);
    expect(reihenfolge.indexOf('weiter_getippt')).toBeLessThan(reihenfolge.indexOf('weiter_blockiert'));
  });

  it('ein Tipp, der keinen Klick auslöst, zählt trotzdem; Wischen (pointercancel) nicht', () => {
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    knopf().dispatchEvent(new Event('pointercancel', { bubbles: true }));
    expect(meldungen(onMesspunkt, 'weiter_getippt')).toEqual([]);
    knopf().dispatchEvent(new Event('pointerup', { bubbles: true }));
    expect(meldungen(onMesspunkt, 'weiter_getippt')).toEqual([{ schritt: 0, tipp: 1, vor_speichern: true }]);
    expect(meldungen(onMesspunkt, 'weiter_blockiert')).toEqual([]);
  });

  it('Knopf zur Hälfte im Bild → „knopf_im_bild“ mit dem Schritt', () => {
    const beobachter: Array<{ cb: (e: Array<{ isIntersecting: boolean }>) => void; ziel?: Element }> = [];
    const vorher = (window as unknown as { IntersectionObserver?: unknown }).IntersectionObserver;
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
      eintrag: { cb: (e: Array<{ isIntersecting: boolean }>) => void; ziel?: Element };
      constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) { this.eintrag = { cb }; beobachter.push(this.eintrag); }
      observe(el: Element) { this.eintrag.ziel = el; }
      disconnect() {}
      unobserve() {}
    };
    try {
      const onMesspunkt = vi.fn();
      render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
      const aufKnopf = beobachter.find((b) => b.ziel?.getAttribute('data-mess') === 'weiter');
      expect(aufKnopf).toBeTruthy();
      aufKnopf!.cb([{ isIntersecting: false }]);
      expect(meldungen(onMesspunkt, 'knopf_im_bild')).toEqual([]);
      aufKnopf!.cb([{ isIntersecting: true }]);
      expect(meldungen(onMesspunkt, 'knopf_im_bild')).toEqual([{ schritt: 0, vor_speichern: true }]);
    } finally {
      (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = vorher;
    }
  });

  it('echte Feldwahl → „feld_gewaehlt“; die Vorbelegung zählt nicht', async () => {
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    expect(meldungen(onMesspunkt, 'feld_gewaehlt')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Weiblich' }));
    expect(meldungen(onMesspunkt, 'feld_gewaehlt')).toEqual([{ schritt: 0, feld: 'geschlecht', vor_speichern: true }]);
  });

  it('kein Messpunkt enthält einen eingegebenen Wert', async () => {
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    const geburtsjahr = document.querySelector('[data-field="geburtsjahr"] select') as HTMLSelectElement;
    await userEvent.selectOptions(geburtsjahr, '1944');
    await userEvent.click(screen.getByRole('button', { name: 'Weiblich' }));
    await userEvent.click(knopf());
    const alles = JSON.stringify(onMesspunkt.mock.calls);
    expect(meldungen(onMesspunkt, 'feld_gewaehlt').map((d) => (d as { feld: string }).feld)).toEqual(
      expect.arrayContaining(['geburtsjahr', 'geschlecht']),
    );
    for (const wert of ['1944', 'Weiblich']) expect(alles).not.toContain(wert);
  });

  it('Speichern: gestartet und Antwort ok mit Dauer', async () => {
    entwurf(VOLL);
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={vi.fn(async () => {})} onMesspunkt={onMesspunkt} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(meldungen(onMesspunkt, 'speichern_antwort')).toHaveLength(1));
    expect(meldungen(onMesspunkt, 'speichern_gestartet')).toEqual([{ versuch: 1, vor_speichern: true }]);
    expect(meldungen(onMesspunkt, 'speichern_antwort')[0]).toMatchObject({ versuch: 1, ergebnis: 'ok', vor_speichern: true });
    expect((meldungen(onMesspunkt, 'speichern_antwort')[0] as { dauer_ms: number }).dauer_ms).toBeGreaterThanOrEqual(0);
  });

  it.each([
    ['Request failed 401', 'fehler', 'zugang'],
    ['Failed to fetch', 'fehler', 'netz'],
    ['Geburtsjahr 1944 ungültig', 'fehler', 'sonst'],
    ['EINSATZORT:80331', 'einsatzort', undefined],
  ])('Speichern scheitert mit „%s“ → %s, Fehlertext geht nicht mit', async (text, ergebnis, fehler_art) => {
    entwurf(VOLL);
    const onMesspunkt = vi.fn();
    const onSave = vi.fn(async () => { throw new Error(text); });
    render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} onMesspunkt={onMesspunkt} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    await waitFor(() => expect(meldungen(onMesspunkt, 'speichern_antwort')).toHaveLength(1));
    const antwort = meldungen(onMesspunkt, 'speichern_antwort')[0] as Record<string, unknown>;
    expect(antwort.ergebnis).toBe(ergebnis);
    expect(antwort.fehler_art).toBe(fehler_art);
    expect(JSON.stringify(antwort)).not.toMatch(/1944|80331/);
  });

  it('Speichern ohne Verbindung zu mamamia wird sichtbar', async () => {
    entwurf(VOLL);
    const onMesspunkt = vi.fn();
    render(<AngebotCard lead={lead} onMesspunkt={onMesspunkt} />);
    await bisZumEnde();
    await userEvent.click(screen.getByRole('button', { name: 'Bewerbungen erhalten' }));
    expect(meldungen(onMesspunkt, 'speichern_antwort')[0]).toMatchObject({ ergebnis: 'ohne_verbindung' });
  });
});
