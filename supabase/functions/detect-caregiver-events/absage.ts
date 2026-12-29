// Absage-Mail (Registry #221): reine Logik — keine I/O. Entscheidet aus den
// Jobs des Kunden in mamamia, ob eine Pflegekraft, die der Kunde fest gebucht
// hatte, vor der Anreise abgesprungen ist und ob schon neu gesucht wird.
//
// Quelle ist JobOffer.reject_confirmations: `reject_type` sagt, WER geklickt
// hat (caregiverAgency / serviceAgency), `reject_category`, auf wessen Seite
// der Grund liegt. Die Kategorie setzt mamamia Sekunden bis Minuten nach der
// Absage aus dem Freitext (family / caregiver / vitanas / unknown); bis dahin
// ist sie null. Der Freitext selbst wird hier nie gelesen.

import { berlinJetzt } from "./anreise.ts";

export interface AbsageConfirmation {
  id?: number | null;
  rejected_at?: string | null;
  reject_type?: string | null;
  reject_category?: string | null;
  arrival_date?: string | null;
  caregiver_id?: number | null;
}

export interface AbsageJob {
  id?: number | null;
  status?: string | null;
  visibility?: string | null;
  final_confirmation?: { id?: number | null; created_at?: string | null; caregiver_id?: number | null } | null;
  reject_confirmations?: AbsageConfirmation[] | null;
}

/** Eine Buchung, die der Kunde kennt (lead_events application_accepted_internal). */
export interface Buchung {
  mamamia_job_offer_id: number;
  caregiver_id: number;
  caregiver_name: string | null;
  created_at: string;
}

export interface AbsageDaten {
  confirmation_id: number;
  mamamia_job_offer_id: number;
  caregiver_id: number;
  caregiver_name: string | null;
  /** true = der Grund liegt bei der Pflegekraft; false = neutraler Wortlaut. */
  pflegekraft_hat_abgesagt: boolean;
  abgesagt_am: string;
  /** Geplanter Anreisetag der stornierten Buchung (YYYY-MM-DD). */
  anreise: string;
  /** Wer storniert hat; null = mamamia nennt es nicht. */
  storniert_von: "agentur" | "sa_portal" | null;
  /** Im SA-Portal storniert und noch ohne klaren Grund: vielleicht wollte der Kunde nicht mehr. */
  grund_offen: boolean;
  suche_offen: boolean;
  /** Frühester Zeitpunkt der Kundenmail (vor der Nachtruhe-Regel). */
  kunde_ab: string;
}

/** Danach passt „wir suchen bereits" nicht mehr: Die eingeplante Kundenmail muss weg. */
export type AbsageErledigt = "wieder_gebucht" | "ersatz_gebucht" | "kunde_hat_abgesagt";

/** Stand der Kundenmail. Das Team erfährt die Absage immer sofort. */
export type AbsageKunde =
  | { jetzt: true }
  | { warten: "frist" | "grund_offen" | "keine_offene_suche"; abMs: number };

export type AbsageErgebnis =
  | { daten: AbsageDaten; kunde: AbsageKunde }
  | { grund: AbsageErledigt; confirmation_id: number }
  | { grund: "kein_job" | "keine_absage" | "alt" | "nach_anreise" | "format" };

const MIN = 60_000;
/** Spätestens dann bekommt der Kunde die Info-Mail (Martin, 29.12.2026). Kommt vorher eine Bewerbung oder ein Interesse,
 *  schickt die Bridge sie direkt davor (`absageZuerst`), auch solange hier noch gewartet wird. */
export const ABSAGE_KUNDE_MS = 30 * MIN;
/** Danach hat das Team den Kunden längst gesprochen; schützt auch vor Altfällen beim Einschalten. */
export const ABSAGE_FENSTER_MS = 48 * 60 * MIN;

/** Der Job wird gerade wieder angeboten (nur dann stimmt „Wir suchen bereits"). */
function wirdGesucht(j: AbsageJob): boolean {
  return j.status === "search" && !j.final_confirmation?.id &&
    (j.visibility === "public" || j.visibility === "public_limited");
}

export function absageAusJobs(
  jobs: AbsageJob[],
  b: Buchung,
  jetzt: Date,
  zeit: (raw: string | null | undefined) => number | null,
): AbsageErgebnis {
  const job = jobs.find((j) => j.id === b.mamamia_job_offer_id);
  if (!job) return { grund: "kein_job" };

  const gebuchtMs = zeit(b.created_at);
  if (gebuchtMs === null) return { grund: "format" };
  const absagen = (job.reject_confirmations ?? [])
    .filter((c) => c.caregiver_id === b.caregiver_id && c.id != null)
    .map((c) => ({ c, ms: zeit(c.rejected_at) }))
    .filter((x): x is { c: AbsageConfirmation; ms: number } => x.ms !== null && x.ms > gebuchtMs)
    .sort((x, y) => y.ms - x.ms);
  if (absagen.length === 0) return { grund: "keine_absage" };
  const { c, ms } = absagen[0];
  const confirmation_id = c.id as number;

  // Dieselbe Kraft steht wieder fest (auch an einem neu angelegten Job), oder es gibt schon Ersatz.
  for (const j of jobs) {
    const fc = j.final_confirmation;
    if (!fc?.id) continue;
    if (fc.caregiver_id === b.caregiver_id && (zeit(fc.created_at) ?? 0) > ms) return { grund: "wieder_gebucht", confirmation_id };
    if (j.id === job.id || (zeit(fc.created_at) ?? 0) > ms) return { grund: "ersatz_gebucht", confirmation_id };
  }

  const alter = jetzt.getTime() - ms;
  if (alter > ABSAGE_FENSTER_MS) return { grund: "alt" };

  const anreise = (c.arrival_date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anreise)) return { grund: "format" };
  if (anreise < berlinJetzt(new Date(ms)).datum) return { grund: "nach_anreise" };

  if (c.reject_category === "family") return { grund: "kunde_hat_abgesagt", confirmation_id };
  const klar = c.reject_category === "caregiver" || c.reject_category === "vitanas";
  const vonAgentur = c.reject_type === "caregiverAgency";
  const kundeAbMs = ms + ABSAGE_KUNDE_MS;

  const daten: AbsageDaten = {
    confirmation_id,
    mamamia_job_offer_id: b.mamamia_job_offer_id,
    caregiver_id: b.caregiver_id,
    caregiver_name: b.caregiver_name,
    pflegekraft_hat_abgesagt: c.reject_category === "caregiver",
    abgesagt_am: new Date(ms).toISOString(),
    anreise,
    storniert_von: vonAgentur ? "agentur" : c.reject_type === "serviceAgency" ? "sa_portal" : null,
    grund_offen: !klar && !vonAgentur,
    suche_offen: jobs.some(wirdGesucht),
    kunde_ab: new Date(kundeAbMs).toISOString(),
  };
  if (alter < ABSAGE_KUNDE_MS) return { daten, kunde: { warten: "frist", abMs: kundeAbMs } };
  if (daten.grund_offen || !daten.suche_offen) {
    return {
      daten,
      kunde: { warten: daten.grund_offen ? "grund_offen" : "keine_offene_suche", abMs: jetzt.getTime() + ABSAGE_KUNDE_MS },
    };
  }
  return { daten, kunde: { jetzt: true } };
}

/** Notschalter ABSAGE_MAILS: ohne Wert läuft die Mail; `test` = ans Team, jeder andere Wert = aus. */
export function absageModus(wert: string | undefined | null): "aus" | "test" | "live" {
  const w = (wert ?? "").trim().toLowerCase();
  if (w === "" || w === "live") return "live";
  return w === "test" ? "test" : "aus";
}
