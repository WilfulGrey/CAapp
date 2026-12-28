/* Bewerbungen aus den Tally-Formularen (Vertriebspartner DE, Agenturbetreuer PL): schickt sofort die Bestätigung
 * in der Sprache des Formulars und eine Mail ans Team. Kein Login davor (verify_jwt = false), Schutz ist die
 * Tally-Unterschrift; Geheimwort = Vault-Eintrag bewerbung_tally_secret. Speichert keine personenbezogenen Daten,
 * nur welche Einsendung schon beantwortet ist (Tabelle bewerbung_mails). Registry #217. */
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.10";
import { empfangen, type Stand } from "./empfang.ts";
import type { Mail } from "./mails.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function senden(an: string, mail: Mail, antwortAn: string) {
  const { data: c, error } = await db.rpc("get_smtp_config");
  if (error || !c?.user) throw new Error(`SMTP-Konfiguration: ${error?.message ?? "leer"}`);
  const transport = nodemailer.createTransport({
    host: c.host, port: parseInt(c.port || "587"), secure: false, requireTLS: true, tls: { minVersion: "TLSv1.2" },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000, auth: { user: c.user, pass: c.pass },
  });
  await transport.sendMail({ from: `"Primundus" <${c.from}>`, to: an, replyTo: antwortAn, ...mail });
}

Deno.serve(async (req) => {
  try {
    const { data: geheim, error: gError } = await db.rpc("bewerbung_tally_geheim");
    if (gError) throw new Error(`Geheimwort: ${gError.message}`);
    return await empfangen(req, {
      geheim: geheim ?? "",
      async stand(id, formId) {
        const neu = await db.from("bewerbung_mails").upsert({ submission_id: id, form_id: formId }, { onConflict: "submission_id", ignoreDuplicates: true });
        if (neu.error) throw new Error(neu.error.message);
        const { data, error } = await db.from("bewerbung_mails").select("bestaetigung_at, team_at").eq("submission_id", id).single();
        if (error) throw new Error(error.message);
        return data as Stand;
      },
      async erledigt(id, feld) {
        const { error } = await db.from("bewerbung_mails").update({ [feld]: new Date().toISOString() }).eq("submission_id", id);
        // Mail ist raus: nur melden, sonst schickte die Wiederholung sie doppelt.
        if (error) console.error(`[bewerbung] ${feld} nicht vermerkt:`, error.message);
      },
      senden,
    });
  } catch (e) {
    console.error("[bewerbung]", (e as Error).message);
    return new Response(JSON.stringify({ error: "Fehler" }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
