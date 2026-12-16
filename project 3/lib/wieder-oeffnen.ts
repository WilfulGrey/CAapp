/* Registry #170 — geschlossener Lead speichert seinen Patientenbogen selbst ⇒ wieder offen.

   Martin 23.11.2026: „Wenn ich einen Lead im Kostenrechner oder SA-Portal
   schließe, weil er sich zum Beispiel nicht meldet, er dann aber das
   Patientenprofil selbst ausfüllt, ist er nicht mehr unter den offenen Kunden …
   und wir finden den nicht. Durch Zufall nur, wenn wir die E-Mail sehen."

   Geschlossen heißt im Kostenrechner `nicht_interessiert` (Admin „Nachfassmails
   stoppen", Rückmeldeseite, ab mamamia-sadash#98 auch das SA-Portal). Das
   Speichern des Bogens (`patient_data_saved`) ließ den Status stehen. Ab jetzt
   setzt die Bridge den Lead zurück; welchen Status er bekommt, steht hier.

   Rückkehr-Status: Hat das SA-Portal geschlossen (Ereignis `sa_kunde_geschlossen`
   mit `status_vorher`, mamamia-sadash LeadClosureSync) und ist das das letzte
   Abschluss-Ereignis, kommt der Status von davor zurück — dieselbe Regel wie
   beim Öffnen im SA-Portal (CustomerOfferBridge::reopenLeadForCustomer). Sonst
   `angebot_requested`, wie der Admin-Knopf „Lead reaktivieren". */

/** Ereignisse, die über den Abschluss-Zustand eines Leads entscheiden; das
 *  jüngste zählt. Spiegel von CustomerOfferBridge::ABSCHLUSS_EREIGNISSE plus
 *  das eigene Wieder-offen-Ereignis. */
export const ABSCHLUSS_EREIGNISSE = [
  'sa_kunde_geschlossen',
  'sa_kunde_geoeffnet',
  'kunde_kein_interesse',
  'email_unsubscribed',
  'kunde_wieder_aktiv',
] as const;

export const STATUS_WIEDER_OFFEN = 'angebot_requested';

const RUECKKEHR = new Set([
  'info_requested',
  'angebot_requested',
  'folge_einsatz',
  'vertrag_abgeschlossen',
  'betreuung_beauftragt',
  'manuell_pruefen',
]);

export function statusNachWiederOeffnen(
  letztes: { event_type: string; metadata?: Record<string, unknown> | null } | null,
): string {
  if (letztes?.event_type !== 'sa_kunde_geschlossen') return STATUS_WIEDER_OFFEN;
  const m = letztes.metadata ?? {};
  const gesetzt = m.status_gesetzt === true || m.status_gesetzt === 'true';
  const vorher = typeof m.status_vorher === 'string' ? m.status_vorher : '';
  return gesetzt && RUECKKEHR.has(vorher) ? vorher : STATUS_WIEDER_OFFEN;
}

/* Registry #207: Abmeldung vom Mailversand zurücknehmen. Die Abmeldung ist ein Ereignis `email_unsubscribed`
   (Versand und Bridge prüfen genau diesen Typ); zurückgenommen wird sie durch Umbenennen, damit im Verlauf
   stehen bleibt, DASS und WANN der Kunde abgemeldet war.

   Aufgehoben wird NUR, was der Kunde beantwortet hat: Es braucht eine Bestätigungsmail, die nach seinem
   „Ja, E-Mails wieder erlauben“ rausging (`rechner_bestaetigung_gesendet` mit `metadata.einwilligung`),
   höchstens `EINWILLIGUNG_GILT_STUNDEN` alt — und nur Abmeldungen VOR dieser Mail. Wer sich danach wieder
   abmeldet, bleibt abgemeldet, auch wenn er den alten Link (`&m=best`) noch einmal öffnet oder den Code
   eintippt. Der Aufrufer hat das Postfach bewiesen: Code aus der Mail (`code`) oder ihr Link (`link`).
   Lesefehler ⇒ nichts aufheben. Der Client kommt von außen, damit diese Datei ohne Importe bleibt. */
export type EreignisDb = { from(tabelle: string): any };
export const EINWILLIGUNG_GILT_STUNDEN = 24;
export async function mailAbmeldungAufheben(
  db: EreignisDb,
  leadId: string,
  weg: 'code' | 'link',
  jetzt: Date = new Date(),
): Promise<boolean> {
  const { data: mails, error: e1 } = await db.from('lead_events').select('created_at, metadata')
    .eq('lead_id', leadId).eq('event_type', 'rechner_bestaetigung_gesendet')
    .order('created_at', { ascending: false }).limit(20);
  if (e1 || !Array.isArray(mails)) return false;
  const gefragt = Math.max(0, ...mails.filter((m) => m.metadata?.einwilligung).map((m) => new Date(m.created_at).getTime()));
  if (!gefragt || jetzt.getTime() - gefragt > EINWILLIGUNG_GILT_STUNDEN * 60 * 60 * 1000) return false;

  const { data, error: e2 } = await db.from('lead_events').select('id, metadata, created_at')
    .eq('lead_id', leadId).eq('event_type', 'email_unsubscribed');
  if (e2 || !Array.isArray(data)) return false;
  const davor = data.filter((z) => new Date(z.created_at).getTime() <= gefragt);
  if (davor.length === 0) return false;
  for (const z of davor) {
    const { error } = await db.from('lead_events').update({
      event_type: 'email_unsubscribed_aufgehoben',
      metadata: { ...(z.metadata ?? {}), aufgehoben_am: jetzt.toISOString(), aufgehoben_weg: weg },
    }).eq('id', z.id);
    // Nicht geschrieben = weiter abgemeldet: dann auch kein Ereignis „Einwilligung erneut“.
    if (error) { console.error('[abmeldung] Aufheben nicht gespeichert:', error.message); return false; }
  }
  await db.from('lead_events').insert({
    lead_id: leadId,
    event_type: 'mail_einwilligung_erneut',
    metadata: { weg, at: jetzt.toISOString() },
  });
  return true;
}

/* Registry #207: Der Kunde kam über den Link der Bestätigungsmail. Liegt zu seinem Lead noch eine wartende
   Rechner-Anfrage (höchstens LINK_STUNDEN alt), schickt `senden` sie ab — dieselbe Route wie mit dem Code.
   Die Zeile wird ZUERST beansprucht (ein `delete … returning`): Von zwei gleichzeitigen Klicks, oder Klick und
   Code zugleich, schickt nur einer ab. Scheitert das Absenden, kommt die Zeile zurück — der nächste Klick (und
   der Code) versuchen es wieder; liegt dort inzwischen eine neuere Anfrage, bleibt die neuere.
   `nichts` = keine wartende Anfrage (schon bestätigt, zu alt, nie gestellt); `fehler` = es gab eine, sie ist
   aber nicht angekommen, oder die Datenbank hat nicht geantwortet.
   ponytail: Stirbt der Prozess zwischen Beanspruchen und Absenden, ist die Anfrage weg (der Kunde sieht das
   alte Angebot) — bei Bedarf Spalte „in Arbeit seit“ statt Löschen. */
export const LINK_STUNDEN = 24;
export type LinkErgebnis = 'uebernommen' | 'nichts' | 'fehler';
export async function wartendeAnfrageAbsenden(
  db: EreignisDb,
  leadId: string,
  senden: (anfrage: unknown) => Promise<boolean>,
  jetzt: Date = new Date(),
): Promise<LinkErgebnis> {
  const ab = new Date(jetzt.getTime() - LINK_STUNDEN * 60 * 60 * 1000).toISOString();
  const { data, error } = await db.from('lead_bestaetigungscodes').delete()
    .eq('lead_id', leadId).gte('created_at', ab).not('anfrage', 'is', null).select();
  if (error || !Array.isArray(data)) return 'fehler';
  const zeile = data[0];
  if (!zeile) return 'nichts';
  let ok = false;
  try {
    ok = await senden(zeile.anfrage);
  } catch (e) {
    console.error('[link] Absenden wirft:', e instanceof Error ? e.message : String(e));
  }
  if (ok) return 'uebernommen';
  const { error: zurueck } = await db.from('lead_bestaetigungscodes').insert(zeile);
  if (zurueck) console.error('[link] Anfrage nicht zurückgelegt (neuere vorhanden?):', zurueck.message);
  return 'fehler';
}
