import { assert, assertEquals } from '@std/assert';
import { GESTRICHENE_MAILS, KETTE_NACH_MAIL1, OFFENE_STATUS, pauseAktiv, rueckmeldungLink } from '../kette.ts';

// Anlass (Martin, 14.09.2026): Die Abschiedsmail (nachfass_3) versprach
// „Falls wir nichts hören, melden wir uns nicht mehr", zwei Tage später kam
// trotzdem profil_nudge_3 („Können wir Sie bei etwas unterstützen?") — seit
// 14.08. bei 34 von 65 Kunden. Die Wechsel-Mail nach 7 Wochen bleibt.

const typen = KETTE_NACH_MAIL1.map(([typ]) => typ);

Deno.test('profil_nudge_3 wird nicht mehr eingeplant und gilt als gestrichen', () => {
  assert(!typen.includes('profil_nudge_3'));
  assert(GESTRICHENE_MAILS.has('profil_nudge_3'));
});

// Registry #167 (Martin 15.11.2026): Die Wechsel-Mail an Tag 49 führte auf einen abgelaufenen Link (Token 14 Tage).
Deno.test('reaktivierung_wechsel wird nicht mehr eingeplant, schon geplante verfallen beim Versand', () => {
  assert(!typen.includes('reaktivierung_wechsel'));
  assert(GESTRICHENE_MAILS.has('reaktivierung_wechsel'));
});

Deno.test('keine gestrichene Mail steht in der Kette', () => {
  for (const typ of typen) assert(!GESTRICHENE_MAILS.has(typ), typ);
});

Deno.test('Kette bleibt sonst unverändert, zeitlich aufsteigend', () => {
  assertEquals(KETTE_NACH_MAIL1, [
    ['profil_nudge_1', 240],
    ['profil_nudge_2', 1680],
    ['warum_primundus', 2880],
    ['nachfass_2', 4320],
  ]);
});

// Registry #72: alle drei Antwortknöpfe führen auf /rueckmeldung. Seit Registry #198 stehen sie in
// der Nachfrage (nachfass_2); der Satz „melde ich mich erst in einigen Wochen wieder" ist entfallen,
// weil nach der Abschluss-Mail keine Mail mehr kommt.
Deno.test('Antwortknöpfe verlinken /rueckmeldung mit Token und Knopf', () => {
  assertEquals(
    rueckmeldungLink('https://kostenrechner.primundus.de', 'abc123XYZ', 'aktuell-nicht'),
    'https://kostenrechner.primundus.de/rueckmeldung?token=abc123XYZ&knopf=aktuell-nicht',
  );
  assertEquals(
    rueckmeldungLink('https://kostenrechner.primundus.de/', 'a b&c', 'interesse'),
    'https://kostenrechner.primundus.de/rueckmeldung?token=a%20b%26c&knopf=interesse',
  );
});

// Registry #198: Der Link sagt, aus welcher Mail der Klick kommt (Team-Mail, Ereignis `quelle`).
Deno.test('Herkunft der Mail hängt als m=nf2 / m=nf3 am Link', () => {
  assertEquals(
    rueckmeldungLink('https://kostenrechner.primundus.de', 'abc123XYZ', 'nicht-relevant', 'nf2'),
    'https://kostenrechner.primundus.de/rueckmeldung?token=abc123XYZ&knopf=nicht-relevant&m=nf2',
  );
  assertEquals(
    rueckmeldungLink('https://kostenrechner.primundus.de', 'abc123XYZ', 'interesse', 'nf3'),
    'https://kostenrechner.primundus.de/rueckmeldung?token=abc123XYZ&knopf=interesse&m=nf3',
  );
});

Deno.test('Pause gilt bis zum Termin, endet früher, wenn der Kunde selbst aktiv wird', () => {
  const jetzt = new Date('2026-09-15T12:00:00Z');
  assert(pauseAktiv('2026-10-15T08:00:00.000Z', jetzt, false));
  assert(!pauseAktiv('2026-10-15T08:00:00.000Z', jetzt, true));
  assert(!pauseAktiv('2026-09-15T08:00:00.000Z', jetzt, false));
  assert(!pauseAktiv(null, jetzt, false));
  assert(!pauseAktiv('kein-datum', jetzt, false));
});

Deno.test('Wiedervorlage nur für offene Anfragen', () => {
  for (const s of ['angebot_requested', 'info_requested', 'manuell_pruefen']) assert(OFFENE_STATUS.has(s), s);
  for (const s of ['nicht_interessiert', 'vertrag_abgeschlossen', 'betreuung_beauftragt', 'folge_einsatz']) assert(!OFFENE_STATUS.has(s), s);
});
