/*
 * Zielseiten je Suchabsicht für Google Ads (Plan 11.12.2026, Phase 2). Vier Adressen rendern die Rechner-Startseite mit
 * eigenem Thema (lib/zielseiten.ts); „/" bleibt unverändert. Quelltext- und Datentest wie startseiteClean.test.ts
 * (der Root-Vitest lädt keine Next-Seiten).
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ohneUmbruchTeile, ZIELSEITEN, ZIELSEITEN_THEMEN, zielseitenMetadata } from '../../project 3/lib/zielseiten';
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
    const suchwort: Record<string, RegExp> = { kosten: /kost/i, polnisch: /polnisch/i, sofort: /kurzfristig|sofort/i, anbieter: /Anbieter/ };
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
