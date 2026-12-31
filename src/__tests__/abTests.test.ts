/*
 * Drei A/B-Tests (Registry #232): Schalter, Aufteilung genau 50:50 im Rechner (project 3/lib/ab-ausgleich.ts), feste
 * Hälfte je Kunde im Portal (project 3/lib/ab-portal.ts) und die Frage des Portals (src/lib/abTest.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AB_TESTS, NEU_KONTAKT_TITEL, NEU_STARTKNOPF, OHNE_TEST, type Phase, type TestId } from '../../project 3/lib/ab-tests';
import { abFuerSeite, bestaetige, ladeStand, NACHLADEN_MS, STOERUNG_AB, vergib } from '../../project 3/lib/ab-ausgleich';
import { abFuerKunde, SCHLANGE_MS, seitZeitpunkt, type AbDatenbank } from '../../project 3/lib/ab-portal';
import { renderHook, waitFor } from '@testing-library/react';
import { AB_T3_AN, frageFassung, gezeigteFassung, LISTE_ZEILE_NEU, useSatzFassung } from '../lib/abTest';

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';
const seite = (search = '', ua = BROWSER, referrer = '') => abFuerSeite({ search, referrer, ua });
const URSPRUNG = structuredClone(AB_TESTS);
const phase = (p: Phase, ...tests: TestId[]) => { for (const t of tests) AB_TESTS[t] = { phase: p, seit: '2027-01-19' }; };
/** Wie nach einem Neustart des Servers. */
const neustart = () => { delete (globalThis as { __abAusgleich?: unknown }).__abAusgleich; };

/** Kleiner Generator statt Math.random, damit ein Lauf immer gleich ausgeht. */
const wuerfel = (saat: number) => () => { saat = (saat * 1103515245 + 12345) % 2147483648; return saat / 2147483648; };

// Die Tests unten legen den Schalter selbst um, unabhängig vom Stand im Code.
beforeEach(() => { neustart(); phase('aus', 't1', 't2', 't3'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ''); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', ''); });
afterEach(() => { Object.assign(AB_TESTS, structuredClone(URSPRUNG)); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Schalter', () => {
  it('im Code laufen alle drei Tests, das Portal passt dazu', () => {
    expect(Object.values(URSPRUNG).map((t) => t.phase)).toEqual(['laeuft', 'laeuft', 'laeuft']);
    expect(AB_T3_AN).toBe(URSPRUNG.t3.phase !== 'aus');
    // Die Strichliste kennt nur Tage; eine Uhrzeit darf nur beim Portal stehen.
    for (const t of ['t1', 't2'] as const) expect(URSPRUNG[t].seit).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('aus: jeder sieht die alte Fassung, niemand ist im Test', () => {
    for (let i = 0; i < 50; i++) expect(seite()).toEqual(OHNE_TEST);
  });
  it('Leerlauf: beide Hälften werden zugeteilt, zu sehen ist nur die alte Fassung', () => {
    phase('leerlauf', 't1', 't2');
    const alle = Array.from({ length: 40 }, () => { const s = seite(); bestaetige('seite_gesehen', `t1_${s.t1.los}`); return s; });
    expect(new Set(alle.map((s) => s.t1.los))).toEqual(new Set(['alt', 'neu']));
    expect(alle.every((s) => s.t1.zeigt === 'alt' && s.t2.zeigt === 'alt')).toBe(true);
  });
  it('läuft: zu sehen ist die zugeteilte Hälfte', () => {
    phase('laeuft', 't1', 't2');
    for (let i = 0; i < 40; i++) { const s = seite(); expect(s.t1.zeigt).toBe(s.t1.los); expect(s.t2.zeigt).toBe(s.t2.los); }
  });
  it('gezielt ansehen geht immer, zählt nie und betrifft nur den einen Test', () => {
    expect(seite('t1=neu')).toEqual({ ...OHNE_TEST, t1: { los: null, zeigt: 'neu' } });
    phase('laeuft', 't1', 't2');
    expect(seite('t2=neu')).toEqual({ ...OHNE_TEST, t2: { los: null, zeigt: 'neu' } });
    expect(seite('t1=neu&t2=neu')).toEqual({ t1: { los: null, zeigt: 'neu' }, t2: { los: null, zeigt: 'neu' } });
  });
  it('Ausnahmen: /live und Programme gar nicht, Direkteinstieg nur auf der Kontaktseite', () => {
    phase('laeuft', 't1', 't2');
    for (const s of [seite('src=live'), seite('', 'Googlebot/2.1'), seite('utm_medium=lead_mail')]) expect(s).toEqual(OHNE_TEST);
    expect(seite('start=1').t1).toEqual(OHNE_TEST.t1);
    expect(seite('start=1').t2.los).not.toBeNull();
  });
  it('die Texte sind die freigegebenen vom 31.12.2026', () => {
    expect(NEU_STARTKNOPF).toBe('Pflegekräfte & Preis ansehen');
    expect(NEU_KONTAKT_TITEL).toBe('Nur noch Ihre Kontaktdaten, dann sehen Sie Preis und Pflegekräfte');
    expect(LISTE_ZEILE_NEU).toBe('Diese Pflegekräfte passen zu Ihrer Anfrage. Damit sie sich bei Ihnen bewerben können, ergänzen Sie bitte noch Ihre Angaben.');
  });
});

describe('Aufteilung genau 50:50 im Rechner', () => {
  it('nach jedem zweiten Besucher sind beide Hälften gleich groß, bei 430 also 215 zu 215', () => {
    for (let saat = 1; saat <= 20; saat++) {
      neustart();
      const zahl = { alt: 0, neu: 0 };
      const zufall = wuerfel(saat);
      for (let i = 1; i <= 430; i++) {
        const h = vergib('t1', zufall);
        zahl[h] += 1; bestaetige('seite_gesehen', `t1_${h}`);
        expect(Math.abs(zahl.alt - zahl.neu)).toBeLessThanOrEqual(1);
        if (i % 2 === 0) expect(zahl.alt).toBe(zahl.neu);
      }
      expect(zahl).toEqual({ alt: 215, neu: 215 });
    }
  });
  it('wer zuerst kommt, ist Zufall: über viele Paare beginnt jede Hälfte ungefähr gleich oft', () => {
    const zufall = wuerfel(7);
    let altZuerst = 0;
    for (let i = 0; i < 1000; i++) {
      const erste = vergib('t1', zufall); bestaetige('seite_gesehen', `t1_${erste}`);
      const zweite = vergib('t1', zufall); bestaetige('seite_gesehen', `t1_${zweite}`);
      expect(zweite).not.toBe(erste);
      if (erste === 'alt') altZuerst += 1;
    }
    expect(altZuerst).toBeGreaterThan(430);
    expect(altZuerst).toBeLessThan(570);
  });
  it('Programme ohne Browser verschieben nichts, weil sie nie bestätigen', () => {
    const zahl = { alt: 0, neu: 0 };
    const zufall = wuerfel(3);
    for (let i = 0; i < 1200; i++) {
      const h = vergib('t1', zufall);
      if (i % 3 !== 0) continue; // zwei von drei Aufrufen sind Programme
      zahl[h] += 1; bestaetige('seite_gesehen', `t1_${h}`);
    }
    expect(zahl).toEqual({ alt: 200, neu: 200 });
  });
  it('Kontaktseite: die Bestätigung kommt erst nach Minuten und nur von jedem Vierten, der Abstand bleibt klein', () => {
    const zahl = { alt: 0, neu: 0 };
    const zufall = wuerfel(11);
    const unterwegs: ('alt' | 'neu')[] = [];
    for (let i = 0; i < 1600; i++) {
      unterwegs.push(vergib('t2', zufall));
      if (unterwegs.length <= 3) continue; // immer drei Besucher gleichzeitig in den Fragen
      const h = unterwegs.shift()!;
      if (zufall() < 0.25) { zahl[h] += 1; bestaetige('kontaktseite_gesehen', `t2_${h}`); }
    }
    expect(zahl.alt + zahl.neu).toBeGreaterThan(330);
    expect(Math.abs(zahl.alt - zahl.neu)).toBeLessThanOrEqual(4);
  });
  it('nur die richtige Meldung mit der richtigen Hälfte zählt', () => {
    bestaetige('seite_gesehen', 't1_alt');
    for (const [e, v] of [['schritt_1', 't1_neu'], ['seite_gesehen', 'test'], ['seite_gesehen', 'alt'], ['seite_gesehen', 't2_neu'], ['kontaktseite_gesehen', 't1_neu']]) bestaetige(e, v);
    for (let i = 0; i < 20; i++) expect(vergib('t1')).toBe('neu');
  });
  it('nimmt die Strichliste nichts an, entscheidet der Zufall, bis wieder ein Besucher gezählt ist', () => {
    bestaetige('seite_gesehen', 't1_alt');
    expect(vergib('t1', () => 0.1)).toBe('neu');
    bestaetige('seite_gesehen', 't1_neu', false);
    const zahl = { alt: 0, neu: 0 };
    const zufall = wuerfel(5);
    for (let i = 0; i < 500; i++) { const h = vergib('t1', zufall); zahl[h] += 1; bestaetige('seite_gesehen', `t1_${h}`, false); }
    expect(Math.min(zahl.alt, zahl.neu)).toBeGreaterThan(200);
    bestaetige('seite_gesehen', 't1_alt');
    for (let i = 0; i < 20; i++) expect(vergib('t1')).toBe('neu');
  });
  it('großer Abstand heißt gestörte Zählung: dann entscheidet der Zufall, statt allen dieselbe Fassung zu zeigen', () => {
    for (let i = 0; i <= STOERUNG_AB; i++) bestaetige('seite_gesehen', 't1_alt');
    expect([vergib('t1', () => 0.1), vergib('t1', () => 0.9)]).toEqual(['alt', 'neu']);
  });
});

describe('Stand aus der Strichliste', () => {
  const abrufe: URL[] = [];
  const strichliste = (zeilen: { variante: string; anzahl: number }[], ok = true) => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.test'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'schluessel');
    vi.stubGlobal('fetch', vi.fn(async (adresse: string) => {
      const u = new URL(adresse); abrufe.push(u);
      const ab = Number(u.searchParams.get('offset'));
      return new Response(JSON.stringify(ok ? zeilen.slice(ab, ab + 1000) : { message: 'kaputt' }), { status: ok ? 200 : 500 });
    }));
  };
  beforeEach(() => { abrufe.length = 0; });

  it('nach einem Neustart geht es beim gezählten Stand weiter, auch über 1.000 Zeilen', async () => {
    // 600 Zeilen alt und 600 neu, die letzte alte Zeile hat drei Besucher mehr: ohne zweite Seite fiele das nicht auf.
    strichliste(Array.from({ length: 1200 }, (_, i) => ({ variante: i % 2 ? 't1_neu' : 't1_alt', anzahl: i === 1198 ? 4 : 1 })));
    await ladeStand('t1');
    expect(abrufe.map((u) => u.searchParams.get('offset'))).toEqual(['0', '1000']);
    expect(Object.fromEntries(abrufe[0].searchParams)).toMatchObject({ ereignis: 'eq.seite_gesehen', variante: 'in.(t1_alt,t1_neu)', tag: 'gte.2027-01-19' });
    for (let i = 0; i < 3; i++) { expect(vergib('t1')).toBe('neu'); bestaetige('seite_gesehen', 't1_neu'); }
    expect([vergib('t1', () => 0.1), vergib('t1', () => 0.9)]).toEqual(['alt', 'neu']);
  });
  it('lädt höchstens alle zehn Minuten nach und hält keinen Besucher auf', () => {
    strichliste([]);
    const t = 1_800_000_000_000;
    for (const jetzt of [t, t + 1000, t + NACHLADEN_MS - 1]) expect(['alt', 'neu']).toContain(vergib('t1', Math.random, jetzt));
    expect(abrufe).toHaveLength(1);
    vergib('t1', Math.random, t + NACHLADEN_MS + 1);
    expect(abrufe).toHaveLength(2);
  });
  it('ist die Datenbank gestört, bleibt der eigene Stand', async () => {
    bestaetige('seite_gesehen', 't1_alt');
    strichliste([], false);
    await ladeStand('t1');
    expect(vergib('t1')).toBe('neu');
  });
});

describe('Kundenportal: feste Hälfte je Kunde', () => {
  const LAEUFT = { phase: 'laeuft', seit: '2027-01-19' } as const;
  const kunde = (id: string, mehr = {}) => ({ id, created_at: '2027-01-20T09:00:00Z', token_expires_at: '2099-01-01T00:00:00Z', patient_form_at: null, ist_test: false, source: 'rechner', status: 'angebot_requested', email: 'familie@beispiel.de', vorname: 'A', nachname: 'B', ...mehr });
  const attrappe = (kunden: Record<string, unknown>[]) => {
    const zeilen: { lead: string; haelfte: 'alt' | 'neu' }[] = [];
    const pause = () => new Promise((r) => setTimeout(r, 0));
    const db: AbDatenbank = {
      lead: async (token) => { await pause(); return (kunden.find((k) => `tok-${k.id}` === token) ?? null) as Awaited<ReturnType<AbDatenbank['lead']>>; },
      haelfte: async (id) => { await pause(); return zeilen.find((z) => z.lead === id)?.haelfte ?? null; },
      anzahl: async (h) => { await pause(); return zeilen.filter((z) => z.haelfte === h).length; },
      schreibe: async (lead, haelfte) => { await pause(); zeilen.push({ lead, haelfte }); },
    };
    return { db, zeilen };
  };

  it('100 Kunden, viele zur gleichen Zeit: genau 50 zu 50, jeder behält seine Hälfte', async () => {
    const { db, zeilen } = attrappe(Array.from({ length: 100 }, (_, i) => kunde(String(i))));
    const tokens = Array.from({ length: 100 }, (_, i) => `tok-${i}`);
    const erst = await Promise.all([...tokens, ...tokens].map((t) => abFuerKunde(t, db, LAEUFT)));
    expect(zeilen).toHaveLength(100);
    expect(zeilen.filter((z) => z.haelfte === 'neu')).toHaveLength(50);
    expect(erst.slice(100)).toEqual(erst.slice(0, 100));
    expect(await Promise.all(tokens.map((t) => abFuerKunde(t, db, LAEUFT)))).toEqual(erst.slice(0, 100));
  });
  it('nimmt nicht teil: unbekannter Link, Testkunde, Anfrage vor dem Start, schon gespeichert', async () => {
    const { db, zeilen } = attrappe([
      kunde('test', { ist_test: true }), kunde('intern', { email: 'jemand@primundus.de' }),
      kunde('frueher', { created_at: '2027-01-18T22:59:00Z' }), kunde('fertig', { patient_form_at: '2027-01-21T10:00:00Z' }),
      kunde('abgelaufen', { token_expires_at: '2020-01-01T00:00:00Z' }),
    ]);
    for (const id of ['fremd', 'test', 'intern', 'frueher', 'fertig', 'abgelaufen']) expect(await abFuerKunde(`tok-${id}`, db, LAEUFT), id).toEqual({ los: null, zeigt: 'alt' });
    expect(zeilen).toEqual([]);
    expect(seitZeitpunkt('2027-01-19')).toBe('2027-01-18T23:00:00.000Z');
    expect(seitZeitpunkt('2026-12-31T12:00:00+01:00')).toBe('2026-12-31T11:00:00.000Z');
  });
  it('wer schon eine Hälfte hat, behält sie auch nach dem Speichern und mit abgelaufenem Link', async () => {
    const { db, zeilen } = attrappe([kunde('1', { patient_form_at: '2027-01-21T10:00:00Z' }), kunde('2', { token_expires_at: '2020-01-01T00:00:00Z' })]);
    zeilen.push({ lead: '1', haelfte: 'neu' }, { lead: '2', haelfte: 'neu' });
    for (const t of ['tok-1', 'tok-2']) expect(await abFuerKunde(t, db, LAEUFT)).toEqual({ los: 'neu', zeigt: 'neu' });
  });
  it('aus: kein einziger Zugriff auf die Datenbank; Leerlauf: zugeteilt, zu sehen ist alt', async () => {
    const db = new Proxy({}, { get: () => () => { throw new Error('darf nicht gerufen werden'); } }) as AbDatenbank;
    expect(await abFuerKunde('tok-1', db)).toEqual({ los: null, zeigt: 'alt' });
    const leer = attrappe([kunde('1')]);
    expect(await abFuerKunde('tok-1', leer.db, { ...LAEUFT, phase: 'leerlauf' }, () => 0.9)).toEqual({ los: 'neu', zeigt: 'alt' });
  });
  it('hängt die Vergabe bei einem Kunden, kommt der nächste nach zwei Sekunden dran; wer schon eine Hälfte hat, wartet nie', async () => {
    vi.useFakeTimers();
    try {
      const { db, zeilen } = attrappe([kunde('haengt'), kunde('1'), kunde('kennt')]);
      zeilen.push({ lead: 'kennt', haelfte: 'neu' });
      void abFuerKunde('tok-haengt', { ...db, anzahl: () => new Promise(() => {}) }, LAEUFT);
      await vi.advanceTimersByTimeAsync(20);
      let antwort: unknown, bekannt: unknown;
      void abFuerKunde('tok-kennt', db, LAEUFT).then((a) => { bekannt = a; });
      void abFuerKunde('tok-1', db, LAEUFT).then((a) => { antwort = a; });
      await vi.advanceTimersByTimeAsync(SCHLANGE_MS - 100);
      expect(bekannt).toEqual({ los: 'neu', zeigt: 'neu' });
      expect(antwort).toBeUndefined();
      await vi.advanceTimersByTimeAsync(200);
      expect(antwort).toMatchObject({ los: expect.stringMatching(/alt|neu/) });
    } finally { vi.useRealTimers(); }
  });
  it('eine Störung trifft nur diesen Aufruf, der nächste Kunde kommt durch', async () => {
    const { db } = attrappe([kunde('1')]);
    await expect(abFuerKunde('tok-1', { ...db, lead: async () => { throw new Error('Störung'); } }, LAEUFT)).rejects.toThrow('Störung');
    expect((await abFuerKunde('tok-1', db, LAEUFT)).los).not.toBeNull();
  });
});

describe('Kundenportal: Frage an den Server', () => {
  it('zeigt neu nur bei klarer Antwort, sonst immer alt', async () => {
    const antworten: [unknown, string][] = [
      [async () => new Response('{"los":"neu","zeigt":"neu"}'), 'neu'],
      [async () => new Response('{"los":"neu","zeigt":"alt"}'), 'alt'],
      [async () => new Response('{"zeigt":"neu"}', { status: 500 }), 'alt'],
      [async () => new Response('kein JSON'), 'alt'],
      [async () => { throw new TypeError('offline'); }, 'alt'],
    ];
    for (const [antwort, erwartet] of antworten) { vi.stubGlobal('fetch', antwort); expect(await frageFassung('tok')).toBe(erwartet); }
  });
  it('schickt den Schlüssel des Kunden nie in der Adresse', async () => {
    const f = vi.fn(async () => new Response('{}')); vi.stubGlobal('fetch', f);
    await frageFassung('geheim');
    expect(JSON.stringify((f.mock.calls as unknown[][])[0][0])).not.toContain('geheim');
  });
  it('ausgeschaltet: sofort der alte Satz, keine Frage an den Server; eingeschaltet: erst Platz halten, dann die Hälfte', async () => {
    const f = vi.fn(async () => new Response('{"zeigt":"neu"}')); vi.stubGlobal('fetch', f);
    expect(renderHook(() => useSatzFassung('tok', false)).result.current).toBe('alt');
    expect(renderHook(() => useSatzFassung(null, true)).result.current).toBe('alt'); // Vorschau und fehlender Link
    expect(f).not.toHaveBeenCalled();
    const { result } = renderHook(() => useSatzFassung('tok', true));
    expect(result.current).toBe('wartet');
    await waitFor(() => expect(result.current).toBe('neu'));
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('gezielt ansehen mit ?t3=', () => {
    expect([gezeigteFassung('?preview=patient&t3=neu'), gezeigteFassung('?t3=alt'), gezeigteFassung('?t3=x'), gezeigteFassung('')]).toEqual(['neu', 'alt', null, null]);
  });
});
