// Breite Fenster (Registry #228, Kundenportal am Computer ohne Handyrahmen): `true`, sobald das Fenster mindestens `px` breit ist.
// Nur für Stellen, an denen ein Element den Platz wechselt oder entfällt (z. B. Marta neben dem Preis statt in der Liste); mit
// CSS allein stünde es doppelt im Dokument. Reine Abstände und Spalten laufen über `md:` und `min-[1200px]:`.
// Ohne `matchMedia` (Tests in jsdom) gilt die Handy-Anordnung.
import { useEffect, useState } from 'react';

/** Ab hier ist die Kopfleiste höher und die Pflegekräfte-Liste zweispaltig (Tailwind `md`). */
export const BREIT_AB = 768;
/** Ab hier steht links die Preiskarte mit Marta, rechts alles Übrige (Tailwind `min-[1200px]`). */
export const ZWEI_SPALTEN_AB = 1200;

const abfrage = (px: number) =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(`(min-width: ${px}px)`) : null;

export function useAbBreite(px: number): boolean {
  const [breit, setBreit] = useState(() => abfrage(px)?.matches ?? false);
  useEffect(() => {
    const liste = abfrage(px);
    if (!liste) return;
    const melden = () => setBreit(liste.matches);
    melden();
    // Safari vor 14 kennt hier kein addEventListener: dann bleibt die Anordnung vom Laden der Seite.
    liste.addEventListener?.('change', melden);
    return () => liste.removeEventListener?.('change', melden);
  }, [px]);
  return breit;
}
