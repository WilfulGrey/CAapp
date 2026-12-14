/*
 * Metas Cookies `_fbc`/`_fbp` an der Anfrage (Registry #202).
 *
 * Damit meldet die Edge Function `meta-conversions` Meta, welche Anzeigenklicks
 * bis zum gespeicherten Profil kamen. Gelesen nur mit Marketing-Einwilligung,
 * gespeichert in eigenen Spalten, mit dem User-Agent nur, wenn ein Cookie da ist.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { metaKlickAusCookies, metaKlickFuerLead } from '../../project 3/lib/meta-klick';

const P3 = join(__dirname, '..', '..', 'project 3');
const FBC = 'fb.1.1765620000000.IwAR2F4-dbP0l7Mn1IawQQGCINEz7PYXQvwjNwB_qa2ofrHyiLjcbCRxTDMgk';
const FBP = 'fb.1.1765610000000.1234567890';

describe('metaKlickAusCookies', () => {
  it('liest _fbc und _fbp aus document.cookie', () => {
    expect(metaKlickAusCookies(`_ga=GA1.1.2; _fbp=${FBP}; _fbc=${encodeURIComponent(FBC)}`)).toEqual({ meta_fbc: FBC, meta_fbp: FBP });
  });

  it('ohne Cookies oder mit fremdem Format: nichts', () => {
    expect(metaKlickAusCookies(null)).toEqual({});
    expect(metaKlickAusCookies('_fbp=abc; _fbc=fb.1.123.x')).toEqual({});
    expect(metaKlickAusCookies('_fbc=fb.1.1765620000000.<script>')).toEqual({});
    expect(metaKlickAusCookies('x_fbc=' + FBC)).toEqual({});
  });
});

describe('metaKlickFuerLead', () => {
  it('nimmt gültige Cookies und den User-Agent', () => {
    expect(metaKlickFuerLead({ meta_fbc: FBC, meta_fbp: FBP, gclid: 'x' }, 'Mozilla/5.0')).toEqual({
      meta_fbc: FBC,
      meta_fbp: FBP,
      meta_ua: 'Mozilla/5.0',
    });
  });

  it('ohne Cookie wird nichts gespeichert, auch kein User-Agent', () => {
    expect(metaKlickFuerLead({ gclid: 'x' }, 'Mozilla/5.0')).toBeNull();
    expect(metaKlickFuerLead({ meta_fbc: 'kaputt' }, 'Mozilla/5.0')).toBeNull();
    expect(metaKlickFuerLead(undefined, 'Mozilla/5.0')).toBeNull();
  });

  it('kürzt einen überlangen User-Agent', () => {
    expect(metaKlickFuerLead({ meta_fbp: FBP }, 'x'.repeat(900))?.meta_ua).toHaveLength(500);
  });
});

describe('Verdrahtung', () => {
  it('der Rechner liest die Cookies nur mit Marketing-Einwilligung', () => {
    const src = readFileSync(join(P3, 'lib', 'analytics.ts'), 'utf8');
    expect(src).toMatch(/if \(cookieConsent\.hasCategory\('marketing'\)\) \{\s*params = \{ \.\.\.params, \.\.\.metaKlickAusCookies\(/);
  });

  it('die Route speichert sie in einem eigenen best-effort Update', () => {
    const src = readFileSync(join(P3, 'app', 'api', 'angebot-anfordern', 'route.ts'), 'utf8');
    expect(src).toContain("metaKlickFuerLead(adParams, request.headers.get('user-agent'))");
    expect(src).toMatch(/from\('leads'\)\.update\(metaKlick\)/);
  });
});
