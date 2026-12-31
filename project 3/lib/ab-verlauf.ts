/**
 * Texte für die Seite /admin/tests: was als Nächstes getestet wird und was früher schon war (Registry #232).
 * Die Zahlen stehen nicht hier, sie kommen aus der Datenbank (lib/ab-auswertung.ts). Endet ein Test, kommt er hierher.
 */
import type { Seite } from './ab-auswertung';

export type Idee = { titel: string; warum: string; heute: string; neu: string; dauer: string; umfang: string };
const RECHNER = { dauer: '7 Tage', umfang: 'ca. 430 Besucher' };
const KONTAKT = { dauer: 'höchstens 14 Tage', umfang: 'ca. 380 Besucher' };
const PORTAL = { dauer: 'höchstens 28 Tage', umfang: 'ca. 170 Kunden' };

export const NAECHSTE: Record<Seite, Idee[]> = {
  start: [
    { titel: 'Die grüne Zeile unter dem Knopf', warum: 'Dass es nichts kostet, steht heute erst weit unten auf der Seite.', heute: 'Passende Pflegekräfte sofort verfügbar', neu: '8 kurze Fragen · kostenlos & unverbindlich', ...RECHNER },
    { titel: 'Die Bewertungen direkt unter den Knopf', warum: 'Sie stehen heute unter den vier Vorteilen, weit weg vom Knopf.', heute: '4,9 von 5 unter den vier Vorteilen', neu: '4,9 von 5 direkt unter dem Knopf', ...RECHNER },
  ],
  kontakt: [
    { titel: 'Feldnamen dunkel über die Felder', warum: 'Heute stehen sie blassgrau im Feld und verschwinden beim Tippen.', heute: '„Ihr Name“ blassgrau im Feld', neu: '„Ihr Name“ dunkel über dem Feld', ...KONTAKT },
    { titel: '„Auf Wunsch“ unter dem Formular streichen', warum: 'Es macht das Profil zur Nebensache. Genau das Profil ist unser Ziel.', heute: 'Auf Wunsch: Pflegesituation kurz beschreiben, dann bewerben sich passende Pflegekräfte bei Ihnen.', neu: 'Beschreiben Sie kurz, welche Hilfe benötigt wird. Danach können sich passende Pflegekräfte bei Ihnen bewerben.', ...KONTAKT },
  ],
  portal: [
    { titel: 'Die erste Frage statt des grünen Knopfs', warum: 'Wenn die neue Fassung gewinnt: Wer schon eine Antwort getippt hat, macht eher weiter.', heute: 'Knopf „Bewerbungen erhalten“ über den Pflegekräften', neu: 'Die erste Frage steht dort zum Antippen', ...PORTAL },
    { titel: 'Drei oder fünf Pflegekräfte', warum: 'Der Test jetzt ändert mehrere Dinge zusammen. Danach prüfen wir einzeln, was davon geholfen hat.', heute: 'Drei Pflegekräfte', neu: 'Fünf Pflegekräfte', ...PORTAL },
  ],
};

/** Frühere Tests. `tage` füllt die Route, wo die Zahlen je Tag noch in der Datenbank liegen. */
export const FRUEHER: Record<Seite, { schluessel: string; titel: string; zeitraum: string; urteil: string; satz: string }[]> = {
  start: [{ schluessel: 'pria', titel: 'Mit Chat statt ohne Chat', zeitraum: '29. August bis 12. September 2026', urteil: 'Original bleibt', satz: 'Ohne Chat fragten 5,0 von 100 Besuchern an, mit Chat 5,7. Der Unterschied war zu klein, und über den Chat selbst kam in drei Wochen eine einzige Anfrage. Deshalb blieb die Seite ohne Chat.' }],
  kontakt: [{ schluessel: 'stufen', titel: 'Kontaktdaten in drei Schritten statt auf einer Seite', zeitraum: '19. bis 24. September 2026', urteil: 'Original bleibt', satz: 'So viele von 100 Besuchern, die den Rechner starten, haben später ein fertiges Profil. Anfragen kamen auf beiden Seiten gleich viele.' }],
  portal: [{ schluessel: 'satz', titel: 'Neuer Satz über den Pflegekräften', zeitraum: '31. Dezember 2026', urteil: 'Ersetzt', satz: '„Damit sie sich bei Ihnen bewerben können, ergänzen Sie bitte noch Ihre Angaben.“ Der Test lief nur wenige Stunden. Dann haben wir ihn gegen den größeren Test mit der ganzen neuen Fassung getauscht. Eine Aussage gibt es nicht.' }],
};

export const OHNE_TEST_GEAENDERT: Record<Seite, [string, string][]> = {
  start: [['18.11.2026', 'Startseite am Computer neu'], ['09.11.2026', 'Startseite im neuen Look'], ['02.11.2026', 'Überschrift „Passende Pflegekräfte sofort finden.“'], ['12.09.2026', 'Bestpreisgarantie auf der Startseite']],
  kontakt: [['10.10.2026', 'Kontaktseite neu'], ['19.09.2026', 'Preis wieder nach den Kontaktdaten'], ['17.09.2026', 'Preis vor den Kontaktdaten']],
  portal: [['28.12.2026', 'Hinweis an der Liste der Pflegekräfte'], ['14.11.2026', 'Pflegekräfte mit Foto zuerst'], ['13.11.2026', 'Seite vor dem Speichern neu'], ['08.11.2026', 'Pflegekräfte stehen zuerst'], ['10.10.2026', 'Einstieg wieder wie im September'], ['06.10.2026', 'Einstieg kompakter'], ['24.09.2026', 'Formular und Angebotsseite im neuen Look'], ['07.09.2026', 'Kopf der Seite neu']],
};
