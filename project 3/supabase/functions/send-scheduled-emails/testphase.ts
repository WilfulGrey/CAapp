/* Testphase: Kundenmails an das Team umleiten.
 *
 * KOPIE von project 3/lib/portal-schutz.ts (flagGiltFuer +
 * testphaseUmleitung) — die Edge Function kann nicht aus lib/ importieren
 * (gleiche Lage wie names.ts / appendJobParam). Aenderungen SYNCHRON halten.
 *
 * Solange das Supabase-Secret PORTAL_TESTPHASE fuer das Portal gilt ("1" =
 * alle Portale, sonst Komma-Liste von Domains wie "pflege-helfer24.de"),
 * gehen alle Kundenmails an Leads aus diesem Portal (source
 * "portal:<domain>") an das Team statt an den Kunden. Der Lead traegt
 * weiter die echte Adresse — umgeleitet wird erst beim Versand. Der
 * Betreff nennt den eigentlichen Empfaenger. */
export const TESTPHASE_EMPFAENGER = "info@mamamia.app, martin@mamamia.app";

export function flagGiltFuer(flagWert: string | undefined, domain: string): boolean {
  const wert = (flagWert ?? "").trim();
  if (!wert) return false;
  if (wert === "1") return true;
  return wert.split(",").map((s) => s.trim().toLowerCase()).includes(domain.trim().toLowerCase());
}

export function testphaseUmleitung(
  lead: { source?: string | null; email?: string | null },
  flagWert: string | undefined,
  /* Ziel der Umleitung. Default ist das Team-Postfach; ein Override laesst
     einen einzelnen Durchlauf auf EINE Adresse zielen, ohne dass die halbe
     Firma Testpost bekommt. Quelle: PORTAL_TESTPHASE_EMPFAENGER. */
  empfaenger?: string | null,
): { empfaenger: string; betreffPraefix: string } | null {
  const source = (lead.source ?? "").toLowerCase();
  if (!source.startsWith("portal:")) return null;
  if (!flagGiltFuer(flagWert, source.slice("portal:".length))) return null;
  return {
    empfaenger: (empfaenger ?? "").trim() || TESTPHASE_EMPFAENGER,
    betreffPraefix: `[TESTPHASE → ${lead.email ?? "?"}] `,
  };
}

/* Anreise- und Absage-Mail im Test (ANREISE_MAILS / ABSAGE_MAILS = test, Registry #119, #219) — NUR hier, kein
 * Spiegel in lib/. detect markiert die Meldung mit metadata.test, die Zeile
 * geht dann wie die Testphase der Portale ans Team; der Betreff nennt den
 * Kunden, die Kopie an den Kunden (CC) faellt weg. */
export function anreiseTestUmleitung(
  emailType: string,
  metadata: unknown,
  kundenAdresse: string,
  empfaenger?: string | null,
): { empfaenger: string; betreffPraefix: string } | null {
  const name = emailType === "anreise" ? "Anreise" : emailType === "absage_nach_buchung" ? "Absage" : null;
  if (!name) return null;
  if (!metadata || typeof metadata !== "object" || (metadata as Record<string, unknown>).test !== true) return null;
  return {
    empfaenger: (empfaenger ?? "").trim() || TESTPHASE_EMPFAENGER,
    betreffPraefix: `[TEST ${name} → ${kundenAdresse}] `,
  };
}
