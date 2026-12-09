// Shared drafts and navigation for tests of the Pflegesituation form (AngebotCard, 4 pages, Registry #195).
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

type Klicker = { click: (element: Element) => Promise<void> };

export const SCHRITTE = 4;
// Same count without night care: "Nacht" is a section of the page "Pflegebedarf" (nachtOffen in pflegesituation.ts).
export const SCHRITTE_OHNE_NACHT = SCHRITTE;

// Every required answer for one person; no night care, so the page "Pflegebedarf" has no section "Nacht".
export const ENTWURF_EINE_PERSON = {
  _isDraft: true,
  anzahl: '1', geschlecht: 'Weiblich',
  mobilitaet: 'Rollatorfähig', heben: 'Nein', demenz: 'Nein', nacht: 'Nein',
  plz: '80331', ort: 'München',
  wohnungstyp: 'Einfamilienhaus', urbanisierung: 'Großstadt', unterbringung: 'Zimmer in den Räumlichkeiten',
  startDate: '2099-12-01',
  wunschGeschlecht: 'Weiblich', fuehrerschein: 'Nein',
};

// Every required answer for a couple; two persons always see all SCHRITTE steps.
export const ENTWURF_EHEPAAR = {
  ...ENTWURF_EINE_PERSON,
  anzahl: '2', p2_geschlecht: 'Männlich',
  p2_mobilitaet: 'Am Gehstock', p2_heben: 'Nein',
  p2_demenz: 'Nein', p2_nacht: 'Nein',
};

export const entwurfSpeichern = (token: string, daten: Record<string, unknown>) =>
  localStorage.setItem(`patient_${token}`, JSON.stringify(daten));

const schrittZeile = () =>
  Array.from(document.querySelectorAll('#pflegesituation-formular span'))
    .find(s => /^Schritt \d+ von \d+$/.test(s.textContent ?? ''));

/** Position and count from the form's step line ("Schritt 2 von 7"); throws while the form is not open. */
export function schrittStand(): { schritt: number; von: number } {
  const m = (schrittZeile()?.textContent ?? '').match(/^Schritt (\d+) von (\d+)$/);
  if (!m) throw new Error('Pflegesituation: keine Schrittzeile im Formular');
  return { schritt: Number(m[1]), von: Number(m[2]) };
}

/** Name of the step shown next to the step line ("Wohnen"). */
export const schrittName = (): string => schrittZeile()?.parentElement?.querySelector('b')?.textContent ?? '';

// One "Weiter →"; a click that does not advance exactly one step fails with the place it got stuck.
async function einenSchrittWeiter(user: Klicker) {
  const { schritt, von } = schrittStand();
  if (schritt >= von) throw new Error(`Pflegesituation: schon im letzten Schritt (${schritt} von ${von}, „${schrittName()}“)`);
  await user.click(screen.getByRole('button', { name: 'Weiter →' }));
  await waitFor(() => {
    const jetzt = schrittStand();
    if (jetzt.schritt !== schritt + 1) {
      throw new Error(`„Weiter“ blieb auf Schritt ${jetzt.schritt} von ${jetzt.von} („${schrittName()}“) stehen: offene Pflichtangabe?`);
    }
  });
}

/** Clicks "Weiter →" until the last step is shown; returns the number of steps this form has. */
export async function weiterBisZumLetztenSchritt(user: Klicker = userEvent, timeout = 5000): Promise<number> {
  await waitFor(() => { schrittStand(); }, { timeout });
  while (schrittStand().schritt < schrittStand().von) await einenSchrittWeiter(user);
  return schrittStand().von;
}

/** Clicks "Weiter →" until the step with this name (STEP_LABELS) is shown; returns its position (1-based). */
export async function weiterBisSchritt(name: string, user: Klicker = userEvent, timeout = 5000): Promise<number> {
  await waitFor(() => { schrittStand(); }, { timeout });
  while (schrittName() !== name) await einenSchrittWeiter(user);
  return schrittStand().schritt;
}
