// Absage-Mail (Registry #220): reine Logik — keine I/O. Entscheidet aus den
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
  /** Gesetzt ⇒ nur Eintrag im Verlauf, keine Kundenmail. */
  ohne_mail?: "grund_unklar";
}

export type AbsageErgebnis =
  | { daten: AbsageDaten }
  | { warten: "frisch" | "kategorie_offen" | "keine_offene_suche"; abMs: number }
  | {
    grund:
      | "kein_job"
      | "keine_absage"
      | "wieder_gebucht"
      | "ersatz_gebucht"
      | "alt"
      | "nach_anreise"
      | "kunde_hat_abgesagt"
      | "format";
  };

const MIN = 60_000;
/** Eine Fehlbuchung wird oft sofort korrigiert — erst dann schreiben. */
export const ABSAGE_RUHE_MS = 15 * MIN;
/** Ohne klare Kategorie länger warten: sie kommt nach, oder es wird neu gebucht. */
export const ABSAGE_RUHE_UNKLAR_MS = 60 * MIN;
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

  // Dieselbe Kraft steht wieder fest (auch an einem neu angelegten Job), oder es gibt schon Ersatz.
  for (const j of jobs) {
    const fc = j.final_confirmation;
    if (!fc?.id) continue;
    if (fc.caregiver_id === b.caregiver_id && (zeit(fc.created_at) ?? 0) > ms) return { grund: "wieder_gebucht" };
    if (j.id === job.id || (zeit(fc.created_at) ?? 0) > ms) return { grund: "ersatz_gebucht" };
  }

  const alter = jetzt.getTime() - ms;
  if (alter > ABSAGE_FENSTER_MS) return { grund: "alt" };

  const anreise = (c.arrival_date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anreise)) return { grund: "format" };
  if (anreise < berlinJetzt(new Date(ms)).datum) return { grund: "nach_anreise" };

  if (c.reject_category === "family") return { grund: "kunde_hat_abgesagt" };
  const klar = c.reject_category === "caregiver" || c.reject_category === "vitanas";
  const ruhe = klar ? ABSAGE_RUHE_MS : ABSAGE_RUHE_UNKLAR_MS;
  if (alter < ruhe) return { warten: klar ? "frisch" : "kategorie_offen", abMs: ms + ruhe };

  const daten: AbsageDaten = {
    confirmation_id: c.id as number,
    mamamia_job_offer_id: b.mamamia_job_offer_id,
    caregiver_id: b.caregiver_id,
    caregiver_name: b.caregiver_name,
    pflegekraft_hat_abgesagt: c.reject_category === "caregiver",
    abgesagt_am: new Date(ms).toISOString(),
  };
  // Storno aus dem SA-Portal ohne erkennbaren Grund: vielleicht wollte der Kunde nicht mehr.
  if (!klar && c.reject_type !== "caregiverAgency") return { daten: { ...daten, ohne_mail: "grund_unklar" } };
  if (!jobs.some(wirdGesucht)) return { warten: "keine_offene_suche", abMs: jetzt.getTime() + ruhe };
  return { daten };
}

/** Schalter ABSAGE_MAILS — unbekannt oder leer heisst aus. */
export function absageModus(wert: string | undefined | null): "aus" | "test" | "live" {
  const w = (wert ?? "").trim().toLowerCase();
  return w === "test" || w === "live" ? w : "aus";
}
