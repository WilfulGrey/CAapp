// Single source of truth für die Erfahrungsstufe einer Pflegekraft.
//
// Basis seit 12.08.2026: AUSSCHLIESSLICH die Zahl UNSERER Einsätze
// (`Caregiver.hp_total_jobs` — abgeschlossene Missionen über mamamia/HP).
// Damit rechnet das Portal dasselbe wie das SA-Portal, das am 03.08. auf
// dieselbe Basis umgestellt hat (mamamia-sadash `lib/caregiverBadge.js`,
// Schwellen 12 / 6 / 2 / 1). Vorher addierte das Portal `care_experience`
// (Jahre) dazu und rechnete gegen 18 / 10 / 4 / 1 — dieselbe Pflegekraft
// bekam in den beiden Systemen unterschiedliche Stufen.
//
// Warum Jahre raus sind: `care_experience` ist Selbstauskunft und sagt
// nichts darüber, wie oft jemand bei UNS gearbeitet hat. Ein Einsatz
// wog dadurch genauso viel wie ein behauptetes Berufsjahr.
//
// EVERYTHING badge-related funnels through here so the consumers can't
// drift apart:
//   1. nurseLevel()          (components/portal/shared.ts)      — UI badge
//   2. rankComparator()      (lib/mamamia/matchingsRanking.ts)  — Einsätze nur noch als drittes Kriterium nach Foto und
//      Jahren (Registry #166, 14.11.2026; vorher Stufe zuerst)
//   3. MIN_BADGE_SCORE — der „Bewährt+"-Trichter im Portal ist seit Registry #166 weg (Martin: „die besten mit Foto und
//      viele Jahre Erfahrung"); die Konstante bleibt für die Stufen-Tests
//   (4. bis Registry #164 das Erklär-Popup EXPERIENCE_LEVELS im Profilfenster; seit 14.11.2026 zeigt das Portal Kunden
//       keine Stufen mehr, Martin: „das versteht kein Mensch“)
// Ausserhalb dieses Repos zieht `detect-caregiver-events/index.ts`
// (`mapHpToBadge`) dieselben Schwellen — bei Änderungen mitziehen; die
// Edge Function wird separat deployt.

/** Tier index: 0 ohne Label · 1 Bekannt · 2 Bewährt · 3 Stammkraft · 4 Elite.
 *  Die Wörter selbst leben in `nurseLevel` (components/portal/shared.ts). */
export type BadgeTier = 0 | 1 | 2 | 3 | 4;

/** Parse Mamamia's `care_experience` (a numeric string like "5") into a
 *  non-negative integer year count. Empty/non-string/unparseable → 0.
 *  Zählt seit 12.08. NICHT mehr in die Stufe — die Jahre werden weiterhin
 *  auf der Karte als „N J. Erfahrung" angezeigt. */
export function parseExperienceYears(careExperience: string | null | undefined): number {
  return typeof careExperience === 'string'
    ? Math.max(0, parseInt(careExperience, 10) || 0)
    : 0;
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
  const tag = /^(\d{4})-(\d{2})-(\d{2})/.exec(geburtstag ?? '');
  const jahr = tag ? Number(tag[1]) : jahrgang ?? 0;
  const kommtNoch = !!tag && (heute.getMonth() + 1) * 100 + heute.getDate() < Number(tag[2]) * 100 + Number(tag[3]);
  const alter = heute.getFullYear() - jahr - (kommtNoch ? 1 : 0);
  return alter >= 18 && alter < 80 ? alter : 0;
}

/** Mehr als 25 Jahre Erfahrung liest kein Kunde (Martin, 31.12.2026: „nie … mehr als 25 Jahre“, „plausibel zum Alter“). */
export const JAHRE_HOECHSTENS = 25;

/** Was ein Kunde als Jahre Erfahrung sieht (Registry #233). Die Angabe ist Selbstauskunft und wird bei mamamia nicht geprüft:
 *  - passt sie nicht zum Alter (Beginn vor 18), ist sie falsch → 0, die Zeile entfällt; wir raten keine andere Zahl;
 *  - ohne brauchbares Alter ist mehr als 25 nicht prüfbar → ebenfalls 0;
 *  - sonst höchstens 25.
 *  Gleiche Regel in badge.ts, _shared/erfahrung.ts, mailBausteine.ts und mail-bausteine.ts; `glaubhafteJahre.test.ts` vergleicht sie. */
export function glaubhafteJahre(jahre: number | null | undefined, alter: number | null | undefined): number {
  const j = typeof jahre === 'number' && Number.isFinite(jahre) ? jahre : 0;
  if (j <= 0) return 0;
  const a = typeof alter === 'number' && alter >= 18 && alter < 100 ? alter : null;
  if (a === null ? j > JAHRE_HOECHSTENS : j > a - 18) return 0;
  return Math.min(j, JAHRE_HOECHSTENS);
}

/** Jahre Erfahrung, wie sie auf der Zeile stehen („N Jahre Erfahrung"): `care_experience` (in Deutschland, Text, auch
 *  „30+") PLUS `care_experience_outside_de` (außerhalb Deutschlands, Zahl) — wie das SA-Portal
 *  (mamamia-sadash `resources/js/lib/experience.js`, Michał 05.08.: beide Felder summieren). Trägt keins der beiden
 *  Felder einen Wert, zählen die Einsatztage `hp_total_days` / 365 (mindestens 1), sonst 0. „0" ist ein Wert und fällt
 *  NICHT auf die Tage zurück. Danach greift `glaubhafteJahre` mit dem Alter.
 *  Eine Quelle für die Anzeige (`mapCaregiverToNurse`) und die Reihenfolge (`rankComparator`, Registry #166). Die
 *  Angebotsmail rechnet dasselbe in `send-scheduled-emails/empfehlung.ts` `jahreVon` (Kopie, Edge Function). */
export function jahreErfahrung(
  cg: { care_experience?: string | null; care_experience_outside_de?: number | null; hp_total_days?: number | null },
  alter: number | null,
): number {
  const inDe = typeof cg.care_experience === 'string' && cg.care_experience.length > 0 ? cg.care_experience : null;
  const ausland = typeof cg.care_experience_outside_de === 'number' && Number.isFinite(cg.care_experience_outside_de)
    ? cg.care_experience_outside_de
    : null;
  if (inDe !== null || ausland !== null) {
    return glaubhafteJahre((inDe !== null ? parseInt(inDe, 10) || 0 : 0) + Math.max(0, ausland ?? 0), alter);
  }
  return cg.hp_total_days ? glaubhafteJahre(Math.max(1, Math.floor(cg.hp_total_days / 365)), alter) : 0;
}

/** Score = Anzahl abgeschlossener Einsätze über uns (Nurse-Shape). */
export function badgeScore(assignments: number | null | undefined): number {
  return assignments || 0;
}

/** Score straight from a raw Mamamia caregiver. */
export function caregiverBadgeScore(
  cg: { hp_total_jobs?: number | null },
): number {
  return cg.hp_total_jobs ?? 0;
}

/** Score → tier index. Single place that owns the thresholds.
 *  Identisch zu mamamia-sadash `caregiverBadge.js`. */
export function badgeTier(score: number): BadgeTier {
  if (score >= 12) return 4; // Elite      (SA-Portal: Platin — gleiches Wort)
  if (score >= 6) return 3;  // Stammkraft (SA-Portal: Gold — gleiches Wort)
  if (score >= 2) return 2;  // Bewährt    (SA-Portal: Silber)
  if (score >= 1) return 1;  // Bekannt    (SA-Portal: Bronze)
  return 0;                  // kein Label (SA-Portal: Starter)
}

/** Tier ≥ 2 = „Bewährt". Bis Registry #166 bevorzugte der Matching-Trichter diese Kräfte; heute ohne Verwender im Portal. */
export const MIN_BADGE_SCORE = 2;
