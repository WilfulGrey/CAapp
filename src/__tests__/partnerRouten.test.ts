// @vitest-environment node
/*
 * Partnerprogramm (Registry #176): Zugriffsschutz der Routen — echte Handler, echte Server-Logik
 * (lib/partner-server.ts), Supabase als Speicher-Attrappe (test/fixtures/partnerFakeDb.ts), Mails
 * abgefangen. Geprüft wird, was schiefgehen darf und was nie:
 *  - PARTNER_PROGRAMM=aus ⇒ alles zu, Kurzlink leitet ohne Zählung weiter;
 *  - POST nur von der eigenen Seite (Origin);
 *  - Anmeldelink: GET ändert nichts, POST löst genau einmal ein, gesperrt bleibt draußen;
 *  - QR, Test-Klick, Testmodus und Probe-Anfrage nur mit gültiger Sitzung des passenden Partners;
 *  - Grenzen gegen Mail- und Klickflut (Absender, Stunde, signierter Formular-Stempel);
 *  - Team-Mail erst nach dem Double-Opt-in, Anmeldelink an unbestätigte Adressen ohne Namen;
 *  - Mails im Modus test nur an PARTNER_MAILS_TEST_AN, nie mit BCC.
 * Die Pakete des Kostenrechners installiert CI nicht — darum werden `@/lib`-Importe auf die echten
 * Module umgelenkt und Fremdpakete (Supabase, qrcode, next/server) für beide Auflösungswege ersetzt.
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

const { supa, qr } = vi.hoisted(() => ({
  supa: async () => {
    const { fakeClient } = await import('../../test/fixtures/partnerFakeDb');
    return { createClient: () => fakeClient(db) };
  },
  qr: () => ({ default: { toBuffer: async () => Buffer.from([0x89, 0x50, 0x4e, 0x47]) } }),
}));
vi.mock('@supabase/supabase-js', () => supa());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supa());
vi.mock('qrcode', () => qr());
vi.mock('../../project 3/node_modules/qrcode', () => qr());
vi.mock('../../project 3/lib/email', () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
vi.mock('@/lib/partner-server', async () => import('../../project 3/lib/partner-server'));
vi.mock('@/lib/partner-code', async () => import('../../project 3/lib/partner-code'));
vi.mock('@/lib/partner-programm', async () => import('../../project 3/lib/partner-programm'));
vi.mock('@/lib/partner-sitzung', async () => import('../../project 3/lib/partner-sitzung'));
vi.mock('@/lib/partner-mails', async () => import('../../project 3/lib/partner-mails'));
vi.mock('@/lib/partner-texte', async () => import('../../project 3/lib/partner-texte'));
vi.mock('@/lib/partner-seiten', async () => import('../../project 3/lib/partner-seiten'));
vi.mock('@/lib/partner-limit', async () => import('../../project 3/lib/partner-limit'));

import { GET as kurzlink } from '../../project 3/app/e/[code]/route';
import { POST as anmeldung } from '../../project 3/app/api/partner/anmeldung/route';
import { POST as loginLink } from '../../project 3/app/api/partner/login-link/route';
import { GET as anmeldenSeite, POST as anmelden } from '../../project 3/app/api/partner/anmelden/route';
import { POST as abmelden } from '../../project 3/app/api/partner/abmelden/route';
import { GET as qrBild } from '../../project 3/app/api/partner/qr/route';
import { GET as testKlick } from '../../project 3/app/api/partner/test/route';
import { GET as testmodus } from '../../project 3/app/api/partner/testmodus/route';
import { POST as probe } from '../../project 3/app/api/partner/probe/route';
import { formularStempel, neuerToken, sitzungsWert, tokenHash } from '../../project 3/lib/partner-sitzung';
import { _limitsLeeren } from '../../project 3/lib/partner-server';
import { BEDINGUNGEN_VERSION } from '../../project 3/lib/partner-programm';

const BASIS = 'https://kostenrechner-staging.onrender.com';
const HOST = 'kostenrechner-staging.onrender.com';
const GEHEIM = 'g'.repeat(40);
const P_ID = '11111111-2222-4333-8444-555555555555';

function partner(teil: Record<string, unknown> = {}) {
  return { id: P_ID, code: 'K7M3QX', status: 'aktiv', name: 'Max Muster', email: 'max@example.de', art: 'privatperson', zustimmung: {}, email_bestaetigt_am: '2026-11-01T00:00:00Z', freigeschaltet_am: '2026-11-02T00:00:00Z', gesperrt_am: null, sperr_grund: null, notiz: null, sitzung_version: 1, erstellt_am: '2026-11-01T00:00:00Z', ...teil };
}

const anfrage = (pfad: string, o: { methode?: string; origin?: string | null; cookie?: string; body?: string; ua?: string; ip?: string } = {}) =>
  new Request(`${BASIS}${pfad}`, {
    method: o.methode ?? 'GET',
    headers: {
      host: HOST,
      ...(o.ip ? { 'x-forwarded-for': o.ip } : {}),
      ...(o.origin === undefined ? { origin: BASIS } : o.origin === null ? {} : { origin: o.origin }),
      ...(o.cookie ? { cookie: o.cookie } : {}),
      ...(o.ua ? { 'user-agent': o.ua } : {}),
      ...(o.body && o.body.startsWith('{') ? { 'content-type': 'application/json' } : {}),
    },
    body: o.body,
  });

const sitzungsCookie = (teil: { version?: number; id?: string } = {}) =>
  `pm_partner=${encodeURIComponent(sitzungsWert({ partnerId: teil.id ?? P_ID, version: teil.version ?? 1, ablauf: Date.now() + 3600_000 }, GEHEIM))}`;

const stempel = (vorMs = 10_000) => formularStempel(Date.now() - vorMs, GEHEIM);
const anmeldeBody = (teil: Record<string, unknown> = {}) =>
  JSON.stringify({ name: 'Erika Beispiel', email: 'Erika@Example.de', art: 'privatperson', bedingungen: true, website: '', formular: stempel(), ...teil });

beforeEach(() => {
  db.tabellen = {};
  db.zugriffe = [];
  sendEmail.mockClear();
  process.env.PARTNER_PROGRAMM = 'test';
  process.env.PARTNER_SESSION_SECRET = GEHEIM;
  process.env.PARTNER_MAILS_TEST_AN = 'test-postfach@example.de';
  process.env.ADMIN_PASSWORD = 'admin-test';
  delete process.env.PARTNER_TURNSTILE_SITE_KEY;
  delete process.env.TURNSTILE_SECRET_KEY;
  _limitsLeeren();
});

describe('PARTNER_PROGRAMM=aus: alles zu', () => {
  beforeEach(() => {
    process.env.PARTNER_PROGRAMM = 'aus';
    db.tabellen.partners = [partner()];
  });

  it('API-Routen antworten 404, Testmodus false, keine Mail, kein Schreibzugriff', async () => {
    expect((await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }))).status).toBe(404);
    expect((await loginLink(anfrage('/api/partner/login-link', { methode: 'POST', body: '{"email":"max@example.de"}' }))).status).toBe(404);
    expect((await anmeldenSeite(anfrage(`/api/partner/anmelden?token=${neuerToken()}`))).status).toBe(404);
    expect((await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', body: `token=${neuerToken()}` }))).status).toBe(404);
    expect((await abmelden(anfrage('/api/partner/abmelden', { methode: 'POST' }))).status).toBe(404);
    expect((await qrBild(anfrage('/api/partner/qr', { cookie: sitzungsCookie() }))).status).toBe(404);
    expect((await testKlick(anfrage('/api/partner/test', { cookie: sitzungsCookie() }))).status).toBe(404);
    expect(await (await testmodus(anfrage('/api/partner/testmodus?c=K7M3QX', { cookie: sitzungsCookie() }))).json()).toEqual({ test: false });
    expect((await probe(anfrage('/api/partner/probe', { methode: 'POST', body: '{"code":"K7M3QX"}', cookie: sitzungsCookie() }))).status).toBe(404);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(db.zugriffe).toEqual([]);
  });

  it('Kurzlink leitet ohne Code und ohne Zählung weiter', async () => {
    const r = await kurzlink(anfrage('/e/K7M3QX'), { params: { code: 'K7M3QX' } });
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/?start=1');
    expect(db.tabellen.partner_clicks ?? []).toEqual([]);
  });
});

describe('Kurzlink /e/CODE', () => {
  beforeEach(() => {
    db.tabellen.partners = [partner(), partner({ id: '22222222-2222-4333-8444-555555555555', code: 'ABCDEF', email: 'b@example.de', status: 'gesperrt' })];
  });

  it('aktiver Code: Klick ohne Personendaten gezählt, Weiterleitung mit p, ohne utm', async () => {
    const r = await kurzlink(anfrage('/e/k7m3qx', { ua: 'Mozilla/5.0 (iPhone) Safari/604.1' }), { params: { code: 'k7m3qx' } });
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/?start=1&p=K7M3QX');
    expect(db.tabellen.partner_clicks).toHaveLength(1);
    expect(Object.keys(db.zugriffe.find((z) => z.tabelle === 'partner_clicks')!.daten as object).sort()).toEqual(['partner_id', 'test']);
    expect(db.tabellen.partner_clicks[0]).toMatchObject({ partner_id: P_ID, test: false });
  });

  it('derselbe Absender zählt je Code einmal pro Minute; andere Absender zählen (keine IP gespeichert)', async () => {
    const ua = 'Mozilla/5.0 (iPhone) Safari/604.1';
    for (let i = 0; i < 5; i++) await kurzlink(anfrage('/e/K7M3QX', { ua, ip: '203.0.113.7' }), { params: { code: 'K7M3QX' } });
    await kurzlink(anfrage('/e/K7M3QX', { ua, ip: '203.0.113.8' }), { params: { code: 'K7M3QX' } });
    expect(db.tabellen.partner_clicks).toHaveLength(2);
    expect(JSON.stringify(db.tabellen.partner_clicks)).not.toContain('203.0.113');
  });

  it('höchstens KLICKS_JE_STUNDE_MAX echte Klicks je Code und Stunde; die Weiterleitung bleibt', async () => {
    const jetzt = new Date().toISOString();
    db.tabellen.partner_clicks = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, partner_id: P_ID, at: jetzt, test: false }));
    const r = await kurzlink(anfrage('/e/K7M3QX', { ua: 'Mozilla/5.0 Safari', ip: '198.51.100.1' }), { params: { code: 'K7M3QX' } });
    expect(r.headers.get('location')).toBe('/?start=1&p=K7M3QX');
    expect(db.tabellen.partner_clicks).toHaveLength(200);
  });

  it('eigener Link des angemeldeten Partners zählt als Test-Klick', async () => {
    await kurzlink(anfrage('/e/K7M3QX', { ua: 'Mozilla/5.0 Safari', cookie: sitzungsCookie() }), { params: { code: 'K7M3QX' } });
    expect(db.tabellen.partner_clicks).toEqual([expect.objectContaining({ partner_id: P_ID, test: true })]);
  });

  it('Vorschau-Abruf (WhatsApp) zählt nicht, leitet aber weiter', async () => {
    const r = await kurzlink(anfrage('/e/K7M3QX', { ua: 'WhatsApp/2.23.20.0 A' }), { params: { code: 'K7M3QX' } });
    expect(r.headers.get('location')).toContain('p=K7M3QX');
    expect(db.tabellen.partner_clicks ?? []).toHaveLength(0);
  });

  it('gesperrter, unbekannter oder kaputter Code: Startseite ohne Code, nichts gezählt', async () => {
    for (const code of ['ABCDEF', 'ZZZZZZ', 'K7M3Q0', '..%2F']) {
      const r = await kurzlink(anfrage(`/e/${code}`, { ua: 'Mozilla/5.0 Safari' }), { params: { code } });
      expect(r.headers.get('location'), code).toBe('/?start=1');
    }
    expect(db.tabellen.partner_clicks ?? []).toHaveLength(0);
  });
});

describe('Anmeldung', () => {
  it('ohne oder mit fremder Herkunft ⇒ 403, nichts gespeichert', async () => {
    expect((await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', origin: null, body: anmeldeBody() }))).status).toBe(403);
    expect((await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', origin: 'https://boese.example', body: anmeldeBody() }))).status).toBe(403);
    expect(db.tabellen.partners ?? []).toEqual([]);
  });

  it('neue Adresse: Zeile „wartet“ mit Nachweis, NUR der Anmeldelink (ohne Namen), keine Team-Mail vor der Bestätigung', async () => {
    const r = await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody({ name: 'Ihr Konto wird gesperrt, melden Sie sich bei boese.example' }) }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    const [p] = db.tabellen.partners;
    expect(p).toMatchObject({ status: 'wartet', email: 'erika@example.de', code: null });
    expect(p.zustimmung).toEqual({ version: BEDINGUNGEN_VERSION, texte: ['Ich akzeptiere die Teilnahmebedingungen'], at: expect.any(String) });
    expect(db.tabellen.partner_login_tokens).toHaveLength(1);
    expect(db.tabellen.partner_login_tokens[0]).toMatchObject({ zweck: 'anmeldung', partner_id: p.id });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [an, mail, , optionen] = sendEmail.mock.calls[0] as [string, { subject: string; text: string; html: string }, unknown, unknown];
    expect(an).toBe('test-postfach@example.de');
    expect(optionen).toEqual({ skipBcc: true });
    expect(mail.subject).toBe('[TEST → erika@example.de] Ihr Anmeldelink zum Primundus-Partnerprogramm');
    expect(mail.text.startsWith('Guten Tag,')).toBe(true);
    expect(mail.text).not.toContain('boese.example');
    expect(mail.html).not.toContain('boese.example');
  });

  it('selbst gewählte Startzeit statt signiertem Stempel ⇒ still verworfen', async () => {
    const body = JSON.stringify({ ...JSON.parse(anmeldeBody()), formular: undefined, gestartet_ms: Date.now() - 10_000 });
    expect(await (await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body }))).json()).toEqual({ ok: true });
    expect(db.tabellen.partners ?? []).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('höchstens ANMELDUNGEN_JE_STUNDE_IP Anmeldungen je Absender', async () => {
    const stati: number[] = [];
    for (let i = 0; i < 6; i++) {
      stati.push((await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', ip: '192.0.2.10', body: anmeldeBody({ email: `fremd${i}@example.de` }) }))).status);
    }
    expect(stati).toEqual([200, 200, 200, 200, 200, 429]);
    expect(db.tabellen.partners).toHaveLength(5);
  });

  it('Gesamtgrenze: ab NEUE_ANMELDUNGEN_JE_STUNDE neuen Zeilen nimmt die Anmeldung niemanden mehr an', async () => {
    const jetzt = new Date().toISOString();
    db.tabellen.partners = Array.from({ length: 30 }, (_, i) => partner({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, email: `x${i}@example.de`, code: null, status: 'wartet', erstellt_am: jetzt, email_bestaetigt_am: null }));
    const r = await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }));
    expect(r.status).toBe(503);
    expect(db.tabellen.partners).toHaveLength(30);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('Aufräumen: unbestätigte Anmeldungen älter als 7 Tage und abgelaufene Links werden gelöscht', async () => {
    const alt = new Date(Date.now() - 8 * 86400_000).toISOString();
    db.tabellen.partners = [
      partner({ id: '00000000-0000-4000-8000-000000000001', email: 'alt@example.de', code: null, status: 'wartet', email_bestaetigt_am: null, erstellt_am: alt }),
      partner({ id: '00000000-0000-4000-8000-000000000002', email: 'bestaetigt@example.de', code: null, status: 'wartet', email_bestaetigt_am: alt, erstellt_am: alt }),
    ];
    db.tabellen.partner_login_tokens = [{ id: 't-alt', partner_id: '00000000-0000-4000-8000-000000000002', token_hash: 'h', zweck: 'login', erstellt_am: alt, gueltig_bis: alt, verwendet_am: null }];
    await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }));
    expect(db.tabellen.partners.map((p) => p.email).sort()).toEqual(['bestaetigt@example.de', 'erika@example.de']);
    expect(db.tabellen.partner_login_tokens.map((t) => t.id)).not.toContain('t-alt');
  });

  it('Turnstile: mit Site-Key Pflicht; ohne Geheimnis zu (503), ohne Token 400', async () => {
    process.env.PARTNER_TURNSTILE_SITE_KEY = 'site-key-test';
    expect((await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }))).status).toBe(503);
    process.env.TURNSTILE_SECRET_KEY = 'geheim';
    expect((await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }))).status).toBe(400);
    expect(db.tabellen.partners ?? []).toEqual([]);
  });

  it('bekannte Adresse: gleiche Antwort, keine zweite Zeile, nur ein Anmeldelink', async () => {
    db.tabellen.partners = [partner({ email: 'erika@example.de' })];
    const r = await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }));
    expect(await r.json()).toEqual({ ok: true });
    expect(db.tabellen.partners).toHaveLength(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(db.tabellen.partner_login_tokens[0].zweck).toBe('login');
  });

  it('gesperrte Adresse: gleiche Antwort, keine Mail', async () => {
    db.tabellen.partners = [partner({ email: 'erika@example.de', status: 'gesperrt' })];
    expect(await (await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }))).json()).toEqual({ ok: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('Honigtopf oder zu schnell: still verworfen', async () => {
    expect(await (await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody({ website: 'http://spam' }) }))).json()).toEqual({ ok: true });
    expect(await (await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody({ formular: stempel(0) }) }))).json()).toEqual({ ok: true });
    expect(db.tabellen.partners ?? []).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('fehlendes Häkchen ⇒ 400 mit Feld, nichts gespeichert', async () => {
    const r = await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody({ bedingungen: false }) }));
    expect(r.status).toBe(400);
    expect(Object.keys((await r.json()).felder)).toEqual(['bedingungen']);
    expect(db.tabellen.partners ?? []).toEqual([]);
  });

  it('höchstens 5 Links je Stunde und Adresse', async () => {
    db.tabellen.partners = [partner({ email: 'erika@example.de' })];
    for (let i = 0; i < 7; i++) await loginLink(anfrage('/api/partner/login-link', { methode: 'POST', body: '{"email":"erika@example.de"}' }));
    expect(sendEmail).toHaveBeenCalledTimes(5);
    expect(db.tabellen.partner_login_tokens).toHaveLength(5);
  });

  it('Modus test ohne PARTNER_MAILS_TEST_AN: nichts gesendet, Hinweis in der Antwort', async () => {
    delete process.env.PARTNER_MAILS_TEST_AN;
    const r = await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }));
    expect((await r.json()).testHinweis).toContain('PARTNER_MAILS_TEST_AN');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('ohne PARTNER_SESSION_SECRET ⇒ 503; live ohne veröffentlichte Bedingungen ⇒ 503', async () => {
    delete process.env.PARTNER_SESSION_SECRET;
    expect((await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }))).status).toBe(503);
    process.env.PARTNER_SESSION_SECRET = GEHEIM;
    process.env.PARTNER_PROGRAMM = 'live';
    expect((await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }))).status).toBe(503);
  });

  it('Login-Link: unbekannte Adresse ⇒ gleiche Antwort, keine Mail', async () => {
    const r = await loginLink(anfrage('/api/partner/login-link', { methode: 'POST', body: '{"email":"niemand@example.de"}' }));
    expect(await r.json()).toEqual({ ok: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('Anmeldelink einlösen', () => {
  function tokenAnlegen(teil: Record<string, unknown> = {}) {
    const token = neuerToken();
    db.tabellen.partner_login_tokens = [
      ...(db.tabellen.partner_login_tokens ?? []),
      { id: `t-${token.slice(0, 6)}`, partner_id: P_ID, token_hash: tokenHash(token), zweck: 'anmeldung', erstellt_am: new Date().toISOString(), gueltig_bis: new Date(Date.now() + 600_000).toISOString(), verwendet_am: null, ...teil },
    ];
    return token;
  }

  beforeEach(() => {
    db.tabellen.partners = [partner({ status: 'wartet', code: null, email_bestaetigt_am: null })];
  });

  it('GET zeigt nur den Knopf und ändert nichts (Mail-Scanner)', async () => {
    const token = tokenAnlegen();
    const r = await anmeldenSeite(anfrage(`/api/partner/anmelden?token=${token}`));
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain('<form method="post" action="/api/partner/anmelden">');
    expect(html).toContain(token);
    expect(html).not.toMatch(/googletagmanager|gtag\(/);
    expect(r.headers.get('referrer-policy')).toBe('same-origin');
    expect(db.tabellen.partner_login_tokens[0].verwendet_am).toBeNull();
    expect(db.zugriffe).toEqual([]);
  });

  it('POST löst genau einmal ein: Cookie, 303 auf /partner, Adresse bestätigt, DANN einmal die Team-Mail', async () => {
    const token = tokenAnlegen();
    const r = await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', body: `token=${token}` }));
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('/partner');
    const cookie = r.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^pm_partner=v1\./);
    expect(cookie).toContain('HttpOnly');
    expect(db.tabellen.partner_login_tokens[0].verwendet_am).not.toBeNull();
    expect(db.tabellen.partners[0].email_bestaetigt_am).not.toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [an, mail, , optionen] = sendEmail.mock.calls[0] as [string, { subject: string }, unknown, unknown];
    expect(an).toBe('test-postfach@example.de');
    expect(mail.subject).toBe('[TEST → info@primundus.de] Neue Partner-Anmeldung: Max Muster');
    expect(optionen).toEqual({ skipBcc: true });
    // zweites Mal: ungültig; ein weiterer Login schickt keine zweite Team-Mail
    expect((await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', body: `token=${token}` }))).status).toBe(410);
    const t2 = tokenAnlegen();
    expect((await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', body: `token=${t2}` }))).status).toBe(303);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('abgelaufener Token ⇒ 410, ohne Herkunft ⇒ 403, gesperrter Partner ⇒ 403 ohne Cookie', async () => {
    const alt = tokenAnlegen({ gueltig_bis: new Date(Date.now() - 1000).toISOString() });
    expect((await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', body: `token=${alt}` }))).status).toBe(410);
    const t2 = tokenAnlegen();
    expect((await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', origin: null, body: `token=${t2}` }))).status).toBe(403);
    db.tabellen.partners[0].status = 'gesperrt';
    const r = await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', body: `token=${t2}` }));
    expect(r.status).toBe(403);
    expect(r.headers.get('set-cookie')).toBeNull();
  });

  it('Abmelden löscht das Cookie', async () => {
    const r = await abmelden(anfrage('/api/partner/abmelden', { methode: 'POST' }));
    expect(r.status).toBe(303);
    expect(r.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await abmelden(anfrage('/api/partner/abmelden', { methode: 'POST', origin: 'https://boese.example' }))).status).toBe(403);
  });
});

describe('Sitzung: QR, Test-Klick, Testmodus', () => {
  beforeEach(() => {
    db.tabellen.partners = [partner()];
  });

  it('QR nur mit gültiger Sitzung eines aktiven Partners', async () => {
    const r = await qrBild(anfrage('/api/partner/qr', { cookie: sitzungsCookie() }));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/png');
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="primundus-partner-K7M3QX.png"');
    expect((await qrBild(anfrage('/api/partner/qr'))).status).toBe(401);
    expect((await qrBild(anfrage('/api/partner/qr', { cookie: `${sitzungsCookie()}x` }))).status).toBe(401);
    // gesperrt: sitzung_version + 1 ⇒ alte Sitzung ungültig
    db.tabellen.partners[0].sitzung_version = 2;
    expect((await qrBild(anfrage('/api/partner/qr', { cookie: sitzungsCookie() }))).status).toBe(401);
    db.tabellen.partners[0] = partner({ status: 'wartet', code: null });
    expect((await qrBild(anfrage('/api/partner/qr', { cookie: sitzungsCookie() }))).status).toBe(403);
  });

  it('ohne PARTNER_SESSION_SECRET kein QR (503), kein Ersatzgeheimnis', async () => {
    delete process.env.PARTNER_SESSION_SECRET;
    expect((await qrBild(anfrage('/api/partner/qr', { cookie: sitzungsCookie() }))).status).toBe(503);
  });

  it('Link testen: Test-Klick gezählt, Weiterleitung mit ptest=1; ohne Sitzung nichts', async () => {
    const r = await testKlick(anfrage('/api/partner/test', { cookie: sitzungsCookie() }));
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('/?start=1&p=K7M3QX&ptest=1');
    expect(db.tabellen.partner_clicks).toEqual([expect.objectContaining({ partner_id: P_ID, test: true })]);
    const ohne = await testKlick(anfrage('/api/partner/test'));
    expect(ohne.headers.get('location')).toBe('/partner');
    expect(db.tabellen.partner_clicks).toHaveLength(1);
  });

  it('Probe-Anfrage: nur partner_referrals (test, ohne Lead, keine Prämie), keine Mail; ohne Sitzung oder fremder Code nichts', async () => {
    const senden = (body: unknown, o: { cookie?: string; origin?: string | null } = {}) =>
      probe(anfrage('/api/partner/probe', { methode: 'POST', body: JSON.stringify(body), ...o }));
    expect((await senden({ code: 'K7M3QX' })).status).toBe(401);
    expect((await senden({ code: 'ABCDEF' }, { cookie: sitzungsCookie() })).status).toBe(403);
    expect((await senden({ code: 'K7M3QX' }, { cookie: sitzungsCookie(), origin: 'https://boese.example' })).status).toBe(403);
    expect(db.tabellen.partner_referrals ?? []).toEqual([]);

    const r = await senden({ code: 'k7m3qx' }, { cookie: sitzungsCookie() });
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.kennung).toMatch(/^E-[A-HJKMNP-Z2-9]{5}$/);
    expect(db.tabellen.partner_referrals).toEqual([expect.objectContaining({ partner_id: P_ID, test: true, lead_id: null, praemie_moeglich: false, ausschluss_grund: 'test', kennung: d.kennung })]);
    expect(db.tabellen.leads ?? []).toEqual([]);
    expect(db.tabellen.lead_events ?? []).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled(); // MAIL_JE_ANFRAGE = false
  });

  it('Probe-Anfrage: höchstens PROBE_JE_TAG je Partner und Tag', async () => {
    const stati: number[] = [];
    for (let i = 0; i < 11; i++) stati.push((await probe(anfrage('/api/partner/probe', { methode: 'POST', body: '{"code":"K7M3QX"}', cookie: sitzungsCookie() }))).status);
    expect(stati.slice(0, 10).every((x) => x === 200)).toBe(true);
    expect(stati[10]).toBe(429);
    expect(db.tabellen.partner_referrals).toHaveLength(10);
  });

  it('Testmodus nur für den Code der eigenen Sitzung', async () => {
    const frage = async (c: string, cookie?: string) => (await (await testmodus(anfrage(`/api/partner/testmodus?c=${c}`, { cookie }))).json()).test;
    expect(await frage('K7M3QX', sitzungsCookie())).toBe(true);
    expect(await frage('k7m3qx', sitzungsCookie())).toBe(true);
    expect(await frage('ABCDEF', sitzungsCookie())).toBe(false);
    expect(await frage('K7M3QX')).toBe(false);
    db.tabellen.partners[0].status = 'gesperrt';
    expect(await frage('K7M3QX', sitzungsCookie())).toBe(false);
  });
});
