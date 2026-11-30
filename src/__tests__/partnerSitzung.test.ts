// @vitest-environment node
/*
 * Partnerprogramm (Registry #176): Sitzung (Cookie pm_partner, HMAC), Herkunft der POST-Anfragen,
 * Prüfung des Anmeldeformulars. Cross-Import des puren Moduls project 3/lib/partner-sitzung.ts.
 */
import { describe, expect, it } from 'vitest';
import {
  SitzungsGeheimnisFehlt,
  anmeldungVerwerfen,
  cookieAusHeader,
  formularStempel,
  formularStempelPruefen,
  originErlaubt,
  pruefeAnmeldung,
  sitzungLoeschenCookie,
  sitzungPruefen,
  sitzungsCookie,
  sitzungsWert,
  zustimmungsNachweis,
} from '../../project 3/lib/partner-sitzung';
import { HAEKCHEN } from '../../project 3/lib/partner-texte';
import { BEDINGUNGEN_VERSION } from '../../project 3/lib/partner-programm';

const GEHEIM = 'x'.repeat(48);
const ID = '5b0b7d9e-2c4f-4a3e-9f1d-0a1b2c3d4e5f';
const JETZT = 1_800_000_000_000;
const gueltig = () => sitzungsWert({ partnerId: ID, version: 3, ablauf: JETZT + 60_000 }, GEHEIM);

describe('Sitzungswert', () => {
  it('Rundweg: erstellt, geprüft, Daten zurück', () => {
    const w = gueltig();
    expect(w.startsWith(`v1.${ID}.3.${JETZT + 60_000}.`)).toBe(true);
    expect(sitzungPruefen(w, GEHEIM, JETZT)).toEqual({ partnerId: ID, version: 3, ablauf: JETZT + 60_000 });
  });

  it('abgelaufen ⇒ null', () => {
    expect(sitzungPruefen(gueltig(), GEHEIM, JETZT + 60_000)).toBeNull();
  });

  it('falsches Geheimnis ⇒ null', () => {
    expect(sitzungPruefen(gueltig(), 'y'.repeat(48), JETZT)).toBeNull();
  });

  it('manipulierte Teile ⇒ null (Version, Partner, Ablauf, Signatur, Präfix)', () => {
    const [v, id, ver, ab, sig] = gueltig().split('.');
    expect(sitzungPruefen([v, id, '4', ab, sig].join('.'), GEHEIM, JETZT)).toBeNull();
    expect(sitzungPruefen([v, '5b0b7d9e-2c4f-4a3e-9f1d-0a1b2c3d4e50', ver, ab, sig].join('.'), GEHEIM, JETZT)).toBeNull();
    expect(sitzungPruefen([v, id, ver, String(JETZT + 9_999_999), sig].join('.'), GEHEIM, JETZT)).toBeNull();
    expect(sitzungPruefen([v, id, ver, ab, `${sig.slice(0, -1)}A`].join('.'), GEHEIM, JETZT)).toBeNull();
    expect(sitzungPruefen(['v2', id, ver, ab, sig].join('.'), GEHEIM, JETZT)).toBeNull();
    expect(sitzungPruefen(`${gueltig()}.mehr`, GEHEIM, JETZT)).toBeNull();
    expect(sitzungPruefen('', GEHEIM, JETZT)).toBeNull();
    expect(sitzungPruefen(null, GEHEIM, JETZT)).toBeNull();
  });

  it('fehlendes oder zu kurzes Geheimnis ⇒ Fehler statt Ersatz', () => {
    expect(() => sitzungsWert({ partnerId: ID, version: 1, ablauf: JETZT }, undefined)).toThrow(SitzungsGeheimnisFehlt);
    expect(() => sitzungsWert({ partnerId: ID, version: 1, ablauf: JETZT }, 'kurz')).toThrow(SitzungsGeheimnisFehlt);
    expect(() => sitzungPruefen(gueltig(), undefined, JETZT)).toThrow(SitzungsGeheimnisFehlt);
    expect(() => sitzungPruefen(gueltig(), '', JETZT)).toThrow(SitzungsGeheimnisFehlt);
  });

  it('ungültige Daten werden nicht signiert', () => {
    expect(() => sitzungsWert({ partnerId: 'kein-uuid', version: 1, ablauf: JETZT }, GEHEIM)).toThrow();
    expect(() => sitzungsWert({ partnerId: ID, version: 0, ablauf: JETZT }, GEHEIM)).toThrow();
  });
});

describe('Cookie', () => {
  it('liest den Wert aus dem Cookie-Header', () => {
    const w = gueltig();
    expect(cookieAusHeader(`a=1; pm_partner=${encodeURIComponent(w)}; b=2`, 'pm_partner')).toBe(w);
    expect(cookieAusHeader('a=1', 'pm_partner')).toBeNull();
    expect(cookieAusHeader(null, 'pm_partner')).toBeNull();
  });

  it('Flags: HttpOnly, SameSite=Lax, Path=/, 30 Tage, Secure nur in Produktion', () => {
    const c = sitzungsCookie('wert', true);
    expect(c).toContain('pm_partner=wert');
    expect(c).toContain('HttpOnly');
    expect(c).toContain('SameSite=Lax');
    expect(c).toContain('Path=/');
    expect(c).toContain(`Max-Age=${30 * 24 * 3600}`);
    expect(c).toContain('Secure');
    expect(sitzungsCookie('wert', false)).not.toContain('Secure');
    expect(sitzungLoeschenCookie(true)).toContain('Max-Age=0');
  });
});

describe('Herkunft der POST-Anfragen', () => {
  it('eigene Basis und eigener Host erlaubt, fremde nicht, ohne Origin nicht', () => {
    const o = { basis: 'https://kostenrechner.primundus.de', host: 'kostenrechner.primundus.de' };
    expect(originErlaubt('https://kostenrechner.primundus.de', o)).toBe(true);
    expect(originErlaubt('https://boese.example', o)).toBe(false);
    expect(originErlaubt('http://kostenrechner.primundus.de', o)).toBe(false);
    expect(originErlaubt(null, o)).toBe(false);
    expect(originErlaubt('kein url', o)).toBe(false);
  });

  it('lokal auch http', () => {
    expect(originErlaubt('http://localhost:3000', { host: 'localhost:3000' })).toBe(true);
    expect(originErlaubt('http://staging.example', { host: 'staging.example' })).toBe(false);
  });
});

describe('Anmeldeformular', () => {
  const gut = { name: '  Max   Muster ', email: ' Max@Example.de ', art: 'privatperson', bedingungen: true };

  it('gültig ⇒ bereinigte Daten', () => {
    expect(pruefeAnmeldung(gut)).toEqual({ ok: true, daten: { name: 'Max Muster', email: 'max@example.de', art: 'privatperson' } });
  });

  it('nur das Häkchen „Teilnahmebedingungen“ ist Pflicht, und nur als echtes true', () => {
    for (const wert of ['true', 1, false, undefined]) {
      const r = pruefeAnmeldung({ ...gut, bedingungen: wert });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(Object.keys(r.fehler)).toEqual(['bedingungen']);
    }
  });

  it('frühere Häkchen (beruf, kunde, volljaehrig) sind nicht mehr nötig und stören nicht', () => {
    expect(pruefeAnmeldung(gut).ok).toBe(true);
    expect(pruefeAnmeldung({ ...gut, beruf: true, kunde: true, volljaehrig: true }).ok).toBe(true);
    expect(pruefeAnmeldung({ ...gut, beruf: false, kunde: false, volljaehrig: false }).ok).toBe(true);
  });

  it('Art nur aus der Liste, Name 2–120, E-Mail gültig', () => {
    expect(pruefeAnmeldung({ ...gut, art: 'pflegedienst' }).ok).toBe(false);
    expect(pruefeAnmeldung({ ...gut, name: 'X' }).ok).toBe(false);
    expect(pruefeAnmeldung({ ...gut, name: 'X'.repeat(121) }).ok).toBe(false);
    expect(pruefeAnmeldung({ ...gut, email: 'kein-at' }).ok).toBe(false);
    expect(pruefeAnmeldung(null).ok).toBe(false);
  });

  it('Honigtopf und Ausfüllzeit ab dem signierten Stempel', () => {
    const jetzt = 1_000_000_000_000;
    const stempel = (ms: number) => formularStempel(ms, GEHEIM);
    expect(anmeldungVerwerfen({ website: 'spam', formular: stempel(jetzt - 10_000) }, jetzt, GEHEIM)).toBe('honigtopf');
    expect(anmeldungVerwerfen({ formular: stempel(jetzt - 1000) }, jetzt, GEHEIM)).toBe('zu_schnell');
    expect(anmeldungVerwerfen({}, jetzt, GEHEIM)).toBe('ohne_zeit');
    expect(anmeldungVerwerfen({ formular: stempel(jetzt - 2 * 24 * 3600 * 1000) }, jetzt, GEHEIM)).toBe('zu_alt');
    expect(anmeldungVerwerfen({ website: '', formular: stempel(jetzt - 10_000) }, jetzt, GEHEIM)).toBeNull();
  });

  it('Stempel: eine selbst gewählte Zahl oder ein fremd signierter Stempel gilt nicht', () => {
    const jetzt = 1_000_000_000_000;
    expect(formularStempelPruefen(formularStempel(jetzt, GEHEIM), GEHEIM)).toBe(jetzt);
    expect(anmeldungVerwerfen({ formular: jetzt - 10_000 }, jetzt, GEHEIM)).toBe('ohne_zeit');
    expect(anmeldungVerwerfen({ gestartet_ms: jetzt - 10_000 }, jetzt, GEHEIM)).toBe('ohne_zeit');
    expect(anmeldungVerwerfen({ formular: formularStempel(jetzt - 10_000, 'y'.repeat(48)) }, jetzt, GEHEIM)).toBe('ohne_zeit');
    const gefaelscht = formularStempel(jetzt - 10_000, GEHEIM).replace(/^f1\.\d+/, `f1.${jetzt - 20_000}`);
    expect(formularStempelPruefen(gefaelscht, GEHEIM)).toBeNull();
    expect(() => formularStempel(jetzt, undefined)).toThrow(SitzungsGeheimnisFehlt);
  });

  it('Nachweis enthält Version der Bedingungen, den einen Satz und den Zeitpunkt', () => {
    const n = zustimmungsNachweis(new Date('2026-12-01T10:00:00Z'));
    expect(n).toEqual({
      version: BEDINGUNGEN_VERSION,
      texte: [HAEKCHEN.bedingungen],
      at: '2026-12-01T10:00:00.000Z',
    });
    expect(n).not.toHaveProperty('ausschluss');
    expect(BEDINGUNGEN_VERSION).toBe('entwurf-2026-11-29-fassung-2-haekchen-4');
  });
});
