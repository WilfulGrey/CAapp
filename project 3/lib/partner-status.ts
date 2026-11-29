/* Stand je Partner-Anfrage (Registry #176) — pure Ableitung aus den echten Werten im Code.
 *
 * Quellen (Fundstellen in docs/partnerprogramm.md §„Status“):
 *  - lead_jobs.status: 'geplant' | 'gebucht' | 'abgeschlossen' | 'storniert' (CHECK in
 *    20260612120000_create_lead_jobs_multi_job_support.sql). Der Sync (leadJobsSync.ts
 *    deriveLeadJobStatus) schreibt 'storniert' heute nie: abgesagte Jobs bleiben stehen.
 *  - lead_jobs.pflegekraft: Name der gebuchten Kraft, sonst null. Ein 'abgeschlossen' OHNE
 *    Pflegekraft ist eine Suche, deren Zeitraum abgelaufen ist, keine Betreuung.
 *  - lead_application_acceptances.accepted_at: „Kunde gebucht“ (so auch der Google-Upload), der
 *    Zeitpunkt der Unterschrift im Portal.
 *  - lead_events `application_accepted_internal`: Annahme im Portal ODER Buchung im SA-Portal
 *    (Annahme-Detektor in detect-caregiver-events, alle 15 Min., Anker final_confirmation.created_at);
 *    created_at = Zeitpunkt der Meldung, nie vor der Buchung.
 *  - PROFIL_EREIGNISSE aus lib/wachstum.ts: Profil fertig ⇒ „In Beratung“.
 *
 * NICHT als Buchungsdatum: lead_jobs.created_at. Die Spiegelzeile entsteht schon beim ersten Sync
 * als 'geplant' (Beginn der Suche), das Upsert ändert created_at nie. Kennt CAapp eine Buchung nur
 * aus lead_jobs, ist das Datum unbekannt: `buchungsdatumFehlt`, das Team trägt es aus mamamia ein
 * (Święta zasada 1: lieber „unbekannt“ als ein falsches Datum, an dem die 90-Tage-Frist hängt).
 *  - Team im Admin: gebucht_manuell_am / vier_wochen_manuell_am (Buchungen direkt in mamamia/HP
 *    kennt CAapp nicht), Ausschluss mit Grund, Prämie freigegeben / ausgezahlt.
 *
 * An den Partner gehen nur Tag, Kennung und Stufe — nie Namen, Orte oder Pflegeangaben.
 */
import { BETREUUNG_TAGE, FRIST_BUCHUNG_TAGE, ZWISCHENSTUFEN_ZEIGEN, berlinTag } from './partner-programm';
import { STUFEN_TEXTE } from './partner-texte';
import { PROFIL_EREIGNISSE } from './wachstum';

export type AusschlussGrund = 'schon_bekannt' | 'bestandskunde' | 'selbst' | 'team' | 'test';
export type KeinePraemieGrund = AusschlussGrund | 'nicht_gebucht' | 'vor_28_tagen_beendet';

export type InterneStufe =
  | 'eingegangen'
  | 'in_beratung'
  | 'gebucht'
  | 'vier_wochen'
  | 'praemie_faellig'
  | 'ausgezahlt'
  | 'keine_praemie';

export interface ZuordnungFuerStatus {
  /** Probe-Anfrage aus „Link testen“ (kein Lead, zählt nie) */
  test?: boolean;
  angefragt_am: string;
  praemie_moeglich: boolean;
  ausschluss_grund: AusschlussGrund | null;
  gebucht_manuell_am: string | null;
  vier_wochen_manuell_am: string | null;
}

export interface JobSignal {
  status: string;
  anreise: string | null;
  abreise: string | null;
  pflegekraft: string | null;
}

export interface StatusSignale {
  jobs: JobSignal[];
  /** accepted_at aller Zeilen in lead_application_acceptances (Leads der Familie) */
  annahmen: string[];
  /** created_at der lead_events `application_accepted_internal` (Leads der Familie) */
  buchungsMeldungen: string[];
  /** event_type der lead_events dieses Leads */
  ereignisse: string[];
  payout: { status: 'freigegeben' | 'ausgezahlt' | 'storniert'; betrag_cent: number } | null;
}

export interface StatusErgebnis {
  stufe: InterneStufe;
  grund: KeinePraemieGrund | null;
  /** Betreute Tage bis gestern (Vereinigung der gebuchten Zeiträume) */
  betreuteTage: number;
  /** YYYY-MM-DD, frühester echter Buchungszeitpunkt oder null */
  gebuchtAm: string | null;
  /** Gebucht laut lead_jobs, aber ohne echten Zeitpunkt: das Team trägt das Vertragsdatum ein */
  buchungsdatumFehlt: boolean;
  /** Die 90-Tage-Frist ab der Anfrage ist vorbei (heute > Anfrage + 90 Tage) */
  fristVorbei: boolean;
  /** Probe-Anfrage */
  test: boolean;
  /** Woher das Buchungssignal kam (nur Admin) */
  quellen: string[];
}

// ─── Tage ──────────────────────────────────────────────────────────────────

const TAG_MS = 24 * 3600 * 1000;

function tagNummer(ymd: string): number {
  const [j, m, t] = ymd.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(j, m - 1, t) / TAG_MS);
}

export function tagPlus(ymd: string, tage: number): string {
  return new Date((tagNummer(ymd) + tage) * TAG_MS).toISOString().slice(0, 10);
}

function zaehltAlsBetreuung(j: JobSignal): boolean {
  return j.status === 'gebucht' || (j.status === 'abgeschlossen' && !!j.pflegekraft);
}

/** Vereinigung der Zeiträume [anreise, min(abreise, heute)) aller gebuchten Jobs. Überschneidungen
 *  (Wechsel der Pflegekraft) zählen einmal, Pausen werden zusammengezählt (Bedingungen 9.2). */
export function betreuteTage(jobs: JobSignal[], heute: string): number {
  const ende = tagNummer(heute);
  const spannen = jobs
    .filter((j) => zaehltAlsBetreuung(j) && j.anreise)
    .map((j) => [tagNummer(j.anreise as string), Math.min(j.abreise ? tagNummer(j.abreise) : ende, ende)] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let summe = 0;
  let offenVon = -Infinity;
  let offenBis = -Infinity;
  for (const [a, b] of spannen) {
    if (a > offenBis) {
      if (offenBis > offenVon) summe += offenBis - offenVon;
      offenVon = a;
      offenBis = b;
    } else if (b > offenBis) {
      offenBis = b;
    }
  }
  if (offenBis > offenVon) summe += offenBis - offenVon;
  return summe;
}

/** Ist noch eine Betreuung offen oder geplant? (Folge-Job hebt „beendet“ auf.) */
function offenerJob(jobs: JobSignal[], heute: string): boolean {
  return jobs.some((j) => {
    if (j.status === 'geplant') return true;
    if (j.status !== 'gebucht') return false;
    return !j.abreise || j.abreise.slice(0, 10) > heute;
  });
}

function fruehester(werte: Array<string | null | undefined>): string | null {
  const tage = werte.filter((w): w is string => !!w).map((w) => (/^\d{4}-\d{2}-\d{2}$/.test(w) ? w : berlinTag(w)));
  return tage.length ? tage.sort()[0] : null;
}

// ─── Stufe ─────────────────────────────────────────────────────────────────

/** Vorrang von oben nach unten (docs/partnerprogramm.md §„Ableitung“). `heute` = YYYY-MM-DD (Berlin). */
export function partnerStufe(z: ZuordnungFuerStatus, s: StatusSignale, heute: string): StatusErgebnis {
  const frist = tagPlus(berlinTag(z.angefragt_am), FRIST_BUCHUNG_TAGE);
  const fristVorbei = heute > frist;
  if (z.test) {
    return { stufe: 'eingegangen', grund: null, betreuteTage: 0, gebuchtAm: null, buchungsdatumFehlt: false, fristVorbei, test: true, quellen: [] };
  }
  const tage = betreuteTage(s.jobs, heute);
  const gebuchteJobs = s.jobs.filter(zaehltAlsBetreuung);
  const quellen: string[] = [];
  if (s.annahmen.length) quellen.push('annahme');
  if (s.buchungsMeldungen.length) quellen.push('meldung');
  if (gebuchteJobs.length) quellen.push('lead_jobs');
  if (z.gebucht_manuell_am) quellen.push('team');
  // Nur echte Zeitpunkte (Unterschrift, Meldung der Annahme, Datum des Teams) — nie lead_jobs.created_at.
  const gebuchtAm = fruehester([...s.annahmen, ...s.buchungsMeldungen, z.gebucht_manuell_am]);
  const buchungsdatumFehlt = !gebuchtAm && gebuchteJobs.length > 0;
  const basis = { betreuteTage: tage, gebuchtAm, buchungsdatumFehlt, fristVorbei, test: false, quellen };

  if (s.payout?.status === 'ausgezahlt') return { stufe: 'ausgezahlt', grund: null, ...basis };
  // Ein Grund des Teams (oder der Neu-Prüfung) schlägt alles außer einer schon erfolgten Auszahlung.
  if (!z.praemie_moeglich) return { stufe: 'keine_praemie', grund: z.ausschluss_grund ?? 'team', ...basis };
  if (s.payout?.status === 'freigegeben') return { stufe: 'praemie_faellig', grund: null, ...basis };

  if (gebuchtAm) {
    if (gebuchtAm > frist) return { stufe: 'keine_praemie', grund: 'nicht_gebucht', ...basis };
    if (tage >= BETREUUNG_TAGE || z.vier_wochen_manuell_am) return { stufe: 'vier_wochen', grund: null, ...basis };
    if (gebuchteJobs.length > 0 && !offenerJob(s.jobs, heute)) {
      return { stufe: 'keine_praemie', grund: 'vor_28_tagen_beendet', ...basis };
    }
    return { stufe: 'gebucht', grund: null, ...basis };
  }
  if (buchungsdatumFehlt) {
    // Ohne Datum lässt sich die 90-Tage-Frist nicht prüfen: nie „4 Wochen“ (keine Freigabe), nie
    // „nicht gebucht“. Ausnahme: alles beendet vor dem 28. Tag — dann gibt es keine Prämie, egal wann.
    if (tage < BETREUUNG_TAGE && !offenerJob(s.jobs, heute)) return { stufe: 'keine_praemie', grund: 'vor_28_tagen_beendet', ...basis };
    return { stufe: 'gebucht', grund: null, ...basis };
  }
  if (fristVorbei) return { stufe: 'keine_praemie', grund: 'nicht_gebucht', ...basis };
  if (s.ereignisse.some((e) => PROFIL_EREIGNISSE.includes(e))) return { stufe: 'in_beratung', grund: null, ...basis };
  return { stufe: 'eingegangen', grund: null, ...basis };
}

// ─── Was der Partner sieht ─────────────────────────────────────────────────

export type PartnerSichtKey = 'eingegangen' | 'in_beratung' | 'gebucht' | 'praemie_faellig' | 'ausgezahlt' | 'keine_praemie' | 'test';

export interface PartnerSicht {
  key: PartnerSichtKey;
  text: string;
}

/** Bestandskunde und frühere Anfrage bekommen DENSELBEN Satz: sonst verriete der Grund, dass
 *  jemand schon betreut wurde. `vier_wochen` bleibt „Gebucht“, bis das Team freigibt.
 *
 *  Ohne Zwischenstufen (Standard, A6) sieht der Partner nur Eingegangen, Prämie fällig, Ausgezahlt.
 *  „Keine Prämie“ erscheint erst nach Ablauf der 90-Tage-Frist (Ausnahme: Selbstempfehlung), sonst
 *  könnte ein Partner mit einer fremden Adresse sofort abfragen, ob sie Primundus bekannt ist, oder
 *  am Zeitpunkt ablesen, dass eine Betreuung früh endete. „Nicht gebucht“ und „vor dem 28. Tag
 *  beendet“ bekommen dann denselben Satz. */
export function partnerSicht(
  e: Pick<StatusErgebnis, 'stufe' | 'grund'> & Partial<Pick<StatusErgebnis, 'fristVorbei' | 'test'>>,
  zwischenstufen = ZWISCHENSTUFEN_ZEIGEN,
): PartnerSicht {
  if (e.test) return { key: 'test', text: STUFEN_TEXTE.test };
  const eingegangen: PartnerSicht = { key: 'eingegangen', text: STUFEN_TEXTE.eingegangen };
  switch (e.stufe) {
    case 'ausgezahlt':
      return { key: 'ausgezahlt', text: STUFEN_TEXTE.ausgezahlt };
    case 'praemie_faellig':
      return { key: 'praemie_faellig', text: STUFEN_TEXTE.praemie_faellig };
    case 'keine_praemie': {
      const g = e.grund;
      if (g === 'selbst') return { key: 'keine_praemie', text: STUFEN_TEXTE.keine_praemie_bedingungen };
      if (!zwischenstufen && !e.fristVorbei) return eingegangen;
      if (g === 'schon_bekannt' || g === 'bestandskunde') return { key: 'keine_praemie', text: STUFEN_TEXTE.keine_praemie_bekannt };
      if (g === 'team' || g === 'test') return { key: 'keine_praemie', text: STUFEN_TEXTE.keine_praemie_bedingungen };
      if (!zwischenstufen) return { key: 'keine_praemie', text: STUFEN_TEXTE.keine_praemie_neutral };
      if (g === 'nicht_gebucht') return { key: 'keine_praemie', text: STUFEN_TEXTE.keine_praemie_nicht_gebucht };
      if (g === 'vor_28_tagen_beendet') return { key: 'keine_praemie', text: STUFEN_TEXTE.keine_praemie_beendet };
      return { key: 'keine_praemie', text: STUFEN_TEXTE.keine_praemie };
    }
    case 'gebucht':
    case 'vier_wochen':
      return zwischenstufen ? { key: 'gebucht', text: STUFEN_TEXTE.gebucht } : eingegangen;
    case 'in_beratung':
      return zwischenstufen ? { key: 'in_beratung', text: STUFEN_TEXTE.in_beratung } : eingegangen;
    default:
      return eingegangen;
  }
}

// ─── Zähler ────────────────────────────────────────────────────────────────

export interface PartnerZaehler {
  klicks: number;
  testKlicks: number;
  /** ohne Probe-Anfragen */
  anfragen: number;
  testAnfragen: number;
  /** null, wenn Zwischenstufen nicht gezeigt werden (A6) */
  gebucht: number | null;
  faellig: { anzahl: number; cent: number };
  ausgezahlt: { anzahl: number; cent: number };
}

const GEBUCHT_ODER_WEITER: InterneStufe[] = ['gebucht', 'vier_wochen', 'praemie_faellig', 'ausgezahlt'];

export function partnerZaehler(
  klicks: { klicks: number; testKlicks: number },
  alle: { stufe: InterneStufe; payout: StatusSignale['payout']; test?: boolean }[],
  zwischenstufen = ZWISCHENSTUFEN_ZEIGEN,
): PartnerZaehler {
  const zeilen = alle.filter((z) => !z.test);
  const faellig = zeilen.filter((z) => z.stufe === 'praemie_faellig');
  const ausgezahlt = zeilen.filter((z) => z.stufe === 'ausgezahlt');
  return {
    klicks: klicks.klicks,
    testKlicks: klicks.testKlicks,
    anfragen: zeilen.length,
    testAnfragen: alle.length - zeilen.length,
    gebucht: zwischenstufen ? zeilen.filter((z) => GEBUCHT_ODER_WEITER.includes(z.stufe)).length : null,
    faellig: { anzahl: faellig.length, cent: faellig.reduce((s, z) => s + (z.payout?.betrag_cent ?? 0), 0) },
    ausgezahlt: { anzahl: ausgezahlt.length, cent: ausgezahlt.reduce((s, z) => s + (z.payout?.betrag_cent ?? 0), 0) },
  };
}

// ─── Admin: Freigabe ───────────────────────────────────────────────────────

/** „Prämie freigeben“ nur bei interner Stufe vier_wochen (also mit echtem Buchungsdatum in der
 *  Frist), praemie_moeglich, keine Probe-Anfrage und ohne aktive Prämie. */
export function praemieFreigebbar(
  e: Pick<StatusErgebnis, 'stufe'> & Partial<Pick<StatusErgebnis, 'test'>>,
  z: Pick<ZuordnungFuerStatus, 'praemie_moeglich' | 'test'>,
  payout: StatusSignale['payout'],
): boolean {
  if (e.test || z.test) return false;
  return e.stufe === 'vier_wochen' && z.praemie_moeglich && (!payout || payout.status === 'storniert');
}

