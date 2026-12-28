/* Bewerbungsformulare aus den Facebook-Anzeigen: Texte, Fragen und Prüfung (Registry #218).
 * Wortlaut freigegeben von Martin 28.12.2026. Pur (kein Next/React) — Root-Vitest importiert es direkt. */
import type { Bewerbung } from './bewerbung-mails';

export interface Frage { frage: string; kurz: string; art: 'eine' | 'mehrere' | 'text'; optionen?: string[]; platzhalter?: string }
export interface Stelle {
  slug: string; sprache: 'de' | 'pl'; stelle: string; titel: string; einleitung: string; einleitungFett: string;
  /** Fragen je Seite; auf der letzten Seite folgen die Kontaktfelder. */
  seiten: Frage[][];
  t: { name: string; telefon: string; email: string; weiter: string; zurueck: string; absenden: string; sendet: string;
    datenschutz: string; datenschutzLink: string; danke: string; dankeText: string;
    fWahl: string; fText: string; fTelefon: string; fEmail: string; fSenden: string; fLimit: string };
}

export const STELLEN: Record<string, Stelle> = {
  vertriebspartner: {
    slug: 'vertriebspartner', sprache: 'de', stelle: 'Vertriebspartner Deutschland', titel: 'Vertriebspartner werden',
    einleitung: 'Du gewinnst Kunden für Primundus in deiner Region. Wir stellen die Betreuungskräfte und kümmern uns um alles Weitere.<br>',
    einleitungFett: 'Selbstständig, ohne Franchise.',
    seiten: [
      [
        { frage: 'Wie viel Erfahrung hast du im Vertrieb?', kurz: 'Vertriebserfahrung', art: 'eine', optionen: ['Noch keine', 'Unter 2 Jahre', '2 bis 5 Jahre', 'Über 5 Jahre'] },
        { frage: 'Wie bist du aktuell beruflich tätig?', kurz: 'Aktuell tätig', art: 'eine', optionen: ['Selbstständig', 'Angestellt', 'Beides', 'Nichts davon'] },
        { frage: 'Kennst du dich mit Pflege aus?', kurz: 'Kennt sich mit Pflege aus', art: 'eine', optionen: ['Ja, beruflich', 'Ja, aus der Familie', 'Noch nicht'] },
      ],
      [
        { frage: 'Wie möchtest du deine ersten Kunden gewinnen? Du kannst mehrere Antworten wählen.', kurz: 'Erste Kunden über', art: 'mehrere', optionen: ['Eigenes Netzwerk', 'Persönliche Empfehlungen', 'Partner vor Ort', 'Social Media und Internet', 'Weiß ich noch nicht'] },
        { frage: 'In welcher Region möchtest du starten?', kurz: 'Region', art: 'text', platzhalter: 'z. B. Raum Köln' },
        { frage: 'Wie viele Stunden pro Woche kannst du investieren?', kurz: 'Stunden pro Woche', art: 'eine', optionen: ['Unter 10', '10 bis 20', '21 bis 30', 'Über 30'] },
      ],
      [],
    ],
    t: {
      name: 'Vor- und Nachname', telefon: 'Telefon', email: 'E-Mail', weiter: 'Weiter', zurueck: 'Zurück', absenden: 'Jetzt bewerben', sendet: 'Wird gesendet …',
      datenschutz: 'Wir nutzen deine Daten nur für deine Bewerbung als Vertriebspartner. Verantwortlich: PRIMUNDUS Sp. z o.o., ul. Poznańska 21/48, 00-685 Warszawa.', datenschutzLink: 'Datenschutz',
      danke: 'Danke für deine Bewerbung!', dankeText: 'Wir rufen dich an und besprechen, wie die Partnerschaft aussehen kann.',
      fWahl: 'Bitte wähle eine Antwort.', fText: 'Bitte fülle dieses Feld aus.', fTelefon: 'Bitte gib deine vollständige Telefonnummer ein.', fEmail: 'Bitte gib eine gültige E-Mail-Adresse ein.',
      fSenden: 'Das hat nicht geklappt. Bitte versuche es noch einmal.', fLimit: 'Deine Bewerbung haben wir schon. Fragen? Schreib an info@primundus.de.',
    },
  },
  'obsluga-agencji': {
    slug: 'obsluga-agencji', sprache: 'pl', stelle: 'Agenturbetreuer Polen', titel: 'Obsługa agencji opieki po niemiecku',
    einleitung: 'Praca zdalna. Twoi klienci to agencje opieki.<br>6 krótkich pytań. ', einleitungFett: 'CV? Później.',
    seiten: [
      [
        { frage: 'Jak dobrze mówisz po niemiecku?', kurz: 'Deutsch', art: 'eine', optionen: ['Bardzo dobrze, swobodnie rozmawiam przez telefon', 'Dobrze, z drobnymi błędami', 'Średnio, więcej rozumiem, niż mówię', 'Dopiero się uczę'] },
        { frage: 'Jakie masz doświadczenie w sprzedaży lub obsłudze klienta?', kurz: 'Erfahrung Vertrieb/Kundenbetreuung', art: 'eine', optionen: ['Jeszcze żadnego, ale chcę zacząć', 'Poniżej roku', '1–3 lata', 'Ponad 3 lata'] },
        { frage: 'Znasz branżę opieki całodobowej?', kurz: 'Kennt die 24-Stunden-Pflege', art: 'eine', optionen: ['Tak, zawodowo lub prywatnie', 'Znam temat ogólnie', 'Jeszcze nie'] },
      ],
      [
        { frage: 'Z jakich narzędzi już korzystasz? Możesz zaznaczyć kilka odpowiedzi.', kurz: 'Nutzt schon', art: 'mehrere', optionen: ['CRM (np. HubSpot, Pipedrive, Salesforce)', 'Portale i aplikacje dla klientów', 'Wideorozmowy i prezentacje online', 'Narzędzia AI (np. ChatGPT)', 'Z żadnego z powyższych'] },
        { frage: 'W zespole pojawia się nowe narzędzie. Co robisz?', kurz: 'Umgang mit neuen Werkzeugen', art: 'eine', optionen: ['Klikam i sprawdzam, jak działa', 'Najpierw zaglądam do instrukcji', 'Wolę krótkie demo, potem próbuję samodzielnie'] },
      ],
      [
        { frage: 'Kiedy możesz zacząć?', kurz: 'Kann anfangen', art: 'eine', optionen: ['Od zaraz', 'W ciągu 4 tygodni', 'Za 1–3 miesiące', 'Później'] },
      ],
    ],
    t: {
      name: 'Imię i nazwisko', telefon: 'Telefon', email: 'E-mail', weiter: 'Dalej', zurueck: 'Wstecz', absenden: 'Aplikuj teraz', sendet: 'Wysyłanie…',
      datenschutz: 'Twoje dane wykorzystamy tylko w tej rekrutacji. Administrator: PRIMUNDUS Sp. z o.o., ul. Poznańska 21/48, 00-685 Warszawa.', datenschutzLink: 'Ochrona danych',
      danke: 'Dzięki za odpowiedzi!', dankeText: 'Przeczytamy je i zadzwonimy do ciebie. Część rozmowy będzie po niemiecku.',
      fWahl: 'Wybierz odpowiedź.', fText: 'Wypełnij to pole.', fTelefon: 'Podaj pełny numer telefonu.', fEmail: 'Podaj prawidłowy adres e-mail.',
      fSenden: 'Nie udało się wysłać. Spróbuj jeszcze raz.', fLimit: 'Mamy już twoje zgłoszenie. Masz pytanie? Napisz na info@primundus.de.',
    },
  },
};

/** Stelle zu einem Adressteil; nur eigene Schlüssel („constructor" ist keine Stelle). */
export const stelleZu = (slug: unknown): Stelle | undefined =>
  typeof slug === 'string' && Object.prototype.hasOwnProperty.call(STELLEN, slug) ? STELLEN[slug] : undefined;

export const emailOk = (e: string) => e.length <= 200 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(e);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const;

/** Wählbare Nummer für den Anruf-Knopf: ohne Vorwahl eingetippte Nummern bekommen die des Landes. */
export function telLink(roh: string, sprache: 'de' | 'pl'): string {
  const plus = roh.trim().startsWith('+');
  const z = roh.replace(/\D/g, '');
  if (plus) return `+${z}`;
  if (z.startsWith('00')) return `+${z.slice(2)}`;
  if (sprache === 'pl') return z.length === 9 ? `+48${z}` : z.length === 11 && z.startsWith('48') ? `+${z}` : z;
  return z.startsWith('0') ? `+49${z.slice(1)}` : z.startsWith('49') && z.length >= 11 ? `+${z}` : z;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Eingaben des Browsers prüfen. Auswahlfragen kommen als Nummern der Antworten, nie als Text. null = ungültig. */
export function lesen(body: any, s: Stelle): { id: string; b: Bewerbung; utm: Record<string, string> } | null {
  if (!body || typeof body.id !== 'string' || !UUID.test(body.id) || !Array.isArray(body.antworten)) return null;
  const antworten: [string, string][] = [];
  const fragen = s.seiten.flat();
  for (let i = 0; i < fragen.length; i++) {
    const f = fragen[i], a = body.antworten[i];
    if (f.art === 'text') {
      const w = text(a, 120);
      if (!w) return null;
      antworten.push([f.kurz, w]);
      continue;
    }
    if (!Array.isArray(a) || !a.length || (f.art === 'eine' && a.length !== 1)) return null;
    if (a.some((n) => !Number.isInteger(n) || n < 0 || n >= f.optionen!.length) || new Set(a).size !== a.length) return null;
    antworten.push([f.kurz, a.map((n: number) => f.optionen![n]).join(', ')]);
  }
  const name = text(body.name, 80), telefon = text(body.telefon, 40), email = text(body.email, 201).toLowerCase();
  const ziffern = telefon.replace(/\D/g, '').length;
  if (name.length < 2 || !/^\+?[\d ()/.-]+$/.test(telefon) || ziffern < 8 || ziffern > 15 || !emailOk(email)) return null;
  const utm: Record<string, string> = {};
  for (const k of UTM) { const w = text(body.utm?.[k], 120); if (w) utm[k] = w; }
  return { id: body.id.toLowerCase(), utm, b: { name, telefon, telLink: telLink(telefon, s.sprache), email, antworten, region: antworten.find(([k]) => k === 'Region')?.[1] } };
}
