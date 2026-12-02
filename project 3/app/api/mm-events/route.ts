/**
 * Cron A: odbiór strumienia zdarzeń Mamamii `ev:domain` do `detect_queue` (docs/mm-events-plan.md §6, Registry #178).
 *
 * pg_cron co minutę → POST tutaj (Bearer = SUPABASE_SERVICE_ROLE_KEY, jak /api/portal-abholen). Render Frankfurt,
 * bo tylko stamtąd Valkey NLB Mamamii wpuszcza połączenia. Logika w lib/mm-events.ts (testy:
 * src/__tests__/mmEvents.test.ts); tutaj tylko autoryzacja, konfiguracja i podpięcie bazy.
 *
 * Env: MM_EVENTS_REDIS_URL (rediss://user:hasło@host:port, user/hasło zakodowane w URL) — brak = 200 {dormant}.
 *      MM_EVENTS_AGENCY_ID (ServiceAgency Primundus w tym tenancie: beta 18, prod 3) — wymagany, gdy jest URL.
 */
import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { odbierz, polacz, type WierszKolejki } from '@/lib/mm-events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ponytail: flaga w procesie (jedna instancja Rendera). Bieg starszy niż LAEUFT_MAX_MS uznajemy za zawieszony
// i startujemy obok — inaczej jedno zawieszenie blokuje odbiór do restartu (Registry #181). Podwójny bieg jest
// nieszkodliwy: ingest deduplikuje po (source, event_id).
const LAEUFT_MAX_MS = 120_000;
let laeuftSeit = 0;

export async function POST(request: NextRequest) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return NextResponse.json({ error: 'nicht konfiguriert' }, { status: 503 });
  const a = Buffer.from((request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''));
  const b = Buffer.from(key);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: 'nicht berechtigt' }, { status: 401 });
  }

  const url = process.env.MM_EVENTS_REDIS_URL;
  if (!url) return NextResponse.json({ dormant: true });
  const agencyId = Number(process.env.MM_EVENTS_AGENCY_ID);
  if (!Number.isInteger(agencyId) || agencyId <= 0) {
    console.error('[mm-events] MM_EVENTS_AGENCY_ID fehlt oder ungültig');
    return NextResponse.json({ error: 'MM_EVENTS_AGENCY_ID fehlt' }, { status: 503 });
  }
  if (laeuftSeit && Date.now() - laeuftSeit < LAEUFT_MAX_MS) return NextResponse.json({ busy: true });
  if (laeuftSeit) console.error(`[mm-events] vorheriger Lauf hängt seit ${Math.round((Date.now() - laeuftSeit) / 1000)} s — starte neu`);
  const meinStart = Date.now();
  laeuftSeit = meinStart;

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
  let redis: Awaited<ReturnType<typeof polacz>> | null = null;
  try {
    redis = await polacz(url);
    const wynik = await odbierz({
      redis,
      agencyId,
      async cursor() {
        const { data, error } = await db.from('detect_queue_status').select('cursor_id').eq('id', 1).single();
        if (error) throw new Error(`status: ${error.message}`);
        return (data?.cursor_id as string | null) ?? null;
      },
      async ingest(rows: WierszKolejki[], cursor: string, lagMs: number, leere: number) {
        const { data, error } = await db.rpc('detect_queue_ingest', {
          p_rows: rows, p_cursor: cursor, p_lag_ms: lagMs, p_leere: leere,
        });
        if (error) throw new Error(`ingest: ${error.message}`);
        return Number(data ?? 0);
      },
      async koniec({ ok, luka, error }) {
        const teraz = new Date().toISOString();
        const patch: Record<string, unknown> = { last_run_at: teraz, updated_at: teraz, last_error: error ?? null };
        if (ok) patch.last_ok_at = teraz;
        if (luka) patch.luka_at = teraz;
        const { error: e } = await db.from('detect_queue_status').update(patch).eq('id', 1);
        if (e) console.error(`[mm-events] status update: ${e.message}`);
      },
    });
    if (wynik.luka) console.error(`[mm-events] Lücke: MAXLEN hat ungelesene Einträge abgeschnitten (cursor=${wynik.cursor})`);
    console.log(`[mm-events] gelesen=${wynik.przeczytane} neu=${wynik.nowe} übersprungen=${wynik.pominiete} leer=${wynik.puste} lag_ms=${wynik.lag_ms}${wynik.start ? ' start' : ''}`);
    return NextResponse.json(wynik);
  } catch (e) {
    const msg = (e as Error).message;
    console.error(`[mm-events] Fehler: ${msg}`);
    // Auch Fehler vor dem Lesen (Login, Netz) sichtbar im Status — odbierz() schreibt nur seine eigenen.
    if (!redis) {
      const teraz = new Date().toISOString();
      await db.from('detect_queue_status').update({ last_run_at: teraz, updated_at: teraz, last_error: msg }).eq('id', 1);
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    redis?.close();
    if (laeuftSeit === meinStart) laeuftSeit = 0;
  }
}
