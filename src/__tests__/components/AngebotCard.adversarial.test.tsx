import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Lead } from '../../lib/supabase';
import { ENTWURF_EINE_PERSON, weiterBisSchritt, weiterBisZumLetztenSchritt } from '../helpers/pflegesituation';

vi.mock('../../lib/leadEvents', () => ({ reportLeadEvent: vi.fn() }));
vi.mock('../../lib/mamamia/client', () => ({ callMamamia: vi.fn(async () => ({ LocationsWithPagination: { data: [] } })) }));

import { AngebotCard } from '../../components/portal/AngebotCard';

// Registry #196 edge cases: pick() and the draft against the advisor's state in Mamamia.

const TOKEN = 'angebot-adversarial';
const VOLL = { ...ENTWURF_EINE_PERSON, phone: '0170 1234567' };
const KUNDE_HAT = Object.keys(VOLL).filter(k => !k.startsWith('_'));
// An active customer gets „Änderungen speichern“ instead of „Bewerbungen erhalten“.
const ABSENDEN = /^(Bewerbungen erhalten|Änderungen speichern)$/;
const entwurf = (daten: Record<string, unknown>) => localStorage.setItem(`patient_${TOKEN}`, JSON.stringify(daten));

async function absenden(props: Record<string, unknown>) {
  const onSave = vi.fn(async () => {});
  render(<AngebotCard lead={{ token: TOKEN, telefon: '0170 1234567' } as unknown as Lead} mamamiaEnabled onSaveToMamamia={onSave} {...props} />);
  await weiterBisZumLetztenSchritt();
  await userEvent.click(screen.getByRole('button', { name: ABSENDEN }));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  return (onSave.mock.calls[0] as unknown[])[0] as Record<string, string>;
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn();
});
beforeEach(() => localStorage.clear());

describe('eine Antwort, die der Bogen selbst geleert hat, bleibt nach dem Neuladen leer', () => {
  it('heben: Kunde wählt „Vollständig mobil“ (heben wird geleert), lädt neu — das „Ja“ aus mamamia kommt nicht zurück', async () => {
    entwurf({ ...VOLL, mobilitaet: 'Vollständig mobil', heben: '', _geaendert: [...KUNDE_HAT, 'mobilitaet', 'heben'] });
    const mm = { id: 7, status: 'active', patients: [{ id: 501, mobility_id: 3, lift_id: 1 }] };
    const form = await absenden({ mmCustomer: mm });
    expect(form.mobilitaet).toBe('Vollständig mobil');
    expect(form.heben).toBe('Nein');
  });

  it('transfer: Kunde stellt heben auf „Nein“ (transfer wird geleert), lädt neu — die alte Antwort aus dem letzten Bogen kommt nicht zurück', async () => {
    entwurf({ ...VOLL, heben: 'Nein', transfer: '', _geaendert: [...KUNDE_HAT, 'transfer'] });
    const lead = { token: TOKEN, telefon: '0170 1234567', patient_form: { heben: 'Ja', transfer: 'Muss vollständig gehoben werden' } };
    const mm = { id: 7, status: 'active', patients: [{ id: 501, mobility_id: 3, lift_id: 2 }] };
    const form = await absenden({ lead, mmCustomer: mm });
    expect(form.heben).toBe('Nein');
    expect(form.transfer ?? '').toBe('');
  });
});

describe('mamamia kommt erst nach dem ersten Klick an', () => {
  it('Antworten der Beraterin ersetzen trotzdem die ältere Kopie im Browser', async () => {
    entwurf({ ...VOLL, demenz: 'Nein', aufgaben: 'Alt', _geaendert: KUNDE_HAT.filter(k => k !== 'demenz') });
    const mm = {
      id: 7, status: 'active',
      patients: [{ id: 501, mobility_id: 3, lift_id: 2, dementia: 'yes', dementia_description: 'Demenzdiagnose: mittelgradig.' }],
      customer_caregiver_wish: { tasks: 'Kochen, Wäsche' },
    };
    const lead = { token: TOKEN, telefon: '0170 1234567' } as unknown as Lead;
    const onSave = vi.fn(async () => {});
    const { rerender } = render(<AngebotCard lead={lead} mamamiaEnabled onSaveToMamamia={onSave} />);
    await weiterBisSchritt('Zur Person');
    await userEvent.click(screen.getByRole('button', { name: '3' }));
    rerender(<AngebotCard lead={lead} mmCustomer={mm as never} mamamiaEnabled onSaveToMamamia={onSave} />);
    await weiterBisZumLetztenSchritt();
    await userEvent.click(screen.getByRole('button', { name: ABSENDEN }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const form = (onSave.mock.calls[0] as unknown[])[0] as Record<string, string>;
    expect(form.pflegegrad).toBe('Pflegegrad 3');
    expect({ aufgaben: form.aufgaben, demenz: form.demenz }).toEqual({ aufgaben: 'Kochen, Wäsche', demenz: 'Mittelgradig' });
  });
});

describe('Kontrolle: ohne frühen Klick', () => {
  it('mamamia vor dem ersten Klick: Antworten der Beraterin gehen mit', async () => {
    entwurf({ ...VOLL, demenz: 'Nein', aufgaben: 'Alt', _geaendert: KUNDE_HAT.filter(k => k !== 'demenz') });
    const mm = {
      id: 7, status: 'active',
      patients: [{ id: 501, mobility_id: 3, lift_id: 2, dementia: 'yes', dementia_description: 'Demenzdiagnose: mittelgradig.' }],
      customer_caregiver_wish: { tasks: 'Kochen, Wäsche' },
    };
    const form = await absenden({ mmCustomer: mm });
    expect(form).toMatchObject({ aufgaben: 'Kochen, Wäsche', demenz: 'Mittelgradig' });
  });
});
