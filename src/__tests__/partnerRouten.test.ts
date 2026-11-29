// @vitest-environment node
/*
 * Partnerprogramm (Registry #176): Zugriffsschutz der Routen — echte Handler, echte Server-Logik
 * (lib/partner-server.ts), Supabase als Speicher-Attrappe (test/fixtures/partnerFakeDb.ts), Mails
 * abgefangen. Geprüft wird, was schiefgehen darf und was nie:
 *  - PARTNER_PROGRAMM=aus ⇒ alles zu, Kurzlink leitet ohne Zählung weiter;
 *  - POST nur von der eigenen Seite (Origin);
 *  - Anmeldelink: GET ändert nichts, POST löst genau einmal ein, gesperrt bleibt draußen;
 *  - QR, Test-Klick und Testmodus nur mit gültiger Sitzung des passenden Partners;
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

import { GET as kurzlink } from '../../project 3/app/e/[code]/route';
import { POST as anmeldung } from '../../project 3/app/api/partner/anmeldung/route';
import { POST as loginLink } from '../../project 3/app/api/partner/login-link/route';
import { GET as anmeldenSeite, POST as anmelden } from '../../project 3/app/api/partner/anmelden/route';
import { POST as abmelden } from '../../project 3/app/api/partner/abmelden/route';
import { GET as qrBild } from '../../project 3/app/api/partner/qr/route';
import { GET as testKlick } from '../../project 3/app/api/partner/test/route';
import { GET as testmodus } from '../../project 3/app/api/partner/testmodus/route';
import { neuerToken, sitzungsWert, tokenHash } from '../../project 3/lib/partner-sitzung';

const BASIS = 'https://kostenrechner-staging.onrender.com';
const HOST = 'kostenrechner-staging.onrender.com';
const GEHEIM = 'g'.repeat(40);
const P_ID = '11111111-2222-4333-8444-555555555555';

function partner(teil: Record<string, unknown> = {}) {
  return { id: P_ID, code: 'K7M3QX', status: 'aktiv', name: 'Max Muster', email: 'max@example.de', art: 'privatperson', zustimmung: {}, email_bestaetigt_am: '2026-11-01T00:00:00Z', freigeschaltet_am: '2026-11-02T00:00:00Z', gesperrt_am: null, sperr_grund: null, notiz: null, sitzung_version: 1, erstellt_am: '2026-11-01T00:00:00Z', ...teil };
}

const anfrage = (pfad: string, o: { methode?: string; origin?: string | null; cookie?: string; body?: string; ua?: string } = {}) =>
  new Request(`${BASIS}${pfad}`, {
    method: o.methode ?? 'GET',
    headers: {
      host: HOST,
      ...(o.origin === undefined ? { origin: BASIS } : o.origin === null ? {} : { origin: o.origin }),
      ...(o.cookie ? { cookie: o.cookie } : {}),
      ...(o.ua ? { 'user-agent': o.ua } : {}),
      ...(o.body && o.body.startsWith('{') ? { 'content-type': 'application/json' } : {}),
    },
    body: o.body,
  });

const sitzungsCookie = (teil: { version?: number; id?: string } = {}) =>
  `pm_partner=${encodeURIComponent(sitzungsWert({ partnerId: teil.id ?? P_ID, version: teil.version ?? 1, ablauf: Date.now() + 3600_000 }, GEHEIM))}`;

const anmeldeBody = (teil: Record<string, unknown> = {}) =>
  JSON.stringify({ name: 'Erika Beispiel', email: 'Erika@Example.de', art: 'privatperson', bedingungen: true, beruf: true, volljaehrig: true, website: '', gestartet_ms: Date.now() - 10_000, ...teil });

beforeEach(() => {
  db.tabellen = {};
  db.zugriffe = [];
  sendEmail.mockClear();
  process.env.PARTNER_PROGRAMM = 'test';
  process.env.PARTNER_SESSION_SECRET = GEHEIM;
  process.env.PARTNER_MAILS_TEST_AN = 'test-postfach@example.de';
  process.env.ADMIN_PASSWORD = 'admin-test';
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

  it('aktiver Code: Klick ohne Personendaten gezählt, Weiterleitung mit p und utm', async () => {
    const r = await kurzlink(anfrage('/e/k7m3qx', { ua: 'Mozilla/5.0 (iPhone) Safari/604.1' }), { params: { code: 'k7m3qx' } });
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/?start=1&p=K7M3QX&utm_source=partner&utm_medium=empfehlung');
    expect(db.tabellen.partner_clicks).toHaveLength(1);
    expect(Object.keys(db.zugriffe.find((z) => z.tabelle === 'partner_clicks')!.daten as object).sort()).toEqual(['partner_id', 'test']);
    expect(db.tabellen.partner_clicks[0]).toMatchObject({ partner_id: P_ID, test: false });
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

  it('neue Adresse: Zeile „wartet“ mit Nachweis, Anmeldelink + Team-Mail an die Testadresse, ohne BCC', async () => {
    const r = await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody() }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    const [p] = db.tabellen.partners;
    expect(p).toMatchObject({ status: 'wartet', email: 'erika@example.de', name: 'Erika Beispiel', code: null });
    expect((p.zustimmung as { texte: string[] }).texte).toHaveLength(3);
    expect(db.tabellen.partner_login_tokens).toHaveLength(1);
    expect(db.tabellen.partner_login_tokens[0]).toMatchObject({ zweck: 'anmeldung', partner_id: p.id });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    for (const aufruf of sendEmail.mock.calls) {
      expect(aufruf[0]).toBe('test-postfach@example.de');
      expect(aufruf[3]).toEqual({ skipBcc: true });
    }
    const betreffe = sendEmail.mock.calls.map((a) => (a[1] as { subject: string }).subject);
    expect(betreffe[0]).toBe('[TEST → erika@example.de] Ihr Anmeldelink zum Primundus-Partnerprogramm');
    expect(betreffe[1]).toBe('[TEST → info@primundus.de] Neue Partner-Anmeldung: Erika Beispiel');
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
    expect(await (await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody({ gestartet_ms: Date.now() }) }))).json()).toEqual({ ok: true });
    expect(db.tabellen.partners ?? []).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('fehlendes Häkchen ⇒ 400 mit Feld', async () => {
    const r = await anmeldung(anfrage('/api/partner/anmeldung', { methode: 'POST', body: anmeldeBody({ beruf: false }) }));
    expect(r.status).toBe(400);
    expect((await r.json()).felder).toHaveProperty('beruf');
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

  it('POST löst genau einmal ein: Cookie, 303 auf /partner, Adresse bestätigt', async () => {
    const token = tokenAnlegen();
    const r = await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', body: `token=${token}` }));
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('/partner');
    const cookie = r.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^pm_partner=v1\./);
    expect(cookie).toContain('HttpOnly');
    expect(db.tabellen.partner_login_tokens[0].verwendet_am).not.toBeNull();
    expect(db.tabellen.partners[0].email_bestaetigt_am).not.toBeNull();
    // zweites Mal: ungültig
    expect((await anmelden(anfrage('/api/partner/anmelden', { methode: 'POST', body: `token=${token}` }))).status).toBe(410);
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
