/* Fragebogen vor dem Bewerbungsgespräch (Registry #226): Fragen, Terminwahl, Prüfung der Eingaben und die Mails dazu.
 * Wortlaut der Fragen: Martin, 30.12.2026. Seite: lib/fragebogen-seite.ts, Speichern: app/api/bewerbung/[token]. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { antwortenMail, einladungDe, type Bewerbung, type Mail } from './bewerbung-mails';
import { emailOk, STELLEN, supabaseBewerbungen, telLink, type Feld } from './bewerbung';

export interface FbFrage {
  key: string; thema: string; frage: string; hinweis: string;
  /** Situation, die vor der Frage steht. */
  lage?: string;
  /** Einzeiliges Feld vor dem Hinweis; gespeichert unter `ort`. */
  feld?: string;
  optionen?: string[]; mehrere?: boolean;
}

export const FRAGEN: FbFrage[] = [
  { key: 'selbststaendig', thema: 'Selbstständigkeit', frage: 'Bist du schon selbstständig?', hinweis: 'Unsere Vertriebspartner arbeiten auf eigene Rechnung und sind nicht bei uns angestellt.',
    optionen: ['Ja, hauptberuflich', 'Ja, nebenberuflich', 'Nein, aber ich will mich selbstständig machen', 'Nein, ich suche eine feste Anstellung'] },
  { key: 'erfahrung', thema: 'Deine Erfahrung', frage: 'Hast du schon einmal ein Geschäft oder ein Vertriebsgebiet aufgebaut?', hinweis: 'Bei uns baust du dein Gebiet selbst auf. Deshalb interessiert uns, was du schon gemacht hast. Du kannst mehreres antippen.', mehrere: true,
    optionen: ['Ja, eine eigene Firma', 'Ja, einen Franchise-Standort', 'Ja, als selbstständiger Vertriebspartner', 'Ja, als Angestellter im Vertrieb', 'Nein, das wäre mein erstes Mal'] },
  { key: 'gebiet', thema: 'Dein Gebiet', frage: 'In welcher Stadt oder welchem Landkreis möchtest du dein Gebiet aufbauen?', feld: 'Stadt oder Landkreis', hinweis: 'Hast du dort schon Kontakte, über die du Familien erreichst, die eine Betreuung suchen?', mehrere: true,
    optionen: ['Ja, in der Pflege, zum Beispiel bei Pflegediensten', 'Ja, eigene Kunden aus meinem Beruf', 'Ja, über Vereine oder andere Firmen', 'Nein, die baue ich mir erst auf'] },
  { key: 'familien', thema: 'Die ersten Familien', frage: 'Wie findest du in deinem Gebiet die ersten Familien?', hinweis: 'Stell dir vor, du startest am Montag als Vertriebspartner von Primundus, und in deinem Gebiet kennt dich noch niemand. Was machst du in der ersten Woche, damit sich Familien bei dir melden? Wen sprichst du an, und was sagst du?' },
  { key: 'werbung', thema: 'Werbung', frage: 'Wie würdest du in deinem Gebiet für dich werben?', hinweis: 'Stell dir vor, du hast im ersten Monat 500 Euro, um Familien zu erreichen, die eine Betreuung für ihre Eltern suchen. Wo wirbst du, was steht in deiner Anzeige, und woran merkst du, ob es sich gelohnt hat?' },
  { key: 'beratung', thema: 'Beratung am Telefon', lage: 'Eine Frau sucht eine Betreuung für ihre Mutter. Du hast sie am Telefon beraten. Am Ende sagt sie: „Das klingt gut. Ich spreche noch mit meinem Bruder, dann melden wir uns.“', frage: 'Was antwortest du ihr?', hinweis: 'Schreib es so, wie du es am Telefon sagen würdest.' },
  { key: 'aerger', thema: 'Wenn es Ärger gibt', lage: 'Du hast eine Familie als Kunden gewonnen. Seit drei Wochen wohnt eine Betreuungskraft bei der Mutter. Heute ruft dich die Tochter verärgert an: „Meine Mutter und die Betreuungskraft verstehen sich nicht. Ich will kündigen.“', frage: 'Wie reagierst du?', hinweis: 'Was sagst du ihr am Telefon, und was machst du noch am selben Tag?' },
];

export const FRAGEBOGEN_STELLE = 'vertriebspartner';
export const KEIN_TERMIN = 'keiner';
const MAX_TEXT = 4000;
export type Antworten = Record<string, string | string[]>;

/** Übernimmt nur bekannte Fragen und bekannte Optionen; Text wird gekürzt. */
export function saubereAntworten(roh: unknown): Antworten {
  const ein = (roh && typeof roh === 'object' ? roh : {}) as Record<string, unknown>;
  const aus: Antworten = {};
  const text = (key: string, max: number) => { const w = ein[key]; if (typeof w === 'string' && w.trim()) aus[key] = w.trim().slice(0, max); };
  for (const f of FRAGEN) {
    if (f.feld) text('ort', 120);
    if (!f.optionen) { text(f.key, MAX_TEXT); continue; }
    const w = ein[f.key];
    const gewaehlt = Array.isArray(w) ? f.optionen.filter((o) => w.includes(o)) : [];
    if (gewaehlt.length) aus[f.key] = f.mehrere ? gewaehlt : gewaehlt.slice(0, 1);
  }
  text('erreichbar', 300);
  return aus;
}

/** Fragen und Antworten zum Lesen, für Mail und Admin. */
export function antwortListe(a: Antworten): { frage: string; wert: string }[] {
  return FRAGEN.map((f) => {
    const w = a[f.key];
    const wert = [f.feld ? a.ort : '', Array.isArray(w) ? w.join('; ') : w].filter(Boolean).join('\n');
    return { frage: f.lage ? `${f.thema}: ${f.frage}` : f.frage, wert: wert || 'nicht beantwortet' };
  });
}

// ── Termine: Montag bis Freitag, 10 bis 12 Uhr im Halbstundentakt (Martin, 30.12.2026) ──
const ZEITEN = ['10:00', '10:30', '11:00', '11:30', '12:00'];
const ERSTER_TAG = '2027-01-04';
const FREI = new Set(['2027-01-05']);
const WERKTAGE = 10;
const BERLIN_TAG = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
const TAG_LANG = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
export interface TerminTag { tag: string; text: string; zeiten: string[] }

/** Die nächsten zehn Werktage ab morgen (frühestens ERSTER_TAG), ohne vergebene Zeiten. */
export function freieTermine(jetzt: Date, belegt: string[]): TerminTag[] {
  const weg = new Set(belegt);
  const d = new Date(`${BERLIN_TAG.format(jetzt)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  const start = new Date(`${ERSTER_TAG}T00:00:00Z`);
  if (d < start) d.setTime(start.getTime());
  const tage: TerminTag[] = [];
  for (let n = 0; n < WERKTAGE; d.setUTCDate(d.getUTCDate() + 1)) {
    const tag = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6 || FREI.has(tag)) continue;
    n++;
    const zeiten = ZEITEN.filter((z) => !weg.has(`${tag}T${z}`));
    if (zeiten.length) tage.push({ tag, text: TAG_LANG.format(d), zeiten });
  }
  return tage;
}
export const terminGueltig = (t: string, jetzt: Date) => freieTermine(jetzt, []).some((x) => x.zeiten.some((z) => `${x.tag}T${z}` === t));
/** „Montag, 4. Januar, um 10:00 Uhr“ */
export const terminText = (t: string) => `${TAG_LANG.format(new Date(`${t.slice(0, 10)}T00:00:00Z`))}, um ${t.slice(11)} Uhr`;

export async function belegteTermine(db: SupabaseClient): Promise<string[]> {
  const { data, error } = await db.from('bewerbungen').select('termin').not('termin', 'is', null);
  if (error) throw new Error(`Termine: ${error.message}`);
  return (data ?? []).map((x) => x.termin as string);
}

// ── Mails: Einladung an vorgemerkte Bewerber, ausgefüllte Fragebögen ans Team ──
interface Zeile {
  id: string; stelle: string; name: string; telefon: string; email: string;
  fragebogen_token: string; fragebogen: Antworten | null; termin: string | null;
}
type Senden = (an: string, m: Mail, anhang?: undefined, o?: { skipBcc?: boolean; replyTo?: string; cc?: string }) => Promise<{ success: boolean }>;
const SPALTEN = 'id, stelle, name, telefon, email, fragebogen_token, fragebogen, termin';
const TEAM = 'info@primundus.de';

/** Läuft mit dem Abruf der Facebook-Leads (alle 5 Minuten). Erst beanspruchen, dann senden: nichts geht doppelt raus. */
export async function verarbeiteFrageboegen(db: SupabaseClient, senden: Senden, jetzt = new Date()): Promise<{ einladungen: number; antworten: number }> {
  const speicher = supabaseBewerbungen(db);
  const schicke = async (id: string, feld: Feld, los: () => Promise<{ success: boolean }>) => {
    if (!(await speicher.beanspruchen(id, feld, jetzt.toISOString()))) return 0;
    const { success } = await los().catch(() => ({ success: false }));
    if (success) return 1;
    console.error(`[fragebogen] ${feld} fehlgeschlagen für`, id);
    await speicher.freigeben(id, feld);
    return 0;
  };
  const kontakt = (z: Zeile): Bewerbung => ({ name: z.name, telefon: z.telefon, telLink: telLink(z.telefon, 'de'), email: z.email, antworten: [] });

  const offen = await db.from('bewerbungen').select(SPALTEN).eq('stelle', FRAGEBOGEN_STELLE).eq('einladung_soll', true).is('einladung_at', null).is('fragebogen_at', null).limit(20);
  if (offen.error) throw new Error(`Einladungen: ${offen.error.message}`);
  let einladungen = 0;
  for (const z of (offen.data ?? []) as Zeile[]) {
    if (emailOk(z.email)) einladungen += await schicke(z.id, 'einladung_at', () => senden(z.email, einladungDe(kontakt(z), z.fragebogen_token), undefined, { skipBcc: true }));
  }

  const fertig = await db.from('bewerbungen').select(SPALTEN).not('fragebogen_at', 'is', null).is('fragebogen_team_at', null).limit(20);
  if (fertig.error) throw new Error(`Antworten: ${fertig.error.message}`);
  let antworten = 0;
  if (fertig.data?.length) {
    const kopie = await db.rpc('get_bewerber_kopie_an');
    if (kopie.error) console.error('[fragebogen] Kopie-Adresse:', kopie.error.message);
    const cc = (kopie.data as string | null)?.trim() || undefined;
    for (const z of fertig.data as Zeile[]) {
      const stelle = STELLEN.find((s) => s.slug === z.stelle)?.stelle ?? z.stelle;
      const mail = antwortenMail(stelle, { ...kontakt(z), antworten: antwortListe(z.fragebogen ?? {}).map((x): [string, string] => [x.frage, x.wert]) }, z.termin ? terminText(z.termin) : null, String(z.fragebogen?.erreichbar ?? ''));
      antworten += await schicke(z.id, 'fragebogen_team_at', () => senden(TEAM, mail, undefined, { skipBcc: true, cc, replyTo: emailOk(z.email) ? z.email : undefined }));
    }
  }
  return { einladungen, antworten };
}
