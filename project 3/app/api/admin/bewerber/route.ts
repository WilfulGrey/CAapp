import { NextRequest, NextResponse } from 'next/server';
import { BEWERBER_SPALTEN, bewerberGruppen, MAX_BEWERBER, type BewerberDbZeile } from '@/lib/bewerber-admin';
import { fehlerText, supabaseDienst } from '@/lib/bewertungen-server';

/**
 * Admin → Bewerber (Martin, 29.12.2026): alle Stellenbewerbungen aus den Facebook-Formularen, je Stelle getrennt.
 * Nur lesen. Schutz wie die übrigen Admin-Routen: middleware.ts und zusätzlich hier das admin_auth-Cookie.
 * Service-Key, weil die Tabelle RLS ohne Policy hat.
 */
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const passwort = process.env.ADMIN_PASSWORD;
  if (!passwort || request.cookies.get('admin_auth')?.value !== passwort) return NextResponse.json({ fehler: 'Nicht angemeldet.' }, { status: 401 });
  try {
    const { data, error } = await supabaseDienst()
      .from('bewerbungen')
      .select(BEWERBER_SPALTEN)
      .order('eingang_at', { ascending: false })
      .limit(MAX_BEWERBER);
    if (error) throw new Error(error.message);
    const zeilen = (data ?? []) as unknown as BewerberDbZeile[];
    return NextResponse.json({ gruppen: bewerberGruppen(zeilen), grenze: zeilen.length >= MAX_BEWERBER ? MAX_BEWERBER : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[admin/bewerber]', fehlerText(e));
    return NextResponse.json({ fehler: `Bewerber konnten nicht geladen werden: ${fehlerText(e)}` }, { status: 500 });
  }
}
