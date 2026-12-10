import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendEmail } from '@/lib/email';
import {
  anlassAus,
  ausloeserAus,
  herkunftAus,
  istOffen,
  knopfAus,
  PREIS_ANLAESSE,
  quelleAus,
  teamMail,
  WANN,
  wannAus,
  wiedervorlageTermin,
  type TeamInfo,
} from '@/lib/rueckmeldung';

// Rückmeldung aus der Nachfrage-Mail (nachfass_2) und der Abschluss-Mail (nachfass_3);
// bis Registry #198 standen die drei Knöpfe in der Abschiedsmail (Registry #72). Fünf Aktionen:
//   pausieren — Kunde wählt „in 2 Wochen / 1 Monat / 3 Monaten": alle geplanten
//               Mails canceln, eine persönliche Nachfrage („wiedervorlage") zum
//               Termin einplanen, Status bleibt offen. Den Rest der Pause hält
//               send-scheduled-emails (Ereignis kunde_pausiert, bis).
//   stoppen   — wie der Admin-Knopf „Nicht interessiert": Status
//               nicht_interessiert + alle geplanten Mails canceln. Damit lässt
//               auch detect-caregiver-events den Lead aus (keine Bewerbungsmails).
//   rueckruf  — Team-Mail „Rückruf erbeten". Die Mail ist der verlässliche Teil:
//               schlägt sie fehl, sagt die Seite dem Kunden die Wahrheit.
//   grund     — Preis-Einwand („zu teuer" / „anderer Anbieter"): Ereignis +
//               Team-Mail, damit jemand anruft, solange noch nicht unterschrieben ist.
//   interesse — Registry #198: „Ja, ich habe noch Interesse" (Nachfrage) oder „Anfrage
//               wieder öffnen" (Abschluss-Mail). Ereignis kunde_interesse_mail, die noch
//               geplante Abschluss-Mail entfällt, das Team bekommt Bescheid. Der Status
//               bleibt, wie er ist: Die Anfrage ist nach der Abschluss-Mail weiter offen.
// Wer antwortet, bekommt die Abschluss-Mail („ich schließe Ihre Anfrage ab") nicht mehr:
// pausieren und stoppen canceln alles Geplante, interesse und rueckruf canceln nachfass_3.
// Gebuchte Kunden bleiben unangetastet (istOffen), das Team bekommt dann nur die Info.
// Alles nur per POST aus einem Klick auf der Seite, nie beim blossen Aufruf:
// Mail-Scanner (Outlook Safe Links, Gmail) öffnen Links von selbst. „interesse" meldet die
// Seite, wenn ein Mensch „Pflegekräfte ansehen" tippt oder die Seite wieder verlässt (Regeln
// und Abwägung für Geräte mit Touch: app/rueckmeldung/page.tsx; das Ereignis trägt `ausloeser`).
// Sicherheitsnetz: send-scheduled-emails prüft vor der Abschluss-Mail selbst, ob der Kunde
// geantwortet hat (stopRegeln.ts `abschlussStopp`), falls der Cancel hier einmal scheitert.

const TEAM_EMPFAENGER = 'info@primundus.de';
const SITE_BASIS = (process.env.NEXT_PUBLIC_SITE_URL || 'https://kostenrechner.primundus.de').replace(/\/$/, '');
const TAG_MS = 24 * 60 * 60 * 1000;

function getSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error('Missing Supabase configuration');
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

type Supa = ReturnType<typeof getSupabaseClient>;

async function letztesEreignis(supabase: Supa, leadId: string, typ: string) {
  const { data } = await supabase
    .from('lead_events')
    .select('created_at, metadata')
    .eq('lead_id', leadId)
    .eq('event_type', typ)
    .order('created_at', { ascending: false })
    .limit(1);
  return data?.[0] ?? null;
}

async function allesGeplanteCanceln(supabase: Supa, leadId: string): Promise<number> {
  const { data, error } = await supabase
    .from('scheduled_emails')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('lead_id', leadId)
    .eq('status', 'pending')
    .select('id');
  if (error) throw new Error(`Mails canceln: ${error.message}`);
  return data?.length ?? 0;
}

/** Die Abschluss-Mail (nachfass_3) entfällt, wenn der Kunde auf die Nachfrage reagiert hat. */
async function abschlussMailCanceln(supabase: Supa, leadId: string): Promise<number> {
  const { data, error } = await supabase
    .from('scheduled_emails')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('lead_id', leadId)
    .eq('email_type', 'nachfass_3')
    .eq('status', 'pending')
    .select('id');
  if (error) {
    console.error(`[rueckmeldung] Abschluss-Mail canceln fehlgeschlagen (lead=${leadId}): ${error.message}`);
    return 0;
  }
  const n = data?.length ?? 0;
  if (n > 0) {
    await supabase.from('lead_events').insert({ lead_id: leadId, event_type: 'email_nachfass_3_cancelled', metadata: { reason: 'kunde_hat_geantwortet' } });
  }
  return n;
}

async function handlePost(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 });
  }
  const token = typeof body.token === 'string' ? body.token : '';
  const aktion = body.aktion;
  if (token.length < 8) return NextResponse.json({ error: 'Token fehlt' }, { status: 400 });
  if (aktion !== 'pausieren' && aktion !== 'stoppen' && aktion !== 'rueckruf' && aktion !== 'grund' && aktion !== 'interesse') {
    return NextResponse.json({ error: 'Unbekannte Aktion' }, { status: 400 });
  }
  const knopf = knopfAus(body.knopf);
  const herkunft = herkunftAus(body.herkunft);
  const quelle = quelleAus(herkunft);
  const ausloeser = ausloeserAus(body.ausloeser);
  const anlass = anlassAus(body.anlass);
  const wann = wannAus(body.wann);
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1000) : '';
  if (aktion === 'pausieren' && !wann) return NextResponse.json({ error: 'Termin fehlt' }, { status: 400 });
  // „interesse" gibt es nur hinter dem Knopf „Ja" bzw. „Anfrage wieder öffnen".
  if (aktion === 'interesse' && knopf !== 'interesse') return NextResponse.json({ error: 'Knopf passt nicht' }, { status: 400 });
  if (aktion === 'grund' && !(anlass && PREIS_ANLAESSE.has(anlass))) {
    return NextResponse.json({ error: 'Grund fehlt' }, { status: 400 });
  }

  try {
    const supabase = getSupabaseClient();
    // Ohne Ablauf-Check wie beim Abmelden: der Wunsch gilt auch mit altem Link.
    const { data: lead } = await supabase
      .from('leads')
      .select('id, status, vorname, nachname, email, telefon, source')
      .eq('token', token)
      .maybeSingle();
    // Unbekannter Token: trotzdem ok, kein Hinweis, ob es den Token gibt.
    if (!lead) return NextResponse.json({ ok: true });

    const statusVorher = String(lead.status ?? '');
    const offen = istOffen(statusVorher);
    const info: TeamInfo = {
      aktion,
      kunde: String([lead.vorname, lead.nachname].filter(Boolean).join(' ') || lead.email || lead.id),
      email: String(lead.email ?? ''),
      telefon: String(lead.telefon ?? ''),
      quelle: String(lead.source ?? ''),
      adminUrl: `${SITE_BASIS}/admin/leads/${lead.id}`,
      knopf,
      herkunft,
      anlass,
      text,
      wann,
      statusVorher,
      offen,
    };
    const teamSenden = async () => {
      const r = await sendEmail(TEAM_EMPFAENGER, teamMail(info), undefined, { skipBcc: true });
      if (!r.success) console.error(`[rueckmeldung] Team-Mail ${aktion} fehlgeschlagen (lead=${lead.id}):`, r.error);
      return r.success;
    };
    const jetzt = new Date();

    if (aktion === 'interesse') {
      // Vor der 24-h-Sperre und bei jedem Aufruf: Wer „Ja" sagt, bekommt die Abschluss-Mail nicht.
      // Der Cancel ist idempotent; scheiterte er beim ersten Mal, holt ihn der nächste Besuch nach.
      const gestoppt = await abschlussMailCanceln(supabase, lead.id);
      const letzter = await letztesEreignis(supabase, lead.id, 'kunde_interesse_mail');
      const frisch = !!letzter && jetzt.getTime() - new Date(letzter.created_at).getTime() < TAG_MS;
      const vorher = ((frisch ? letzter?.metadata : null) ?? {}) as { team_mail?: boolean; mails_gestoppt?: number; status?: string };
      // Gebuchte Kunden (alter Link im Postfach): nur das Ereignis, keine Team-Mail.
      const mailFaellig = offen || statusVorher === 'nicht_interessiert';
      // Erneuter Besuch der Seite binnen 24 h: schon gemeldet. Zwei Ausnahmen: Der Status hat sich
      // seitdem geändert (der Kunde hat sich zwischendurch abgemeldet und sagt jetzt wieder Ja),
      // oder die Team-Mail ging beim letzten Mal nicht raus (`team_mail: false`).
      const gleicherStand = vorher.status === undefined || vorher.status === statusVorher;
      if (frisch && gleicherStand && !(mailFaellig && vorher.team_mail === false)) return NextResponse.json({ ok: true });
      info.mailsGestoppt = gestoppt || Number(vorher.mails_gestoppt) || 0;
      // Erst das Ereignis, dann die Team-Mail: So sieht das Netz in send-scheduled-emails
      // (`abschlussStopp`) die Antwort sofort, auch wenn die Abschluss-Mail gerade in Arbeit ist, und
      // ein zweiter Aufruf im selben Moment löst keine zweite Team-Mail aus. Geht die Mail nicht
      // raus, trägt das Ereignis danach `team_mail: false`. Nachgeholt wird sie erst, wenn der Kunde
      // die Seite noch einmal öffnet; von selbst sendet sie niemand nach.
      const metadata = {
        knopf,
        quelle,
        status: statusVorher,
        mails_gestoppt: info.mailsGestoppt,
        ...(ausloeser ? { ausloeser } : {}),
      };
      const { data: ereignis, error: ereignisFehler } = await supabase
        .from('lead_events')
        .insert({ lead_id: lead.id, event_type: 'kunde_interesse_mail', metadata })
        .select('id')
        .single();
      if (ereignisFehler) console.error(`[rueckmeldung] Ereignis kunde_interesse_mail nicht gespeichert (lead=${lead.id}): ${ereignisFehler.message}`);
      if (mailFaellig && !(await teamSenden()) && ereignis?.id) {
        const { error: nachtragFehler } = await supabase
          .from('lead_events')
          .update({ metadata: { ...metadata, team_mail: false } })
          .eq('id', ereignis.id);
        if (nachtragFehler) console.error(`[rueckmeldung] team_mail:false nicht nachgetragen (lead=${lead.id}): ${nachtragFehler.message}`);
      }
      return NextResponse.json({ ok: true });
    }

    if (aktion === 'rueckruf') {
      // Wer einen Rückruf möchte, bekommt die Abschluss-Mail nicht mehr (auch beim zweiten Klick).
      await abschlussMailCanceln(supabase, lead.id);
      const letzter = await letztesEreignis(supabase, lead.id, 'rueckruf_erbeten_mail');
      if (letzter && jetzt.getTime() - new Date(letzter.created_at).getTime() < TAG_MS) return NextResponse.json({ ok: true });
      if (!(await teamSenden())) return NextResponse.json({ error: 'Mail fehlgeschlagen' }, { status: 502 });
      await supabase.from('lead_events').insert({ lead_id: lead.id, event_type: 'rueckruf_erbeten_mail', metadata: { knopf, quelle } });
      return NextResponse.json({ ok: true });
    }

    if (aktion === 'grund') {
      const letzter = await letztesEreignis(supabase, lead.id, 'kunde_rueckmeldung');
      const gleich = letzter && (letzter.metadata as { anlass?: string } | null)?.anlass === anlass;
      if (!(gleich && jetzt.getTime() - new Date(letzter.created_at).getTime() < TAG_MS)) {
        await supabase.from('lead_events').insert({ lead_id: lead.id, event_type: 'kunde_rueckmeldung', metadata: { knopf, anlass, quelle } });
        await teamSenden();
      }
      return NextResponse.json({ ok: true });
    }

    if (aktion === 'pausieren' && wann) {
      const termin = wiedervorlageTermin(jetzt, wann);
      info.datumText = termin.text;
      // Doppelklick: dieselbe Pause binnen einer Minute nicht zweimal anlegen.
      const letzte = await letztesEreignis(supabase, lead.id, 'kunde_pausiert');
      if (letzte && jetzt.getTime() - new Date(letzte.created_at).getTime() < 60_000) {
        const m = (letzte.metadata ?? {}) as { datumText?: string };
        return NextResponse.json({ ok: true, datumText: m.datumText ?? termin.text });
      }
      if (!offen) {
        await supabase.from('lead_events').insert({ lead_id: lead.id, event_type: 'kunde_pausiert', metadata: { wann, knopf, anlass, quelle, status_vorher: statusVorher, eingeplant: false } });
        await teamSenden();
        return NextResponse.json({ ok: true });
      }
      info.mailsGestoppt = await allesGeplanteCanceln(supabase, lead.id);
      const { error: planFehler } = await supabase.from('scheduled_emails').insert({
        lead_id: lead.id,
        email_type: 'wiedervorlage',
        recipient_email: lead.email,
        scheduled_for: termin.iso,
        status: 'pending',
        metadata: { wann, knopf, anlass, seit: WANN[wann].seit },
      });
      if (planFehler) throw new Error(`Wiedervorlage einplanen: ${planFehler.message}`);
      await supabase.from('lead_events').insert({
        lead_id: lead.id,
        event_type: 'kunde_pausiert',
        metadata: { bis: termin.iso, datum: termin.datum, datumText: termin.text, wann, knopf, anlass, quelle, text: text || undefined, mails_gestoppt: info.mailsGestoppt, eingeplant: true },
      });
      await teamSenden();
      return NextResponse.json({ ok: true, datumText: termin.text });
    }

    // stoppen — idempotent: zweiter Klick ändert nichts und schickt keine zweite Team-Mail.
    // Ausnahme (Registry #170): hat der Kunde danach sein Profil selbst ausgefüllt
    // (kunde_wieder_aktiv), ist er wieder offen — dann gilt das Abmelden neu.
    const abgemeldet = await letztesEreignis(supabase, lead.id, 'kunde_kein_interesse');
    const wiederAktiv = abgemeldet ? await letztesEreignis(supabase, lead.id, 'kunde_wieder_aktiv') : null;
    if (abgemeldet && !(wiederAktiv && new Date(wiederAktiv.created_at) > new Date(abgemeldet.created_at))) {
      return NextResponse.json({ ok: true });
    }
    if (offen) {
      const { error: statusFehler } = await supabase.from('leads').update({ status: 'nicht_interessiert' }).eq('id', lead.id);
      if (statusFehler) throw new Error(`Status-Update: ${statusFehler.message}`);
      info.mailsGestoppt = await allesGeplanteCanceln(supabase, lead.id);
    }
    await supabase.from('lead_events').insert({
      lead_id: lead.id,
      event_type: 'kunde_kein_interesse',
      metadata: { knopf, anlass, text: text || undefined, quelle, status_vorher: statusVorher, status_gesetzt: offen, mails_gestoppt: info.mailsGestoppt ?? 0 },
    });
    await teamSenden();
    console.log(`[rueckmeldung] stoppen lead=${lead.id} anlass=${anlass ?? '-'} status_gesetzt=${offen}`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[rueckmeldung] Fehler:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: 'Fehler' }, { status: 500 });
  }
}

// ─── Telemetria RAM (diagnoza OOM — plan 2026-08-09; format: [req] …) ───
import { withMem } from '@/lib/memlog';
export const POST = withMem('rueckmeldung POST', handlePost);
