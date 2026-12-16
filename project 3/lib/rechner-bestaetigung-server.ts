/* Registry #207, Server-Teil: Code anlegen, prüfen, Grenzen. Die Datenbank und der Mailversand kommen von
   außen (`deps`), damit die Regeln ohne Route und ohne Netz testbar sind.

   Grundsatz: Jede Prüfung, die nicht gelesen werden kann, endet in `fehler` — nie in „dann eben senden“. */
import { createHash, randomInt } from 'crypto';
import {
  CODE_LAENGE, CODE_MINUTEN, CODES_JE_STUNDE, CODES_JE_TAG, NEUER_CODE_NACH_SEKUNDEN, MAIL_EINWILLIGUNG,
  codeSauber, type BestaetigungStatus,
} from './rechner-bestaetigung';
import { mailAbmeldungAufheben, type EreignisDb } from './wieder-oeffnen';

/** Die Stati, bei denen `findOrCreateLead` (Ziel `angebot_requested`) den bestehenden Lead samt
 *  Portal-Schlüssel unverändert zurückgibt. */
const MIT_PORTAL = new Set(['angebot_requested', 'folge_einsatz']);
export const hatPortal = (status: unknown): boolean => typeof status === 'string' && MIT_PORTAL.has(status);
/** Die Stati, bei denen `findOrCreateLead` den jüngsten Lead überhaupt weiterverwendet (statt neu anzulegen). */
const WEITERVERWENDET = new Set(['info_requested', 'manuell_pruefen', 'angebot_requested', 'folge_einsatz']);
export const wirdWeiterverwendet = (status: unknown): boolean => typeof status === 'string' && WEITERVERWENDET.has(status);

export interface BestaetigungLead { id: string; email: string; vermittler?: string | null }
export interface BestaetigungDeps {
  /** Supabase-Client mit Service-Key (nur die hier genutzten Aufrufe). */
  db: EreignisDb & { rpc(fn: string, args: Record<string, unknown>): any };
  /** Verschickt Link + Code an die Adresse des Leads; `false` = nicht verschickt. `einwilligung` = der Kunde
   *  war abgemeldet und hat dem Versand gerade zugestimmt (die Mail sagt dann, was Code und Link bestätigen). */
  sendeMail(code: string, info: { einwilligung: boolean }): Promise<boolean>;
  jetzt?: () => Date;
  neuerCode?: () => string;
}
export type BestaetigungErgebnis = { ok: true } | { ok: false; status: BestaetigungStatus };

export const codeHash = (leadId: string, code: string): string =>
  createHash('sha256').update(`${leadId}:${code}`).digest('hex');
const wuerfeln = (): string => String(randomInt(0, 10 ** CODE_LAENGE)).padStart(CODE_LAENGE, '0');
const nein = (status: BestaetigungStatus): BestaetigungErgebnis => ({ ok: false, status });

/** Mit Code: prüfen. Ohne Code: Mail mit Link + Code schicken (oder sagen, warum nicht). */
export async function bestaetigungPruefen(
  deps: BestaetigungDeps,
  lead: BestaetigungLead,
  /** `anfrage` = die Anfrage, die auf die Bestätigung wartet; der Link aus der Mail schickt sie später ab. */
  eingabe: { code?: unknown; mailsErlauben?: boolean; anfrage?: unknown },
): Promise<BestaetigungErgebnis> {
  const { db } = deps;
  const jetzt = (deps.jetzt ?? (() => new Date()))();
  // Vermittler-Lead: der Portal-Link geht nie an den Partner, also gibt es auch keinen Code.
  if (lead.vermittler) return nein('nicht_moeglich');

  const code = codeSauber(eingabe.code);
  // Etwas eingegeben, aber keine vier Ziffern: das ist ein falscher Code, keine Bitte um einen neuen
  // (ein neuer Code würde den richtigen aus der Mail entwerten).
  const eingegeben = eingabe.code !== undefined && eingabe.code !== null && eingabe.code !== '';
  if (!code && eingegeben) return nein('code_falsch');

  if (code) {
    const { data, error } = await db.rpc('lead_code_pruefen', { p_lead_id: lead.id, p_hash: codeHash(lead.id, code) });
    if (error) {
      console.error('[bestaetigung] Code-Prüfung fehlgeschlagen:', error.message);
      return nein('fehler');
    }
    if (data !== 'ok') return nein(data === 'falsch' ? 'code_falsch' : data === 'gesperrt' ? 'gesperrt' : 'code_abgelaufen');
    // Der Code kam nur per Mail: Wer ihn kennt, liest das Postfach. Ob eine Abmeldung damit endet,
    // entscheidet mailAbmeldungAufheben (nur nach dem „Ja“ des Kunden, nur ältere Abmeldungen).
    await mailAbmeldungAufheben(db, lead.id, 'code', jetzt);
    await db.from('lead_events').insert({ lead_id: lead.id, event_type: 'rechner_bestaetigung_ok', metadata: { weg: 'code' } });
    return { ok: true };
  }

  const { data: abmeldungen, error: abmeldeFehler } = await db.from('lead_events').select('id')
    .eq('lead_id', lead.id).eq('event_type', 'email_unsubscribed').limit(1);
  if (abmeldeFehler || !Array.isArray(abmeldungen)) {
    console.error('[bestaetigung] Abmeldung nicht lesbar:', abmeldeFehler?.message);
    return nein('fehler');
  }
  const warAbgemeldet = abmeldungen.length > 0;
  if (warAbgemeldet && eingabe.mailsErlauben !== true) return nein('einwilligung_noetig');

  // Grenzen: 5 Mails je Stunde, 10 je Tag (zählt die verschickten Mails). ponytail: je Lead, nicht je IP —
  // bei echtem Missbrauch eine Sperre je Absender davor.
  const tag = jetzt.getTime() - 24 * 60 * 60 * 1000;
  const { data: gesendet, error: zaehlFehler } = await db.from('lead_events').select('created_at')
    .eq('lead_id', lead.id).eq('event_type', 'rechner_bestaetigung_gesendet')
    .gte('created_at', new Date(tag).toISOString()).limit(CODES_JE_TAG);
  if (zaehlFehler || !Array.isArray(gesendet)) {
    console.error('[bestaetigung] Zähler nicht lesbar:', zaehlFehler?.message);
    return nein('fehler');
  }
  const stunde = jetzt.getTime() - 60 * 60 * 1000;
  const inDerStunde = gesendet.filter((e) => new Date(e.created_at).getTime() >= stunde).length;
  if (gesendet.length >= CODES_JE_TAG || inDerStunde >= CODES_JE_STUNDE) return nein('zu_viele');

  // Anlegen, 60-Sekunden-Sperre und die wartende Anfrage in EINEM Statement (lead_code_anlegen): Von zwei
  // gleichzeitigen Anfragen bekommt nur eine `true` — nur die verschickt eine Mail, und keine Mail geht raus,
  // ohne dass die Anfrage gespeichert ist. Bei `false` (Sperre) bleibt der Code, die Anfrage wird die neueste.
  const neu = (deps.neuerCode ?? wuerfeln)();
  const hash = codeHash(lead.id, neu);
  const { data: angelegt, error: anlegeFehler } = await db.rpc('lead_code_anlegen', {
    p_lead_id: lead.id,
    p_hash: hash,
    p_gueltig_sek: CODE_MINUTEN * 60,
    p_sperre_sek: NEUER_CODE_NACH_SEKUNDEN,
    p_anfrage: eingabe.anfrage ?? null,
  });
  if (anlegeFehler) {
    console.error('[bestaetigung] Code nicht gespeichert:', anlegeFehler.message);
    return nein('fehler');
  }
  if (angelegt !== true) return nein('warten');

  let verschickt = false;
  try {
    verschickt = await deps.sendeMail(neu, { einwilligung: warAbgemeldet });
  } catch (e) {
    console.error('[bestaetigung] Mail-Versand wirft:', e instanceof Error ? e.message : String(e));
  }
  if (!verschickt) {
    // Ohne Mail ist der Code wertlos — weg damit, sonst sperrt er eine Minute lang den nächsten Versuch.
    // Nur der EIGENE Code: Dauerte der Versand länger als die Sperre, liegt dort schon ein neuerer.
    await db.from('lead_bestaetigungscodes').delete().eq('lead_id', lead.id).eq('code_hash', hash);
    return nein('mail_fehler');
  }
  const { error: ereignisFehler } = await db.from('lead_events').insert({
    lead_id: lead.id,
    event_type: 'rechner_bestaetigung_gesendet',
    metadata: warAbgemeldet
      ? { einwilligung: { ...MAIL_EINWILLIGUNG, at: jetzt.toISOString(), quelle: 'kostenrechner', bestaetigt: false } }
      : {},
  });
  // Ohne dieses Ereignis zählt die Mail nicht mit und eine Einwilligung wäre nicht belegt — laut melden.
  if (ereignisFehler) console.error('[bestaetigung] Ereignis nicht gespeichert:', ereignisFehler.message);
  return nein('gesendet');
}
