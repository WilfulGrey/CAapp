/**
 * Zielseiten je Suchabsicht für Google Ads (Plan 11.12.2026, Phase 2: „Zielseiten und Anzeigen").
 *
 * Vier Adressen zeigen dieselbe Rechner-Startseite mit eigener Überschrift, Unterzeile, Knopftext und
 * Themenblock. Alles andere (Fragebogen, Kontaktformular, Einwilligung, Portalübergang) bleibt gleich.
 * Ohne Thema rendert „/" unverändert.
 *
 * Regeln aus dem Plan (Abschnitt „Preisstrategie und gemeinsamer Seitenaufbau"):
 * - keine absoluten Preise, Einstiegspreise oder Eigenanteile → auf den Themenseiten entfallen deshalb
 *   der Kostenvergleich mit Pflegeheim (Beträge) und die Preis-Frage in den häufigen Fragen. Ausnahme (Martin 11.12.):
 *   die Kosten-Seite zeigt den Pflegeheim-Vergleich mit Beträgen, früh unter dem Knopf (`vergleich`);
 * - `noindex`, kanonisch „/" (die Seiten sind nur für Anzeigen da, kein doppelter Inhalt im Index).
 *
 * Wortlaute: Martins Vorgaben vom 11.12.2026 (H1, Knopf, Kernsätze), Rest Entwurf. Quelle und Begründung:
 * seo-reports/analysen/ads-plan-2026-12/texte-v3.json und phase2-entwuerfe-v2.md. Pur, ohne React/Next-Imports
 * außer dem Metadata-Typ, damit der Root-Vitest die Datei direkt laden kann.
 */
import type { Metadata } from 'next';

export const ZIELSEITEN_THEMEN = ['kosten', 'polnisch', 'sofort', 'anbieter'] as const;
export type ZielseitenThema = (typeof ZIELSEITEN_THEMEN)[number];

export interface Zielseite {
  /** Adresse unter kostenrechner.primundus.de */
  pfad: string;
  /** Browser-Tab (die Seite ist noindex) */
  titel: string;
  beschreibung: string;
  /** Hauptzeile der H1 (die Kopfzeile „24-Stunden-Pflege vom Testsieger" bleibt wie auf „/", außer bei `auszeichnung`) */
  h1: string;
  unterzeile: string;
  /** Text des Hero-Knopfs; die Knöpfe weiter unten behalten „Angebot & Pflegekräfte ansehen" */
  knopf: string;
  block: { titel: string; absaetze: readonly string[] };
  /** Kurzer Pflegeheim-Vergleich MIT Beträgen direkt unter Knopf und Punkten (nur Kosten; Martin 11.12.2026: gezielte
   *  Ausnahme von der Preisregel, das persönliche Angebot bleibt im Portal). */
  vergleich?: true;
  /** Anruf-Link direkt unter dem Hero-Knopf (nur Sofort). */
  anruf?: true;
  /** Zeile „6× Testsieger DIE WELT" (Link auf die Testsieger-Karte mit Beleg) statt der Kopfzeile über der H1 (nur Anbieter;
   *  das WELT-Siegel steht wie auf „/" im Foto darüber). */
  auszeichnung?: true;
}

/** Wortlaut wie die einzeilige Form der Testsieger-Linie (Memory testsieger-formulierungslinie, Martin 11.12. bestätigt). */
export const AUSZEICHNUNG = '6× Testsieger DIE WELT';
/** Telefon und Zeiten wie im Schluss-Band (FinalCTA) und Memory erreichbarkeit-notfallnummer. */
export const TELEFON = { anzeige: '089 200 000 830', href: 'tel:+4989200000830', zeiten: 'täglich 8–20 Uhr', frage: 'Lieber direkt sprechen?' } as const;

export const ZIELSEITEN: Record<ZielseitenThema, Zielseite> = {
  kosten: {
    pfad: '/24-stunden-pflege-kosten',
    titel: 'Was kostet 24-Stunden-Pflege zu Hause? | PRIMUNDUS',
    beschreibung:
      'Berechnen Sie Ihre persönlichen Betreuungskosten und vergleichen Sie sie mit einem Pflegeheim.',
    h1: 'Was kostet eine 24-Stunden-Pflege zu Hause?',
    unterzeile:
      'Berechnen Sie Ihre persönlichen Betreuungskosten und sehen Sie, welche Betreuungskräfte zu Ihrem Bedarf passen.',
    knopf: 'Kosten berechnen',
    vergleich: true,
    block: {
      titel: 'Was bestimmt Ihren Preis?',
      absaetze: [
        'Wie viele Personen betreut werden, wie viel Unterstützung im Alltag oder nachts nötig ist und welche Deutschkenntnisse Sie wünschen, beeinflusst die Kosten. Zum Monatspreis kommen Kost und Logis und die Reisekosten pro Fahrt hinzu.',
        'Nach Ihrer Anfrage sehen Sie im Kundenportal Ihr persönliches Angebot und passende Betreuungskräfte. Je nach persönlicher Situation können Leistungen der Pflegekasse Ihre Ausgaben senken.',
      ],
    },
  },
  polnisch: {
    pfad: '/polnische-pflegekraefte',
    titel: 'Polnische Pflegekräfte für Ihr Zuhause | PRIMUNDUS',
    beschreibung:
      'Unsere Pflegekräfte aus Polen sind bei Primundus angestellt. Im Kundenportal vergleichen Sie Erfahrung und Deutschkenntnisse.',
    h1: 'Polnische Pflegekräfte für Ihr Zuhause',
    unterzeile:
      'Unsere Pflegekräfte aus Polen sind bei Primundus angestellt. Im Kundenportal vergleichen Sie Erfahrung und Deutschkenntnisse der passenden Kräfte.',
    knopf: 'Pflegekräfte finden',
    block: {
      titel: 'Wer kommt zu Ihnen nach Hause?',
      absaetze: [
        'Unsere Betreuungskräfte leben während des Einsatzes im Haushalt. Für sie ist ein eigenes Zimmer mit Bett vorgesehen.',
        'Sie sind in Polen sozialversichert. Das belegt die A1-Bescheinigung.',
      ],
    },
  },
  sofort: {
    pfad: '/betreuung-sofort',
    titel: 'Kurzfristig eine Pflegekraft finden | PRIMUNDUS',
    beschreibung:
      'Sobald Ihr Betreuungsprofil vollständig ist, erhalten Sie innerhalb von 60 Minuten erste Bewerbungen. Anreise in 3 Tagen möglich.',
    h1: 'Kurzfristig eine Pflegekraft finden',
    unterzeile: 'Sobald Ihr Betreuungsprofil vollständig ist, erhalten Sie innerhalb von 60 Minuten erste Bewerbungen.',
    knopf: 'Verfügbarkeit prüfen',
    anruf: true,
    block: {
      titel: 'Anreise in 3 Tagen möglich',
      absaetze: [
        'Beantworten Sie die Fragen im Rechner. Im Portal sehen Sie Ihr Angebot und passende Betreuungskräfte.',
        'Den Anreisetermin stimmen wir mit Ihnen ab, auch für die Zeit nach einem Krankenhausaufenthalt.',
      ],
    },
  },
  anbieter: {
    pfad: '/24-stunden-pflege-anbieter',
    titel: 'Pflegekräfte für 24-Stunden-Pflege vergleichen | PRIMUNDUS',
    beschreibung:
      'Sehen Sie Ihr persönliches Angebot und passende Pflegekräfte, bevor Sie sich entscheiden.',
    h1: 'Pflegekräfte für 24-Stunden-Pflege vergleichen',
    unterzeile: 'Sehen Sie Ihr persönliches Angebot und passende Pflegekräfte, bevor Sie sich entscheiden.',
    knopf: 'Pflegekräfte vergleichen',
    auszeichnung: true,
    block: {
      titel: 'Woran Sie einen verlässlichen Anbieter erkennen',
      absaetze: [
        'Klären Sie vor dem Abschluss, wer Ihre Betreuungskraft beschäftigt, welche Kosten entstehen und wie eine Kündigung geregelt ist.',
        'Bei Primundus sehen Sie das persönliche Angebot und können die Betreuungskräfte im Kundenportal vergleichen, bevor Sie sich für eine Betreuung entscheiden.',
      ],
    },
  },
};

/** Metadaten einer Themenseite: eigener Titel, noindex, kanonisch auf die Startseite. */
export function zielseitenMetadata(thema: ZielseitenThema): Metadata {
  const z = ZIELSEITEN[thema];
  return {
    title: z.titel,
    description: z.beschreibung,
    robots: { index: false, follow: true },
    alternates: { canonical: '/' },
  };
}

/**
 * Text in Stücke teilen, damit „24-Stunden-Pflege" am Handy nicht nach „24-" umbricht. Normaler Bindestrich im
 * Text (Suchwort bleibt lesbar), der Umbruch wird per CSS verhindert (Prüfung 11.12.: kein U+2011).
 */
export function ohneUmbruchTeile(text: string): { text: string; ganz: boolean }[] {
  return text
    .split(/(24-Stunden-Pflege)/)
    .filter((t) => t.length > 0)
    .map((t) => ({ text: t, ganz: t === '24-Stunden-Pflege' }));
}
