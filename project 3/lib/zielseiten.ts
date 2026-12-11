/**
 * Zielseiten je Suchabsicht für Google Ads (Plan 11.12.2026, Phase 2: „Zielseiten und Anzeigen").
 *
 * Vier Adressen zeigen dieselbe Rechner-Startseite mit eigener Überschrift, Unterzeile, Knopftext und
 * Themenblock. Alles andere (Fragebogen, Kontaktformular, Einwilligung, Portalübergang) bleibt gleich.
 * Ohne Thema rendert „/" unverändert.
 *
 * Regeln aus dem Plan (Abschnitt „Preisstrategie und gemeinsamer Seitenaufbau"):
 * - keine absoluten Preise, Einstiegspreise oder Eigenanteile → auf den Themenseiten entfallen deshalb
 *   der Kostenvergleich mit Pflegeheim (Beträge) und die Preis-Frage in den häufigen Fragen;
 * - `noindex`, kanonisch „/" (die Seiten sind nur für Anzeigen da, kein doppelter Inhalt im Index).
 *
 * Wortlaute: Entwurf, nicht freigegeben. Quelle und Änderungsbegründung:
 * seo-reports/analysen/ads-plan-2026-12/texte-v2.json und phase2-entwuerfe.md. Pur, ohne React/Next-Imports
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
  /** Hauptzeile der H1 (die Kopfzeile „24-Stunden-Pflege vom Testsieger" bleibt wie auf „/") */
  h1: string;
  unterzeile: string;
  /** Text des Hero-Knopfs; die Knöpfe weiter unten behalten „Angebot & Pflegekräfte ansehen" */
  knopf: string;
  block: { titel: string; absaetze: readonly string[] };
}

export const ZIELSEITEN: Record<ZielseitenThema, Zielseite> = {
  kosten: {
    pfad: '/24-stunden-pflege-kosten',
    titel: 'Was kostet 24-Stunden-Pflege? | PRIMUNDUS',
    beschreibung:
      'Berechnen Sie Ihre persönlichen Betreuungskosten und sehen Sie, welche Betreuungskräfte zu Ihrem Bedarf passen.',
    h1: 'Was kostet eine 24-Stunden-Pflege wirklich?',
    unterzeile:
      'Berechnen Sie Ihre persönlichen Betreuungskosten und sehen Sie, welche Betreuungskräfte zu Ihrem Bedarf passen.',
    knopf: 'Jetzt persönliche Kosten berechnen',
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
    titel: 'Polnische Pflegekräfte finden | PRIMUNDUS',
    beschreibung:
      'Beschreiben Sie Ihren Betreuungsbedarf. Im Kundenportal sehen Sie passende Betreuungskräfte aus Polen und Ihr persönliches Angebot.',
    h1: 'Jetzt verfügbare polnische Pflegekräfte finden',
    unterzeile:
      'Beschreiben Sie Ihren Betreuungsbedarf. Im Kundenportal sehen Sie passende Betreuungskräfte aus Polen und Ihr persönliches Angebot.',
    knopf: 'Passende Pflegekräfte ansehen',
    block: {
      titel: 'Wer kommt zu Ihnen nach Hause?',
      absaetze: [
        'Unsere Betreuungskräfte leben während des Einsatzes im Haushalt. Für sie ist ein eigenes Zimmer mit Bett vorgesehen.',
        'Im Portal sehen Sie, welche Betreuungskraft zu Ihrer Familie passen könnte, und können Erfahrung und Deutschkenntnisse vergleichen.',
      ],
    },
  },
  sofort: {
    pfad: '/betreuung-sofort',
    titel: 'Pflegekraft kurzfristig finden | PRIMUNDUS',
    beschreibung:
      'Prüfen Sie, welche Betreuungskräfte für Ihren gewünschten Start infrage kommen und welche Kosten für Ihre Familie entstehen.',
    h1: 'Sie benötigen kurzfristig eine Pflegekraft?',
    unterzeile:
      'Prüfen Sie, welche Betreuungskräfte für Ihren gewünschten Start infrage kommen und welche Kosten für Ihre Familie entstehen. Das gilt auch für die Zeit nach einem Krankenhausaufenthalt.',
    knopf: 'Jetzt Verfügbarkeit prüfen',
    block: {
      titel: 'So kann die Betreuung starten',
      absaetze: [
        'Beantworten Sie die Fragen im Rechner. Im Portal sehen Sie Ihr Angebot und passende Betreuungskräfte.',
        'Sobald Sie dort Ihre Pflegesituation vervollständigt haben, können sich verfügbare Kräfte bei Ihnen bewerben. Den möglichen Anreisetermin klären wir anhand Ihrer Situation und der aktuellen Verfügbarkeit.',
      ],
    },
  },
  anbieter: {
    pfad: '/24-stunden-pflege-anbieter',
    titel: 'Anbieter für 24-Stunden-Pflege | PRIMUNDUS',
    beschreibung:
      'Sehen Sie Ihr persönliches Angebot und passende Betreuungskräfte, bevor Sie sich entscheiden.',
    // Fassung „bei fehlendem Nachweis" aus dem Plan; „24-Stunden-Pflege vom 6-fachen Testsieger" ist Entscheidungsfrage.
    h1: 'Anbieter für 24-Stunden-Pflege vergleichen',
    unterzeile: 'Sehen Sie Ihr persönliches Angebot und passende Betreuungskräfte, bevor Sie sich entscheiden.',
    knopf: 'Angebot und Pflegekräfte ansehen',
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
