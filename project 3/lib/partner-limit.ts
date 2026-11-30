/* Grenzen je Absender für das Partnerprogramm (Registry #176) — pure Logik, nur Arbeitsspeicher.
 *
 * Warum im Arbeitsspeicher und nicht in einer Tabelle: Klicks und Anmeldungen sollen ohne IP
 * gespeichert werden (Auftrag: „nur Zeitstempel und Code, keine IP“). Die IP wird hier mit einem
 * Geheimnis gehasht, als Schlüssel einer begrenzten Liste gehalten und nie geschrieben. Nach einem
 * Neustart ist die Liste leer; das ist gewollt. Gilt je Server-Prozess (der Kostenrechner läuft auf
 * Render als ein Dienst); die Grenzen in der Datenbank (Links je Adresse, neue Anmeldungen je Stunde,
 * Klicks je Code und Stunde) gelten zusätzlich und überall.
 */
import { createHmac } from 'crypto';

export interface Limit {
  /** true ⇒ erlaubt (und gezählt); false ⇒ Grenze erreicht, nichts gezählt. */
  erlaubt(schluessel: string, jetztMs: number): boolean;
  /** Nur für Tests. */
  leeren(): void;
}

/** Höchstens `max` Ereignisse je Schlüssel in `fensterMs`. Mehr als `maxSchluessel` Schlüssel ⇒ die
 *  ältesten fliegen raus (Speicher bleibt begrenzt, auch bei einer Flut wechselnder IPs). */
export function neuesLimit(max: number, fensterMs: number, maxSchluessel = 20_000): Limit {
  const zeiten = new Map<string, number[]>();
  return {
    erlaubt(schluessel, jetztMs) {
      const ab = jetztMs - fensterMs;
      const liste = (zeiten.get(schluessel) ?? []).filter((t) => t > ab);
      if (liste.length >= max) {
        zeiten.set(schluessel, liste);
        return false;
      }
      liste.push(jetztMs);
      zeiten.delete(schluessel); // neu einfügen ⇒ steht hinten (zuletzt benutzt)
      zeiten.set(schluessel, liste);
      while (zeiten.size > maxSchluessel) {
        const aeltester = zeiten.keys().next().value;
        if (aeltester === undefined) break;
        zeiten.delete(aeltester);
      }
      return true;
    },
    leeren() {
      zeiten.clear();
    },
  };
}

/** IP aus den Kopfzeilen (Cloudflare, sonst erster Eintrag von x-forwarded-for). */
export function absenderIp(header: (name: string) => string | null): string | null {
  const cf = header('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const erste = header('x-forwarded-for')?.split(',')[0]?.trim();
  return erste || header('x-real-ip')?.trim() || null;
}

/** Schlüssel aus der IP: HMAC mit dem Sitzungsgeheimnis, gekürzt. Ohne IP oder Geheimnis ⇒ null
 *  (dann greifen nur die Grenzen in der Datenbank). */
export function absenderSchluessel(ip: string | null, geheimnis: string | undefined): string | null {
  if (!ip || !geheimnis || geheimnis.trim().length < 32) return null;
  return createHmac('sha256', geheimnis).update(`partner-limit:${ip}`, 'utf8').digest('base64url').slice(0, 22);
}
