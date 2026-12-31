/**
 * A/B-Test im Kundenportal (t3, Registry #232, #236): heutige gegen neue Fassung der Seite vor dem ersten Speichern
 * (EinstiegMinimal.tsx, neu: PassendeListe.tsx). Bis zum 31.12.2026 mittags stand hier ein Test, der nur einen Satz änderte.
 *
 * Zugeteilt wird auf dem Server (`project 3/lib/ab-portal.ts`), je Kunde fest. Ist AB_T3_AN aus, fragt das Portal
 * gar nicht nach und zeigt die heutige Fassung. Der Schalter muss zu AB_TESTS.t3 in `project 3/lib/ab-tests.ts` passen (Test
 * abTests.test.ts). `?t3=neu` oder `?t3=alt` zeigt eine Fassung gezielt, ohne Frage an den Server und ohne Zählung.
 */
import { useEffect, useState } from 'react';
import { KOSTENRECHNER_URL } from './leadEvents';

export const AB_T3_AN: boolean = true;
/** So lange stehen höchstens Platzhalter da. Danach kommt die heutige Fassung und springt nicht mehr um. */
export const WARTEN_MS = 2500;

/** `wartet`: Antwort steht noch aus, zu sehen sind Platzhalter. */
export type PortalFassung = 'alt' | 'neu' | 'wartet';

export function gezeigteFassung(search: string): 'alt' | 'neu' | null {
  const wert = new URLSearchParams(search).get('t3');
  return wert === 'alt' || wert === 'neu' ? wert : null;
}

export async function frageFassung(token: string): Promise<'alt' | 'neu'> {
  try {
    const r = await fetch(`${KOSTENRECHNER_URL}/api/ab-portal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(WARTEN_MS),
    });
    return r.ok && (await r.json())?.zeigt === 'neu' ? 'neu' : 'alt';
  } catch {
    return 'alt';
  }
}

export function usePortalFassung(token: string | null, an: boolean = AB_T3_AN): PortalFassung {
  const [fassung, setFassung] = useState<PortalFassung>(() => gezeigteFassung(window.location.search) ?? (an && token ? 'wartet' : 'alt'));
  useEffect(() => {
    if (fassung !== 'wartet' || !token) return;
    let da = true;
    void frageFassung(token).then((f) => { if (da) setFassung(f); });
    return () => { da = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- einmal je Seitenaufruf
  return fassung;
}
