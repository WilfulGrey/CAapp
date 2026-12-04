/*
  Alarm „Anfrage nicht gespeichert“ (Registry #190).

  Scheitert im Kostenrechner das Anlegen des Leads (03.12.2026: Datenbank 503 PGRST002, zwei
  Kundinnen bekamen eine Fehlermeldung, die Anfragen waren weg), geht sofort eine Mail an das Team —
  mit den Kontaktdaten aus dem Formular, damit jemand zurückrufen kann. Die Mail läuft über die
  SMTP-Variablen von Render, nicht über die Datenbank, sonst käme sie genau dann nicht an.

  Pure: kein Netz, keine Datenbank (Test: src/__tests__/leadAlarm.test.ts).
*/
import { angabenLabel } from './angaben-labels';

export const ALARM_MAX_JE_STUNDE = 10;

/** Höchstens ALARM_MAX_JE_STUNDE Mails je Stunde und Prozess; merkt sich den Versand in `stempel`. */
export function alarmErlaubt(stempel: number[], jetzt: number): boolean {
  while (stempel.length > 0 && jetzt - stempel[0] > 3_600_000) stempel.shift();
  if (stempel.length >= ALARM_MAX_JE_STUNDE) return false;
  stempel.push(jetzt);
  return true;
}

export interface VerloreneAnfrage {
  name: string;
  email: string;
  telefon?: string;
  careStartTiming?: string;
  bruttopreis?: unknown;
  quelle: string;
  fehler: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function verloreneAnfrageMail(a: VerloreneAnfrage, jetzt: Date): { subject: string; text: string; html: string } {
  const zeit = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }).format(jetzt);
  const preis = typeof a.bruttopreis === 'number' && Number.isFinite(a.bruttopreis)
    ? `${a.bruttopreis.toLocaleString('de-DE')} € / Monat`
    : 'nicht bekannt';
  const zeilen: Array<[string, string]> = [
    ['Name', a.name || 'nicht angegeben'],
    ['E-Mail', a.email],
    ['Telefon', a.telefon?.trim() || 'nicht angegeben'],
    ['Betreuungsbeginn', a.careStartTiming ? angabenLabel('care_start_timing', a.careStartTiming) : 'nicht angegeben'],
    ['Preis im Rechner', preis],
    ['Quelle', a.quelle],
    ['Zeit', `${zeit} Uhr`],
  ];
  const einleitung = 'Eine Anfrage aus dem Kostenrechner konnte nicht gespeichert werden, der Kunde hat eine ' +
    'Fehlermeldung gesehen.';
  const schluss = 'Bitte den Kunden direkt kontaktieren. Kommen mehrere solcher Mails, ist die Datenbank gestört ' +
    '(Supabase-Dashboard prüfen).';
  const fehler = a.fehler.slice(0, 300);
  const text = [einleitung, '', ...zeilen.map(([k, v]) => `${k}: ${v}`), '', `Fehler: ${fehler}`, '', schluss].join('\n');
  const html = `<p>${esc(einleitung)}</p><table cellpadding="4">` +
    zeilen.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('') +
    `</table><p style="color:#666">Fehler: ${esc(fehler)}</p><p>${esc(schluss)}</p>`;
  return { subject: `🚨 Anfrage nicht gespeichert: ${a.name || a.email} – bitte zurückrufen`, text, html };
}
