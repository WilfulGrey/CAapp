/*
 * Partnerprogramm (Registry #176): Partner-Code im Rechner und Kurzlink.
 * Cross-Import des puren Moduls project 3/lib/partner-code.ts (keine Next-/Supabase-Importe).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KENNUNG_MUSTER,
  PARTNER_CODE_MUSTER,
  PARTNER_SPEICHER_KEY,
  _partnerCodeVergessen,
  codeAusAdresse,
  istTestAufruf,
  istVorschauAbruf,
  neueKennung,
  neuerPartnerCode,
  normCode,
  partnerCode,
  partnerCodeMerken,
  zufallsZeichen,
} from '../../project 3/lib/partner-code';
import { CODE_ALPHABET, programmModus, rechnerZiel, partnerLink, seitenBasis, euro } from '../../project 3/lib/partner-programm';

function adresse(suche: string) {
  window.history.replaceState(null, '', `/${suche}`);
}

afterEach(() => {
  _partnerCodeVergessen();
  adresse('');
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('Alphabet und Format', () => {
  it('Alphabet ohne 0/O und 1/I/L, 31 Zeichen, ohne Doppelte', () => {
    for (const z of ['0', 'O', '1', 'I', 'L']) expect(CODE_ALPHABET).not.toContain(z);
    expect(CODE_ALPHABET).toHaveLength(31);
    expect(new Set(CODE_ALPHABET).size).toBe(31);
  });

  it('Muster passt genau zum Alphabet (gleiche Regel wie die CHECK-Bedingung der Migration)', () => {
    for (const z of CODE_ALPHABET) expect(PARTNER_CODE_MUSTER.test(z.repeat(6))).toBe(true);
    for (const z of ['0', 'O', '1', 'I', 'L', 'a', '-']) expect(PARTNER_CODE_MUSTER.test(`K7M3Q${z}`)).toBe(false);
    expect(PARTNER_CODE_MUSTER.test('K7M3QXX')).toBe(false);
    expect(PARTNER_CODE_MUSTER.test('K7M3Q')).toBe(false);
  });

  it('normCode: Großschreibung und Leerzeichen, sonst null', () => {
    expect(normCode(' k7m3qx ')).toBe('K7M3QX');
    expect(normCode('K7M3Q0')).toBeNull();
    expect(normCode(42)).toBeNull();
    expect(normCode(undefined)).toBeNull();
  });

  it('codeAusAdresse liest nur p', () => {
    expect(codeAusAdresse('?start=1&p=k7m3qx&utm_source=partner')).toBe('K7M3QX');
    expect(codeAusAdresse('?start=1&code=K7M3QX')).toBeNull();
    expect(codeAusAdresse('?p=ABC')).toBeNull();
  });

  it('istTestAufruf nur bei ptest=1', () => {
    expect(istTestAufruf('?p=K7M3QX&ptest=1')).toBe(true);
    expect(istTestAufruf('?p=K7M3QX&ptest=true')).toBe(false);
    expect(istTestAufruf('?p=K7M3QX')).toBe(false);
  });
});

describe('Zufall', () => {
  it('Code und Kennung haben das richtige Format', () => {
    const zufall = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 37) % 256);
    expect(neuerPartnerCode(zufall)).toMatch(PARTNER_CODE_MUSTER);
    expect(neueKennung(zufall)).toMatch(KENNUNG_MUSTER);
  });

  it('verwirft Bytes oberhalb des größten Vielfachen (kein Modulo-Übergewicht)', () => {
    // 248 = 8 * 31: 248..255 werden verworfen, 0 → 'A', 30 → '9'
    let runde = 0;
    const zufall = (n: number) => {
      runde += 1;
      return runde === 1 ? Uint8Array.from([255, 248, 0, 30, ...Array(n - 4).fill(250)]) : Uint8Array.from(Array(n).fill(1));
    };
    expect(zufallsZeichen(4, zufall)).toBe('A9BB');
  });
});

describe('Vorschau-Abrufe zählen nicht', () => {
  it.each([
    'WhatsApp/2.23.20.0 A',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Slackbot-LinkExpanding 1.0',
    'curl/8.1.2',
    '',
  ])('%s ⇒ Vorschau', (ua) => {
    expect(istVorschauAbruf(ua)).toBe(true);
  });

  it.each([
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 10; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/440.0]',
  ])('%s ⇒ Mensch', (ua) => {
    expect(istVorschauAbruf(ua)).toBe(false);
  });
});

describe('Code durch den Rechner tragen', () => {
  it('Modus adresse: Arbeitsspeicher, nichts im Tab-Speicher', () => {
    adresse('?start=1&p=K7M3QX');
    partnerCodeMerken('adresse');
    expect(window.sessionStorage.getItem(PARTNER_SPEICHER_KEY)).toBeNull();
    adresse('#schritt-3');
    expect(partnerCode('adresse')).toBe('K7M3QX');
  });

  it('Modus adresse: ohne Merken gilt die aktuelle Adresse', () => {
    adresse('?p=ABCDEF');
    expect(partnerCode('adresse')).toBe('ABCDEF');
    adresse('');
    expect(partnerCode('adresse')).toBeNull();
  });

  it('Modus tab: übersteht ein Neuladen ohne p in der Adresse', () => {
    adresse('?p=K7M3QX');
    partnerCodeMerken('tab');
    expect(window.sessionStorage.getItem(PARTNER_SPEICHER_KEY)).toBe('K7M3QX');
    _partnerCodeVergessen(); // „Neuladen“: Arbeitsspeicher leer
    adresse('');
    expect(partnerCode('tab')).toBe('K7M3QX');
    expect(partnerCode('adresse')).toBeNull();
  });

  it('Modus tab: gesperrter Speicher wirft nicht, Arbeitsspeicher reicht', () => {
    vi.spyOn(window.sessionStorage.__proto__, 'setItem').mockImplementation(() => { throw new Error('gesperrt'); });
    vi.spyOn(window.sessionStorage.__proto__, 'getItem').mockImplementation(() => { throw new Error('gesperrt'); });
    adresse('?p=K7M3QX');
    expect(() => partnerCodeMerken('tab')).not.toThrow();
    expect(partnerCode('tab')).toBe('K7M3QX');
    _partnerCodeVergessen();
    adresse('');
    expect(() => partnerCode('tab')).not.toThrow();
    expect(partnerCode('tab')).toBeNull();
  });

  it('ungültiger Code wird nicht gemerkt', () => {
    adresse('?p=K7M3Q0');
    partnerCodeMerken('tab');
    expect(partnerCode('tab')).toBeNull();
    expect(window.sessionStorage.getItem(PARTNER_SPEICHER_KEY)).toBeNull();
  });
});

describe('Hauptschalter und Adressen', () => {
  it('programmModus: Standard aus, auch bei unbekanntem Wert', () => {
    expect(programmModus(undefined)).toBe('aus');
    expect(programmModus('')).toBe('aus');
    expect(programmModus('an')).toBe('aus');
    expect(programmModus('Test')).toBe('test');
    expect(programmModus(' live ')).toBe('live');
  });

  it('rechnerZiel: ohne utm (nichts im Tab-Speicher vor der Einwilligung, A5), Test mit ptest, ohne Code nur Startseite', () => {
    expect(rechnerZiel('K7M3QX')).toBe('/?start=1&p=K7M3QX');
    expect(rechnerZiel('K7M3QX')).not.toMatch(/utm_/);
    expect(rechnerZiel('K7M3QX', true)).toBe('/?start=1&p=K7M3QX&ptest=1');
    expect(rechnerZiel(null)).toBe('/?start=1');
    expect(rechnerZiel('K7M3QX')).not.toContain('src=');
  });

  it('seitenBasis ohne NEXT_PUBLIC_SITE_URL wirft (kein Ersatz auf Prod)', () => {
    expect(() => seitenBasis({})).toThrow(/NEXT_PUBLIC_SITE_URL/);
    expect(seitenBasis({ NEXT_PUBLIC_SITE_URL: 'https://kostenrechner-staging.onrender.com/' })).toBe('https://kostenrechner-staging.onrender.com');
    expect(partnerLink('https://kostenrechner.primundus.de/', 'K7M3QX')).toBe('https://kostenrechner.primundus.de/e/K7M3QX');
  });

  it('euro: 300 € mit geschütztem Leerzeichen', () => {
    expect(euro(30000)).toBe('300 €');
    expect(euro(150050)).toBe('1.500,50 €');
  });
});
