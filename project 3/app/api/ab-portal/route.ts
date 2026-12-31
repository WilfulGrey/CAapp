import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { abFuerKunde, PORTAL_EREIGNIS, type AbDatenbank } from '@/lib/ab-portal';
import type { Haelfte } from '@/lib/ab-tests';

// A/B-Test im Kundenportal (Registry #232): Das Portal fragt mit dem Token des Kunden, welche Fassung er sieht.
// Bei jedem Fehler gilt die alte Fassung, das Portal wartet höchstens kurz (src/lib/abTest.ts). Keine Mail, kein Status.
export const dynamic = 'force-dynamic';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const ALT = { los: null, zeigt: 'alt' as const };

function datenbank(): AbDatenbank {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    // Das Portal wartet 2,5 Sekunden; eine hängende Datenbank darf hier keine offenen Anfragen sammeln.
    global: { fetch: (ziel, wahl) => fetch(ziel, { ...wahl, cache: 'no-store', signal: AbortSignal.timeout(2000) }) },
  });
  const pruefe = <T,>({ data, error }: { data: T; error: { message: string } | null }): T => {
    if (error) throw new Error(error.message);
    return data;
  };
  return {
    lead: async (token) => pruefe(await supabase.from('leads')
      .select('id, created_at, token_expires_at, patient_form_at, ist_test, source, status, email, vorname, nachname').eq('token', token).maybeSingle()),
    haelfte: async (leadId, seit) => {
      const zeilen = pruefe(await supabase.from('lead_events').select('metadata').eq('lead_id', leadId).eq('event_type', PORTAL_EREIGNIS)
        .gte('created_at', seit).order('created_at', { ascending: true }).order('id', { ascending: true }).limit(1));
      const wert = zeilen?.[0]?.metadata?.haelfte;
      return wert === 'alt' || wert === 'neu' ? wert : null;
    },
    anzahl: async (haelfte: Haelfte, seit) => {
      const { count, error } = await supabase.from('lead_events').select('id', { count: 'exact', head: true })
        .eq('event_type', PORTAL_EREIGNIS).eq('metadata->>haelfte', haelfte).gte('created_at', seit);
      if (error || count === null) throw new Error(error?.message ?? 'Anzahl fehlt');
      return count;
    },
    schreibe: async (leadId, haelfte) => {
      pruefe(await supabase.from('lead_events').insert({
        lead_id: leadId, event_type: PORTAL_EREIGNIS, metadata: { source: 'caapp', test: 't3', haelfte },
      }));
    },
  };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();
    if (typeof token !== 'string' || !token || token.length > 200) return NextResponse.json(ALT, { headers: corsHeaders });
    return NextResponse.json(await abFuerKunde(token, datenbank()), { headers: corsHeaders });
  } catch (e) {
    console.error('ab-portal:', e instanceof Error ? e.message : String(e));
    return NextResponse.json(ALT, { headers: corsHeaders });
  }
}
