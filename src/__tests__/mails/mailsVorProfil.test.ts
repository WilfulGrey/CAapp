import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LISTE_HINWEIS,
  LISTE_HINWEIS_TITEL,
  LISTE_KNOPF,
  LISTE_TITEL,
  LISTE_ZEILE,
} from '../../components/portal/EinstiegMinimal';

// Registry #198 (Martin 10.12.2026, Fassung 3): Die fünf Mails vor dem Profil sprechen wie das Portal.
// Die Edge-Funktion kann nicht aus src/ importieren, deshalb stehen die Texte dort noch einmal
// (VOR_PROFIL in kundenMails.ts). Dieser Test hält beide Stellen gleich: Wer den Text im Portal
// ändert, ändert ihn auch in der Mail.
// Seit Registry #218 (28.12.2026) gilt das auch für den Kasten „So finden Sie die richtige Pflegekraft“ (Mail 1).

const mailDatei = (datei: string) =>
  readFileSync(resolve(__dirname, '../../../project 3/supabase/functions/send-scheduled-emails', datei), 'utf8');
const portalDatei = (datei: string) => readFileSync(resolve(__dirname, '../../components/portal', datei), 'utf8');

describe('Mails vor dem Profil: Wortlaut wie im Portal', () => {
  const mails = mailDatei('kundenMails.ts');

  it('Titel der Liste, Zeile darüber und Knopf stehen wortgleich in der Mail', () => {
    expect(mails).toContain(`listeTitel: "${LISTE_TITEL}"`);
    // In der Mail endet die Zeile mit einem Doppelpunkt, weil die Liste direkt folgt.
    expect(LISTE_ZEILE.endsWith('.')).toBe(true);
    expect(mails).toContain(`listeZeile: "${LISTE_ZEILE.slice(0, -1)}"`);
    expect(mails).toContain(`knopf: "${LISTE_KNOPF}"`);
  });

  it('der Abschnitt „So finden Sie die richtige Pflegekraft“ steht wie im Portal in Mail 1, nur die Dauer im Text statt „kurz“ (Registry #218)', () => {
    expect(mails).toContain(`hinweisTitel: "${LISTE_HINWEIS_TITEL}"`);
    // Im Portal steht die Dauer klein unter dem Knopf, in der Mail steht dort das Telefon.
    const [erster, zweiter, ...rest] = LISTE_HINWEIS.split(/(?<=\.) /);
    expect(rest).toHaveLength(0);
    expect(erster).toContain('Vervollständigen Sie kurz Ihre Angaben, damit die Pflegekräfte verstehen, worauf es bei Ihnen ankommt.');
    expect(mails).toContain(`hinweis: "${erster.replace(' kurz ', ' ')} Das dauert ca. 2 Minuten. ${zweiter}"`);
    expect(mails).toContain('"ca.&nbsp;2&nbsp;Minuten"');
    expect(mails).not.toContain('"Ihre Angaben sind noch unvollständig"');
  });

  it('die Haken der Mail „Unverbindlich“ stammen aus dem Portal', () => {
    // Schritt 3 von „So geht es weiter“ im Minimal-Einstieg, wörtlich.
    const satz = 'Sie wählen in Ruhe aus, erst danach schließen Sie den Vertrag';
    expect(portalDatei('EinstiegMinimal.tsx')).toContain(`${satz}.`);
    expect(mails).toContain(`"${satz}"`);
    // Fragen und Antworten: täglich kündbar, ohne Mindestlaufzeit.
    expect(portalDatei('FaqListe.tsx')).toContain('ohne Mindestlaufzeit');
    expect(mails).toContain('"Danach können Sie täglich kündigen, ohne Mindestlaufzeit"');
  });

  it('nur der Knopf ins Formular ist grün, und er heißt überall gleich', () => {
    const bausteine = mailDatei('mailBausteine.ts');
    expect(bausteine).toContain('mKnopf(url, label, oben, unten, { farbe: F.green })');
    // drei Mails führen ins Formular, zwei (Nachfrage, Abschluss) nicht
    expect(mails.match(/mKnopfGruen\(url, VOR_PROFIL\.knopf/g)?.length).toBe(3);
    expect(mails).not.toContain('mKnopf(url, "Bewerbungen erhalten"');
  });

  it('die Liste in Mail 1 trägt den Titel des Portals', () => {
    const index = mailDatei('index.ts');
    expect(index).toContain('profilUrls, alleUrl, VOR_PROFIL.listeTitel)');
    expect(index).not.toContain('"Passend zu Ihrer Anfrage"');
  });

  it('nach der Abschluss-Mail plant die Kette nichts mehr und schließt den Status nicht', () => {
    const kette = mailDatei('kette.ts');
    expect(kette).not.toContain('ABSCHIED_SATZ');
    const index = mailDatei('index.ts');
    // nachfass_3 hängt nur an nachfass_2; nach nachfass_3 folgt kein scheduleFollowUp.
    expect(index.match(/scheduleFollowUp\(supabase, lead as Lead, "nachfass_3"/g)?.length).toBe(1);
    expect(index).not.toMatch(/email_type === "nachfass_3"\) \{\s*await scheduleFollowUp/);
  });
});
