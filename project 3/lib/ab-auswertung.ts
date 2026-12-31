/**
 * Tagesansicht der A/B-Tests für /admin/tests (Registry #232, Martin 31.12.2026: „Tagesansicht musst du natürlich bauen“).
 *
 * Rechnet je Test und Tag den Stand seit dem Start, getrennt nach Original (`alt`) und Neu, und wendet die Regel an, die
 * vor dem Start feststand. Nichts davon wird extra gespeichert: Die Zahlen liegen je Tag in `wizard_zaehler` und
 * `lead_events`, jeder Tag lässt sich deshalb jederzeit wieder genauso ausrechnen.
 *
 * Der Tag des Starts ist angebrochen und zählt mit; entschieden wird nach vollen Tagen danach. Anfragen und Profile kommen
 * aus den gespeicherten Anfragen (ohne Testkunden und Team, jeder Kunde einmal), alles andere aus der anonymen Strichliste.
 * Kein React/Next, Root-Vitest importiert die Datei direkt.
 */
import { AB_TESTS, NEU_KONTAKT_TITEL, NEU_STARTKNOPF, type Haelfte } from './ab-tests';
import { PORTAL_EREIGNIS, seitZeitpunkt } from './ab-portal';
import { berlinTag, istEchterLead, tagPlus, type WLead } from './wachstum';

export type Seite = 'start' | 'kontakt' | 'portal';
/** [Besucher, Wert 1, Wert 2, …], immer seit dem Start gezählt. */
export type Zahlen = number[];
export type Urteil = 'start' | 'weiter' | 'neu' | 'alt';
export type TagStand = { tag: string; alt: Zahlen; neu: Zahlen; urteil: Urteil };
/** `nach` = volle Tage, `mind` = so viele Besucher müssen es sein, sonst wird am nächsten Tag geprüft. `d` = Neu minus Original. */
type Stufe = { nach: number; mind: number; pruefe: (d: Zahlen) => 'neu' | 'alt' | 'weiter' };

export type Plan = {
  titel: string; basis: string; werte: string[];
  /** Stelle des Hauptziels und des Werts, der dabei nicht schlechter werden darf, in `werte`. */
  haupt: number; bremse: number; soll: number; regel: string; alt: string; neu: string; stufen: Stufe[];
};

const OHNE_NAMEN = 'Gezählt wird auch ohne Cookie-Zustimmung: nur die Zahl, kein Name.';
export const PLAN: Record<Seite, Plan> = {
  start: {
    titel: 'Neuer Text auf dem Knopf', basis: 'Besuchern', werte: ['Auf den Knopf geklickt', 'Anfrage abgeschickt', 'Profil fertig'],
    haupt: 0, bremse: 1, soll: 430, alt: '„Angebot & Pflegekräfte ansehen“', neu: `„${NEU_STARTKNOPF}“`,
    regel: `Nach 7 vollen Tagen entscheiden wir: Neu gewinnt mit mindestens 10 Klicks mehr und nicht weniger Anfragen. Mehr Klicks, aber weniger Anfragen: Dann läuft der Test 7 Tage weiter. ${OHNE_NAMEN}`,
    stufen: [
      { nach: 7, mind: 300, pruefe: (d) => (d[1] < 10 ? 'alt' : d[2] >= 0 ? 'neu' : 'weiter') },
      { nach: 14, mind: 600, pruefe: (d) => (d[1] >= 14 && d[2] >= 0 ? 'neu' : 'alt') },
    ],
  },
  kontakt: {
    titel: 'Neue Überschrift über dem Formular', basis: 'Besuchern', werte: ['Formular angefangen', 'Anfrage abgeschickt', 'Profil fertig'],
    haupt: 1, bremse: 2, soll: 380, alt: '„Ihr persönliches Angebot und Ihre Personalauswahl sind fertig“', neu: `„${NEU_KONTAKT_TITEL}“`,
    regel: `Nach 7 vollen Tagen ist nur bei 13 Anfragen mehr oder 9 weniger Schluss. Sonst entscheiden wir nach 14 Tagen: Neu gewinnt mit mindestens 7 Anfragen mehr und nicht weniger fertigen Profilen. ${OHNE_NAMEN}`,
    stufen: [
      { nach: 7, mind: 130, pruefe: (d) => (d[2] >= 13 && d[3] >= 0 ? 'neu' : d[2] <= -9 ? 'alt' : 'weiter') },
      { nach: 14, mind: 270, pruefe: (d) => (d[2] >= 7 && d[3] >= 0 ? 'neu' : 'alt') },
    ],
  },
  portal: {
    titel: 'Neue Fassung der Seite', basis: 'Kunden', werte: ['Formular angefangen', 'Profil fertig'],
    haupt: 1, bremse: 0, soll: 168, alt: 'Fünf Pflegekräfte, Knopf erst darunter',
    neu: 'Knopf gleich oben, drei Pflegekräfte mit „100 % passend“',
    regel: 'Nach 14 vollen Tagen ist nur bei 10 fertigen Profilen mehr oder 6 weniger Schluss. Sonst entscheiden wir nach 28 Tagen: Neu gewinnt mit mindestens 10 fertigen Profilen mehr. Gezählt wird jeder neue Kunde ab dem Start, auch ohne Cookie-Zustimmung.',
    // Bei ca. 84 Kunden je Hälfte entstehen 5 Profile mehr in ca. 24 von 100 Fällen durch Zufall, 10 mehr in ca. 7. Wer eine
    // ganze Fassung tauscht, soll sich sicherer sein als bei einem Satz (Martin 31.12.2026, vor dem Start festgelegt).
    stufen: [
      { nach: 14, mind: 60, pruefe: (d) => (d[2] >= 10 ? 'neu' : d[2] <= -6 ? 'alt' : 'weiter') },
      { nach: 28, mind: 120, pruefe: (d) => (d[2] >= 10 ? 'neu' : 'alt') },
    ],
  },
};
/**
 * MESSLATTE: was die drei Seiten VOR dem ersten Test geschafft haben (Martin 31.12.2026: „Durchschnittswert und Bestwert, soll
 * immer verankert bleiben, damit wir auch da eine Referenz haben für die 3 Seiten“). Feste Werte in Prozent, NIE ANPASSEN, auch nicht
 * nach einem gewonnenen Test. `schnitt` = 14.11. bis 30.12.2026 (seitdem steht das Portal in der heutigen Form), `best` = die
 * besten Tage am Stück seit September, so viele wie der Test der Seite dauert (7, 14, 28).
 *
 * Gezählt je 100 Google-Besucher (nur dort liegt auch der frühere Nenner sauber vor), im Portal je 100 eigene neue Kunden mit
 * 7 Tagen Zeit. Startseite = jeder Weg in die Fragen (`schritt_1`): Einen Zähler nur für den roten Knopf gibt es erst seit dem
 * 31.12.2026, sein Wert liegt tiefer und darf nicht gegen diese Messlatte gehalten werden. Dafür gibt es `jetztWert`.
 */
export type Messlatte = { was: string; schnitt: number; schnittWann: string; best: number; bestWann: string };
const SCHNITT_WANN = '14.11.–30.12.';
export const MESSLATTE: Record<Seite, Messlatte> = {
  start: { was: 'öffnen die Fragen (jeder Knopf)', schnitt: 40.5, schnittWann: SCHNITT_WANN, best: 50.7, bestWann: '17.–23.10.' },
  kontakt: { was: 'schicken die Anfrage ab', schnitt: 22.3, schnittWann: SCHNITT_WANN, best: 25.7, bestWann: '16.–29.11.' },
  portal: { was: 'füllen das Profil aus', schnitt: 45.4, schnittWann: SCHNITT_WANN, best: 47.6, bestWann: '12.11.–9.12.' },
};
/** So viele Besucher oder Kunden braucht es, bevor „Jetzt“ eine Zahl zeigt. */
const JETZT_AB: Record<Seite, number> = { start: 100, kontakt: 50, portal: 20 };

export const TEST_DER_SEITE = { start: 't1', kontakt: 't2', portal: 't3' } as const;

export type ZaehlerZeile = { tag: string; stunde: number; ereignis: string; variante: string; quelle?: string; anzahl: number };
export type ALead = WLead & { id: string; created_at: string; utm_source?: string | null; gclid?: string | null; gbraid?: string | null; wbraid?: string | null };
export type AEreignis = { lead_id: string | null; event_type: string; created_at: string; metadata: Record<string, unknown> | null };
/** Ein Strich: an diesem Tag, in dieser Hälfte, an dieser Stelle von `Zahlen`. */
export type Strich = { tag: string; haelfte: Haelfte; stelle: number; anzahl: number };

const arm = (wert: unknown, test: string): Haelfte | null => (wert === `${test}_alt` ? 'alt' : wert === `${test}_neu` ? 'neu' : null);

/** Früheste Zeit je Kunde, nur Ereignisse nach `ab`. */
function erste(ereignisse: AEreignis[], ab: Map<string, string>, passt: (e: AEreignis) => boolean): Map<string, string> {
  const zeit = new Map<string, string>();
  for (const e of ereignisse) {
    const start = e.lead_id ? ab.get(e.lead_id) : undefined;
    if (!e.lead_id || !start || e.created_at < start || !passt(e)) continue;
    const bisher = zeit.get(e.lead_id);
    if (!bisher || e.created_at < bisher) zeit.set(e.lead_id, e.created_at);
  }
  return zeit;
}
const GESPEICHERT = (e: AEreignis) => e.event_type === 'patient_data_saved';

/** Anfragen und fertige Profile je Hälfte: neue echte Kunden, jeder einmal, mit der Hälfte seiner ersten Anfrage. `rueckblick`: Profil am Tag der Anfrage. */
function anfragen(leads: ALead[], ereignisse: AEreignis[], haelfteAus: (e: AEreignis) => Haelfte | null, seit: string, stelle: number, rueckblick = false): Strich[] {
  const neu = new Set(leads.filter((l) => istEchterLead(l) && l.created_at >= seit).map((l) => l.id));
  const wer = new Map<string, { zeit: string; haelfte: Haelfte }>();
  for (const e of ereignisse) {
    const haelfte = e.event_type === 'kontakt_variante' && e.lead_id && neu.has(e.lead_id) && e.created_at >= seit ? haelfteAus(e) : null;
    const bisher = wer.get(e.lead_id ?? '');
    if (haelfte && (!bisher || e.created_at < bisher.zeit)) wer.set(e.lead_id!, { zeit: e.created_at, haelfte });
  }
  const fertig = erste(ereignisse, new Map(Array.from(wer, ([id, w]) => [id, w.zeit])), GESPEICHERT);
  return Array.from(wer).flatMap(([id, w]) => [
    { tag: berlinTag(w.zeit), haelfte: w.haelfte, stelle, anzahl: 1 },
    ...(fertig.has(id) ? [{ tag: berlinTag(rueckblick ? w.zeit : fertig.get(id)!), haelfte: w.haelfte, stelle: stelle + 1, anzahl: 1 }] : []),
  ]);
}

/** Kunden im Portal-Test: Zeit und Hälfte der ersten Zuteilung. */
function portalKunden(leads: ALead[], ereignisse: AEreignis[], seit: string) {
  const echt = new Set(leads.filter(istEchterLead).map((l) => l.id));
  const wer = new Map<string, { zeit: string; haelfte: Haelfte }>();
  for (const e of ereignisse) {
    const h = e.metadata?.haelfte;
    if (e.event_type !== PORTAL_EREIGNIS || !e.lead_id || !echt.has(e.lead_id) || e.created_at < seit || (h !== 'alt' && h !== 'neu')) continue;
    const bisher = wer.get(e.lead_id);
    if (!bisher || e.created_at < bisher.zeit) wer.set(e.lead_id, { zeit: e.created_at, haelfte: h });
  }
  return wer;
}

const RECHNER_ZAEHLER = {
  start: { seite_gesehen: 0, startknopf_geklickt: 1 },
  kontakt: { kontaktseite_gesehen: 0, kontaktseite_angefangen: 1 },
} as const;

/** Alle Striche eines Tests. Zeitpunkte aus der Datenbank kommen als ISO in UTC, Vergleiche als Text sind deshalb richtig. */
export function striche(seite: Seite, zaehler: ZaehlerZeile[], leads: ALead[], ereignisse: AEreignis[], stand: { seit: string } = AB_TESTS[TEST_DER_SEITE[seite]]): Strich[] {
  const test = TEST_DER_SEITE[seite];
  const seit = seitZeitpunkt(stand.seit).slice(0, 19);
  if (seite !== 'portal') {
    const stelle: Record<string, number> = RECHNER_ZAEHLER[seite];
    const feld = seite === 'start' ? 'test_arm' : 'test_arm_kontakt';
    return [
      ...zaehler.flatMap((z) => {
        const haelfte = arm(z.variante, test);
        return haelfte && z.ereignis in stelle && z.tag >= stand.seit.slice(0, 10) ? [{ tag: z.tag, haelfte, stelle: stelle[z.ereignis], anzahl: Number(z.anzahl) || 0 }] : [];
      }),
      ...anfragen(leads, ereignisse, (e) => arm(e.metadata?.[feld], test), seit, 2),
    ];
  }
  const wer = portalKunden(leads, ereignisse, seit);
  const ab = new Map(Array.from(wer, ([id, w]) => [id, w.zeit] as const));
  // Angefangen = erste Antwort gewählt oder eine Seite weiter; bloßes Berühren beim Scrollen zählt nicht.
  const angefangen = erste(ereignisse, ab, (e) => GESPEICHERT(e)
    || (e.event_type === 'feld_gewaehlt' && e.metadata?.vor_speichern !== false)
    || (e.event_type === 'patient_form_step' && Number(e.metadata?.step) >= 1));
  const fertig = erste(ereignisse, ab, GESPEICHERT);
  return Array.from(wer).flatMap(([id, w]) => [w.zeit, angefangen.get(id), fertig.get(id)]
    .flatMap((zeit, stelle) => (zeit ? [{ tag: berlinTag(zeit), haelfte: w.haelfte, stelle, anzahl: 1 }] : [])));
}

const WOCHE_MS = 7 * 86400_000;
const vonGoogle = (l: ALead) => String(l.utm_source ?? '').toLowerCase() === 'google' || Boolean(l.gclid || l.gbraid || l.wbraid);

/** Der Wert von heute, gezählt wie die MESSLATTE: beide Hälften zusammen seit dem Start des Tests, in Prozent. null = noch zu wenige. */
export function jetztWert(seite: Seite, zaehler: ZaehlerZeile[], leads: ALead[], ereignisse: AEreignis[], jetzt: Date, stand: { seit: string } = AB_TESTS[TEST_DER_SEITE[seite]]): number | null {
  const test = TEST_DER_SEITE[seite];
  const seit = seitZeitpunkt(stand.seit).slice(0, 19);
  const google = (ereignis: string) => zaehler.filter((z) => z.ereignis === ereignis && z.quelle === 'google' && arm(z.variante, test) && z.tag >= stand.seit.slice(0, 10))
    .reduce((n, z) => n + (Number(z.anzahl) || 0), 0);
  let basis: number, treffer: number;
  if (seite === 'start') {
    [basis, treffer] = [google('seite_gesehen'), google('schritt_1')];
  } else if (seite === 'kontakt') {
    basis = google('kontaktseite_gesehen');
    treffer = anfragen(leads.filter(vonGoogle), ereignisse, (e) => arm(e.metadata?.test_arm_kontakt, test), seit, 0).filter((s) => s.stelle === 0).length;
  } else {
    // Nur wer seine 7 Tage hatte, sonst drückten die Kunden von heute den Wert.
    const reif = Array.from(portalKunden(leads, ereignisse, seit)).filter(([, w]) => jetzt.getTime() - Date.parse(w.zeit) >= WOCHE_MS);
    const fertig = erste(ereignisse, new Map(reif.map(([id, w]) => [id, w.zeit])), GESPEICHERT);
    basis = reif.length;
    treffer = reif.filter(([id, w]) => fertig.has(id) && Date.parse(fertig.get(id)!) - Date.parse(w.zeit) <= WOCHE_MS).length;
  }
  return basis >= JETZT_AB[seite] ? (treffer / basis) * 100 : null;
}

/** Stand am Ende jedes Tages von `von` bis `bis`. */
export function jeTag(alle: Strich[], werte: number, von: string, bis: string): Omit<TagStand, 'urteil'>[] {
  const summe = { alt: Array(werte + 1).fill(0) as Zahlen, neu: Array(werte + 1).fill(0) as Zahlen };
  const tage: Omit<TagStand, 'urteil'>[] = [];
  for (let tag = von; tag <= bis; tag = tagPlus(tag, 1)) {
    for (const s of alle) if (s.tag === tag) summe[s.haelfte][s.stelle] += s.anzahl;
    tage.push({ tag, alt: [...summe.alt], neu: [...summe.neu] });
  }
  return tage;
}

export type Verlauf = {
  tage: TagStand[]; ergebnis: 'neu' | 'alt' | null;
  /** Letzter Tag, der in die nächste Prüfung eingeht, und in die letzte. */
  bis: string; ende: string;
};
/** Wendet die Regel an. Der laufende Tag ist nie zu Ende, entschieden wird deshalb frühestens am Morgen danach. */
export function verlauf(plan: Plan, tage: Omit<TagStand, 'urteil'>[], heute: string): Verlauf {
  let stufe = 0;
  const fertig: TagStand[] = [];
  for (const [volle, t] of Array.from(tage.entries())) {
    const s = plan.stufen[stufe];
    let urteil: Urteil = volle === 0 ? 'start' : 'weiter';
    if (t.tag < heute && volle >= s.nach && t.alt[0] + t.neu[0] >= s.mind) {
      urteil = s.pruefe(t.neu.map((n, i) => n - t.alt[i]));
      if (urteil === 'weiter') stufe += 1;
    }
    fertig.push({ ...t, urteil });
    if (urteil === 'neu' || urteil === 'alt') return { tage: fertig, ergebnis: urteil, bis: t.tag, ende: t.tag };
  }
  const nach = (s: Stufe) => { const ziel = tage.length ? tagPlus(tage[0].tag, s.nach) : heute; return ziel < heute ? heute : ziel; };
  return { tage: fertig, ergebnis: null, bis: nach(plan.stufen[stufe]), ende: nach(plan.stufen[plan.stufen.length - 1]) };
}

/** Test vom September: Kontaktdaten in drei Schritten. Gezählt wie damals ab dem 19.09. 11 Uhr bis zum 24.09. 16 Uhr. */
export const SEPTEMBER = { von: '2026-09-19', bis: '2026-09-24', abStunde: 11, vorStunde: 16 };
export function septemberTest(zaehler: ZaehlerZeile[], leads: ALead[], ereignisse: AEreignis[]): Omit<TagStand, 'urteil'>[] {
  const { von, bis, abStunde, vorStunde } = SEPTEMBER;
  const seit = '2026-09-19T09:00:00', ende = '2026-09-24T14:00:00'; // Sommerzeit
  const haelfte = (v: unknown): Haelfte | null => (v === 'alt' ? 'alt' : v === 'stufen' ? 'neu' : null);
  const alle: Strich[] = [
    ...zaehler.flatMap((z) => {
      const h = haelfte(z.variante);
      const drin = z.tag >= von && z.tag <= bis && !(z.tag === von && z.stunde < abStunde) && !(z.tag === bis && z.stunde >= vorStunde);
      return h && drin && z.ereignis === 'schritt_1' ? [{ tag: z.tag, haelfte: h, stelle: 0, anzahl: Number(z.anzahl) || 0 }] : [];
    }),
    ...anfragen(leads.filter((l) => l.created_at < ende), ereignisse.filter((e) => e.created_at < ende || GESPEICHERT(e)),
      (e) => (e.metadata?.ablauf === 'alt' ? haelfte(e.metadata?.variante) : null), seit, 1, true),
  ];
  return jeTag(alle, 2, von, bis);
}
