import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendEmail, getTokenRegenerationEmailTemplate } from '@/lib/email';
import { holeBewertungsStand } from '@/lib/bewertungen-stand';
import { testphaseUmleitung } from '@/lib/portal-schutz';
import { generateToken, getTokenExpiry } from '@/lib/calculation';

// Token regeneration endpoint. Two distinct entry paths:
//
// 1. Portal path (`{ token, source: 'portal' }`) — the customer hits the
//    portal with an expired magic-link, clicks "Neuen Link per E-Mail erhalten". The
//    OLD token in the body is proof of identity (they had the link from
//    their email originally). Random URLs return 404 — we don't regen
//    on guesses.
//
// 2. Admin path (`{ lead_id, source: 'admin-silent' | 'admin-with-email' }`)
//    — admin in the kostenrechner panel clicks a button on the lead
//    detail page. `admin-silent` rotates the token without sending mail
//    (admin will hand off the URL via own channel). `admin-with-email`
//    rotates AND sends the same magic-link email the portal path uses.
//
// Zastąpiony token (Registry #206): token, który KIEDYŚ należał do leada
// (tabela lead_alte_tokens, wypełnia ją wyzwalacz na leads), też jest dowodem
// tożsamości na ścieżce portalu. Klient dostaje mailem aktualny link; rotacja
// tylko wtedy, gdy aktualny token też już wygasł. Stary token nigdy nie
// otwiera portalu.
//
// Dedupe: within 60 seconds of a previous token_regenerated lead_event
// row, we re-use the just-rotated token + skip the email. Three rapid
// portal clicks ⇒ one email + one rotation. Admin can still force a
// fresh rotation by waiting out the window.

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const CLOSED_STATUSES = [
  'vertrag_abgeschlossen',
  'betreuung_beauftragt',
  'nicht_interessiert',
] as const;

const DEDUPE_WINDOW_MS = 60_000;

const ALLOWED_SOURCES = ['portal', 'admin-silent', 'admin-with-email'] as const;
type Source = (typeof ALLOWED_SOURCES)[number];

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

async function handlePost(request: NextRequest) {
  let body: { token?: unknown; lead_id?: unknown; source?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError(400, 'invalid_body');
  }

  const source = body.source as Source;
  if (!ALLOWED_SOURCES.includes(source)) {
    return jsonError(400, 'invalid_source');
  }

  const token = typeof body.token === 'string' && body.token.length > 0 ? body.token : null;
  const leadId = typeof body.lead_id === 'string' && body.lead_id.length > 0 ? body.lead_id : null;

  // Source-specific input validation
  if (source === 'portal') {
    // Portal MUST present the old token (identity proof). lead_id ignored
    // even if sent — never trust portal callers to address arbitrary leads.
    if (!token) return jsonError(400, 'token_required');
  } else {
    /* Admin-Pfade nur mit Admin-Cookie: diese Route liegt nicht unter
       /api/admin, die middleware schützt sie also nicht — vorher reichte eine
       Lead-UUID, um einen frischen Portal-Token zurückzubekommen. Aufrufer ist
       nur die Admin-Detailseite (same-origin, das Cookie geht mit). */
    const pw = process.env.ADMIN_PASSWORD;
    if (!pw || request.cookies.get('admin_auth')?.value !== pw) return jsonError(401, 'unauthorized');
    // Admin paths use lead_id. Portal token there would be a misconfig.
    if (!leadId) return jsonError(400, 'lead_id_required');
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Lookup lead. NB: NOT filtering by token_expires_at — expired tokens are
  // exactly the case we want to handle here.
  const leadQuery = token
    ? supabase.from('leads').select('*').eq('token', token).maybeSingle()
    : supabase.from('leads').select('*').eq('id', leadId!).maybeSingle();
  const { data: gefunden, error: leadErr } = await leadQuery;

  if (leadErr) {
    console.error('lead lookup failed:', leadErr.message);
    return jsonError(500, 'lookup_failed');
  }
  let lead = gefunden;
  // Zastąpiony token: lead po starym tokenie (pełnym, a dla rotacji sprzed
  // #206 po 8-znakowym prefiksie). Błąd odczytu (np. brak tabeli przed
  // migracją) = jak dotąd unknown_token.
  let ueberAltenToken = false;
  if (!lead && token) {
    const { data: alt, error: altErr } = await supabase
      .from('lead_alte_tokens')
      .select('lead_id')
      .in('token', [token, token.slice(0, 8)])
      .limit(1)
      .maybeSingle();
    if (altErr) console.error('lead_alte_tokens lookup failed:', altErr.message);
    if (alt?.lead_id) {
      const { data: perAlt } = await supabase.from('leads').select('*').eq('id', alt.lead_id).maybeSingle();
      lead = perAlt;
      ueberAltenToken = Boolean(perAlt);
    }
  }
  if (!lead) {
    return jsonError(404, 'unknown_token');
  }
  if (CLOSED_STATUSES.includes(lead.status)) {
    return jsonError(403, 'lead_closed');
  }
  if (!lead.email) {
    // No mailbox to send to. Admin-silent path could still succeed — we
    // just rotate without mail attempt. Portal / admin-with-email fail.
    if (source !== 'admin-silent') {
      return jsonError(409, 'lead_has_no_email');
    }
  }

  // Dedupe: read most recent token_regenerated event for this lead within
  // the dedupe window. If hit, re-use existing rotation — don't double-mail.
  const since = new Date(Date.now() - DEDUPE_WINDOW_MS).toISOString();
  const { data: recent } = await supabase
    .from('lead_events')
    .select('id, created_at, metadata')
    .eq('lead_id', lead.id)
    .eq('event_type', 'token_regenerated')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1);

  if (recent && recent.length > 0) {
    // Already rotated very recently — return the current token. lead.token
    // reflects the rotation, so portalUrl can be built from it.
    return NextResponse.json(
      {
        masked_email: adresseFuer(source, lead.email),
        sent: false,
        deduped: true,
        new_token: source.startsWith('admin') ? lead.token : undefined,
      },
      { headers: corsHeaders },
    );
  }

  // Klient przyszedł ze starym tokenem, a aktualny jest jeszcze ważny: nie
  // rotujemy (nie zabijamy linku, który ktoś właśnie dostał) — mail niesie
  // aktualny token.
  const behalten = ueberAltenToken
    && typeof lead.token === 'string' && lead.token.length > 0
    && Boolean(lead.token_expires_at) && new Date(lead.token_expires_at) > new Date();

  // Generate + write the new token.
  const newToken: string = behalten ? lead.token : generateToken();
  const newExpiry = behalten ? new Date(lead.token_expires_at) : getTokenExpiry();

  if (!behalten) {
    const { error: updateErr } = await supabase
      .from('leads')
      .update({
        token: newToken,
        token_expires_at: newExpiry.toISOString(),
        token_used: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', lead.id);

    if (updateErr) {
      console.error('lead token update failed:', updateErr.message);
      return jsonError(500, 'rotation_failed');
    }
  }

  // Den Token-Spiegel auf dem Mamamia-Kunden nachziehen (Gotcha #10): das
  // MM-Team oeffnet das Kundenportal ueber diesen Token. Bisher wurde er nur
  // beim ersten Portalbesuch gespiegelt, also zeigte MM nach JEDER Rotation
  // auf einen toten Link. Die Agency-Credentials liegen ausschliesslich in den
  // Edge Functions, deshalb der Server-zu-Server-Aufruf (Muster wie der
  // sync-acceptance-Trigger in lead-event/route.ts).
  //
  // NUR wenn der Kunde in Mamamia schon existiert: onboard-to-mamamia LINKT
  // nicht, es ERZEUGT — ohne diesen Guard bekaeme jeder Lead, dessen Browser
  // nie im Portal war, hier einen Draft-Kunden.
  //
  // Fire-and-forget wie die Mail unten: der Kunde soll nach "Neuen Link
  // senden" nicht ~3 s auf die Panel-Kette (csrf → LoginAgency → Mutation)
  // warten. Ergebnis steht in den Render-Logs; der Push selbst wirft nie.
  if (lead.mamamia_customer_id && !behalten) {
    fetch(`${supabaseUrl}/functions/v1/onboard-to-mamamia`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${supabaseServiceKey}` },
      body: JSON.stringify({ token: newToken, mirror_token: true }),
    })
      .then((r) => console.log(`[mirror-token] lead=${lead.id} source=${source} http=${r.status}`))
      .catch((e) =>
        console.error(`[mirror-token] lead=${lead.id} failed:`, e instanceof Error ? e.message : String(e)),
      );
  }

  /* Vermittler-Lead: die Mail traegt den Magic-Link ins Kundenportal — mit
     Patientenbogen, Bewerbungen und Vertragsunterschrift des Endkunden.
     Der Partner darf ihn nicht bekommen. BEWUSST erst hier und nicht als
     frueher return: Rotation und Token-Spiegel nach mamamia (Registry #44)
     sollen weiterlaufen, damit das Team den Link im Panel behaelt. */
  const shouldSendEmail = source !== 'admin-silent'
    && !(lead as any).vermittler
    && Boolean(lead.email);
  if ((lead as any).vermittler) {
    console.log(`[regen-token] Vermittler-Lead ${lead.id} — Token rotiert, aber keine Mail an den Partner`);
  }
  const portalBase = PORTAL_BASIS;
  const portalUrl = `${portalBase.replace(/\/$/, '')}/?token=${encodeURIComponent(newToken)}`;

  // Audit row first so dedupe works even if the email errors mid-flight.
  const { error: eventErr } = await supabase.from('lead_events').insert({
    lead_id: lead.id,
    event_type: 'token_regenerated',
    metadata: {
      source,
      sent_email: shouldSendEmail,
      old_token_prefix: !behalten && typeof lead.token === 'string' ? lead.token.slice(0, 8) : null,
      new_token_expires_at: newExpiry.toISOString(),
      ...(ueberAltenToken ? { ueber_alten_token: true, rotiert: !behalten } : {}),
    },
  });
  if (eventErr) {
    console.error('lead_events insert failed:', eventErr.message);
    // Don't fail the request — rotation already happened. Logs only.
  }

  if (shouldSendEmail) {
    const leadWithNewToken = { ...lead, token: newToken };
    // Testphase: Portal-Leads ans Team (Umleitung nur beim Versand).
    const uml = testphaseUmleitung(lead, process.env.PORTAL_TESTPHASE, process.env.PORTAL_TESTPHASE_EMPFAENGER);
    // Bewertungsstand in der Kette: die Antwort wartet nicht auf primundus.de.
    holeBewertungsStand()
      .then((bewertung) => {
        const tpl = getTokenRegenerationEmailTemplate(leadWithNewToken, portalUrl, bewertung);
        return sendEmail(uml?.empfaenger ?? lead.email, uml ? { ...tpl, subject: uml.betreffPraefix + tpl.subject } : tpl, undefined,
          uml ? undefined : { cc: kundenEmpfaenger(lead).cc });
      })
      .catch(
        (e) => {
          console.error('token regen email failed:', e instanceof Error ? e.message : String(e));
        },
      );
  }

  return NextResponse.json(
    {
      masked_email: adresseFuer(source, lead.email),
      sent: shouldSendEmail,
      deduped: false,
      new_token: source.startsWith('admin') ? newToken : undefined,
    },
    { headers: corsHeaders },
  );
}

function jsonError(status: number, code: string) {
  return NextResponse.json({ error: code }, { status, headers: corsHeaders });
}

// Die (maskierte) Adresse nur für das Team (Admin-Wege). Auf dem Portal-Weg reicht ein alter Link für den Aufruf: wer ihn
// hat, soll keine Angaben über den Kunden bekommen (OpenAI-Prüfung 23.12.2026). Die Ablauf-Seite zeigt sie nicht mehr.
function adresseFuer(source: Source, email: string | null | undefined): string | undefined {
  return source.startsWith('admin') ? maskEmail(email) : undefined;
}

function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return `${local[0] ?? ''}*@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

// ─── Telemetria RAM (diagnoza OOM — plan 2026-08-09; format: [req] …) ───
import { withMem } from '@/lib/memlog';
import { PORTAL_BASIS } from '@/lib/portal-url';
import { kundenEmpfaenger } from '@/lib/empfaenger';
export const POST = withMem('lead-regenerate-token', handlePost);
