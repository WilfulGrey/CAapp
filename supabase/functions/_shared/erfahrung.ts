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

/** Alter, wie ein Kunde es sieht (Registry #235); 0 = nichts zeigen.
 *  Mit Geburtstag taggenau: Bis Registry #235 zählte nur das Jahr, am 1. Januar wurden alle über Nacht ein Jahr älter.
 *  Ist nur der Jahrgang bekannt, bleibt Jahr minus Jahrgang. Unter 18 und ab 80 stimmt die Angabe nicht (mamamia hat Vorgaben wie 2024): 0.
 *  Gleiche Regel in badge.ts, _shared/erfahrung.ts und send-scheduled-emails/alter.ts; `computeAge.test.ts` vergleicht sie. */
export function computeAge(
  geburtstag: string | null | undefined,
  jahrgang: number | null | undefined,
  heute: Date,
): number {
  const tag = /^(\d{4})-(\d{2})-(\d{2})/.exec(geburtstag ?? "");
  const jahr = tag ? Number(tag[1]) : jahrgang ?? 0;
  const kommtNoch = !!tag && (heute.getMonth() + 1) * 100 + heute.getDate() < Number(tag[2]) * 100 + Number(tag[3]);
  const alter = heute.getFullYear() - jahr - (kommtNoch ? 1 : 0);
  return alter >= 18 && alter < 80 ? alter : 0;
}
