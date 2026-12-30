/* Bewerbungen aus Meta-Sofortformularen (Registry #220): Vertriebspartner Deutschland, Agenturbetreuer Polen.
 *
 * lib/meta-leads.ts holt jede Minute ALLE Formulare der Seite. Formulare, deren Name mit „Primundus_Bewerbung_DE"
 * bzw. „…_PL" beginnt, laufen hier durch statt durch fb_leads — sonst bekämen Bewerber die Kundenmail und
 * zählten in den Kundenzahlen und bei den Meta-Conversions mit.
 *
 * Verschickt wird erst nach dem Eintrag in `bewerbungen`. Vor jeder Mail wird der Zeitstempel beansprucht und bei
 * einem Fehlschlag wieder freigegeben: zwei Läufe zugleich schicken nichts doppelt, und eine gescheiterte Team-Mail
 * kommt beim nächsten Lauf. */
import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bestaetigungPl, einladungDe, teamMail, type Bewerbung, type Mail } from './bewerbung-mails';

/** `frage`: Wortlaut aus dem Formular, beim polnischen übersetzt (Admin → Bewerber). `deutsch`: dieselben Schlüssel, Fassung für
 *  Team-Mail und Admin. Gespeichert wird der Wortlaut aus dem Formular. */
interface Frage { key: string; kurz: string; frage: string; optionen: Record<string, string>; deutsch?: Record<string, string> }
export interface Stelle { slug: string; sprache: 'de' | 'pl'; stelle: string; praefix: string; fragen: Frage[] }

/** Schlüssel wie im Formular bei Meta angelegt; geliefert wird je nach Formular der Schlüssel oder der Text. */
export const STELLEN: Stelle[] = [
  {
    slug: 'vertriebspartner', sprache: 'de', stelle: 'Vertriebspartner Deutschland', praefix: 'Primundus_Bewerbung_DE',
    fragen: [
      { key: 'erfahrung', kurz: 'Vertriebserfahrung', frage: 'Wie viel Erfahrung hast du im Vertrieb?', optionen: { keine: 'Noch keine', unter_2: 'Unter 2 Jahre', '2_bis_5': '2 bis 5 Jahre', ueber_5: 'Über 5 Jahre' } },
      { key: 'taetigkeit', kurz: 'Aktuell tätig', frage: 'Wie bist du aktuell beruflich tätig?', optionen: { selbststaendig: 'Selbstständig', angestellt: 'Angestellt', beides: 'Beides', nichts: 'Nichts davon' } },
      { key: 'stunden', kurz: 'Stunden pro Woche', frage: 'Wie viele Stunden pro Woche kannst du investieren?', optionen: { unter_10: 'Unter 10', '10_bis_20': '10 bis 20', '21_bis_30': '21 bis 30', ueber_30: 'Über 30' } },
    ],
  },
  {
    slug: 'obsluga-agencji', sprache: 'pl', stelle: 'Agenturbetreuer Polen', praefix: 'Primundus_Bewerbung_PL',
    fragen: [
      { key: 'niemiecki', kurz: 'Deutsch', frage: 'Wie gut sprichst du Deutsch?', optionen: { bardzo_dobrze: 'Bardzo dobrze, swobodnie rozmawiam przez telefon', dobrze: 'Dobrze, z drobnymi błędami', srednio: 'Średnio, więcej rozumiem, niż mówię', ucze_sie: 'Dopiero się uczę' },
        deutsch: { bardzo_dobrze: 'Sehr gut, telefoniert ohne Probleme', dobrze: 'Gut, mit kleinen Fehlern', srednio: 'Mittel, versteht mehr, als er oder sie spricht', ucze_sie: 'Lernt gerade erst Deutsch' } },
      { key: 'doswiadczenie', kurz: 'Erfahrung Vertrieb/Kundenbetreuung', frage: 'Wie viel Erfahrung hast du in Verkauf oder Kundenbetreuung?', optionen: { brak: 'Jeszcze żadnego, ale chcę zacząć', ponizej_roku: 'Poniżej roku', '1_3_lata': '1–3 lata', ponad_3: 'Ponad 3 lata' },
        deutsch: { brak: 'Noch keine, möchte aber anfangen', ponizej_roku: 'Unter 1 Jahr', '1_3_lata': '1 bis 3 Jahre', ponad_3: 'Über 3 Jahre' } },
      { key: 'start', kurz: 'Kann anfangen', frage: 'Wann kannst du anfangen?', optionen: { od_zaraz: 'Od zaraz', '4_tygodnie': 'W ciągu 4 tygodni', '1_3_miesiace': 'Za 1–3 miesiące', pozniej: 'Później' },
        deutsch: { od_zaraz: 'Sofort', '4_tygodnie': 'Innerhalb von 4 Wochen', '1_3_miesiace': 'In 1 bis 3 Monaten', pozniej: 'Später' } },
    ],
  },
];

export const stelleZuFormular = (name?: string | null): Stelle | undefined => STELLEN.find((s) => name?.startsWith(s.praefix));

export const emailOk = (e: string) => e.length <= 200 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(e);

/** Wählbare Nummer für den Anruf-Knopf: ohne Vorwahl eingetippte Nummern bekommen die des Landes, eine doppelte
 *  Vorwahl („+49 49 170 …“, „+49 0170 …“) fällt weg. Kein gültiger Anschluss sieht so aus. */
export function telLink(roh: string, sprache: 'de' | 'pl'): string {
  const plus = roh.trim().startsWith('+');
  const z = roh.replace(/\D/g, '');
  if (plus) return `+${z.replace(/^4949(?=1[5-7]\d{8,9}$)/, '49').replace(/^490(?=[1-9]\d{8,10}$)/, '49').replace(/^4848(?=\d{9}$)/, '48')}`;
  if (z.startsWith('00')) return `+${z.slice(2)}`;
  if (sprache === 'pl') return z.length === 9 ? `+48${z}` : z.length === 11 && z.startsWith('48') ? `+${z}` : z;
  return z.startsWith('0') ? `+49${z.slice(1)}` : z.startsWith('49') && z.length >= 11 ? `+${z}` : z;
}

/** Feste uuid je Meta-Lead: derselbe Lead trifft bei jedem Lauf dieselbe Zeile. */
export function bewerbungsId(leadId: string): string {
  const h = createHash('sha256').update(`meta-lead:${leadId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export interface BewerbungsLead {
  id: string; created_time: string; name: string | null; email: string | null; phone: string | null;
  platform: string | null; ad_name: string | null; campaign_name: string | null; fields: Record<string, string>;
}
export interface BewerbungsZeile {
  id: string; stelle: string; name: string; telefon: string; email: string; eingang_at: string;
  antworten: { frage: string; wert: string }[]; utm: Record<string, string>;
}
export type Feld = 'bestaetigung_at' | 'team_at' | 'einladung_at' | 'fragebogen_team_at';
export interface BewerbungsSpeicher {
  /** Fügt neue ein (vorhandene bleiben) und liefert, was noch keine Team-Mail hat. */
  offene(zeilen: BewerbungsZeile[]): Promise<{ id: string; bestaetigung_at: string | null; fragebogen_token: string }[]>;
  /** Setzt den Zeitstempel, falls noch leer. true = dieser Lauf darf senden. */
  beanspruchen(id: string, feld: Feld, wann: string): Promise<boolean>;
  freigeben(id: string, feld: Feld): Promise<void>;
}

export function zuBewerbung(l: BewerbungsLead, s: Stelle): { zeile: BewerbungsZeile; b: Bewerbung } {
  const antworten = s.fragen.map((f) => {
    const w = l.fields[f.key]?.trim() ?? '';
    const key = w in f.optionen ? w : Object.keys(f.optionen).find((k) => f.optionen[k] === w);
    const wert = key ? f.optionen[key] : w || 'keine Angabe';
    return { frage: f.kurz, wert, team: (key && f.deutsch?.[key]) || wert };
  });
  const b: Bewerbung = {
    name: l.name?.trim() || 'Ohne Namen', telefon: l.phone?.trim() ?? '', telLink: telLink(l.phone ?? '', s.sprache),
    email: l.email?.trim().toLowerCase() ?? '', antworten: antworten.map((a): [string, string] => [a.frage, a.team]),
  };
  const utm: Record<string, string> = { meta_lead: l.id };
  if (l.platform) utm.plattform = l.platform;
  if (l.campaign_name) utm.kampagne = l.campaign_name;
  if (l.ad_name) utm.anzeige = l.ad_name;
  return {
    b,
    zeile: { id: bewerbungsId(l.id), stelle: s.slug, name: b.name, telefon: b.telefon, email: b.email, eingang_at: l.created_time, antworten: antworten.map(({ frage, wert }) => ({ frage, wert })), utm },
  };
}

type Senden = (an: string, m: Mail, anhang?: undefined, o?: { skipBcc?: boolean; replyTo?: string }) => Promise<{ success: boolean }>;
const MAX_ALTER_MS = 72 * 3600_000; // wie die Kundenbestätigung: nach einem langen Ausfall keine verspätete Post

export async function verarbeiteBewerbungen(leads: BewerbungsLead[], s: Stelle, speicher: BewerbungsSpeicher, senden: Senden, an: string, jetzt: Date): Promise<number> {
  if (!leads.length) return 0;
  const alle = new Map(leads.map((l) => { const x = zuBewerbung(l, s); return [x.zeile.id, x] as const; }));
  const offene = await speicher.offene(Array.from(alle.values(), (x) => x.zeile));
  const schicke = async (id: string, feld: Feld, los: () => Promise<{ success: boolean }>): Promise<boolean> => {
    if (!(await speicher.beanspruchen(id, feld, jetzt.toISOString()))) return false;
    const { success } = await los().catch(() => ({ success: false }));
    if (!success) {
      console.error(`[bewerbung] ${feld} fehlgeschlagen für`, id);
      await speicher.freigeben(id, feld);
    }
    return success;
  };
  let gemeldet = 0;
  for (const o of offene) {
    const x = alle.get(o.id);
    if (!x) continue;
    let bestaetigt = !!o.bestaetigung_at;
    if (!bestaetigt && emailOk(x.b.email) && jetzt.getTime() - new Date(x.zeile.eingang_at).getTime() < MAX_ALTER_MS) {
      bestaetigt = await schicke(o.id, 'bestaetigung_at', () => senden(x.b.email, s.sprache === 'pl' ? bestaetigungPl(x.b) : einladungDe(x.b, o.fragebogen_token), undefined, { skipBcc: true }));
    }
    const replyTo = emailOk(x.b.email) ? x.b.email : undefined;
    if (await schicke(o.id, 'team_at', () => senden(an, teamMail(s.stelle, x.b, bestaetigt), undefined, { skipBcc: true, replyTo }))) gemeldet++;
  }
  return gemeldet;
}

export function supabaseBewerbungen(db: SupabaseClient): BewerbungsSpeicher {
  const pruefe = (error: { message: string } | null, was: string) => { if (error) throw new Error(`bewerbungen ${was}: ${error.message}`); };
  return {
    async offene(zeilen) {
      const neu = await db.from('bewerbungen').upsert(zeilen, { onConflict: 'id', ignoreDuplicates: true });
      pruefe(neu.error, 'einfügen');
      const { data, error } = await db.from('bewerbungen').select('id, bestaetigung_at, fragebogen_token').in('id', zeilen.map((z) => z.id)).is('team_at', null);
      pruefe(error, 'lesen');
      return (data ?? []) as { id: string; bestaetigung_at: string | null; fragebogen_token: string }[];
    },
    async beanspruchen(id, feld, wann) {
      const { data, error } = await db.from('bewerbungen').update({ [feld]: wann }).eq('id', id).is(feld, null).select('id');
      pruefe(error, feld);
      return !!data?.length;
    },
    async freigeben(id, feld) {
      const { error } = await db.from('bewerbungen').update({ [feld]: null }).eq('id', id);
      pruefe(error, `${feld} freigeben`);
    },
  };
}
