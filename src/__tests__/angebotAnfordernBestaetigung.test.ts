// @vitest-environment node
/**
 * POST /api/angebot-anfordern mit der Bestätigungs-Schranke (Registry #207), geprüft am ECHTEN Handler.
 *
 * Was echt läuft:
 * - der Handler selbst (`project 3/app/api/angebot-anfordern/route.ts`),
 * - `leadMitPortal` aus `lib/lead-management.ts` (die Abfrage IST die Schranke, deshalb nicht ersetzt),
 * - `bestaetigungPruefen` aus `lib/rechner-bestaetigung-server.ts` samt `mailAbmeldungAufheben` — gegen eine
 *   Supabase-Attrappe, in der `lead_code_pruefen` so nachgebaut ist wie in der Migration 20261215210000,
 * - die Vorlage `getRechnerBestaetigungTemplate` aus `lib/email.ts` (Code und Link stehen also wirklich in der Mail).
 *
 * Was ersetzt ist:
 * - `findOrCreateLead` und `logEvent`: Der Test beweist, dass der Lead VOR der Bestätigung nicht angefasst wird —
 *   dafür muss der Aufruf zählbar sein; die echte Funktion (Mamamia-Abgleich, Token-Erzeugung) gehört nicht hierher.
 * - `sendEmail` (kein Versand), `scheduleEmail`/`flushScheduledEmails`, `holeBewertungsStand`, `withMem`,
 *   `PORTAL_BASIS`, `kundenEmpfaenger`, `next/server`, `@supabase/supabase-js` (beide Auflösungswege, wie
 *   leadRegenerateAlterToken.test.ts: lokal liegt project 3/node_modules, in CI nicht).
 *
 * Zweiter Teil: `bestaetigungPruefen` direkt mit böswilligen Abfolgen. Die Fälle, die in der ersten Fassung als
 * `AUFFÄLLIG` markiert waren (Abmeldung ohne Einwilligung aufgehoben, Lesefehler lässt durch, Tippfehler verschickt
 * neuen Code, gleichzeitige Anfragen = zwei Mails, Versand wirft), sind behoben — die Tests halten das neue Verhalten fest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { nextServer, sendEmail, findOrCreateLead, logEvent, scheduleEmail } = vi.hoisted(() => ({
  nextServer: () => ({
    NextResponse: {
      json(body: unknown, init?: { status?: number }) { return { body, status: init?.status ?? 200 }; },
    },
  }),
  sendEmail: vi.fn(),
  findOrCreateLead: vi.fn(),
  logEvent: vi.fn(),
  scheduleEmail: vi.fn(),
}));

vi.mock('next/server', () => nextServer());
vi.mock('../../project 3/node_modules/next/server', () => nextServer());
vi.mock('@/lib/memlog', () => ({ withMem: (_n: string, fn: unknown) => fn }));
vi.mock('@/lib/portal-url', () => ({ PORTAL_BASIS: 'https://kundenportal.test', appendJobParam: (u: string) => u }));
vi.mock('@/lib/empfaenger', () => ({ kundenEmpfaenger: () => ({ to: 'kunde@example.com', cc: [] }) }));
vi.mock('@/lib/bewertungen-stand', () => ({ holeBewertungsStand: async () => ({ schnitt: '4,9', anzahl: 126 }) }));
vi.mock('@/lib/lead-mails', () => ({ scheduleEmail, flushScheduledEmails: () => undefined }));
vi.mock('@/lib/email', async () => {
  const echt = await import('../../project 3/lib/email');
  return {
    ...echt,
    sendEmail,
    getTeamNotificationTemplate: () => ({ subject: 'team', html: 'team', text: 'team' }),
  };
});
vi.mock('@/lib/lead-management', async () => {
  const echt = await import('../../project 3/lib/lead-management');
  return { ...echt, findOrCreateLead, logEvent };
});
vi.mock('@/lib/rechner-bestaetigung-server', async () => import('../../project 3/lib/rechner-bestaetigung-server'));
vi.mock('@/lib/rechner-bestaetigung', async () => import('../../project 3/lib/rechner-bestaetigung'));
vi.mock('@/lib/wieder-oeffnen', async () => import('../../project 3/lib/wieder-oeffnen'));
vi.mock('@/lib/calculation', async () => import('../../project 3/lib/calculation'));
vi.mock('@/lib/portal-schutz', async () => import('../../project 3/lib/portal-schutz'));
vi.mock('@/lib/lead-quelle', async () => import('../../project 3/lib/lead-quelle'));
vi.mock('@/lib/fb-kontakt', async () => import('../../project 3/lib/fb-kontakt'));
vi.mock('@/lib/rechner-los', async () => import('../../project 3/lib/rechner-los'));
vi.mock('@/lib/meta-klick', async () => import('../../project 3/lib/meta-klick'));
vi.mock('@/lib/lead-alarm', async () => import('../../project 3/lib/lead-alarm'));
vi.mock('@/lib/website-einstieg', async () => import('../../project 3/lib/website-einstieg'));
vi.mock('@/lib/live-kraft', async () => import('../../project 3/lib/live-kraft'));

// ─── Supabase-Attrappe: ein gemeinsamer Speicher für Route, leadMitPortal und bestaetigungPruefen ───
type Zeile = Record<string, any>;
let tabellen: Record<string, Zeile[]>;
let leseFehler: Record<string, { message: string } | null>;
let schreibFehler: Record<string, { message: string } | null>;
let rpcAufrufe: number;

function kette(tabelle: string) {
  const filter: [string, string, unknown][] = [];
  let art: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  let daten: any;
  let ordnung: { s: string; auf: boolean } | null = null;
  let grenze: number | null = null;
  const rows = () => (tabellen[tabelle] ??= []);
  const trifft = (z: Zeile) => filter.every(([op, s, w]) =>
    op === 'eq' ? z[s] === w : op === 'is' ? (z[s] ?? null) === w : String(z[s]) >= String(w));
  const lauf = () => {
    if (art === 'select') {
      if (leseFehler[tabelle]) return { data: null, error: leseFehler[tabelle] };
      let r = rows().filter(trifft).map((z) => ({ ...z }));
      if (ordnung) {
        const { s, auf } = ordnung;
        r = r.sort((a, b) => (String(a[s]) < String(b[s]) ? -1 : 1) * (auf ? 1 : -1));
      }
      if (grenze !== null) r = r.slice(0, grenze);
      return { data: r, error: null };
    }
    if (schreibFehler[tabelle]) return { data: null, error: schreibFehler[tabelle] };
    if (art === 'insert') {
      for (const d of Array.isArray(daten) ? daten : [daten]) {
        rows().push({ id: `${tabelle}-${rows().length + 1}`, created_at: new Date().toISOString(), ...d });
      }
      return { data: null, error: null };
    }
    if (art === 'upsert') {
      const i = rows().findIndex((z) => z.lead_id === daten.lead_id);
      if (i >= 0) rows()[i] = { ...daten }; else rows().push({ ...daten });
      return { data: null, error: null };
    }
    if (art === 'update') { rows().filter(trifft).forEach((z) => Object.assign(z, daten)); return { data: null, error: null }; }
    tabellen[tabelle] = rows().filter((z) => !trifft(z));
    return { data: null, error: null };
  };
  const k: Zeile = {};
  k.select = () => k;
  k.eq = (s: string, w: unknown) => { filter.push(['eq', s, w]); return k; };
  k.is = (s: string, w: unknown) => { filter.push(['is', s, w]); return k; };
  k.gte = (s: string, w: unknown) => { filter.push(['gte', s, w]); return k; };
  k.order = (s: string, o?: { ascending?: boolean }) => { ordnung = { s, auf: o?.ascending !== false }; return k; };
  k.limit = (n: number) => { grenze = n; return k; };
  for (const m of ['insert', 'upsert', 'update'] as const) k[m] = (d: unknown) => { art = m; daten = d; return k; };
  k.delete = () => { art = 'delete'; return k; };
  k.maybeSingle = async () => { const r = lauf(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }; };
  k.then = (ok: (v: unknown) => unknown, nok?: (e: unknown) => unknown) => Promise.resolve(lauf()).then(ok, nok);
  return k;
}
/** `lead_code_pruefen` wie in der Migration: Zähler zuerst, dann Ablauf, Sperre (>5), Vergleich, Löschen. */
async function rpc(fn: string, a: { p_lead_id: string; p_hash: string; p_gueltig_sek?: number; p_sperre_sek?: number; p_anfrage?: unknown }) {
  // `lead_code_anlegen` wie in der Migration: einfügen oder überschreiben, aber nur wenn der alte Code älter
  // als die Sperre ist — sonst `false` (ein Statement, also auch bei gleichzeitigen Anfragen nur ein Gewinner).
  if (fn === 'lead_code_anlegen') {
    if (schreibFehler.lead_bestaetigungscodes) return { data: null, error: schreibFehler.lead_bestaetigungscodes };
    const liste = (tabellen.lead_bestaetigungscodes ??= []);
    const alt = liste.find((r) => r.lead_id === a.p_lead_id);
    if (alt && new Date(alt.created_at).getTime() >= Date.now() - (a.p_sperre_sek ?? 0) * 1000) {
      if (a.p_anfrage != null) alt.anfrage = a.p_anfrage;
      return { data: false, error: null };
    }
    const neu = {
      lead_id: a.p_lead_id, code_hash: a.p_hash, versuche: 0, created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + (a.p_gueltig_sek ?? 0) * 1000).toISOString(), anfrage: a.p_anfrage ?? null,
    };
    if (alt) Object.assign(alt, neu); else liste.push(neu);
    return { data: true, error: null };
  }
  rpcAufrufe++;
  if (fn !== 'lead_code_pruefen') return { data: null, error: { message: `unbekannte rpc ${fn}` } };
  if (leseFehler.rpc) return { data: null, error: leseFehler.rpc };
  const z = (tabellen.lead_bestaetigungscodes ??= []).find((r) => r.lead_id === a.p_lead_id);
  if (!z) return { data: 'kein_code', error: null };
  z.versuche += 1;
  if (new Date(z.expires_at).getTime() < Date.now()) return { data: 'abgelaufen', error: null };
  if (z.versuche > 5) return { data: 'gesperrt', error: null };
  if (z.code_hash !== a.p_hash) return { data: 'falsch', error: null };
  tabellen.lead_bestaetigungscodes = tabellen.lead_bestaetigungscodes.filter((r) => r !== z);
  return { data: 'ok', error: null };
}
function fakeDb() { return { from: (t: string) => kette(t), rpc }; }
function supabaseAttrappe() { return { createClient: () => fakeDb() }; }
vi.mock('@supabase/supabase-js', () => supabaseAttrappe());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supabaseAttrappe());

// Vor den (hochgezogenen) Importen: die Route legt den Supabase-Client beim Laden an.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key-test-0000';
  delete process.env.PORTAL_TESTPHASE;
  delete process.env.ALARM_RECIPIENTS;
});

import { POST } from '../../project 3/app/api/angebot-anfordern/route';
import { bestaetigungPruefen, codeHash } from '../../project 3/lib/rechner-bestaetigung-server';
import { codeSauber } from '../../project 3/lib/rechner-bestaetigung';

const LEAD_ID = '11111111-2222-3333-4444-555555555555';
const TOKEN = 'GEHEIMERPORTALTOKEN0000000000000';
const EMAIL = 'kunde@example.com';
const START = new Date('2026-12-15T18:00:00.000Z');

type Antwort = { status: number; body: Record<string, any> };
const basisBody = () => ({
  vorname: 'Erika Muster',
  email: EMAIL,
  telefon: '0170 1234567',
  careStartTiming: 'sofort',
  acceptPrivacy: true,
  kalkulation: { bruttopreis: 3000, eigenanteil: 1500, formularDaten: { betreuung_fuer: '1-person', pflegegrad: 3 } },
});
const senden = async (extra: Record<string, unknown> = {}): Promise<Antwort> => {
  const a = await (POST as unknown as (r: unknown) => Promise<Antwort>)({
    json: async () => ({ ...basisBody(), ...extra }),
    headers: { get: () => null },
  });
  await new Promise((r) => setTimeout(r, 0)); // Hintergrund-Promises (Team-Mail) auslaufen lassen
  return a;
};
const portalLead = (over: Zeile = {}): Zeile => ({
  id: LEAD_ID, email: EMAIL, token: TOKEN, status: 'angebot_requested', vorname: 'Erika', nachname: 'Muster',
  anrede: 'Frau', anrede_text: 'Frau', source: 'rechner', vermittler: null, kalkulation: {},
  token_expires_at: '2099-01-01T00:00:00.000Z', created_at: '2026-11-01T10:00:00.000Z', ...over,
});
const mailsAn = (adresse: string) => sendEmail.mock.calls.filter((c) => c[0] === adresse);
const codeAusMail = (call: unknown[]) => {
  const m = /Bestätigungscode: (\d{4})/.exec((call[1] as { subject: string }).subject);
  if (!m) throw new Error('kein Code im Betreff');
  return m[1];
};
const ereignisTypen = () => (tabellen.lead_events ?? []).map((e) => e.event_type);
const spaeter = (sek: number) => vi.setSystemTime(new Date(Date.now() + sek * 1000));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  tabellen = { leads: [portalLead()], lead_events: [], lead_bestaetigungscodes: [] };
  leseFehler = {};
  schreibFehler = {};
  rpcAufrufe = 0;
  sendEmail.mockReset();
  sendEmail.mockImplementation(async () => ({ success: true }));
  findOrCreateLead.mockReset();
  findOrCreateLead.mockImplementation(async () => ({
    lead: { ...tabellen.leads[0] }, isNew: false, isUpgrade: false, kalkulationChanged: true,
  }));
  logEvent.mockReset();
  logEvent.mockImplementation(async () => undefined);
  scheduleEmail.mockReset();
  scheduleEmail.mockImplementation(async () => ({ success: true }));
  delete process.env.ALARM_RECIPIENTS;
});
afterEach(() => { vi.useRealTimers(); });

describe('Route: bestehendes Kundenportal, Schranke vor findOrCreateLead', () => {
  it('(a) ohne Code: 200 + gesendet, KEIN Token, KEIN findOrCreateLead, genau eine Mail mit Code + Link', async () => {
    const a = await senden();
    expect(a.status).toBe(200);
    expect(a.body).toEqual({ success: false, bestaetigung: { status: 'gesendet' } });
    const json = JSON.stringify(a.body);
    expect(json).not.toContain(TOKEN);
    expect(json).not.toContain('portalUrl');
    expect(json).not.toContain(LEAD_ID);
    expect(findOrCreateLead).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
    expect(scheduleEmail).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [an, tpl] = sendEmail.mock.calls[0] as [string, { html: string; text: string; subject: string }];
    expect(an).toBe(EMAIL);
    const code = codeAusMail(sendEmail.mock.calls[0]);
    expect(code).toMatch(/^\d{4}$/);
    expect(tpl.text).toContain(code);
    expect(tpl.html).toContain(`token=${TOKEN}&m=best`);
    expect(tpl.text).toContain(`https://kundenportal.test/?token=${TOKEN}&m=best`);
    // In der Datenbank nur der Hash, nie der Klartext.
    expect(tabellen.lead_bestaetigungscodes).toHaveLength(1);
    expect(JSON.stringify(tabellen.lead_bestaetigungscodes)).not.toContain(`"${code}"`);
    // Lead unverändert (Name/Telefon/Kalkulation des Absenders NICHT übernommen).
    expect(tabellen.leads[0]).toEqual(portalLead());
    expect(ereignisTypen()).toEqual(['rechner_bestaetigung_gesendet']);
  });

  it('folge_einsatz ist ebenfalls ein Portal-Status', async () => {
    tabellen.leads = [portalLead({ status: 'folge_einsatz' })];
    const a = await senden();
    expect(a.body.bestaetigung.status).toBe('gesendet');
    expect(findOrCreateLead).not.toHaveBeenCalled();
  });

  it('(b) falscher Code: code_falsch, kein findOrCreateLead, kein Token', async () => {
    await senden();
    const code = codeAusMail(sendEmail.mock.calls[0]);
    const falsch = code === '0000' ? '1111' : '0000';
    const a = await senden({ bestaetigungscode: falsch });
    expect(a.body).toEqual({ success: false, bestaetigung: { status: 'code_falsch' } });
    expect(findOrCreateLead).not.toHaveBeenCalled();
    expect(JSON.stringify(a.body)).not.toContain(TOKEN);
    expect(sendEmail).toHaveBeenCalledTimes(1); // kein zweiter Code
  });

  it('(c) richtiger Code: normaler Ablauf mit Token + portalUrl, findOrCreateLead genau einmal', async () => {
    await senden();
    const code = codeAusMail(sendEmail.mock.calls[0]);
    sendEmail.mockClear();
    const a = await senden({ bestaetigungscode: code });
    expect(a.status).toBe(200);
    expect(a.body.success).toBe(true);
    expect(a.body.token).toBe(TOKEN);
    expect(a.body.portalUrl).toBe(`https://kundenportal.test/?token=${TOKEN}`);
    expect(findOrCreateLead).toHaveBeenCalledTimes(1);
    expect(findOrCreateLead.mock.calls[0][0]).toBe(EMAIL);
    expect(ereignisTypen()).toContain('rechner_bestaetigung_ok');
    expect(tabellen.lead_bestaetigungscodes).toHaveLength(0); // Code verbraucht
    expect(mailsAn(EMAIL)).toHaveLength(0); // keine weitere Bestätigungsmail
    // Derselbe Code ein zweites Mal: verbraucht ⇒ wieder Schranke, kein Token.
    findOrCreateLead.mockClear();
    const b = await senden({ bestaetigungscode: code });
    expect(b.body).toEqual({ success: false, bestaetigung: { status: 'code_abgelaufen' } });
    expect(findOrCreateLead).not.toHaveBeenCalled();
  });

  it('(d) abgemeldeter Lead ohne mailsErlauben: einwilligung_noetig, KEINE Mail; mit mailsErlauben: Mail', async () => {
    tabellen.lead_events.push({ id: 'u1', lead_id: LEAD_ID, event_type: 'email_unsubscribed', created_at: '2026-12-01T00:00:00Z', metadata: {} });
    const a = await senden();
    expect(a.body).toEqual({ success: false, bestaetigung: { status: 'einwilligung_noetig' } });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(tabellen.lead_bestaetigungscodes).toHaveLength(0);
    // mailsErlauben nur als echtes true — "true" als Text zählt nicht.
    const s = await senden({ mailsErlauben: 'true' });
    expect(s.body.bestaetigung.status).toBe('einwilligung_noetig');
    expect(sendEmail).not.toHaveBeenCalled();

    const b = await senden({ mailsErlauben: true });
    expect(b.body.bestaetigung.status).toBe('gesendet');
    expect(mailsAn(EMAIL)).toHaveLength(1);
    const gesendet = tabellen.lead_events.find((e) => e.event_type === 'rechner_bestaetigung_gesendet');
    expect(gesendet?.metadata.einwilligung).toMatchObject({ quelle: 'kostenrechner', bestaetigt: false });
    // Abmeldung bleibt bestehen, bis der Code kommt.
    expect(ereignisTypen()).toContain('email_unsubscribed');

    const code = codeAusMail(sendEmail.mock.calls[0]);
    const c = await senden({ bestaetigungscode: code });
    expect(c.body.success).toBe(true);
    expect(ereignisTypen()).not.toContain('email_unsubscribed');
    expect(ereignisTypen()).toEqual(expect.arrayContaining(['email_unsubscribed_aufgehoben', 'mail_einwilligung_erneut']));
  });

  it.each([
    ['kein Lead', [] as Zeile[]],
    ['info_requested', [portalLead({ status: 'info_requested' })]],
    ['manuell_pruefen', [portalLead({ status: 'manuell_pruefen' })]],
    ['nicht_interessiert', [portalLead({ status: 'nicht_interessiert' })]],
    ['vertrag_abgeschlossen', [portalLead({ status: 'vertrag_abgeschlossen' })]],
    ['betreuung_beauftragt', [portalLead({ status: 'betreuung_beauftragt' })]],
    // Nur der NEUESTE Lead zählt (wie in findOrCreateLead): älterer Portal-Lead + neuerer geschlossener.
    ['neuester geschlossen, älterer mit Portal', [
      portalLead({ id: 'alt', created_at: '2026-10-01T00:00:00Z' }),
      portalLead({ id: 'neu', status: 'nicht_interessiert', created_at: '2026-12-01T00:00:00Z' }),
    ]],
  ])('(e) %s: Schranke greift nicht, Ablauf unverändert', async (_name, leads) => {
    tabellen.leads = leads;
    findOrCreateLead.mockImplementation(async () => ({
      lead: portalLead({ id: 'neu-lead', token: 'NEUERTOKEN' }), isNew: true, isUpgrade: false, kalkulationChanged: false,
    }));
    const a = await senden();
    expect(a.body.success).toBe(true);
    expect(a.body.token).toBe('NEUERTOKEN');
    expect(findOrCreateLead).toHaveBeenCalledTimes(1);
    expect(mailsAn(EMAIL)).toHaveLength(0);
    expect(tabellen.lead_bestaetigungscodes).toHaveLength(0);
  });

  it('(e) andere Schreibweise der Adresse: Schranke greift nicht (eq ist exakt — findOrCreateLead aber auch)', async () => {
    findOrCreateLead.mockImplementation(async () => ({
      lead: portalLead({ id: 'neu-lead', token: 'NEUERTOKEN' }), isNew: true, isUpgrade: false, kalkulationChanged: false,
    }));
    const a = await senden({ email: 'Kunde@Example.com' });
    expect(a.body.success).toBe(true);
    expect(findOrCreateLead.mock.calls[0][0]).toBe('Kunde@Example.com');
  });

  it('(f) Vermittler-Lead: nicht_moeglich, keine Mail, kein Code', async () => {
    tabellen.leads = [portalLead({ vermittler: 'pflegena' })];
    const a = await senden();
    expect(a.body).toEqual({ success: false, bestaetigung: { status: 'nicht_moeglich' } });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(tabellen.lead_bestaetigungscodes).toHaveLength(0);
    expect(findOrCreateLead).not.toHaveBeenCalled();
  });

  it('(f) Vermittler-Lead MIT Code: ebenfalls nicht_moeglich, die Code-Prüfung läuft gar nicht', async () => {
    tabellen.leads = [portalLead({ vermittler: 'pflegena' })];
    const a = await senden({ bestaetigungscode: '1234' });
    expect(a.body.bestaetigung.status).toBe('nicht_moeglich');
    expect(rpcAufrufe).toBe(0);
    expect(findOrCreateLead).not.toHaveBeenCalled();
  });

  it('(g) Lesefehler in leadMitPortal: 500, kein Token, kein Lead, keine Bestätigungsmail; Alarm nur mit Empfängern', async () => {
    leseFehler.leads = { message: 'boom' };
    const a = await senden();
    expect(a.status).toBe(500);
    expect(a.body.error).toBe('Fehler bei Angebotsanforderung');
    expect(a.body.details).toBe('leadMitPortal: boom'); // Datenbank-Meldung geht an den Browser
    expect(JSON.stringify(a.body)).not.toContain(TOKEN);
    expect(findOrCreateLead).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();

    process.env.ALARM_RECIPIENTS = 'alarm@primundus.test';
    const b = await senden();
    expect(b.status).toBe(500);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [an, , , opt] = sendEmail.mock.calls[0] as [string[], unknown, unknown, { replyTo: string }];
    expect(an).toEqual(['alarm@primundus.test']);
    expect(opt.replyTo).toBe(EMAIL);
    expect(findOrCreateLead).not.toHaveBeenCalled();
  });

  it('(g2) RPC-Fehler bei der Code-Prüfung: fehler, kein Token', async () => {
    await senden();
    leseFehler.rpc = { message: 'rpc down' };
    const a = await senden({ bestaetigungscode: codeAusMail(sendEmail.mock.calls[0]) });
    expect(a.body).toEqual({ success: false, bestaetigung: { status: 'fehler' } });
    expect(findOrCreateLead).not.toHaveBeenCalled();
  });

  describe('(h) ungewöhnliche Werte für bestaetigungscode', () => {
    it('Zahl statt Text: kein gültiger Code (eine führende Null ginge verloren) ⇒ code_falsch, ohne RPC', async () => {
      await senden();
      const a = await senden({ bestaetigungscode: Number(codeAusMail(sendEmail.mock.calls[0])) });
      expect(a.body).toEqual({ success: false, bestaetigung: { status: 'code_falsch' } });
      expect(rpcAufrufe).toBe(0);
      expect(findOrCreateLead).not.toHaveBeenCalled();
    });

    it('Ziffern mit Leerzeichen/Bindestrich ("1 2-3 4") werden bereinigt', async () => {
      await senden();
      const code = codeAusMail(sendEmail.mock.calls[0]);
      const a = await senden({ bestaetigungscode: ` ${code[0]} ${code[1]}-${code[2]} ${code[3]} ` });
      expect(a.body.success).toBe(true);
      expect(findOrCreateLead).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['Array', ['1234']],
      ['Objekt', { code: '1234' }],
      ['5 Ziffern', '12345'],
      ['3 Ziffern', '123'],
      ['true', true],
    ])('%s: etwas eingegeben, aber kein Code ⇒ code_falsch — KEINE neue Mail, kein Versuch verbraucht', async (_n, wert) => {
      await senden();
      const a = await senden({ bestaetigungscode: wert });
      expect(a.body).toEqual({ success: false, bestaetigung: { status: 'code_falsch' } });
      expect(rpcAufrufe).toBe(0);
      expect(findOrCreateLead).not.toHaveBeenCalled();
      expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it.each([['leerer Text', ''], ['null', null]])('%s: nichts eingegeben ⇒ zählt als „Code anfordern“ (innerhalb 60 s: warten)', async (_n, wert) => {
      await senden();
      const a = await senden({ bestaetigungscode: wert });
      expect(a.body).toEqual({ success: false, bestaetigung: { status: 'warten' } });
      expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it('Tippfehler (5 Ziffern) nach 60 s: keine zweite Mail, der Code aus der ersten Mail gilt weiter', async () => {
      await senden();
      const ersterCode = codeAusMail(sendEmail.mock.calls[0]);
      spaeter(61);
      const a = await senden({ bestaetigungscode: `${ersterCode}9` });
      expect(a.body.bestaetigung.status).toBe('code_falsch');
      expect(sendEmail).toHaveBeenCalledTimes(1);
      const b = await senden({ bestaetigungscode: ersterCode });
      expect(b.body.success).toBe(true);
    });

    it('"12a3b4" wird zu 1234 bereinigt (Buchstaben fallen still weg); Zahlen und Vollbreiten-Ziffern zählen nicht', () => {
      expect(codeSauber('12a3b4')).toBe('1234');
      expect(codeSauber(1234)).toBe('');
      expect(codeSauber('１２３４')).toBe('');
    });
  });

  it('Mailversand scheitert (success:false): mail_fehler, keine Code-Zeile, sofortiger neuer Versuch möglich', async () => {
    sendEmail.mockImplementationOnce(async () => ({ success: false, error: 'smtp' }));
    const a = await senden();
    expect(a.body.bestaetigung.status).toBe('mail_fehler');
    expect(tabellen.lead_bestaetigungscodes).toHaveLength(0);
    const b = await senden();
    expect(b.body.bestaetigung.status).toBe('gesendet');
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('Mailversand WIRFT: wie success:false — mail_fehler, keine Code-Zeile, sofortiger neuer Versuch möglich', async () => {
    sendEmail.mockImplementationOnce(async () => { throw new Error('smtp exploded'); });
    const a = await senden();
    expect(a.status).toBe(200);
    expect(a.body.bestaetigung.status).toBe('mail_fehler');
    expect(JSON.stringify(a.body)).not.toContain(TOKEN);
    expect(tabellen.lead_bestaetigungscodes).toHaveLength(0);
    expect((await senden()).body.bestaetigung.status).toBe('gesendet');
  });

  it('die Bestätigungsmail geht OHNE BCC raus (Code und Link sind ein Zugang)', async () => {
    await senden();
    const [, , , opt] = mailsAn(EMAIL)[0] as [string, unknown, unknown, { skipBcc?: boolean }];
    expect(opt?.skipBcc).toBe(true);
  });

  it('abgelaufener Schlüssel: der Lead bekommt vor dem Versand einen neuen — Link und Antwort nach dem Code tragen ihn', async () => {
    tabellen.leads = [portalLead({ token_expires_at: '2026-12-01T00:00:00.000Z' })];
    await senden();
    const neu = tabellen.leads[0].token as string;
    expect(neu).not.toBe(TOKEN);
    expect(neu).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(new Date(tabellen.leads[0].token_expires_at).getTime()).toBeGreaterThan(Date.now());
    const mail = mailsAn(EMAIL)[0][1] as { html: string };
    expect(mail.html).toContain(`token=${neu}&m=best`);
    expect(mail.html).not.toContain(TOKEN);
    expect(logEvent).toHaveBeenCalledWith(LEAD_ID, 'token_regenerated', expect.objectContaining({ source: 'rechner-bestaetigung', rotiert: true }));
  });

  it('Schlüssel läuft in 10 Minuten ab: wird ersetzt, denn die Mail verspricht den Link für 24 Stunden', async () => {
    tabellen.leads = [portalLead({ token_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() })];
    await senden();
    const neu = tabellen.leads[0].token as string;
    expect(neu).not.toBe(TOKEN);
    expect((mailsAn(EMAIL)[0][1] as { html: string }).html).toContain(`token=${neu}&m=best`);
  });

  it('gültiger Schlüssel bleibt unverändert', async () => {
    await senden();
    expect(tabellen.leads[0].token).toBe(TOKEN);
    expect(logEvent).not.toHaveBeenCalledWith(LEAD_ID, 'token_regenerated', expect.anything());
  });

  it('technischer Fehler in der Schranke: Status fehler UND Alarm ans Team mit den Kontaktdaten (Anfrage wäre sonst spurlos weg)', async () => {
    process.env.ALARM_RECIPIENTS = 'alarm@primundus.test';
    leseFehler.lead_events = { message: 'timeout' };
    const a = await senden();
    expect(a.body).toEqual({ success: false, bestaetigung: { status: 'fehler' } });
    expect(mailsAn(EMAIL)).toHaveLength(0);
    const alarm = sendEmail.mock.calls.find((c) => Array.isArray(c[0]) && c[0][0] === 'alarm@primundus.test');
    expect(alarm).toBeTruthy();
    expect((alarm![3] as { replyTo: string }).replyTo).toBe(EMAIL);
  });

  it('Mail an einen abgemeldeten Kunden (nach seinem Ja) sagt, was Code und Link bestätigen; sonst steht der Satz nicht da', async () => {
    await senden();
    const erste = mailsAn(EMAIL)[0][1] as { html: string; text: string; subject: string };
    expect(erste.html).not.toContain('wieder E-Mails zu Ihrer Anfrage schicken darf');
    // Regeln aller Kundenmails (mail-templates/README.md, Deno-Test kundenMails `grundregeln`).
    expect(erste.html).toContain('Guten Tag Frau Muster,');
    expect(erste.subject).toMatch(/^Ihr Bestätigungscode: \d{4}$/);
    expect(erste.html.match(/<a [^>]*background: #E76F63/g)).toHaveLength(1); // ein Knopf, Koralle
    expect(erste.html).toContain('>Anfrage bestätigen →</a>');
    for (const wort of ['Kostenrechner', 'Betreuungskräfte', 'Hallo ', '—', 'in Ruhe', 'Zum Portal', 'rufen Sie uns']) {
      // Nur der eigene Text der Mail: Rahmen und Signaturkarte gehören allen Mails.
      const eigen = erste.html.slice(erste.html.indexOf('Guten Tag'), erste.html.indexOf('Mit freundlichen Grüßen'));
      expect(eigen + erste.text, wort).not.toContain(wort);
    }
    tabellen.lead_bestaetigungscodes = [];
    tabellen.lead_events.push({ id: 'u1', lead_id: LEAD_ID, event_type: 'email_unsubscribed', metadata: {}, created_at: '2026-12-10T00:00:00.000Z' });
    await senden({ mailsErlauben: true });
    const mail = mailsAn(EMAIL)[1][1] as { html: string; text: string };
    expect(mail.html).toContain('dass Primundus Ihnen wieder E-Mails zu Ihrer Anfrage schicken darf');
    expect(mail.text).toContain('dass Primundus Ihnen wieder E-Mails zu Ihrer Anfrage schicken darf');
  });

  it('Rate-Limit über die Route: 60-s-Sperre, 5 Codes je Stunde, danach zu_viele', async () => {
    expect((await senden()).body.bestaetigung.status).toBe('gesendet');
    expect((await senden()).body.bestaetigung.status).toBe('warten');
    for (let i = 0; i < 4; i++) { spaeter(61); expect((await senden()).body.bestaetigung.status).toBe('gesendet'); }
    spaeter(61);
    expect((await senden()).body.bestaetigung.status).toBe('zu_viele');
    expect(sendEmail).toHaveBeenCalledTimes(5);
    expect(findOrCreateLead).not.toHaveBeenCalled();
  });

  it('sendEmailOnly-Abkürzung umgeht die Schranke, liefert aber keinen Token', async () => {
    const a = await (POST as unknown as (r: unknown) => Promise<Antwort>)({
      json: async () => ({ leadId: LEAD_ID, sendEmailOnly: true }),
      headers: { get: () => null },
    });
    expect(JSON.stringify(a.body)).not.toContain(TOKEN);
    expect(findOrCreateLead).not.toHaveBeenCalled();
  });

  it('Link-Weg: die wartende Anfrage liegt beim Code; mit dem Service-Key (Bridge) geht sie ohne neue Bestätigung durch', async () => {
    await senden();
    const anfrage = tabellen.lead_bestaetigungscodes[0].anfrage as { body: Record<string, unknown> };
    expect(anfrage.body.email).toBe(EMAIL);
    expect(anfrage.body).not.toHaveProperty('bestaetigungscode');
    expect(anfrage.body).not.toHaveProperty('mailsErlauben');
    const mitBearer = (wert: string) => (POST as unknown as (r: unknown) => Promise<Antwort>)({
      json: async () => anfrage.body,
      headers: { get: (n: string) => (n.toLowerCase() === 'authorization' ? wert : null) },
    });
    // Fremder Bearer: die Schranke bleibt (hier „warten“, der Code ist keine Minute alt).
    expect((await mitBearer('Bearer falsch')).body.success).toBe(false);
    expect(findOrCreateLead).not.toHaveBeenCalled();
    const a = await mitBearer('Bearer service-role-key-test-0000');
    expect(a.body.success).toBe(true);
    expect(findOrCreateLead).toHaveBeenCalledTimes(1);
    expect(logEvent).toHaveBeenCalledWith(LEAD_ID, 'rechner_bestaetigung_ok', { weg: 'link' });
    expect(sendEmail.mock.calls.filter((c) => /Bestätigungscode/.test((c[1] as { subject: string }).subject))).toHaveLength(1);
  });
});

describe('Hälfte des Loses am Einstieg an der Anfrage (Registry #227)', () => {
  const kontaktEreignis = () => logEvent.mock.calls.filter((c) => c[1] === 'kontakt_variante').map((c) => c[2]);
  const heute = { variante: 'alt', ablauf: 'alt', telefon_spaeter: false, telefon_dabei: false };
  beforeEach(() => { tabellen.leads = []; findOrCreateLead.mockImplementation(async () => ({ lead: portalLead({ id: 'neu-lead' }), isNew: true, isUpgrade: false, kalkulationChanged: false })); });

  it.each(['t1_alt', 't1_neu', 'test'])('testArm %s steht als test_arm am Ereignis kontakt_variante', async (testArm) => {
    expect((await senden({ kontaktVariante: 'alt', ablauf: 'alt', testArm })).body.success).toBe(true);
    expect(kontaktEreignis()).toEqual([{ ...heute, test_arm: testArm }]);
  });

  it.each(['t2_alt', 't2_neu', 'test'])('testArmKontakt %s steht als test_arm_kontakt daneben (Registry #232)', async (testArmKontakt) => {
    await senden({ kontaktVariante: 'alt', ablauf: 'alt', testArm: 't1_alt', testArmKontakt });
    await senden({ kontaktVariante: 'alt', ablauf: 'alt', testArm: null, testArmKontakt });
    expect(kontaktEreignis()).toEqual([{ ...heute, test_arm: 't1_alt', test_arm_kontakt: testArmKontakt }, { ...heute, test_arm_kontakt: testArmKontakt }]);
  });

  it('die Hälften der beiden Tests lassen sich nicht vertauschen', async () => {
    await senden({ kontaktVariante: 'alt', ablauf: 'alt', testArm: 't2_neu', testArmKontakt: 't1_neu' });
    expect(kontaktEreignis()).toEqual([heute]);
  });

  it('ohne Los oder mit unbekanntem Wert ist das Ereignis wie bisher', async () => {
    for (const testArm of [undefined, 'alt', 't1_quatsch', '', null, 1, { t1_neu: true }, ['t1_neu']]) {
      logEvent.mockClear();
      await senden({ kontaktVariante: 'alt', ablauf: 'alt', testArm });
      expect(kontaktEreignis()).toEqual([heute]);
    }
  });

  it('wartet die Anfrage auf die Bestätigung, bleibt die Hälfte in ihr liegen und kommt über den Link mit an', async () => {
    tabellen.leads = [portalLead()];
    await senden({ kontaktVariante: 'alt', ablauf: 'alt', testArm: 't1_neu' });
    expect(kontaktEreignis()).toEqual([]);
    const { body } = tabellen.lead_bestaetigungscodes[0].anfrage as { body: Record<string, unknown> };
    await (POST as unknown as (r: unknown) => Promise<Antwort>)({
      json: async () => body,
      headers: { get: (n: string) => (n.toLowerCase() === 'authorization' ? 'Bearer service-role-key-test-0000' : null) },
    });
    expect(kontaktEreignis()).toEqual([{ ...heute, test_arm: 't1_neu' }]);
  });
});

// ─── Zweiter Teil: bestaetigungPruefen direkt, böswillige Abfolgen ───
describe('bestaetigungPruefen: Abfolgen', () => {
  const LEAD = { id: LEAD_ID, email: EMAIL, vermittler: null };
  let naechster = ['1111', '2222', '3333', '4444', '5555', '6666', '7777'];
  let mails: string[];
  let mailGeht: boolean;
  const deps = () => ({
    db: fakeDb(),
    sendeMail: async (c: string) => { if (mailGeht) mails.push(c); return mailGeht; },
    neuerCode: () => naechster.shift() ?? '9999',
  });
  beforeEach(() => {
    naechster = ['1111', '2222', '3333', '4444', '5555', '6666', '7777'];
    mails = [];
    mailGeht = true;
  });
  const pruefe = (e: { code?: unknown; mailsErlauben?: boolean } = {}) => bestaetigungPruefen(deps(), LEAD, e);

  it('Code anfordern → 5× falsch → richtiger Code: gesperrt; neuer Code erst nach 60 s seit dem ERSTEN', async () => {
    expect(await pruefe()).toEqual({ ok: false, status: 'gesendet' });
    for (let i = 0; i < 5; i++) expect((await pruefe({ code: '0000' })).ok).toBe(false);
    expect(await pruefe({ code: '1111' })).toEqual({ ok: false, status: 'gesperrt' });
    expect(await pruefe()).toEqual({ ok: false, status: 'warten' });
    spaeter(61);
    expect(await pruefe()).toEqual({ ok: false, status: 'gesendet' });
    expect(await pruefe({ code: '1111' })).toEqual({ ok: false, status: 'code_falsch' }); // alter Code tot
    expect(await pruefe({ code: mails[mails.length - 1] })).toEqual({ ok: true });
  });

  it('genau 5 Versuche je Code: der 5. falsche heißt noch code_falsch, der 6. gesperrt', async () => {
    await pruefe();
    const st = [];
    for (let i = 0; i < 6; i++) st.push(((await pruefe({ code: '0000' })) as { status: string }).status);
    expect(st).toEqual(['code_falsch', 'code_falsch', 'code_falsch', 'code_falsch', 'code_falsch', 'gesperrt']);
  });

  it('Code abgelaufen (15 min), dann neuer Code: alter abgelaufen, neuer gilt', async () => {
    await pruefe();
    spaeter(15 * 60 + 1);
    expect(await pruefe({ code: '1111' })).toEqual({ ok: false, status: 'code_abgelaufen' });
    expect(await pruefe()).toEqual({ ok: false, status: 'gesendet' });
    expect(await pruefe({ code: '2222' })).toEqual({ ok: true });
  });

  it('Mailfehler, dann sofort erneut: kein warten, neue Mail; der gescheiterte Versand zählt nicht ins Stundenlimit', async () => {
    mailGeht = false;
    expect(await pruefe()).toEqual({ ok: false, status: 'mail_fehler' });
    mailGeht = true;
    expect(await pruefe()).toEqual({ ok: false, status: 'gesendet' });
    expect(mails).toEqual(['2222']);
    expect(await pruefe({ code: '1111' })).toEqual({ ok: false, status: 'code_falsch' });
  });

  it('zwei gleichzeitige Prüfungen mit dem richtigen Code: genau eine ok', async () => {
    await pruefe();
    const [a, b] = await Promise.all([pruefe({ code: '1111' }), pruefe({ code: '1111' })]);
    expect([a, b].filter((r) => r.ok)).toHaveLength(1);
    expect([a, b].find((r) => !r.ok)).toEqual({ ok: false, status: 'code_abgelaufen' });
  });

  it('zwei gleichzeitige Anforderungen ohne Code: EINE Mail, die andere Anfrage hört „warten“', async () => {
    const [a, b] = await Promise.all([pruefe(), pruefe()]);
    expect([a, b].map((r) => (r as { status: string }).status).sort()).toEqual(['gesendet', 'warten']);
    expect(mails).toHaveLength(1);
    expect(await pruefe({ code: mails[0] })).toEqual({ ok: true });
  });

  it('höchstens zehn Mails am Tag, auch wenn das Stundenlimit jedes Mal frei ist', async () => {
    for (let i = 0; i < 10; i++) { expect(await pruefe()).toEqual({ ok: false, status: 'gesendet' }); spaeter(15 * 60); }
    expect(await pruefe()).toEqual({ ok: false, status: 'zu_viele' });
    expect(mails).toHaveLength(10);
  });

  it('Stundenlimit an der Grenze: Mail Nr. 6 genau 1 h nach Nr. 1 noch gesperrt, 1 ms später frei', async () => {
    for (let i = 0; i < 5; i++) { expect((await pruefe()) as { status: string }).toMatchObject({ status: 'gesendet' }); spaeter(61); }
    // jetzt = START + 305 s; erste Mail bei START.
    expect(await pruefe()).toEqual({ ok: false, status: 'zu_viele' });
    vi.setSystemTime(new Date(START.getTime() + 3600 * 1000)); // erste Mail exakt eine Stunde alt (gte ⇒ zählt)
    expect(await pruefe()).toEqual({ ok: false, status: 'zu_viele' });
    vi.setSystemTime(new Date(START.getTime() + 3600 * 1000 + 1));
    expect(await pruefe()).toEqual({ ok: false, status: 'gesendet' });
  });

  it('zu_viele blockiert nur neue Mails — ein offener Code lässt sich weiter prüfen', async () => {
    for (let i = 0; i < 5; i++) { await pruefe(); spaeter(61); }
    expect(await pruefe()).toEqual({ ok: false, status: 'zu_viele' });
    expect(await pruefe({ code: '5555' })).toEqual({ ok: true });
  });

  it('mailsErlauben, Mail raus, Kunde meldet sich ERNEUT ab, dann Code: die neue Abmeldung bleibt', async () => {
    tabellen.lead_events.push({ id: 'u1', lead_id: LEAD_ID, event_type: 'email_unsubscribed', metadata: {}, created_at: '2026-12-10T00:00:00.000Z' });
    expect(await pruefe({ mailsErlauben: true })).toEqual({ ok: false, status: 'gesendet' });
    spaeter(30);
    tabellen.lead_events.push({ id: 'u2', lead_id: LEAD_ID, event_type: 'email_unsubscribed', metadata: { quelle: 'abmelden-link' }, created_at: new Date().toISOString() });
    expect(await pruefe({ code: mails[0] })).toEqual({ ok: true });
    expect(tabellen.lead_events.find((e) => e.id === 'u1')?.event_type).toBe('email_unsubscribed_aufgehoben');
    expect(tabellen.lead_events.find((e) => e.id === 'u2')?.event_type).toBe('email_unsubscribed');
  });

  it('nie abgemeldet beim Versand, Abmeldung danach, dann Code: der Code öffnet das Portal, die Abmeldung bleibt', async () => {
    expect(await pruefe()).toEqual({ ok: false, status: 'gesendet' });
    const gesendet = tabellen.lead_events.find((e) => e.event_type === 'rechner_bestaetigung_gesendet');
    expect(gesendet?.metadata).toEqual({}); // keine Einwilligung protokolliert
    tabellen.lead_events.push({ id: 'u9', lead_id: LEAD_ID, event_type: 'email_unsubscribed', metadata: {}, created_at: new Date().toISOString() });
    expect(await pruefe({ code: mails[0] })).toEqual({ ok: true });
    expect(tabellen.lead_events.find((e) => e.id === 'u9')?.event_type).toBe('email_unsubscribed');
    expect(ereignisTypen()).not.toContain('mail_einwilligung_erneut');
  });

  it('Lesefehler bei der Abmelde-Prüfung: fehler, KEINE Mail (nie „dann eben senden“)', async () => {
    tabellen.lead_events.push({ id: 'u1', lead_id: LEAD_ID, event_type: 'email_unsubscribed', metadata: {}, created_at: '2026-12-10T00:00:00.000Z' });
    leseFehler.lead_events = { message: 'timeout' };
    expect(await pruefe()).toEqual({ ok: false, status: 'fehler' });
    expect(mails).toEqual([]);
    expect(tabellen.lead_bestaetigungscodes).toHaveLength(0);
  });

  it('die 60-s-Sperre hängt an lead_code_anlegen, nicht an einem Lesen davor', async () => {
    await pruefe();
    leseFehler.lead_bestaetigungscodes = { message: 'timeout' };
    expect(await pruefe()).toEqual({ ok: false, status: 'warten' });
    expect(mails).toHaveLength(1);
  });

  it('Schreibfehler der Code-Zeile: fehler, keine Mail', async () => {
    schreibFehler.lead_bestaetigungscodes = { message: 'rls' };
    expect(await pruefe()).toEqual({ ok: false, status: 'fehler' });
    expect(mails).toEqual([]);
  });

  it('codeHash ist an den Lead gebunden', () => {
    expect(codeHash('a', '1234')).not.toBe(codeHash('b', '1234'));
  });
});
