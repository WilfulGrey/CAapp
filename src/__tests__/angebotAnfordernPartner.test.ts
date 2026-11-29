// @vitest-environment node
/*
 * Partnerprogramm (Registry #176) im echten Handler /api/angebot-anfordern (Muster
 * leadEventMesspunkte.test.ts): Testmodus-Sperre VOR findOrCreateLead, Zuordnung mit Neu-Prüfung
 * („erster Partner gewinnt“, nur neue Familien), Zeile in der Team-Mail, Partner-Mail ohne
 * Kundendaten — und: ein Fehler in der Zuordnung lässt die Anfrage durch.
 *
 * Die Partner-Logik ist ECHT (lib/partner-server.ts + pure Module), Supabase ist die Speicher-
 * Attrappe test/fixtures/partnerFakeDb.ts. Alles andere des Handlers ist ersetzt, für beide
 * Auflösungswege (CI ohne `project 3/node_modules`, lokal mit).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeDb } from '../../test/fixtures/partnerFakeDb';

const { db, sendEmail, findOrCreateLead, teamVorlage } = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-test';
  process.env.NEXT_PUBLIC_SITE_URL = 'https://kostenrechner-staging.onrender.com';
  return {
    db: { tabellen: {}, zugriffe: [] } as unknown as FakeDb,
    sendEmail: vi.fn(async (..._a: unknown[]) => ({ success: true })),
    findOrCreateLead: vi.fn(),
    teamVorlage: vi.fn((_lead: unknown, _status: string, zusatz?: Record<string, unknown>) => ({ subject: 'Neuer Lead', html: '<p>h</p>', text: JSON.stringify(zusatz ?? {}) })),
  };
});

const { supa, nextServer } = vi.hoisted(() => ({
  supa: async () => {
    const { fakeClient } = await import('../../test/fixtures/partnerFakeDb');
    return { createClient: () => fakeClient(db) };
  },
  nextServer: () => ({
    NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) },
  }),
}));
vi.mock('@supabase/supabase-js', () => supa());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supa());
vi.mock('next/server', () => nextServer());
vi.mock('../../project 3/node_modules/next/server', () => nextServer());

const { emailModul } = vi.hoisted(() => ({
  emailModul: () => ({
    sendEmail: (...a: unknown[]) => sendEmail(...a),
    getTeamNotificationTemplate: (...a: unknown[]) => (teamVorlage as unknown as (...x: unknown[]) => unknown)(...a),
    getAngebotsEmailTemplate: () => ({ subject: '', html: '', text: '' }),
  }),
}));
vi.mock('@/lib/email', () => emailModul());
vi.mock('../../project 3/lib/email', () => emailModul());
vi.mock('@/lib/lead-management', () => ({
  findOrCreateLead: (...a: unknown[]) => findOrCreateLead(...a),
  logEvent: vi.fn(async () => undefined),
}));
vi.mock('@/lib/calculation', () => ({ parseCustomerName: (n: string) => ({ vorname: n, nachname: '', anrede: '' }) }));
vi.mock('@/lib/bewertungen-stand', () => ({ holeBewertungsStand: vi.fn() }));
vi.mock('@/lib/portal-schutz', () => ({ testphaseUmleitung: vi.fn() }));
vi.mock('@/lib/lead-mails', () => ({ scheduleEmail: vi.fn(async () => ({ success: true })), flushScheduledEmails: vi.fn() }));
vi.mock('@/lib/lead-quelle', () => ({ quelleBereinigen: () => null }));
vi.mock('@/lib/fb-kontakt', () => ({ FB_TOKEN_MUSTER: /^fb-nie$/ }));
vi.mock('@/lib/memlog', () => ({ withMem: (_n: string, fn: unknown) => fn }));
vi.mock('@/lib/portal-url', () => ({ PORTAL_BASIS: 'https://kundenportal.test' }));
vi.mock('@/lib/empfaenger', () => ({ kundenEmpfaenger: vi.fn() }));
vi.mock('@/lib/website-einstieg', async () => import('../../project 3/lib/website-einstieg'));
vi.mock('@/lib/partner-code', async () => import('../../project 3/lib/partner-code'));
vi.mock('@/lib/partner-zuordnung', async () => import('../../project 3/lib/partner-zuordnung'));
vi.mock('@/lib/partner-texte', async () => import('../../project 3/lib/partner-texte'));
vi.mock('@/lib/partner-server', async () => import('../../project 3/lib/partner-server'));

import { POST } from '../../project 3/app/api/angebot-anfordern/route';
import { sitzungsWert } from '../../project 3/lib/partner-sitzung';

const GEHEIM = 's'.repeat(40);
const P_ID = '11111111-2222-4333-8444-555555555555';
const PARTNER = { id: P_ID, code: 'K7M3QX', status: 'aktiv', name: 'Max Muster', email: 'max@partner.de', art: 'privatperson', zustimmung: {}, email_bestaetigt_am: null, freigeschaltet_am: null, gesperrt_am: null, sperr_grund: null, notiz: null, sitzung_version: 1, erstellt_am: '2026-11-01T00:00:00Z' };

type Antwort = { body: Record<string, unknown>; status: number };
const senden = async (body: Record<string, unknown>, cookie?: string) =>
  (await (POST as unknown as (r: Request) => Promise<Antwort>)(
    new Request('https://kostenrechner-staging.onrender.com/api/angebot-anfordern', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    }),
  ));

const ANFRAGE = {
  vorname: 'Erika Familie',
  email: 'erika@familie.de',
  telefon: '0170 1234567',
  acceptPrivacy: true,
  kalkulation: { bruttopreis: 3200, formularDaten: {} },
};
const partnerCookie = () => `pm_partner=${encodeURIComponent(sitzungsWert({ partnerId: P_ID, version: 1, ablauf: Date.now() + 3600_000 }, GEHEIM))}`;
const warten = () => new Promise((r) => setTimeout(r, 20));

let leadNummer = 0;
beforeEach(() => {
  db.tabellen = { partners: [{ ...PARTNER }], leads: [] };
  db.zugriffe = [];
  db.kaputt = null;
  sendEmail.mockClear();
  teamVorlage.mockClear();
  findOrCreateLead.mockReset();
  findOrCreateLead.mockImplementation(async (email: string) => {
    const vorhanden = (db.tabellen.leads as Array<{ id: string; email: string }>).find((l) => l.email === email);
    if (vorhanden) return { lead: { ...vorhanden, token: 'tok' }, isNew: false, isUpgrade: false, kalkulationChanged: true };
    leadNummer += 1;
    const lead = { id: `00000000-0000-4000-8000-${String(leadNummer).padStart(12, '0')}`, email, status: 'angebot_requested', created_at: new Date().toISOString(), token: 'tok' };
    db.tabellen.leads.push(lead);
    return { lead, isNew: true, isUpgrade: false, kalkulationChanged: false };
  });
  process.env.PARTNER_PROGRAMM = 'test';
  process.env.PARTNER_SESSION_SECRET = GEHEIM;
  process.env.PARTNER_MAILS_TEST_AN = 'test-postfach@example.de';
});

const teamZusatz = () => (teamVorlage.mock.calls[0]?.[2] ?? {}) as Record<string, unknown>;
const partnerMails = () => sendEmail.mock.calls.filter((a) => String((a[1] as { subject: string }).subject).includes('Partner-Link'));

describe('Testmodus-Sperre', () => {
  it('Cookie des Partners + eigener Code ⇒ 409, kein findOrCreateLead, keine Mail, kein Schreibzugriff', async () => {
    const r = await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' }, partnerCookie());
    await warten();
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('Testmodus');
    expect(findOrCreateLead).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(db.zugriffe.filter((z) => z.art !== 'select')).toEqual([]);
  });

  it('Cookie des Partners, aber fremder Code ⇒ normale Anfrage', async () => {
    const r = await senden({ ...ANFRAGE, partnerCode: 'ABCDEF' }, partnerCookie());
    expect(r.status).toBe(200);
    expect(findOrCreateLead).toHaveBeenCalledTimes(1);
  });

  it('ptest ohne Sitzung sperrt nichts (geteilter Testlink): die Familie kann absenden', async () => {
    const r = await senden({ ...ANFRAGE, partnerCode: 'K7M3QX', ptest: '1' });
    expect(r.status).toBe(200);
    expect(findOrCreateLead).toHaveBeenCalledTimes(1);
  });
});

describe('Zuordnung', () => {
  it('neue Familie: Zuordnung mit Prämie möglich, Team-Zeile, Partner-Mail nur mit Kennung und Tag', async () => {
    const r = await senden({ ...ANFRAGE, partnerCode: 'k7m3qx' });
    await warten();
    expect(r.status).toBe(200);
    const [ref] = db.tabellen.partner_referrals as Array<Record<string, unknown>>;
    expect(ref).toMatchObject({ partner_id: P_ID, quelle: 'link', praemie_moeglich: true, ausschluss_grund: null });
    expect(String(ref.kennung)).toMatch(/^E-[A-HJKMNP-Z2-9]{5}$/);
    expect(teamZusatz().partner).toBe(`Partner K7M3QX (Max Muster) · Anfrage ${ref.kennung}`);

    const mails = partnerMails();
    expect(mails).toHaveLength(1);
    const [an, mail, , optionen] = mails[0] as [string, { subject: string; text: string }, unknown, unknown];
    expect(an).toBe('test-postfach@example.de');
    expect(mail.subject).toBe('[TEST → max@partner.de] Neue Anfrage über Ihren Partner-Link');
    expect(optionen).toEqual({ skipBcc: true });
    // Keine Kundendaten in der Partner-Mail
    expect(mail.text).not.toContain('Erika');
    expect(mail.text).not.toContain('erika@familie.de');
    expect(mail.text).not.toContain('0170');
    expect(mail.text).toContain(String(ref.kennung));
    expect((db.tabellen.partner_referrals[0] as Record<string, unknown>).benachrichtigt_am).toBeTruthy();
  });

  it('wiederholte Absendung derselben Familie: keine zweite Zeile, keine zweite Partner-Mail', async () => {
    await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' });
    await warten();
    teamVorlage.mockClear();
    sendEmail.mockClear();
    const r = await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' });
    await warten();
    expect(r.status).toBe(200);
    expect(db.tabellen.partner_referrals).toHaveLength(1);
    expect(partnerMails()).toHaveLength(0);
    expect(String(teamZusatz().partner)).toContain('(schon zugeordnet)');
  });

  it('erster Partner gewinnt: ein zweiter Code ändert die Zuordnung nicht', async () => {
    db.tabellen.partners.push({ ...PARTNER, id: '22222222-2222-4333-8444-555555555555', code: 'ABCDEF', email: 'zweiter@partner.de' });
    await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' });
    await senden({ ...ANFRAGE, partnerCode: 'ABCDEF' });
    expect(db.tabellen.partner_referrals).toHaveLength(1);
    expect((db.tabellen.partner_referrals[0] as Record<string, unknown>).partner_id).toBe(P_ID);
  });

  it('Familie hat in den 90 Tagen davor schon angefragt ⇒ keine Prämie (schon bekannt), Partner wird trotzdem benachrichtigt', async () => {
    db.tabellen.leads.push({ id: 'alt-lead', email: 'Erika@Familie.de', status: 'nicht_interessiert', created_at: new Date(Date.now() - 10 * 86400_000).toISOString() });
    await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' });
    await warten();
    expect(db.tabellen.partner_referrals[0]).toMatchObject({ praemie_moeglich: false, ausschluss_grund: 'schon_bekannt' });
    expect(String(teamZusatz().partner)).toContain('keine Prämie: schon bekannt');
    expect(partnerMails()).toHaveLength(1);
  });

  it('Selbstempfehlung ⇒ keine Prämie', async () => {
    await senden({ ...ANFRAGE, email: 'max@partner.de', partnerCode: 'K7M3QX' });
    expect(db.tabellen.partner_referrals[0]).toMatchObject({ praemie_moeglich: false, ausschluss_grund: 'selbst' });
  });

  it('unbekannter oder gesperrter Code: keine Zuordnung, nur Ereignis ohne Personenbezug', async () => {
    db.tabellen.partners[0].status = 'gesperrt';
    await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' });
    expect(db.tabellen.partner_referrals ?? []).toEqual([]);
    const ev = (db.tabellen.lead_events as Array<Record<string, unknown>>).find((e) => e.event_type === 'partner_code_unbekannt');
    expect(ev?.metadata).toEqual({ code: 'K7M3QX' });
    expect(String(teamZusatz().partner)).toContain('unbekannt oder gesperrt');
    expect(partnerMails()).toHaveLength(0);
  });

  it('Fehler in der Zuordnung (DB weg) lässt die Anfrage durch', async () => {
    db.kaputt = 'partner_referrals';
    const r = await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' });
    await warten();
    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
    expect(findOrCreateLead).toHaveBeenCalledTimes(1);
    expect(teamVorlage).toHaveBeenCalledTimes(1);
    expect(teamZusatz().partner).toBeUndefined();
  });

  it('Testmodus-Prüfung fehlgeschlagen (DB weg) ⇒ die Anfrage geht normal durch', async () => {
    db.kaputt = 'partners';
    const r = await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' }, partnerCookie());
    expect(r.status).toBe(200);
    expect(findOrCreateLead).toHaveBeenCalledTimes(1);
  });

  it('PARTNER_PROGRAMM=aus: keine Sperre, keine Zuordnung, keine Partner-Zeile, keine Partner-Mail', async () => {
    process.env.PARTNER_PROGRAMM = 'aus';
    const r = await senden({ ...ANFRAGE, partnerCode: 'K7M3QX' }, partnerCookie());
    await warten();
    expect(r.status).toBe(200);
    expect(db.tabellen.partner_referrals ?? []).toEqual([]);
    expect(teamZusatz().partner).toBeUndefined();
    expect(partnerMails()).toHaveLength(0);
  });

  it('ohne Partner-Code bleibt alles wie bisher (keine Partner-Tabellen berührt)', async () => {
    const r = await senden({ ...ANFRAGE });
    expect(r.status).toBe(200);
    expect(db.zugriffe.some((z) => z.tabelle.startsWith('partner'))).toBe(false);
    expect(teamZusatz().partner).toBeUndefined();
  });
});
