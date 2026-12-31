/** Mehr als 25 Jahre Erfahrung liest kein Kunde (Martin, 31.12.2026: „nie … mehr als 25 Jahre“, „plausibel zum Alter“). */
export const JAHRE_HOECHSTENS = 25;

/** Was ein Kunde als Jahre Erfahrung sieht (Registry #233). Die Angabe ist Selbstauskunft und wird bei mamamia nicht geprüft:
 *  - passt sie nicht zum Alter (Beginn vor 18), ist sie falsch → 0, die Zeile entfällt; wir raten keine andere Zahl;
 *  - ohne brauchbares Alter ist mehr als 25 nicht prüfbar → ebenfalls 0;
 *  - sonst höchstens 25.
 *  Gleiche Regel in badge.ts, _shared/erfahrung.ts, mailBausteine.ts und mail-bausteine.ts; `glaubhafteJahre.test.ts` vergleicht sie. */
export function glaubhafteJahre(jahre: number | null | undefined, alter: number | null | undefined): number {
  const j = typeof jahre === "number" && Number.isFinite(jahre) ? jahre : 0;
  if (j <= 0) return 0;
  const a = typeof alter === "number" && alter >= 18 && alter < 100 ? alter : null;
  if (a === null ? j > JAHRE_HOECHSTENS : j > a - 18) return 0;
  return Math.min(j, JAHRE_HOECHSTENS);
}
