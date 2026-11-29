/*
 * Partnerprogramm (Registry #176): Schreibregeln der zentralen Texte (ENTWURF) und das Einsetzen
 * von Link, Code und Name. Cross-Import des puren Moduls project 3/lib/partner-texte.ts.
 */
import { describe, expect, it } from 'vitest';
import * as T from '../../project 3/lib/partner-texte';
import { COMPANY } from '../../project 3/lib/company';

/** Alle Texte des Moduls, auch die Ausgaben der Text-Funktionen. */
function alleTexte(wert: unknown, aus: string[] = []): string[] {
  if (typeof wert === 'string') aus.push(wert);
  else if (typeof wert === 'function') {
    const f = wert as (...a: string[]) => unknown;
    alleTexte(f('E-7K3MX', '29.11.2026'), aus);
  } else if (Array.isArray(wert)) wert.forEach((w) => alleTexte(w, aus));
  else if (wert && typeof wert === 'object') Object.values(wert).forEach((w) => alleTexte(w, aus));
  return aus;
}

const TEXTE = [
  ...alleTexte(T.MATERIAL_REGELN),
  ...alleTexte(T.materialien(true)),
  ...alleTexte(T.ANTWORTLISTE),
  T.ANTWORT_TIPP,
  T.KENNZEICHNUNG_EINLEITUNG,
  ...alleTexte(T.KENNZEICHNUNG),
  ...alleTexte(T.WERBE_IDEEN),
  ...alleTexte(T.WERBE_GRENZEN),
  T.websiteBaustein('https://kostenrechner.primundus.de/e/K7M3QX'),
  ...alleTexte(T.BESCHREIBUNG),
  ...alleTexte(T.STUFEN_TEXTE),
  ...alleTexte(T.ARTEN),
  ...alleTexte(T.HAEKCHEN),
  T.AUSSCHLUSS_TITEL,
  ...alleTexte(T.AUSSCHLUSS_3_1),
  ...alleTexte(T.AUSSCHLUSS_3_3),
  ...alleTexte(T.UI),
  ...alleTexte(T.TESTMODUS),
  ...alleTexte(T.ANMELDE_SEITE),
  ...alleTexte(T.MAIL_TEXTE),
];

describe('Schreibregeln', () => {
  it('es gibt Texte', () => {
    expect(TEXTE.length).toBeGreaterThan(80);
  });

  it('kein „vermitteln“ außer „Vermittlungsgebühr“, den „Vermittlungsagenturen“ (3.3) und dem Verbot aus 7.2', () => {
    for (const t of TEXTE) {
      const ohneGebuehr = t
        .replace(/Vermittlungsgebühr/g, '')
        .replace(/Vermittlungsagenturen/g, '')
        .replace('Schreiben Sie nicht, Primundus vermittle Pflegekräfte', '');
      expect(ohneGebuehr.toLowerCase(), t).not.toContain('vermittl');
      expect(ohneGebuehr.toLowerCase(), t).not.toContain('vermittel');
    }
  });

  it('keine Tilde', () => {
    for (const t of TEXTE) expect(t, t).not.toContain('~');
  });

  it('Sie-Form: kein „du“/„dich“/„dein“ außerhalb der Du-Fassung', () => {
    const ohneDu = TEXTE.filter((t) => !T.materialien(true).find((m) => m.id === t || (m.id === 'B1-du' && (m.text === t || m.titel === t || m.hinweis === t))));
    for (const t of ohneDu) expect(t, t).not.toMatch(/\b(du|dich|dir|dein|deine|ihr bucht)\b/i);
  });

  it('Telefon und Mail aus lib/company.ts', () => {
    const b1 = T.materialien().find((m) => m.id === 'B1')!;
    expect(b1.text).toContain(COMPANY.telefon);
    expect(T.materialien().find((m) => m.id === 'B3')!.text).toContain(COMPANY.email);
  });

  it('Prämie aus PRAEMIE_CENT (300 €), nicht getippt', () => {
    const geld = T.ANTWORTLISTE.find((p) => p.frage.includes('Geld'))!;
    expect(geld.antwort).toContain('300 €');
  });
});

describe('Kennzeichnung', () => {
  it('jedes Material mit [LINK]: der Satz zur Vergütung steht VOR dem ersten Link (auch B5 „Was kostet das?“)', () => {
    const mitLink = T.materialien(true).filter((m) => m.text.includes('[LINK]'));
    expect(mitLink.map((m) => m.id)).toEqual(['B1', 'B1-du', 'B2', 'B3', 'B5']);
    for (const m of mitLink) {
      const verguetung = m.text.indexOf('Vergütung');
      expect(verguetung, m.id).toBeGreaterThan(-1);
      expect(verguetung, m.id).toBeLessThan(m.text.indexOf('[LINK]'));
    }
    // Jede Antwort der Liste mit Link trägt den Satz selbst (Partner kopieren auch einzelne Antworten)
    for (const p of T.ANTWORTLISTE.filter((x) => x.antwort.includes('[LINK]'))) {
      expect(p.antwort.indexOf('Vergütung'), p.frage).toBeGreaterThan(-1);
      expect(p.antwort.indexOf('Vergütung'), p.frage).toBeLessThan(p.antwort.indexOf('[LINK]'));
    }
  });

  it('Beschreibung von Primundus: beginnt mit „Werbung“ und dem Satz zur Vergütung', () => {
    expect(T.BESCHREIBUNG.kennzeichnung.startsWith('Werbung')).toBe(true);
    expect(T.BESCHREIBUNG.kennzeichnung).toContain('Vergütung');
  });

  it('„Bitte nicht“ übernimmt Bedingungen 7.2 (Wortlaut, nie „vermittelt“)', () => {
    const satz = T.WERBE_GRENZEN.find((g) => g.includes('Wortlaut'))!;
    expect(satz).toContain('Preise, Bewertungen, Auszeichnungen und Garantien');
    expect(satz).toContain('bei Primundus angestellt');
  });

  it('B2 beginnt mit „Werbung“', () => {
    expect(T.materialien().find((m) => m.id === 'B2')!.text.startsWith('Werbung')).toBe(true);
  });

  it('B4: Vergütungssatz steht beim Partnerfeld neben dem QR-Code', () => {
    const b4 = T.materialien().find((m) => m.id === 'B4')!.text;
    const qr = b4.indexOf('QR-Code scannen');
    const satz = b4.indexOf('erhält von Primundus eine Vergütung');
    expect(qr).toBeGreaterThan(-1);
    expect(satz).toBeGreaterThan(qr);
    expect(b4.slice(qr, satz)).not.toContain('RÜCKSEITE');
  });

  it('Website-Baustein: „Werbung“ und Vergütungssatz vor dem Link, rel="sponsored"', () => {
    const html = T.websiteBaustein('https://x.test/e/K7M3QX');
    expect(html.indexOf('Werbung')).toBeLessThan(html.indexOf('href='));
    expect(html.indexOf('Vergütung')).toBeLessThan(html.indexOf('href='));
    expect(html).toContain('rel="sponsored"');
  });
});

describe('Anmeldung: Ausschlüsse (Bedingungen 3.1, 3.3, 3.6)', () => {
  it('jede Gruppe aus 3.1 a–e steht in der sichtbaren Liste', () => {
    const liste = T.ausschlussGruppen(false).join(' | ');
    for (const wort of ['Ärztinnen und Ärzte', 'Pflegefachkräfte', 'Sozialdiensten', 'Entlassmanagement', 'Reha-Kliniken', 'Pflegeberater', 'Beratungsbesuche', 'Pflege- und Krankenkassen']) {
      expect(liste, wort).toContain(wort);
    }
  });

  it('3.3 nur mit AUSSCHLUSS_ERWEITERT (Vorschlag E4)', () => {
    expect(T.ausschlussGruppen(false)).toHaveLength(T.AUSSCHLUSS_3_1.length);
    expect(T.ausschlussGruppen(true)).toEqual([...T.AUSSCHLUSS_3_1, ...T.AUSSCHLUSS_3_3]);
    expect(T.AUSSCHLUSS_3_3.join(' ')).toMatch(/Apotheker.*Pflegedienste|Pflegedienste/);
  });

  it('vier Pflicht-Häkchen, eines für Kunden und Angehörige (3.6)', () => {
    expect(Object.keys(T.HAEKCHEN)).toEqual(['bedingungen', 'beruf', 'kunde', 'volljaehrig']);
    expect(T.HAEKCHEN.kunde).toContain('Kundin oder Kunde');
    expect(T.HAEKCHEN.kunde).toContain('Angehörige');
  });

  it('Prämienregel nennt die bezahlten Rechnungen (9.1 e)', () => {
    expect(T.UI.praemieRegel).toContain('Rechnungen');
  });
});

describe('Einsetzen', () => {
  const werte = { link: 'https://kostenrechner.primundus.de/e/K7M3QX', code: 'K7M3QX', name: 'Max Muster' };

  it('ersetzt [LINK], [CODE] und [NAME] überall, [NAME DES EMPFÄNGERS] bleibt', () => {
    for (const m of T.materialien(true)) {
      const t = T.materialEinsetzen(m.text, werte);
      expect(t, m.id).not.toMatch(/\[(LINK|CODE|NAME)\]/);
      if (m.text.includes('[LINK]')) expect(t, m.id).toContain(werte.link);
    }
    const b3 = T.materialEinsetzen(T.materialien().find((m) => m.id === 'B3')!.text, werte);
    expect(b3).toContain('[NAME DES EMPFÄNGERS]');
    expect(b3.trim().endsWith('Max Muster')).toBe(true);
    const b4 = T.materialEinsetzen(T.materialien().find((m) => m.id === 'B4')!.text, werte);
    expect(b4).toContain('Empfohlen von Max Muster · Partner-Code K7M3QX. Max Muster erhält von Primundus eine Vergütung');
  });

  it('Du-Fassung nur nach Freigabe', () => {
    expect(T.DU_FASSUNG_FREIGEGEBEN).toBe(false);
    expect(T.materialien().map((m) => m.id)).toEqual(['B1', 'B2', 'B3', 'B4', 'B5']);
    expect(T.materialien(true).map((m) => m.id)).toContain('B1-du');
  });

  it('Stand ist als Entwurf markiert', () => {
    expect(T.IST_ENTWURF).toBe(true);
    expect(T.TEXTE_STAND).toMatch(/Entwurf/);
  });
});
