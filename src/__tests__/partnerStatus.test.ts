/*
 * Partnerprogramm (Registry #176): Stand je Anfrage aus den echten Statuswerten
 * (lead_jobs, lead_application_acceptances, lead_events application_accepted_internal,
 * PROFIL_EREIGNISSE, Team-Eingaben). Buchungsdatum nur aus echten Zeitpunkten, nie aus
 * lead_jobs.created_at (Nachbesserung 30.11.).
 * Cross-Import des puren Moduls project 3/lib/partner-status.ts.
 */
import { describe, expect, it } from 'vitest';
import {
  betreuteTage,
  partnerSicht,
  partnerStufe,
  partnerZaehler,
  praemieFreigebbar,
  tagPlus,
  type JobSignal,
  type StatusSignale,
  type ZuordnungFuerStatus,
} from '../../project 3/lib/partner-status';
import { STUFEN_TEXTE } from '../../project 3/lib/partner-texte';
import { ZWISCHENSTUFEN_ZEIGEN } from '../../project 3/lib/partner-programm';

const z = (teil: Partial<ZuordnungFuerStatus> = {}): ZuordnungFuerStatus => ({
  angefragt_am: '2026-01-01T10:00:00.000Z',
  praemie_moeglich: true,
  ausschluss_grund: null,
  gebucht_manuell_am: null,
  vier_wochen_manuell_am: null,
  ...teil,
});
const s = (teil: Partial<StatusSignale> = {}): StatusSignale => ({ jobs: [], annahmen: [], buchungsMeldungen: [], ereignisse: [], payout: null, ...teil });
const job = (teil: Partial<JobSignal>): JobSignal => ({ status: 'gebucht', anreise: null, abreise: null, pflegekraft: 'Anna', ...teil });

describe('betreute Tage', () => {
  it('einfacher Zeitraum bis gestern', () => {
    expect(betreuteTage([job({ anreise: '2026-01-10' })], '2026-01-20')).toBe(10);
  });

  it('Beispiel der Bedingungen: Anreise 8.12., am 5.1. sind 28 Tage voll', () => {
    expect(betreuteTage([job({ anreise: '2026-12-08' })], '2027-01-04')).toBe(27);
    expect(betreuteTage([job({ anreise: '2026-12-08' })], '2027-01-05')).toBe(28);
  });

  it('Wechsel der Pflegekraft mit Überschneidung zählt einmal', () => {
    const jobs = [
      job({ anreise: '2026-01-01', abreise: '2026-01-15', status: 'abgeschlossen' }),
      job({ anreise: '2026-01-14', abreise: null, pflegekraft: 'Bea' }),
    ];
    expect(betreuteTage(jobs, '2026-01-29')).toBe(28);
  });

  it('Pause (Klinik) wird zusammengezählt', () => {
    const jobs = [
      job({ anreise: '2026-01-01', abreise: '2026-01-11', status: 'abgeschlossen' }),
      job({ anreise: '2026-01-21', abreise: '2026-02-08', status: 'abgeschlossen' }),
    ];
    expect(betreuteTage(jobs, '2026-03-01')).toBe(10 + 18);
  });

  it('abgeschlossen OHNE Pflegekraft ist keine Betreuung, geplant und storniert auch nicht', () => {
    const jobs = [
      job({ anreise: '2026-01-01', abreise: '2026-02-01', status: 'abgeschlossen', pflegekraft: null }),
      job({ anreise: '2026-01-01', status: 'geplant', pflegekraft: null }),
      job({ anreise: '2026-01-01', status: 'storniert' }),
    ];
    expect(betreuteTage(jobs, '2026-03-01')).toBe(0);
  });

  it('Anreise in der Zukunft zählt nicht', () => {
    expect(betreuteTage([job({ anreise: '2026-02-01' })], '2026-01-20')).toBe(0);
  });
});

describe('Stufe', () => {
  it('eingegangen ohne Signale', () => {
    expect(partnerStufe(z(), s(), '2026-01-10').stufe).toBe('eingegangen');
  });

  it('in_beratung bei einem PROFIL_EREIGNIS', () => {
    for (const e of ['patient_data_saved', 'application_received', 'caregiver_invited']) {
      expect(partnerStufe(z(), s({ ereignisse: ['angebot_requested', e] }), '2026-01-10').stufe).toBe('in_beratung');
    }
    expect(partnerStufe(z(), s({ ereignisse: ['angebot_requested', 'email_eingangsbestaetigung_sent'] }), '2026-01-10').stufe).toBe('eingegangen');
  });

  it('gebucht über Annahme, Meldung der Annahme, Team — lead_jobs allein ohne Datum', () => {
    expect(partnerStufe(z(), s({ annahmen: ['2026-01-20T09:00:00Z'] }), '2026-01-25')).toMatchObject({ stufe: 'gebucht', gebuchtAm: '2026-01-20', quellen: ['annahme'], buchungsdatumFehlt: false });
    expect(partnerStufe(z(), s({ buchungsMeldungen: ['2026-01-21T09:00:00Z'] }), '2026-01-25')).toMatchObject({ stufe: 'gebucht', gebuchtAm: '2026-01-21', quellen: ['meldung'] });
    expect(partnerStufe(z(), s({ jobs: [job({ anreise: '2026-02-01' })] }), '2026-01-25')).toMatchObject({ stufe: 'gebucht', gebuchtAm: null, buchungsdatumFehlt: true, quellen: ['lead_jobs'] });
    expect(partnerStufe(z({ gebucht_manuell_am: '2026-01-22' }), s(), '2026-01-25')).toMatchObject({ stufe: 'gebucht', gebuchtAm: '2026-01-22', quellen: ['team'] });
  });

  it('Befund 30.11.: Job vor Tag 90 gespiegelt, Buchung erst an Tag 104 ⇒ keine Prämie (nicht lead_jobs.created_at)', () => {
    const anfrage = z({ angefragt_am: '2026-12-01T10:00:00.000Z' });
    // Spiegelzeile seit 03.12. (zuerst 'geplant'), Buchung im SA-Portal am 15.03.2027 = Tag 104, Anreise 20.03.
    const jobs = [job({ anreise: '2027-03-20' })];
    const mitMeldung = partnerStufe(anfrage, s({ jobs, buchungsMeldungen: ['2027-03-15T10:00:00Z'] }), '2027-04-30');
    expect(mitMeldung).toMatchObject({ stufe: 'keine_praemie', grund: 'nicht_gebucht', gebuchtAm: '2027-03-15' });
    expect(praemieFreigebbar(mitMeldung, anfrage, null)).toBe(false);
    // Kennt CAapp die Buchung nur aus lead_jobs: Datum unbekannt, nie „4 Wochen“ (trotz 41 Tagen), nie freigebbar
    const ohneDatum = partnerStufe(anfrage, s({ jobs }), '2027-04-30');
    expect(ohneDatum).toMatchObject({ stufe: 'gebucht', gebuchtAm: null, buchungsdatumFehlt: true, betreuteTage: 41 });
    expect(praemieFreigebbar(ohneDatum, anfrage, null)).toBe(false);
    // Trägt das Team das echte Vertragsdatum ein (Tag 104), gibt es keine Prämie
    expect(partnerStufe({ ...anfrage, gebucht_manuell_am: '2027-03-15' }, s({ jobs }), '2027-04-30')).toMatchObject({ stufe: 'keine_praemie', grund: 'nicht_gebucht' });
    // … mit einem Datum in der Frist: 4 Wochen erreicht
    expect(partnerStufe({ ...anfrage, gebucht_manuell_am: '2027-02-20' }, s({ jobs }), '2027-04-30').stufe).toBe('vier_wochen');
  });

  it('frühestes echtes Datum zählt: Team-Datum vor der Meldung korrigiert eine späte Meldung', () => {
    const e = partnerStufe(z({ gebucht_manuell_am: '2026-03-30' }), s({ buchungsMeldungen: ['2026-04-05T10:00:00Z'] }), '2026-04-10');
    expect(e).toMatchObject({ stufe: 'gebucht', gebuchtAm: '2026-03-30' });
  });

  it('Probe-Anfrage: immer „eingegangen“ mit test, keine Signale, nie freigebbar', () => {
    const probe = z({ test: true, praemie_moeglich: false, ausschluss_grund: 'test' });
    const e = partnerStufe(probe, s({ annahmen: ['2026-01-05T10:00:00Z'], jobs: [job({ anreise: '2026-01-06' })] }), '2026-03-01');
    expect(e).toMatchObject({ stufe: 'eingegangen', test: true, betreuteTage: 0 });
    expect(praemieFreigebbar({ stufe: 'vier_wochen' }, probe, null)).toBe(false);
    expect(partnerSicht(e)).toEqual({ key: 'test', text: STUFEN_TEXTE.test });
  });

  it('90-Tage-Grenze genau: am 90. Tag offen, am 91. keine Prämie', () => {
    const frist = tagPlus('2026-01-01', 90);
    expect(frist).toBe('2026-04-01');
    expect(partnerStufe(z(), s(), '2026-04-01').stufe).toBe('eingegangen');
    expect(partnerStufe(z(), s(), '2026-04-02')).toMatchObject({ stufe: 'keine_praemie', grund: 'nicht_gebucht' });
    // Buchung am 90. Tag zählt, am 91. nicht
    expect(partnerStufe(z({ gebucht_manuell_am: '2026-04-01' }), s(), '2026-04-05').stufe).toBe('gebucht');
    expect(partnerStufe(z({ gebucht_manuell_am: '2026-04-02' }), s(), '2026-04-05')).toMatchObject({ stufe: 'keine_praemie', grund: 'nicht_gebucht' });
  });

  it('28 Tage erreicht ⇒ vier_wochen (Partner sieht weiter „Gebucht“)', () => {
    const e = partnerStufe(z(), s({ annahmen: ['2026-01-05T10:00:00Z'], jobs: [job({ anreise: '2026-01-10' })] }), '2026-02-07');
    expect(e).toMatchObject({ stufe: 'vier_wochen', betreuteTage: 28 });
    expect(partnerSicht(e, true)).toEqual({ key: 'gebucht', text: STUFEN_TEXTE.gebucht });
    expect(STUFEN_TEXTE.gebucht).toBe('Gebucht'); // ohne Zeitversprechen (Prämie hängt auch an bezahlten Rechnungen)
  });

  it('28 Tage von Hand gesetzt ⇒ vier_wochen', () => {
    expect(partnerStufe(z({ gebucht_manuell_am: '2026-01-10', vier_wochen_manuell_am: '2026-02-08' }), s(), '2026-02-10').stufe).toBe('vier_wochen');
  });

  it('vor dem 28. Tag beendet, ohne offenen Job ⇒ keine Prämie (mit und ohne bekanntes Datum)', () => {
    const jobs = [job({ anreise: '2026-01-10', abreise: '2026-01-25', status: 'abgeschlossen' })];
    expect(partnerStufe(z(), s({ jobs }), '2026-02-01')).toMatchObject({ stufe: 'keine_praemie', grund: 'vor_28_tagen_beendet', betreuteTage: 15 });
    expect(partnerStufe(z(), s({ jobs, annahmen: ['2026-01-05T10:00:00Z'] }), '2026-02-01')).toMatchObject({ stufe: 'keine_praemie', grund: 'vor_28_tagen_beendet' });
  });

  it('Folge-Job (geplant) hebt „beendet“ auf', () => {
    const jobs = [
      job({ anreise: '2026-01-10', abreise: '2026-01-25', status: 'abgeschlossen' }),
      job({ anreise: null, status: 'geplant', pflegekraft: null }),
    ];
    expect(partnerStufe(z(), s({ jobs }), '2026-02-01').stufe).toBe('gebucht');
  });

  it('Buchung nur von Hand (kein Job in CAapp) bleibt „gebucht“, nicht „beendet“', () => {
    expect(partnerStufe(z({ gebucht_manuell_am: '2026-01-10' }), s(), '2026-03-01').stufe).toBe('gebucht');
  });

  it('Prämie freigegeben ⇒ praemie_faellig, ausgezahlt ⇒ ausgezahlt, storniert ⇒ wieder aus den Signalen', () => {
    const signale = s({ annahmen: ['2026-01-05T10:00:00Z'], jobs: [job({ anreise: '2026-01-10' })] });
    expect(partnerStufe(z(), { ...signale, payout: { status: 'freigegeben', betrag_cent: 30000 } }, '2026-03-01').stufe).toBe('praemie_faellig');
    expect(partnerStufe(z(), { ...signale, payout: { status: 'ausgezahlt', betrag_cent: 30000 } }, '2026-03-01').stufe).toBe('ausgezahlt');
    expect(partnerStufe(z(), { ...signale, payout: { status: 'storniert', betrag_cent: 30000 } }, '2026-03-01').stufe).toBe('vier_wochen');
  });

  it('Vorrang: Team-Grund schlägt alles außer einer erfolgten Auszahlung', () => {
    const signale = s({ annahmen: ['2026-01-05T10:00:00Z'], jobs: [job({ anreise: '2026-01-10' })] });
    const team = z({ praemie_moeglich: false, ausschluss_grund: 'team' });
    expect(partnerStufe(team, signale, '2026-03-01')).toMatchObject({ stufe: 'keine_praemie', grund: 'team' });
    expect(partnerStufe(team, { ...signale, payout: { status: 'freigegeben', betrag_cent: 30000 } }, '2026-03-01').stufe).toBe('keine_praemie');
    expect(partnerStufe(team, { ...signale, payout: { status: 'ausgezahlt', betrag_cent: 30000 } }, '2026-03-01').stufe).toBe('ausgezahlt');
  });
});

describe('Was der Partner sieht', () => {
  it('Standard bis zur Klärung von A6: keine Zwischenstufen', () => {
    expect(ZWISCHENSTUFEN_ZEIGEN).toBe(false);
  });

  it('gleicher Satz für bestandskunde und schon_bekannt (nach Ablauf der Frist)', () => {
    const a = partnerSicht({ stufe: 'keine_praemie', grund: 'bestandskunde', fristVorbei: true });
    const b = partnerSicht({ stufe: 'keine_praemie', grund: 'schon_bekannt', fristVorbei: true });
    expect(a).toEqual(b);
    expect(a.text).toBe('Keine Prämie: Diese Anfrage war uns bereits bekannt.');
    expect(partnerSicht({ stufe: 'keine_praemie', grund: 'schon_bekannt' }, true).text).toBe(a.text);
  });

  it('ohne Zwischenstufen: „bekannt“ und Team-Ausschluss erst nach der Frist (keine Abfrage fremder Adressen), Selbstempfehlung sofort', () => {
    for (const grund of ['schon_bekannt', 'bestandskunde', 'team', 'nicht_gebucht', 'vor_28_tagen_beendet'] as const) {
      expect(partnerSicht({ stufe: 'keine_praemie', grund, fristVorbei: false }, false), grund).toEqual({ key: 'eingegangen', text: 'Eingegangen' });
    }
    expect(partnerSicht({ stufe: 'keine_praemie', grund: 'selbst', fristVorbei: false }, false).text).toBe(STUFEN_TEXTE.keine_praemie_bedingungen);
    expect(partnerSicht({ stufe: 'keine_praemie', grund: 'team', fristVorbei: true }, false).text).toBe(STUFEN_TEXTE.keine_praemie_bedingungen);
  });

  it('ZWISCHENSTUFEN_ZEIGEN = false: nur Eingegangen / Prämie fällig / Ausgezahlt / Keine Prämie, „nicht gebucht“ und „beendet“ gleich', () => {
    expect(partnerSicht({ stufe: 'in_beratung', grund: null }, false).text).toBe('Eingegangen');
    expect(partnerSicht({ stufe: 'gebucht', grund: null }, false).text).toBe('Eingegangen');
    expect(partnerSicht({ stufe: 'vier_wochen', grund: null }, false).text).toBe('Eingegangen');
    const beendet = partnerSicht({ stufe: 'keine_praemie', grund: 'vor_28_tagen_beendet', fristVorbei: true }, false);
    const nichtGebucht = partnerSicht({ stufe: 'keine_praemie', grund: 'nicht_gebucht', fristVorbei: true }, false);
    expect(beendet).toEqual(nichtGebucht);
    expect(beendet.text).toBe(STUFEN_TEXTE.keine_praemie_neutral);
    expect(partnerSicht({ stufe: 'keine_praemie', grund: 'vor_28_tagen_beendet' }, true).text).toBe(STUFEN_TEXTE.keine_praemie_beendet);
    expect(partnerSicht({ stufe: 'praemie_faellig', grund: null }, false).text).toBe('Prämie fällig');
    expect(partnerSicht({ stufe: 'ausgezahlt', grund: null }, false).text).toBe('Ausgezahlt');
  });

  it('mit Zwischenstufen (nach A6): Gründe sofort', () => {
    expect(partnerSicht({ stufe: 'keine_praemie', grund: 'team' }, true).text).toBe(STUFEN_TEXTE.keine_praemie_bedingungen);
    expect(partnerSicht({ stufe: 'keine_praemie', grund: 'nicht_gebucht' }, true).text).toBe(STUFEN_TEXTE.keine_praemie_nicht_gebucht);
    expect(partnerSicht({ stufe: 'in_beratung', grund: null }, true).text).toBe('In Beratung');
  });

  it('Texte enthalten keine Fristen-Tilde und kein „vermittel“', () => {
    for (const t of Object.values(STUFEN_TEXTE)) {
      expect(t).not.toMatch(/~/);
      expect(t.toLowerCase()).not.toContain('vermittel');
    }
  });
});

describe('Zähler und Freigabe', () => {
  it('Klicks ohne und mit Test getrennt, Beträge summiert, „gebucht“ nur mit Zwischenstufen', () => {
    const zeilen = [
      { stufe: 'eingegangen' as const, payout: null },
      { stufe: 'gebucht' as const, payout: null },
      { stufe: 'vier_wochen' as const, payout: null },
      { stufe: 'praemie_faellig' as const, payout: { status: 'freigegeben' as const, betrag_cent: 30000 } },
      { stufe: 'ausgezahlt' as const, payout: { status: 'ausgezahlt' as const, betrag_cent: 25000 } },
      { stufe: 'keine_praemie' as const, payout: null },
    ];
    const k = partnerZaehler({ klicks: 2, testKlicks: 1 }, [...zeilen, { stufe: 'eingegangen' as const, payout: null, test: true }], true);
    expect(k).toEqual({
      klicks: 2,
      testKlicks: 1,
      anfragen: 6,
      testAnfragen: 1,
      gebucht: 4,
      faellig: { anzahl: 1, cent: 30000 },
      ausgezahlt: { anzahl: 1, cent: 25000 },
    });
    expect(partnerZaehler({ klicks: 0, testKlicks: 0 }, zeilen, false).gebucht).toBeNull();
  });

  it('praemieFreigebbar nur bei vier_wochen, praemie_moeglich und ohne aktive Prämie', () => {
    expect(praemieFreigebbar({ stufe: 'vier_wochen' }, { praemie_moeglich: true }, null)).toBe(true);
    expect(praemieFreigebbar({ stufe: 'vier_wochen' }, { praemie_moeglich: true }, { status: 'storniert', betrag_cent: 30000 })).toBe(true);
    expect(praemieFreigebbar({ stufe: 'gebucht' }, { praemie_moeglich: true }, null)).toBe(false);
    expect(praemieFreigebbar({ stufe: 'vier_wochen' }, { praemie_moeglich: false }, null)).toBe(false);
    expect(praemieFreigebbar({ stufe: 'vier_wochen' }, { praemie_moeglich: true }, { status: 'freigegeben', betrag_cent: 30000 })).toBe(false);
  });
});
