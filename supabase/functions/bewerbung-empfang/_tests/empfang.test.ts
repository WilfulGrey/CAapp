import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { empfangen, type Stand } from "../empfang.ts";
import type { Mail } from "../mails.ts";
import { bestaetigungDe, ort, vorname } from "../mails.ts";

const GEHEIM = "nur-fuer-tests";
async function sign(roh: string, g = GEHEIM) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(g), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(roh)))));
}
const wahl = (label: string, text: string) => ({ label, type: "MULTIPLE_CHOICE", value: ["a"], options: [{ id: "a", text }, { id: "b", text: "anders" }] });
const DE = [
  wahl("1. Wie viel Erfahrung hast du im Vertrieb?", "Über 5 Jahre"),
  { label: "4. Wie möchtest du deine ersten Kunden gewinnen?", type: "CHECKBOXES", value: ["x", "y"], options: [{ id: "x", text: "Eigenes Netzwerk" }, { id: "y", text: "Partner vor Ort" }] },
  { label: "4. Wie möchtest du deine ersten Kunden gewinnen? (Eigenes Netzwerk)", type: "CHECKBOXES", value: true },
  { label: "5. In welcher Region möchtest du starten?", type: "INPUT_TEXT", value: "Raum Köln" },
  { label: "Vor- und Nachname", type: "INPUT_TEXT", value: "thomas Beispiel" },
  { label: "Telefon", type: "INPUT_PHONE_NUMBER", value: "+4915100000000" },
  { label: "E-Mail", type: "INPUT_EMAIL", value: "thomas@example.org" },
];
const PL = [
  wahl("1. Jak dobrze mówisz po niemiecku?", "Dobrze, z drobnymi błędami"),
  { label: "Imię i nazwisko", type: "INPUT_TEXT", value: "Anna Przykład" },
  { label: "Telefon", type: "INPUT_PHONE_NUMBER", value: "+48600000000" },
  { label: "E-mail", type: "INPUT_EMAIL", value: "anna@example.org" },
];
function welt(stand: Stand = { bestaetigung_at: null, team_at: null }) {
  const post: { an: string; mail: Mail; antwortAn: string }[] = [];
  const kaputt = new Set<string>();
  return { post, kaputt, stand, deps: { geheim: GEHEIM, stand: () => Promise.resolve({ ...stand }),
    erledigt: (_: string, f: keyof Stand) => { stand[f] = "x"; return Promise.resolve(); },
    senden: (an: string, mail: Mail, antwortAn: string) => { if (kaputt.has(an)) return Promise.reject(new Error("SMTP")); post.push({ an, mail, antwortAn }); return Promise.resolve(); } } };
}
async function rufe(w: ReturnType<typeof welt>, formId: string, fields: unknown[], sig?: string | null) {
  const roh = JSON.stringify({ eventType: "FORM_RESPONSE", data: { submissionId: "s1", formId, fields } });
  const s = sig === undefined ? await sign(roh) : sig;
  return await empfangen(new Request("https://x.test", { method: "POST", body: roh, headers: s ? { "Tally-Signature": s } : {} }), w.deps);
}

Deno.test("Deutsch: Bestätigung an Bewerber, danach Team mit allen Antworten", async () => {
  const w = welt();
  assertEquals((await rufe(w, "Yjr58J", DE)).status, 200);
  assertEquals(w.post.map((m) => m.an), ["thomas@example.org", "info@primundus.de"]);
  const [b, t] = w.post;
  assertStringIncludes(b.mail.html, "Danke, Thomas!");
  assertStringIncludes(b.mail.html, "Deine Region (Raum Köln)");
  assertEquals(b.antwortAn, "info@primundus.de");
  assertStringIncludes(t.mail.html, "Eigenes Netzwerk, Partner vor Ort");
  assertStringIncludes(t.mail.html, "Über 5 Jahre");
  assertEquals(t.antwortAn, "thomas@example.org");
});
Deno.test("Polnisch: Bestätigung ganz auf Polnisch, ohne Vornamen", async () => {
  const w = welt();
  await rufe(w, "Arx74k", PL);
  assertEquals(w.post[0].mail.subject, "Mamy twoje zgłoszenie do Primundus");
  assert(!w.post[0].mail.text.includes("Anna"));
  assert(!/Datenschutz:|Danke|Bewerbung/.test(w.post[0].mail.text));
  assertStringIncludes(w.post[1].mail.subject, "Agenturbetreuer Polen, Anna Przykład");
});
Deno.test("ohne, mit falscher oder kaputter Unterschrift geht nichts raus", async () => {
  for (const s of [null, "kein base64 %%", await sign("etwas anderes"), await sign("x", "falsch")]) {
    const w = welt();
    assertEquals((await rufe(w, "Yjr58J", DE, s)).status, 401);
    assertEquals(w.post.length, 0);
  }
});
Deno.test("ohne Geheimwort ist der Eingang zu", async () => {
  const w = welt(); w.deps.geheim = "";
  assertEquals((await rufe(w, "Yjr58J", DE)).status, 503);
});
Deno.test("fremdes Formular wird ignoriert", async () => {
  const w = welt();
  assertEquals((await rufe(w, "xVXr95", DE)).status, 200);
  assertEquals(w.post.length, 0);
});
Deno.test("Wiederholung schickt nur, was noch fehlt", async () => {
  const w = welt(); w.kaputt.add("thomas@example.org");
  assertEquals((await rufe(w, "Yjr58J", DE)).status, 500);
  assertStringIncludes(w.post[0].mail.text, "konnte nicht verschickt werden");
  w.kaputt.clear();
  assertEquals((await rufe(w, "Yjr58J", DE)).status, 200);
  assertEquals(w.post.map((m) => m.an), ["info@primundus.de", "thomas@example.org"]);
  await rufe(w, "Yjr58J", DE);
  assertEquals(w.post.length, 2);
});
Deno.test("fremder Text und HTML kommen nicht in die Bestätigung", () => {
  assertEquals(vorname("www.werbung.de Jetzt"), "");
  assertEquals(vorname("<b>Max</b>"), "");
  assertEquals(vorname("ANNA-LENA Muster"), "Anna-Lena");
  assertEquals(ort("Gewinn auf boese.example"), "");
  assertEquals(ort("Frankfurt a. M. / Mainz"), "Frankfurt a. M. / Mainz");
  const m = bestaetigungDe({ name: "https://boese.example", telefon: "ruf an: 0900", email: "", region: "<a href=x>", antworten: [] });
  assert(!/boese|0900|href=x/.test(m.html + m.text));
  assertStringIncludes(m.html, "Danke!<br>");
});
