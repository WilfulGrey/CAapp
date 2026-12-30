/**
 * Die drei Punkte von /kalkulation (Seite und Druck), der Preisseite (aus seit
 * Registry #80), der älteren Portal-Ansichten (Spiegel src/lib/heroPunkte.ts)
 * und der Mails (MAIL_HERO_PUNKTE). Bis Registry #158 (09.11.2026) standen sie
 * auch unter dem Hero-Knopf; dort stehen jetzt PORTAL_PUNKTE (unten).
 * Der Punkt „Bestpreisgarantie · Mehr Infos" hängt an GARANTIE.wort
 * und öffnet das Pop-up — er steht im Markup, nicht hier. Pur, ohne Imports.
 */
export const HERO_PUNKTE = [
  'Keine Vermittlungsgebühr',
  'Kein Vertrag vor Ihrer Auswahl',
  'Täglich kündbar, taggenau abgerechnet',
] as const;

/**
 * Die drei Punkte nach der Bestpreisgarantie unter dem Hero-Knopf und im Schluss-Block der Startseite. Seit Registry #158
 * (Martin 09.11.2026: „Punkte unter dem Button sind jetzt nicht die gleichen wie unter dem Preis … vereinheitlichen?“)
 * dieselben wie im Kundenportal: Spiegel von PORTAL_PUNKTE in src/lib/heroPunkte.ts, src/__tests__/heroPunkte.test.ts hält
 * beide gleich. Seit Registry #228 „Eigenes Personal mit A1-Schein“ statt „Keine Vorauszahlung“ (Martin 30.12.2026: „HIER
 * würde ich den punkt ersetzen durch: Eigenes Personal mit A1-Schein - auch im kundenportal alle punkte gleich“); belegt in
 * der FAQ „Ist das legal?“ (bei uns angestellt, A1-Bescheinigung für jeden Einsatz). HERO_PUNKTE bleibt für /kalkulation
 * (dort mit eigener Unterzeile je Punkt).
 */
export const PORTAL_PUNKTE = ['Eigenes Personal mit A1-Schein', 'Keine Vermittlungsgebühr', 'Keine Mindestlaufzeit'] as const;

/**
 * Punkte der Mails nach der Bestpreisgarantie: Bestätigung an Facebook-Leads (meta-leads-mails.ts) und Angebotsmail
 * (GARANTIE_PUNKTE in supabase/functions/send-scheduled-emails/kundenMails.ts, eigene Kopie wegen Deno). Registry #228 ändert
 * nur Startseite und Kundenportal; ob die Mails nachziehen, entscheidet Martin.
 */
export const MAIL_PUNKTE = ['Keine Vorauszahlung', 'Keine Vermittlungsgebühr', 'Keine Mindestlaufzeit'] as const;
