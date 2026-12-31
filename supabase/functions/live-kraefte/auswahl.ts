/* ─── Primundus LIVE: Auswahl der Pflegekräfte ────────────────────────────
 *
 * ZWECK: Die öffentliche Seite kostenrechner.primundus.de/live zeigt, welche
 * Pflegekräfte gerade frei sind (Martin, 09.12.2026: „die Pflegekräfte aus
 * den Monolithen holen, die jetzt auf der Hot-Liste sind, also Hot Flag
 * haben“). Quelle ist die mamamia-Liste mit `is_hot = true`.
 *
 * AKTUELL heißt: Die Verfügbarkeit (`update_availability_at`) ist höchstens
 * 14 Tage alt (Martin: „die gerade aktuell die Verfügbarkeit haben, die nicht
 * älter ist, ich sage mal 14 Tage“). Ältere Angaben erscheinen nicht.
 *
 * NUR WAS DER PREIS TRÄGT:
 *  - nur Betreuerinnen: Der Preis für Betreuer ist nicht entschieden, und der
 *    Aufschlag für Frauen wäre sonst öffentlich ablesbar (Umsetzungsplan,
 *    Freigabe 4).
 *  - nur die drei Deutsch-Stufen, die der Rechner kennt (level_1–3). Die
 *    unterste und die oberste Stufe kennt der Rechner nicht, ihr Preis stünde
 *    falsch da.
 *  - nur mit Foto (`avatar_retouched_promo`, sonst `avatar_retouched`, nie
 *    das rohe `avatar`) und mit Startdatum.
 *
 * DATENSCHUTZ: Öffentliche Seite. Nach außen gehen nur Vorname, Alter,
 * Deutsch-Stufe, Jahre Erfahrung, Startdatum, Führerschein ja/nein, Foto und
 * der Preis. Kein Nachname, kein Geburtsdatum, keine Kontaktdaten.
 *
 * Wörter und Rechnungen (Stufe, Jahre, Alter) sind Kopien der Portal-Logik
 * (src/lib/mamamia/mappers.ts, badge.ts), damit die Kraft hier genauso
 * beschrieben ist wie im Kundenportal.
 */
import { glaubhafteJahre } from "../_shared/erfahrung.ts";
import { fotoUrl, type RohKraft } from "../kraefte-vorschau/vorschau.ts";

export interface RohLiveKraft extends RohKraft {
  care_experience_outside_de?: number | null;
  hp_total_days?: number | null;
  /** Wann die Verfügbarkeit zuletzt eingetragen wurde (mamamia). */
  update_availability_at?: string | null;
}

export type Deutsch = "Grund" | "Mittel" | "Gut";
export type RechnerStufe = "grundlegend" | "kommunikativ" | "sehr-gut";

/** mamamia-Stufe → Wort im Portal und Antwort im Rechner (Schritt 6). */
export const STUFE: Record<string, { wort: Deutsch; rechner: RechnerStufe }> = {
  level_1: { wort: "Grund", rechner: "grundlegend" },
  level_2: { wort: "Mittel", rechner: "kommunikativ" },
  level_3: { wort: "Gut", rechner: "sehr-gut" },
};

export const AKTUELL_TAGE = 14;
/** Start spätestens in 60 Tagen — wie „gerade verfügbar“ in der Rechner-Vorschau
 *  (kraefte-vorschau, VERFUEGBAR_BIS_TAGE). Unter der Überschrift „Aktuell
 *  verfügbare Pflegekräfte“ stünde sonst eine Kraft mit Start in fünf Monaten
 *  (09.12.2026: 102 von 347 frisch gemeldeten starteten erst nach 60 Tagen). */
export const START_BIS_TAGE = 60;
const TAG_MS = 24 * 3600 * 1000;

export interface LiveKraft {
  /** Platz in der Liste (1, 2, …) — die mamamia-id bleibt auf dem Server. */
  nr: number;
  vorname: string;
  alter: number | null;
  deutsch: Deutsch;
  erfahrungJahre: number;
  fotoUrl: string;
  /** YYYY-MM-DD aus mamamia; die Seite zeigt frühestens den heutigen Tag. */
  verfuegbarAb: string;
  fuehrerschein: boolean;
  /** Monatspreis „ab“ für eine Person mit dieser Betreuerin, wie im Rechner. */
  preis: number;
}

/** Aufschläge aus `pricing_config` (Kostenrechner), nur die preisbildenden.
 *  Kein eingebauter Ersatzpreis: Ist die Tabelle nicht lesbar, zeigt die Seite
 *  einen Fehler statt eines vielleicht veralteten Preises (CLAUDE.md, Regel 1). */
export interface Preise {
  basis: number;
  weiblich: number;
  deutsch: Record<RechnerStufe, number>;
}

/** Liest die Zeilen von `pricing_config` (kategorie, antwort_key, aufschlag_euro). */
export function preiseAus(
  zeilen: Array<{ kategorie?: string; antwort_key?: string; aufschlag_euro?: number | string | null }>,
): Preise | null {
  const wert = (kat: string, key: string): number | null => {
    const z = zeilen.find((r) => r.kategorie === kat && r.antwort_key === key);
    const n = z ? Number(z.aufschlag_euro) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const basis = wert("basis", "grundpreis");
  const weiblich = wert("geschlecht", "weiblich");
  const g = wert("deutschkenntnisse", "grundlegend");
  const k = wert("deutschkenntnisse", "kommunikativ");
  const s = wert("deutschkenntnisse", "sehr-gut");
  if ([basis, weiblich, g, k, s].some((v) => v === null)) return null;
  return { basis: basis!, weiblich: weiblich!, deutsch: { grundlegend: g!, kommunikativ: k!, "sehr-gut": s! } };
}

/** Wie `jahreErfahrung` im Portal (src/lib/mamamia/badge.ts). */
export function jahreErfahrung(cg: RohLiveKraft, alter: number | null): number {
  const inDe = typeof cg.care_experience === "string" && cg.care_experience.length > 0 ? cg.care_experience : null;
  const ausland = typeof cg.care_experience_outside_de === "number" && Number.isFinite(cg.care_experience_outside_de)
    ? cg.care_experience_outside_de
    : null;
  if (inDe !== null || ausland !== null) {
    return glaubhafteJahre((inDe !== null ? parseInt(inDe, 10) || 0 : 0) + Math.max(0, ausland ?? 0), alter);
  }
  return cg.hp_total_days ? glaubhafteJahre(Math.max(1, Math.floor(cg.hp_total_days / 365)), alter) : 0;
}

/** Wie `computeAge` im Portal (src/lib/mamamia/mappers.ts); 0 → null. */
export function alter(cg: RohLiveKraft, nowYear: number): number | null {
  let a = 0;
  if (cg.birth_date) {
    const y = new Date(cg.birth_date).getFullYear();
    a = Number.isFinite(y) ? nowYear - y : 0;
  } else if (typeof cg.year_of_birth === "number" && cg.year_of_birth > 1900) {
    a = nowYear - cg.year_of_birth;
  }
  return a > 0 && a < 100 ? a : null;
}

export function vorname(cg: RohLiveKraft): string | null {
  const v = (cg.first_name ?? "").trim().split(/\s+/)[0] ?? "";
  return v.length >= 2 ? v : null;
}

/** Verfügbarkeit höchstens AKTUELL_TAGE alt (und nicht aus der Zukunft). */
export function aktuell(cg: RohLiveKraft, now: Date): boolean {
  if (!cg.update_availability_at) return false;
  const t = new Date(cg.update_availability_at).getTime();
  if (!Number.isFinite(t)) return false;
  return t >= now.getTime() - AKTUELL_TAGE * TAG_MS && t <= now.getTime() + TAG_MS;
}

function datum(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

export function preisFuer(stufe: RechnerStufe, p: Preise): number {
  return p.basis + p.weiblich + p.deutsch[stufe];
}

/** Gehört die Kraft auf die Seite? (Preis spielt hier keine Rolle.) */
export function passt(cg: RohLiveKraft, now: Date): boolean {
  return !cg.caregiver_status?.is_blocked &&
    cg.gender === "female" &&
    !!STUFE[(cg.germany_skill ?? "").trim()] &&
    !!fotoUrl(cg) &&
    !!vorname(cg) &&
    startBald(cg, now) &&
    aktuell(cg, now);
}

/** Startdatum vorhanden und spätestens in START_BIS_TAGE Tagen. */
export function startBald(cg: RohLiveKraft, now: Date): boolean {
  const ab = datum(cg.available_from);
  return !!ab && new Date(ab).getTime() <= now.getTime() + START_BIS_TAGE * TAG_MS;
}

export function waehleLive(alle: RohLiveKraft[], preise: Preise, now: Date = new Date()): LiveKraft[] {
  const gesehen = new Set<number>();
  const liste: Array<LiveKraft & { id: number; einsaetze: number }> = [];
  for (const cg of alle) {
    if (gesehen.has(cg.id)) continue;
    gesehen.add(cg.id);
    if (!passt(cg, now)) continue;
    const stufe = STUFE[(cg.germany_skill ?? "").trim()];
    const foto = fotoUrl(cg)!;
    const name = vorname(cg)!;
    const ab = datum(cg.available_from)!;
    liste.push({
      nr: 0,
      id: cg.id,
      vorname: name,
      alter: alter(cg, now.getFullYear()),
      deutsch: stufe.wort,
      erfahrungJahre: jahreErfahrung(cg, alter(cg, now.getFullYear())),
      fotoUrl: foto,
      verfuegbarAb: ab,
      fuehrerschein: (cg.driving_license ?? "").toLowerCase().startsWith("yes"),
      preis: preisFuer(stufe.rechner, preise),
      einsaetze: cg.hp_total_jobs ?? 0,
    });
  }
  // Wie im Portal seit 14.11. (Martin: „die besten mit Foto und viele Jahre
  // Erfahrung“): Jahre, dann Einsätze über uns, dann der frühere Start.
  liste.sort((a, b) =>
    b.erfahrungJahre - a.erfahrungJahre ||
    b.einsaetze - a.einsaetze ||
    a.verfuegbarAb.localeCompare(b.verfuegbarAb) ||
    a.id - b.id
  );
  return liste.map(({ einsaetze: _e, id: _id, ...k }, i) => ({ ...k, nr: i + 1 }));
}

/** Nur Zählwerte, keine Personendaten — zum Prüfen, warum wer fehlt. */
export function zaehle(alle: RohLiveKraft[], now: Date = new Date()) {
  const stufen: Record<string, number> = {};
  for (const cg of alle) {
    const s = cg.germany_skill ?? "leer";
    stufen[s] = (stufen[s] ?? 0) + 1;
  }
  return {
    hot: alle.length,
    gesperrt: alle.filter((k) => k.caregiver_status?.is_blocked).length,
    maennlich: alle.filter((k) => k.gender !== "female").length,
    ohneFoto: alle.filter((k) => !fotoUrl(k)).length,
    ohneStartdatum: alle.filter((k) => !datum(k.available_from)).length,
    verfuegbarkeitAelter14Tage: alle.filter((k) => !aktuell(k, now)).length,
    stufen,
    gezeigt: new Set(alle.filter((k) => passt(k, now)).map((k) => k.id)).size,
    startSpaeterAls60Tage: alle.filter((k) => !!datum(k.available_from) && !startBald(k, now)).length,
  };
}

