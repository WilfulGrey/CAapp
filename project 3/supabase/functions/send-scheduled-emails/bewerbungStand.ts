// Registry #125 (16.10.2026): Führt mamamia die Bewerbung noch, an die eine Erinnerung
// erinnert? Der Detect-Sweep (`cancelOrphanedReminders`, Cron alle 15 Min.) bricht offene
// Erinnerungen zu verschwundenen Bewerbungen ab — aber eine Rausnahme im SA-Portal kurz vor
// der Sendezeit rutschte durch (Kundin 52dc3e9d: Rausnahme ~11:50, Erinnerung 12:00).
// Deshalb fragt der Versand VOR jeder Bewerbungs-Erinnerung selbst bei mamamia nach.
//
// Zugang: dieselben Agentur-Secrets wie die Edge Functions im Root (`MAMAMIA_ENDPOINT`,
// `MAMAMIA_AUTH_ENDPOINT`, `MAMAMIA_AGENCY_EMAIL`, `MAMAMIA_AGENCY_PASSWORD`; Supabase-Secrets
// gelten projektweit). `_shared/mamamiaClient.ts` lässt sich von hier nicht importieren
// (die Funktion wird aus `project 3` ausgeliefert), deshalb der kleine eigene Client —
// Login-Mutation und Abfrage sind 1:1 die aus `_shared/mamamiaClient.ts` bzw.
// `detect-caregiver-events/queries.ts` (`LIST_APPLICATIONS`, dort auf PROD bewährt; die
// Felder `id`/`caregiver_id` sind eine Teilmenge davon, `rejected_at` bewusst NICHT —
// das Feld brach auf PROD jede Abfrage, 11.–13.07.).
//
// Entscheidung: „aktiv“ = die Pflegekraft steht mit irgendeiner Bewerbung in der Liste des
// Jobs (eine erneut eingestellte Bewerbung derselben Kraft zählt — die Erinnerung meint sie
// weiter). „weg“ = keine Bewerbung dieser Kraft mehr ⇒ Erinnerung abbrechen, Grund
// `application_no_longer_active` wie beim Sweep.
// Seit Registry #136 tragen neue Zeilen ihre `application_id`, und eine neue Bewerbung derselben
// Kraft bekommt eigene Erinnerungen. Für solche Zeilen zählt deshalb nur DIESE Bewerbung — sonst
// liefen die Erinnerungen der alten (mit ihrem alten Countdown) neben denen der neuen weiter.
// Zeilen ohne `application_id` behalten die Regel je Pflegekraft. Fehler (Timeout, HTTP, GraphQL) werfen —
// „nicht gefragt“ ist nie „weg“ (Lehre Registry #89); der Aufrufer verschiebt die Zeile.
//
// Registry #205 (14.12.2026): dieselbe Abfrage liefert das Foto der Pflegekraft (promo → retouched → avatar,
// wie detect und Portal). Die mamamia-URLs leben 30 Minuten; bisher trug detect alle 15 Minuten frische URLs
// in die wartenden Zeilen nach (`refreshReminderPhotos`) — mit der Rotation alle 120 Minuten wären sie beim
// Versand tot. Die Fotofelder sind die aus `LIST_APPLICATIONS` / `LIST_INTERESTS_FOR_OFFER` (detect, auf PROD
// bewährt), `hp_caregiver_id` steht in jeder Caregiver-Abfrage. Neu: `interesseStand` für `interest_reminder` —
// ein gelöschtes Interesse hat kein Ereignis (`Interest::destroy`), also fragt auch hier der Versand selbst.
import { sendezeitIso } from "./quietHours.ts";

export interface StandDeps {
  /** Agentur-GraphQL, z. B. https://backend.prod.mamamia.app/graphql */
  endpoint: string;
  /** Login, z. B. https://backend.prod.mamamia.app/graphql/auth */
  authEndpoint: string;
  email: string;
  password: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export type BewerbungStand = "aktiv" | "weg";

interface Foto {
  aws_url?: string | null;
}

export interface BewerbungZeile {
  id?: number | null;
  caregiver_id?: number | string | null;
  /** Nur bei Interessen (`JobOffer.interests`). */
  rejected_at?: string | null;
  caregiver?: {
    avatar_retouched_promo?: Foto | null;
    avatar_retouched?: Foto | null;
    avatar?: Foto | null;
  } | null;
}

/** Stand und frisches Foto (30 Minuten gültig; `null` = die Kraft hat keines). */
export interface StandErgebnis {
  stand: BewerbungStand;
  fotoUrl: string | null;
}

/** Foto-Reihenfolge wie detect (`index.ts`) und Portal (`mappers.ts`): promo → retouched → Roh-Avatar. */
export function fotoAus(z: BewerbungZeile | null | undefined): string | null {
  const c = z?.caregiver;
  return c?.avatar_retouched_promo?.aws_url ?? c?.avatar_retouched?.aws_url ?? c?.avatar?.aws_url ?? null;
}

/** Pure: steht die Bewerbung noch in der Liste? Mit `applicationId` genau diese (Registry #136),
 *  ohne irgendeine Bewerbung der Pflegekraft (Zeilen von vor #136). */
export function standAus(
  zeilen: BewerbungZeile[], caregiverId: number | string, applicationId: number | string | null = null,
): BewerbungStand {
  return zeileFuer(zeilen, caregiverId, applicationId) ? "aktiv" : "weg";
}

/** Die Zeile, die `standAus` meint (für das Foto), oder null. */
export function zeileFuer(
  zeilen: BewerbungZeile[], caregiverId: number | string, applicationId: number | string | null = null,
): BewerbungZeile | null {
  const cg = String(caregiverId);
  const app = applicationId == null ? "" : String(applicationId);
  if (app) {
    return zeilen.find((z) => z.id != null && String(z.id) === app && (z.caregiver_id == null || String(z.caregiver_id) === cg)) ?? null;
  }
  return zeilen.find((z) => z.caregiver_id != null && String(z.caregiver_id) === cg) ?? null;
}

/** Keine Antwort von mamamia: neuer Versuch in zehn Minuten, höchstens dreimal — danach
 *  geht die Erinnerung wie bisher raus (`null`). Ein 30-Minuten-Ausfall darf nicht alle
 *  Erinnerungen verschlucken; die Rausnahme-Lücke bleibt dann so groß wie vor #125. */
export const STAND_WIEDERHOLUNGEN = 3;
export function standNochmalUm(fehlschlaege: number, jetzt: Date): string | null {
  return fehlschlaege <= STAND_WIEDERHOLUNGEN
    ? sendezeitIso(new Date(jetzt.getTime() + 10 * 60_000))
    : null;
}

/** Secrets aus der Umgebung; fehlt eines, gibt es keine Prüfung (der Aufrufer loggt). */
export function standDepsAusEnv(
  env: (name: string) => string | undefined = (name) => Deno.env.get(name),
): StandDeps | null {
  const endpoint = env("MAMAMIA_ENDPOINT");
  const authEndpoint = env("MAMAMIA_AUTH_ENDPOINT");
  const email = env("MAMAMIA_AGENCY_EMAIL");
  const password = env("MAMAMIA_AGENCY_PASSWORD");
  if (!endpoint || !authEndpoint || !email || !password) return null;
  return { endpoint, authEndpoint, email, password };
}

const LOGIN_AGENCY = /* GraphQL */ `
  mutation LoginAgency($email: String!, $password: String!) {
    LoginAgency(email: $email, password: $password, remember: true) { token }
  }
`;

// hp_caregiver_id MUSS in jeder Caregiver-Abfrage stehen (mamamia lädt hp_*-Felder sonst nicht mit).
const FOTO = /* GraphQL */ `
  caregiver {
    id
    hp_caregiver_id
    avatar_retouched_promo { aws_url }
    avatar_retouched { aws_url }
    avatar { aws_url }
  }
`;

const LISTE = /* GraphQL */ `
  query StandListApplications($job_offer_id: Int!, $limit: Int, $page: Int) {
    JobOfferApplicationsWithPagination(job_offer_id: $job_offer_id, limit: $limit, page: $page) {
      total
      data { id caregiver_id ${FOTO} }
    }
  }
`;

// Eigene Abfrage je Job (nie Felder in GET_CUSTOMER_JOB_OFFERS, gotcha #16); Felder wie
// `LIST_INTERESTS_FOR_OFFER` in detect. `rejected_at` gibt es hier — anders als bei den Bewerbungen.
const INTERESSEN = /* GraphQL */ `
  query StandListInterests($id: Int!) {
    JobOffer(id: $id) {
      id
      interests { id caregiver_id rejected_at ${FOTO} }
    }
  }
`;

const SEITE = 100;
const MAX_SEITEN = 5;
const TOKEN_TTL_MS = 23 * 60 * 60 * 1000;

// Token je warmer Instanz (Muster `_shared/mamamiaClient.ts`), damit nicht jede Erinnerung
// einen Login kostet.
let tokenCache: { token: string; seit: number } | null = null;
export function _standTokenCacheLeeren(): void {
  tokenCache = null;
}

interface GraphQLAntwort<T> {
  data?: T;
  errors?: { message: string }[];
}

async function graphql<T>(
  f: typeof fetch, url: string, body: Record<string, unknown>, token: string | null, timeoutMs: number,
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await f(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`mamamia HTTP ${res.status}`);
  const json = await res.json() as GraphQLAntwort<T>;
  if (json.errors && json.errors.length > 0) throw new Error(`mamamia: ${json.errors[0].message}`);
  if (!json.data) throw new Error("mamamia: Antwort ohne data");
  return json.data;
}

async function agenturToken(deps: StandDeps, f: typeof fetch, timeoutMs: number): Promise<string> {
  if (tokenCache && Date.now() - tokenCache.seit < TOKEN_TTL_MS) return tokenCache.token;
  const d = await graphql<{ LoginAgency?: { token?: string | null } | null }>(
    f, deps.authEndpoint, { query: LOGIN_AGENCY, variables: { email: deps.email, password: deps.password } }, null, timeoutMs,
  );
  const token = d.LoginAgency?.token;
  if (!token) throw new Error("mamamia: LoginAgency ohne token");
  tokenCache = { token, seit: Date.now() };
  return token;
}

/** Eine Abfrage mit Agentur-Token; abgelaufener Token (Instanz lebt länger als die 23 h) ⇒ einmal neu anmelden. */
async function frage<T>(deps: StandDeps, query: string, variables: Record<string, unknown>): Promise<T> {
  const f = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 12_000;
  const token = await agenturToken(deps, f, timeoutMs);
  try {
    return await graphql<T>(f, deps.endpoint, { query, variables }, token, timeoutMs);
  } catch (e) {
    if (!/HTTP 401|Unauthenticated/i.test(e instanceof Error ? e.message : String(e))) throw e;
    tokenCache = null;
    return await graphql<T>(f, deps.endpoint, { query, variables }, await agenturToken(deps, f, timeoutMs), timeoutMs);
  }
}

/**
 * Fragt mamamia, ob die Bewerbung (bzw. ohne `applicationId` irgendeine Bewerbung der
 * Pflegekraft) auf dem Job noch steht, und liefert ihr frisches Foto.
 * Wirft bei jedem Fehler — der Aufrufer entscheidet (verschieben, nicht abbrechen).
 */
export async function bewerbungStand(
  deps: StandDeps, jobOfferId: number, caregiverId: number | string, applicationId: number | string | null = null,
): Promise<StandErgebnis> {
  const zeilen: BewerbungZeile[] = [];
  for (let page = 1; page <= MAX_SEITEN; page++) {
    const d = await frage<{ JobOfferApplicationsWithPagination?: { data?: BewerbungZeile[] | null } | null }>(
      deps, LISTE, { job_offer_id: jobOfferId, limit: SEITE, page },
    );
    const data = d.JobOfferApplicationsWithPagination?.data ?? [];
    zeilen.push(...data);
    if (data.length < SEITE) break;
  }
  const zeile = zeileFuer(zeilen, caregiverId, applicationId);
  return { stand: zeile ? "aktiv" : "weg", fotoUrl: fotoAus(zeile) };
}

/**
 * Für `interest_reminder`: Steht das Interesse der Pflegekraft am Job noch (vorhanden und nicht abgelehnt)?
 * Wurde daraus inzwischen eine Bewerbung, bleibt die Erinnerung am Leben — dieselbe Regel wie der Sweep in
 * detect (`cancelOrphanedReminders`). Wirft bei jedem Fehler, auch wenn mamamia den Job nicht liefert.
 */
export async function interesseStand(
  deps: StandDeps, jobOfferId: number, caregiverId: number | string,
): Promise<StandErgebnis> {
  const d = await frage<{ JobOffer?: { interests?: BewerbungZeile[] | null } | null }>(deps, INTERESSEN, { id: jobOfferId });
  if (!d.JobOffer) throw new Error("mamamia: JobOffer fehlt in der Antwort");
  const zeile = zeileFuer((d.JobOffer.interests ?? []).filter((i) => !i.rejected_at), caregiverId);
  if (zeile) return { stand: "aktiv", fotoUrl: fotoAus(zeile) };
  return await bewerbungStand(deps, jobOfferId, caregiverId);
}
