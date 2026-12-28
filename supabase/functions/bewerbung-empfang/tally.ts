/* Tally-Webhook: Unterschrift prüfen und Antworten lesen. Format: https://tally.so/help/webhooks */
import type { Bewerbung } from "./mails.ts";

export interface Formular { sprache: "de" | "pl"; stelle: string; kurz: string[] }
export const FORMULARE: Record<string, Formular> = {
  Yjr58J: { sprache: "de", stelle: "Vertriebspartner Deutschland", kurz: ["Vertriebserfahrung", "Aktuell tätig", "Kennt sich mit Pflege aus", "Erste Kunden über", "Region", "Stunden pro Woche"] },
  Arx74k: { sprache: "pl", stelle: "Agenturbetreuer Polen", kurz: ["Deutsch", "Erfahrung Vertrieb/Kundenbetreuung", "Kennt die 24-Stunden-Pflege", "Nutzt schon", "Umgang mit neuen Werkzeugen", "Kann anfangen"] },
};

/** Tally-Signature = base64(HMAC-SHA256(Rohtext, Geheimwort)); crypto.subtle.verify vergleicht zeitkonstant. */
export async function unterschriftOk(roh: string, unterschrift: string | null, geheim: string): Promise<boolean> {
  if (!unterschrift || !geheim) return false;
  let sig: Uint8Array<ArrayBuffer>;
  try {
    sig = Uint8Array.from(atob(unterschrift), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(geheim), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return await crypto.subtle.verify("HMAC", key, sig, enc.encode(roh));
}

interface Feld { label?: string | null; type?: string; value?: unknown; options?: { id: string; text: string }[] }
function wert(f: Feld): string {
  if (Array.isArray(f.value)) return f.value.map((v) => f.options?.find((o) => o.id === v)?.text ?? String(v)).join(", ");
  return f.value === null || f.value === undefined ? "" : String(f.value).trim();
}

export function lesen(felder: Feld[], form: Formular): Bewerbung {
  const nachTyp = (t: string) => felder.filter((f) => f.type === t);
  const frage = (n: number) => felder.find((f) => (f.label ?? "").trim().startsWith(`${n}. `) && typeof f.value !== "boolean");
  const antworten = form.kurz.flatMap((kurz, i): [string, string][] => {
    const f = frage(i + 1);
    const w = f ? wert(f) : "";
    return w ? [[kurz, w.slice(0, 500)]] : [];
  });
  const name = nachTyp("INPUT_TEXT").find((f) => /nachname|imię/i.test(f.label ?? ""));
  return {
    name: name ? wert(name) : "",
    telefon: nachTyp("INPUT_PHONE_NUMBER").map(wert)[0] ?? "",
    email: nachTyp("INPUT_EMAIL").map(wert)[0] ?? "",
    antworten,
    region: antworten.find(([a]) => a === "Region")?.[1],
  };
}
export const emailOk = (e: string) => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(e) && e.length <= 200;
