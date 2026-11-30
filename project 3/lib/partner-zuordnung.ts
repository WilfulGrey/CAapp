/* Neu-Prüfung beim Zuordnen einer Anfrage zu einem Partner (Registry #176) — pure Entscheidung.
 *
 * Die Daten holt lib/partner-server.ts (Service-Key). Abgleich über die E-Mail-Adresse wie der
 * Bestandskunden-Guard (app/api/portal-lead/route.ts, Registry #50): ilike mit Escaping über ALLE
 * Leads dieser Adresse, nicht nur den neuesten. PostgREST liest `*` als `%`, deshalb prüft diese
 * Funktion die Treffer noch einmal exakt (ohne Groß/klein).
 *
 * Warum `isNew` allein nicht reicht: findOrCreateLead (lib/lead-management.ts) legt bei unbekanntem
 * Status (`nicht_interessiert`, …) und nach `vertrag_abgeschlossen` einen NEUEN Lead an — `isNew`
 * ist dann true, obwohl die Familie bekannt ist.
 *
 * Nicht geprüft (prüft das Team vor jeder Freigabe, Bedingungen Anhang B 3): Haushalt (E19),
 * Telefonnummer, Kunden, die das Team direkt in mamamia angelegt hat.
 */
import { FRUEHERE_ANFRAGE_TAGE } from './partner-programm';
import type { AusschlussGrund } from './partner-status';

/** Lead-Status, die einen Betreuungsvertrag bedeuten. `betreuung_beauftragt` steht wie
 *  `vertrag_abgeschlossen` in CLOSED_STATUSES (app/api/lead-regenerate-token/route.ts). */
export const VERTRAG_STATUS = ['vertrag_abgeschlossen', 'betreuung_beauftragt'];

/** Ereignisse, die eine Anfrage bedeuten (findOrCreateLead / angebot-anfordern). */
export const ANFRAGE_EREIGNISSE = [
  'angebot_requested',
  'angebot_requested_duplicate',
  'status_upgrade_to_angebot_requested',
  'info_requested',
];

/** Ereignisse und Leads dieser Absendung entstehen NACH dem Zeitpunkt, den die Route vor
 *  findOrCreateLead festhält. Kleine Uhrabweichung zwischen Server und Datenbank: Was in diesen
 *  Sekunden davor liegt, gilt als dieselbe Absendung (ein Doppelklick ändert nichts, die erste
 *  Zuordnung steht dann schon, unique lead_id). */
export const EIGENE_ABSENDUNG_TOLERANZ_MS = 5000;

const TAG_MS = 24 * 3600 * 1000;

export interface NeuPruefungEingabe {
  leadId: string;
  leadEmail: string;
  partnerEmail: string;
  isNew: boolean;
  /** Zeitpunkt der Absendung (vor findOrCreateLead festgehalten) */
  angefragtAm: Date;
  /** Alle Leads dieser Adresse (inklusive des aktuellen) */
  leads: { id: string; email: string | null; status: string | null; created_at: string }[];
  /** Lead-IDs mit einer Zeile in lead_application_acceptances */
  annahmenLeadIds: string[];
  jobs: { lead_id: string; status: string; pflegekraft: string | null }[];
  anfrageEreignisse: { lead_id: string; event_type: string; created_at: string }[];
  fbLeads: { email: string | null; created_time: string }[];
}

export interface NeuPruefungErgebnis {
  praemie_moeglich: boolean;
  ausschluss_grund: AusschlussGrund | null;
}

export function gleicheAdresse(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Vorrang: selbst → bestandskunde (jemals, E11) → schon_bekannt (90 Tage davor, E21). */
export function neuPruefung(e: NeuPruefungEingabe): NeuPruefungErgebnis {
  if (gleicheAdresse(e.leadEmail, e.partnerEmail)) return { praemie_moeglich: false, ausschluss_grund: 'selbst' };

  const leads = e.leads.filter((l) => gleicheAdresse(l.email, e.leadEmail) || l.id === e.leadId);
  const ids = new Set(leads.map((l) => l.id));

  const bestandskunde =
    leads.some((l) => !!l.status && VERTRAG_STATUS.includes(l.status)) ||
    e.annahmenLeadIds.some((id) => ids.has(id)) ||
    e.jobs.some((j) => ids.has(j.lead_id) && (j.status === 'gebucht' || j.status === 'abgeschlossen') && !!j.pflegekraft);
  if (bestandskunde) return { praemie_moeglich: false, ausschluss_grund: 'bestandskunde' };

  const ende = e.angefragtAm.getTime() - EIGENE_ABSENDUNG_TOLERANZ_MS;
  const anfang = e.angefragtAm.getTime() - FRUEHERE_ANFRAGE_TAGE * TAG_MS;
  const imFenster = (iso: string) => {
    const t = new Date(iso).getTime();
    return Number.isFinite(t) && t >= anfang && t < ende;
  };

  const andererLead = leads.some((l) => l.id !== e.leadId && imFenster(l.created_at));
  // Dieser Lead bestand schon vor der Absendung (isNew = false): angelegt in den 90 Tagen davor?
  const dieserLeadVorher = !e.isNew && leads.some((l) => {
    if (l.id !== e.leadId) return false;
    const t = new Date(l.created_at).getTime();
    return Number.isFinite(t) && t >= anfang;
  });
  const fruehereAnfrage = e.anfrageEreignisse.some(
    (ev) => ids.has(ev.lead_id) && ANFRAGE_EREIGNISSE.includes(ev.event_type) && imFenster(ev.created_at),
  );
  const formular = e.fbLeads.some((f) => gleicheAdresse(f.email, e.leadEmail) && imFenster(f.created_time));

  if (andererLead || dieserLeadVorher || fruehereAnfrage || formular) {
    return { praemie_moeglich: false, ausschluss_grund: 'schon_bekannt' };
  }
  return { praemie_moeglich: true, ausschluss_grund: null };
}

// ─── Zeile in der Team-Mail „Neuer Lead“ ───────────────────────────────────

const GRUND_TEAM: Record<AusschlussGrund, string> = {
  schon_bekannt: 'schon bekannt (Anfrage in den 90 Tagen davor)',
  bestandskunde: 'Bestandskunde',
  selbst: 'Selbstempfehlung',
  team: 'vom Team ausgeschlossen',
  test: 'Probe-Anfrage',
};

export type ZuordnungFuerTeam =
  | { art: 'neu' | 'vorhanden'; code: string | null; kennung: string; praemie_moeglich: boolean; ausschluss_grund: AusschlussGrund | null }
  | { art: 'unbekannt'; code: string };

/** „Empfohlen von: Partner K7M3QX · Anfrage E-7K3MX“, bei Ausschluss mit Grund. Nur intern.
 *  Bewusst OHNE Namen des Partners: die Team-Mail „Neuer Lead“ geht ohne skipBcc und kann per
 *  Standard-BCC auch bei info@mamamia.app landen (lib/email.ts); der Name steht nur im Admin. */
export function empfohlenVonZeile(z: ZuordnungFuerTeam | null): string | null {
  if (!z) return null;
  if (z.art === 'unbekannt') return `Partner-Code ${z.code} unbekannt oder gesperrt, nicht zugeordnet`;
  const wer = `Partner ${z.code ?? '?'} · Anfrage ${z.kennung}${z.art === 'vorhanden' ? ' (schon zugeordnet)' : ''}`;
  if (z.praemie_moeglich) return wer;
  return `${wer} – keine Prämie: ${z.ausschluss_grund ? GRUND_TEAM[z.ausschluss_grund] : 'ausgeschlossen'}`;
}
