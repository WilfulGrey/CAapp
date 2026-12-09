/*
 * Rechner wie das Portal (Registry #151, Martin 09.11.2026: „Super, mach online“).
 *
 * Der Root-Vitest darf keine Next-Komponenten laden (CLAUDE.md), deshalb prüft dieser Test den Quelltext von
 * FormularPortal.tsx und MultiStepForm.tsx, wie kontaktschrittB2.test.ts. Die Texte sind Martins abgenommener Wortlaut;
 * wer sie ändert, braucht vorher seine Freigabe.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rechner = join(__dirname, '..', '..', 'project 3', 'components/calculator');
const portal = readFileSync(join(rechner, 'FormularPortal.tsx'), 'utf8');
const formular = readFileSync(join(rechner, 'MultiStepForm.tsx'), 'utf8');

/** Rumpf einer Funktion `export function name(` bis zur nächsten Funktion auf oberster Ebene. */
function funktion(name: string): string {
  const start = portal.indexOf(`function ${name}(`);
  expect(start, `function ${name} fehlt in FormularPortal.tsx`).toBeGreaterThan(-1);
  const ende = portal.indexOf('\n}\n', start);
  return portal.slice(start, ende);
}

describe('Rechner wie das Portal (Registry #151)', () => {
  it('ist Standard, `?look=alt` zeigt den Stand davor, und das erste HTML kommt schon im neuen Look', () => {
    const schalter = funktion('usePortalLook');
    expect(schalter).toContain('useState(true)');
    expect(schalter).toContain('get("look") === "alt"');
    expect(schalter).toContain('setAn(false)');
    expect(formular).toContain('const portalLook = usePortalLook();');
  });

  it('letzter Schritt: Titel, Satz und Knopf in Martins Wortlaut', () => {
    expect(portal).toContain('titel: "Ihr persönliches Angebot und Ihre Personalauswahl sind fertig"');
    expect(portal).toContain('text: "Geben Sie Ihre Kontaktdaten ein. Danach sehen Sie sofort Ihr Angebot und Ihre passende Pflegekräfte-Auswahl."');
    expect(portal).toContain('export { KNOPF_ANGEBOT };');
    expect(readFileSync(join(__dirname, '..', '..', 'project 3', 'lib/kraefte-vorschau.ts'), 'utf8')).toContain("export const KNOPF_ANGEBOT = 'Angebot & Pflegekräfte ansehen';");
    expect(portal).toContain('knopf: `${KNOPF_ANGEBOT} →`,');
    expect(formular).toContain('<TitelPortal haken titel=');
  });

  it('unter dem Knopf erst „100 % kostenfrei & unverbindlich“, dann die Kennzahlen mit den Sternen', () => {
    const block = funktion('UnterDemKnopfPortal');
    expect(block.indexOf('<KostenfreiZeile />')).toBeGreaterThan(-1);
    expect(block.indexOf('<KennzahlenZeile bewertung={bewertung} />')).toBeGreaterThan(block.indexOf('<KostenfreiZeile />'));
    expect(funktion('KostenfreiZeile')).toContain('{SCHRANKE.fussnote}');
    // Sterne nur mit Stand, nie eine feste Zahl; Wortlaut der Kennzahlen wie die Angebotskarte im Portal.
    const kennzahlen = funktion('KennzahlenZeile');
    expect(kennzahlen).toContain('{bewertung && (');
    expect(kennzahlen).toContain('["20 Jahre", "Erfahrung"], ["6× in Folge", "Testsieger"]');
    expect(kennzahlen).not.toMatch(/4,9|126/);
  });

  it('unter der Karte: „So geht es weiter“, dann die Meinungen, kein Siegel', () => {
    const unten = funktion('UnterDemKontaktPortal');
    expect(unten.indexOf('<AblaufNachAbsenden />')).toBeGreaterThan(-1);
    expect(unten.indexOf('<Meinungen bewertung={bewertung} />')).toBeGreaterThan(unten.indexOf('<AblaufNachAbsenden />'));
    expect(unten).not.toContain('SiegelSternePortal');
  });

  it('„So geht es weiter“ in Martins Wortlaut vom 09.11.', () => {
    expect(portal).toContain('{ titel: "Angebot und passende Pflegekräfte sofort sehen, inklusive aller Zuschüsse" }');
    expect(portal).toContain('{ titel: "Bewerbungen innerhalb von 60\\u00a0Minuten erhalten", text: "Auf Wunsch: Pflegesituation kurz beschreiben, dann bewerben sich passende Pflegekräfte bei Ihnen." }');
    expect(portal).toContain('{ titel: "Auswählen und starten", text: "Sie wählen in Ruhe aus, erst danach schließen Sie den Vertrag. Wir übernehmen den Rest, Anreise schon ab 3\\u00a0Tagen möglich." }');
  });

  it('Meinungen: die drei Stimmen des letzten Schritts aus lib/kundenstimmen.ts, ohne Link weg vom Formular', () => {
    expect(portal).toContain('export const MEINUNGEN = STIMMEN_LETZTER_SCHRITT;');
    // Martin 09.11.: „keinen Link … damit er da nicht wegspringt“.
    expect(funktion('Meinungen')).not.toMatch(/<a\s/);
    // Inhalt und Herkunft der Stimmen prüft kundenstimmen.test.ts.
  });

  it('Startseite: eigener Ablauf-Wortlaut für die Website, dieselben Zusagen wie im Formular, Anker #ablauf bleibt (Registry #168)', () => {
    // Bis #168 die Portal-Schritte (AblaufSchritte quer, #154); Martin 16.11.: „im portal macht das ja sinn, aber hier ist das
    // nicht richtig logisch und gut geschrieben auf der website“. Die Zusagen bleiben dieselben.
    const start = readFileSync(join(rechner, 'HowItWorks.tsx'), 'utf8');
    expect(start).toContain('id="ablauf"');
    expect(start).toContain('Bewerbungen innerhalb von 60\\u00a0Minuten');
    expect(start).toContain('Anreise ist schon ab 3\\u00a0Tagen möglich');
    expect(start).toContain('Kontaktdaten');
    // Mustervertrag-Zeile unter der Karte ist weg (Martin 16.11.: „warum ist der Mustervertrag plötzlich da verlinkt??“).
    expect(start).not.toContain('primundus-mustervertrag.pdf');
    expect(start).not.toMatch(/>[^<]*selben Werktag/);
    expect(start).not.toMatch(/>[^<]*Profil vervollständigen/);
    expect(funktion('AblaufNachAbsenden')).toContain('<AblaufSchritte />');
  });

  it('am Computer Kasten in der Mitte statt Blatt über die ganze Breite (Martin 09.12., Registry #196)', () => {
    // „wenn ich den Kostenrechner im Desktop öffne, ist er so riesengroß … das sieht doch komisch aus“
    expect(funktion('SheetGrundPortal')).toMatch(/rounded-t-\[22px\] md:hidden/);
    expect(formular).toMatch(/md:top-10 md:max-h-\[calc\(100dvh-80px\)\] md:max-w-\[560px\] md:rounded-\[22px\] md:bg-\[#F2F1EE\]/);
    expect(funktion('KopfleistePortal')).toContain('md:hidden');
  });

  it('von einer Karte auf /live: Foto und Name der Kraft statt Martas Kopf auf allen Fragen (Martin 09.12., Registry #196)', () => {
    const kraft = funktion('EinleitungKraftPortal');
    expect(kraft).not.toContain('marta-kapcio');
    expect(kraft).not.toContain('useErreichbar');
    expect(kraft).toContain('onError={() => setKaputt(true)}');
    // Foto fest 72 × 80, nicht über die Texthöhe gezogen („das Bild ist mir zu groß“)
    expect(kraft).toContain('h-[80px] w-[72px] flex-none');
    expect(kraft).not.toContain('items-stretch');
    // auf allen Fragen, nicht nur auf Frage 1 (Nachtrag 09.12. abends); der Kontakt-Schritt bleibt TitelPortal
    expect(formular).toMatch(/currentStep < totalSteps\s*\? \(liveKraft\s*\/\//);
    expect(formular).not.toContain('liveKraft && currentStep === 1');
    expect(formular).toContain('titel={liveKraftTitel(liveKraft.vorname)} text={MINI_ABLAUF} />');
    expect(formular).toContain('<EinleitungPortal titel={KOPF_FRAGEN} text={MINI_ABLAUF} />');
  });

  it('auf dem kleinsten iPhone bricht keine Antwort um (Martin 09.12., Registry #196)', () => {
    expect(portal).toMatch(/antwortPortal = [^]*?max-\[359px\]:px-3 max-\[359px\]:\[&>div\]:gap-2 max-\[359px\]:\[&_span\]:text-\[15px\]/);
    expect(formular).toContain('px-3 max-[359px]:px-2 pt-1 pb-6');
  });

  it('Blatt mit runder Kante oben statt Logo, mehr Weiß unter den Antworten (Martin 09.11.)', () => {
    expect(funktion('KopfleistePortal')).not.toContain('primundus-logo');
    expect(funktion('SheetGrundPortal')).toContain('rounded-t-[22px]');
    expect(formular).toContain("portalLook && currentStep < totalSteps ? 'pb-12'");
  });

  it('unter den Fragen erst „100 % kostenfrei“ in Grau, dann Siegel und Sterne, alle Texte 14 px (Registry #157)', () => {
    // Martin 09.11.: „als erstes unter das Formular“, „der Text sollte quasi immer gleich groß sein“.
    const unten = funktion('UnterDemFormularPortal');
    expect(unten.indexOf('<KostenfreiZeile leise />')).toBeGreaterThan(-1);
    expect(unten.indexOf('<SiegelSternePortal bewertung={bewertung} eingebettet />')).toBeGreaterThan(unten.indexOf('<KostenfreiZeile leise />'));
    expect(funktion('KostenfreiZeile')).toContain('color: leise ? PM.muted : PM.greenDeep');
    const siegel = funktion('SiegelSternePortal');
    expect(siegel).not.toMatch(/text-\[(12\.5|13|13\.5)px\]/);
    expect(siegel.match(/text-\[14px\]/g)).toHaveLength(4);
    // Beide Fassungen der Zeile (grau bei den Fragen, grün am Knopf) 14 px, keine andere Größe.
    expect(funktion('KostenfreiZeile').match(/text-\[\d+(?:\.\d+)?px\]/g)).toEqual(['text-[14px]', 'text-[14px]']);
    // Kein Vorschau-Schalter mehr, die Entscheidung ist gefallen.
    expect(portal).not.toContain('get("frei")');
  });

  it('der Haken am Titel bewegt sich nicht, wenn das Gerät reduzierte Bewegung wünscht', () => {
    expect(funktion('ErfolgsHaken')).toContain('@media (prefers-reduced-motion:reduce)');
  });
});
