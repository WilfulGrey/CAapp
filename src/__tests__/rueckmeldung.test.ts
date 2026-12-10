import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ANLAESSE,
  anlassAus,
  ausloeserAus,
  herkunftAus,
  istAutomat,
  istOffen,
  KNOEPFE,
  KNOPF_WIEDER_OEFFNEN,
  knopfAus,
  MAIL_HERKUNFT,
  PREIS_ANLAESSE,
  quelleAus,
  SPAETER_ANLAESSE,
  teamMail,
  WANN,
  wannAus,
  wiedervorlageTermin,
  type TeamInfo,
} from '../../project 3/lib/rueckmeldung';

// Registry #72 (Martin 14./15.09.2026): Die Knöpfe der Abschiedsmail führen auf
// /rueckmeldung — Termin statt Abschied, Grund + Angebot, Abmelden nur klein.

describe('Eingaben nur aus festen Listen', () => {
  it('Knöpfe, Gründe, Termine', () => {
    expect(knopfAus('interesse')).toBe('interesse');
    expect(anlassAus('zu-teuer')).toBe('zu-teuer');
    expect(wannAus('1m')).toBe('1m');
  });
  it('alles andere ist null, auch geerbte Objekt-Schlüssel', () => {
    for (const w of ['', 'toString', '__proto__', 'constructor', 'ZU-TEUER', null, undefined, 3]) {
      expect(knopfAus(w)).toBeNull();
      expect(anlassAus(w)).toBeNull();
      expect(wannAus(w)).toBeNull();
    }
  });
  it('Preis-Gründe zeigen die Bestpreisgarantie, Familie/Heim bieten 3 Monate an', () => {
    expect([...PREIS_ANLAESSE].sort()).toEqual(['anderer-anbieter', 'zu-teuer']);
    expect([...SPAETER_ANLAESSE].sort()).toEqual(['familie', 'pflegeheim']);
    expect(Object.keys(ANLAESSE)).toContain('nicht-mehr-noetig');
  });
});

describe('istOffen', () => {
  it('nur offene Anfragen werden pausiert oder abgemeldet', () => {
    for (const s of ['angebot_requested', 'info_requested', 'manuell_pruefen']) expect(istOffen(s)).toBe(true);
    for (const s of ['vertrag_abgeschlossen', 'betreuung_beauftragt', 'folge_einsatz', 'nicht_interessiert', '', null, undefined]) {
      expect(istOffen(s)).toBe(false);
    }
  });
});

describe('wiedervorlageTermin', () => {
  it('rechnet vom Berliner Kalendertag und landet um 08:00 UTC', () => {
    // 15.09. 23:30 Berlin = 21:30 UTC — der Berliner Tag zählt, nicht der UTC-Tag.
    const t = wiedervorlageTermin(new Date('2026-09-15T21:30:00Z'), '1m');
    expect(t.datum).toBe('2026-10-15');
    expect(t.iso).toBe('2026-10-15T08:00:00.000Z');
    expect(t.text).toBe('15. Oktober');
  });
  it('kurz nach Mitternacht Berlin gilt schon der neue Tag', () => {
    const t = wiedervorlageTermin(new Date('2026-09-15T22:30:00Z'), '2w'); // 16.09. 00:30 Berlin
    expect(t.datum).toBe('2026-09-30');
  });
  it('Monatswechsel und Jahreswechsel', () => {
    expect(wiedervorlageTermin(new Date('2026-11-20T10:00:00Z'), '3m').text).toBe('19. Februar');
    expect(WANN['3m'].tage).toBe(91);
  });
});

describe('teamMail', () => {
  const basis: TeamInfo = {
    aktion: 'stoppen',
    kunde: 'Erika <b>Muster</b>',
    email: 'erika@example.de',
    telefon: '0170 1234567',
    quelle: 'rechner',
    adminUrl: 'https://kostenrechner.primundus.de/admin/leads/l-1',
    knopf: 'nicht-relevant',
    anlass: 'zu-teuer',
    statusVorher: 'angebot_requested',
    offen: true,
    mailsGestoppt: 2,
  };

  it('Abmeldung nennt Grund, Folge und Admin-Link, escaped den Namen', () => {
    const m = teamMail(basis);
    expect(m.subject).toContain('Abgemeldet');
    expect(m.text).toContain('Grund: Es ist uns zu teuer.');
    expect(m.text).toContain('2 geplante Mails sind gestoppt');
    expect(m.html).toContain(`href="${basis.adminUrl}"`);
    expect(m.html).not.toContain('<b>Muster</b>');
  });

  it('Wiedervorlage nennt Termin und wie das Team sie abbricht', () => {
    const m = teamMail({ ...basis, aktion: 'pausieren', knopf: 'aktuell-nicht', anlass: null, wann: '1m', datumText: '15. Oktober' });
    expect(m.subject).toBe('Wiedervorlage: Erika <b>Muster</b> am 15. Oktober');
    expect(m.text).toContain('„In 1 Monat“');
    expect(m.text).toContain('„Nicht interessiert“ klicken');
  });

  it('Preis-Einwand fordert zum Anruf auf und sagt, dass noch nicht abgemeldet ist', () => {
    const m = teamMail({ ...basis, aktion: 'grund' });
    expect(m.subject).toContain('Preis-Einwand');
    expect(m.text).toContain('NICHT abgemeldet');
  });

  it('Rückruf ohne Telefonnummer bittet um Mail', () => {
    expect(teamMail({ ...basis, aktion: 'rueckruf', telefon: '' }).text).toContain('Keine Telefonnummer');
  });

  it('gebuchte Kunden: Status NICHT geändert', () => {
    const m = teamMail({ ...basis, offen: false, statusVorher: 'betreuung_beauftragt' });
    expect(m.text).toContain('NICHT geändert');
    expect(m.text).not.toContain('gestoppt');
  });

  // Registry #198: Die drei Knöpfe stehen jetzt in der Nachfrage (nachfass_2), die Abschluss-Mail
  // (nachfass_3) hat einen Knopf „Anfrage wieder öffnen". Die Team-Mail nennt die richtige Mail.
  it('nennt die Mail, aus der der Klick kommt', () => {
    expect(teamMail({ ...basis, herkunft: 'nf2' }).text).toContain('über die Nachfrage-Mail („Nicht mehr relevant“) abgemeldet');
    expect(teamMail({ ...basis, aktion: 'pausieren', knopf: 'aktuell-nicht', wann: '1m', datumText: '15. Oktober', herkunft: 'nf2' }).text)
      .toContain('hat in der Nachfrage-Mail „Aktuell nicht, vielleicht später“ geklickt');
    // Links ohne Herkunft stammen aus der Abschiedsmail vor #198.
    expect(teamMail(basis).text).toContain('über die letzte Nachfass-Mail');
    expect(teamMail({ ...basis, aktion: 'rueckruf', knopf: 'interesse', herkunft: 'nf3' }).text)
      .toContain('Knopf „Anfrage wieder öffnen“ in der Abschluss-Mail');
  });

  it('„Ja“ in der Nachfrage: Team erfährt es, die Abschluss-Mail ist gestoppt', () => {
    const m = teamMail({ ...basis, aktion: 'interesse', knopf: 'interesse', anlass: null, herkunft: 'nf2', mailsGestoppt: 1 });
    expect(m.subject).toBe('Interesse: Erika <b>Muster</b>');
    expect(m.text).toContain('hat in der Nachfrage-Mail „Ja, ich habe noch Interesse“ geklickt.');
    expect(m.text).toContain('Die Abschluss-Mail („Zum Abschluss: Danke für Ihre Anfrage“) ist gestoppt.');
    expect(m.text).toContain('Ein Anruf lohnt sich.');
    expect(m.html).not.toContain('<b>Muster</b>');
  });

  it('„Anfrage wieder öffnen“ in der Abschluss-Mail: eigener Betreff, Hinweis bei geschlossenem Status', () => {
    const offen = teamMail({ ...basis, aktion: 'interesse', knopf: 'interesse', anlass: null, herkunft: 'nf3', mailsGestoppt: 0 });
    expect(offen.subject).toBe('Anfrage wieder geöffnet: Erika <b>Muster</b>');
    expect(offen.text).toContain('hat in der Abschluss-Mail „Anfrage wieder öffnen“ geklickt und sucht weiter eine Pflegekraft.');
    expect(offen.text).not.toContain('ist gestoppt');
    expect(offen.text).not.toContain('NICHT geändert');
    const zu = teamMail({ ...basis, aktion: 'interesse', knopf: 'interesse', anlass: null, herkunft: 'nf3', offen: false, statusVorher: 'nicht_interessiert' });
    expect(zu.text).toContain('wurde NICHT geändert');
    expect(zu.text).toContain('„Lead reaktivieren“');
    // Abgemeldet: Der Betreff sagt dem Team, dass es handeln muss (die Seite ändert den Status nicht).
    expect(zu.subject).toBe('Bitte reaktivieren: Erika <b>Muster</b> möchte weitermachen');
    const zuNf2 = teamMail({ ...basis, aktion: 'interesse', knopf: 'interesse', anlass: null, herkunft: 'nf2', offen: false, statusVorher: 'nicht_interessiert' });
    expect(zuNf2.subject).toBe('Bitte reaktivieren: Erika <b>Muster</b> möchte weitermachen');
  });
});

describe('Herkunft der Mail (Registry #198)', () => {
  it('nur nf2 und nf3 gelten, alles andere ist null', () => {
    expect(herkunftAus('nf2')).toBe('nf2');
    expect(herkunftAus('nf3')).toBe('nf3');
    for (const w of ['', 'nf1', 'NF2', 'toString', '__proto__', null, undefined, 2]) expect(herkunftAus(w)).toBeNull();
  });
  it('der Auslöser der Meldung kommt nur aus der festen Liste', () => {
    expect(ausloeserAus('portal')).toBe('portal');
    expect(ausloeserAus('eingabe')).toBe('eingabe');
    expect(ausloeserAus('verlassen')).toBe('verlassen');
    for (const w of ['', 'laden', 'toString', null, undefined, 1]) expect(ausloeserAus(w)).toBeNull();
  });

  it('Browser, die sich als Automat ausweisen, melden nie', () => {
    expect(istAutomat({ webdriver: true, userAgent: 'Mozilla/5.0 (iPhone)' })).toBe(true);
    expect(istAutomat({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/126.0 Safari/537.36' })).toBe(true);
    expect(istAutomat({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' })).toBe(true);
    expect(istAutomat({ userAgent: 'Mozilla/5.0 (compatible; bingbot/2.0)' })).toBe(true);
    // Echte Browser, auch ein Telefon der Marke Cubot (enthält „bot“):
    expect(istAutomat({ webdriver: false, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1' })).toBe(false);
    expect(istAutomat({ userAgent: 'Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 21) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36' })).toBe(false);
    expect(istAutomat({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36' })).toBe(false);
    expect(istAutomat({})).toBe(false);
  });

  it('Ereignisse tragen den Mail-Typ; alte Links ohne Angabe zählen als Abschiedsmail', () => {
    expect(quelleAus('nf2')).toBe('nachfass_2');
    expect(quelleAus('nf3')).toBe('nachfass_3');
    expect(quelleAus(null)).toBe('nachfass_3');
    expect(MAIL_HERKUNFT).toEqual({ nf2: 'nachfass_2', nf3: 'nachfass_3' });
  });
});

describe('Gleichlauf mit der Mail-Funktion', () => {
  const mail = (datei: string) =>
    readFileSync(resolve(__dirname, '../../project 3/supabase/functions/send-scheduled-emails', datei), 'utf8');

  it('die Knopf-Texte der Abschiedsmail sind genau die Labels der Seite', () => {
    const kette = mail('kette.ts');
    for (const [knopf, label] of Object.entries(KNOEPFE)) expect(kette).toContain(`"${knopf}": "${label}"`);
    expect(mail('kundenMails.ts')).toContain('RUECKMELDUNG_KNOEPFE');
  });

  it('die Edge-Funktion kennt dieselben drei Knöpfe und dieselben offenen Status', () => {
    const kette = mail('kette.ts');
    for (const knopf of Object.keys(KNOEPFE)) expect(kette).toContain(`"${knopf}"`);
    for (const s of ['angebot_requested', 'info_requested', 'manuell_pruefen']) expect(kette).toContain(`"${s}"`);
  });

  // Registry #198: Herkunft im Link, Knopf der Abschluss-Mail, und wer antwortet, bekommt sie nicht mehr.
  it('Link-Herkunft und der Knopf „Anfrage wieder öffnen“ laufen gleich', () => {
    const kette = mail('kette.ts');
    expect(kette).toContain('export type RueckmeldungHerkunft = "nf2" | "nf3";');
    expect(kette).toContain('&m=${herkunft}');
    const mails = mail('kundenMails.ts');
    expect(mails).toContain(`export const KNOPF_WIEDER_OEFFNEN = "${KNOPF_WIEDER_OEFFNEN}";`);
    expect(mails).toContain('antwortLinks(k, leadRef, "nf2")');
    expect(mails).toContain('antwortLinks(k, leadRef, "nf3")');
  });

  it('die Seite gibt die Herkunft weiter und meldet das „Ja“ nie beim blossen Laden', () => {
    const seite = readFileSync(resolve(__dirname, '../../project 3/app/rueckmeldung/page.tsx'), 'utf8');
    expect(seite).toContain("herkunftAus(p.get('m'))");
    expect(seite).toContain("aktion: 'interesse'");
    // Gemeldet wird nur an zwei Stellen im Seiten-Effekt: echter Tipp auf „Pflegekräfte ansehen"
    // (zählt sofort) und Verlassen der Seite (nur nach echter Sichtzeit). Beides nie für Automaten.
    expect(seite.match(/\bmelden\('portal'\)|\bmelden\(eingabe \? 'eingabe' : 'verlassen'\)/g)?.length).toBe(2);
    expect(seite.match(/\bmelden\(/g)?.length).toBe(2);
    expect(seite).toContain("ziel.closest('[data-zum-portal]')) melden('portal');");
    expect(seite).toContain("if ((eingabe || touch) && gesehenMs() > 1500) melden(eingabe ? 'eingabe' : 'verlassen');");
    expect(seite).toContain('if (istAutomat(navigator)) return;');
    // Die Sichtzeit zählt nur, solange die Seite zu sehen ist (kein Hintergrund-Tab, kein Vorladen).
    expect(seite).toContain("let sichtbarAb: number | null = document.visibilityState === 'visible' ? Date.now() : null;");
    // Nur echte Eingaben zählen, nichts, was ein Skript auf der Seite auslöst.
    expect(seite).toContain('if (e.isTrusted) eingabe = true;');
    expect(seite).toContain('if (!e.isTrusted) return;');
    // `scroll` ist kein Zeichen: Scrollen per Skript gilt dem Browser ebenfalls als echt.
    expect(seite).toContain("const ZEICHEN = ['pointerdown', 'keydown', 'touchstart', 'mousemove', 'wheel'];");
    // Wer „Rückruf anfordern" tippt, löst keine zweite Team-Mail aus …
    expect(seite).toContain('if (interesseGemeldet.current || rueckrufGetippt.current) return;');
    // … und scheitert der Rückruf, geht wenigstens das Interesse raus (sonst käme die Abschluss-Mail).
    const rueckruf = seite.slice(seite.indexOf('const rueckruf = async () => {'), seite.indexOf('const grundWaehlen'));
    expect(rueckruf).toContain("if (knopf === 'interesse' && token && !interesseGemeldet.current) {");
    expect(rueckruf).toContain("interesseSenden({ token, knopf, herkunft, ausloeser: 'eingabe' });");
    // Nimmt der Browser den Beacon nicht an oder wirft er, geht dieselbe Meldung per fetch raus.
    const senden = seite.slice(seite.indexOf('function interesseSenden('), seite.indexOf('export default function RueckmeldungPage()'));
    expect(senden.match(/perFetch\(\);/g)?.length).toBe(2);
    expect(seite).toContain("{herkunft === 'nf3' ? 'Ihre Anfrage ist wieder offen. ' : ''}");
  });

  it('wer antwortet, bekommt die Abschluss-Mail nicht mehr; der Status bleibt', () => {
    const route = readFileSync(resolve(__dirname, '../../project 3/app/api/rueckmeldung/route.ts'), 'utf8');
    expect(route).toContain(".eq('email_type', 'nachfass_3')");
    const interesse = route.slice(route.indexOf("if (aktion === 'interesse') {"), route.indexOf("if (aktion === 'rueckruf')"));
    expect(interesse).toContain('abschlussMailCanceln');
    expect(interesse).toContain("event_type: 'kunde_interesse_mail'");
    expect(interesse).not.toContain("from('leads').update");
    // Der Cancel läuft vor der 24-h-Sperre (auch ein zweiter Besuch holt ihn nach) …
    expect(interesse.indexOf('abschlussMailCanceln')).toBeLessThan(interesse.indexOf('letztesEreignis'));
    // … die Sperre gilt nur bei unverändertem Status, und eine Team-Mail, die nicht rausging,
    // sperrt den nächsten Versuch nicht.
    expect(interesse).toContain('const gleicherStand = vorher.status === undefined || vorher.status === statusVorher;');
    expect(interesse).toContain('if (frisch && gleicherStand && !(mailFaellig && vorher.team_mail === false)) return NextResponse.json({ ok: true });');
    // Erst das Ereignis (das Netz der Mail-Funktion sieht die Antwort sofort), dann die Team-Mail;
    // scheitert sie, wird `team_mail: false` nachgetragen.
    expect(interesse.indexOf("event_type: 'kunde_interesse_mail'")).toBeLessThan(interesse.indexOf('await teamSenden()'));
    expect(interesse).toContain("if (mailFaellig && !(await teamSenden()) && ereignis?.id) {");
    expect(interesse).toContain(".update({ metadata: { ...metadata, team_mail: false } })");
    expect(interesse).toContain("...(ausloeser ? { ausloeser } : {}),");
    // „interesse" gibt es nur hinter dem Knopf „Ja" bzw. „Anfrage wieder öffnen".
    expect(route).toContain("if (aktion === 'interesse' && knopf !== 'interesse') return NextResponse.json({ error: 'Knopf passt nicht' }, { status: 400 });");
    const rueckruf = route.slice(route.indexOf("if (aktion === 'rueckruf')"), route.indexOf("if (aktion === 'grund')"));
    expect(rueckruf).toContain('abschlussMailCanceln');
    expect(route).not.toContain("quelle: 'nachfass_3'");
  });

  it('die Mail-Funktion prüft vor der Abschluss-Mail selbst, ob der Kunde geantwortet hat', () => {
    const index = mail('index.ts');
    const block = index.slice(index.indexOf('if (scheduledEmail.email_type === "nachfass_3") {\n          const { data: antworten }'));
    expect(block.slice(0, 900)).toContain('.in("event_type", [...ANTWORT_AUF_NACHFRAGE])');
    expect(block.slice(0, 900)).toContain('abschlussStopp(');
    expect(block.slice(0, 900)).toContain('await zeileAbbrechen(supabase, scheduledEmail, grund);');
    expect(mail('stopRegeln.ts')).toContain('export const ANTWORT_AUF_NACHFRAGE = ["kunde_interesse_mail", "rueckruf_erbeten_mail"] as const;');
  });

  it('die Mail-Funktion kennt den neuen Mail-Typ der Route', () => {
    expect(mail('index.ts')).toContain('email_type === "wiedervorlage"');
    expect(readFileSync(resolve(__dirname, '../../project 3/app/api/rueckmeldung/route.ts'), 'utf8')).toContain("email_type: 'wiedervorlage'");
  });
});
