/*
 * Supabase-Attrappe für die Tests des Partnerprogramms (Registry #176): Tabellen als Listen im
 * Speicher, genau die Kettenglieder, die lib/partner-server.ts und die Routen benutzen. Eindeutige
 * Spalten liefern wie Postgres den Fehler 23505 — damit lassen sich „erster Partner gewinnt“ und
 * „Token nur einmal“ prüfen. Nur für Tests (Święta zasada 1: nie aus src/ importieren).
 */
import { randomUUID } from 'node:crypto';

type Zeile = Record<string, unknown>;
export type FakeDb = {
  tabellen: Record<string, Zeile[]>;
  zugriffe: Array<{ tabelle: string; art: string; daten?: unknown }>;
  /** Diese Tabelle antwortet nur mit Fehlern (Ausfall simulieren). */
  kaputt?: string | null;
  /** Wie PostgREST max-rows: jede Antwort höchstens so viele Zeilen, ohne Fehler (Registry #47). */
  maxZeilen?: number | null;
};

/** Eindeutige Spalten je Tabelle (wie die Migration). `lower:` = ohne Groß/klein. */
const EINDEUTIG: Record<string, string[]> = {
  partners: ['lower:email', 'code'],
  partner_login_tokens: ['token_hash'],
  partner_referrals: ['lead_id', 'kennung'],
  partner_payouts: ['referral_id'],
};

const STANDARD: Record<string, () => Zeile> = {
  partners: () => ({ id: randomUUID(), code: null, status: 'wartet', email_bestaetigt_am: null, freigeschaltet_am: null, gesperrt_am: null, sperr_grund: null, notiz: null, sitzung_version: 1, erstellt_am: new Date().toISOString(), aktualisiert_am: new Date().toISOString() }),
  partner_login_tokens: () => ({ id: randomUUID(), erstellt_am: new Date().toISOString(), verwendet_am: null }),
  partner_clicks: () => ({ id: Math.floor(Math.random() * 1e9), at: new Date().toISOString(), test: false }),
  partner_referrals: () => ({ id: randomUUID(), gebucht_manuell_am: null, vier_wochen_manuell_am: null, team_gespraech_am: null, notiz: null, benachrichtigt_am: null, erstellt_am: new Date().toISOString() }),
  partner_payouts: () => ({ id: randomUUID(), status: 'freigegeben', freigegeben_am: new Date().toISOString(), ausgezahlt_am: null, referenz: null, notiz: null, benachrichtigt_am: null }),
  lead_events: () => ({ id: randomUUID(), created_at: new Date().toISOString() }),
};

function ilikeTrifft(wert: unknown, muster: string): boolean {
  const roh = muster.replace(/\\([%_\\])/g, '$1');
  return typeof wert === 'string' && wert.toLowerCase() === roh.toLowerCase();
}

export function neueFakeDb(start: Record<string, Zeile[]> = {}): FakeDb {
  const tabellen: Record<string, Zeile[]> = {};
  for (const [t, z] of Object.entries(start)) tabellen[t] = z.map((x) => ({ ...x }));
  return { tabellen, zugriffe: [] };
}

function verstoss(db: FakeDb, tabelle: string, zeile: Zeile, ausser?: Zeile): { code: string; message: string; details: string } | null {
  for (const regel of EINDEUTIG[tabelle] ?? []) {
    const lower = regel.startsWith('lower:');
    const spalte = lower ? regel.slice(6) : regel;
    const w = zeile[spalte];
    if (w === null || w === undefined) continue;
    const gleich = (db.tabellen[tabelle] ?? []).find((z) => z !== ausser && (lower ? String(z[spalte]).toLowerCase() === String(w).toLowerCase() : z[spalte] === w));
    if (gleich) return { code: '23505', message: `duplicate key value violates unique constraint "${tabelle}_${spalte}_key"`, details: `Key (${spalte})=(${String(w)}) already exists.` };
  }
  return null;
}

export function fakeClient(db: FakeDb) {
  return {
    from(tabelle: string) {
      db.tabellen[tabelle] ??= [];
      let art: 'select' | 'insert' | 'update' | 'delete' = 'select';
      let daten: Zeile | Zeile[] | undefined;
      let zaehlen = false;
      let nurKopf = false;
      let grenze: number | null = null;
      let von = 0;
      const filter: Array<(z: Zeile) => boolean> = [];
      const k: Record<string, unknown> = {};
      const kette = () => k;

      k.select = (_spalten?: string, opt?: { count?: string; head?: boolean }) => {
        if (opt?.count) zaehlen = true;
        if (opt?.head) nurKopf = true;
        return k;
      };
      k.eq = (s: string, w: unknown) => { filter.push((z) => z[s] === w); return k; };
      k.neq = (s: string, w: unknown) => { filter.push((z) => z[s] !== w); return k; };
      k.is = (s: string, w: unknown) => { filter.push((z) => (w === null ? z[s] === null || z[s] === undefined : z[s] === w)); return k; };
      k.in = (s: string, w: unknown[]) => { filter.push((z) => w.includes(z[s])); return k; };
      k.gte = (s: string, w: string) => { filter.push((z) => String(z[s]) >= w); return k; };
      k.lt = (s: string, w: string) => { filter.push((z) => String(z[s]) < w); return k; };
      k.ilike = (s: string, w: string) => { filter.push((z) => ilikeTrifft(z[s], w)); return k; };
      k.order = kette;
      k.limit = (n: number) => { grenze = n; return k; };
      k.range = (a: number, b: number) => { von = a; grenze = b - a + 1; return k; };
      k.insert = (d: Zeile | Zeile[]) => { art = 'insert'; daten = d; return k; };
      k.update = (d: Zeile) => { art = 'update'; daten = d; return k; };
      k.delete = () => { art = 'delete'; return k; };

      const ausfuehren = (): { data: unknown; error: unknown; count?: number } => {
        if (db.kaputt === tabelle) return { data: null, error: { message: `${tabelle}: Datenbank nicht erreichbar` } };
        const liste = db.tabellen[tabelle];
        if (art === 'insert') {
          db.zugriffe.push({ tabelle, art, daten });
          const neu: Zeile[] = [];
          for (const d of Array.isArray(daten) ? daten : [daten as Zeile]) {
            const zeile = { ...(STANDARD[tabelle]?.() ?? { id: randomUUID() }), ...d };
            const fehler = verstoss(db, tabelle, zeile);
            if (fehler) return { data: null, error: fehler };
            liste.push(zeile);
            neu.push(zeile);
          }
          return { data: neu, error: null };
        }
        const treffer = liste.filter((z) => filter.every((f) => f(z)));
        if (art === 'update') {
          db.zugriffe.push({ tabelle, art, daten });
          for (const z of treffer) {
            const probe = { ...z, ...(daten as Zeile) };
            const fehler = verstoss(db, tabelle, probe, z);
            if (fehler) return { data: null, error: fehler };
          }
          for (const z of treffer) Object.assign(z, daten as Zeile);
          return { data: treffer.map((z) => ({ ...z })), error: null };
        }
        if (art === 'delete') {
          db.tabellen[tabelle] = liste.filter((z) => !treffer.includes(z));
          return { data: treffer, error: null };
        }
        let seite = treffer.slice(von, grenze === null ? undefined : von + grenze).map((z) => ({ ...z }));
        if (db.maxZeilen) seite = seite.slice(0, db.maxZeilen);
        return { data: nurKopf ? null : seite, error: null, ...(zaehlen ? { count: treffer.length } : {}) };
      };

      k.maybeSingle = async () => {
        const r = ausfuehren();
        if (r.error) return r;
        const d = r.data as Zeile[] | null;
        return { data: d && d.length ? d[0] : null, error: null };
      };
      k.single = async () => {
        const r = ausfuehren();
        if (r.error) return r;
        const d = r.data as Zeile[] | null;
        return d && d.length === 1 ? { data: d[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'keine eindeutige Zeile' } };
      };
      k.then = (ok: (v: unknown) => unknown, nok?: (e: unknown) => unknown) => Promise.resolve(ausfuehren()).then(ok, nok);
      return k;
    },
  };
}
