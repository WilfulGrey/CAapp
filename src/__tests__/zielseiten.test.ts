/*
 * Zielseiten je Suchabsicht für Google Ads (Plan 11.12.2026, Phase 2). Vier Adressen rendern die Rechner-Startseite mit
 * eigenem Thema (lib/zielseiten.ts); „/" bleibt unverändert. Quelltext- und Datentest wie startseiteClean.test.ts
 * (der Root-Vitest lädt keine Next-Seiten).
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUSZEICHNUNG, ohneUmbruchTeile, TELEFON, ZIELSEITEN, ZIELSEITEN_THEMEN, zielseitenMetadata } from '../../project 3/lib/zielseiten';
import { faqs, faqsOhneBetraege } from '../../project 3/components/calculator/faqData';

const p3 = join(__dirname, '..', '..', 'project 3');
const lies = (datei: string) => readFileSync(join(p3, datei), 'utf8');
const sichtbar = (t: string) => {
  const z = ZIELSEITEN[t as keyof typeof ZIELSEITEN];
  return [z.h1, z.unterzeile, z.knopf, z.block.titel, ...z.block.absaetze].join(' ');
};

describe('Zielseiten je Suchabsicht: Routen', () => {
  it('je Thema eine Route, die die Startseite mit diesem Thema rendert, noindex und kanonisch „/"', () => {
    for (const thema of ZIELSEITEN_THEMEN) {
      const ordner = ZIELSEITEN[thema].pfad.slice(1);
      const datei = `app/${ordner}/page.tsx`;
      expect(existsSync(join(p3, datei)), datei).toBe(true);
      const quelle = lies(datei);
      expect(quelle).toContain(`<Startseite thema="${thema}" />`);
      expect(quelle).toContain(`zielseitenMetadata('${thema}')`);
      expect(quelle).toContain("export const dynamic = 'force-dynamic'");
      const meta = zielseitenMetadata(thema);
      expect(meta.robots).toEqual({ index: false, follow: true });
      expect(meta.alternates?.canonical).toBe('/');
    }
  });

  it('die Pfade sind verschieden und kollidieren mit keiner bestehenden Seite', () => {
    const pfade = ZIELSEITEN_THEMEN.map((t) => ZIELSEITEN[t].pfad);
    expect(new Set(pfade).size).toBe(4);
    for (const p of pfade) expect(['/', '/kosten-berechnen', '/sofortangebot', '/bestpreisgarantie', '/live']).not.toContain(p);
  });

  it('„/" rendert den Baustein ohne Thema; Kostenvergleich, FAQ-Schema und Preis-Frage nur ohne Thema', () => {
    expect(lies('app/page.tsx')).toContain('return <Startseite />;');
    const s = lies('components/calculator/Startseite.tsx');
    expect(s).toContain('{!z && <ComparisonSection />}');
    expect(s).toContain('<FAQSection ohnePreis={!!z} />');
    expect(s).toMatch(/\{!z && \(\s*<script\s+type="application\/ld\+json"/);
    expect(s).toContain('knopfText={z?.knopf}');
    // Ohne Thema dieselbe H1 wie bisher.
    expect(s).toContain("'Passende Pflegekräfte sofort finden.'");
  });

  it('die Middleware fasst die Zielseiten nicht an (Matcher unverändert)', () => {
    const config = lies('middleware.ts').split('export const config')[1];
    for (const t of ZIELSEITEN_THEMEN) expect(config).not.toContain(ZIELSEITEN[t].pfad);
  });
});

describe('Zielseiten je Suchabsicht: Texte (Plan 11.12.2026 + Fakten-Regeln)', () => {
  it('keine Beträge, Einstiegspreise oder Eigenanteile', () => {
    for (const t of ZIELSEITEN_THEMEN) {
      const text = `${sichtbar(t)} ${ZIELSEITEN[t].titel} ${ZIELSEITEN[t].beschreibung}`;
      expect(text, t).not.toMatch(/\d\s?(€|Euro)|€|ab\s+\d/);
    }
  });

  it('das Suchwort steht in H1 oder Unterzeile', () => {
    const suchwort: Record<string, RegExp> = { kosten: /kost/i, polnisch: /polnisch/i, sofort: /kurzfristig|sofort/i, anbieter: /24-Stunden-Pflege/ }; // Martin 11.12.2026: H1 „Pflegekräfte … vergleichen“ statt „Anbieter … vergleichen“; „Anbieter“ steht im Themenblock
    for (const t of ZIELSEITEN_THEMEN) expect(`${ZIELSEITEN[t].h1} ${ZIELSEITEN[t].unterzeile}`, t).toMatch(suchwort[t]);
  });

  it('nie „vermitteln", keine A1-Zuspitzung, keine Zahl im Hero, keine Verfügbarkeit einzelner Kräfte', () => {
    for (const t of ZIELSEITEN_THEMEN) {
      const text = sichtbar(t);
      expect(text, t).not.toMatch(/[Vv]ermittl/);
      expect(text, t).not.toMatch(/A1-Bescheinigung (liegt|vor)|liegt .*A1.* vor/);
      expect(ZIELSEITEN[t].h1, t).not.toMatch(/6\s*[x×]|in Folge/i);
      expect(text, t).not.toMatch(/Verfügbarkeit vergleichen/);
    }
  });

  it('normaler Bindestrich im Suchwort, Umbruch per CSS (kein U+2011)', () => {
    for (const t of ZIELSEITEN_THEMEN) expect(sichtbar(t), t).not.toContain('‑');
    expect(ohneUmbruchTeile('Was kostet eine 24-Stunden-Pflege wirklich?')).toEqual([
      { text: 'Was kostet eine ', ganz: false },
      { text: '24-Stunden-Pflege', ganz: true },
      { text: ' wirklich?', ganz: false },
    ]);
  });

  it('Fragen ohne Beträge: nur die Preis-Frage fällt heraus, alle anderen bleiben', () => {
    const ohne = faqsOhneBetraege();
    expect(faqs.length - ohne.length).toBe(1);
    expect(ohne.map((f) => f.question)).not.toContain('Was kostet eine 24-Stunden-Pflege ungefähr?');
    for (const f of ohne) expect(`${f.question} ${f.answer}`).not.toMatch(/\d\s?(€|Euro)/);
  });
});

describe('Zielseiten: Martins Vorgaben vom 11.12.2026', () => {
  it('H1, Knopf und Kernsätze wörtlich', () => {
    expect(ZIELSEITEN.kosten.h1).toBe('Was kostet eine 24-Stunden-Pflege zu Hause?');
    expect(ZIELSEITEN.kosten.knopf).toBe('Kosten berechnen');
    expect(ZIELSEITEN.polnisch.h1).toBe('Polnische Pflegekräfte für Ihr Zuhause');
    expect(ZIELSEITEN.polnisch.knopf).toBe('Pflegekräfte finden');
    expect(ZIELSEITEN.polnisch.unterzeile).toMatch(/bei Primundus angestellt/);
    expect(ZIELSEITEN.polnisch.unterzeile).toMatch(/Erfahrung und Deutschkenntnisse/);
    expect(ZIELSEITEN.sofort.h1).toBe('Kurzfristig eine Pflegekraft finden');
    expect(ZIELSEITEN.sofort.unterzeile).toBe('Sobald Ihr Betreuungsprofil vollständig ist, erhalten Sie innerhalb von 60 Minuten erste Bewerbungen.');
    expect(ZIELSEITEN.sofort.knopf).toBe('Verfügbarkeit prüfen');
    expect(ZIELSEITEN.sofort.block.titel).toBe('Anreise in 3 Tagen möglich');
    expect(ZIELSEITEN.anbieter.h1).toBe('Pflegekräfte für 24-Stunden-Pflege vergleichen');
    expect(ZIELSEITEN.anbieter.unterzeile).toBe('Sehen Sie Ihr persönliches Angebot und passende Pflegekräfte, bevor Sie sich entscheiden.');
    expect(ZIELSEITEN.anbieter.knopf).toBe('Pflegekräfte vergleichen');
    expect(AUSZEICHNUNG).toBe('6× Testsieger DIE WELT');
  });

  it('Pflegeheim-Vergleich mit Beträgen nur auf der Kosten-Seite, Anruf nur auf Sofort, Auszeichnung nur auf Anbieter', () => {
    const mit = (f: 'vergleich' | 'anruf' | 'auszeichnung') => ZIELSEITEN_THEMEN.filter((t) => ZIELSEITEN[t][f]);
    expect(mit('vergleich')).toEqual(['kosten']);
    expect(mit('anruf')).toEqual(['sofort']);
    expect(mit('auszeichnung')).toEqual(['anbieter']);
    const s = lies('components/calculator/Startseite.tsx');
    // Vergleich zwischen Knopf/Punkten (MultiStepForm) und Sternen.
    const knopf = s.indexOf('<MultiStepForm mode="cta"');
    const vergleich = s.indexOf('<VergleichKurz />');
    const sterne = s.indexOf('<BewertungsZeile stand={bewertung} />');
    expect(knopf).toBeGreaterThan(-1);
    expect(vergleich).toBeGreaterThan(knopf);
    expect(sterne).toBeGreaterThan(vergleich);
    expect(s).toContain('unterDemKnopf={z?.anruf ? <AnrufZeile /> : undefined}');
    // Die Auszeichnung steht vor der H1, nicht in ihr (Hero-Regel 28.08. bleibt für die H1).
    expect(s.indexOf('{AUSZEICHNUNG}')).toBeLessThan(s.indexOf('<h1'));
    expect(s).toContain('href="#testsieger"');
  });

  it('Telefon: Klick-zum-Anrufen, Nummer bricht nicht um', () => {
    expect(TELEFON.href).toBe('tel:+4989200000830');
    expect(TELEFON.anzeige).toBe('089 200 000 830');
    expect(lies('components/calculator/Startseite.tsx')).toContain('<strong className="whitespace-nowrap font-bold text-[#1C1C1C]">{TELEFON.anzeige}</strong>');
  });

  it('der kurze Vergleich nutzt dieselben Karten und Beträge wie der Abschnitt auf „/“', () => {
    const v = lies('components/calculator/ComparisonSection.tsx');
    expect(v.match(/<VergleichKarten /g)).toHaveLength(2);
    for (const t of ['3.364 €', 'ab ca. 923 €', 'Beim Grundpreis rund 2.440 € weniger im Monat', 'vdek, Stand 1. Juli 2026']) expect(v.split(t)).toHaveLength(2);
  });
});
