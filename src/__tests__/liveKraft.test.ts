import { describe, expect, it, vi } from 'vitest';

// lib/email.ts legt beim Import einen Supabase-Client an — ohne Umgebung wirft createClient.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://test.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon';
});
import {
  LIVE_KRAFT_GUELTIG_MS,
  liveKraftTitel,
  liveKraftVornameSicher,
  pruefeLiveKraft,
} from '../../project 3/lib/live-kraft';
import { getTeamNotificationTemplate } from '../../project 3/lib/email';
import { KNOPF } from '../../project 3/lib/live-kraefte';

// Von einer Karte auf /live in den Rechner (Martin 09.12.2026, Registry #195). Erfundene Testdaten.

const jetzt = Date.UTC(2026, 11, 9, 15, 0);
const roh = (o: unknown) => JSON.stringify(o);

describe('pruefeLiveKraft', () => {
  it('liest Vorname und Foto-Link', () => {
    expect(pruefeLiveKraft(roh({ at: jetzt - 60_000, vorname: ' Testa ', fotoUrl: 'https://cdn.example/a.jpg' }), jetzt))
      .toEqual({ vorname: 'Testa', fotoUrl: 'https://cdn.example/a.jpg', alter: null });
  });
  it('nimmt das Alter mit, wenn es eine plausible ganze Zahl ist', () => {
    const mit = (alter: unknown) => pruefeLiveKraft(roh({ at: jetzt, vorname: 'Testa', fotoUrl: 'https://cdn.example/a.jpg', alter }), jetzt)?.alter;
    expect(mit(61)).toBe(61);
    expect(mit('61')).toBeNull();
    expect(mit(7)).toBeNull();
    expect(mit(61.5)).toBeNull();
  });
  it('nach 30 Minuten zählt es nicht mehr (Foto-Link läuft ab, wer später kommt, sieht Martas Kopf)', () => {
    expect(pruefeLiveKraft(roh({ at: jetzt - LIVE_KRAFT_GUELTIG_MS - 1, vorname: 'Testa', fotoUrl: 'https://cdn.example/a.jpg' }), jetzt)).toBeNull();
  });
  it('alles Unlesbare ⇒ null, kein Ersatzname', () => {
    expect(pruefeLiveKraft(null, jetzt)).toBeNull();
    expect(pruefeLiveKraft('kaputt', jetzt)).toBeNull();
    expect(pruefeLiveKraft(roh({ vorname: 'Testa', fotoUrl: 'https://cdn.example/a.jpg' }), jetzt)).toBeNull();
    expect(pruefeLiveKraft(roh({ at: jetzt, vorname: '', fotoUrl: 'https://cdn.example/a.jpg' }), jetzt)).toBeNull();
    expect(pruefeLiveKraft(roh({ at: jetzt, vorname: 'x'.repeat(41), fotoUrl: 'https://cdn.example/a.jpg' }), jetzt)).toBeNull();
    expect(pruefeLiveKraft(roh({ at: jetzt, vorname: 'Testa', fotoUrl: 'http://unsicher/a.jpg' }), jetzt)).toBeNull();
    expect(pruefeLiveKraft(roh({ at: jetzt, vorname: 'Testa' }), jetzt)).toBeNull();
  });
});

describe('Wortlaut', () => {
  it('Knopf auf der Karte in Martins Wort', () => {
    expect(KNOPF).toBe('Angebot einholen');
  });
  it('Kopf auf Frage 1 nennt die Kraft wie die Karte, ohne Zusage zu Angebot oder Preis mit ihr (Textprüfung 09.12.)', () => {
    expect(liveKraftTitel('Testa')).toBe('Betreuung mit Testa anfragen');
    expect(liveKraftTitel('Testa')).not.toMatch(/Angebot für|Preis mit/);
  });
});

describe('Name der Kraft in der Anfrage (Team-Mail für Marta)', () => {
  it('nimmt nur Vornamen aus Buchstaben, auch polnische', () => {
    expect(liveKraftVornameSicher(' Testa ')).toBe('Testa');
    expect(liveKraftVornameSicher('Łucja-Żaneta')).toBe('Łucja-Żaneta');
    expect(liveKraftVornameSicher('<b>x</b>')).toBeNull();
    expect(liveKraftVornameSicher('Testa"><img')).toBeNull();
    expect(liveKraftVornameSicher('')).toBeNull();
    expect(liveKraftVornameSicher('x'.repeat(41))).toBeNull();
    expect(liveKraftVornameSicher(42)).toBeNull();
  });
  it('Team-Mail nennt die angefragte Kraft, ohne Karte keine Zeile', () => {
    const lead = { id: 'l1', vorname: 'Kunde', email: 'k@example.com', telefon: '0170', token: 't', kalkulation: null } as any;
    const mit = getTeamNotificationTemplate(lead, 'angebot_requested', { quelle: 'rechner', liveKraft: 'Testa', liveKraftAlter: 61 });
    expect(mit.html).toContain('<strong>Angefragte Pflegekraft</strong></td><td>Testa, 61 Jahre (Karte auf der LIVE-Seite)');
    expect(mit.text).toContain('Angefragte Pflegekraft: Testa, 61 Jahre (Karte auf der LIVE-Seite)');
    const ohneAlter = getTeamNotificationTemplate(lead, 'angebot_requested', { quelle: 'rechner', liveKraft: 'Testa' });
    expect(ohneAlter.text).toContain('Angefragte Pflegekraft: Testa (Karte auf der LIVE-Seite)');
    const ohne = getTeamNotificationTemplate(lead, 'angebot_requested', { quelle: 'rechner' });
    expect(ohne.html).not.toContain('Angefragte Pflegekraft');
    expect(ohne.text).not.toContain('Angefragte Pflegekraft');
  });
});
