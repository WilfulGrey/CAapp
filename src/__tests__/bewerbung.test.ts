// @vitest-environment node
/** Registry #219: Bewerbungsformulare (project 3) — Prüfung, Mails, Seite und der echte Handler von /api/bewerbung. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendEmail, db, supabase } = vi.hoisted(() => {
  type Zeile = Record<string, unknown>;
  const db = { zeilen: [] as Zeile[], kaputt: false };
  const supabase = () => ({
    createClient: () => ({
      from: () => {
        const filter: ((z: Zeile) => boolean)[] = [];
        let patch: Zeile | null = null;
        const treffer = () => db.zeilen.filter((z) => filter.every((f) => f(z)));
        const fertig = () => {
          if (db.kaputt) return { data: null, count: null, error: { message: 'DB' } };
          const t = treffer();
          if (patch) t.forEach((z) => Object.assign(z, patch));
          return { data: t[0] ?? null, count: t.length, error: null };
        };
        const q = {
          select: () => q, gte: () => q,
          eq: (k: string, v: unknown) => { filter.push((z) => z[k] === v); return q; },
          neq: (k: string, v: unknown) => { filter.push((z) => z[k] !== v); return q; },
          update: (p: Zeile) => { patch = p; return q; },
          upsert: async (z: Zeile) => {
            if (db.kaputt) return { error: { message: 'DB' } };
            if (!db.zeilen.some((x) => x.id === z.id)) db.zeilen.push({ bestaetigung_at: null, team_at: null, ...z });
            return { error: null };
          },
          single: async () => fertig(),
          then: (ok: (v: unknown) => unknown) => Promise.resolve(fertig()).then(ok),
        };
        return q;
      },
    }),
  });
  return { sendEmail: vi.fn(), db, supabase };
});
vi.mock('@supabase/supabase-js', () => supabase());
vi.mock('../../project 3/node_modules/@supabase/supabase-js', () => supabase());
vi.mock('@/lib/email', () => ({ sendEmail }));
vi.mock('@/lib/bewertungen', async () => await import('../../project 3/lib/bewertungen'));
vi.mock('@/lib/bewerbung', async () => await import('../../project 3/lib/bewerbung'));
vi.mock('@/lib/bewerbung-mails', async () => await import('../../project 3/lib/bewerbung-mails'));

import { POST } from '../../project 3/app/api/bewerbung/route';
import { lesen, STELLEN, stelleZu, telLink } from '../../project 3/lib/bewerbung';
import { bestaetigungDe, ort, vorname } from '../../project 3/lib/bewerbung-mails';
import { bewerbungHtml } from '../../project 3/lib/bewerbung-seite';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DE = { id: ID(1), stelle: 'vertriebspartner', antworten: [[3], [0], [1], [0, 2], 'Raum Köln', [2]], name: 'thomas Beispiel', telefon: '0151 00000000', email: 'Thomas@example.org', utm: { utm_source: 'fb', fremd: 'x' } };
const PL = { id: ID(2), stelle: 'obsluga-agencji', antworten: [[1], [2], [0], [0], [0], [0]], name: 'Anna Przykład', telefon: '600 000 000', email: 'anna@example.org' };
const rufe = (body: unknown, ip = '192.0.2.1') => POST(new Request('https://x.test/api/bewerbung', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': ip } }));

beforeEach(() => {
  db.zeilen = []; db.kaputt = false;
  sendEmail.mockReset().mockResolvedValue({ success: true });
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'nur-test';
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('Empfang', () => {
  it('Deutsch: gespeichert, Bestätigung an Bewerber, Team-Mail mit allen Antworten', async () => {
    expect((await rufe(DE)).status).toBe(200);
    expect(db.zeilen).toHaveLength(1);
    expect(db.zeilen[0]).toMatchObject({ email: 'thomas@example.org', utm: { utm_source: 'fb' } });
    expect(db.zeilen[0].team_at).toBeTruthy();
    const [[an, b, , o1], [team, t, , o2]] = sendEmail.mock.calls;
    expect([an, team]).toEqual(['thomas@example.org', 'info@primundus.de']);
    expect(o1).toEqual({ skipBcc: true });
    expect(o2).toEqual({ skipBcc: true, replyTo: 'thomas@example.org' });
    expect(b.html).toContain('Danke, Thomas!');
    expect(b.html).toContain('Deine Region (Raum Köln)');
    expect(t.html).toContain('href="tel:+4915100000000"');
    for (const w of ['Über 5 Jahre', 'Selbstständig', 'Ja, aus der Familie', 'Eigenes Netzwerk, Partner vor Ort', 'Raum Köln', '21 bis 30']) expect(t.html).toContain(w);
  });
  it('Polnisch: Bestätigung ganz auf Polnisch, ohne Vornamen', async () => {
    await rufe(PL);
    const b = sendEmail.mock.calls[0][1];
    expect(b.subject).toBe('Mamy twoje zgłoszenie do Primundus');
    expect(b.text).not.toMatch(/Anna|Danke|Bewerbung|Datenschutz:/);
    expect(sendEmail.mock.calls[1][1].subject).toBe('Neue Bewerbung: Agenturbetreuer Polen, Anna Przykład');
    expect(sendEmail.mock.calls[1][1].html).toContain('tel:+48600000000');
  });
  it('Team-Mail scheitert ⇒ Fehler; der zweite Versuch schickt nur noch sie', async () => {
    sendEmail.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });
    expect((await rufe(DE)).status).toBe(502);
    expect((await rufe(DE)).status).toBe(200);
    expect(sendEmail.mock.calls.map((c) => c[0])).toEqual(['thomas@example.org', 'info@primundus.de', 'info@primundus.de']);
    await rufe(DE);
    expect(sendEmail).toHaveBeenCalledTimes(3);
  });
  it('nur die Bestätigung scheitert ⇒ angenommen, Team wird gewarnt', async () => {
    sendEmail.mockResolvedValueOnce({ success: false });
    expect((await rufe(DE)).status).toBe(200);
    expect(sendEmail.mock.calls[1][1].text).toContain('konnte nicht verschickt werden');
  });
  it('Datenbank kaputt ⇒ Fehler und keine Mail', async () => {
    db.kaputt = true;
    expect((await rufe(DE)).status).toBe(500);
    expect(sendEmail).not.toHaveBeenCalled();
  });
  it('Drossel: 3 je E-Mail, 10 je IP', async () => {
    for (let i = 0; i < 3; i++) expect((await rufe({ ...DE, id: ID(10 + i) }, `192.0.2.${i + 1}`)).status).toBe(200);
    expect((await rufe({ ...DE, id: ID(20) }, '192.0.2.9')).status).toBe(429);
    for (let i = 0; i < 10; i++) expect((await rufe({ ...DE, id: ID(30 + i), email: `a${i}@example.org` }, '198.51.100.1')).status).toBe(200);
    expect((await rufe({ ...DE, id: ID(50), email: 'neu@example.org' }, '198.51.100.1')).status).toBe(403);
  });
});

describe('Prüfung', () => {
  const s = STELLEN.vertriebspartner;
  it('weist Unvollständiges und Untergeschobenes ab', async () => {
    for (const x of [
      { id: 'x' }, { antworten: [] }, { name: 'A' }, { telefon: 'ruf an' }, { telefon: '12345' }, { email: 'a@b' }, { email: 'a@example.org, b@example.org' },
      { antworten: [[4], [0], [1], [0], 'Köln', [2]] }, { antworten: [[0, 1], [0], [1], [0], 'Köln', [2]] }, { antworten: [['<b>'], [0], [1], [0], 'Köln', [2]] }, { antworten: [[0], [0], [1], [0], ' ', [2]] },
    ]) expect(lesen({ ...DE, ...x }, s), JSON.stringify(x)).toBeNull();
    expect(lesen(null, s)).toBeNull();
    expect((await rufe({ ...DE, stelle: 'constructor' })).status).toBe(400);
    expect(stelleZu('__proto__')).toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
  });
  it('wählbare Nummern', () => {
    expect(telLink('0151 / 234-5678', 'de')).toBe('+491512345678');
    expect(telLink('+48 600 000 000', 'de')).toBe('+48600000000');
    expect(telLink('0048 600000000', 'pl')).toBe('+48600000000');
    expect(telLink('600-000-000', 'pl')).toBe('+48600000000');
  });
  it('fremder Text und HTML kommen nicht in die Bestätigung', () => {
    expect(vorname('www.werbung.de Jetzt')).toBe('');
    expect(vorname('ANNA-LENA Muster')).toBe('Anna-Lena');
    expect(ort('Gewinn auf boese.example')).toBe('');
    expect(ort('Frankfurt a. M. / Mainz')).toBe('Frankfurt a. M. / Mainz');
    const m = bestaetigungDe({ name: 'https://boese.example', telefon: 'ruf an: 0900', telLink: '', email: '', region: '<a href=x>', antworten: [] });
    expect(m.html + m.text).not.toMatch(/boese|0900|href=x/);
  });
});

describe('Seite', () => {
  it.each(Object.values(STELLEN))('$slug: Sprache, sechs Fragen, kein Tracking, kein Tally', (s) => {
    const h = bewerbungHtml(s);
    expect(h).toContain(`<html lang="${s.sprache}">`);
    expect(s.seiten.flat()).toHaveLength(6);
    s.seiten.flat().forEach((f, i) => expect(h).toContain(`${i + 1}. ${f.frage}`));
    expect(h).not.toMatch(/googletagmanager|fbq|tally/i);
    // Das Skript muss sich übersetzen lassen (die Regex stehen doppelt maskiert im Quelltext).
    expect(() => new Function(h.split('<script>')[1].split('</script>')[0])).not.toThrow();
  });
});
