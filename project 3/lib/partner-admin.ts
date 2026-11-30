/* Admin → Partner (Registry #176) — pure Prüfung der Eingaben und Labels. Geteilt von den Routen
 * /api/admin/partner/* und der Seite app/admin/partner/page.tsx. Keine Next-/Supabase-Importe.
 */
import type { AusschlussGrund, InterneStufe, KeinePraemieGrund } from './partner-status';

export const PARTNER_AKTIONEN = ['freischalten', 'sperren', 'entsperren', 'notiz'] as const;
export type PartnerAktion = (typeof PARTNER_AKTIONEN)[number];

export const ZUORDNUNG_AKTIONEN = [
  'gebucht',
  'vier_wochen',
  'keine_praemie',
  'ausschluss_aufheben',
  'praemie_freigeben',
  'praemie_stornieren',
  'ausgezahlt',
  'zuruecksetzen',
  'notiz',
] as const;
export type ZuordnungAktion = (typeof ZUORDNUNG_AKTIONEN)[number];

/** Gründe, die das Team wählen kann ('test' gehört nur zu Probe-Anfragen). */
export const AUSSCHLUSS_GRUENDE: readonly AusschlussGrund[] = ['schon_bekannt', 'bestandskunde', 'selbst', 'team'];

export const STUFE_LABEL: Record<InterneStufe, string> = {
  eingegangen: 'Eingegangen',
  in_beratung: 'In Beratung (Profil fertig)',
  gebucht: 'Gebucht',
  vier_wochen: '4 Wochen erreicht (Freigabe prüfen)',
  praemie_faellig: 'Prämie freigegeben',
  ausgezahlt: 'Ausgezahlt',
  keine_praemie: 'Keine Prämie',
};

export const GRUND_LABEL: Record<KeinePraemieGrund, string> = {
  schon_bekannt: 'schon bekannt (Anfrage in den 90 Tagen davor)',
  bestandskunde: 'Bestandskunde',
  selbst: 'Selbstempfehlung',
  team: 'vom Team ausgeschlossen',
  test: 'Probe-Anfrage (Link testen)',
  nicht_gebucht: 'nicht innerhalb von 90 Tagen gebucht',
  vor_28_tagen_beendet: 'vor dem 28. Tag beendet',
};

/** Prüfpunkte im Bestätigungsdialog „Prämie freigeben“ (Bedingungen 9.1, 11.2, Anhang A/B 2–4).
 *  Telefon und Name gegen ältere Anfragen: die Neu-Prüfung vergleicht nur E-Mail-Adressen, und in
 *  `leads` darf der öffentliche Schlüssel heute Zeilen ändern (Memory prod-rls-anon-offen). */
export const FREIGABE_PRUEFPUNKTE: readonly string[] = [
  'Haushalt ist neu (kein Vertrag, keine Anfrage in den 90 Tagen davor; auch Telefon, Name und Einsatzadresse gegen ältere Anfragen geprüft)',
  'Betreuungsvertrag innerhalb von 90 Tagen nach der Anfrage geschlossen (Datum in mamamia geprüft)',
  'Buchung und 28 Betreuungstage in mamamia bestätigt',
  'Rechnungen der ersten 28 Betreuungstage sind bezahlt',
  'Bei Zuordnung von Hand: Code im ersten Gespräch zu dieser Anfrage genannt (Datum vermerkt)',
];

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

export function istDatum(w: unknown): w is string {
  if (typeof w !== 'string' || !DATUM.test(w)) return false;
  const d = new Date(`${w}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === w;
}

function text(w: unknown, max: number): string | null {
  if (typeof w !== 'string') return null;
  const t = w.trim();
  return t ? t.slice(0, max) : null;
}

function objekt(w: unknown): Record<string, unknown> | null {
  return typeof w === 'object' && w !== null && !Array.isArray(w) ? (w as Record<string, unknown>) : null;
}

export type PartnerAktionEingabe =
  | { aktion: 'freischalten' }
  | { aktion: 'entsperren' }
  | { aktion: 'sperren'; grund: string }
  | { aktion: 'notiz'; notiz: string | null };

export function pruefePartnerAktion(body: unknown): { ok: true; e: PartnerAktionEingabe } | { ok: false; fehler: string } {
  const b = objekt(body);
  const aktion = b?.aktion;
  if (!b || typeof aktion !== 'string' || !(PARTNER_AKTIONEN as readonly string[]).includes(aktion)) return { ok: false, fehler: 'Unbekannte Aktion.' };
  if (aktion === 'sperren') {
    const grund = text(b.grund, 500);
    return grund ? { ok: true, e: { aktion, grund } } : { ok: false, fehler: 'Bitte einen Grund für die Sperre angeben.' };
  }
  if (aktion === 'notiz') return { ok: true, e: { aktion, notiz: text(b.notiz, 2000) } };
  return { ok: true, e: { aktion: aktion as 'freischalten' | 'entsperren' } };
}

export type ZuordnungAktionEingabe =
  | { aktion: 'gebucht' | 'vier_wochen'; datum: string }
  | { aktion: 'keine_praemie'; grund: AusschlussGrund; notiz: string | null }
  | { aktion: 'ausschluss_aufheben'; notiz: string | null }
  | { aktion: 'praemie_freigeben'; bestaetigt: true }
  | { aktion: 'praemie_stornieren'; notiz: string | null }
  | { aktion: 'ausgezahlt'; datum: string; referenz: string | null }
  | { aktion: 'zuruecksetzen' }
  | { aktion: 'notiz'; notiz: string | null };

export function pruefeZuordnungAktion(body: unknown): { ok: true; e: ZuordnungAktionEingabe } | { ok: false; fehler: string } {
  const b = objekt(body);
  const aktion = b?.aktion;
  if (!b || typeof aktion !== 'string' || !(ZUORDNUNG_AKTIONEN as readonly string[]).includes(aktion)) return { ok: false, fehler: 'Unbekannte Aktion.' };
  const notiz = text(b.notiz, 2000);
  switch (aktion as ZuordnungAktion) {
    case 'gebucht':
    case 'vier_wochen':
      return istDatum(b.datum) ? { ok: true, e: { aktion: aktion as 'gebucht' | 'vier_wochen', datum: b.datum } } : { ok: false, fehler: 'Bitte ein Datum angeben (JJJJ-MM-TT).' };
    case 'keine_praemie': {
      const grund = (b.grund ?? 'team') as AusschlussGrund;
      if (!AUSSCHLUSS_GRUENDE.includes(grund)) return { ok: false, fehler: 'Unbekannter Grund.' };
      return { ok: true, e: { aktion: 'keine_praemie', grund, notiz } };
    }
    case 'ausschluss_aufheben':
      return { ok: true, e: { aktion: 'ausschluss_aufheben', notiz } };
    case 'praemie_freigeben':
      // Der Dialog verlangt die Prüfpunkte; ohne Bestätigung keine Freigabe.
      return b.bestaetigt === true ? { ok: true, e: { aktion: 'praemie_freigeben', bestaetigt: true } } : { ok: false, fehler: 'Bitte die Prüfpunkte bestätigen.' };
    case 'praemie_stornieren':
      return { ok: true, e: { aktion: 'praemie_stornieren', notiz } };
    case 'ausgezahlt':
      return istDatum(b.datum) ? { ok: true, e: { aktion: 'ausgezahlt', datum: b.datum, referenz: text(b.referenz, 200) } } : { ok: false, fehler: 'Bitte das Datum der Überweisung angeben.' };
    case 'zuruecksetzen':
      return { ok: true, e: { aktion: 'zuruecksetzen' } };
    default:
      return { ok: true, e: { aktion: 'notiz', notiz } };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function istUuid(w: unknown): boolean {
  return typeof w === 'string' && UUID.test(w);
}

/** Zuordnung von Hand: Lead über ID oder E-Mail, Code und Datum des Gesprächs, in dem die Familie den
 *  Code genannt hat (Pflicht: Bedingungen 11.2 lässt den Code nur im ersten Gespräch zu, Anhang A
 *  verlangt den Vermerk mit Datum). */
export function pruefeHandZuordnung(body: unknown):
  | { ok: true; e: { lead: { id: string } | { email: string }; code: string; gespraechAm: string; notiz: string | null } }
  | { ok: false; fehler: string } {
  const b = objekt(body);
  if (!b) return { ok: false, fehler: 'Ungültige Anfrage.' };
  const leadRoh = typeof b.lead === 'string' ? b.lead.trim() : '';
  const istId = istUuid(leadRoh);
  const lead: { id: string } | { email: string } | null = istId
    ? { id: leadRoh.toLowerCase() }
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(leadRoh) ? { email: leadRoh.toLowerCase() } : null;
  if (!lead) return { ok: false, fehler: 'Bitte Lead-ID oder E-Mail-Adresse der Anfrage angeben.' };
  const code = typeof b.code === 'string' ? b.code.trim().toUpperCase() : '';
  if (!/^[A-HJKMNP-Z2-9]{6}$/.test(code)) return { ok: false, fehler: 'Bitte einen gültigen Partner-Code angeben.' };
  if (!istDatum(b.gespraech_am)) return { ok: false, fehler: 'Bitte das Datum des Gesprächs angeben, in dem der Code genannt wurde (JJJJ-MM-TT).' };
  return { ok: true, e: { lead, code, gespraechAm: b.gespraech_am, notiz: text(b.notiz, 2000) } };
}
