/* ─── Edge Function: live-kraefte ─────────────────────────────────────────
 *
 * GET (oder POST)  →  { kraefte: LiveKraft[], stand }
 * POST { stats: true }  →  nur Zählwerte (warum wie viele fehlen)
 *
 * Für die öffentliche Seite kostenrechner.primundus.de/live (anonym, ohne
 * Lead). Holt die Hot-Liste aus mamamia (`is_hot = true`) und die Preise aus
 * `pricing_config`, beides einmal je 10 Minuten, dann aus dem Speicher.
 * Auswahl, Preis und Datenschutz: auswahl.ts.
 *
 * Fehler (mamamia oder Preistabelle nicht lesbar): HTTP 200 mit `fehler: true`
 * und leerer Liste. Die Seite zeigt dann sichtbar, dass die Liste gerade nicht
 * lädt — keine erfundenen Karten, kein alter Preis (CLAUDE.md, Regel 1).
 */
import { getOrRefreshAgencyToken, mamamiaRequest } from "../_shared/mamamiaClient.ts";
import { type Preise, preiseAus, type RohLiveKraft, waehleLive, zaehle } from "./auswahl.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

// Die Hot-Liste ist groß (09.12.2026: 2.968 Kräfte). Der Server filtert
// deshalb schon vor: Betreuerinnen, ohne Sperrstatus, Deutsch-Stufe 1–3.
// auswahl.ts prüft dasselbe noch einmal — die Server-Filter sparen nur Daten.
// `hp_caregiver_id` MUSS in der Auswahl stehen, sonst liefert mamamia
// hp_total_jobs für alle als 0 (siehe kraefte-vorschau).
const HOT_QUERY = /* GraphQL */ `
  query LiveKraefte($limit: Int, $page: Int) {
    CaregiversWithPagination(
      limit: $limit, page: $page,
      filters: {
        is_hot: true, gender: "female", only_unblocked_statuses: true,
        germany_skills: ["level_1", "level_2", "level_3"]
      }
    ) {
      last_page
      total
      data {
        id first_name gender year_of_birth birth_date germany_skill
        care_experience care_experience_outside_de hp_total_days
        available_from update_availability_at hp_caregiver_id hp_total_jobs driving_license
        caregiver_status { is_blocked }
        avatar_retouched_promo { aws_url }
        avatar_retouched { aws_url }
      }
    }
  }
`;

const LISTE_LIMIT = 400;
const MAX_SEITEN = 10;
const CACHE_MS = 10 * 60 * 1000;

type Daten = { at: number; kraefte: RohLiveKraft[]; preise: Preise; poolGesamt: number | null };
let cache: Daten | null = null;

export function _resetCache() { cache = null; }

async function ladeHot(fetchFn: typeof fetch): Promise<{ kraefte: RohLiveKraft[]; total: number | null }> {
  const token = await getOrRefreshAgencyToken({
    authEndpoint: Deno.env.get("MAMAMIA_AUTH_ENDPOINT")!,
    email: Deno.env.get("MAMAMIA_AGENCY_EMAIL")!,
    password: Deno.env.get("MAMAMIA_AGENCY_PASSWORD")!,
    fetchFn,
  });
  type Seite = { CaregiversWithPagination?: { data?: RohLiveKraft[]; last_page?: number; total?: number } };
  const ladeSeite = (page: number) =>
    mamamiaRequest<Seite>({
      endpoint: Deno.env.get("MAMAMIA_ENDPOINT")!,
      token,
      query: HOT_QUERY,
      variables: { limit: LISTE_LIMIT, page },
      fetchFn,
    });
  const erste = await ladeSeite(1);
  const letzte = Math.min(erste?.CaregiversWithPagination?.last_page ?? 1, MAX_SEITEN);
  const weitere = await Promise.all(
    Array.from({ length: Math.max(0, letzte - 1) }, (_, i) => ladeSeite(i + 2)),
  );
  return {
    kraefte: [erste, ...weitere].flatMap((s) => s?.CaregiversWithPagination?.data ?? []),
    total: erste?.CaregiversWithPagination?.total ?? null,
  };
}

async function ladePreise(fetchFn: typeof fetch): Promise<Preise> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !key) throw new Error("SUPABASE_URL/SUPABASE_ANON_KEY fehlen");
  const r = await fetchFn(
    `${url}/rest/v1/pricing_config?select=kategorie,antwort_key,aufschlag_euro&aktiv=eq.true`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` } },
  );
  if (!r.ok) throw new Error(`pricing_config HTTP ${r.status}`);
  const preise = preiseAus(await r.json());
  if (!preise) throw new Error("pricing_config unvollständig");
  return preise;
}

export async function ladeDaten(fetchFn: typeof fetch = fetch): Promise<Daten> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const [hot, preise] = await Promise.all([ladeHot(fetchFn), ladePreise(fetchFn)]);
  cache = { at: Date.now(), kraefte: hot.kraefte, preise, poolGesamt: hot.total };
  return cache;
}

export async function handleRequest(
  req: Request,
  lade: () => Promise<Daten> = ladeDaten,
  now: () => Date = () => new Date(),
): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET" && req.method !== "POST") {
    return new Response("GET/POST only", { status: 405, headers: CORS });
  }
  let stats = false;
  if (req.method === "POST") {
    try { stats = (await req.json())?.stats === true; } catch { stats = false; }
  }
  try {
    const d = await lade();
    if (stats) {
      return Response.json({ ...zaehle(d.kraefte, now()), poolGesamt: d.poolGesamt }, { headers: CORS });
    }
    const kraefte = waehleLive(d.kraefte, d.preise, now());
    return Response.json(
      { kraefte, stand: new Date(d.at).toISOString() },
      { headers: { ...CORS, "Cache-Control": "public, max-age=60" } },
    );
  } catch (e) {
    console.error("[live-kraefte] Fehler:", e instanceof Error ? e.message : String(e));
    return Response.json({ kraefte: [], stand: null, fehler: true }, { headers: CORS });
  }
}

if (import.meta.main) {
  Deno.serve((req) => handleRequest(req));
}
