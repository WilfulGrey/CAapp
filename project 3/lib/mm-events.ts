// Odbiór zdarzeń Mamamii ze strumienia `ev:domain` (docs/mm-events-plan.md §3, §6; Registry #178).
//
// Własny kursor (bez grupy konsumentów): czytamy XREAD od `detect_queue_status.cursor_id`, zdarzenia naszej
// agencji trafiają do `detect_queue` (bez payloadu — prawda zawsze z GraphQL), kursor przesuwa się w TEJ SAMEJ
// transakcji co zapis (RPC `detect_queue_ingest`). Błąd zapisu = kursor stoi, następny przebieg czyta to samo;
// duplikaty (także kopie z godzinnego sweepa MM) odbija UNIQUE (source, event_id).
//
// ponytail: własny mini-klient RESP zamiast paczki `redis` — trzy komendy (AUTH, XINFO, XREAD), jedno połączenie
// na przebieg. Paczka wraca, gdyby doszły subskrypcje albo pipelining.
import tls from 'node:tls';

export const STREAM = 'ev:domain';
const PORCJA = 100;
const CZAS_ODBIORU_MS = 20_000;
const TIMEOUT_MS = 10_000;

// ─── RESP ──────────────────────────────────────────────────────────────────

export function respEncode(args: Array<string | number>): string {
  return `*${args.length}\r\n` + args.map((a) => {
    const s = String(a);
    return `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
  }).join('');
}

export class RespError extends Error {}

// Zwraca [wartość, indeks za nią] albo null, gdy bufor jest jeszcze niepełny. Błąd Redisa = RespError jako wartość.
export function respParse(b: Buffer, i = 0): [unknown, number] | null {
  const nl = b.indexOf('\r\n', i);
  if (nl < 0) return null;
  const t = b[i];
  const line = b.toString('utf8', i + 1, nl);
  switch (t) {
    case 0x2b: return [line, nl + 2]; // +
    case 0x2d: return [new RespError(line), nl + 2]; // -
    case 0x3a: return [Number(line), nl + 2]; // :
    case 0x24: { // $
      const n = Number(line);
      if (n < 0) return [null, nl + 2];
      if (b.length < nl + 2 + n + 2) return null;
      return [b.toString('utf8', nl + 2, nl + 2 + n), nl + 4 + n];
    }
    case 0x2a: case 0x25: { // * i % (RESP3 map jako płaska lista)
      const n = Number(line) * (t === 0x25 ? 2 : 1);
      if (n < 0) return [null, nl + 2];
      const out: unknown[] = [];
      let j = nl + 2;
      for (let k = 0; k < n; k++) {
        const r = respParse(b, j);
        if (!r) return null;
        out.push(r[0]);
        j = r[1];
      }
      return [out, j];
    }
    default: throw new RespError(`RESP: nieznany typ ${String.fromCharCode(t)}`);
  }
}

export interface Redis {
  cmd(args: Array<string | number>): Promise<unknown>;
  close(): void;
}

// URL `rediss://user:hasło@host:port` (user i hasło zakodowane w URL). TLS bez weryfikacji certyfikatu — tak
// wystawia Valkey NLB MM dla Rendera (Umbrella docs/gotchas.md).
export function polacz(url: string, timeoutMs = TIMEOUT_MS): Promise<Redis> {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host: u.hostname, port: Number(u.port), rejectUnauthorized: false, servername: u.hostname });
    let buf = Buffer.alloc(0);
    let czeka: { ok: (v: unknown) => void; err: (e: Error) => void } | null = null;
    // Każde zerwanie (timeout, błąd, zamknięcie) kończy oczekującą komendę ORAZ samo łączenie. Wcześniej timeout
    // w trakcie handshake'u niszczył gniazdo bez reject — obietnica wisiała, a trasa trzymała `laeuft` przez 9 h
    // (prod 01./02.12.2026, Registry #181). reject po resolve to no-op.
    const zamknij = (e: Error) => { s.destroy(); reject(e); if (czeka) { czeka.err(e); czeka = null; } };
    s.setTimeout(timeoutMs, () => zamknij(new Error('redis: timeout')));
    s.on('error', zamknij);
    s.on('close', () => zamknij(new Error('redis: połączenie zamknięte')));
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!czeka || buf.length < 2 || buf[buf.length - 2] !== 0x0d || buf[buf.length - 1] !== 0x0a) return;
      const r = respParse(buf, 0);
      if (!r) return;
      buf = buf.subarray(r[1]);
      const c = czeka;
      czeka = null;
      if (r[0] instanceof RespError) c.err(r[0]); else c.ok(r[0]);
    });
    const klient: Redis = {
      cmd: (args) => new Promise((ok, err) => {
        if (czeka) return err(new Error('redis: komenda w toku'));
        czeka = { ok, err };
        s.write(respEncode(args));
      }),
      close: () => s.destroy(),
    };
    s.on('secureConnect', () => {
      klient.cmd(['AUTH', decodeURIComponent(u.username), decodeURIComponent(u.password)])
        .then(() => resolve(klient), (e) => { s.destroy(); reject(e); });
    });
  });
}

// ─── Wpisy strumienia ──────────────────────────────────────────────────────

export interface Wpis { id: string; f: Record<string, string> }

function pary(lista: unknown): Record<string, string> {
  const m: Record<string, string> = {};
  if (Array.isArray(lista)) for (let k = 0; k + 1 < lista.length; k += 2) m[String(lista[k])] = String(lista[k + 1]);
  return m;
}

// Odpowiedź XREAD: [[stream, [[id, [k, v, …]], …]]] albo null.
export function wpisyXread(reply: unknown): Wpis[] {
  const s = Array.isArray(reply) ? reply[0] : null;
  const lista = Array.isArray(s) ? s[1] : null;
  return Array.isArray(lista) ? lista.map((e) => ({ id: String((e as unknown[])[0]), f: pary((e as unknown[])[1]) })) : [];
}

export function idMs(id: string): number {
  return Number(id.split('-')[0]);
}

export function idPorownaj(a: string, b: string): number {
  const [am, as] = a.split('-').map(BigInt);
  const [bm, bs] = b.split('-').map(BigInt);
  return am === bm ? (as === bs ? 0 : as < bs ? -1 : 1) : am < bm ? -1 : 1;
}

// ─── Routing (plan §3) ─────────────────────────────────────────────────────

// Typ → opóźnienie przetworzenia. Rekruterzy zdejmują pomyłki w 1–8 min, a dane przyjazdu poprawiają od razu.
export const OPOZNIENIE_MIN: Record<string, number> = {
  'application.created': 10,
  'application.reapplied': 10,
  'interest.created': 10,
  'application.rejected': 0,
  'confirmation.created': 0,
  'confirmation.rejected': 0,
  'job_offer.published': 0,
  'confirmation.dates_changed': 10,
  'confirmation.travel_info_changed': 10,
};

export interface WierszKolejki {
  source: string;
  event_id: string;
  type: string;
  entity_id: number | null;
  customer_pk: number | null;
  job_offer_id: number | null;
  occurred_at: string | null;
  due_at: string;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
};

// `data.customer.id` = „ts-18-10046”, „rl-10164” albo samo „5847” — klient to ostatni człon.
export function customerPk(id: unknown): number | null {
  const ostatni = String(id ?? '').split('-').pop() ?? '';
  return /^\d+$/.test(ostatni) ? num(ostatni) : null;
}

// `occurred_at` z outboxu MM: „2026-12-01 12:23:14.000” (MySQL TIMESTAMP(3), UTC).
export function occurredIso(v: string | undefined): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/.exec(v ?? '');
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export type Trasa = { wiersz: WierszKolejki } | { pomin: 'typ' | 'agencja' } | { pusty: true };

interface Payload {
  entity?: { type?: string; id?: unknown } | null;
  actors?: { service_agency?: { id?: unknown; agency?: { id?: unknown } | null } | null } | null;
  data?: {
    customer?: { id?: unknown } | null;
    job_offer?: { pk?: unknown } | null;
    service_agency?: { id?: unknown } | null;
  } | null;
}

export function routeEvent(w: Wpis, agencyId: number): Trasa {
  const { source, event_id: eventId, type, payload: surowy } = w.f;
  if (!source || !eventId || !type || !surowy) return { pusty: true };
  if (!(type in OPOZNIENIE_MIN)) return { pomin: 'typ' };
  let p: Payload;
  try {
    p = JSON.parse(surowy) as Payload;
  } catch {
    return { pusty: true };
  }
  const data = p.data ?? {};
  // Agencja: `job_offer.published` niesie ją w danych, reszta w aktorze. Brak = zostaje (filtrem jest lead).
  const sa = p.actors?.service_agency;
  const agencja = type === 'job_offer.published'
    ? num(data.service_agency?.id)
    : num(sa?.agency?.id) ?? num(sa?.id);
  if (agencja != null && agencja !== agencyId) return { pomin: 'agencja' };

  const occurred = occurredIso(w.f.occurred_at);
  const baza = occurred ? Date.parse(occurred) : idMs(w.id);
  return {
    wiersz: {
      source,
      event_id: eventId,
      type,
      entity_id: num(p.entity?.id),
      customer_pk: customerPk(data.customer?.id),
      job_offer_id: num(data.job_offer?.pk) ?? (p.entity?.type === 'job_offer' ? num(p.entity?.id) : null),
      occurred_at: occurred,
      due_at: new Date(baza + OPOZNIENIE_MIN[type] * 60_000).toISOString(),
    },
  };
}

// ─── Przebieg odbioru ──────────────────────────────────────────────────────

export interface OdbiorDeps {
  redis: Redis;
  agencyId: number;
  cursor(): Promise<string | null>;
  // Zapis porcji i przesunięcie kursora w jednej transakcji; zwraca liczbę nowych wierszy.
  ingest(rows: WierszKolejki[], cursor: string, lagMs: number, leere: number): Promise<number>;
  koniec(p: { ok: boolean; luka: boolean; error?: string }): Promise<void>;
  now?: () => number;
}

export interface OdbiorWynik {
  start?: boolean;
  przeczytane: number;
  nowe: number;
  pominiete: number;
  puste: number;
  luka: boolean;
  cursor: string | null;
  lag_ms: number | null;
}

export async function odbierz(d: OdbiorDeps): Promise<OdbiorWynik> {
  const now = d.now ?? Date.now;
  const out: OdbiorWynik = { przeczytane: 0, nowe: 0, pominiete: 0, puste: 0, luka: false, cursor: null, lag_ms: null };
  try {
    const info = await d.redis.cmd(['XINFO', 'STREAM', STREAM]);
    const ostatnieId = infoPole(info, 'last-generated-id') ?? '0-0';
    let cursor = await d.cursor();

    // Pierwszy start: od końca strumienia — zaległe nadrabia rotacja.
    if (!cursor) {
      await d.ingest([], ostatnieId, 0, 0);
      await d.koniec({ ok: true, luka: false });
      return { ...out, start: true, cursor: ostatnieId, lag_ms: 0 };
    }

    // Luka: MAXLEN przyciął wpis nowszy niż kursor (`max-deleted-entry-id`, Valkey/Redis 7+). Bez tego pola —
    // ostrożnie: najstarszy wpis nowszy niż kursor (może dać fałszywy alarm, nigdy przeoczenie). Czytamy dalej od
    // kursora (XREAD zwróci wszystko, co zostało); brakujące nadrabia rotacja.
    const skasowany = infoPole(info, 'max-deleted-entry-id');
    const pierwszy = infoPole(info, 'first-entry');
    if (skasowany ? idPorownaj(skasowany, cursor) > 0 : pierwszy != null && idPorownaj(pierwszy, cursor) > 0) out.luka = true;

    const start = now();
    while (now() - start < CZAS_ODBIORU_MS) {
      const wpisy = wpisyXread(await d.redis.cmd(['XREAD', 'COUNT', PORCJA, 'STREAMS', STREAM, cursor]));
      if (wpisy.length === 0) break;
      const rows: WierszKolejki[] = [];
      let puste = 0;
      for (const w of wpisy) {
        const t = routeEvent(w, d.agencyId);
        if ('wiersz' in t) rows.push(t.wiersz);
        else if ('pusty' in t) puste += 1;
        else out.pominiete += 1;
      }
      const ostatni = wpisy[wpisy.length - 1].id;
      const lag = Math.max(0, idMs(ostatnieId) - idMs(ostatni));
      out.nowe += await d.ingest(rows, ostatni, lag, puste);
      out.przeczytane += wpisy.length;
      out.puste += puste;
      out.lag_ms = lag;
      cursor = ostatni;
    }
    out.cursor = cursor;
    if (out.lag_ms == null) out.lag_ms = Math.max(0, idMs(ostatnieId) - idMs(cursor));
    await d.koniec({ ok: true, luka: out.luka });
    return out;
  } catch (e) {
    await d.koniec({ ok: false, luka: out.luka, error: (e as Error).message }).catch(() => {});
    throw e;
  }
}

// XINFO STREAM (płaska lista klucz–wartość): `last-generated-id`/`max-deleted-entry-id` = tekst, `first-entry` = [id, [pola]] albo null.
export function infoPole(reply: unknown, klucz: 'last-generated-id' | 'first-entry' | 'max-deleted-entry-id'): string | null {
  if (!Array.isArray(reply)) return null;
  for (let k = 0; k + 1 < reply.length; k += 2) {
    if (reply[k] !== klucz) continue;
    const v = reply[k + 1];
    if (Array.isArray(v)) return v.length ? String(v[0]) : null;
    return v == null ? null : String(v);
  }
  return null;
}
