// @vitest-environment node
/** Registry #220: Bewerbungen aus Meta-Sofortformularen — getrennt von Kundenanfragen, je eine Bestätigung und Team-Mail. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../project 3/lib/email', () => ({ sendEmail: vi.fn() }));
import { bewerbungsId, STELLEN, stelleZuFormular, telLink, type BewerbungsSpeicher, type BewerbungsZeile } from '../../project 3/lib/bewerbung';
import { einladungDe, vorname } from '../../project 3/lib/bewerbung-mails';
import { syncMetaLeads } from '../../project 3/lib/meta-leads';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const JETZT = new Date('2026-12-28T13:00:00Z');
const feld = (name: string, w: string) => ({ name, values: [w] });
const lead = (id: string, felder: ReturnType<typeof feld>[], created_time = '2026-12-28T12:59:00+0000') => ({ id, created_time, platform: 'fb', field_data: felder });
const DE = lead('l-de', [feld('erfahrung', 'ueber_5'), feld('taetigkeit', 'Angestellt'), feld('stunden', '10_bis_20'), feld('vollständiger_name', 'thomas Beispiel'), feld('telefonnummer', '+4915100000000'), feld('e-mail-adresse', 'Thomas@example.org')]);
const PL = lead('l-pl', [feld('niemiecki', 'dobrze'), feld('doswiadczenie', 'ponad_3'), feld('start', 'od_zaraz'), feld('full_name', 'Anna Przykład'), feld('phone_number', '600000000'), feld('email', 'anna@example.org')]);
const KUNDE = lead('l-kunde', [feld('full_name', 'Sabine Beispiel'), feld('email', 'sabine@example.com')]);

let zeilen: (BewerbungsZeile & { bestaetigung_at: string | null; team_at: string | null })[];
let formulare: { id: string; name: string; leads: unknown[] }[];
let kaputt: string | null;
const kunden: { id: string }[] = [];
const senden = vi.fn();
const speicher: BewerbungsSpeicher = {
  async offene(neu) {
    for (const z of neu) if (!zeilen.some((x) => x.id === z.id)) zeilen.push({ ...z, bestaetigung_at: null, team_at: null });
    return zeilen.filter((z) => !z.team_at && neu.some((n) => n.id === z.id)).map(({ id, bestaetigung_at }) => ({ id, bestaetigung_at, fragebogen_token: TOKEN }));
  },
  async beanspruchen(id, feld, wann) { const f = feld as 'bestaetigung_at' | 'team_at'; const z = zeilen.find((x) => x.id === id)!; if (z[f]) return false; z[f] = wann; return true; },
  async freigeben(id, feld) { const f = feld as 'bestaetigung_at' | 'team_at'; zeilen.find((x) => x.id === id)![f] = null; },
};
const lauf = () => syncMetaLeads({
  env: { META_PAGE_ID: 's', META_PAGE_TOKEN: 'token-nur-test', META_GRAPH_URL: 'https://graph.test' } as unknown as NodeJS.ProcessEnv,
  jetzt: () => JETZT, senden, bewerbungen: speicher, bewertung: async () => ({ schnitt: '4,9', anzahl: 126 }),
  speicher: { neueEinfuegen: async (z) => { const n = z.filter((x) => !kunden.some((k) => k.id === x.id)); kunden.push(...n); return n; }, markieren: async () => undefined },
});
const empfaenger = () => senden.mock.calls.map((c) => c[0]);

beforeEach(() => {
  zeilen = []; kunden.length = 0; kaputt = null;
  formulare = [{ id: 'fde', name: 'Primundus_Bewerbung_DE (28.12.)', leads: [DE] }, { id: 'fpl', name: 'Primundus_Bewerbung_PL (28.12.)', leads: [PL] }, { id: 'fk', name: 'Primundus_Anfrage_DE', leads: [KUNDE] }];
  senden.mockReset().mockResolvedValue({ success: true });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (u: string) => {
    const pfad = new URL(u).pathname.slice(1);
    if (pfad === `${kaputt}/leads`) return new Response('{"error":{"message":"kaputt"}}', { status: 500 });
    const body = pfad === 's' ? { access_token: 'seite-nur-test' } : pfad === 's/leadgen_forms' ? { data: formulare } : { data: formulare.find((f) => `${f.id}/leads` === pfad)?.leads };
    return new Response(JSON.stringify(body));
  });
});

describe('Bewerbungen aus Facebook-Formularen', () => {
  it('Bewerber bekommen ihre Bestätigung, nie die Kundenmail, und stehen nicht bei den Kunden', async () => {
    const r = await lauf();
    expect(r).toMatchObject({ inserted: 1, confirmations: 1 });
    expect(kunden.map((k) => k.id)).toEqual(['l-kunde']);
    expect(zeilen).toHaveLength(2);
    expect(empfaenger()).toEqual(['thomas@example.org', 'info@primundus.de', 'anna@example.org', 'info@primundus.de', 'sabine@example.com', 'info@primundus.de']);
    const [de, teamDe, pl, teamPl] = senden.mock.calls.map((c) => c[1]);
    expect(de.subject).toBe('Deine Bewerbung bei Primundus: 7 Fragen und dein Telefontermin');
    expect(de.html).toContain('Danke für deine Bewerbung, Thomas!');
    expect(de.html + de.text).toContain(`https://kostenrechner.primundus.de/bewerbung/${TOKEN}`);
    expect(pl.subject).toBe('Mamy twoje zgłoszenie do Primundus');
    expect(pl.text).not.toMatch(/Danke|Bewerbung/);
    for (const w of ['Über 5 Jahre', 'Angestellt', '10 bis 20', 'tel:+4915100000000']) expect(teamDe.html).toContain(w);
    expect(teamDe.subject).toBe('Stellenbewerbung (intern): Vertriebspartner Deutschland, thomas Beispiel');
    expect(teamPl.subject).toBe('Stellenbewerbung (intern): Agenturbetreuer Polen, Anna Przykład');
    for (const w of ['Gut, mit kleinen Fehlern', 'Über 3 Jahre', 'Sofort', 'tel:+48600000000']) expect(teamPl.html).toContain(w);
    expect(teamPl.html + teamPl.text).not.toMatch(/Dobrze|Ponad|Od zaraz/);
    // Gespeichert bleibt der Wortlaut aus dem Formular.
    expect(zeilen[1].antworten.map((a) => a.wert)).toEqual(['Dobrze, z drobnymi błędami', 'Ponad 3 lata', 'Od zaraz']);
    expect(senden.mock.calls[1][3]).toEqual({ skipBcc: true, replyTo: 'thomas@example.org' });
  });
  it('jeder weitere Lauf schickt nichts mehr', async () => {
    await lauf(); senden.mockClear(); await lauf();
    expect(senden).not.toHaveBeenCalled();
  });
  it('Team-Mail scheitert ⇒ nächster Lauf holt nur sie nach', async () => {
    formulare = [formulare[0]];
    senden.mockResolvedValueOnce({ success: true }).mockRejectedValueOnce(new Error('SMTP'));
    await lauf(); await lauf();
    expect(empfaenger()).toEqual(['thomas@example.org', 'info@primundus.de', 'info@primundus.de']);
    expect(senden.mock.calls[2][1].text).not.toContain('konnte nicht verschickt werden');
  });
  it('Bestätigung scheitert, Adresse unbrauchbar oder zu alt ⇒ das Team erfährt es', async () => {
    formulare = [formulare[0]];
    senden.mockResolvedValueOnce({ success: false });
    await lauf();
    expect(senden.mock.calls[1][1].text).toContain('konnte nicht verschickt werden');
    for (const l of [lead('l-2', [feld('email', 'a@b, c@example.org')]), lead('l-3', DE.field_data, '2026-12-20T12:00:00+0000')]) {
      senden.mockClear(); formulare[0].leads = [l]; await lauf();
      expect(empfaenger()).toEqual(['info@primundus.de']);
    }
  });
  it('Fehler bei den Bewerbungen hält Kundenanfragen nicht auf', async () => {
    kaputt = 'fde';
    await lauf();
    expect(empfaenger()).toContain('sabine@example.com');
    expect(empfaenger()).toContain('anna@example.org');
  });
  it('polnische Antworten als Text aus dem Formular stehen in der Team-Mail auf Deutsch', async () => {
    formulare = [{ ...formulare[1], leads: [lead('l-5', [feld('niemiecki', 'Bardzo dobrze, swobodnie rozmawiam przez telefon'), feld('doswiadczenie', 'Poniżej roku'), feld('start', 'cokolwiek'), feld('email', 'y@example.org')])] }];
    await lauf();
    for (const w of ['Sehr gut, telefoniert ohne Probleme', 'Unter 1 Jahr', 'cokolwiek']) expect(senden.mock.calls[1][1].text).toContain(w);
  });
  it('jede polnische Antwort hat eine deutsche Fassung', () => {
    for (const f of STELLEN.find((s) => s.sprache === 'pl')!.fragen) expect(Object.keys(f.deutsch ?? {})).toEqual(Object.keys(f.optionen));
  });
  it('unbekannte Antwort kommt unverändert an, fehlende als „keine Angabe“', async () => {
    formulare = [{ ...formulare[0], leads: [lead('l-4', [feld('erfahrung', '<b>neu</b>'), feld('email', 'x@example.org')])] }];
    await lauf();
    expect(senden.mock.calls[1][1].html).toContain('&lt;b&gt;neu&lt;/b&gt;');
    expect(senden.mock.calls[1][1].html).toContain('keine Angabe');
  });
});

describe('Hilfen', () => {
  it('Formularname, Kennung, Nummern', () => {
    expect(stelleZuFormular('Primundus_Anfrage_DE (Stuhl)')).toBeUndefined();
    expect(stelleZuFormular(undefined)).toBeUndefined();
    expect(bewerbungsId('1')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(bewerbungsId('1')).toBe(bewerbungsId('1'));
    expect(bewerbungsId('1')).not.toBe(bewerbungsId('2'));
    expect(telLink('0151 / 234-5678', 'de')).toBe('+491512345678');
    expect(telLink('0048 600000000', 'pl')).toBe('+48600000000');
  });
  it('fremder Text und HTML kommen nicht in die Bestätigung', () => {
    expect(vorname('www.werbung.de Jetzt')).toBe('');
    expect(vorname('ANNA-LENA Muster')).toBe('Anna-Lena');
    const m = einladungDe({ name: 'https://boese.example', telefon: 'ruf an: 0900', telLink: '', email: '', antworten: [] }, TOKEN);
    expect(m.html + m.text).not.toMatch(/boese|0900/);
  });
});
