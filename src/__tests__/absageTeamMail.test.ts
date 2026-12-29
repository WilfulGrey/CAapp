/** Team-Mail „Die gebuchte Pflegekraft kommt nicht“ (Registry #225). Nur Beispieldaten. */
import { describe, expect, it } from 'vitest';
import { absageTeamMail, type AbsageTeamInfo } from '../../project 3/lib/absage-team-mail';

const JETZT = new Date('2026-12-29T13:03:00Z'); // 14:03 Berlin
const LEAD = { anrede: 'Frau', vorname: 'Erika', nachname: 'Muster', telefon: '030 1234567', email: 'erika@example.com' };
const info = (over: Partial<AbsageTeamInfo> = {}): AbsageTeamInfo => ({
  pflegekraft: 'Anna K.', profilNr: 501, hatAbgesagt: true, abgesagtAm: new Date('2026-12-29T13:02:00Z'), anreise: '2027-01-08',
  storniertVon: 'agentur', grundOffen: false, sucheOffen: true, kundeAb: new Date('2026-12-29T13:32:00Z'), ohneMail: null,
  adminUrl: 'https://kr.test/admin/leads/lead-1', ...over,
});
const mail = (over: Partial<AbsageTeamInfo> = {}, lead = {}) => absageTeamMail({ ...LEAD, ...lead }, info(over), JETZT);

describe('absageTeamMail', () => {
  it('sagt, wer nicht kommt, zu wem, und wann der Kunde es erfährt', () => {
    const m = mail();
    expect(m.subject).toBe('⚠️ Absage: Anna K. kommt nicht zu Frau Erika Muster');
    for (const s of [
      'Die gebuchte Pflegekraft Anna K. hat abgesagt.', 'Telefon: 030 1234567', 'Pflegekraft: Anna K. (Profil-Nr. 501)',
      'Geplante Anreise: 08.01.2027', 'Storniert: 29.12.2026, 14:02 Uhr, von der Agentur der Pflegekraft',
      'spätestens heute um 14:32 Uhr automatisch die Absage-Mail', 'noch vor der Mail zur neuen Pflegekraft.', 'das Häkchen bei „Senden“ weg.',
      'https://kr.test/admin/leads/lead-1',
    ]) expect(m.text).toContain(s);
    expect(m.text).not.toMatch(/geschlossen|Grund/);
  });

  it('nachts: der Kunde erfährt es am nächsten Morgen', () => {
    expect(mail({ kundeAb: new Date('2026-12-30T07:00:00Z') }).text).toContain('spätestens am 30.12.2026 um 08:00 Uhr');
  });

  it('spät entdeckt: Kundenmail geht gleich raus', () => {
    expect(mail({ kundeAb: JETZT }).text).toContain('in den nächsten Minuten');
  });

  it('Grund offen oder Job geschlossen ⇒ steht dabei', () => {
    const m = mail({ hatAbgesagt: false, storniertVon: 'sa_portal', grundOffen: true, sucheOffen: false }).text;
    expect(m).toContain('Die gebuchte Pflegekraft Anna K. kommt nicht.');
    expect(m).toContain('im SA-Portal');
    expect(m).toContain('Der Grund der Absage ist noch offen.');
    expect(m.indexOf('Bitte öffnen Sie den Job wieder.')).toBeGreaterThan(0);
    expect(m.indexOf('Bitte öffnen Sie den Job wieder.')).toBeLessThan(m.indexOf('Danach bekommt der Kunde sie automatisch'));
    expect(m).not.toContain('14:32');
  });

  it('Kunde ohne Mail ⇒ Team soll selbst Bescheid geben, keine Uhrzeit', () => {
    for (const ohneMail of ['vermittler', 'keine_email'] as const) {
      const m = mail({ ohneMail }).text;
      expect(m).toContain('Bitte geben Sie dem Kunden selbst Bescheid.');
      expect(m).not.toMatch(/14:32|Häkchen/);
    }
  });

  it('fehlende Angaben werden benannt, fremder Text wird entschärft', () => {
    const m = mail({ pflegekraft: null, profilNr: null, anreise: null }, { telefon: null, nachname: '<b>x' });
    expect(m.text).toContain('Telefon: nicht hinterlegt');
    expect(m.text).toContain('Geplante Anreise: nicht bekannt');
    expect(m.text).toContain('Die gebuchte Pflegekraft hat abgesagt.');
    expect(m.html).toContain('&lt;b&gt;x');
    expect(m.html).not.toContain('<b>x');
  });
});
