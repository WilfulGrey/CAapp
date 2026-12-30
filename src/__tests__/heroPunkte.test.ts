import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PORTAL_PUNKTE } from '../lib/heroPunkte';
import { HERO_PUNKTE as KALKULATION, PORTAL_PUNKTE as STARTSEITE } from '../../project 3/lib/hero-punkte';
import { KOPF_PUNKTE } from '../components/portal/EinstiegMinimal';

const quelle = (...teile: string[]) => readFileSync(join(__dirname, '..', '..', ...teile), 'utf8');

describe('Vier Punkte: Startseite des Rechners und Kundenportal gleich (Registry #158, #228)', () => {
  it('Wortlaut Martins vom 30.12.2026, im Portal nur eine Quelle', () => {
    // „HIER würde ich den punkt ersetzen durch: Eigenes Personal mit A1-Schein - auch im kundenportal alle punkte gleich“
    expect([...STARTSEITE]).toEqual(['Eigenes Personal mit A1-Schein', 'Keine Vermittlungsgebühr', 'Keine Mindestlaufzeit']);
    expect([...PORTAL_PUNKTE]).toEqual([...STARTSEITE]);
    expect(KOPF_PUNKTE).toBe(PORTAL_PUNKTE);
    // /kalkulation behält seine drei Punkte mit eigener Unterzeile.
    expect([...KALKULATION]).toEqual(['Keine Vermittlungsgebühr', 'Kein Vertrag vor Ihrer Auswahl', 'Täglich kündbar, taggenau abgerechnet']);
  });

  it('jede Liste im Portal: Bestpreisgarantie zuerst, dann PORTAL_PUNKTE', () => {
    const kompakt = quelle('src/components/portal/KompaktEinstieg.tsx');
    const angebot = kompakt.slice(kompakt.indexOf('export function AngebotSicherheit'));
    expect(angebot.indexOf('{GARANTIE_PORTAL.titel}')).toBeGreaterThan(-1);
    expect(angebot.indexOf('PORTAL_PUNKTE.map(')).toBeGreaterThan(angebot.indexOf('{GARANTIE_PORTAL.titel}'));
    const seite = quelle('src/pages/CustomerPortalPage.tsx');
    for (const [von, bis] of [['const vierPunkte = ', 'const LINK_RUHIG'], ['const vierPunkteRuhig = ', 'const patientFormular']]) {
      const liste = seite.slice(seite.indexOf(von), seite.indexOf(bis));
      expect(liste.indexOf('Bestpreisgarantie{')).toBeGreaterThan(-1);
      expect(liste.indexOf('PORTAL_PUNKTE.map(')).toBeGreaterThan(liste.indexOf('Bestpreisgarantie{'));
    }
  });

  it('unter dem Hero-Knopf: Bestpreisgarantie zuerst, grüne Haken (Registry #158)', () => {
    // Martin 09.11.2026: „Punkte unter dem Text sind gut. Mache live“.
    const formular = quelle('project 3', 'components/calculator/MultiStepForm.tsx');
    const hero = formular.slice(formular.indexOf('<ul className="mt-5 flex flex-col gap-3 lg:pl-1.5">'), formular.indexOf('<BestpreisDialog open={garantieOffen}'));
    expect(hero.indexOf('{GARANTIE.wort}')).toBeGreaterThan(-1);
    expect(hero.indexOf('PORTAL_PUNKTE.map(')).toBeGreaterThan(hero.indexOf('{GARANTIE.wort}'));
    expect(hero).not.toContain('HERO_PUNKTE');
    // Grüne Haken wie im Portal, Koralle bleibt den Knöpfen vorbehalten.
    expect(hero).not.toContain('text-[#E76F63]');
    expect((hero.match(/<HakenGruen \/>/g) || []).length).toBe(2);
    const haken = formular.slice(formular.indexOf('function HakenGruen()'), formular.indexOf('// ─── Matching Animation Component'));
    expect(haken).toContain('text-[#3D7A5C]');
    expect(haken).not.toContain('#E76F63');
  });
});
