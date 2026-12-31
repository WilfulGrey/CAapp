/**
 * A/B-Test im Kundenportal (t3, Registry #232, #236): heutige gegen neue Fassung vor dem ersten Speichern. NUR AUF DEM SERVER.
 *
 * Anders als im Rechner gibt es hier eine Anfrage, die Hälfte hängt deshalb fest am Kunden: Zeile `ab_test_portal` in
 * lead_events, metadata { test: 't3', haelfte }. Wer wiederkommt, sieht dieselbe Fassung, auch auf einem anderen Gerät.
 * Im Browser wird nichts gespeichert. Es nimmt teil, wer ab `seit` angefragt hat, noch nie gespeichert hat und kein
 * Testkunde ist. Neue Kunden bekommen die Hälfte mit weniger Kunden, bei Gleichstand entscheidet der Zufall.
 *
 * Ausgewertet wird jeder zugeteilte Kunde in seiner Hälfte, auch wenn die Antwort einmal zu spät kam und er in diesem
 * Besuch die heutige Fassung sah (src/lib/abTest.ts). Fertig ist, wer danach `patient_data_saved` hat.
 */
import { AB_TESTS, zuteilung, type Haelfte, type TestStand, type Zuteilung } from './ab-tests';
import { istEchterLead } from './wachstum';

export const PORTAL_EREIGNIS = 'ab_test_portal';
const NICHT_IM_TEST: Zuteilung = { los: null, zeigt: 'alt' };

type AbLead = {
  id: string; created_at: string; token_expires_at: string | null; patient_form_at: string | null; ist_test: boolean | null;
  source: string | null; status: string; email: string | null; vorname: string | null; nachname: string | null;
};
/** Die drei Zugriffe auf die Datenbank; die Route setzt sie ein, der Test eine Attrappe. */
export type AbDatenbank = {
  lead(token: string): Promise<AbLead | null>;
  /** Hälfte aus der ersten Zeile dieses Kunden ab `seit`. */
  haelfte(leadId: string, seit: string): Promise<Haelfte | null>;
  anzahl(haelfte: Haelfte, seit: string): Promise<number>;
  schreibe(leadId: string, haelfte: Haelfte): Promise<void>;
};

/** Beginn des Tages, oder der genaue Zeitpunkt, wenn einer dabeisteht. Die Tests starten im Winter, deshalb fest +01:00. */
export const seitZeitpunkt = (seit: string) => new Date(seit.includes('T') ? seit : `${seit}T00:00:00+01:00`).toISOString();

/** Neue Hälfte für einen Kunden, der noch keine hat. */
async function vergib(leadId: string, seit: string, db: AbDatenbank, zufall: () => number): Promise<Haelfte | null> {
  // Noch einmal lesen: Öffnet ein Kunde das Portal zweimal zugleich, steht die Zeile vielleicht schon da.
  const schonDa = await db.haelfte(leadId, seit);
  if (schonDa) return schonDa;
  const [alt, neu] = await Promise.all([db.anzahl('alt', seit), db.anzahl('neu', seit)]);
  await db.schreibe(leadId, alt === neu ? (zufall() < 0.5 ? 'alt' : 'neu') : alt < neu ? 'alt' : 'neu');
  // Es gilt die erste Zeile, auch wenn ein zweiter Server im selben Augenblick geschrieben hat.
  return db.haelfte(leadId, seit);
}

// Vergeben wird nacheinander, sonst sähen zwei neue Kunden im selben Augenblick denselben Stand und bekämen dieselbe Hälfte.
let schlange: Promise<unknown> = Promise.resolve();
/** Hängt die Datenbank, wartet der nächste Kunde höchstens so lange auf den vorigen; sein Portal zeigt nach 2,5 s ohnehin die heutige Fassung. */
export const SCHLANGE_MS = 2000;
function nacheinander<T>(aufgabe: () => Promise<T>): Promise<T> {
  const dran = schlange;
  const ergebnis = dran.then(aufgabe);
  schlange = dran.then(() => new Promise((weiter) => {
    const frist = setTimeout(weiter, SCHLANGE_MS);
    ergebnis.catch(() => undefined).then(() => { clearTimeout(frist); weiter(undefined); });
  }));
  return ergebnis;
}

export async function abFuerKunde(token: string, db: AbDatenbank, stand: TestStand = AB_TESTS.t3, zufall: () => number = Math.random): Promise<Zuteilung> {
  if (stand.phase === 'aus') return NICHT_IM_TEST;
  const seit = seitZeitpunkt(stand.seit);
  // Alles bis zur neuen Vergabe läuft vor der Schlange: Fremde Schlüssel und wiederkehrende Kunden halten niemanden auf.
  const lead = await db.lead(token);
  if (!lead || !istEchterLead(lead) || new Date(lead.created_at) < new Date(seit)) return NICHT_IM_TEST;
  const vorhanden = await db.haelfte(lead.id, seit);
  if (vorhanden) return zuteilung(stand, vorhanden);
  // Neu dazu kommt nur, wer die Seite vor dem Speichern sehen wird: noch nie gespeichert, und der Link führt nicht auf „Link abgelaufen“.
  if (lead.patient_form_at || (lead.token_expires_at && new Date(lead.token_expires_at) < new Date())) return NICHT_IM_TEST;
  const haelfte = await nacheinander(() => vergib(lead.id, seit, db, zufall));
  return haelfte ? zuteilung(stand, haelfte) : NICHT_IM_TEST;
}
