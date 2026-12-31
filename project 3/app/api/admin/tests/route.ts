import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { AB_TESTS } from '@/lib/ab-tests';
import { PORTAL_EREIGNIS } from '@/lib/ab-portal';
import {
  jetztWert, jeTag, MESSLATTE, PLAN, SEPTEMBER, septemberTest, striche, TEST_DER_SEITE, verlauf,
  type AEreignis, type ALead, type Seite, type ZaehlerZeile,
} from '@/lib/ab-auswertung';
import { FRUEHER, NAECHSTE, OHNE_TEST_GEAENDERT } from '@/lib/ab-verlauf';
import { berlinTag } from '@/lib/wachstum';

// Tagesansicht der A/B-Tests (/admin/tests, Registry #232). Liest nur. An den Browser gehen nur Summen je Tag und Hälfte,
// keine Namen, keine Kennungen. Zugang: middleware.ts sperrt /api/admin ohne Anmeldung.
export const dynamic = 'force-dynamic';

const SEITE = 1000; // PostgREST liefert höchstens 1000 Zeilen je Abruf
type Abruf<T> = (von: number, bis: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
async function alle<T>(abruf: Abruf<T>): Promise<T[]> {
  const zeilen: T[] = [];
  for (let von = 0; ; von += SEITE) {
    const { data, error } = await abruf(von, von + SEITE - 1);
    if (error) throw new Error(error.message);
    zeilen.push(...(data ?? []));
    if (!data || data.length < SEITE) return zeilen;
  }
}

const RECHNER = ['seite_gesehen', 'startknopf_geklickt', 'kontaktseite_gesehen', 'kontaktseite_angefangen', 'schritt_1'];
const EREIGNISSE = ['kontakt_variante', PORTAL_EREIGNIS, 'feld_gewaehlt', 'patient_form_step', 'patient_data_saved'];

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Serverschlüssel fehlt' }, { status: 500 });
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (ziel, wahl) => fetch(ziel, { ...wahl, cache: 'no-store' }) }, // Next würde sonst alte Zahlen zeigen
  });

  const zaehler = (von: string, bis: string, ereignisse: string[], varianten: string[]) => alle<ZaehlerZeile>((a, b) => db.from('wizard_zaehler')
    .select('tag, stunde, ereignis, variante, quelle, anzahl').gte('tag', von).lte('tag', bis).in('ereignis', ereignisse).in('variante', varianten)
    .order('tag').order('stunde').order('ereignis').order('variante').order('quelle').range(a, b));
  /** Kunden aus dem Zeitraum und ihre Ereignisse; alle Tests zählen nur neue Kunden, ältere braucht es deshalb nicht. */
  const kunden = async (von: string, vor: string | null, arten: string[]) => {
    const leads = await alle<ALead>((a, b) => {
      const q = db.from('leads').select('id, source, status, ist_test, email, vorname, nachname, created_at, utm_source, gclid, gbraid, wbraid').gte('created_at', von);
      return (vor ? q.lt('created_at', vor) : q).order('id').range(a, b);
    });
    const packen = Array.from({ length: Math.ceil(leads.length / 100) }, (_, i) => leads.slice(i * 100, i * 100 + 100).map((l) => l.id));
    const ereignisse = await Promise.all(packen.map((ids) => alle<AEreignis>((a, b) => db.from('lead_events')
      .select('lead_id, event_type, created_at, metadata').in('lead_id', ids).in('event_type', arten).order('id').range(a, b))));
    return { leads, ereignisse: ereignisse.flat() };
  };

  try {
    const jetzt = new Date();
    const heute = berlinTag(jetzt);
    const start = Object.values(AB_TESTS).map((t) => t.seit.slice(0, 10)).sort()[0];
    const [z, k, zSept, kSept] = await Promise.all([
      zaehler(start, heute, RECHNER, ['t1_alt', 't1_neu', 't2_alt', 't2_neu']),
      kunden(`${start}T00:00:00+01:00`, null, EREIGNISSE),
      zaehler(SEPTEMBER.von, SEPTEMBER.bis, ['schritt_1'], ['alt', 'stufen']),
      kunden(`${SEPTEMBER.von}T00:00:00+02:00`, `${SEPTEMBER.bis}T23:59:59+02:00`, ['kontakt_variante', 'patient_data_saved']),
    ]);
    const tests = Object.fromEntries((Object.keys(PLAN) as Seite[]).map((seite) => {
      const { stufen, ...plan } = PLAN[seite];
      const stand = AB_TESTS[TEST_DER_SEITE[seite]];
      const tage = jeTag(striche(seite, z, k.leads, k.ereignisse), plan.werte.length, stand.seit.slice(0, 10), heute);
      return [seite, { ...plan, phase: stand.phase, ...verlauf(PLAN[seite], tage, heute), messlatte: { ...MESSLATTE[seite], jetzt: jetztWert(seite, z, k.leads, k.ereignisse, jetzt) }, naechste: NAECHSTE[seite], ohneTest: OHNE_TEST_GEAENDERT[seite],
        frueher: FRUEHER[seite].map((f) => ({ ...f, tage: f.schluessel === 'stufen' ? septemberTest(zSept, kSept.leads, kSept.ereignisse) : null })) }];
    }));
    return NextResponse.json({ stand: jetzt.toISOString(), heute, tests }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
