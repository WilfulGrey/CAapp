// Odbiór strumienia ev:domain (Registry #178): RESP, routing, kursor. Kształty wpisów = próbka z bety 2026-12-01.
import { describe, expect, it } from 'vitest';
import net from 'node:net';
import {
  customerPk, idPorownaj, infoPole, occurredIso, odbierz, polacz, respEncode, respParse, RespError, routeEvent,
  wpisyXread, type Redis, type Wpis, type WierszKolejki,
} from '../../project 3/lib/mm-events';

const AGENCJA = 18;

function wpis(id: string, type: string, payload: unknown, over: Record<string, string> = {}): Wpis {
  return {
    id,
    f: {
      source: 'monolith-beta', event_id: id.split('-')[0].slice(-4), event_uuid: 'u', correlation_id: 'c', type,
      payload: JSON.stringify(payload), occurred_at: '2026-12-01 11:28:35.000', ...over,
    },
  };
}

const aplikacja = (agency = AGENCJA) => ({
  entity: { id: 2559, type: 'application' },
  actors: { service_agency: { id: agency, agency: { id: agency } }, caregiver_agency_user: { id: 7 } },
  data: { customer: { id: 'ts-18-10164' }, job_offer: { id: 'ts-18-10164-1', pk: 33621 }, application: { id: 2559 } },
});

describe('RESP', () => {
  it('koduje komendę i czyta zagnieżdżone odpowiedzi', () => {
    expect(respEncode(['AUTH', 'u', 'pä'])).toBe('*3\r\n$4\r\nAUTH\r\n$1\r\nu\r\n$3\r\npä\r\n');
    const b = Buffer.from('*2\r\n$3\r\nabc\r\n*2\r\n:5\r\n$-1\r\n');
    expect(respParse(b)).toEqual([['abc', [5, null]], b.length]);
  });
  it('niepełny bufor → null, błąd Redisa → RespError', () => {
    expect(respParse(Buffer.from('$10\r\nabc'))).toBeNull();
    expect(respParse(Buffer.from('-WRONGPASS nope\r\n'))![0]).toBeInstanceOf(RespError);
  });
});

describe('pomocnicze', () => {
  it('customerPk: ostatni człon business-id', () => {
    expect(customerPk('ts-18-10046')).toBe(10046);
    expect(customerPk('rl-10164')).toBe(10164);
    expect(customerPk('5847')).toBe(5847);
    expect(customerPk('ts-18-x')).toBeNull();
    expect(customerPk(undefined)).toBeNull();
  });
  it('occurredIso: MySQL TIMESTAMP(3) jako UTC', () => {
    expect(occurredIso('2026-12-01 11:28:35.000')).toBe('2026-12-01T11:28:35.000Z');
    expect(occurredIso('garbage')).toBeNull();
  });
  it('idPorownaj: milisekundy, potem numer w tej samej ms', () => {
    expect(idPorownaj('1796130019930-0', '1796130019928-5')).toBe(1);
    expect(idPorownaj('1-2', '1-10')).toBe(-1);
    expect(idPorownaj('5-0', '5-0')).toBe(0);
  });
  it('wpisyXread i infoPole', () => {
    expect(wpisyXread([['ev:domain', [['1-0', ['type', 'x']]]]])).toEqual([{ id: '1-0', f: { type: 'x' } }]);
    expect(wpisyXread(null)).toEqual([]);
    const info = ['length', 3, 'last-generated-id', '9-0', 'first-entry', ['4-0', ['a', 'b']]];
    expect(infoPole(info, 'last-generated-id')).toBe('9-0');
    expect(infoPole(info, 'first-entry')).toBe('4-0');
    expect(infoPole(['first-entry', null], 'first-entry')).toBeNull();
  });
});

describe('routeEvent', () => {
  it('application.created: klient, job, encja i +10 min od occurred_at', () => {
    const t = routeEvent(wpis('1796126420028-0', 'application.created', aplikacja()), AGENCJA);
    expect(t).toEqual({
      wiersz: {
        source: 'monolith-beta', event_id: '0028', type: 'application.created', entity_id: 2559, customer_pk: 10164,
        job_offer_id: 33621, occurred_at: '2026-12-01T11:28:35.000Z', due_at: '2026-12-01T11:38:35.000Z',
      },
    });
  });
  it('application.rejected i confirmation.created: od razu', () => {
    const r = routeEvent(wpis('1-0', 'application.rejected', aplikacja()), AGENCJA) as { wiersz: WierszKolejki };
    expect(r.wiersz.due_at).toBe('2026-12-01T11:28:35.000Z');
  });
  it('obca agencja → pomiń; brak aktora → zostaje', () => {
    expect(routeEvent(wpis('1-0', 'application.created', aplikacja(4)), AGENCJA)).toEqual({ pomin: 'agencja' });
    const bez = { ...aplikacja(), actors: {} };
    expect('wiersz' in routeEvent(wpis('1-0', 'application.created', bez), AGENCJA)).toBe(true);
  });
  it('job_offer.published: agencja z data.service_agency, job z encji', () => {
    const p = {
      entity: { id: 34432, type: 'job_offer' }, actors: { service_agency: { id: 4, agency: { id: 4 } } },
      data: { customer: { id: 'ts-18-10046' }, job_offer: { id: 'ts-18-10046-3' }, service_agency: { id: 18 } },
    };
    const t = routeEvent(wpis('1-0', 'job_offer.published', p), AGENCJA) as { wiersz: WierszKolejki };
    expect(t.wiersz).toMatchObject({ customer_pk: 10046, job_offer_id: 34432, entity_id: 34432 });
  });
  it('nieobsługiwany typ → pomiń; pusty / zły JSON → pusty', () => {
    expect(routeEvent(wpis('1-0', 'job_offer.created', aplikacja()), AGENCJA)).toEqual({ pomin: 'typ' });
    expect(routeEvent({ id: '1-0', f: { type: 'application.created' } }, AGENCJA)).toEqual({ pusty: true });
    expect(routeEvent(wpis('1-0', 'application.created', {}, { payload: '{nie' }), AGENCJA)).toEqual({ pusty: true });
  });
  it('bez occurred_at termin liczony od czasu ID strumienia', () => {
    const t = routeEvent(wpis('1796126420028-0', 'application.created', aplikacja(), { occurred_at: '' }), AGENCJA) as { wiersz: WierszKolejki };
    expect(t.wiersz.due_at).toBe(new Date(1796126420028 + 600_000).toISOString());
  });
});

// Fałszywy Redis: strumień jako lista wpisów, XREAD zwraca porcje > kursora.
function fakeRedis(strumien: Wpis[], skasowany = '0-0', pierwszy: string | null = strumien[0]?.id ?? null): Redis & { komendy: string[] } {
  const komendy: string[] = [];
  return {
    komendy,
    async cmd(args) {
      komendy.push(String(args[0]));
      if (args[0] === 'XINFO') {
        return ['length', strumien.length, 'last-generated-id', strumien.at(-1)?.id ?? '0-0',
          'max-deleted-entry-id', skasowany, 'first-entry', pierwszy ? [pierwszy, []] : null];
      }
      if (args[0] === 'XREAD') {
        const od = String(args.at(-1)), n = Number(args[2]);
        const reszta = strumien.filter((w) => idPorownaj(w.id, od) > 0).slice(0, n);
        return reszta.length ? [['ev:domain', reszta.map((w) => [w.id, Object.entries(w.f).flat()])]] : null;
      }
      throw new Error('nieznana komenda');
    },
    close() {},
  };
}

function fakeDb(start: string | null, failIngest = false) {
  const stan = { cursor: start, wiersze: [] as WierszKolejki[], koniec: [] as Array<{ ok: boolean; luka: boolean }> };
  return {
    stan,
    cursor: async () => stan.cursor,
    ingest: async (rows: WierszKolejki[], cursor: string) => {
      if (failIngest) throw new Error('db down');
      const nowe = rows.filter((r) => !stan.wiersze.some((w) => w.source === r.source && w.event_id === r.event_id));
      stan.wiersze.push(...nowe);
      stan.cursor = cursor;
      return nowe.length;
    },
    koniec: async (p: { ok: boolean; luka: boolean }) => { stan.koniec.push(p); },
  };
}

const strumien = Array.from({ length: 250 }, (_, i) =>
  wpis(`${1000 + i}-0`, i % 2 ? 'application.created' : 'job_offer.created', aplikacja(), { event_id: String(i) }));

describe('odbierz', () => {
  it('pierwszy start: kursor na koniec strumienia, nic nie czyta', async () => {
    const db = fakeDb(null);
    const w = await odbierz({ redis: fakeRedis(strumien), agencyId: AGENCJA, ...db });
    expect(w.start).toBe(true);
    expect(db.stan.cursor).toBe('1249-0');
    expect(db.stan.wiersze).toEqual([]);
  });
  it('czyta porcjami do końca, kursor na ostatnim wpisie, tylko obsługiwane typy', async () => {
    const db = fakeDb('999-0');
    const w = await odbierz({ redis: fakeRedis(strumien), agencyId: AGENCJA, ...db });
    expect(w).toMatchObject({ przeczytane: 250, nowe: 125, pominiete: 125, luka: false, cursor: '1249-0', lag_ms: 0 });
    expect(db.stan.koniec).toEqual([{ ok: true, luka: false }]);
  });
  it('ponowny przebieg od tego samego kursora nie dubluje wierszy', async () => {
    const db = fakeDb('999-0');
    await odbierz({ redis: fakeRedis(strumien), agencyId: AGENCJA, ...db });
    db.stan.cursor = '999-0';
    const w = await odbierz({ redis: fakeRedis(strumien), agencyId: AGENCJA, ...db });
    expect(w.nowe).toBe(0);
    expect(db.stan.wiersze).toHaveLength(125);
  });
  it('błąd zapisu: kursor stoi, koniec ok=false, błąd leci dalej', async () => {
    const db = fakeDb('999-0', true);
    await expect(odbierz({ redis: fakeRedis(strumien), agencyId: AGENCJA, ...db })).rejects.toThrow('db down');
    expect(db.stan.cursor).toBe('999-0');
    expect(db.stan.koniec[0]).toMatchObject({ ok: false });
  });
  it('luka: przycięty wpis nowszy niż kursor → luka, czyta dalej od kursora', async () => {
    const db = fakeDb('500-0');
    const w = await odbierz({ redis: fakeRedis(strumien, '999-0'), agencyId: AGENCJA, ...db });
    expect(w.luka).toBe(true);
    expect(w.przeczytane).toBe(250);
  });
  it('przycięte tylko wpisy starsze niż kursor → bez luki', async () => {
    const db = fakeDb('999-0');
    const w = await odbierz({ redis: fakeRedis(strumien, '998-0'), agencyId: AGENCJA, ...db });
    expect(w.luka).toBe(false);
  });
  it('bez max-deleted-entry-id: ostrożnie po first-entry', async () => {
    const redis = fakeRedis(strumien);
    const orig = redis.cmd;
    redis.cmd = async (a) => { const r = await orig(a); return a[0] === 'XINFO' ? (r as unknown[]).filter((_, i, arr) => arr[i] !== 'max-deleted-entry-id' && arr[i - 1] !== 'max-deleted-entry-id') : r; };
    const w = await odbierz({ redis, agencyId: AGENCJA, ...fakeDb('500-0') });
    expect(w.luka).toBe(true);
  });
  it('limit czasu: przerywa po 20 s, kursor na ostatniej zapisanej porcji', async () => {
    const db = fakeDb('999-0');
    let t = 0;
    const w = await odbierz({ redis: fakeRedis(strumien), agencyId: AGENCJA, ...db, now: () => (t += 15_000) });
    expect(w.przeczytane).toBe(100);
    expect(db.stan.cursor).toBe('1099-0');
  });
});

describe('polacz', () => {
  // Registry #181: serwer przyjmuje TCP i milczy (handshake TLS nigdy nie kończy się) — obietnica musi się
  // odrzucić, a nie wisieć (prod: 9 h {busy:true}).
  it('milczący serwer → timeout odrzuca łączenie', async () => {
    const gniazda: net.Socket[] = [];
    const srv = net.createServer((g) => { gniazda.push(g); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    try {
      await expect(polacz(`rediss://u:p@127.0.0.1:${port}`, 200)).rejects.toThrow('redis: timeout');
    } finally {
      gniazda.forEach((g) => g.destroy());
      await new Promise((r) => srv.close(r));
    }
  });

  it('serwer zamyka połączenie → odrzuca łączenie', async () => {
    const gniazda: net.Socket[] = [];
    const srv = net.createServer((g) => { gniazda.push(g); g.end(); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    try {
      await expect(polacz(`rediss://u:p@127.0.0.1:${port}`, 3000)).rejects.toThrow();
    } finally {
      gniazda.forEach((g) => g.destroy());
      await new Promise((r) => srv.close(r));
    }
  });
});
