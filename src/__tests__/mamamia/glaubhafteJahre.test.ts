// Registry #233 (Martin, 31.12.2026: „nie jemanden zeigen, der irgendwie mehr als 25 Jahre Erfahrung hat … plausibel zum Alter“).
import { describe, expect, it } from 'vitest';
import { glaubhafteJahre as portal, JAHRE_HOECHSTENS } from '../../lib/mamamia/badge';
import { mapCaregiverToNurse } from '../../lib/mamamia/mappers';
import { rankComparator } from '../../lib/mamamia/matchingsRanking';
import { glaubhafteJahre as server } from '../../../supabase/functions/_shared/erfahrung';
import { glaubhafteJahre as wartendeMails, mKraftFakten } from '../../../project 3/supabase/functions/send-scheduled-emails/mailBausteine';
import { glaubhafteJahre as sofortMails } from '../../../project 3/lib/mail-bausteine';

const JETZT = { nowIso: '2026-12-31T09:00:00Z', nowYear: 2026 };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const kraft = (o: Record<string, unknown>): any => ({
  id: 1, first_name: 'Test', last_name: 'Muster', gender: 'female', year_of_birth: null, birth_date: null,
  germany_skill: 'level_3', care_experience: null, care_experience_outside_de: null, available_from: null,
  last_contact_at: null, last_login_at: null, is_active_user: null, hp_total_jobs: 0, hp_total_days: 0,
  hp_avg_mission_days: 0, avatar_retouched: null, ...o,
});

describe('glaubhafteJahre', () => {
  it('zeigt höchstens 25 Jahre', () => {
    expect(portal(38, 59)).toBe(25);
    expect(portal(33, 54)).toBe(25);
    expect(portal(25, 60)).toBe(25);
    expect(portal(24, 60)).toBe(24);
  });
  it('lässt eine Zahl weg, die nicht zum Alter passt', () => {
    expect(portal(12, 30)).toBe(12);
    expect(portal(13, 30)).toBe(0);
    expect(portal(45, 60)).toBe(0);
  });
  it('ohne brauchbares Alter ist mehr als 25 nicht prüfbar und entfällt', () => {
    expect(portal(54, 0)).toBe(0);
    expect(portal(54, null)).toBe(0);
    expect(portal(26, 2)).toBe(0);
    expect(portal(25, null)).toBe(25);
    expect(portal(7, undefined)).toBe(7);
  });
  it('fehlende oder kaputte Zahl ist 0', () => {
    for (const j of [null, undefined, 0, -3, NaN]) expect(portal(j, 50)).toBe(0);
  });
  it('ändert eine schon geprüfte Zahl nicht mehr', () => {
    for (let a = 0; a <= 90; a++) for (let j = 0; j <= 70; j++) expect(portal(portal(j, a), a)).toBe(portal(j, a));
  });
  it('rechnet im Portal, in den Server-Funktionen und in beiden Mail-Wegen gleich', () => {
    for (let a = -1; a <= 110; a++) for (let j = -1; j <= 70; j++) {
      const soll = portal(j, a);
      expect([server(j, a), wartendeMails(j, a), sofortMails(j, a)]).toEqual([soll, soll, soll]);
      expect(soll).toBeLessThanOrEqual(JAHRE_HOECHSTENS);
    }
  });
});

describe('im Kundenportal', () => {
  it('54 Jahre ohne Alter: keine Jahre auf der Karte', () => {
    expect(mapCaregiverToNurse(kraft({ care_experience: '34', care_experience_outside_de: 20 }), JETZT).experienceYears).toBe(0);
  });
  it('38 Jahre mit 59: auf der Karte stehen 25', () => {
    expect(mapCaregiverToNurse(kraft({ care_experience: '19', care_experience_outside_de: 19, year_of_birth: 1967 }), JETZT).experienceYears).toBe(25);
  });
  it('eine unglaubwürdige Zahl steht nicht mehr oben in der Liste', () => {
    const m = (id: number, o: Record<string, unknown>) => ({ id, caregiver: kraft({ id, ...o }) });
    const liste = [m(1, { care_experience: '54' }), m(2, { care_experience: '8', year_of_birth: 1975 })];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((liste as any[]).sort(rankComparator(new Date(JETZT.nowIso))).map((x) => x.id)).toEqual([2, 1]);
  });
});

describe('in den Mails', () => {
  it('eine wartende Mail mit alter Zahl zeigt die geprüfte', () => {
    expect(mKraftFakten({ jahre: 38, alter: 59, deutsch: 'Gut' })).toEqual(['25 Jahre Erfahrung', 'Deutsch Gut']);
    expect(mKraftFakten({ jahre: 54, alter: null, deutsch: 'Gut' })).toEqual(['Deutsch Gut']);
  });
});
