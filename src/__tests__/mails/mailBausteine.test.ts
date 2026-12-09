import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as next from '../../../project 3/lib/mail-bausteine';
import * as edge from '../../../project 3/supabase/functions/send-scheduled-emails/mailBausteine';
import { HERO_PUNKTE } from '../../../project 3/lib/hero-punkte';

// Gemeinsame Bausteine der Kundenmails (Vorschau v2, Martin 26.09.2026). Zwei Kopien:
// lib/mail-bausteine.ts (Next, Sofort-Mails) und send-scheduled-emails/mailBausteine.ts
// (Deno, Warteschlange). Beide müssen Zeichen für Zeichen gleich sein, und die Punkte sind die
// der Startseite („die müssen doch überall gleich sein").

const WURZEL = join(__dirname, '..', '..', '..', 'project 3');
const PK = { name: 'Maria K.', alter: 62, deutsch: 'Gut', jahre: 6, einsaetze: 14, foto: 'cid:x@primundus.de' };
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/\s+/g, ' ').trim();

describe('mail-bausteine', () => {
  it('beide Kopien sind identisch', () => {
    const a = readFileSync(join(WURZEL, 'lib/mail-bausteine.ts'), 'utf8');
    const b = readFileSync(join(WURZEL, 'supabase/functions/send-scheduled-emails/mailBausteine.ts'), 'utf8');
    expect(b).toBe(a);
    // Keine Imports: beide Laufzeiten laden die Datei ohne Pfad-Aliase.
    expect(a).not.toMatch(/^import /m);
  });

  it('die Punkte sind die der Startseite', () => {
    expect([...next.MAIL_HERO_PUNKTE]).toEqual([...HERO_PUNKTE]);
    const punkte = text(next.mPunkte({ schnitt: '4,9', anzahl: 126 }));
    for (const p of HERO_PUNKTE) expect(punkte).toContain(p);
    expect(punkte).toContain('Bestpreisgarantie Mehr Infos');
    expect(punkte).toContain('4,9 von 5');
    expect(text(next.mPunkte(null))).not.toContain('von 5');
  });

  it('gleiche Ausgabe in beiden Kopien', () => {
    const angebot = { tagessatz: 102, zeitraum: '15.10.2026 – 10.12.2026', reisekosten: 125 };
    const faelle: [string, (m: typeof next) => string][] = [
      ['Karte', (m) => m.mKarte('x', { rand: '#3D7A5C' })],
      ['Knopf', (m) => m.mKnopf('https://a', 'Bewerbungen erhalten')],
      ['Knopf hell', (m) => m.mKnopfHell('https://a', 'Nicht mehr relevant')],
      ['Profil', (m) => m.mProfil(PK, 'https://p') + m.mProfil({ name: 'Ewa N.' }, 'https://p', 22) + m.mProfilText(PK)],
      ['Foto', (m) => m.mKraftFoto('cid:y', 'Ewa', m.KRAFT_FOTO_MAIL_KLEIN) + m.mKraftFoto(null, 'Ewa N.') + m.KRAFT_MAIL_CSS],
      ['Profil-Knopf', (m) => m.mProfilKnopf('https://p') + m.PROFIL_KNOPF],
      ['Kopfkarte', (m) => m.mKopfKarte('Unsere Empfehlung', 'neutral', 'x', 12) + m.mKopfKarte('Neue Bewerbung', 'gruen', 'y')],
      ['Bewerbung', (m) => m.mBewerbungsKarte(PK, angebot, 'https://p', { bewertung: null })],
      ['Schritte', (m) => m.mSchritte([{ titel: 'A', zustand: 'fertig' }, { titel: 'B', text: 'b', zustand: 'jetzt' }], true)],
      ['Anrede', (m) => m.anredeZeile('Frau', 'Müller') + m.anredeZeile(null, 'Müller')],
    ];
    for (const [name, f] of faelle) expect(f(edge as unknown as typeof next), name).toBe(f(next));
  });

  it('Anrede formal mit Nachnamen, sonst „Guten Tag", nie der Vorname', () => {
    expect(next.anredeZeile('Frau', 'Müller')).toBe('Guten Tag Frau Müller');
    expect(next.anredeZeile('Familie', 'Ruppert')).toBe('Guten Tag Familie Ruppert');
    expect(next.anredeZeile('Frau', '')).toBe('Guten Tag');
    expect(next.anredeZeile(null, 'Müller')).toBe('Guten Tag');
  });

  // Registry #195 (Martin 09.12.2026: „in den mails steht noch oft die alte optik und auch NEU bei uns etc. Das muss
  // angepasst werden auf das vom kundenportal mit Jahre Erfahrung und optik“).
  it('Pflegekraft wie die Zeile im Kundenportal: Vorname, Alter, Jahre Erfahrung, Deutsch', () => {
    const h = next.mProfil(PK, 'https://p');
    const t = text(h);
    expect(t).toContain('Maria , 62');
    expect(t).toContain('6 Jahre Erfahrung');
    expect(t).toContain('Deutsch Gut');
    expect(t.indexOf('Maria')).toBeLessThan(t.indexOf('6 Jahre Erfahrung'));
    expect(t.indexOf('6 Jahre Erfahrung')).toBeLessThan(t.indexOf('Deutsch Gut'));
    expect(next.mProfil({ ...PK, jahre: 1 }, 'https://p')).toContain('1 Jahr Erfahrung');
    // Jede Angabe führt ins Profil.
    expect(h.match(/href="https:\/\/p"/g)!.length).toBeGreaterThanOrEqual(4);
  });

  it('nichts mehr vom alten Kasten: keine Stufe, keine Einsätze, keine Punkte, kein beiger Grund', () => {
    for (const pk of [PK, { ...PK, einsaetze: 0 }, { ...PK, einsaetze: 7 }, { name: 'Ewa Nowak' }, { name: 'Ewa N.', einsaetze: 1, jahre: 0 }]) {
      const h = next.mProfil(pk, 'https://p');
      expect(text(h)).not.toMatch(/Elite|Stammkraft|Bewährt|Bekannt|Neu bei|Berufserfahr|Eins[aä]tz|&#9733;|undefined|NaN|null/);
      expect(h).not.toContain('width:9px;height:9px');
      expect(h).not.toContain('#F6EFE4');
      expect(h).not.toContain('Profil ansehen&nbsp;&rsaquo;');
      expect(next.mProfilText(pk)).not.toMatch(/Elite|Stammkraft|Bewährt|Bekannt|Neu bei|Berufserfahr|Eins[aä]tz|undefined|NaN|null/);
    }
  });

  // Martin 09.12.2026 zur Abnahme: „Da war ja auch 'n Button Profil ansehen. Das würde ich bei den neuen quasi auch
  // machen, da wo das vorher war … der muss ja nicht ausgefüllt sein, sondern vielleicht nur umrandet. Also
  // ausgefüllt würde ich nur machen, wenn du Angebot prüfen hast … mit Mouse over … füllbar, aber nicht gefüllt“.
  it('„Profil ansehen“ unter den Angaben: umrandet in Koralle wie „Einladen“ im Portal, nie gefüllt', () => {
    const h = next.mProfil(PK, 'https://p');
    const t = text(h);
    expect(t.indexOf('Deutsch Gut')).toBeLessThan(t.indexOf('Profil ansehen'));
    expect(h.match(/>Profil ansehen<\/a>/g)).toHaveLength(1);
    const knopf = next.mProfilKnopf('https://p');
    expect(h).toContain(knopf);
    expect(knopf).toContain('href="https://p"');
    // Weiß mit Rand 1,5 px Koralle, Ecken 10 px, Schrift dunkle Koralle: dieselben Werte wie der Knopf im Portal.
    expect(knopf).toContain('class="pk-knopf" bgcolor="#ffffff" style="background-color:#ffffff;border:1.5px solid #E76F63;border-radius:10px;');
    expect(knopf).toContain('color:#8B3E2F;');
    expect(knopf).not.toMatch(/bgcolor="#E76F63"|background-color:#E76F63/);
    const portal = readFileSync(join(WURZEL, '..', 'src', 'components', 'portal', 'EinstiegMinimal.tsx'), 'utf8');
    expect(portal).toContain('h-10 items-center gap-1.5 rounded-[10px] border-[1.5px] border-pm-coral bg-white px-4 text-[15.5px] font-bold text-pm-coral-ink');
    // Gefüllt nur beim Überfahren (Programme mit :hover); der eine gefüllte Knopf bleibt mKnopf („Angebot prüfen“).
    expect(next.KRAFT_MAIL_CSS).toContain('.pk-knopf:hover{background-color:#E76F63 !important;}.pk-knopf:hover a{color:#ffffff !important;}');
    expect(next.mKnopf('https://a', 'Angebot prüfen')).toContain('bgcolor="#E76F63"');
  });

  it('Foto als Hochformat-Rechteck in den Maßen des Portals (KRAFT_FOTO in shared.ts)', () => {
    const h = next.mProfil(PK, 'https://p');
    expect(h).toContain('width:96px;height:124px;border-radius:12px');
    expect(h).toContain('object-fit:cover;object-position:center 20%');
    expect(h).toContain('class="pk-foto"');
    expect(h).toContain('class="pk-foto-zelle" width="96"');
    expect(h).not.toMatch(/border-radius:(28|36|48|50%)/);
    // Outlook am Computer: Bild ohne feste Höhe, damit es nicht gequetscht wird.
    expect(h).toMatch(/<!--\[if mso\]><img src="cid:x@primundus\.de" alt="Maria K\." width="96" style="display:block;border:0;" \/><!\[endif\]-->/);
    const portal = readFileSync(join(WURZEL, '..', 'src', 'components', 'portal', 'shared.ts'), 'utf8');
    const kraftFoto = /export const KRAFT_FOTO =\s*'([^']+)'/.exec(portal)![1];
    expect(kraftFoto).toContain(`h-[${next.KRAFT_FOTO_MAIL.hoehe}px] w-[${next.KRAFT_FOTO_MAIL.breite}px]`);
    expect(kraftFoto).toContain(`rounded-[${next.KRAFT_FOTO_MAIL.ecken}px]`);
    // Unter 360 px Breite dieselbe kleine Stufe wie im Portal.
    expect(kraftFoto).toContain('max-[359px]:h-[93px] max-[359px]:w-[72px]');
    expect(next.KRAFT_MAIL_CSS).toContain('(max-width:359px){.pk-foto{width:72px !important;height:93px !important;');
  });

  it('kleines Foto für Zeilen mit Preis (Angebotsmail): 56 × 72 px, ab 390 px Breite 72 × 93 px', () => {
    const h = next.mKraftFoto('cid:y@primundus.de', 'Ewa', next.KRAFT_FOTO_MAIL_KLEIN);
    expect(h).toContain('class="pk-foto-klein"');
    expect(h).toContain('width:56px;height:72px;border-radius:12px');
    expect(next.KRAFT_MAIL_CSS).toContain('(min-width:390px){.pk-foto-klein{width:72px !important;height:93px !important;');
  });

  it('ohne Jahre, Deutsch und Foto: nur der Vorname, kein Ersatzwort, Initialen im Rechteck', () => {
    const h = next.mProfil({ name: 'Ewa Nowak' }, 'https://p');
    expect(text(h)).toBe('EN Ewa Profil ansehen &rsaquo;');
    expect(h).toContain('>EN<');
    expect(h).toMatch(/<div class="pk-foto" style="width:96px;height:124px;border-radius:12px;background-color:#B5A184;/);
    expect(h).not.toContain('<img');
  });

  it('Textfassung: dieselben Angaben wie die Zeile', () => {
    expect(next.mProfilText(PK)).toBe('Maria, 62\n6 Jahre Erfahrung · Deutsch Gut');
    expect(next.mProfilText({ name: 'Ewa Nowak' })).toBe('Ewa');
    expect(next.mProfilText({ name: 'Ewa N.', deutsch: 'Mittel' })).toBe('Ewa\nDeutsch Mittel');
  });

  it('Bewerbungskarte: Kopfleiste „Neue Bewerbung" außerhalb des Profils, Angebot darunter', () => {
    const t = text(next.mBewerbungsKarte(PK, { tagessatz: 102, zeitraum: '15.10.2026 – 10.12.2026', reisekosten: 125 }, 'https://p', null));
    expect(t.indexOf('Neue Bewerbung')).toBeLessThan(t.indexOf('Maria'));
    expect(t.indexOf('Deutsch Gut')).toBeLessThan(t.indexOf('Profil ansehen'));
    expect(t.indexOf('Profil ansehen')).toBeLessThan(t.indexOf('Tagessatz'));
    expect(t).toContain('102 € / Tag');
    expect(t.indexOf('Tagessatz')).toBeLessThan(t.indexOf('Angebot prüfen'));
  });

  it('Bewerbungskarte lässt fehlende Konditionen weg statt „undefined"', () => {
    const h = next.mBewerbungsKarte(PK, { tagessatz: null, zeitraum: null, reisekosten: null }, 'https://p', null);
    expect(h).not.toMatch(/undefined|NaN|null/);
    expect(text(h)).toContain('Angebot prüfen');
    expect(text(h)).not.toContain('Tagessatz');
  });
});
