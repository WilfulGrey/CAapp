import { NextRequest, NextResponse } from 'next/server';
import { bestaetige } from '@/lib/ab-ausgleich';
import { pruefeZaehler } from '@/lib/zaehler';

// Anonyme Wizard-Zähler (Registry #63): nimmt {ereignis, variante, quelle}
// entgegen und erhöht per RPC einen Zähler je Tag/Stunde/Ereignis/Variante/
// Quelle (google | chatgpt | sonst, seit 11.09.2026 — Registry #64). Es wird
// NICHTS über den Absender gespeichert oder geloggt — keine IP, kein
// User-Agent, kein Cookie. Der Body wird nur gegen die Allowlist geprüft.
// Antwort immer 204, auch bei Fehlern: der Rechner darf davon nie abhängen.

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const z = pruefeZaehler(body);
    if (!z) return new NextResponse(null, { status: 204 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return new NextResponse(null, { status: 204 });
    const antwort = await fetch(`${url}/rest/v1/rpc/wizard_zaehler_erhoehen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ p_ereignis: z.ereignis, p_variante: z.variante, p_quelle: z.quelle }),
      signal: AbortSignal.timeout(4000),
    }).catch(() => null);
    // A/B-Tests (Registry #232): Nur was in der Strichliste steht, zählt für die Aufteilung 50:50.
    bestaetige(z.ereignis, z.variante, antwort?.ok === true);
  } catch {
    // bewusst still
  }
  return new NextResponse(null, { status: 204 });
}
