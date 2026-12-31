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
