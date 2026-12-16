// @vitest-environment node
/**
 * Registry #207: erneute Rechner-Anfrage zu einer Adresse mit Kundenportal ⇒ erst das Postfach bestätigen
 * (Link ODER 4-stelliger Code aus derselben Mail). Geprüft werden die Regeln in
 * `project 3/lib/rechner-bestaetigung-server.ts` gegen eine Datenbank-Attrappe; `lead_code_pruefen` ist hier
 * nachgebaut wie in der Migration (die echte Funktion lief auf Staging in einer zurückgerollten Transaktion).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { bestaetigungPruefen, codeHash, hatPortal } from '../../project 3/lib/rechner-bestaetigung-server';
import { BESTAETIGUNG_TEXTE, codeSauber, MAIL_EINWILLIGUNG } from '../../project 3/lib/rechner-bestaetigung';
import { mailAbmeldungAufheben, wartendeAnfrageAbsenden } from '../../project 3/lib/wieder-oeffnen';

const LEAD = { id: '11111111-2222-3333-4444-555555555555', email: 'kunde@example.com', vermittler: null as string | null };

type Zeile = Record<string, any>;
let ereignisse: Zeile[];
let codes: Map<string, Zeile>;
let jetzt: Date;
let mails: string[];
let mailGeht: boolean;

/** Kleinste Attrappe für die genutzten Supabase-Aufrufe. */
function db() {
  const from = (tabelle: string) => {
    const filter: [string, string, unknown][] = [];
    let aktion: 'select' | 'update' | 'delete' = 'select';
    let patch: Zeile = {};
    const zeilen = () => (tabelle === 'lead_events' ? ereignisse : Array.from(codes.values()))
      .filter((z) => filter.every(([op, s, w]) => (op === 'eq' ? z[s] === w : op === 'notnull' ? z[s] != null : String(z[s]) >= String(w))));
    const lauf = () => {
      if (aktion === 'update') { zeilen().forEach((z) => Object.assign(z, patch)); return { data: null, error: null }; }
      if (aktion === 'delete') { const weg = zeilen(); weg.forEach((z) => codes.delete(z.lead_id)); return { data: weg.map((z) => ({ ...z })), error: null }; }
      return { data: zeilen().map((z) => ({ ...z })), error: null };
    };
    const k: Zeile = {};
    k.select = () => k;
    k.eq = (s: string, w: unknown) => { filter.push(['eq', s, w]); return k; };
    k.gte = (s: string, w: unknown) => { filter.push(['gte', s, w]); return k; };
    k.not = (s: string) => { filter.push(['notnull', s, null]); return k; };
    k.limit = () => k;
    k.order = () => k;
    k.update = (p: Zeile) => { aktion = 'update'; patch = p; return k; };
    k.delete = () => { aktion = 'delete'; return k; };
    k.insert = async (z: Zeile) => {
      if (tabelle === 'lead_bestaetigungscodes') {
        if (codes.has(z.lead_id)) return { error: { message: 'duplicate key' } }; // Primärschlüssel lead_id
        codes.set(z.lead_id, { ...z });
        return { error: null };
      }
      ereignisse.push({ id: `e${ereignisse.length + 1}`, created_at: jetzt.toISOString(), ...z });
      return { error: null };
    };
    k.upsert = async (z: Zeile) => { codes.set(z.lead_id, { ...z }); return { error: null }; };
    k.then = (ok: (v: unknown) => unknown) => Promise.resolve(lauf()).then(ok);
    return k;
  };
  const rpc = async (fn: string, a: { p_lead_id: string; p_hash: string; p_gueltig_sek: number; p_sperre_sek: number; p_anfrage?: unknown }) => {
    if (fn === 'lead_code_anlegen') {
      const alt = codes.get(a.p_lead_id);
      if (alt && new Date(alt.created_at).getTime() >= jetzt.getTime() - a.p_sperre_sek * 1000) {
        if (a.p_anfrage != null) alt.anfrage = a.p_anfrage; // Sperre: Code bleibt, Anfrage wird die neueste
        return { data: false, error: null };
      }
      codes.set(a.p_lead_id, {
        lead_id: a.p_lead_id, code_hash: a.p_hash, versuche: 0, created_at: jetzt.toISOString(),
        expires_at: new Date(jetzt.getTime() + a.p_gueltig_sek * 1000).toISOString(), anfrage: a.p_anfrage ?? null,
      });
      return { data: true, error: null };
    }
    const z = codes.get(a.p_lead_id);
    if (!z) return { data: 'kein_code', error: null };
    z.versuche += 1;
    if (new Date(z.expires_at) < jetzt) return { data: 'abgelaufen', error: null };
    if (z.versuche > 5) return { data: 'gesperrt', error: null };
    if (z.code_hash !== a.p_hash) return { data: 'falsch', error: null };
    codes.delete(a.p_lead_id);
    return { data: 'ok', error: null };
  };
  return { from, rpc };
}
const deps = (code = '4821') => ({
  db: db(),
  sendeMail: async (c: string) => { if (mailGeht) mails.push(c); return mailGeht; },
  jetzt: () => jetzt,
  neuerCode: () => code,
});
const spaeter = (sekunden: number) => { jetzt = new Date(jetzt.getTime() + sekunden * 1000); };
const typen = () => ereignisse.map((e) => e.event_type);

beforeEach(() => {
  ereignisse = [];
  codes = new Map();
  jetzt = new Date('2026-12-15T18:00:00Z');
  mails = [];
  mailGeht = true;
});

describe('erneute Anfrage: Mail mit Link + Code, dann Code', () => {
  it('ohne Code: Mail geht raus, in der Datenbank liegt nur der Hash', async () => {
    const r = await bestaetigungPruefen(deps(), LEAD, {});
    expect(r).toEqual({ ok: false, status: 'gesendet' });
    expect(mails).toEqual(['4821']);
    const zeile = codes.get(LEAD.id)!;
    expect(zeile.code_hash).toBe(codeHash(LEAD.id, '4821'));
    expect(JSON.stringify(zeile)).not.toContain('4821');
    expect(typen()).toEqual(['rechner_bestaetigung_gesendet']);
  });

  it('richtiger Code: weiter, Code ist verbraucht', async () => {
    await bestaetigungPruefen(deps(), LEAD, {});
    expect(await bestaetigungPruefen(deps(), LEAD, { code: '4821' })).toEqual({ ok: true });
    expect(codes.size).toBe(0);
    expect(typen()).toContain('rechner_bestaetigung_ok');
    // derselbe Code ein zweites Mal: nichts mehr da
    expect(await bestaetigungPruefen(deps(), LEAD, { code: '4821' })).toEqual({ ok: false, status: 'code_abgelaufen' });
  });

  it('falscher Code: Hinweis; nach fünf Fehlversuchen ist auch der richtige gesperrt', async () => {
    await bestaetigungPruefen(deps(), LEAD, {});
    for (let i = 0; i < 5; i++) {
      expect(await bestaetigungPruefen(deps(), LEAD, { code: '0000' })).toEqual({ ok: false, status: 'code_falsch' });
    }
    expect(await bestaetigungPruefen(deps(), LEAD, { code: '4821' })).toEqual({ ok: false, status: 'gesperrt' });
  });

  it('Code nach 15 Minuten abgelaufen', async () => {
    await bestaetigungPruefen(deps(), LEAD, {});
    spaeter(15 * 60 + 1);
    expect(await bestaetigungPruefen(deps(), LEAD, { code: '4821' })).toEqual({ ok: false, status: 'code_abgelaufen' });
  });
});

describe('Grenzen gegen Mail-Flut und Raten', () => {
  it('zweite Anforderung innerhalb einer Minute: keine neue Mail', async () => {
    await bestaetigungPruefen(deps(), LEAD, {});
    spaeter(30);
    expect(await bestaetigungPruefen(deps('9999'), LEAD, {})).toEqual({ ok: false, status: 'warten' });
    expect(mails).toEqual(['4821']);
    spaeter(31);
    expect(await bestaetigungPruefen(deps('9999'), LEAD, {})).toEqual({ ok: false, status: 'gesendet' });
    expect(mails).toEqual(['4821', '9999']);
  });

  it('etwas eingegeben, aber keine vier Ziffern: code_falsch — keine neue Mail, der richtige Code gilt weiter', async () => {
    await bestaetigungPruefen(deps(), LEAD, {});
    spaeter(120);
    expect(await bestaetigungPruefen(deps('9999'), LEAD, { code: '482' })).toEqual({ ok: false, status: 'code_falsch' });
    expect(mails).toEqual(['4821']);
    expect(await bestaetigungPruefen(deps(), LEAD, { code: '4821' })).toEqual({ ok: true });
  });

  it('höchstens fünf Codes je Stunde', async () => {
    for (let i = 0; i < 5; i++) { expect((await bestaetigungPruefen(deps(), LEAD, {})) ).toEqual({ ok: false, status: 'gesendet' }); spaeter(61); }
    expect(await bestaetigungPruefen(deps(), LEAD, {})).toEqual({ ok: false, status: 'zu_viele' });
    expect(mails).toHaveLength(5);
    spaeter(60 * 60);
    expect(await bestaetigungPruefen(deps(), LEAD, {})).toEqual({ ok: false, status: 'gesendet' });
  });

  it('Mail scheitert: Hinweis, kein Code bleibt liegen (der nächste Versuch ist nicht gesperrt)', async () => {
    mailGeht = false;
    expect(await bestaetigungPruefen(deps(), LEAD, {})).toEqual({ ok: false, status: 'mail_fehler' });
    expect(codes.size).toBe(0);
    expect(typen()).toEqual([]);
  });

  it('Vermittler-Lead: nie eine Mail mit Portal-Link an den Partner', async () => {
    expect(await bestaetigungPruefen(deps(), { ...LEAD, vermittler: 'pflegena.com' }, {})).toEqual({ ok: false, status: 'nicht_moeglich' });
    expect(mails).toEqual([]);
  });
});

describe('Kunde hat Mails abbestellt', () => {
  beforeEach(() => {
    ereignisse.push({ id: 'u1', lead_id: LEAD.id, event_type: 'email_unsubscribed', created_at: '2026-12-08T09:45:11Z', metadata: { source: 'unsubscribe-link' } });
  });

  it('ohne Einwilligung: keine Mail, erst fragen', async () => {
    expect(await bestaetigungPruefen(deps(), LEAD, {})).toEqual({ ok: false, status: 'einwilligung_noetig' });
    expect(mails).toEqual([]);
    expect(codes.size).toBe(0);
  });

  it('mit Einwilligung: Mail geht raus, Wortlaut ist protokolliert, die Abmeldung gilt aber noch', async () => {
    expect(await bestaetigungPruefen(deps(), LEAD, { mailsErlauben: true })).toEqual({ ok: false, status: 'gesendet' });
    expect(mails).toEqual(['4821']);
    const gesendet = ereignisse.find((e) => e.event_type === 'rechner_bestaetigung_gesendet')!;
    expect(gesendet.metadata.einwilligung).toMatchObject({ text: MAIL_EINWILLIGUNG.text, version: MAIL_EINWILLIGUNG.version, bestaetigt: false });
    expect(typen()).toContain('email_unsubscribed');
  });

  it('richtiger Code: Abmeldung aufgehoben, Verlauf bleibt lesbar', async () => {
    await bestaetigungPruefen(deps(), LEAD, { mailsErlauben: true });
    expect(await bestaetigungPruefen(deps(), LEAD, { code: '4821' })).toEqual({ ok: true });
    expect(typen()).not.toContain('email_unsubscribed');
    const alt = ereignisse.find((e) => e.id === 'u1')!;
    expect(alt.event_type).toBe('email_unsubscribed_aufgehoben');
    expect(alt.metadata).toMatchObject({ source: 'unsubscribe-link', aufgehoben_weg: 'code' });
    expect(typen()).toContain('mail_einwilligung_erneut');
  });

  it('Link aus der Mail (Bridge, `m=best`) nach dem Ja: dieselbe Aufhebung mit Weg `link`', async () => {
    await bestaetigungPruefen(deps(), LEAD, { mailsErlauben: true });
    spaeter(120);
    expect(await mailAbmeldungAufheben(db(), LEAD.id, 'link', jetzt)).toBe(true);
    expect(ereignisse.find((e) => e.id === 'u1')!.metadata.aufgehoben_weg).toBe('link');
    // danach ist nichts mehr zu tun, kein weiteres Ereignis
    const vorher = ereignisse.length;
    expect(await mailAbmeldungAufheben(db(), LEAD.id, 'link', jetzt)).toBe(false);
    expect(ereignisse).toHaveLength(vorher);
  });

  it('`m=best` OHNE Ja davor hebt nichts auf (alter Link, von Hand angehängt, Lesezeichen)', async () => {
    expect(await mailAbmeldungAufheben(db(), LEAD.id, 'link', jetzt)).toBe(false);
    expect(typen()).toEqual(['email_unsubscribed']);
  });

  it('Abmeldung NACH der Bestätigungsmail bleibt — auch wenn der alte Link noch einmal geöffnet wird', async () => {
    await bestaetigungPruefen(deps(), LEAD, { mailsErlauben: true });
    spaeter(60);
    expect(await mailAbmeldungAufheben(db(), LEAD.id, 'link', jetzt)).toBe(true);
    spaeter(3600);
    ereignisse.push({ id: 'u2', lead_id: LEAD.id, event_type: 'email_unsubscribed', created_at: jetzt.toISOString(), metadata: {} });
    spaeter(60);
    expect(await mailAbmeldungAufheben(db(), LEAD.id, 'link', jetzt)).toBe(false);
    expect(ereignisse.find((e) => e.id === 'u2')!.event_type).toBe('email_unsubscribed');
  });

  it('Aufheben lässt sich nicht speichern: kein „Einwilligung erneut“, der Kunde bleibt abgemeldet', async () => {
    await bestaetigungPruefen(deps(), LEAD, { mailsErlauben: true });
    const d = db();
    const kaputt = { ...d, from: (t: string) => { const k = d.from(t); k.update = () => ({ eq: async () => ({ error: { message: 'rls' } }) }); return k; } };
    expect(await mailAbmeldungAufheben(kaputt, LEAD.id, 'link', jetzt)).toBe(false);
    expect(typen()).toContain('email_unsubscribed');
    expect(typen()).not.toContain('mail_einwilligung_erneut');
  });

  it('das Ja gilt 24 Stunden: ein Klick am übernächsten Tag hebt nichts mehr auf', async () => {
    await bestaetigungPruefen(deps(), LEAD, { mailsErlauben: true });
    spaeter(25 * 3600);
    expect(await mailAbmeldungAufheben(db(), LEAD.id, 'link', jetzt)).toBe(false);
    expect(typen()).toContain('email_unsubscribed');
  });
});

describe('Link aus der Mail: schickt die wartende Anfrage ab wie der Code', () => {
  const ANFRAGE = { body: { email: LEAD.email, vorname: 'Neu' }, ua: 'UA' };
  const klick = (geht = true) => {
    const gesendet: unknown[] = [];
    return wartendeAnfrageAbsenden(db(), LEAD.id, async (a) => { gesendet.push(a); return geht; }, jetzt).then((ok) => ({ ok, gesendet }));
  };
  const NICHTS = { ok: 'nichts', gesendet: [] };

  it('die Anfrage liegt beim Code; der Klick schickt sie ab und räumt auf — ein zweiter Klick schickt nichts mehr', async () => {
    await bestaetigungPruefen(deps(), LEAD, { anfrage: ANFRAGE });
    expect(codes.get(LEAD.id)!.anfrage).toEqual(ANFRAGE);
    expect(await klick()).toEqual({ ok: 'uebernommen', gesendet: [ANFRAGE] });
    expect(codes.size).toBe(0);
    expect(await klick()).toEqual(NICHTS);
  });

  it('Absenden scheitert: `fehler`, die Anfrage (und der Code) liegen für den nächsten Versuch wieder da', async () => {
    await bestaetigungPruefen(deps(), LEAD, { anfrage: ANFRAGE });
    expect((await klick(false)).ok).toBe('fehler');
    expect(codes.get(LEAD.id)!.code_hash).toBe(codeHash(LEAD.id, '4821'));
    expect((await klick()).ok).toBe('uebernommen');
  });

  it('zwei Klicks gleichzeitig (Doppelklick, zwei Tabs): die Anfrage geht genau einmal ab', async () => {
    await bestaetigungPruefen(deps(), LEAD, { anfrage: ANFRAGE });
    let abgesendet = 0;
    const langsam = async () => { abgesendet++; await new Promise((r) => setTimeout(r, 5)); return true; };
    const erg = await Promise.all([
      wartendeAnfrageAbsenden(db(), LEAD.id, langsam, jetzt),
      wartendeAnfrageAbsenden(db(), LEAD.id, langsam, jetzt),
    ]);
    expect(erg.sort()).toEqual(['nichts', 'uebernommen']);
    expect(abgesendet).toBe(1);
  });

  it('Absenden scheitert, inzwischen liegt eine neuere Anfrage da: die neuere bleibt', async () => {
    await bestaetigungPruefen(deps(), LEAD, { anfrage: ANFRAGE });
    const neuer = { body: { email: LEAD.email, vorname: 'Neuer' }, ua: 'UA' };
    const erg = await wartendeAnfrageAbsenden(db(), LEAD.id, async () => {
      spaeter(120);
      await bestaetigungPruefen(deps('7777'), LEAD, { anfrage: neuer });
      return false;
    }, jetzt);
    expect(erg).toBe('fehler');
    expect(codes.get(LEAD.id)!.anfrage).toEqual(neuer);
  });

  it('nach dem Code ist nichts mehr zu übernehmen; nach 24 Stunden öffnet der Link nur noch das Portal', async () => {
    await bestaetigungPruefen(deps(), LEAD, { anfrage: ANFRAGE });
    await bestaetigungPruefen(deps(), LEAD, { code: '4821' });
    expect(await klick()).toEqual(NICHTS);
    spaeter(120);
    await bestaetigungPruefen(deps(), LEAD, { anfrage: ANFRAGE });
    spaeter(25 * 3600);
    expect(await klick()).toEqual(NICHTS);
  });

  it('zweite Anfrage in der 60-s-Sperre: keine neue Mail, aber es zählen die neuesten Angaben', async () => {
    await bestaetigungPruefen(deps(), LEAD, { anfrage: ANFRAGE });
    const neu = { body: { email: LEAD.email, vorname: 'Neuer' }, ua: 'UA' };
    expect(await bestaetigungPruefen(deps(), LEAD, { anfrage: neu })).toEqual({ ok: false, status: 'warten' });
    expect(mails).toHaveLength(1);
    expect((await klick()).gesendet).toEqual([neu]);
  });
});

describe('Wortlaut des Fensters', () => {
  it('Regeln der Kundentexte: „E‑Mail“ mit geschütztem Strich, keine Wörter, die Kunden nicht kennen, kein Gedankenstrich', () => {
    const alle = JSON.stringify({ ...BESTAETIGUNG_TEXTE, bekannt: BESTAETIGUNG_TEXTE.bekannt('a@b.de') });
    expect(alle).not.toMatch(/E-Mail|Kostenrechner|Rechner|—|Hallo /);
    // Die Frage der Einwilligung ist genau die protokollierte.
    expect(BESTAETIGUNG_TEXTE.einwilligungFrage).toBe(MAIL_EINWILLIGUNG.text);
    expect(BESTAETIGUNG_TEXTE.einwilligungKnopf).toBe(MAIL_EINWILLIGUNG.knopf);
  });
});

describe('Hilfen', () => {
  it('codeSauber: genau vier Ziffern, sonst leer', () => {
    expect(codeSauber('4821')).toBe('4821');
    expect(codeSauber(' 48 21 ')).toBe('4821');
    expect(codeSauber(4821)).toBe(''); // Zahlen zählen nicht: 0042 käme als 42 an
    expect(codeSauber('482')).toBe('');
    expect(codeSauber('48213')).toBe('');
    expect(codeSauber(undefined)).toBe('');
    expect(codeSauber({})).toBe('');
  });

  it('hatPortal: genau die Stati, bei denen der Rechner den bestehenden Lead zurückgäbe', () => {
    expect(['angebot_requested', 'folge_einsatz'].every(hatPortal)).toBe(true);
    expect(['info_requested', 'manuell_pruefen', 'nicht_interessiert', 'betreuung_beauftragt', 'vertrag_abgeschlossen', null, undefined].some(hatPortal)).toBe(false);
  });
});
