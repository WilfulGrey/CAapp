/**
 * A/B-Test im Kundenportal (t3, Registry #232): Satz über den Pflegekräften, vor dem ersten Speichern.
 *
 * Zugeteilt wird auf dem Server (`project 3/lib/ab-portal.ts`), je Kunde fest. Solange AB_T3_AN aus ist, fragt das Portal
 * gar nicht nach und zeigt den alten Satz. Der Schalter muss zu AB_TESTS.t3 in `project 3/lib/ab-tests.ts` passen (Test
 * abTests.test.ts). `?t3=neu` oder `?t3=alt` zeigt eine Fassung gezielt, ohne Frage an den Server und ohne Zählung.
 */
import { useEffect, useState } from 'react';
import { KOSTENRECHNER_URL } from './leadEvents';

export const AB_T3_AN: boolean = false;
/** Neue Fassung, Wortlaut von Martin freigegeben am 31.12.2026. Die alte ist LISTE_ZEILE in EinstiegMinimal.tsx. */
export const LISTE_ZEILE_NEU = 'Diese Pflegekräfte passen zu Ihrer Anfrage. Damit sie sich bei Ihnen bewerben können, ergänzen Sie bitte noch Ihre Angaben.';
/** So lange bleibt der Platz des Satzes höchstens leer. Danach steht der alte Satz und springt nicht mehr um. */
export const WARTEN_MS = 2500;

/** `wartet`: Antwort steht noch aus, der Platz bleibt leer. */
export type SatzFassung = 'alt' | 'neu' | 'wartet';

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

export function useSatzFassung(token: string | null, an: boolean = AB_T3_AN): SatzFassung {
  const [fassung, setFassung] = useState<SatzFassung>(() => gezeigteFassung(window.location.search) ?? (an && token ? 'wartet' : 'alt'));
  useEffect(() => {
    if (fassung !== 'wartet' || !token) return;
    let da = true;
    void frageFassung(token).then((f) => { if (da) setFassung(f); });
    return () => { da = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- einmal je Seitenaufruf
  return fassung;
}
