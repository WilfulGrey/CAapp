/* Ablauf je Bewerbung, ohne Netz und Datenbank (Tests: _tests/). */
import { bestaetigungDe, bestaetigungPl, type Mail, teamMail } from "./mails.ts";
import { emailOk, FORMULARE, lesen, unterschriftOk } from "./tally.ts";

export interface Stand { bestaetigung_at: string | null; team_at: string | null }
export interface Deps {
  geheim: string;
  /** Zeile anlegen, falls neu, und den Stand liefern. */
  stand(id: string, formId: string): Promise<Stand>;
  erledigt(id: string, feld: keyof Stand): Promise<void>;
  senden(an: string, mail: Mail, antwortAn: string): Promise<void>;
}
const TEAM = "info@primundus.de";
const antwort = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function empfangen(req: Request, d: Deps): Promise<Response> {
  if (req.method !== "POST") return antwort(405, { error: "nur POST" });
  if (!d.geheim) return antwort(503, { error: "nicht konfiguriert" }); // lieber tot als offen
  const roh = await req.text();
  if (!await unterschriftOk(roh, req.headers.get("tally-signature"), d.geheim)) return antwort(401, { error: "nicht berechtigt" });

  // deno-lint-ignore no-explicit-any
  let e: any;
  try {
    e = JSON.parse(roh);
  } catch {
    return antwort(400, { error: "kein JSON" });
  }
  const form = FORMULARE[e?.data?.formId];
  const id = e?.data?.submissionId ?? e?.data?.responseId;
  if (e?.eventType !== "FORM_RESPONSE" || !form || typeof id !== "string" || !Array.isArray(e.data.fields)) {
    return antwort(200, { ignoriert: true });
  }

  const b = lesen(e.data.fields, form);
  const s = await d.stand(id, e.data.formId);
  let bestaetigt = !!s.bestaetigung_at;
  let fehler = false;
  if (!bestaetigt && emailOk(b.email)) {
    try {
      await d.senden(b.email, form.sprache === "pl" ? bestaetigungPl(b) : bestaetigungDe(b), TEAM);
      bestaetigt = true;
      await d.erledigt(id, "bestaetigung_at");
    } catch (x) {
      fehler = true;
      console.error("[bewerbung] Bestätigung:", (x as Error).message);
    }
  }
  if (!s.team_at) {
    try {
      await d.senden(TEAM, teamMail(form.stelle, b, e.data.formId, bestaetigt), emailOk(b.email) ? b.email : TEAM);
      await d.erledigt(id, "team_at");
    } catch (x) {
      fehler = true;
      console.error("[bewerbung] Team-Mail:", (x as Error).message);
    }
  }
  // 500 ⇒ Tally versucht es später erneut; verschickt wird dann nur, was noch fehlt.
  return fehler ? antwort(500, { error: "Versand unvollständig" }) : antwort(200, { ok: true });
}
