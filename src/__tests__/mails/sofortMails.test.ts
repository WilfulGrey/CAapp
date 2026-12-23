import { describe, it, expect, vi } from 'vitest';

// lib/email.ts zieht über lead-management einen Supabase-Client beim Import (nur Attrappe).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://attrappe.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'attrappe';
});
import {
  getPatientDataSavedEmailTemplate,
  getCaregiverInterestEmailTemplate,
  getApplicationReceivedEmailTemplate,
  getBookingConfirmedEmailTemplate,
  getTokenRegenerationEmailTemplate,
} from '../../../project 3/lib/email';

// Sofort-Mails des Kostenrechners nach der Vorschau v2 (Martin 26.09.2026): Mail D „Ihre
// Suche läuft", A „interessiert sich", B „Neue Bewerbung", C „Buchung bestätigt",
// Zugangslink. Rauchtests: Anrede ohne Vorname, Knopf + Ziel, keine Platzhalter, kein altes
// Vokabular, klein genug für Gmail (102 KB).

const PORTAL = 'https://kundenportal.primundus.de/?token=tok&job=u1';
const lead = { id: 'l1', email: 'k@example.com', vorname: 'Anna', nachname: 'Müller', anrede_text: 'Frau', token: 'tok' } as any;
// Vorname bekannt, Nachname fehlt: früher „Guten Tag Anna", jetzt nur „Guten Tag" (nie der Vorname).
const ohneAnrede = { ...lead, anrede_text: null, vorname: 'Anna', nachname: '' };
const B = { schnitt: '4,9', anzahl: 126 };
const cg = { name: 'Maria K.', age: 62, germanLevel: 'Gut', yearsExperience: 6, einsatzCount: 14, photoUrl: 'cid:x@p', aboutText: 'Maria ist ruhig & einfühlsam.' };
const offer = { salary: 3050, arrivalAt: '2026-10-15', departureAt: '2026-12-10', arrivalFee: 125, departureFee: 125 };
const sichtbar = (h: string) => h.replace(/<(style|head)[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<div style="display:none[^>]*>[^<]*<\/div>/, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

function pruefe(name: string, t: { subject: string; html: string; text: string }, knopf: string, link: string) {
  expect(t.html, name).toContain('Guten Tag Frau Müller,');
  expect(t.text, name).toContain('Guten Tag Frau Müller,');
  expect(t.html, `${name}: Knopf`).toContain(`>${knopf}</a>`);
  expect(t.html, `${name}: Link`).toContain(link);
  expect(t.text, `${name}: Link im Text`).toContain(link);
  for (const f of [t.html, t.text, t.subject]) expect(f, name).not.toMatch(/undefined|NaN|\[object Object\]/);
  const s = sichtbar(t.html);
  for (const w of ['Kostenrechner', 'Betreuungskräfte', '4–7', 'in Ruhe', 'Keine Vertragsbindung', 'Hallo ', 'vervollständig', 'Bewerbungen anfragen']) {
    expect(s.includes(w) || t.text.includes(w), `${name}: „${w}"`).toBe(false);
  }
  expect(t.html.length, name).toBeLessThan(90_000);
}

describe('Sofort-Mails (Vorschau v2)', () => {
  it('D: Ihre Suche läuft', () => {
    const t = getPatientDataSavedEmailTemplate(lead, PORTAL, B);
    pruefe('D', t, 'Stand Ihrer Suche ansehen', PORTAL);
    expect(t.subject).toBe('Ihre Suche läuft – das passiert jetzt');
    for (const s of ['Ihre Suche läuft', 'Stand heute', 'Pflegesituation beschrieben', 'Mit einer schnellen Zusage sichern Sie sich Ihre Pflegekraft.', 'ab 3 Tagen nach Ihrer Zusage', 'Mein Tipp:']) {
      expect(sichtbar(t.html)).toContain(s);
    }
    // Registry #197 (Martin 09.12.2026): keine Reservierung, keine Frist.
    expect(t.html).toContain('Jede Bewerbung kommt per E-Mail. Mit Ihrer Zusage ist die Pflegekraft gebucht.');
    for (const f of [t.html, t.text]) expect(f).not.toMatch(/reserviert|72 Stunden/);
  });

  it('A: interessiert sich — einladen, Über-Text escaped', () => {
    const t = getCaregiverInterestEmailTemplate(lead, cg, PORTAL, B);
    pruefe('A', t, 'Maria zur Bewerbung einladen', PORTAL);
    expect(t.subject).toBe('Maria interessiert sich für Ihre Anfrage');
    expect(t.html).toContain(`${PORTAL}&amp;goto=matches`.replace('&amp;', '&'));
    expect(t.html).toContain('ruhig &amp; einfühlsam');
    expect(sichtbar(t.html)).toContain('Sie können natürlich auch weitere Pflegekräfte einladen');
    // ohne Über-Text kein leerer Abschnitt
    expect(getCaregiverInterestEmailTemplate(lead, { ...cg, aboutText: undefined }, PORTAL, B).html).not.toContain('Über Maria');
  });

  it('B: Neue Bewerbung — Karte, Angebot prüfen, Punkte, Konditionen', () => {
    const t = getApplicationReceivedEmailTemplate(lead, cg, PORTAL, offer, B);
    pruefe('B', t, 'Angebot prüfen', `${PORTAL}&view=application`);
    expect(t.subject).toBe('Pflegekraft Maria hat sich bei Ihnen beworben');
    const s = sichtbar(t.html);
    // Registry #197 (Martin 09.12.2026): ohne Reservierung und Frist; „schnelle Antwort, um die Pflegekraft zu sichern“.
    for (const f of [t.html, t.text, t.subject]) expect(f).not.toMatch(/reserviert|Reservierung|72 Stunden|andere Familie|anderen Familie/);
    expect(t.text).toContain('SIE HABEN EINE AKTIVE BEWERBUNG\n\nMaria K. hat sich auf Ihre Anfrage zur 24-Stunden-Pflege beworben und kann am 15. Oktober anreisen.');
    // Ohne Anreisedatum fällt nur der Halbsatz weg.
    const ohneAnreise = getApplicationReceivedEmailTemplate(lead, cg, PORTAL, { ...offer, arrivalAt: null } as any, B);
    expect(sichtbar(ohneAnreise.html)).toContain('Maria K. hat sich auf Ihre Anfrage zur 24-Stunden-Pflege beworben. Prüfen Sie ihr Angebot im Portal');
    for (const x of ['Sie haben eine aktive Bewerbung', 'Maria K. hat sich auf Ihre Anfrage zur 24-Stunden-Pflege beworben und kann am 15. Oktober anreisen. Prüfen Sie ihr Angebot im Portal und sagen Sie dort zu oder ab. Mit einer schnellen Zusage sichern Sie sich Maria als Pflegekraft.', '102 € / Tag', '15.10.2026 – 10.12.2026', 'Reisekosten à 125 €',
      'Keine Vermittlungsgebühr', 'Kein Vertrag vor Ihrer Auswahl', 'Täglich kündbar, taggenau abgerechnet', 'Bestpreisgarantie', '4,9 von 5', '3.050 €', 'doppelter Tagessatz']) {
      expect(s, x).toContain(x);
    }
    expect(t.html).toContain('Anreise ab 15. Oktober, 3.050 € im Monat. Sagen Sie schnell zu, dann ist Maria für Sie gebucht.');
    // ohne Konditionen: Mail steht trotzdem, ohne Zahlen
    const leer = getApplicationReceivedEmailTemplate(lead, cg, PORTAL, undefined, B);
    pruefe('B leer', leer, 'Angebot prüfen', 'view=application');
    expect(sichtbar(leer.html)).not.toContain('€ / Tag');
  });

  it('C: Buchung bestätigt — „im Anhang" nur mit Vertrag', () => {
    const mit = getBookingConfirmedEmailTemplate(lead, cg, PORTAL, B, true);
    pruefe('C', mit, 'Nächste Schritte ansehen', PORTAL);
    expect(mit.subject).toBe('Buchung bestätigt – so geht es jetzt weiter');
    expect(sichtbar(mit.html)).toContain('Ihren Vertrag finden Sie im Anhang.');
    const ohne = getBookingConfirmedEmailTemplate(lead, cg, PORTAL, B, false);
    expect(ohne.html + ohne.text).not.toContain('im Anhang');
    expect(sichtbar(mit.html)).not.toMatch(/unverbindlich/i);
  });

  // Registry #195 (Martin 09.12.2026: „in den mails steht noch oft die alte optik und auch NEU bei uns etc. Das muss
  // angepasst werden auf das vom kundenportal mit Jahre Erfahrung und optik“). Vorher: beiger Kasten mit Stufe
  // („Elite“, „Neu bei uns“), „N Einsätze bei uns“, „Berufserfahrung“ und „Profil ansehen ›“.
  it('A, B, C: Pflegekraft wie die Zeile im Kundenportal, nichts vom alten Kasten', () => {
    const mails = {
      A: getCaregiverInterestEmailTemplate(lead, cg, PORTAL, B),
      B: getApplicationReceivedEmailTemplate(lead, cg, PORTAL, offer, B),
      C: getBookingConfirmedEmailTemplate(lead, cg, PORTAL, B, true),
      'ohne Einsätze': getCaregiverInterestEmailTemplate(lead, { ...cg, einsatzCount: 0, yearsExperience: undefined }, PORTAL, B),
    };
    for (const [name, t] of Object.entries(mails)) {
      const s = sichtbar(t.html);
      for (const altesWort of ['Elite', 'Stammkraft', 'Bewährt', 'Neu bei uns', 'Einsätze bei uns', 'Einsatz bei uns', 'Berufserfahrung']) {
        expect(s.includes(altesWort) || t.text.includes(altesWort), `${name}: „${altesWort}“`).toBe(false);
      }
      expect(t.html, name).not.toContain('width:9px;height:9px');
      expect(t.html, name).not.toContain('Profil ansehen&nbsp;&rsaquo;');
      // „Profil ansehen“ als umrandeter Knopf (Martin 09.12.2026: „nur umrandet … mit Mouse over … füllbar“), genau einer.
      expect(t.html.match(/class="pk-knopf" bgcolor="#ffffff"/g), name).toHaveLength(1);
      expect(t.html, name).toContain('>Profil ansehen</a>');
      expect(t.html, name).toContain('.pk-knopf:hover{background-color:#E76F63 !important;}');
      // Foto als Hochformat-Rechteck, unter 360 px Breite die kleine Stufe (Regel in der Mail-Hülle).
      expect(t.html, name).toContain('width:96px;height:124px;border-radius:12px');
      expect(t.html, name).toContain('.pk-foto{width:72px !important;height:93px !important;');
    }
    for (const name of ['A', 'B', 'C'] as const) {
      const s = sichtbar(mails[name].html);
      expect(s, name).toContain('Maria , 62');
      expect(s, name).toContain('6 Jahre Erfahrung');
      expect(s, name).toContain('Deutsch Gut');
    }
    expect(mails.A.text).toContain('Maria, 62\n6 Jahre Erfahrung · Deutsch Gut');
    // Ohne Jahre steht kein Ersatzwort da (früher „Neu bei uns / erster Einsatz bei uns“).
    expect(sichtbar(mails['ohne Einsätze'].html)).toContain('Maria , 62 Deutsch Gut Profil ansehen &rsaquo; Über Maria');
    // Gefüllt bleibt in „Neue Bewerbung“ nur „Angebot prüfen“; „Profil ansehen“ steht darüber.
    const b = mails.B.html;
    expect(b.indexOf('>Profil ansehen</a>')).toBeLessThan(b.indexOf('>Angebot prüfen</a>'));
    expect(b.match(/bgcolor="#E76F63"/g)).toHaveLength(1);
  });

  it('Zugangslink: Pflegesituation statt Patientenangaben', () => {
    const t = getTokenRegenerationEmailTemplate(lead, PORTAL, B);
    expect(t.html).toContain('Angebot und Pflegekräfte ansehen&nbsp;&rarr;');
    expect(t.html).toContain('Ihr neuer Portal-Link');
    expect(t.html).not.toContain('14 Tage');
    expect(t.html).not.toContain('Patientenangaben');
  });

  it('Anrede nie mit Vornamen', () => {
    const t = getPatientDataSavedEmailTemplate(ohneAnrede, PORTAL, B);
    expect(t.html).toContain('Guten Tag,');
    expect(t.html).not.toContain('Guten Tag Anna');
  });
});
