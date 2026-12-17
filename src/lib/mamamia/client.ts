// Frontend client for mamamia-proxy + onboard-to-mamamia Edge Functions.
// Never talks directly to Mamamia GraphQL — all traffic goes through Supabase
// Edge Functions which hold the agency token server-side.

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// Session token storage (Bug #13j fallback for iOS WebKit incognito):
// onboard returns a `session_token` JWT in the response body — we stash
// it in sessionStorage and forward as `X-Session-Token` on every proxy
// call. mamamia-proxy reads header first, falls back to cookie. Stays
// available across SPA navigations within the tab; cleared on tab close.
//
// Why sessionStorage (not localStorage): we want the token gone when the
// tab closes — it's session-scoped just like the original cookie was.
const SESSION_TOKEN_KEY = 'mamamia_session_token';

function readSessionToken(): string | null {
  try {
    return sessionStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeSessionToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    else sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // ignore quota / private mode that throws on setItem
  }
}

export class MamamiaError extends Error {
  constructor(public status: number, public body: string) {
    super(`MamamiaError ${status}: ${body.slice(0, 200)}`);
  }

  // mamamia-proxy includes `category` in the error body for GraphQL panel-flow
  // errors (e.g. "validation" / "authorization"). Returns null when body isn't
  // JSON or carries no category — graceful for HTTP-only errors (network,
  // gateway, non-proxy sources).
  get category(): string | null {
    try {
      const parsed = JSON.parse(this.body) as { category?: unknown };
      return typeof parsed.category === 'string' ? parsed.category : null;
    } catch {
      return null;
    }
  }

  // Rate-limit payload from inviteCaregiver gate. Proxy returns HTTP 429
  // with body `{ error: 'rate-limited', retry_after_seconds, limit,
  // window_minutes, used }`. Frontend reads these to show the wait modal
  // without depending on additional state lookups. Returns null for any
  // non-429 / unparseable body.
  get rateLimitPayload(): {
    retry_after_seconds: number;
    limit: number;
    window_minutes: number;
    used: number;
  } | null {
    if (this.status !== 429) return null;
    try {
      const parsed = JSON.parse(this.body) as {
        error?: unknown;
        retry_after_seconds?: unknown;
        limit?: unknown;
        window_minutes?: unknown;
        used?: unknown;
      };
      if (parsed.error !== 'rate-limited') return null;
      const num = (x: unknown, fallback: number): number =>
        typeof x === 'number' && Number.isFinite(x) ? x : fallback;
      return {
        retry_after_seconds: num(parsed.retry_after_seconds, 60),
        limit: num(parsed.limit, 5),
        window_minutes: num(parsed.window_minutes, 60),
        used: num(parsed.used, 0),
      };
    } catch {
      return null;
    }
  }
}

async function postJson<T>(path: string, body: object): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
    // Supabase Gateway requires both `apikey` and `Authorization: Bearer`
    // — without Authorization the gateway returns 401 UNAUTHORIZED_NO_AUTH_HEADER
    // before the request reaches the Edge Function.
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  };
  // Forward session token as header for browsers that drop the cookie.
  // No-op if no token stashed yet (e.g. onboard call itself).
  const sessionToken = readSessionToken();
  if (sessionToken) headers['X-Session-Token'] = sessionToken;

  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include', // session cookie HttpOnly (desktop / non-incognito)
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new MamamiaError(res.status, text);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new MamamiaError(res.status, `invalid JSON: ${text.slice(0, 200)}`);
  }
}

// ─── Onboarding ──────────────────────────────────────────────────────────

export interface OnboardResponse {
  customer_id: number;
  job_offer_id: number;
  // Bug #13j: edge function also returns the session JWT in body so the
  // frontend can stash it for header-based auth on browsers that drop
  // the cookie (iOS WebKit incognito, etc.).
  session_token: string;
}

// Multi-Job (Variant A): the session is scoped to ONE job. `jobId` is a
// `lead_jobs.id` (UUID) from a `?job=...` deep link — the edge function
// resolves it to that job's mamamia_job_offer_id, ownership-checked against
// the lead (a foreign/unknown id silently falls back to the lead's default
// job). Omitted (every old link / `?token` without `&job`) → default job.
export async function onboardWithLeadToken(
  leadToken: string,
  jobId?: string | null,
): Promise<OnboardResponse> {
  const result = await postJson<OnboardResponse>(
    '/functions/v1/onboard-to-mamamia',
    jobId ? { token: leadToken, job_id: jobId } : { token: leadToken },
  );
  if (result.session_token) writeSessionToken(result.session_token);
  anmeldung = { leadToken, jobId, jobOfferId: result.job_offer_id };
  return result;
}

// ─── Sitzung erneuern (Registry #208) ─────────────────────────────────────
// Die Sitzung lebt 24 h. Bleibt die Seite länger offen, antwortet der Proxy
// 401 — dann melden wir uns EINMAL mit dem Link-Token neu an und wiederholen
// den Aufruf. Vorher lief das Portal in der Nachlade-Schleife (alle 8 s ein
// 401, ohne Ende) und „Speichern" schlug fehl.

let anmeldung: { leadToken: string; jobId?: string | null; jobOfferId: number } | null = null;
let erneuerung: Promise<boolean> | null = null;

/** Naht für Tests: jsdom kann `location.reload` nicht ersetzen. */
export const seite = { neuLaden: () => window.location.reload() };

/** 401 vom Proxy oder vom Onboard = Sitzung bzw. Link ungültig. */
export function istSitzungsFehler(e: unknown): boolean {
  return e instanceof MamamiaError && e.status === 401;
}

// true = neue Sitzung am selben Job, Aufruf wiederholen. Sonst false; die
// Seite lädt neu, wenn der Link abgelaufen ist (→ „Neuen Link senden") oder
// die Sitzung jetzt an einem anderen Job hängt (sonst schriebe die offene
// Ansicht von Job A auf Job B).
async function sitzungErneuern(): Promise<boolean> {
  const alt = anmeldung;
  if (!alt) return false;
  try {
    const neu = await onboardWithLeadToken(alt.leadToken, alt.jobId);
    if (neu.job_offer_id === alt.jobOfferId) return true;
  } catch (e) {
    if (!istSitzungsFehler(e)) return false; // Netz, 429, 500: nichts raten
  }
  seite.neuLaden();
  return false;
}

// ─── Proxy actions ────────────────────────────────────────────────────────

export type ProxyAction =
  // reads
  | 'getJobOffer'
  | 'getCustomer'
  | 'listApplications'
  | 'listInterests'
  | 'listMatchings'
  | 'listInvitedCaregiverIds'
  | 'listDismissedCaregivers'
  | 'listAcceptedApplications'
  | 'getCaregiver'
  | 'searchLocations'
  | 'getInviteRateState'
  | 'listLeadJobs'
  | 'getCustomerKontakte'
  // writes
  | 'updateCustomer'
  | 'updateJobDescription'
  | 'updateJobOfferDates'
  | 'rejectApplication'
  | 'storeConfirmation'
  | 'uploadSignedContract'
  | 'inviteCaregiver'
  | 'dismissCaregiver'
  // AI
  | 'generateJobDescription'
  | 'generateCaregiverGermanDescription';

export async function callMamamia<T>(
  action: ProxyAction,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const ruf = () => postJson<{ data: T }>(
    '/functions/v1/mamamia-proxy',
    { action, variables },
  );
  try {
    return (await ruf()).data;
  } catch (e) {
    if (!istSitzungsFehler(e)) throw e;
    // Eine Anmeldung für alle Aufrufe, die gleichzeitig 401 bekommen.
    erneuerung ??= sitzungErneuern().finally(() => { erneuerung = null; });
    if (!(await erneuerung)) throw e;
    return (await ruf()).data; // genau ein zweiter Versuch
  }
}
