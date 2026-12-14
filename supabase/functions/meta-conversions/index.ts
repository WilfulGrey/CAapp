// Supabase Edge Function: meta-conversions (Registry #202)
// Alle 30 Minuten von pg_cron getriggert (Migration
// 20261214120000_meta_profil_signal.sql, nur Prod). Meldet Meta (Facebook +
// Instagram), welche Leads bis zum Kostenrechner und zum gespeicherten
// Patientenprofil kommen — damit Meta auf diese Leute optimieren kann.
// Fachlogik und Grenzen: capi.ts. Doku: docs/meta-ads-tracking.md
// §„Rückmeldung an Meta“.
//
// Verhalten:
//   - Ohne Zugang (Env META_CAPI_TOKEN oder Vault meta_capi_token über RPC
//     get_meta_capi_secrets): 200 {skipped} — nichts passiert.
//   - Jedes Ereignis einzeln (wenige am Tag): ein kaputtes Ereignis reißt keine
//     anderen mit. Gemeldete und endgültig gescheiterte stehen in
//     meta_conversion_uploads und gehen nie wieder raus; vorläufige Fehler
//     (Zugang, Limit, Meta-Störung, Netz) bleiben offen und laufen beim
//     nächsten Mal wieder.
//   - Testanfragen und Testkontakte aus dem Formular nie.
//
// Manuell:
//   curl -X POST -H "Authorization: Bearer <service_role_key>" \
//     https://<project>.supabase.co/functions/v1/meta-conversions
//   Body {"dryRun": true} — nur zählen, nichts senden;
//   {"testEventCode": "TEST12345"} — an Meta senden, erscheint nur unter
//   „Ereignisse testen“ im Events Manager, nichts wird markiert.

import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import {
  bewerteAntwort,
  eventsBody,
  type FbLeadZeile,
  formularMeldungen,
  GRAPH_URL,
  klickMeldungen,
  type LeadZeile,
  MAX_ALTER_TAGE,
  type Meldung,
  META_PIXEL_ID,
  VERKNUEPFUNG_MAX_TAGE,
  verknuepfe,
} from "./capi.ts";

const PIXEL_ID = Deno.env.get("META_PIXEL_ID") ?? META_PIXEL_ID;
const LEAD_SPALTEN = "id, created_at, email, telefon, vorname, nachname, ist_test, meta_fbc, meta_fbp, meta_ua";

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function jwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  const ab = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

// deno-lint-ignore no-explicit-any
type Db = any;

/** Alle Zeilen einer Abfrage, blätternd (PostgREST liefert höchstens 1.000 je Aufruf). */
async function alle<T>(abfrage: (von: number, bis: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let von = 0; ; von += 1000) {
    const { data, error } = await abfrage(von, von + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** Erstes patient_data_saved je Lead (egal wann), in Stücken. */
async function ersteProfile(db: Db, leadIds: string[]): Promise<Map<string, string>> {
  const erstes = new Map<string, string>();
  const ids = [...new Set(leadIds)];
  for (let i = 0; i < ids.length; i += 200) {
    const teil = ids.slice(i, i + 200);
    const zeilen = await alle<{ lead_id: string; created_at: string }>((von, bis) =>
      db.from("lead_events").select("lead_id, created_at").eq("event_type", "patient_data_saved")
        .in("lead_id", teil).order("created_at", { ascending: true }).range(von, bis)
    );
    for (const z of zeilen) if (!erstes.has(z.lead_id)) erstes.set(z.lead_id, z.created_at);
  }
  return erstes;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!bearer || (!timingSafeEqual(bearer, serviceKey) && jwtRole(bearer) !== "service_role")) {
    return json(401, { error: "unauthorized" });
  }

  let dryRun = false;
  let testEventCode = "";
  try {
    const body = await req.json();
    dryRun = body?.dryRun === true;
    if (typeof body?.testEventCode === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(body.testEventCode)) {
      testEventCode = body.testEventCode;
    }
  } catch {
    // leerer Body ist ok (Cron schickt {})
  }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);

  // Zugang: Env zuerst, sonst Vault (das CLI-Token darf keine Function-Secrets setzen — wie Google/OpenAI).
  let token = Deno.env.get("META_CAPI_TOKEN") ?? "";
  if (!token) {
    const { data, error } = await db.rpc("get_meta_capi_secrets");
    if (error) console.log(`meta-conversions: Vault-RPC fehlgeschlagen: ${error.message}`);
    const t = (data as { capiToken?: unknown } | null)?.capiToken;
    if (typeof t === "string") token = t;
  }
  if (!token && !dryRun) {
    console.log("meta-conversions: kein Zugang (Env/Vault) — skip");
    return json(200, { skipped: "meta capi token not configured" });
  }

  const jetzt = Date.now();
  const meldungen: Meldung[] = [];
  try {
    // 1) Formular-Leads der letzten Wochen und die Anfragen, die zu ihnen gehören können
    const fbSeit = new Date(jetzt - (VERKNUEPFUNG_MAX_TAGE + MAX_ALTER_TAGE) * 86_400_000).toISOString();
    const fbLeads = await alle<FbLeadZeile>((von, bis) =>
      db.from("fb_leads").select("id, created_time, name, email, phone, lead_id, rechner_at")
        .gte("created_time", fbSeit).order("created_time", { ascending: true }).range(von, bis)
    );
    const kandidaten = fbLeads.length
      ? await alle<LeadZeile>((von, bis) =>
        db.from("leads").select(LEAD_SPALTEN).gte("created_at", fbLeads[0].created_time)
          .order("created_at", { ascending: true }).range(von, bis)
      )
      : [];
    // Fest verknüpfte Anfrage kann älter sein als das Formular (dieselbe Person fragte früher schon an).
    const bekannt = new Set(kandidaten.map((l) => l.id));
    const fehlend = [...new Set(fbLeads.map((f) => f.lead_id).filter((x): x is string => !!x && !bekannt.has(x)))];
    for (let i = 0; i < fehlend.length; i += 200) {
      const { data, error } = await db.from("leads").select(LEAD_SPALTEN).in("id", fehlend.slice(i, i + 200));
      if (error) throw new Error(error.message);
      kandidaten.push(...(data ?? []));
    }
    // Profile nur für Anfragen, die wirklich zu einem Formular gehören.
    const verknuepft = fbLeads.map((f) => verknuepfe(f, kandidaten)?.lead.id).filter((x): x is string => !!x);

    // 2) Klick-Leads: Anfragen mit Metas Cookies, deren Ereignisse noch im Fenster liegen können
    const klickSeit = new Date(jetzt - (VERKNUEPFUNG_MAX_TAGE + MAX_ALTER_TAGE) * 86_400_000).toISOString();
    const klickLeads = await alle<LeadZeile>((von, bis) =>
      db.from("leads").select(LEAD_SPALTEN).gte("created_at", klickSeit)
        .or("meta_fbc.not.is.null,meta_fbp.not.is.null").order("created_at", { ascending: true }).range(von, bis)
    );

    const profile = await ersteProfile(db, [...verknuepft, ...klickLeads.map((l) => l.id)]);

    for (const fb of fbLeads) meldungen.push(...formularMeldungen(fb, kandidaten, profile, jetzt));
    for (const l of klickLeads) meldungen.push(...klickMeldungen(l, profile.get(l.id), jetzt));
  } catch (e) {
    return json(500, { error: `lesen: ${e instanceof Error ? e.message : String(e)}` });
  }

  // 3) Schon gemeldet oder endgültig gescheitert ⇒ raus
  const erledigt = new Set<string>();
  const schluessel = [...new Set(meldungen.map((m) => m.schluessel))];
  for (let i = 0; i < schluessel.length; i += 100) {
    const { data, error } = await db.from("meta_conversion_uploads").select("schluessel, ereignis")
      .in("schluessel", schluessel.slice(i, i + 100));
    if (error) return json(500, { error: `meta_conversion_uploads: ${error.message}` });
    for (const z of (data ?? []) as Array<{ schluessel: string; ereignis: string }>) erledigt.add(`${z.schluessel}|${z.ereignis}`);
  }
  const offen = meldungen.filter((m) => !erledigt.has(`${m.schluessel}|${m.ereignis}`));

  const jeEreignis: Record<string, number> = {};
  for (const m of offen) jeEreignis[m.ereignis] = (jeEreignis[m.ereignis] ?? 0) + 1;
  if (dryRun || offen.length === 0) {
    return json(200, { dryRun, offen: offen.length, jeEreignis, gemeldet: 0 });
  }

  // 4) Einzeln melden — mit Zeitgrenze, damit ein langsames Meta die Function nicht ins Limit laufen lässt;
  //    der Rest geht beim nächsten Lauf.
  const frist = Date.now() + 100_000;
  let gemeldet = 0;
  let endgueltig = 0;
  let spaeter = 0;
  const notizen: string[] = [];
  for (const m of offen) {
    if (Date.now() > frist) { spaeter++; continue; }
    let status = 0;
    let code: number | null = null;
    let text = "";
    try {
      const res = await fetch(`${GRAPH_URL}/${PIXEL_ID}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: eventsBody([m.event], testEventCode || undefined),
        signal: AbortSignal.timeout(15_000),
      });
      status = res.status;
      text = (await res.text()).slice(0, 400);
      try { code = Number(JSON.parse(text)?.error?.code) || null; } catch { code = null; }
    } catch (e) {
      text = e instanceof Error ? e.message : String(e);
    }
    const urteil = bewerteAntwort(status, code);
    if (urteil !== "uploaded" || testEventCode) notizen.push(`${m.ereignis} ${status}: ${text}`.slice(0, 300));
    if (testEventCode) continue; // Testlauf: nichts markieren

    if (urteil === "retry") { spaeter++; continue; }
    const { error: markFehler } = await db.from("meta_conversion_uploads").upsert({
      schluessel: m.schluessel,
      ereignis: m.ereignis,
      status: urteil,
      note: urteil === "uploaded" ? null : `${status}: ${text}`.slice(0, 400),
    }, { onConflict: "schluessel,ereignis" });
    if (markFehler) console.log(`meta-conversions: Markierung fehlgeschlagen: ${markFehler.message}`);
    if (urteil === "uploaded") gemeldet++; else endgueltig++;
  }

  return json(200, { testEventCode: testEventCode || null, offen: offen.length, jeEreignis, gemeldet, endgueltigGescheitert: endgueltig, spaeter, antworten: notizen.slice(0, 20) });
});
