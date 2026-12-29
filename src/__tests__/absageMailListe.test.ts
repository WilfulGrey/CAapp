/** Absage-Mail in der Liste „Geplante & gesendete Mails“ (Registry #225). */
import { describe, expect, it } from 'vitest';
import { ABSAGE_ABGEWAEHLT, absageMailZeile, type AbsageMailZeile } from '../../project 3/lib/absage-mail-liste';

const JETZT = new Date('2026-12-29T13:03:00Z'); // 14:03 Berlin
const META = { abgesagt_am: '2026-12-29T13:02:00Z', kunde_ab: '2026-12-29T13:32:00Z', anreise: '2027-01-08' };
const zeile = (over: Partial<AbsageMailZeile> = {}, jetzt = JETZT) =>
  absageMailZeile({ status: 'pending', scheduled_for: '2026-12-29T13:32:00Z', error_message: null, metadata: META, ...over }, jetzt);

describe('absageMailZeile', () => {
  it('zählt bis zum Versand herunter', () => {
    expect(zeile()).toEqual({ text: 'folgt in spätestens 29 Minuten', an: true });
    expect(zeile({}, new Date('2026-12-29T13:02:10Z'))?.text).toBe('folgt in spätestens 30 Minuten');
    expect(zeile({}, new Date('2026-12-29T13:33:00Z'))?.text).toBe('folgt in den nächsten Minuten');
  });

  it('nachts steht der nächste Morgen da', () => {
    expect(zeile({ scheduled_for: '2026-12-30T07:00:00Z' })?.text).toBe('folgt spätestens am 30.12.2026 um 08:00 Uhr');
  });

  it('nach der Frist ohne Freigabe (Job zu, Grund unklar): spätestens vor der nächsten Bewerbung', () => {
    const spaeter = new Date('2026-12-29T14:30:00Z');
    expect(zeile({}, spaeter)?.text).toBe('geht vor der nächsten Bewerbung raus');
    expect(zeile({ metadata: { ...META, freigegeben: true }, scheduled_for: '2026-12-29T14:30:00Z' }, spaeter)?.text).toBe('folgt in den nächsten Minuten');
  });

  it('abgewählt lässt sich bis zum geplanten Anreisetag wieder anhaken, mindestens 48 Stunden', () => {
    const ab = { status: 'cancelled', error_message: ABSAGE_ABGEWAEHLT };
    expect(zeile(ab)).toEqual({ text: 'wird nicht gesendet', an: false });
    expect(zeile(ab, new Date('2027-01-08T20:00:00Z'))?.an).toBe(false);
    expect(zeile(ab, new Date('2027-01-08T23:30:00Z'))).toBeNull();
    const heute = { ...ab, metadata: { ...META, anreise: '2026-12-29' } };
    expect(zeile(heute, new Date('2026-12-31T13:00:00Z'))?.an).toBe(false);
    expect(zeile(heute, new Date('2026-12-31T13:03:00Z'))).toBeNull();
  });

  it('gesendet oder aus anderem Grund gestoppt ⇒ kein Häkchen', () => {
    for (const z of [{ status: 'sent' }, { status: 'processing' }, { status: 'cancelled', error_message: 'ersatz_gebucht' }]) {
      expect(zeile(z)).toBeNull();
    }
  });
});
