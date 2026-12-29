// Listonosz: rotacja zamiast batcha (docs/mm-events-plan.md §2, §4, §5, §8 — PR 3).
//
// Tryb `events` (pg_cron co minutę): bierze po kolei leady, których termin minął
// (detect_claim — najstarszy termin, niezablokowany), odwiedza każdego (`odswiez`)
// i kończy przed terminem przebiegu. Każdy lead ma swój termin następnej wizyty,
// więc nikt nie wypada z kolejki na zawsze (dawny batch przerywany po 150 s zawsze
// w tym samym miejscu). Tryb `retry` (co 5 min): dokańczanie akceptów, osobno.
//
// Kolejka zdarzeń Mamamii (detect_queue) i dosyłanie Mail C dochodzą w PR 3b.

import type { AbsageResult, AnreiseKandidat, AnreiseResult, DetectResult, HandlerDeps, LeadRow } from "./index.ts";
import { berlinDatumMinus } from "./anreise.ts";

/** Lead z polami potrzebnymi do decyzji „aktywny / discovery / zamknięty”. */
export interface LeadStan extends LeadRow {
  status: string | null;
  token_expires_at: string | null;
}

export interface ListonoszSupabase {
  fetchLeadStan(leadId: string): Promise<LeadStan | null>;
  detectClaim(): Promise<{ lead_id: string; lock_token: string } | null>;
  detectLock(leadId: string): Promise<string | null>;
  detectRelease(leadId: string, token: string, wynik: Wynik, nextAt?: Date | null): Promise<void>;
  detectSyncState(aktivMin: number, discovery: boolean): Promise<{ dodane: number; usuniete: number; przyciete: number }>;
  /** Zdrowie odbioru strumienia (detect_queue_status, jeden wiersz). */
  odbiorStatus(): Promise<OdbiorStatus | null>;
  runStart(mode: string, seconds: number): Promise<string | null>;
  runEnd(mode: string, token: string, ok: boolean): Promise<void>;
  alarmClaim(klucz: string, minuten: number): Promise<boolean>;
  alarmRelease(klucz: string): Promise<void>;
  fetchAnreiseKandidatenFuerLead(leadId: string, abDatum: string): Promise<AnreiseKandidat[]>;
  /** Liczby do alarmów (czyste SQL). */
  gesundheit(): Promise<Gesundheit>;
  /** Mail do zespołu (SMTP z Vaulta). false = nie wyszedł. */
  alarmMail(betreff: string, text: string): Promise<boolean>;
  /** Kolejka zdarzeń Mamamii (detect_queue, plan §3): wiersze z due_at <= now, najstarsze pierwsze. */
  queueDue(limit: number): Promise<QueueRow[]>;
  /** Leady klientów Mamamii (kilka leadów na jednego klienta — każdy osobno). */
  leadsFuerKunden(customerPks: number[]): Promise<Array<LeadStan & { mamamia_customer_id: number }>>;
  /** Zamknięcie wierszy (processed_at = now). */
  queueClose(ids: number[], error?: string | null): Promise<void>;
  /** Porażka: attempts + 1, due_at = now + 2^attempts min; przy MAX_PROB zamknięty z błędem. */
  queueRetry(rows: QueueRow[], error: string): Promise<void>;
}

export interface QueueRow {
  id: number;
  customer_pk: number | null;
  attempts: number;
}

/** Wyłącznik odbioru zdarzeń (plan §10). Brak / nieznana wartość = aus. */
export type MmEvents = "aus" | "schatten" | "live";
export function mmEventsModus(v: string | undefined | null): MmEvents {
  return v === "live" || v === "schatten" ? v : "aus";
}

/** Stan odbioru strumienia `ev:domain` (pisze go cron A, `/api/mm-events`). */
export interface OdbiorStatus {
  last_ok_at: string | null;
  lag_ms: number | null;
  luka_at: string | null;
}

export const AKTIV_MIN = 15; // rotacja niesie wszystko sama (zdarzenia wyłączone albo odbiór chory)
export const AKTIV_MIN_ZDARZENIA = 120; // zdarzenia niosą zmiany, rotacja tylko uzgadnia (plan §2, §8, §10)
const ODBIOR_SWIEZY_MS = 10 * 60_000; // cron A biegnie co minutę
const ODBIOR_LAG_MS = 5 * 60_000;
const LUKA_KARENCJA_MS = 60 * 60_000;

/**
 * Interwał rotacji dla active-setu: 120 min tylko przy `live` i zdrowym odbiorze (ostatni udany przebieg ≤ 10 min
 * temu, zaległość ≤ 5 min, bez luki w ostatniej godzinie), w każdym innym razie — także gdy stanu nie znamy — 15 min.
 * Leady z jobem `gebucht` i anreise ≥ dziś−30 trzyma przy 15 min `detect_sync_state` (SQL), niezależnie od tej liczby.
 */
export function aktivInterwal(modus: MmEvents, s: OdbiorStatus | null, jetzt: number): number {
  if (modus !== "live" || !s?.last_ok_at || s.lag_ms == null) return AKTIV_MIN;
  const gesund = jetzt - Date.parse(s.last_ok_at) <= ODBIOR_SWIEZY_MS &&
    s.lag_ms <= ODBIOR_LAG_MS &&
    (!s.luka_at || jetzt - Date.parse(s.luka_at) > LUKA_KARENCJA_MS);
  return gesund ? AKTIV_MIN_ZDARZENIA : AKTIV_MIN;
}

/**
 * Czy lead wypadł z rotacji (alarm, plan §8). Liczone z interwału zapisanego w wierszu:
 * - po błędach: brak udanej wizyty od ponad 2× interwał (termin ponownej próby jest wtedy zawsze blisko),
 * - bez błędów: termin minął ponad interwał temu. Przy stałym interwale to ten sam próg (`next_at = ok_at +
 *   interwał`), ale skrócenie 120 → 15 nie robi alarmu z leada sprawdzonego godzinę temu, który ma już nowy termin.
 */
export function istUeberfaellig(
  r: { ok_at: string; next_at: string; interwal_min: number; fehler_n: number },
  jetzt: number,
): boolean {
  const okno = r.interwal_min * 60_000;
  const zapas = 5 * 60_000;
  return r.fehler_n > 0 ? jetzt - Date.parse(r.ok_at) > 2 * okno + zapas : jetzt - Date.parse(r.next_at) > okno + zapas;
}

export const KOLEJKA_PORCJA = 200;
export const KOLEJKA_MAX_PROB = 6;

export type Wynik = "ok" | "fehler" | "odroczone";

export interface Gesundheit {
  /** Leady (bez kwarantanny), które wypadły z rotacji — reguła: `istUeberfaellig`. */
  ueberfaellig: number;
  ueberfaelligBeispiele: string[];
  /** Leady w kwarantannie (fehler_n ≥ 12). */
  quarantaene: number;
  /** Ostatni udany przebieg trybów (null = jeszcze nie było). */
  lastOk: Record<string, string | null>;
}

/** Funkcje z index.ts (bez importu cyklicznego). */
export interface ListonoszFns {
  detect(lead: LeadRow & { token: string; mamamia_job_offer_id: number }, deps: HandlerDeps): Promise<DetectResult>;
  discoverLead(lead: LeadRow & { status?: string | null }, deps: HandlerDeps): Promise<{ folgeEinsatz: boolean }>;
  meldeAnreisenFuer(deps: HandlerDeps, kandidaten: AnreiseKandidat[], jetzt: Date): Promise<AnreiseResult & { frisch: number }>;
  /** Optional: fehlt sie (alte Tests), entfällt der Schritt. */
  meldeAbsagenFuer?(
    deps: HandlerDeps,
    lead: { id: string; token: string; mamamia_customer_id: number },
    jetzt: Date,
  ): Promise<AbsageResult>;
  retryAcceptanceSyncs(deps: HandlerDeps, opts: RetryOpts): Promise<{ scanned: number; completed: number; errors: number; alerts: number }>;
}

export interface RetryOpts {
  /** Nowe wiersze nie są ruszane przez pierwsze minuty (łańcuch sync-acceptance +15/+30/+60 s). */
  minAgeMs: number;
  /** Wiersze starsze niż to tylko co 15 min. */
  hotMaxAgeMs: number;
  /** true = ten przebieg bierze też starsze wiersze. */
  alleZeilen: boolean;
  /** Po tej chwili nie zaczyna się nowego wiersza. */
  deadline: number;
  /** Blokada leada wokół wiersza (null = zajęty → pomiń). */
  lock?: (leadId: string) => Promise<string | null>;
  unlock?: (leadId: string, token: string) => Promise<void>;
}

const RUN_SEKUNDEN = 150; // lease: gateway ubija workera po 150 s
const ZAPAS_MS = 30_000; // nowego leada nie bierzemy, gdy do terminu < 30 s
const ARBEIT_MS = 100_000; // termin przebiegu = start + 100 s
const SYNC_CO_SEKUND = 900; // zbiór leadów co 15 min
const ALARM_CO_MIN = 60;
const QUARANTAENE_FEHLER = 12;

const ABGESCHLOSSEN = new Set(["vertrag_abgeschlossen", "betreuung_beauftragt", "nicht_interessiert"]);

/** Ten sam filtr co fetchActiveLeads (index.ts) i detect_sync_state (SQL). */
export function istAktiv(lead: LeadStan, jetzt = Date.now()): boolean {
  if (!lead.mamamia_job_offer_id || !lead.token) return false;
  if (lead.status === "folge_einsatz") return true;
  const gueltig = lead.token_expires_at != null && Date.parse(lead.token_expires_at) > jetzt;
  return gueltig && !ABGESCHLOSSEN.has(lead.status ?? "");
}

/** Kandydat discovery: ten sam filtr co fetchDiscoveryLeads (bez terminu 6 h — ten pilnuje next_at). */
export function istDiscovery(lead: LeadStan, jetzt = Date.now()): boolean {
  if (!lead.mamamia_customer_id || !lead.mamamia_job_offer_id || !lead.token) return false;
  if (lead.status === "nicht_interessiert" || lead.status === "folge_einsatz") return false;
  const abgelaufen = lead.token_expires_at == null || Date.parse(lead.token_expires_at) <= jetzt;
  return lead.status === "vertrag_abgeschlossen" || lead.status === "betreuung_beauftragt" || abgelaufen;
}

function supaOf(deps: HandlerDeps): ListonoszSupabase | null {
  const s = deps.supabase as unknown as Partial<ListonoszSupabase>;
  return typeof s.detectClaim === "function" ? (s as ListonoszSupabase) : null;
}

// ─── Wizyta u jednego leada ────────────────────────────────────────────────

export interface WizytaResult {
  wynik: Wynik;
  nextAt: Date | null;
  detect: DetectResult | null;
  anreise: { gemeldet: number; fehler: number } | null;
  absage: { gemeldet: number; fehler: number } | null;
  folgeEinsatz: boolean;
}

/** §5: discovery (poza active-setem) → anreise z danych → odwołana rezerwacja → stop przy nicht_interessiert → detect. */
export async function odswiez(lead: LeadStan, deps: HandlerDeps, fns: ListonoszFns, jetzt = new Date()): Promise<WizytaResult> {
  const supa = supaOf(deps)!;
  const out: WizytaResult = { wynik: "ok", nextAt: null, detect: null, anreise: null, absage: null, folgeEinsatz: false };
  const frueher = (d: Date) => { if (!out.nextAt || d < out.nextAt) out.nextAt = d; };
  let kompletny = true;

  // 1. Discovery dla leadów spoza active-setu (dawny discoverFolgeEinsaetze, 1:1).
  if (!istAktiv(lead, jetzt.getTime()) && istDiscovery(lead, jetzt.getTime())) {
    try {
      const r = await fns.discoverLead(lead, deps);
      if (r.folgeEinsatz) {
        lead = { ...lead, status: "folge_einsatz" };
        out.folgeEinsatz = true;
      }
    } catch (e) {
      kompletny = false;
      console.error(`[listonosz] lead=${lead.id} discovery failed: ${(e as Error).message}`);
    }
  }

  // 2. Anreise z danych: każdy job `gebucht` z anreise ≥ dziś−30, bez filtra statusu (jak cron anreise).
  if (lead.token) {
    try {
      const kandidaten = await supa.fetchAnreiseKandidatenFuerLead(lead.id, berlinDatumMinus(jetzt, 30));
      if (kandidaten.length > 0) {
        const r = await fns.meldeAnreisenFuer(deps, kandidaten, jetzt);
        out.anreise = { gemeldet: r.gemeldet, fehler: r.fehler };
        if (r.fehler > 0) kompletny = false;
        // Wpis młodszy niż 10 min: wróć, gdy będzie stabilny (zamiast czekać pełny interwał).
        if (r.frisch > 0) frueher(new Date(jetzt.getTime() + 11 * 60_000));
      }
    } catch (e) {
      kompletny = false;
      console.error(`[listonosz] lead=${lead.id} anreise failed: ${(e as Error).message}`);
    }
  }

  // 2b. Odwołana rezerwacja (Registry #221): przed Bewerbungami, żeby klient najpierw wiedział, dlaczego szukamy dalej.
  // Przy `aus` błąd nie liczy się do wizyty — nowy krok nie może zatrzymać rotacji, zanim jest włączony.
  if (fns.meldeAbsagenFuer && lead.token && lead.mamamia_customer_id && lead.status !== "nicht_interessiert") {
    const r = await fns.meldeAbsagenFuer(deps, { id: lead.id, token: lead.token, mamamia_customer_id: lead.mamamia_customer_id }, jetzt);
    out.absage = { gemeldet: r.gemeldet, fehler: r.fehler };
    if (r.wiederAbMs !== null) frueher(new Date(r.wiederAbMs + 60_000));
    // Nie wiadomo, czy jest rezygnacja: Bewerbungen czekają do następnej wizyty, inaczej wyprzedziłyby Absage-Mail (Registry #225).
    if (r.fehler > 0 && r.modus !== "aus") {
      out.wynik = "fehler";
      return out;
    }
  }

  // 3. nicht_interessiert: żadnych maili o Bewerbungach (jak dziś).
  if (lead.status === "nicht_interessiert") {
    out.wynik = kompletny ? "ok" : "fehler";
    return out;
  }

  // 4. detect dla active-setu.
  if (istAktiv(lead, jetzt.getTime())) {
    const r = await fns.detect(lead as LeadStan & { token: string; mamamia_job_offer_id: number }, deps);
    out.detect = r;
    if (!r.kompletny) kompletny = false;
    if (r.cap_deferred > 0) frueher(new Date(jetzt.getTime() + 15 * 60_000));
  }

  out.wynik = kompletny ? "ok" : "fehler";
  return out;
}

// ─── Tryb events ───────────────────────────────────────────────────────────

export interface KolejkaResult {
  wiersze: number;
  zamkniete: number;
  bez_leada: number;
  ponowione: number;
  leady: number;
}

/**
 * Wiersze kolejki due → leady klienta → `odswiez` każdego pod blokadą (plan §5). `schatten`: wiersze zamykane bez
 * pracy (porównanie z rotacją przed `live`). Zajęta blokada albo koniec czasu → wiersze zostają na następną minutę.
 * ponytail: bez pomijania Bewerbungen z wierszy nie-due i bez wierszy `rotacja` (§5 pkt 5–6) — rotacja maila od razu,
 * jak dziś; dodać, gdy `live` ma też opóźniać maile znalezione przez rotację.
 */
export async function przetworzKolejke(
  supa: ListonoszSupabase,
  deps: HandlerDeps,
  fns: ListonoszFns,
  modus: MmEvents,
  deadline: number,
  now: () => number = Date.now,
): Promise<KolejkaResult> {
  const out: KolejkaResult = { wiersze: 0, zamkniete: 0, bez_leada: 0, ponowione: 0, leady: 0 };
  if (modus === "aus") return out;
  const rows = await supa.queueDue(KOLEJKA_PORCJA);
  out.wiersze = rows.length;
  if (rows.length === 0) return out;
  if (modus === "schatten") {
    await supa.queueClose(rows.map((r) => r.id));
    out.zamkniete = rows.length;
    return out;
  }

  const bezKlienta = rows.filter((r) => r.customer_pk == null);
  if (bezKlienta.length) {
    await supa.queueClose(bezKlienta.map((r) => r.id), "brak klienta w zdarzeniu");
    out.bez_leada += bezKlienta.length;
  }
  const pks = [...new Set(rows.map((r) => r.customer_pk).filter((x): x is number => x != null))];
  const leady = pks.length ? await supa.leadsFuerKunden(pks) : [];

  for (const pk of pks) {
    if (now() >= deadline - ZAPAS_MS) break;
    const grupa = rows.filter((r) => r.customer_pk === pk);
    const ls = leady.filter((l) => l.mamamia_customer_id === pk);
    if (ls.length === 0) {
      await supa.queueClose(grupa.map((r) => r.id), "kein lead");
      out.bez_leada += grupa.length;
      continue;
    }
    let ok = true;
    let zajety = false;
    for (const lead of ls) {
      const token = await supa.detectLock(lead.id);
      if (!token) { zajety = true; continue; }
      let wynik: Wynik = "fehler";
      let nextAt: Date | null = null;
      try {
        const r = await odswiez(lead, deps, fns);
        wynik = r.wynik;
        nextAt = r.nextAt;
      } catch (e) {
        console.error(`[listonosz] kolejka lead=${lead.id} odswiez threw: ${(e as Error).message}`);
      } finally {
        await supa.detectRelease(lead.id, token, wynik, nextAt).catch((e) =>
          console.error(`[listonosz] release lead=${lead.id}: ${(e as Error).message}`)
        );
      }
      out.leady += 1;
      if (wynik !== "ok") ok = false;
    }
    if (zajety) continue; // lead w obróbce gdzie indziej — cała grupa w następnej minucie
    if (ok) {
      await supa.queueClose(grupa.map((r) => r.id));
      out.zamkniete += grupa.length;
    } else {
      await supa.queueRetry(grupa, "odswiez nicht vollständig");
      out.ponowione += grupa.length;
    }
  }
  return out;
}

export interface EventsResult {
  mode: "events";
  busy?: boolean;
  kolejka?: KolejkaResult;
  odwiedzone: number;
  bledy: number;
  sync: { dodane: number; usuniete: number; przyciete: number } | null;
  /** Interwał rotacji active-setu w tym przebiegu (15 albo 120). */
  aktiv_min: number;
  alarmy: string[];
}

export async function runEvents(
  deps: HandlerDeps,
  fns: ListonoszFns,
  now: () => number = Date.now,
  modus: MmEvents = "aus",
): Promise<EventsResult> {
  const out: EventsResult = { mode: "events", odwiedzone: 0, bledy: 0, sync: null, aktiv_min: AKTIV_MIN, alarmy: [] };
  const supa = supaOf(deps);
  if (!supa) return out;
  const runToken = await supa.runStart("events", RUN_SEKUNDEN);
  if (!runToken) return { ...out, busy: true };
  const deadline = now() + ARBEIT_MS;
  let ok = false;
  try {
    if (modus === "live") {
      try {
        out.aktiv_min = aktivInterwal(modus, await supa.odbiorStatus(), now());
      } catch (e) {
        console.error(`[listonosz] odbior_status failed (interwał ${AKTIV_MIN}): ${(e as Error).message}`);
      }
    }
    // Zbiór leadów raz na 15 min (lease nigdy nie jest zamykany — wygasa sam). Każdy interwał ma własny lease,
    // więc zmiana 120 ↔ 15 (odbiór zachorował albo wyzdrowiał) synchronizuje zbiór od razu, nie po kwadransie.
    if (await supa.runStart(out.aktiv_min === AKTIV_MIN ? "sync" : `sync_${out.aktiv_min}`, SYNC_CO_SEKUND)) {
      try {
        out.sync = await supa.detectSyncState(out.aktiv_min, true);
      } catch (e) {
        console.error(`[listonosz] sync_state failed: ${(e as Error).message}`);
      }
    }

    // Najpierw zdarzenia (świeże zmiany u klientów), potem rotacja w pozostałym czasie.
    try {
      out.kolejka = await przetworzKolejke(supa, deps, fns, modus, deadline, now);
    } catch (e) {
      console.error(`[listonosz] kolejka: ${(e as Error).message}`);
    }

    while (now() < deadline - ZAPAS_MS) {
      const claim = await supa.detectClaim();
      if (!claim) break;
      let wynik: Wynik = "fehler";
      let nextAt: Date | null = null;
      try {
        const lead = await supa.fetchLeadStan(claim.lead_id);
        if (!lead) {
          wynik = "ok"; // lead skasowany — wiersz zniknie przy syncu
        } else {
          const r = await odswiez(lead, deps, fns);
          wynik = r.wynik;
          nextAt = r.nextAt;
        }
      } catch (e) {
        console.error(`[listonosz] lead=${claim.lead_id} odswiez threw: ${(e as Error).message}`);
      } finally {
        try {
          await supa.detectRelease(claim.lead_id, claim.lock_token, wynik, nextAt);
        } catch (e) {
          console.error(`[listonosz] release lead=${claim.lead_id} failed: ${(e as Error).message}`);
        }
      }
      out.odwiedzone += 1;
      if (wynik === "fehler") out.bledy += 1;
    }

    out.alarmy = await pruefeGesundheit(supa);
    ok = true;
  } finally {
    await supa.runEnd("events", runToken, ok).catch((e) => console.error(`[listonosz] runEnd: ${(e as Error).message}`));
  }
  const k = out.kolejka;
  console.log(`[listonosz] events modus=${modus} interwal=${out.aktiv_min}${k && k.wiersze ? ` kolejka=${k.wiersze}/zamkn=${k.zamkniete}/bez_leada=${k.bez_leada}/ponow=${k.ponowione}` : ""} odwiedzone=${out.odwiedzone} bledy=${out.bledy} alarmy=${out.alarmy.join(",") || "-"}`);
  return out;
}

// ─── Tryb retry ────────────────────────────────────────────────────────────

export interface RetryResult {
  mode: "retry";
  busy?: boolean;
  scanned: number;
  completed: number;
  errors: number;
  alerts: number;
}

export async function runRetry(deps: HandlerDeps, fns: ListonoszFns, now: () => number = Date.now): Promise<RetryResult> {
  const out: RetryResult = { mode: "retry", scanned: 0, completed: 0, errors: 0, alerts: 0 };
  const supa = supaOf(deps);
  if (!supa) return out;
  const runToken = await supa.runStart("retry", 290);
  if (!runToken) return { ...out, busy: true };
  let ok = false;
  try {
    const minute = new Date(now()).getUTCMinutes();
    const r = await fns.retryAcceptanceSyncs(deps, {
      minAgeMs: 7 * 60_000,
      hotMaxAgeMs: 60 * 60_000,
      alleZeilen: minute % 15 < 5, // jeden z trzech przebiegów na kwadrans (cron co 5 min)
      deadline: now() + ARBEIT_MS,
      lock: (leadId) => supa.detectLock(leadId),
      unlock: (leadId, token) => supa.detectRelease(leadId, token, "odroczone"),
    });
    Object.assign(out, r);
    ok = true;
  } finally {
    await supa.runEnd("retry", runToken, ok).catch((e) => console.error(`[listonosz] runEnd: ${(e as Error).message}`));
  }
  console.log(`[listonosz] retry scanned=${out.scanned} completed=${out.completed} errors=${out.errors} alerts=${out.alerts}`);
  return out;
}

// ─── Alarmy (§8) ───────────────────────────────────────────────────────────

const RYTM_MIN: Record<string, number> = { events: 1, retry: 5 };

export async function pruefeGesundheit(supa: ListonoszSupabase, now: () => number = Date.now): Promise<string[]> {
  const gesendet: string[] = [];
  let g: Gesundheit;
  try {
    g = await supa.gesundheit();
  } catch (e) {
    console.error(`[listonosz] gesundheit failed: ${(e as Error).message}`);
    return gesendet;
  }
  const meldungen: Array<{ klucz: string; betreff: string; text: string }> = [];
  // Kwarantanna liczy się tak samo: lead, którego nie da się sprawdzić, nie może zniknąć z alarmu po cichu.
  // Alarm trwa, dopóki ktoś go nie naprawi albo nie zamknie leada (wtedy wypada z rotacji).
  const offen = g.ueberfaellig + g.quarantaene;
  if (offen > 0) {
    meldungen.push({
      klucz: "leads_ueberfaellig",
      betreff: `⚠️ Listonosz: ${offen} ${offen === 1 ? "Lead wird" : "Leads werden"} nicht geprüft`,
      text: `${g.ueberfaellig} Leads wurden länger als das Doppelte ihres Intervalls nicht erfolgreich geprüft, ` +
        `${g.quarantaene} sind nach ≥ ${QUARANTAENE_FEHLER} Fehlern in Folge in Quarantäne. Für diese Kunden können ` +
        `Bewerbungs-Mails fehlen.\nLead-IDs: ${g.ueberfaelligBeispiele.join(", ")}.\n` +
        `Ist der Kunde in Mamamia gelöscht: Lead im Admin auf „nicht interessiert“ setzen, dann fällt er aus der Prüfung. ` +
        `Sonst Logs: Supabase → detect-caregiver-events, Suche „[listonosz] lead=<id>“.`,
    });
  }
  for (const [mode, rytm] of Object.entries(RYTM_MIN)) {
    const last = g.lastOk[mode];
    if (last == null) continue; // tryb jeszcze nie działał (przed PR 4)
    const alterMin = (now() - Date.parse(last)) / 60_000;
    if (alterMin > 3 * rytm + 2) {
      meldungen.push({
        klucz: `run_${mode}`,
        betreff: `🚨 Listonosz: Modus „${mode}“ läuft seit ${Math.round(alterMin)} min nicht durch`,
        text: `Der letzte erfolgreiche Lauf von detect-caregiver-events {mode:"${mode}"} war vor ${Math.round(alterMin)} Minuten ` +
          `(erwartet alle ${rytm} min). Bitte pg_cron und die Logs der Funktion prüfen.`,
      });
    }
  }
  for (const m of meldungen) {
    try {
      if (!(await supa.alarmClaim(m.klucz, ALARM_CO_MIN))) continue;
      if (await supa.alarmMail(m.betreff, m.text)) gesendet.push(m.klucz);
      else await supa.alarmRelease(m.klucz);
    } catch (e) {
      console.error(`[listonosz] alarm ${m.klucz} failed: ${(e as Error).message}`);
      await supa.alarmRelease(m.klucz).catch(() => {});
    }
  }
  return gesendet;
}
