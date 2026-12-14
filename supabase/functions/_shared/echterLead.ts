// Wer zählt als echte Anfrage? EINE Regel für den Morgenbericht
// (daily-analytics-report) und den Google-Upload (upload-offline-conversions),
// Registry #200. Vorher stand die Namens-/Adressregel nur im Morgenbericht —
// der Upload meldete Testanfragen mit Klick-ID als Profil an Google.

export function isRealLead(lead: { vorname?: string | null; nachname?: string | null; email?: string | null } | null | undefined): boolean {
  if (!lead) return false;
  const v = (lead.vorname ?? "").toLowerCase();
  const n = (lead.nachname ?? "").toLowerCase();
  const e = (lead.email ?? "").toLowerCase();
  if (v.includes("test")) return false;
  if (n.includes("test")) return false;
  if (e.includes("test")) return false;
  if (e.includes("mailinator")) return false;
  if (e.includes("example.com")) return false;
  if (e.includes("wyzzi")) return false;
  if (e.includes("mamamia")) return false;
  // Registry #179: interne Adressen wie im Morgenbericht „SEO & SEA“ (beide Mails zählen gleich)
  if (e.includes("@primundus.de")) return false;
  return true;
}

/** Testanfrage: im Admin markiert (`leads.ist_test`) oder an Name/E-Mail erkennbar. */
export function istTestAnfrage(
  lead: { ist_test?: boolean | null; vorname?: string | null; nachname?: string | null; email?: string | null } | null | undefined,
): boolean {
  return !!lead?.ist_test || !isRealLead(lead);
}
