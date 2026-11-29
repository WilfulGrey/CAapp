// @vitest-environment node
/*
 * Partnerprogramm (Registry #176): Admin → Partner. Echte Routen /api/admin/partner/* mit der
 * Speicher-Attrappe (test/fixtures/partnerFakeDb.ts): ohne Admin-Cookie nichts (auch nicht mit
 * Ersatzpasswort), Freischalten vergibt einen Code und schickt die Mail, Sperren macht Sitzungen
 * ungültig, Prämie nur bei „4 Wochen erreicht“ und bestätigten Prüfpunkten, Auszahlung nur als
 * Markierung. Dazu die pure Prüfung der Eingaben (lib/partner-admin.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeDb } from '../../test/fixtures/partnerFakeDb';

const { db, sendEmail } = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-test';
  process.env.NEXT_PUBLIC_SITE_URL = 'https://kostenrechner-staging.onrender.com';
  return {
    db: { tabellen: {}, zugriffe: [] } as unknown as FakeDb,
    sendEmail: vi.fn(async (..._a: unknown[]) => ({ success: true })),
  };
});
const { supa } = vi.hoisted(() => ({
  supa: async () => {
    const { fakeClient } = await import('../../test/fixtures/partnerFakeDb');
    return { createClient: () => fakeClient(db) };
  },
}));
vi.mock('@supabase/supabase-js', () => supa());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supa());
vi.mock('../../project 3/lib/email', () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
vi.mock('@/lib/partner-server', async () => import('../../project 3/lib/partner-server'));
vi.mock('@/lib/partner-programm', async () => import('../../project 3/lib/partner-programm'));
vi.mock('@/lib/partner-status', async () => import('../../project 3/lib/partner-status'));
vi.mock('@/lib/partner-admin', async () => import('../../project 3/lib/partner-admin'));
vi.mock('@/lib/partner-sitzung', async () => import('../../project 3/lib/partner-sitzung'));

import { GET as liste } from '../../project 3/app/api/admin/partner/route';
import { PATCH as partnerAendern } from '../../project 3/app/api/admin/partner/[id]/route';
import { GET as zuordnungenVon } from '../../project 3/app/api/admin/partner/[id]/zuordnungen/route';
import { POST as vonHand } from '../../project 3/app/api/admin/partner/zuordnungen/route';
import { PATCH as zuordnungAendern } from '../../project 3/app/api/admin/partner/zuordnungen/[id]/route';
import { FREIGABE_PRUEFPUNKTE, pruefeHandZuordnung, pruefePartnerAktion, pruefeZuordnungAktion } from '../../project 3/lib/partner-admin';

const P_ID = '11111111-2222-4333-8444-555555555555';
const R_ID = '33333333-2222-4333-8444-555555555555';
const L_ID = '44444444-2222-4333-8444-555555555555';
const ADMIN = 'admin_auth=admin-test';

const anfrage = (pfad: string, o: { methode?: string; cookie?: string | null; body?: unknown } = {}) =>
  new Request(`https://kostenrechner-staging.onrender.com${pfad}`, {
    method: o.methode ?? 'GET',
    headers: { 'content-type': 'application/json', ...(o.cookie === null ? {} : { cookie: o.cookie ?? ADMIN }) },
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });

const partner = (teil: Record<string, unknown> = {}) => ({ id: P_ID, code: null, status: 'wartet', name: 'Max Muster', email: 'max@partner.de', art: 'privatperson', zustimmung: {}, email_bestaetigt_am: '2026-11-01T00:00:00Z', freigeschaltet_am: null, gesperrt_am: null, sperr_grund: null, notiz: null, sitzung_version: 1, erstellt_am: '2026-11-01T00:00:00Z', ...teil });
const referral = (teil: Record<string, unknown> = {}) => ({ id: R_ID, partner_id: P_ID, lead_id: L_ID, kennung: 'E-7K3MX', quelle: 'link', test: false, angefragt_am: new Date(Date.now() - 60 * 86400_000).toISOString(), praemie_moeglich: true, ausschluss_grund: null, gebucht_manuell_am: null, vier_wochen_manuell_am: null, team_gespraech_am: null, notiz: null, benachrichtigt_am: null, erstellt_am: '2026-10-01T00:00:00Z', ...teil });
const tagVor = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);

beforeEach(() => {
  db.tabellen = { partners: [partner()], leads: [{ id: L_ID, email: 'familie@example.de', vorname: 'Erika', nachname: 'F', status: 'angebot_requested', created_at: new Date(Date.now() - 60 * 86400_000).toISOString() }] };
  db.zugriffe = [];
  db.maxZeilen = null;
  sendEmail.mockClear();
  process.env.PARTNER_PROGRAMM = 'test';
  process.env.PARTNER_MAILS_TEST_AN = 'test-postfach@example.de';
  process.env.ADMIN_PASSWORD = 'admin-test';
});

describe('Zugriffsschutz', () => {
  it('alle Admin-Routen ohne Admin-Cookie ⇒ 401, kein Zugriff auf die DB', async () => {
    for (const cookie of [null, 'admin_auth=falsch', 'admin_auth=primundus2026']) {
      expect((await liste(anfrage('/api/admin/partner', { cookie }))).status).toBe(401);
      expect((await partnerAendern(anfrage(`/api/admin/partner/${P_ID}`, { methode: 'PATCH', cookie, body: { aktion: 'freischalten' } }), { params: { id: P_ID } })).status).toBe(401);
      expect((await zuordnungenVon(anfrage(`/api/admin/partner/${P_ID}/zuordnungen`, { cookie }), { params: { id: P_ID } })).status).toBe(401);
      expect((await vonHand(anfrage('/api/admin/partner/zuordnungen', { methode: 'POST', cookie, body: {} }))).status).toBe(401);
      expect((await zuordnungAendern(anfrage(`/api/admin/partner/zuordnungen/${R_ID}`, { methode: 'PATCH', cookie, body: {} }), { params: { id: R_ID } })).status).toBe(401);
    }
    expect(db.zugriffe).toEqual([]);
    expect(db.tabellen.partners[0].status).toBe('wartet');
  });

  it('ohne ADMIN_PASSWORD ist niemand angemeldet (kein Ersatzpasswort)', async () => {
    delete process.env.ADMIN_PASSWORD;
    expect((await liste(anfrage('/api/admin/partner', { cookie: 'admin_auth=' }))).status).toBe(401);
    expect((await liste(anfrage('/api/admin/partner', { cookie: 'admin_auth=undefined' }))).status).toBe(401);
  });

  it('Liste mit Cookie: Modus und Prämie stehen dabei', async () => {
    const r = await liste(anfrage('/api/admin/partner'));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d).toMatchObject({ modus: 'test', praemieCent: 30000 });
    expect(d.partner).toHaveLength(1);
  });

  it('Liste: Klicks per Zählabfrage, Probe-Anfragen zählen nicht als Anfragen', async () => {
    db.tabellen.partners[0] = partner({ status: 'aktiv', code: 'K7M3QX' });
    db.tabellen.partner_clicks = [
      { id: 1, partner_id: P_ID, at: new Date().toISOString(), test: false },
      { id: 2, partner_id: P_ID, at: new Date().toISOString(), test: false },
      { id: 3, partner_id: P_ID, at: new Date().toISOString(), test: true },
    ];
    db.tabellen.partner_referrals = [referral(), referral({ id: '55555555-2222-4333-8444-555555555555', kennung: 'E-PRB22', lead_id: null, test: true, praemie_moeglich: false, ausschluss_grund: 'test' })];
    const d = await (await liste(anfrage('/api/admin/partner'))).json();
    expect(d.partner[0].zaehler).toMatchObject({ klicks: 2, testKlicks: 1, anfragen: 1, testAnfragen: 1, mitPraemie: 1 });
  });
});

describe('Freischalten und Sperren', () => {
  it('freischalten erst nach dem Double-Opt-in (unbestätigte Adresse ⇒ 409, kein Code, keine Mail)', async () => {
    db.tabellen.partners[0] = partner({ email_bestaetigt_am: null });
    const r = await partnerAendern(anfrage(`/api/admin/partner/${P_ID}`, { methode: 'PATCH', body: { aktion: 'freischalten' } }), { params: { id: P_ID } });
    expect(r.status).toBe(409);
    expect(db.tabellen.partners[0]).toMatchObject({ status: 'wartet', code: null });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('freischalten: Code nach Muster, aktiv, Mail „freigeschaltet“ an die Testadresse; zweites Mal 409', async () => {
    const r = await partnerAendern(anfrage(`/api/admin/partner/${P_ID}`, { methode: 'PATCH', body: { aktion: 'freischalten' } }), { params: { id: P_ID } });
    expect(r.status).toBe(200);
    const p = db.tabellen.partners[0];
    expect(p.status).toBe('aktiv');
    expect(String(p.code)).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(p.freigeschaltet_am).toBeTruthy();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [an, mail, , opt] = sendEmail.mock.calls[0] as [string, { subject: string; text: string }, unknown, unknown];
    expect(an).toBe('test-postfach@example.de');
    expect(mail.subject).toBe('[TEST → max@partner.de] Ihr Partnerzugang ist freigeschaltet');
    expect(mail.text).toContain(String(p.code));
    expect(opt).toEqual({ skipBcc: true });
    expect((await partnerAendern(anfrage(`/api/admin/partner/${P_ID}`, { methode: 'PATCH', body: { aktion: 'freischalten' } }), { params: { id: P_ID } })).status).toBe(409);
  });

  it('sperren braucht einen Grund und macht alle Sitzungen ungültig; entsperren mit Code ⇒ aktiv', async () => {
    db.tabellen.partners[0] = partner({ status: 'aktiv', code: 'K7M3QX' });
    expect((await partnerAendern(anfrage(`/api/admin/partner/${P_ID}`, { methode: 'PATCH', body: { aktion: 'sperren' } }), { params: { id: P_ID } })).status).toBe(400);
    await partnerAendern(anfrage(`/api/admin/partner/${P_ID}`, { methode: 'PATCH', body: { aktion: 'sperren', grund: 'Code auf Gutscheinseite' } }), { params: { id: P_ID } });
    expect(db.tabellen.partners[0]).toMatchObject({ status: 'gesperrt', sitzung_version: 2, sperr_grund: 'Code auf Gutscheinseite' });
    await partnerAendern(anfrage(`/api/admin/partner/${P_ID}`, { methode: 'PATCH', body: { aktion: 'entsperren' } }), { params: { id: P_ID } });
    expect(db.tabellen.partners[0]).toMatchObject({ status: 'aktiv', sitzung_version: 2, sperr_grund: null });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('Zuordnung von Hand', () => {
  beforeEach(() => {
    db.tabellen.partners[0] = partner({ status: 'aktiv', code: 'K7M3QX' });
  });

  it('per E-Mail: quelle team, Gesprächsdatum, Fristbeginn = Anlage der Anfrage; zweites Mal 409', async () => {
    const r = await vonHand(anfrage('/api/admin/partner/zuordnungen', { methode: 'POST', body: { lead: 'Familie@Example.de', code: 'k7m3qx', gespraech_am: '2026-11-20' } }));
    expect(r.status).toBe(200);
    const [z] = db.tabellen.partner_referrals as Array<Record<string, unknown>>;
    expect(z).toMatchObject({ quelle: 'team', team_gespraech_am: '2026-11-20', lead_id: L_ID, angefragt_am: db.tabellen.leads[0].created_at, praemie_moeglich: true });
    expect((await vonHand(anfrage('/api/admin/partner/zuordnungen', { methode: 'POST', body: { lead: L_ID, code: 'K7M3QX', gespraech_am: '2026-11-20' } }))).status).toBe(409);
  });

  it('ohne Datum des Gesprächs ⇒ 400 (Bedingungen 11.2: Code nur im ersten Gespräch, mit Vermerk)', async () => {
    expect((await vonHand(anfrage('/api/admin/partner/zuordnungen', { methode: 'POST', body: { lead: L_ID, code: 'K7M3QX' } }))).status).toBe(400);
    expect(db.tabellen.partner_referrals ?? []).toEqual([]);
  });

  it('anderer Lead derselben Familie schon zugeordnet ⇒ 409 mit dieser Zuordnung', async () => {
    const L2 = '66666666-2222-4333-8444-555555555555';
    db.tabellen.leads.push({ id: L2, email: 'FAMILIE@example.de', vorname: 'Erika', nachname: 'F', status: 'angebot_requested', created_at: new Date(Date.now() - 10 * 86400_000).toISOString() });
    db.tabellen.partner_referrals = [referral({ angefragt_am: new Date(Date.now() - 60 * 86400_000).toISOString() })];
    const r = await vonHand(anfrage('/api/admin/partner/zuordnungen', { methode: 'POST', body: { lead: L2, code: 'K7M3QX', gespraech_am: '2026-11-20' } }));
    expect(r.status).toBe(409);
    expect((await r.json()).zuordnung.kennung).toBe('E-7K3MX');
    expect(db.tabellen.partner_referrals).toHaveLength(1);
  });

  it('unbekannter Lead oder Code ⇒ 404, ungültige Eingabe ⇒ 400', async () => {
    expect((await vonHand(anfrage('/api/admin/partner/zuordnungen', { methode: 'POST', body: { lead: 'niemand@example.de', code: 'K7M3QX', gespraech_am: '2026-11-20' } }))).status).toBe(404);
    expect((await vonHand(anfrage('/api/admin/partner/zuordnungen', { methode: 'POST', body: { lead: L_ID, code: 'ZZZZZZ', gespraech_am: '2026-11-20' } }))).status).toBe(404);
    expect((await vonHand(anfrage('/api/admin/partner/zuordnungen', { methode: 'POST', body: { lead: 'x', code: 'K7M3QX', gespraech_am: '2026-11-20' } }))).status).toBe(400);
  });
});

describe('Prämie', () => {
  beforeEach(() => {
    db.tabellen.partners[0] = partner({ status: 'aktiv', code: 'K7M3QX' });
    db.tabellen.partner_referrals = [referral()];
  });
  const aendern = (body: unknown) => zuordnungAendern(anfrage(`/api/admin/partner/zuordnungen/${R_ID}`, { methode: 'PATCH', body }), { params: { id: R_ID } });

  it('4 Wochen ohne Buchung ⇒ 409; Freigabe vor 4 Wochen ⇒ 409', async () => {
    expect((await aendern({ aktion: 'vier_wochen', datum: tagVor(1) })).status).toBe(409);
    await aendern({ aktion: 'gebucht', datum: tagVor(50) });
    expect((await aendern({ aktion: 'praemie_freigeben', bestaetigt: true })).status).toBe(409);
  });

  it('gebucht → 4 Wochen → freigeben (nur mit Prüfpunkten) → Mail → ausgezahlt; danach kein Ausschluss mehr', async () => {
    await aendern({ aktion: 'gebucht', datum: tagVor(50) });
    await aendern({ aktion: 'vier_wochen', datum: tagVor(2) });
    expect((await aendern({ aktion: 'praemie_freigeben' })).status).toBe(400);
    const r = await aendern({ aktion: 'praemie_freigeben', bestaetigt: true });
    expect(r.status).toBe(200);
    expect((await r.json()).zuordnung.stand.stufe).toBe('praemie_faellig');
    expect(db.tabellen.partner_payouts).toEqual([expect.objectContaining({ referral_id: R_ID, betrag_cent: 30000, status: 'freigegeben' })]);
    const mail = sendEmail.mock.calls[0] as [string, { subject: string; text: string }];
    expect(mail[0]).toBe('test-postfach@example.de');
    expect(mail[1].subject).toBe('[TEST → max@partner.de] Ihre Prämie ist fällig');
    expect(mail[1].text).toContain('E-7K3MX');
    expect(mail[1].text).not.toContain('Erika');
    expect((await aendern({ aktion: 'praemie_freigeben', bestaetigt: true })).status).toBe(409);

    expect((await aendern({ aktion: 'ausgezahlt' })).status).toBe(400);
    await aendern({ aktion: 'ausgezahlt', datum: tagVor(0), referenz: 'SEPA-123' });
    expect(db.tabellen.partner_payouts[0]).toMatchObject({ status: 'ausgezahlt', referenz: 'SEPA-123' });
    expect((await aendern({ aktion: 'keine_praemie', grund: 'team' })).status).toBe(409);
  });

  it('Buchung nur aus lead_jobs (ohne Datum): keine Freigabe, „4 Wochen“ erst nach Team-Datum', async () => {
    db.tabellen.lead_jobs = [{ id: 'j1', lead_id: L_ID, status: 'gebucht', anreise: tagVor(40), abreise: null, pflegekraft: 'Anna', created_at: tagVor(59) }];
    const z1 = (await (await zuordnungenVon(anfrage(`/api/admin/partner/${P_ID}/zuordnungen`), { params: { id: P_ID } })).json()).zuordnungen[0];
    expect(z1.stand).toMatchObject({ stufe: 'gebucht', gebuchtAm: null, buchungsdatumFehlt: true });
    expect(z1.freigebbar).toBe(false);
    expect((await aendern({ aktion: 'praemie_freigeben', bestaetigt: true })).status).toBe(409);
    await aendern({ aktion: 'gebucht', datum: tagVor(45) });
    const z2 = (await (await zuordnungenVon(anfrage(`/api/admin/partner/${P_ID}/zuordnungen`), { params: { id: P_ID } })).json()).zuordnungen[0];
    expect(z2.stand.stufe).toBe('vier_wochen');
    expect(z2.freigebbar).toBe(true);
  });

  it('Probe-Anfrage: keine Aktion außer Notiz', async () => {
    db.tabellen.partner_referrals = [referral({ lead_id: null, test: true, praemie_moeglich: false, ausschluss_grund: 'test' })];
    for (const body of [{ aktion: 'gebucht', datum: tagVor(1) }, { aktion: 'ausschluss_aufheben' }, { aktion: 'praemie_freigeben', bestaetigt: true }]) {
      expect((await aendern(body)).status, body.aktion).toBe(409);
    }
    expect((await aendern({ aktion: 'notiz', notiz: 'Test von Max' })).status).toBe(200);
    expect(db.tabellen.partner_referrals[0]).toMatchObject({ test: true, praemie_moeglich: false, notiz: 'Test von Max' });
    expect(db.tabellen.partner_payouts ?? []).toEqual([]);
  });

  it('keine Prämie mit Grund, Ausschluss aufheben, stornieren', async () => {
    await aendern({ aktion: 'keine_praemie', grund: 'bestandskunde', notiz: 'Mutter war 2024 Kundin' });
    expect(db.tabellen.partner_referrals[0]).toMatchObject({ praemie_moeglich: false, ausschluss_grund: 'bestandskunde', notiz: 'Mutter war 2024 Kundin' });
    await aendern({ aktion: 'ausschluss_aufheben' });
    expect(db.tabellen.partner_referrals[0]).toMatchObject({ praemie_moeglich: true, ausschluss_grund: null });
    expect((await aendern({ aktion: 'praemie_stornieren' })).status).toBe(409);
  });
});

describe('Seitenweise lesen (PostgREST kappt bei 1.000 Zeilen)', () => {
  it('viele Bewerbungs-Ereignisse eines Leads verdrängen das Profil-Signal eines anderen nicht', async () => {
    db.maxZeilen = 1000;
    const L2 = '77777777-2222-4333-8444-555555555555';
    db.tabellen.partners[0] = partner({ status: 'aktiv', code: 'K7M3QX' });
    db.tabellen.leads.push({ id: L2, email: 'zwei@example.de', vorname: 'Z', nachname: 'W', status: 'angebot_requested', created_at: new Date(Date.now() - 30 * 86400_000).toISOString() });
    db.tabellen.partner_referrals = [referral(), referral({ id: '88888888-2222-4333-8444-555555555555', lead_id: L2, kennung: 'E-ZWE22', angefragt_am: new Date(Date.now() - 30 * 86400_000).toISOString() })];
    db.tabellen.lead_events = [
      ...Array.from({ length: 1000 }, (_, i) => ({ id: `e${i}`, lead_id: L_ID, event_type: 'application_received', created_at: new Date().toISOString() })),
      { id: 'e-zwei', lead_id: L2, event_type: 'patient_data_saved', created_at: new Date().toISOString() },
    ];
    const d = await (await zuordnungenVon(anfrage(`/api/admin/partner/${P_ID}/zuordnungen`), { params: { id: P_ID } })).json();
    const zwei = d.zuordnungen.find((z: { kennung: string }) => z.kennung === 'E-ZWE22');
    expect(zwei.stand.stufe).toBe('in_beratung');
    db.maxZeilen = null;
  });

  it('mehr als 1.000 Zuordnungen eines Partners: alle kommen an', async () => {
    db.maxZeilen = 1000;
    db.tabellen.partners[0] = partner({ status: 'aktiv', code: 'K7M3QX' });
    db.tabellen.partner_referrals = Array.from({ length: 1001 }, (_, i) =>
      referral({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, lead_id: null, kennung: `E-${String(i).padStart(5, 'A').replace(/[01]/g, 'B')}` }),
    );
    const d = await (await zuordnungenVon(anfrage(`/api/admin/partner/${P_ID}/zuordnungen`), { params: { id: P_ID } })).json();
    expect(d.zuordnungen).toHaveLength(1001);
    db.maxZeilen = null;
  });
});

describe('Eingaben (pure)', () => {
  it('Partner-Aktionen', () => {
    expect(pruefePartnerAktion({ aktion: 'loeschen' }).ok).toBe(false);
    expect(pruefePartnerAktion({ aktion: 'sperren', grund: '  ' }).ok).toBe(false);
    expect(pruefePartnerAktion({ aktion: 'freischalten' })).toEqual({ ok: true, e: { aktion: 'freischalten' } });
  });

  it('Zuordnungs-Aktionen: Datum echt, Grund aus der Liste, Freigabe nur bestätigt', () => {
    expect(pruefeZuordnungAktion({ aktion: 'gebucht', datum: '2026-02-30' }).ok).toBe(false);
    expect(pruefeZuordnungAktion({ aktion: 'gebucht', datum: '2026-02-28' }).ok).toBe(true);
    expect(pruefeZuordnungAktion({ aktion: 'keine_praemie', grund: 'erfunden' }).ok).toBe(false);
    expect(pruefeZuordnungAktion({ aktion: 'praemie_freigeben', bestaetigt: 'ja' }).ok).toBe(false);
  });

  it('Hand-Zuordnung: Lead-ID oder E-Mail, Code nach Muster, Datum des Gesprächs Pflicht', () => {
    expect(pruefeHandZuordnung({ lead: L_ID, code: 'K7M3QX', gespraech_am: '2026-11-20' })).toMatchObject({ ok: true, e: { lead: { id: L_ID }, gespraechAm: '2026-11-20' } });
    expect(pruefeHandZuordnung({ lead: 'A@B.de', code: 'k7m3qx', gespraech_am: '2026-11-20' })).toMatchObject({ ok: true, e: { lead: { email: 'a@b.de' }, code: 'K7M3QX' } });
    expect(pruefeHandZuordnung({ lead: L_ID, code: 'K7M3Q0', gespraech_am: '2026-11-20' }).ok).toBe(false);
    expect(pruefeHandZuordnung({ lead: L_ID, code: 'K7M3QX' }).ok).toBe(false);
    expect(pruefeHandZuordnung({ lead: L_ID, code: 'K7M3QX', gespraech_am: '2026-02-30' }).ok).toBe(false);
  });

  it('Freigabe fragt die 90-Tage-Frist und den Code im ersten Gespräch ab', () => {
    expect(FREIGABE_PRUEFPUNKTE.join(' ')).toContain('innerhalb von 90 Tagen nach der Anfrage');
    expect(FREIGABE_PRUEFPUNKTE.join(' ')).toContain('im ersten Gespräch');
    expect(FREIGABE_PRUEFPUNKTE.join(' ')).toContain('Rechnungen');
  });
});
