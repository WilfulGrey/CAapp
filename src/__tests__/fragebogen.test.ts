// @vitest-environment node
/** Registry #226: Fragebogen für Bewerber — Eingaben, Termine, Mails, Seite. Alle Personen erfunden. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { antwortListe, FRAGEN, freieTermine, saubereAntworten, terminGueltig, terminText, verarbeiteFrageboegen } from '../../project 3/lib/fragebogen';
import { dankeHtml, fragebogenSeite, termineHtml } from '../../project 3/lib/fragebogen-seite';
import { bewerberGruppen } from '../../project 3/lib/bewerber-admin';

const JETZT = new Date('2026-12-30T16:00:00Z');

describe('Eingaben', () => {
  it('nur bekannte Fragen und Optionen, eine Auswahl bleibt eine', () => {
    const a = saubereAntworten({ selbststaendig: ['Ja, nebenberuflich', 'Ja, hauptberuflich'], erfahrung: ['Ja, eine eigene Firma', 'erfunden'], ort: ' Köln ', familien: 'x'.repeat(9000), fremd: 'y', beratung: 5 });
    expect(a).toEqual({ selbststaendig: ['Ja, hauptberuflich'], erfahrung: ['Ja, eine eigene Firma'], ort: 'Köln', familien: 'x'.repeat(4000) });
    expect(saubereAntworten(null)).toEqual({});
  });
  it('Liste nennt jede Frage, auch unbeantwortete', () => {
    const l = antwortListe({ ort: 'Köln', gebiet: ['Nein, die baue ich mir erst auf'] });
    expect(l).toHaveLength(7);
    expect(l[2].wert).toBe('Köln\nNein, die baue ich mir erst auf');
    expect(l[0].wert).toBe('nicht beantwortet');
  });
});

describe('Termine', () => {
  it('ab 4. Januar, ohne den 5. und ohne Wochenende, fünf Zeiten je Tag', () => {
    const t = freieTermine(JETZT, []);
    expect(t).toHaveLength(10);
    expect(t.slice(0, 5).map((x) => x.tag)).toEqual(['2027-01-04', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-11']);
    expect(t[0]).toEqual({ tag: '2027-01-04', text: 'Montag, 4. Januar', zeiten: ['10:00', '10:30', '11:00', '11:30', '12:00'] });
  });
  it('später frühestens morgen, vergebene Zeiten fehlen, volle Tage auch', () => {
    const t = freieTermine(new Date('2027-01-07T23:30:00Z'), ['2027-01-11T10:00', ...['10:00', '10:30', '11:00', '11:30', '12:00'].map((z) => `2027-01-12T${z}`)]);
    expect(t[0].tag).toBe('2027-01-11'); // in Berlin ist schon Freitag, der 8.
    expect(t[0].zeiten[0]).toBe('10:30');
    expect(t[1].tag).toBe('2027-01-13');
  });
  it('fremde Zeiten gelten nicht', () => {
    expect(terminGueltig('2027-01-04T10:30', JETZT)).toBe(true);
    for (const x of ['2027-01-05T10:00', '2027-01-04T13:00', '2027-01-09T10:00', '2030-01-04T10:00', '<b>']) expect(terminGueltig(x, JETZT)).toBe(false);
    expect(terminText('2027-01-04T10:00')).toBe('Montag, 4. Januar, um 10:00 Uhr');
  });
});

describe('Seite', () => {
  it('sieben Fragen, gespeicherter Stand vorausgefüllt, fremdes HTML entschärft, kein Tracking', () => {
    const h = fragebogenSeite('thomas Beispiel', { selbststaendig: ['Ja, hauptberuflich'], familien: '</textarea><script>x</script>' }, freieTermine(JETZT, []));
    expect(FRAGEN).toHaveLength(7);
    expect(h).toContain('Thomas, schön, dass du Vertriebspartner werden willst.');
    expect(h).toContain('7 von 7');
    expect(h).toContain('value="Ja, hauptberuflich" checked');
    expect(h).not.toContain('<script>x');
    expect(h).not.toMatch(/googletagmanager|clarity|fbq/);
    expect(h).not.toContain('letzten Kunden');
  });
  it('Danke-Seite mit und ohne Termin', () => {
    expect(dankeHtml('Thomas B', '2027-01-04T10:00')).toContain('Montag, 4. Januar, um 10:00 Uhr');
    expect(dankeHtml('<b>', null)).toContain('Danke! Deine Antworten sind da.');
    expect(termineHtml([])).toContain('Keiner der Termine passt mir');
  });
});

describe('Mails', () => {
  type Z = Record<string, unknown> & { id: string };
  let zeilen: Z[];
  const senden = vi.fn();
  /** Kleinste Nachbildung der Abfragen, die gebraucht werden. */
  const db = {
    rpc: async () => ({ data: 'kopie@example.org', error: null }),
    from: () => {
      const filter: ((z: Z) => boolean)[] = []; let neu: Partial<Z> | null = null;
      const q = {
        select: () => q, limit: () => q, update: (w: Partial<Z>) => { neu = w; return q; },
        eq: (k: string, w: unknown) => { filter.push((z) => z[k] === w); return q; },
        is: (k: string, w: unknown) => { filter.push((z) => (z[k] ?? null) === w); return q; },
        not: (k: string) => { filter.push((z) => (z[k] ?? null) !== null); return q; },
        then: (ok: (x: unknown) => void) => { const t = zeilen.filter((z) => filter.every((f) => f(z))); const data = t.map((z) => ({ ...z })); if (neu) t.forEach((z) => Object.assign(z, neu)); ok({ data, error: null }); },
      };
      return q;
    },
  } as unknown as Parameters<typeof verarbeiteFrageboegen>[0];
  const z = (id: string, mehr: object): Z => ({ id, stelle: 'vertriebspartner', name: `Person ${id}`, telefon: '0170 1234567', email: `${id}@example.org`, fragebogen_token: `t-${id}`, fragebogen: {}, termin: null, einladung_soll: false, ...mehr });

  beforeEach(() => {
    senden.mockReset().mockResolvedValue({ success: true });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    zeilen = [
      z('soll', { einladung_soll: true }), z('nicht', {}), z('pl', { stelle: 'obsluga-agencji', einladung_soll: true }),
      z('fertig', { einladung_soll: true, fragebogen_at: 'x', termin: '2027-01-04T10:00', fragebogen: { familien: 'Ich frage <Pflegedienste>.' } }),
    ];
  });
  it('Einladung nur an Vorgemerkte, Antworten ans Team mit Kopie, jeder weitere Lauf schweigt', async () => {
    expect(await verarbeiteFrageboegen(db, senden, JETZT)).toEqual({ einladungen: 1, antworten: 1 });
    expect(senden.mock.calls.map((c) => c[0])).toEqual(['soll@example.org', 'info@primundus.de']);
    expect(senden.mock.calls[0][1].html).toContain('/bewerbung/t-soll');
    const team = senden.mock.calls[1];
    expect(team[1].subject).toBe('Fragebogen ausgefüllt (intern): Person fertig, Montag, 4. Januar, um 10:00 Uhr');
    expect(team[1].html).toContain('Ich frage &lt;Pflegedienste&gt;.');
    expect(team[3]).toEqual({ skipBcc: true, cc: 'kopie@example.org', replyTo: 'fertig@example.org' });
    expect(await verarbeiteFrageboegen(db, senden, JETZT)).toEqual({ einladungen: 0, antworten: 0 });
  });
  it('ohne Termin nennt die Mail, wann jemand erreichbar ist', async () => {
    zeilen = [z('ohne', { fragebogen_at: 'x', fragebogen: { erreichbar: 'abends ab 18 Uhr' } })];
    await verarbeiteFrageboegen(db, senden, JETZT);
    expect(senden.mock.calls[0][1].text).toContain('Kein Termin passte. Am besten erreichbar: abends ab 18 Uhr');
    expect(senden.mock.calls[0][1].subject).toContain('ohne Termin');
  });
  it('gescheiterte Mail kommt beim nächsten Lauf', async () => {
    senden.mockResolvedValue({ success: false });
    expect(await verarbeiteFrageboegen(db, senden, JETZT)).toEqual({ einladungen: 0, antworten: 0 });
    senden.mockResolvedValue({ success: true });
    expect(await verarbeiteFrageboegen(db, senden, JETZT)).toEqual({ einladungen: 1, antworten: 1 });
  });
});

it('Admin zeigt Stand und Termin', () => {
  const basis = { stelle: 'vertriebspartner', name: 'A', telefon: '0170 1234567', email: 'a@example.org', eingang_at: '2026-12-28T18:00:00Z', antworten: [] };
  const de = bewerberGruppen([{ ...basis, id: '1' }, { ...basis, id: '2', fragebogen: { ort: 'Köln' } }, { ...basis, id: '3', fragebogen: {}, fragebogen_at: 'x', termin: '2027-01-04T10:00' }]).find((g) => g.slug === 'vertriebspartner')!;
  expect(de.bewerber.map((b) => b.fragebogen && [b.fragebogen.fertig, b.fragebogen.termin])).toEqual([null, [false, null], [true, 'Montag, 4. Januar, um 10:00 Uhr']]);
});
