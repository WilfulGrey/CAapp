/*
 * Klick-ID aus Googles Klick-Cookie `_gcl_aw` (Registry #200).
 *
 * Wer auf eine Anzeige klickt, geht und später ohne Klick-ID in der Adresse
 * wiederkommt, soll sein Profil trotzdem der Kampagne melden, die ihn gebracht
 * hat. Gelesen wird nur mit Marketing-Einwilligung, gespeichert in der eigenen
 * Spalte `gclid_cookie` — die Kanal-Zählung bleibt unverändert.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gclidAusGclCookie } from '../../project 3/lib/gcl-cookie';

const P3 = join(__dirname, '..', '..', 'project 3');

describe('gclidAusGclCookie', () => {
  it('liest die gclid aus GCL.<Zeitstempel>.<gclid>', () => {
    expect(gclidAusGclCookie('_ga=GA1.1.1; _gcl_aw=GCL.1765530000.Cj0KCQiA_abc-123XYZ; other=1'))
      .toBe('Cj0KCQiA_abc-123XYZ');
  });

  it('dekodiert URL-kodierte Werte', () => {
    expect(gclidAusGclCookie('_gcl_aw=GCL.1765530000.Cj0KCQiA%5Fabc123XYZ')).toBe('Cj0KCQiA_abc123XYZ');
  });

  it('ohne Cookie, mit fremdem Format oder ungültigen Zeichen: null', () => {
    expect(gclidAusGclCookie('')).toBeNull();
    expect(gclidAusGclCookie(null)).toBeNull();
    expect(gclidAusGclCookie('_gcl_au=1.1.123.456')).toBeNull(); // anderes Google-Cookie
    expect(gclidAusGclCookie('_gcl_aw=XYZ.1.Cj0KCQiAabc123')).toBeNull();
    expect(gclidAusGclCookie('_gcl_aw=GCL.1765530000')).toBeNull();
    expect(gclidAusGclCookie('_gcl_aw=GCL.1765530000.<script>alert1</script>')).toBeNull();
    expect(gclidAusGclCookie('_gcl_aw=GCL.1.kurz')).toBeNull();
    expect(gclidAusGclCookie('_gcl_aw=%E0%A4%A')).toBeNull(); // kaputte Kodierung
  });

  it('Name muss exakt _gcl_aw sein', () => {
    expect(gclidAusGclCookie('x_gcl_aw=GCL.1.Cj0KCQiAabc123')).toBeNull();
  });
});

describe('Verdrahtung (Quelltext-Wächter)', () => {
  const analytics = readFileSync(join(P3, 'lib', 'analytics.ts'), 'utf8');
  const route = readFileSync(join(P3, 'app', 'api', 'angebot-anfordern', 'route.ts'), 'utf8');

  it('der Rechner liest das Cookie nur ohne Klick-ID der Sitzung und nur mit Marketing-Einwilligung', () => {
    expect(analytics).toMatch(/!params\.gclid && !params\.wbraid && !params\.gbraid && cookieConsent\.hasCategory\('marketing'\)/);
    expect(analytics).toContain('gclid_cookie: gclid');
  });

  it('gclid_cookie steht NICHT in den Adress-Parametern und nicht in HERKUNFT_KEYS', () => {
    const adKeys = analytics.slice(analytics.indexOf('const AD_PARAM_KEYS'), analytics.indexOf('] as const;', analytics.indexOf('const AD_PARAM_KEYS')));
    expect(adKeys).not.toContain('gclid_cookie');
    const herkunft = route.slice(route.indexOf('const HERKUNFT_KEYS'), route.indexOf('] as const;', route.indexOf('const HERKUNFT_KEYS')));
    expect(herkunft).not.toContain('gclid_cookie');
  });

  it('die Route schreibt gclid_cookie in einem eigenen Update, nur ohne Klick-ID der Anfrage', () => {
    expect(route).toMatch(/!clickIds\.gclid && !clickIds\.wbraid && !clickIds\.gbraid/);
    expect(route).toMatch(/\.update\(\{ gclid_cookie: gclidCookie \}\)/);
  });
});
