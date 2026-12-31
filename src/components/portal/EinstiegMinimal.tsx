// Einstieg VOR dem ersten Speichern der Pflegesituation: „Minimal“ — Registry #147 (live seit 08.11.2026), neu gefasst mit #162
// (13.11.2026: Kopf, Liste ohne Preis und Einladen, Formular direkt unter der Liste, „So geht es weiter“ wie in der guten Phase).
//
// Martin 07.11.2026 zum Mockup (seo-reports/analysen/vorschlag-minimal-2026-11-07/mockup/portal.html): „Ja, alle drei“.
// Vorher (Abnahme 07.11.): auf dem iPhone 13 kam die erste Pflegekraft bei 1.426 px, das Formular bei 2.603 px.
// #162 nahm das „Einladen“ vor dem Speichern heraus (Martin 13.11.: „nicht mehr mit einladen … das brauchen wir nicht“);
// seit #163 kommt es über das Profil zurück (Martin 14.11.: „einladen zur Bewerbung … Dann popup, wenn daten noch fehlen.
// Weil so versteht es keiner“): Logik #145 (Vormerken, nach dem ersten Speichern automatisch einladen), Liste ohne Knopf.
//
// Kontakt: Reiter am rechten Rand mit Martas Foto, wie die Ansprechpartnerin in der CG-App (umbrella/.notes/requests/
// opiekomat-start/makieta-v59.html, `.edge` + `.drawer`): halb eingeschoben, beim Scrollen weiter weg, nach dem Scrollen
// zurück; Tipp öffnet von rechts ein Panel mit Marta, Anrufen und WhatsApp (Martin 08.11.: „marta muss rechts schön platziert
// sein - schau in der cg app“). Statt „Rückruf vereinbaren“ (Martin 08.11.: „lieber anrufen
// oder schreiben?“) und statt einer Marta-Zeile in der Liste („wirkt wie Pflegekraft … dass rechts so ein kleines ding aufgeht
// wenn wir stoppen und dann kann man das anklicken“).
//
// Rückweg: `?einstieg=zuerst` zeigt „Pflegekräfte zuerst“ (#145) unverändert, `?einstieg=alt` den Stand 75b8df8.
//
// Fassung „CGA-Stil“ (Martin 08.11.2026: „optisch … zu gedrungen und nicht clean genug … schau was wir gerade bei umbrella
// bauen mit der app und cga“): weiße Karten ohne Rahmen auf `pm-grund`, Abschnittstitel in normaler Schreibung mit Zahl,
// Zeilen mit Trennlinie, weiße Knöpfe mit Rand. Zweite Runde 08.11. (Martin, diktiert): oben ruhig und clean, „Ihr
// persönliches Angebot“, ohne Chips, Zuschüsse und Pflegeheim-Vergleich in einer ruhigen Zeile, die Bestpreisgarantie
// „sehr vorteilhaft“ mit „keine Vermittlungsgebühr, täglich kündbar“, Sterne unter dem Gruß; die Pflegekräfte als Zeilen
// „wie auf dem ersten Bild“, immer mit Preis vor „Einladen“; der Hauptknopf schmal und fest unten, Wortlaut „Pflegesituation
// vervollständigen und Bewerbungen erhalten“.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Info, Phone, UserPlus, X } from 'lucide-react';
import type { Nurse } from '../../types';
import { formatEuro, type Lead } from '../../lib/supabase';
import { eigenanteilAus } from '../../lib/angebotZuschuss';
import { PORTAL_PUNKTE } from '../../lib/heroPunkte';
import { anzahlText, ERFAHRUNGEN_URL, sternFuellung, type SterneStand } from '../../lib/sterne';
import { BERATERIN, ERREICHBAR, TELEFON, TELEFON_HREF, WHATSAPP_HREF, istErreichbar } from '../../lib/kontakt';
import { initials, KRAFT_FOTO, KRAFT_FOTO_BILD, KRAFT_FOTO_INITIALEN } from './shared';
import { AbschnittPflegesituation, KostenAufstellung, type VorgemerkteKraft } from './EinstiegPflegekraefteZuerst';
import { FaqListe } from './FaqListe';
import { MartaBox } from './MartaBox';
import { NEU_FORMULAR_TEXT, NEU_FORMULAR_TITEL, NEU_KNOPF, NEU_SCHRITT_1, PassendeListe } from './PassendeListe';
import { PunktText } from './PunktText';
import { WhatsAppIcon } from './WhatsAppIcon';
import { SeiteHalten } from '../ui/SeiteHalten';
import type { PortalFassung } from '../../lib/abTest';
import { BREIT_AB, ZWEI_SPALTEN_AB, useAbBreite } from '../../hooks/useAbBreite';

// Wortlaut (Martin 08.11.2026, diktiert; Entwurf, Freigabe des Wortlauts offen). Tests prüfen genau diese Texte.
/** NUR NOCH MAIL. Titel der Angebotskarte bis 13.11.2026; das Portal zeigt ihn seit dem neuen Kopf (KopfBereich) nicht mehr,
 *  dort steht KOPF_TITEL. Die Konstante bleibt für den Gleichlauf mit der kurzen Angebotsmail (kundenMails.ts, ANGEBOT_TITEL,
 *  Test angebotsmailWortlaut), die sich mit diesem Schritt NICHT ändert. Offen bei Martin: Soll die Mail auch „Ihr Preis für
 *  die Betreuung zu Hause“ heißen? */
export const ANGEBOT_TITEL = 'Ihr persönliches Angebot';
/** Titel des Kopfs (h1), zwei feste Zeilen (Martin 13.11.2026: „Ihr persönliches Angebot muss halt eben mehr in den
 *  Vordergrund oder Ihr Preis für die Betreuung zu Hause. Finde ich gut.“). Fester Umbruch statt `text-wrap: balance`, weil
 *  iOS vor 17.4 das nicht kann (am Pro Max stand sonst „Ihr Preis für die Betreuung / zu Hause“); „zu Hause“ mit geschütztem
 *  Leerzeichen. */
export const KOPF_TITEL_ZEILEN = ['Ihr Preis für die', 'Betreuung zu Hause'] as const;
export const KOPF_TITEL = KOPF_TITEL_ZEILEN.join(' ');
/** Überschrift der Liste (Martin 13.11.2026: „man soll sehen: Ihre Pflegekräfte-Auswahl“; vorher „Passende Pflegekräfte“). */
export const LISTE_TITEL = 'Ihre Pflegekräfte-Auswahl';
/** Überschrift im Kopf (Martin 13.11.2026: „Warum Primundus oder so?“; OpenAI-Runde über den ganzen Seitentext 13.11.). */
export const WARUM_TITEL = 'Warum Primundus?';
/** Unter der Listen-Überschrift (Martin 13.11.2026: „Es muss definitiv irgendwo stehen, diese Pflegekräfte sind verfügbar und
 *  passen zu ihrer Auswahl“). „Anfrage“ statt „Angaben“: im Portal filtert nur die Deutsch-Stufe. Nur über einer Liste mit Zeilen. */
export const LISTE_ZEILE = 'Diese Pflegekräfte sind verfügbar und passen zu Ihrer Anfrage.';
/** Ab so vielen passenden Pflegekräften mit Foto steht neben der Überschrift „5 von 267“ (Registry #216, 28.12.2026, Martin:
 *  „dass dort irgendwie … 5 von 267 … wir finden die passende“). Darunter nur die Zahl der gezeigten: „5 von 7“ hieße, dass
 *  kaum noch jemand kommt. */
export const LISTE_GESAMT_AB = 20;
/** Zahl neben der Überschrift. `gesamt` = passende, offene Pflegekräfte MIT Foto (Martin 28.12.: „Ja, du kannst das machen mit
 *  dem Foto“). Ohne die Foto-Regel stünde bei zwei von drei Kunden „5 von 1000“, und das ist nur die Grenze der Abfrage. */
export const listeZahl = (gezeigt: number, gesamt: number) =>
  (gesamt >= LISTE_GESAMT_AB && gesamt > gezeigt ? `${gezeigt} von ${gesamt}` : String(gezeigt));
/** Kasten unter der Liste (Registry #163, 14.11.2026, Martin: „Im Portal fehlt der Text und Button unter den PKs“). Wortlaut seit
 *  Registry #216 von Martin (28.12.2026, diktiert): „nicht … so finden wir die richtige Pflegekraft, sondern so finden Sie die
 *  richtige Pflegekraft. Vervollständigen kurz die Angaben, dann laden Sie Ihre Favoriten ein und alle anderen Passenden
 *  können sich bei Ihnen bewerben.“ Vorher „Ihre Angaben sind noch unvollständig“ mit Warnzeichen. Registry #218 (am selben
 *  Tag, Martin: „Ich fand es ganz gut, dass man sagt, dass die Pflegekräfte verstehen, worum es geht“) holt die Begründung in
 *  den ersten Satz zurück; das zweite „bei Ihnen“ am Ende entfällt dafür. Mail 1 (+4 h) sagt dasselbe (kundenMails.ts,
 *  VOR_PROFIL; Gleichlauf prüft mailsVorProfil.test.ts). */
export const LISTE_HINWEIS_TITEL = 'So finden Sie die richtige Pflegekraft';
export const LISTE_HINWEIS = 'Vervollständigen Sie kurz Ihre Angaben, damit die Pflegekräfte verstehen, worauf es bei Ihnen ankommt. Dann laden Sie Ihre Favoriten ein, und alle anderen passenden Pflegekräfte können sich bewerben.';
export const LISTE_KNOPF = 'Pflegesituation vervollständigen';
/** Kleine Zeile unter dem Knopf (Registry #216). */
export const LISTE_KNOPF_ZEILE = 'Kostenfrei und unverbindlich, ca.\u00a02\u00a0Minuten';
/** ENTWURF 14.11.2026 (Martin: „weitere PKs anzuzeigen mit Textlink unter der letzten“): Textlink unter der letzten Zeile,
 *  höchstens zweimal, je 5 weitere; danach steht direkt unter der Liste nur noch der Kasten. */
export const weitereText = (anzahl: number) => (anzahl === 1 ? '1 weitere Pflegekraft anzeigen' : `${anzahl} weitere Pflegekräfte anzeigen`);
/** Titel der Beratung durch Marta (13.11.2026, Martin: „Anbieten von Beratung“); seit Registry #216 direkt unter dem Knopf in
 *  der Karte der Liste, ohne Liste wie bisher unter dem Formular. */
export const MARTA_BERATUNG_TITEL = 'Lieber persönlich beraten lassen?';
/** Kopf über der Formularkarte (13.11.2026, Martin: „ob das formular als popup kommen müsste und wenn nicht, dann besser
 *  sichtbar als formular“, „Titel nicht doppeln“, „Pflegesituation vervollständigen finde ich ganz gut … der Text … passt“):
 *  Formular offen direkt unter der Liste wie in der guten Phase, Titel auf dem Seitengrund über der Karte. Der Satz darunter
 *  steht seit 14.11. im Kasten unter der Liste (LISTE_HINWEIS), sonst stünde er zweimal untereinander. `neu`: Fassung im
 *  A/B-Test (Registry #236). */
export function formularKopf(neu = false): { titel: string; zeile: string; aussen: boolean } {
  if (neu) return { titel: NEU_FORMULAR_TITEL, aussen: true, zeile: NEU_FORMULAR_TEXT };
  return { titel: FORMULAR_TITEL, aussen: true, zeile: '' };
}
/** Kein fester Knopf mehr (Martin 13.11.2026: „button nicht hier schon anzeigen, weil zu fordernd gleich mit bewerbungen zu
 *  kommen“). FEST_ZEILE bleibt für den Gleichlauf mit der Zeile unter dem Knopf der Angebotsmail (Test angebotsmailWortlaut);
 *  FEST_TITEL nur noch für die Tests, dass der frühere Knopf nirgends steht (die Mail heißt seit #163 „Angebot & Pflegekräfte
 *  anzeigen“). */
/** Fester Knopf unten: eine Zeile Titel, darunter Martins Unterzeile (08.11.: „Pflegesituation vervollständigen &
 *  Bewerbungen erhalten - darunter: 100% kostenfrei & unverbindlich“, danach „definitiv zu langtextlich“). Kurz der Nutzen;
 *  „Pflegesituation vervollständigen“ steht als Titel direkt darunter am Formular. */
export const FEST_TITEL = 'Bewerbungen erhalten';
export const FEST_ZEILE = '100% kostenfrei & unverbindlich';
/** Titel über dem Formular (Wortlaut bis 08.11. und seit 13.11.2026, Martin: „Pflegesituation vervollständigen, finde ich ganz
 *  gut“). */
export const FORMULAR_TITEL = 'Pflegesituation vervollständigen';
/** Panel der Ansprechpartnerin: Unterzeile wie im Marta-Kasten („Ihre Beraterin“). */
/** Hinweis im Marta-Fenster und im Marta-Kasten außerhalb von 8–20 Uhr. */
export const AUSSERHALB_ZEITEN = 'Außerhalb der Geschäftszeiten können Sie Marta per WhatsApp schreiben.';
export const BERATERIN_ROLLE = 'Ihre Beraterin';
/** Punkte mit grünem Haken in der Preiskarte des Kopfs (bis 13.11.2026 ein grüner Kasten, Martin 13.11.: „zu bunt“): vier
 *  gleichwertige, kurze Punkte, die Bestpreisgarantie zuerst (Martin: „Ist das unsere Bestpreisgarantie? Oder ist das nur ein
 *  Punkt davon?“ — die anderen drei gehören nicht zur Garantie; „Es gilt immer unsere Bestpreisgarantie“ mit „Mehr Infos“
 *  darunter war ihm zu kompliziert: „Ich will das clean haben“). Tipp auf „Bestpreisgarantie“ öffnet ihr Fenster. */
export const GARANTIE_TITEL = 'Bestpreisgarantie';
/** Die drei Punkte darunter: seit Registry #228 dieselben wie auf der Startseite des Kostenrechners (lib/heroPunkte.ts),
 *  vorher „Keine Vermittlungsgebühren, Tägliche Kündigung, Taggenaue Abrechnung“ (13.11.2026). Kündigung und Abrechnung
 *  stehen weiter in den Fragen („Kann ich jederzeit kündigen?“, „Wie funktioniert die Abrechnung?“). */
export const KOPF_PUNKTE = PORTAL_PUNKTE;
/** Vertrauen unten in der Angebotskarte (Martin: „seit 20 Jahren und 6 Jahre in Folge … Testsieger … die Sterne“): Wert
 *  groß, Beschriftung klein darunter, wie die Kennzahlen im CGA-Panel. Wortlaut „6× in Folge“ wie die Auszeichnungsseite. */
export const VERTRAUEN = [['20 Jahre', 'Erfahrung'], ['6× in Folge', 'Testsieger']] as const;
/** Zeile der Liste nach „Zur Bewerbung einladen“ im Profil (statt „Vorgemerkt“, Martin: „sieht natürlich komisch aus“).
 *  „Eingeladen“ (Martin 08.11. abends: „warum steht da ausgewählt, wenn ich eingeladen habe … muss auch eingeladen sein“);
 *  verschickt wird die Einladung technisch mit dem Absenden der Pflegesituation (Logik #145 unverändert). */
export const EINGELADEN = 'Eingeladen';
// Für Textknöpfe in der Angebotskarte: unsichtbar bis 44 px hoch (Prüfung 09.11.2026: „Details“ und „Bestpreisgarantie“ lagen darunter).
const TIPPFLAECHE_HOCH = "relative before:absolute before:-inset-y-[11px] before:-inset-x-1 before:content-['']";
const FOKUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-taupe';
// Karte wie im CGA-Panel: weiß auf dem Seitengrund, ohne Rahmen und Schatten.
const KARTE = 'rounded-card bg-white';
const STERN = 'M10 1.6l2.47 5.2 5.7.72-4.2 3.93 1.08 5.64L10 14.3l-5.05 2.79 1.08-5.64-4.2-3.93 5.7-.72z';
/** Fünf Sterne, anteilig gefüllt wie in der Bewertungszeile (Angebotskarte und Marta-Karte). */
function FuenfSterne({ wert, groesse = 12 }: { wert: number; groesse?: number }) {
  return (
    <span className="inline-flex gap-px" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => {
        const fuellung = sternFuellung(wert, i);
        return (
          <svg key={i} viewBox="0 0 20 20" width={groesse} height={groesse} className="flex-none">
            <path d={STERN} fill="#E5E3DF" />
            {fuellung > 0 && <path d={STERN} fill="#D4A843" style={fuellung < 1 ? { clipPath: `inset(0 ${Math.round((1 - fuellung) * 100)}% 0 0)` } : undefined} />}
          </svg>
        );
      })}
    </span>
  );
}

// ── Kopf rechts: „6× Testsieger / DIE WELT“ mit Siegel (statt „Hilfe“ in der Navigationsleiste) ──────────────────────────
// Registry #229 (Martin 30.12.2026: „siegel oben so klein?“, „das Siegel soll schon oben sein. Nur halt eben über den Rand des
// Menübalkens hinaus weiter runter“, „mobil kann das Siegel Tick kleiner“): Das Siegel hängt am Seitenanfang groß über die
// Unterkante der Leiste (Handy 68 px breit, unter 360 px 52 px, ab 768 px 104 px; vorher 30 px). Gruß und Titel lassen rechts
// Platz (KopfBereich). Sobald gescrollt wird, schrumpft es auf die Höhe der Leiste, sonst läge es über Pflegekräften und Formular.
// Eigene Datei `siegel-testsieger.webp`: dasselbe Original ohne den schwarzen Rand von `badge-testsieger.webp`, der in dieser
// Größe auffällt.
/** Ab so vielen gescrollten Pixeln ist das Siegel klein. */
export const SIEGEL_KLEIN_AB = 12;
export function TestsiegerKopf({ immerKlein = false }: { /** Leiste mit zweiter Zeile (Vorschau `?back=jobs`): kein Platz zum Hängen. */ immerKlein?: boolean }) {
  const [gescrollt, setGescrollt] = useState(() => window.scrollY > SIEGEL_KLEIN_AB);
  useEffect(() => {
    const pruefen = () => setGescrollt(window.scrollY > SIEGEL_KLEIN_AB);
    pruefen();
    window.addEventListener('scroll', pruefen, { passive: true });
    return () => window.removeEventListener('scroll', pruefen);
  }, []);
  const klein = immerKlein || gescrollt;
  const weich = 'transition-transform duration-200 ease-out motion-reduce:transition-none';
  return (
    <div className="flex items-center gap-2.5 max-[359px]:gap-1.5 md:gap-3.5" data-testsieger-kopf data-siegel-klein={klein || undefined}>
      {/* Rückt mit dem kleinen Siegel nach rechts, damit keine Lücke bleibt. */}
      <p className={`${weich} whitespace-nowrap text-right text-[11.5px] leading-[1.3] text-pm-muted md:text-[14px] ${klein ? 'translate-x-10 max-[359px]:translate-x-[22px] md:translate-x-[72px]' : ''}`}>
        <b className="block text-[12.5px] text-pm-ink md:text-[16px]">6× Testsieger</b>
        DIE&nbsp;WELT
      </p>
      {/* Platzhalter so hoch wie das kleine Siegel (44 px, ab 768 px 52 px): die Leiste bleibt gleich hoch. */}
      <span className="pointer-events-none relative block h-11 w-[68px] flex-none max-[359px]:w-[52px] md:h-[52px] md:w-[104px]">
        <img
          src="/siegel-testsieger.webp"
          alt="Testsieger Die Welt"
          width={330}
          height={479}
          className={`${weich} absolute right-0 top-[3px] h-auto w-full max-w-none origin-top-right drop-shadow-[0_3px_8px_rgba(28,28,28,.14)] md:top-0 ${
            klein ? '-translate-y-[3px] scale-[.446] max-[359px]:scale-[.583] md:translate-y-0 md:scale-[.344]' : ''
          }`}
        />
      </span>
    </div>
  );
}

// ── Kopfbereich: Gruß, Titel, Preiskarte ─────────────────────────────────────────────────────────────────────────────────
// 13.11.2026. Ersetzt die große Überschrift „Guten Tag, …“ (22 px) und die Angebotskarte „Ihr
// persönliches Angebot“ mit dem mintgrünen Kasten (Stand c4f80d3).
//
// Martin 13.11.2026 (Sprachnachricht): „Ich möchte das so ähnlich machen, wie es vorher war. Guten Tag, Frau Müller muss
// kleiner. Ihr persönliches Angebot muss halt eben mehr in den Vordergrund oder Ihr Preis für die Betreuung zu Hause. Finde
// ich gut. Dann das jetzige ist mir zu bunt … ein bisschen luftiger … nach Zuschüssen ca. 1620 im Monat. Das kann von mir
// aus grün bleiben.“
//
// Wie Vorher (gute Phase, f062df3, live 12.09. bis 24.09.):
// - Gruß klein und grau über dem Titel (Vorher „Guten Tag, Frau Müller.“ 15 px grau; hier ohne Punkt wie live), kein Heading.
// - Titel groß und fett als h1, frei auf dem Seitengrund; darunter EINE Preiskarte mit dem Preis als Erstem.
// - Punkte mit schlichtem grünem Haken in dunkler Schrift auf hellem Grund, darüber eine Trennlinie, viel Luft.
// Anders als Vorher: kein Siegelbild der Bestpreisgarantie („zu bunt“, und es trug „6× Preis-Leistungssieger“ neben
// „6× Testsieger DIE WELT“); die Garantie bleibt der antippbare Punkt mit Info-Symbol und öffnet ihr Fenster (onBestpreis,
// kein Link nach außen).
//
// „zu bunt“: kein farbiger Kasten mehr. Farbe tragen nur die grüne Zeile „Nach Zuschüssen“ („kann von mir aus grün
// bleiben“), die Haken und die Sterne; „Details“ und das Info-Symbol in pm-taupe-ink als Zeichen „antippbar“.
// „luftiger“: ein Takt von 24 px (Karte oben und unten, über und unter beiden Trennlinien), 12 px zwischen den Haken. Gruß,
// Titel, Preis und Punkte auf EINER linken Kante mit der Überschrift der Liste darunter (16 px Innenrand auf allen Breiten;
// Prüfung Gestaltung 13.11.: mit 20 px stand der Kopf ab 390 px 4 px rechts von „Passende Pflegekräfte“). Auf allen Breiten
// dieselbe Luft, nichts zusammengedrückt; kleiner wird unter 390 px nur, was sonst nicht nebeneinander passt (Kennzahlen,
// unter 375 px die grüne Zeile, unter 360 px der Preis).
// Fest: Punkte GARANTIE_TITEL + KOPF_PUNKTE, Kostensatz und Aufstellung nur hinter „Details“ („Ich will das clean haben.
// So clean wie möglich“), keine zusätzliche Zeile im Kopf; Kennzahlen wie live (ohne Sterne-Stand keine Spalte, nie ein
// Ersatzwert; Sterne nie im selben Block wie das Testsieger-Siegel). Beträge wie bisher: Preis `bruttopreis` (derselbe
// Ersatzwert wie die Kostenkarte), grüne Zeile über `eigenanteilAus` (wie die kurze Angebotsmail #148), Heim-Vergleich = Heim-Eigenanteil im 1. Jahr minus Eigenanteil, nur wenn wir günstiger sind; ohne
// belegten Eigenanteil fehlen beide Zeilen. Kennungen für Tests und Messung wie live: data-angebot-minimal (Preiskarte),
// data-garantie (Punkte), id angebot-details / data-angebot-details (aufgeklappt).
export function KopfBereich({ anrede, lead, heimEigenanteil, heimQuelle, sterne, onBestpreis, onKostenAufgeklappt, darunter }: {
  /** Anrede für „Guten Tag, …“ (customerSalutation), ohne Anrede nur „Guten Tag“. */
  anrede: string | null;
  lead: Lead | null;
  heimEigenanteil: number;
  heimQuelle: string;
  sterne: SterneStand | null;
  /** Öffnet das Fenster der Bestpreisgarantie (BestpreisSheet, Messpunkt bestpreis_geoeffnet). */
  onBestpreis: () => void;
  /** Messpunkt `kosten_aufgeklappt` (Registry #123) beim Öffnen von „Details“. */
  onKostenAufgeklappt?: () => void;
  /** Zwei Spalten (ab 1.200 px, Registry #229): Karte unter dem Preis, bleibt mit ihm beim Scrollen stehen (Marta). */
  darunter?: ReactNode;
}) {
  // „Details“ klappt Satz und Kostenaufstellung in der Preiskarte auf (statt der Kostenkarte unten, Martin 08.11.).
  const [details, setDetails] = useState(false);
  const kalk = lead?.kalkulation;
  const brutto = kalk?.bruttopreis ?? 3050;
  const eigen = eigenanteilAus(kalk);
  const weniger = eigen ? heimEigenanteil - eigen.eigen : 0;
  const linie = 'border-t border-pm-line-soft';
  // Martin 13.11.2026: „statt des Striches unter den Punkte würde ich vielleicht schreiben: Warum Primundus oder so?“; am Bild
  // gewählt: Überschrift ÜBER den Punkten statt der Linie.
  // Schrift in wenigen Stufen (Martin 13.11.: „zu viele schriften dort oder? geht es harmonischer“): groß nur Titel (28) und
  // Preis (38) fett; die grüne Zeile halbfett; Kennzahl-Werte fett (Martin: „die unteren Punkte würde ich schon fett
  // lassen“); Text 16 px normal dunkel wie die Punkte, auch der Heimvergleich (Martin: „den Text so lassen, wie bei
  // Preisgarantie … dann haben wir nur dieses Grün und dann … wie die Punkte“); „Details“ in Taupe; klein 15 px grau
  // (Gruß, „Warum Primundus?“, „/ Monat“, Beschriftung der Kennzahlen).
  return (
    // Ab 1.200 px verteilt das Raster von EinstiegMinimal die beiden Teile (`contents`): Gruß und Titel über die ganze Breite,
    // darunter links die Preiskarte.
    <div className="min-[1200px]:contents" data-kopf>
      {/* Gruß und Titel frei auf dem Seitengrund wie die Kopfzone Vorher; linke Kante = Inhalt der Karte, ab 768 px = Kartenrand
          und Logo. */}
      <div className="px-4 pt-6 pb-4 md:px-0 md:pt-[30px] md:pb-[22px] min-[1200px]:col-span-2">
        {/* Klein und grau (Martin 13.11.: „Guten Tag, Frau Müller muss kleiner“), kein Heading mehr. Rechts Platz fürs hängende
            Siegel (TestsiegerKopf): Ein langer Name bricht vorher um. */}
        <p className="pr-[70px] text-[15px] leading-5 text-pm-muted md:pr-[118px] md:text-[17px] md:leading-6" data-kopf-gruss>
          Guten Tag{anrede ? `, ${anrede}` : ''}
        </p>
        {/* 28 px wie Vorher, das größte Wort der Seite nach dem Preis; zwei feste Zeilen (KOPF_TITEL_ZEILEN), ab 768 px eine. */}
        <h1 className="mt-2 text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-pm-ink md:mt-1.5 md:text-[34px] min-[1200px]:text-[38px]" data-kopf-titel>
          {KOPF_TITEL_ZEILEN[0]}{' '}<br className="md:hidden" />{KOPF_TITEL_ZEILEN[1]}
        </h1>
      </div>

      {/* Linke Spalte ab 1.200 px: Preis und Marta bleiben beim Scrollen stehen. Ist sie höher als das Fenster (offene „Details“,
          kleiner Laptop), scrollt sie in sich, sonst käme man erst am Seitenende an Martas Nummer. Niedrige Fenster: index.css. */}
      <div
        className="min-[1200px]:sticky min-[1200px]:top-24 min-[1200px]:col-start-1 min-[1200px]:row-[2/span_3] min-[1200px]:max-h-[calc(100vh-104px)] min-[1200px]:self-start min-[1200px]:overflow-y-auto min-[1200px]:rounded-card min-[1200px]:[scrollbar-width:thin]"
        data-spalte-links
      >

      {/* Ohne eigenen Namen: Die Karte hieß über aria-labelledby wie der Titel, Vorleseprogramme sagten ihn dann zweimal
          (Prüfung Wortlaut 13.11.). */}
      {/* 768 bis 1.199 px (Tablet, schmales Fenster): Preis links, „Warum Primundus?“ rechts daneben, darunter die Kennzahlen. */}
      <section className={`${KARTE} px-4 py-6 md:px-6 md:py-7 md:max-[1199px]:grid md:max-[1199px]:grid-cols-2 md:max-[1199px]:gap-x-8`} data-angebot-minimal>
        <div>
        {/* Preis groß, „Details“ klein rechts auf derselben Grundlinie: keine eigene Zeile dafür („so clean wie möglich“).
            Unter 360 px 34 statt 38 px, sonst ragte „Details“ bei 320 px über den Rand (Prüfung Code 13.11.). „/ Monat“
            sichtbar wie bisher; vorgelesen „pro Monat“ statt „Schrägstrich Monat“. */}
        <div className="flex items-baseline justify-between gap-3">
          <p className="whitespace-nowrap text-[38px] font-bold leading-none tracking-[-0.025em] tabular-nums text-pm-ink max-[359px]:text-[34px] md:text-[42px]" data-kopf-preis>
            {formatEuro(brutto)} <span className="text-[15px] font-normal tracking-normal text-pm-muted" aria-hidden="true">/ Monat</span>
            <span className="sr-only">pro Monat</span>
          </p>
          <button
            type="button"
            onClick={() => { if (!details) onKostenAufgeklappt?.(); setDetails(!details); }}
            aria-expanded={details}
            aria-controls="angebot-details"
            className={`${TIPPFLAECHE_HOCH} ${FOKUS} flex flex-none items-center gap-0.5 rounded-md text-[16px] font-normal text-pm-taupe-ink`}
            data-kopf-details
          >
            Details
            <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${details ? 'rotate-180' : '-rotate-90'}`} aria-hidden="true" />
          </button>
        </div>
        {/* Grün bleibt (Martin 13.11.: „Das kann von mir aus grün bleiben“), darunter grau der Pflegeheim-Vergleich. Unter
            375 px 16 statt 16,5 px: Auf Android 360 brach die Zeile sonst in zwei Zeilen um (Aufnahme 13.11., wie live), und
            der feste Knopf schnitt dann die Kennzahlen zwischen Wert und Beschriftung. */}
        {eigen && (
          <>
            <p className="mt-2.5 text-[16px] font-semibold leading-[22px] text-pm-green" data-nach-zuschuessen>
              Nach Zuschüssen <span className="whitespace-nowrap">ca. {formatEuro(eigen.eigen)} im Monat</span>
            </p>
            {weniger > 0 && (
              <p className="mt-0.5 text-[16px] leading-[22px] text-pm-ink" data-heimvergleich>
                rund {formatEuro(weniger)} weniger als im Pflegeheim
              </p>
            )}
          </>
        )}
        </div>
        {details && (
          // Wortlaut wie bisher: Satz unter dem Preis, dann die Aufstellung (ohne Siegel, das steht schon oben).
          <div id="angebot-details" className={`mt-6 ${linie} pt-5 md:max-[1199px]:col-span-2 md:max-[1199px]:row-start-2`} data-angebot-details>
            <p className="text-[14px] leading-[1.5] text-pm-muted">
              Monatlich inkl. Steuern, Gebühren und Sozialabgaben. Zzgl. Kost und Logis sowie Reisekosten (125 € pro Fahrt).
            </p>
            <KostenAufstellung lead={lead} heimEigenanteil={heimEigenanteil} heimQuelle={heimQuelle} siegel={false} />
          </div>
        )}
        <PunkteUndKennzahlen sterne={sterne} onBestpreis={onBestpreis} nebenPreis />
      </section>
      {darunter && <div className="mt-3">{darunter}</div>}
      </div>
    </div>
  );
}

/** „Warum Primundus?“, die vier Punkte und die Kennzahlen der Preiskarte. ENTWURF 14.11.2026 (Martin: „unter dem Button die
 *  Punkte, dann sieht das genauso aus wie im Angebot … darunter 4,9er Bewertung und Testsieger und 20 Jahre“): auch unter
 *  „Angebot prüfen“ in der Bewerbung. */
export function PunkteUndKennzahlen({ sterne, onBestpreis, nebenPreis = false }: {
  sterne: SterneStand | null;
  onBestpreis: () => void;
  /** Preiskarte (Registry #229): zwischen 768 und 1.199 px stehen die Punkte rechts neben dem Preis. */
  nebenPreis?: boolean;
}) {
  const linie = 'border-t border-pm-line-soft';
  return (
    <>
          <div className={nebenPreis ? 'md:max-[1199px]:col-start-2 md:max-[1199px]:row-start-1 md:max-[1199px]:[&>h2]:mt-1' : undefined}>
          {/* Vier gleichwertige Punkte wie Vorher: grüner Haken (18 px, gut lesbar), dunkle Schrift, kein Kasten (Martin 13.11.:
              „das jetzige ist mir zu bunt“). „Bestpreisgarantie“ zuerst und antippbar; das Info-Symbol in der Farbe von
              „Details“ zeigt, dass man tippen kann. */}
          <h2 className="mt-8 text-[15px] font-normal leading-5 text-pm-muted" data-kopf-warum>{WARUM_TITEL}</h2>
          <ul className="mt-4 grid gap-3" data-garantie data-kopf-garantie>
            <li className="flex items-center gap-2.5 text-[16px] leading-[22px] text-pm-ink">
              <Check className="h-[18px] w-[18px] flex-none text-pm-green" strokeWidth={2.75} aria-hidden="true" />
              <button
                type="button"
                onClick={onBestpreis}
                className={`${TIPPFLAECHE_HOCH} ${FOKUS} inline-flex items-center gap-1.5 rounded text-left`}
                data-kopf-bestpreis
              >
                {GARANTIE_TITEL}
                <Info className="h-[18px] w-[18px] flex-none text-pm-taupe-ink" aria-label="Mehr Infos" />
              </button>
            </li>
            {KOPF_PUNKTE.map((punkt) => (
              <li key={punkt} className="flex items-center gap-2.5 text-[16px] leading-[22px] text-pm-ink">
                <Check className="h-[18px] w-[18px] flex-none text-pm-green" strokeWidth={2.75} aria-hidden="true" /><PunktText text={punkt} />
              </li>
            ))}
          </ul>
          </div>
          {/* Kennzahlen wie live: Sterne (ohne Stand fehlt die Spalte, kein Ersatzwert), 20 Jahre, 6× in Folge Testsieger; gleiche
              Abstände zwischen den Spalten, Text linksbündig (Martin 08.11.: „der erste und zweite Punkt zu nah beieinander …
              linksbündig, aber der Abstand muss besser passen“). Ab 360 px brechen Werte und Beschriftungen nicht um. Rechts 24 px
              frei: Martas Reiter steht in Ruhe 42 px in den Bildschirm hinein und lag auf iPhone 13 und Android 360 genau auf „6×
              in Folge“ (gemessen 14 und 18 px verdeckt). Unter 360 px liegt er tiefer, dort kein Abstand.
              Prüfung 13.11.: Die Spalten schrumpfen nie unter ihren Text (kein min-w-0), sonst lief er bei 320 px in die Nachbar-
              spalte („126 BewertungenErfahrung“). Unter 390 px eine Stufe kleiner (Beschriftung 14 px), damit zwischen den
              Spalten Luft bleibt (Android 360 vorher 11 px, iPhone SE ohne Reserve); unter 360 px darf nur die kleine Beschriftung
              umbrechen, die Werte bleiben einzeilig (bei 320 px bricht so nur „126 Bewertungen“, statt dass alle drei Spalten brechen).
              Vorgelesen: „Bewertung: 4,9 von 5 Sternen, 126 Bewertungen“, „Erfahrung: 20 Jahre“, „Testsieger: 6× in Folge“ (die
              sichtbare Beschriftung ist für Vorleseprogramme ausgeblendet, sie steht schon im dt). */}
          <dl className={`mt-6 ${linie} pt-6 flex justify-between gap-3 whitespace-nowrap min-[360px]:pr-6 ${nebenPreis ? 'md:max-[1199px]:col-span-2 min-[1200px]:pr-0' : 'md:pr-0'}`} data-vertrauen>
            {sterne && (
              <div>
                <dt className="sr-only">Bewertung</dt>
                {/* „4,9“ und dahinter alle fünf Sterne (Martin 08.11.), anteilig gefüllt wie in der Bewertungszeile. */}
                <dd className="flex items-center gap-1.5 text-[16px] font-bold leading-[22px] text-pm-ink max-[389px]:text-[15px]">
                  <span>{sterne.schnitt}</span>
                  <span className="sr-only"> von 5 Sternen</span>
                  <FuenfSterne wert={sterne.wert} />
                </dd>
                <dd className="mt-0.5 text-[15px] leading-5 text-pm-muted max-[389px]:text-[14px] max-[359px]:whitespace-normal">{anzahlText(sterne.anzahl)}</dd>
              </div>
            )}
            {VERTRAUEN.map(([wert, wort]) => (
              <div key={wert}>
                <dt className="sr-only">{wort}</dt>
                <dd className="text-[16px] font-bold leading-[22px] text-pm-ink max-[389px]:text-[15px]">{wert}</dd>
                <dd className="mt-0.5 text-[15px] leading-5 text-pm-muted max-[389px]:text-[14px] max-[359px]:whitespace-normal" aria-hidden="true">{wort}</dd>
              </div>
            ))}
          </dl>
    </>
  );
}

// ── Eine Pflegekraft als Zeile ────────────────────────────────────────────────────────────────────────────────────────
/** „12 Jahre Erfahrung“ und „Deutsch Gut“ — wie `kraftZeile` im Kostenrechner (lib/kraefte-vorschau.ts); fehlende Angaben
 *  entfallen. Die Deutsch-Stufe ist der Wert aus `nurse.language.level` unverändert (Grund / Mittel / Gut), derselbe
 *  Wortlaut steht in den Nachfassmails an Kunden (`Deutsch ${deutschWort}`, Martin 19.08.2026: „Deutsch Mittel“). */
export function zeilenFakten(nurse: Pick<Nurse, 'experienceYears' | 'language'>): string[] {
  const teile: string[] = [];
  const jahre = nurse.experienceYears ?? 0;
  if (jahre > 0) teile.push(jahre === 1 ? '1 Jahr Erfahrung' : `${jahre} Jahre Erfahrung`);
  const stufe = nurse.language?.level;
  if (stufe && stufe !== '—') teile.push(`Deutsch ${stufe}`);
  return teile;
}

// Wie die Zeile im ersten Bild vom 08.11. (Martin: „die Pflegekräfte wie auf dem ersten Bild … aber ich würde hier immer
// den Preis darstellen, also auch den Preis und dann einladen“): rundes Foto, Name und Alter, darunter die Angaben je in
// einer eigenen Zeile; rechts der Preis (ohne „/ Monat“, Martin 08.11.) und darunter „Einladen“. Der Preis ist der des
// Kunden: Die Liste zeigt nur Kräfte mit seiner Deutsch-Stufe (`matchesGermanyWish`, strikt), und die Stufe ist der einzige
// Preisfaktor, der an der Kraft hängt (lib/preisJeKraft.ts im Zweig feat/portal-preis-bei-pflegekraeften).
export function PflegekraftZeile({ nurse, vorgemerkt, onNurseClick, einladen }: {
  nurse: Nurse;
  /** Registry #145: vorgemerkt → grüne Zeile `EINGELADEN` mit Haken unter den Angaben (#163). */
  vorgemerkt: boolean;
  /** Tipp auf die Zeile: Profil (Messpunkt `profil_geoeffnet` mit Quelle `karte`, wie die Karte). */
  onNurseClick: () => void;
  /** ENTWURF 14.11.2026 (Martin: „wenn Daten vervollständigt sind, kann man hier auch machen, einladen, ansonsten kein
   *  Einladen-Button“): nur nach dem Speichern; Knopf in Koralle unter den Angaben, wie die Karte (`onInvite` false = das
   *  Portal hat selbst reagiert, z. B. Grenze). */
  einladen?: { onInvite: () => boolean; onInviteConfirm: () => Promise<void>; gesperrt: boolean };
}) {
  const vorname = nurse.name.split(' ')[0] || nurse.name;
  const fakten = zeilenFakten(nurse);
  const [phase, setPhase] = useState<'bereit' | 'sendet' | 'fertig'>('bereit');
  const einladenTippen = async () => {
    if (!einladen || phase !== 'bereit' || !einladen.onInvite()) return;
    setPhase('sendet');
    try { await einladen.onInviteConfirm(); setPhase('fertig'); } catch { setPhase('bereit'); }
  };
  // Foto auf heller Fläche mit feinem Rand: freigestellte Fotos und Initialen wirken gleich groß.
  // Größer als im ersten Bild (Martin: „die Karten schön ein bisschen größer auch mit den Bildern“).
  // 13.11.2026 (Martin: „schöner präsentieren … nicht ganz so kompakt … der Preis würde ich da rausnehmen und
  // einladen erstmal auch“): größeres Foto, mehr Luft, ohne Preis und „Einladen“; die ganze Zeile öffnet das Profil (Pfeil rechts).
  // Registry #193 (Martin 09.12.2026: „ich mochte die rechteckigen Fotos aber viel lieber“): Foto als Hochformat-Rechteck
  // (KRAFT_FOTO in shared.ts) statt Kreis. Vor dem Speichern steht der Text wie bisher mittig neben dem Foto. Nach dem
  // Speichern (Liste mit „Einladen“) steht der Text oben bündig mit dem Foto und „Einladen“ unten bündig daneben.
  const mitEinladen = Boolean(einladen);
  const knopfDaneben = mitEinladen && !vorgemerkt;
  return (
    // `scroll-mt`: Der Sprung aus dem Profil („Weitere Pflegekräfte ansehen“, Registry #216) endet unter der Navigationsleiste
    // (52 px), nicht dahinter.
    <li className={`${mitEinladen ? 'relative ' : ''}scroll-mt-[52px] border-t border-pm-line-soft`} data-pflegekraft-zeile={nurse.caregiverId} data-vorgemerkt={vorgemerkt || undefined}>
      <button type="button" onClick={onNurseClick} className={`${FOKUS} focus-visible:outline-offset-[-3px] group flex w-full ${mitEinladen ? 'items-start' : 'items-center'} gap-4 px-4 py-4 text-left hover:bg-pm-paper md:py-3.5 md:pl-6 md:pr-5`}>
        {nurse.image ? (
          <img src={nurse.image} alt="" className={`${KRAFT_FOTO} ${KRAFT_FOTO_BILD}`} />
        ) : (
          <span aria-hidden="true" className={`${KRAFT_FOTO} ${KRAFT_FOTO_INITIALEN}`} style={{ backgroundColor: nurse.color }}>
            {initials(nurse.name).slice(0, 2)}
          </span>
        )}
        {/* Platz für „Einladen“ (12 px Abstand + 40 px Knopf): Der Knopf liegt außerhalb dieses Knopfes und wird unten an
            die Zeile gesetzt. Bricht der Text auf sehr schmalen Handys um, wächst die Zeile und der Knopf rückt mit. */}
        <span className={`min-w-0 flex-1${knopfDaneben ? ' pb-[52px]' : ''}`}>
          <span className="block text-[18px] font-semibold leading-6 text-pm-ink">
            {vorname}
            {nurse.age ? <span className="font-normal text-pm-muted">, {nurse.age}</span> : null}
          </span>
          {fakten.map((teil) => (
            <span key={teil} className="mt-0.5 block text-[16px] leading-[22px] text-pm-ink">{teil}</span>
          ))}
          {/* #163: Einladen geht über das Profil (Logik #145); vorgemerkt → grüner Text wie seit #161
              (Martin 10.11.: „wenn eingeladen, dann kein button, sondern nur grün und text“). */}
          {vorgemerkt && (
            <span className="mt-1 flex items-center gap-1 text-[15.5px] font-bold leading-[22px] text-pm-green-deep" data-zeile-eingeladen>
              <Check aria-hidden="true" className="h-[18px] w-[18px] flex-none" strokeWidth={3} />{EINGELADEN}
            </span>
          )}
        </span>
        <ChevronRight className={`h-5 w-5 flex-none text-pm-muted${mitEinladen ? ' self-center' : ''}`} aria-hidden="true" />
      </button>
      {/* Neben dem Foto, eingerückt wie der Text (16 + 96 + 16 px; unter 390 px Breite 16 + 84 + 16, unter 360 px
          16 + 72 + 16), unten bündig mit dem Foto; eigener Knopf, nicht im Profil-Knopf (Registry #193, vorher unter
          dem runden Foto). */}
      {/* Vorgemerkt bzw. in der Warteschlange des automatischen Einladens: oben steht schon „Eingeladen“, kein Knopf. */}
      {einladen && !vorgemerkt && (
        <div className="absolute bottom-4 left-[128px] max-[389px]:left-[116px] max-[359px]:left-[104px] md:bottom-3.5 md:left-[136px]" data-zeile-einladen>
          {phase === 'fertig' ? (
            <span className="flex items-center gap-1 text-[15.5px] font-bold leading-[22px] text-pm-green-deep">
              <Check aria-hidden="true" className="h-[18px] w-[18px] flex-none" strokeWidth={3} />{EINGELADEN}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => { void einladenTippen(); }}
              disabled={phase === 'sendet' || einladen.gesperrt}
              aria-label={phase === 'sendet' || einladen.gesperrt ? undefined : `${vorname} einladen`}
              // Dezent, weil der Knopf in jeder Zeile steht (Martin 14.11.: „mit Umrandung … bei Mouse Over ist er dann ausgefüllt“);
              // auf dem Handy füllt er sich beim Antippen (active). Schrift dunkle Koralle: auf Weiß gut lesbar.
              className={`${FOKUS} inline-flex h-10 items-center gap-1.5 rounded-[10px] border-[1.5px] border-pm-coral bg-white px-4 text-[15.5px] font-bold text-pm-coral-ink transition-colors enabled:hover:bg-pm-coral enabled:hover:text-white enabled:active:bg-pm-coral enabled:active:text-white disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {/* Während irgendeine Einladung läuft (auch die automatische nach dem Speichern) „Bitte warten…“ wie die Karte. */}
              {phase === 'sendet' || einladen.gesperrt ? 'Bitte warten…' : (<><UserPlus className="h-[18px] w-[18px] flex-none" strokeWidth={2.5} aria-hidden="true" />Einladen</>)}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

// Registry #229: ab 768 px zwei Pflegekräfte nebeneinander, dazwischen eine feine Linie (jede Zeile ist dort so breit wie auf dem
// Handy). Abstände der Überschrift wie die Zeilen.
const LISTE_BREIT = 'md:grid md:grid-cols-2 md:[&>li:nth-child(odd)]:border-r';
const LISTE_KOPF_BREIT = 'md:px-6 md:pt-[22px] md:pb-2 md:text-[20px]';
const LISTE_SATZ_BREIT = 'md:mt-0 md:px-6 md:pb-[18px] md:text-[16px]';
/** Freies Feld neben der letzten Pflegekraft bei ungerader Zahl, damit die Linie darüber durchgeht. */
const FreiesFeld = () => <li aria-hidden="true" className="border-t border-pm-line-soft" />;

/** ENTWURF 14.11.2026: dieselbe Liste wie vor dem Speichern (weiße Karte, Überschrift mit Zahl, Satz, Zeilen) für die Seite
 *  nach dem Speichern. */
export function ZeilenListe({ id, titel, zeile, anzahl, children }: { id?: string; titel: string; zeile: string; anzahl: number; children: ReactNode }) {
  const breit = useAbBreite(BREIT_AB);
  return (
    <section id={id} style={{ scrollMarginTop: 96 }} aria-labelledby={`${id ?? 'liste'}-titel`} className={`${KARTE} overflow-hidden`}>
      <h2 id={`${id ?? 'liste'}-titel`} className={`flex items-center gap-2 px-4 pt-3.5 pb-2.5 text-[18px] font-semibold leading-6 text-pm-ink ${LISTE_KOPF_BREIT}`}>
        {titel}
        <span className="rounded-full bg-pm-grund px-2 py-px text-[13px] font-semibold leading-5 tabular-nums text-pm-muted">{anzahl}</span>
      </h2>
      <p className={`-mt-1 px-4 pb-3.5 text-[15px] leading-5 text-pm-muted ${LISTE_SATZ_BREIT}`}>{zeile}</p>
      <ul className={LISTE_BREIT}>{children}{breit && anzahl % 2 === 1 && <FreiesFeld />}</ul>
    </section>
  );
}

// Platzhalter, solange die Liste lädt (beim Erstbesuch real 8–29 s, Abnahme 07.11.): gleiche Form wie eine Zeile, kein
// Text, damit der erste Bildschirm nie leer ist.
function Platzhalterzeile() {
  return (
    <li className="flex items-center gap-4 border-t border-pm-line-soft px-4 py-4 md:py-3.5 md:pl-6 md:pr-5" data-platzhalter>
      {/* Registry #193: gleiche Form und Größe wie das Foto, damit die Liste beim Laden nicht springt. */}
      <span className="h-[124px] w-[96px] flex-none animate-pulse rounded-[12px] bg-pm-shell max-[389px]:h-[108px] max-[389px]:w-[84px] max-[359px]:h-[93px] max-[359px]:w-[72px]" />
      <span className="min-w-0 flex-1">
        <span className="block h-[14px] w-24 animate-pulse rounded bg-pm-shell" />
        <span className="mt-[8px] block h-[11px] w-32 max-w-full animate-pulse rounded bg-pm-line-soft" />
      </span>
      {/* 13.11.2026: Platzhalter rechts wie der Pfeil der echten Zeilen, nicht mehr als Knopf („Einladen“ ist weg). */}
      <span className="h-4 w-2.5 flex-none animate-pulse rounded bg-pm-line-soft" />
    </li>
  );
}
const PLATZHALTER = 5;

// ── Kontakt-Reiter (wie die CG-App) ───────────────────────────────────────────────────────────────────────────────────
// Reiter: weiße Pille am rechten Rand mit Griff, Foto und Punkt (grün 8–20 Uhr, sonst grau); 20 px eingeschoben, beim
// Scrollen 44 px, 0,9 s nach dem Scrollen zurück, im Formular eingeklappt (44 px, Martin 08.11.: „auf dem Formular … rechts
// eingeklappt lassen“). Tipp öffnet eine kleine Karte direkt neben dem Reiter (Martin 08.11.: „diese Marta-Seite … viel zu
// groß … Da, wo man klickt, könnte man das öffnen. Und … den Testsieger und die Sterne da … schön platzieren“; vorher ein
// Panel über 86 % der Breite und die ganze Höhe): Foto, Name, Rolle, Erreichbarkeit, Anrufen und WhatsApp, darunter Siegel und
// Sterne wie im Marta-Kasten. Wortlaute wie im Marta-Kasten.
function KontaktReiter({ eingeklappt, erreichbar, sterne, verborgen = false }: { eingeklappt: boolean; erreichbar: boolean; sterne: SterneStand | null; verborgen?: boolean }) {
  const [scrollt, setScrollt] = useState(false);
  // Stelle des Reiters beim Tipp (Bildschirmkoordinaten): daran richtet sich die Karte aus.
  const [anker, setAnker] = useState<DOMRect | null>(null);
  const offen = anker !== null;
  const karte = useRef<HTMLDivElement>(null);
  const [lage, setLage] = useState<{ top: number } | null>(null);
  useEffect(() => {
    let t = 0;
    // `capture`: auch das Scrollen in einem Bereich der Seite kommt hier an (Scroll-Ereignisse steigen nicht auf).
    const beimScrollen = () => {
      setScrollt(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setScrollt(false), 900);
    };
    document.addEventListener('scroll', beimScrollen, { capture: true, passive: true });
    return () => { window.clearTimeout(t); document.removeEventListener('scroll', beimScrollen, { capture: true }); };
  }, []);
  useEffect(() => {
    if (!offen) return;
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape') setAnker(null); };
    document.addEventListener('keydown', taste);
    return () => document.removeEventListener('keydown', taste);
  }, [offen]);
  // Karte mittig neben dem Reiter, aber ganz im Bild (unter der Navigationsleiste, über dem unteren Rand).
  useLayoutEffect(() => {
    if (!anker || !karte.current) { setLage(null); return; }
    const hoehe = karte.current.offsetHeight;
    const oben = anker.top + anker.height / 2 - hoehe / 2;
    setLage({ top: Math.max(64, Math.min(oben, window.innerHeight - hoehe - 12)) });
  }, [anker]);
  const schliessen = () => setAnker(null);
  const weg = verborgen || offen;
  const kachel = `${FOKUS} flex flex-col items-center justify-center gap-2 rounded-[18px] px-2 py-3.5 text-[14.5px] font-medium shadow-[0_0_0_1px_rgba(28,28,28,.08)]`;
  return (
    <>
      <button
        type="button"
        onClick={(e) => setAnker(e.currentTarget.getBoundingClientRect())}
        aria-label={`${BERATERIN}, ${BERATERIN_ROLLE}: ${erreichbar ? 'anrufen oder schreiben' : 'per WhatsApp schreiben'}`}
        aria-hidden={weg || undefined}
        tabIndex={weg ? -1 : 0}
        className={`${FOKUS} absolute right-0 flex items-center gap-1.5 rounded-l-[26px] bg-white/95 py-[5px] pl-2 pr-[7px] shadow-[0_0_0_1px_rgba(28,28,28,.06),0_10px_28px_rgba(28,28,28,.16)] backdrop-blur transition-[transform,opacity] duration-300 motion-reduce:transition-none ${
          weg ? 'pointer-events-none translate-x-[80px] opacity-0' : scrollt || eingeklappt ? 'translate-x-[44px]' : 'translate-x-[20px] hover:translate-x-0'
        }`}
        data-eingeklappt={eingeklappt || undefined}
        style={{ bottom: 224 }}
        data-kontakt-reiter
      >
        <span className="h-4 w-[3px] rounded-sm bg-pm-chip" aria-hidden="true" />
        <span className="relative">
          <img src="/marta-kapcio.jpg" alt="" className="h-[38px] w-[38px] rounded-full object-cover object-top" />
          {/* Grün = jetzt erreichbar (8–20 Uhr), sonst grau wie in der CG-App am Abend (`body.abend .edge .on-dot`). */}
          <span className={`absolute -bottom-px -right-px h-[11px] w-[11px] rounded-full border-2 border-white ${erreichbar ? 'bg-pm-green' : 'bg-pm-mute'}`} aria-hidden="true" data-erreichbar={erreichbar || undefined} />
        </span>
      </button>
      {/* Portal an <body>: `fixed` in einem Element mit `transform`/`backdrop-blur` hinge sonst an diesem Element. */}
      {offen && createPortal(
        <div className="fixed inset-0 z-50 font-pm" role="dialog" aria-modal="true" aria-label={`${BERATERIN}, ${BERATERIN_ROLLE}`} data-kontakt-panel>
          <SeiteHalten />
          <div className="absolute inset-0 bg-[rgba(15,8,22,.22)]" onClick={schliessen} />
          <div
            ref={karte}
            className="absolute right-3 max-[374px]:right-2 w-[min(344px,calc(100vw-24px))] max-[374px]:w-[calc(100vw-16px)] origin-right rounded-[24px] bg-white p-5 max-[374px]:p-4 shadow-[0_18px_50px_rgba(15,8,22,.22),0_0_0_1px_rgba(28,28,28,.05)]"
            style={{ top: lage?.top ?? 64, visibility: lage ? 'visible' : 'hidden' }}
          >
            <div className="flex items-start gap-3.5">
              <img src="/marta-kapcio.jpg" alt="" className="h-16 w-16 max-[374px]:h-14 max-[374px]:w-14 flex-none rounded-full object-cover object-top" />
              <div className="min-w-0 flex-1 pt-1">
                <p className="text-[18px] font-semibold leading-tight text-pm-ink">{BERATERIN}</p>
                <p className="mt-0.5 text-[14px] text-pm-muted">{BERATERIN_ROLLE}</p>
                <span className={`mt-2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-medium ${erreichbar ? 'bg-pm-mint text-pm-green-deep' : 'bg-pm-shell text-pm-muted'}`}>
                  <span className={`h-2 w-2 rounded-full ${erreichbar ? 'bg-pm-green' : 'bg-pm-mute'}`} aria-hidden="true" />{ERREICHBAR}
                </span>
              </div>
              <button type="button" onClick={schliessen} aria-label="Schließen" className={`${FOKUS} -mr-1.5 -mt-1.5 flex h-9 w-9 flex-none items-center justify-center rounded-full text-pm-muted hover:bg-pm-grund`}>
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {/* Außerhalb von 8–20 Uhr ist Anrufen ausgegraut und nicht antippbar, WhatsApp bleibt (Martin 08.11.: „nicht den
                Button wegnehmen, das sieht irgendwie komisch aus, sondern einfach nur rausgrauen“). */}
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              {erreichbar ? (
                <a href={TELEFON_HREF} aria-label={`${BERATERIN} anrufen: ${TELEFON}`} className={`${kachel} bg-white text-pm-ink`}>
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-pm-green text-white"><Phone className="h-5 w-5" aria-hidden="true" /></span>
                  Anrufen
                </a>
              ) : (
                <span aria-disabled="true" className={`${kachel} bg-pm-grund/60 text-pm-mute`} data-anrufen-aus>
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-pm-line text-white"><Phone className="h-5 w-5" aria-hidden="true" /></span>
                  Anrufen
                </span>
              )}
              <a href={WHATSAPP_HREF} target="_blank" rel="noreferrer" aria-label={`${BERATERIN} per WhatsApp schreiben`} className={`${kachel} bg-white text-pm-ink`}>
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-pm-whatsapp text-white"><WhatsAppIcon className="h-[22px] w-[22px]" /></span>
                WhatsApp
              </a>
            </div>
            {erreichbar
              ? <p className="mt-3 text-center text-[14px] tabular-nums text-pm-muted">{TELEFON}</p>
              // Wortlaut: Martin 08.11. („außerhalb der Geschäftszeiten senden Sie eine WhatsApp oder so“), OpenAI 08.11. ohne
              // Antwortversprechen.
              : <p className="mt-3 text-center text-[13.5px] leading-snug text-pm-muted">{AUSSERHALB_ZEITEN}</p>}
            {/* Sterne und Siegel als zwei getrennte Spalten wie die Kennzahlen der Angebotskarte, nicht in einem Block (Martin
                08.11.: „du kannst nicht die Sterne einfach bei den Testsieger reinpacken“; schon zu Fassung 20: „als würde das
                zusammengehören“). Ohne Stand keine Sterne-Spalte. */}
            <div className="mt-5 flex items-stretch border-t border-pm-line-soft pt-4" data-marta-vertrauen>
              {sterne && (
                <a href={ERFAHRUNGEN_URL} target="_blank" rel="noreferrer" className={`${FOKUS} flex flex-1 max-[374px]:flex-none flex-col justify-center whitespace-nowrap rounded pr-3`} data-marta-sterne>
                  <span className="flex items-center gap-1.5 text-[17px] font-bold leading-5 text-pm-ink">
                    {sterne.schnitt}
                    <FuenfSterne wert={sterne.wert} groesse={13} />
                  </span>
                  <span className="mt-1 text-[12.5px] leading-4 text-pm-muted underline underline-offset-2">{anzahlText(sterne.anzahl)}</span>
                </a>
              )}
              <div className={`flex flex-1 items-center gap-2.5 max-[374px]:gap-2 whitespace-nowrap ${sterne ? 'border-l border-pm-line-soft pl-3' : ''}`} data-marta-siegel>
                <img src="/badge-testsieger.webp" alt="Testsieger DIE WELT" className="h-11 max-[374px]:h-10 w-auto flex-none object-contain" />
                <p className="leading-[1.25]">
                  <b className="block text-[14.5px] max-[374px]:text-[14px] text-pm-ink">6× Testsieger</b>
                  <span className="text-[12.5px] font-bold text-pm-taupe">DIE WELT</span>
                </p>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

// ── So geht es weiter ─────────────────────────────────────────────────────────────────────────────────────────────────
// 13.11.2026 (Martin: „in der ersten Fassung hatten wir das mit einem grünen Button. Pflegesituation vervollständigen.
// In der guten Phase … wollen wir das nicht auch noch überlegen?“): „So geht es weiter“ wie in der guten Phase (f062df3), unter dem
// Formular: Schritt 1 grün hinterlegt mit grünem Knopf, der zum Formular hochspringt. Ohne „einladen“ (Martin 13.11.), Anreise wie
// live („ab 3 Tagen“), „Vieles ist schon ausgefüllt“ ersetzt durch das, was stimmt; „Kostenrechner“ nie sichtbar (Martin 13.11.).
// Weicht damit bewusst vom Ablauf unter dem letzten Schritt des Rechners ab (project 3/components/calculator/FormularPortal.tsx,
// ABLAUF_NACH_ABSENDEN, Registry #151/#152), der bleibt vorerst.
export const ABLAUF_GUTE_PHASE: readonly { titel: string; text: string }[] = [
  // Martin 13.11.: „damit die Pflegekräfte wissen, worum es geht … das da auch nochmal mit aufnehmen“.
  { titel: 'Pflegesituation vervollständigen', text: 'Beschreiben Sie kurz die Situation, damit die Pflegekräfte wissen, worauf es bei Ihnen ankommt. Das dauert ca.\u00a02\u00a0Minuten, einiges ist aus Ihren bisherigen Angaben schon übernommen.' },
  // Martin 13.11.: „bei der Bewerbung … auch noch kostenfrei und unverbindlich … hinzuschreiben“.
  { titel: 'Bewerbungen innerhalb von 60\u00a0Minuten erhalten', text: 'Passende Pflegekräfte bewerben sich bei Ihnen, mit Profil, Erfahrung und Anreisedatum. Für Sie kostenfrei und unverbindlich.' },
  { titel: 'Auswählen und starten', text: 'Sie wählen in Ruhe aus, erst danach schließen Sie den Vertrag. Wir übernehmen den Rest, Anreise schon ab 3\u00a0Tagen möglich.' },
];

/** Schritt 2 nach dem Speichern (ENTWURF 14.11.2026). */
export const SCHRITT_2_NACH_SPEICHERN = {
  titel: 'Bewerbungen erhalten',
  // Martin 14.11.2026 (diktiert): „Sie erhalten in Kürze Bewerbungen hier im Portal und auch per E-Mail. Ihre Wunschkandidaten
  // … können Sie jetzt schon einladen, kostenfrei und unverbindlich. Das ist in Ordnung.“ Der zweite Satz erklärt den Knopf.
  // Nachgeschärft (Martin: „Ihre Wunschkandidaten können Sie einladen, sich zu bewerben. Sonst versteht das doch kein Mensch“).
  text: 'Sie erhalten in Kürze Bewerbungen, hier im Portal und per E\u2011Mail. Ihre Wunschkandidaten können Sie schon jetzt einladen, sich bei Ihnen zu bewerben. Kostenfrei und unverbindlich.',
} as const;

/** Ab 768 px (Registry #229) sind die Knöpfe in „So geht es weiter“ 304 px breit und beginnen unter dem Text (27 px Zahl + 12). */
const KNOPF_BREIT = 'md:ml-[39px] md:w-[304px]';

/** „So geht es weiter“. Vor dem Speichern ab Schritt 1 (grün, Knopf ins Formular). ENTWURF 14.11.2026 (Martin: „so wie
 *  vorher … nur dass du jetzt einen Schritt weiter bist“, „der erledigte Schritt weg“, „Grün ist nur zu Patientendaten
 *  vervollständigen“): nach dem Speichern derselbe Kasten ab Schritt 2, der aktuelle Schritt ruhig beige hinterlegt (kein
 *  Koralle-Ton, Martin: „sieht aus wie ein Fehler“), nur der Knopf zu den Pflegekräften in Koralle. `neu`: Schritt 1 und sein
 *  Knopf mit den Worten der neuen Fassung (A/B-Test, Registry #236). */
export function AblaufGutePhase({ onZumFormular, ab = 0, onEinladen, neu = false }: { onZumFormular?: () => void; ab?: 0 | 1; onEinladen?: () => void; neu?: boolean }) {
  const koralle = ab === 1;
  return (
    <section aria-labelledby="ablauf-titel" data-ablauf-gute-phase data-ab-schritt={ab + 1}>
      <h2 id="ablauf-titel" className="px-1 md:px-0 pb-3 text-[20px] font-bold leading-[26px] text-pm-ink">So geht es weiter</h2>
      <ol className="overflow-hidden rounded-card border border-pm-line bg-white">
        {ABLAUF_GUTE_PHASE.map((s, i) => {
          let schritt = s;
          if (i < ab) return null;
          const jetzt = i === ab;
          // Nach dem Speichern (ab Schritt 2): ohne „innerhalb von 60 Minuten“; der Text nennt das Einladen, das der Knopf
          // darunter auslöst (Martin 14.11.: „Sie können jetzt schon bereits Ihre Wunschkandidaten einladen und dann erst der
          // Button“).
          if (koralle && i === 1) schritt = SCHRITT_2_NACH_SPEICHERN;
          if (neu && i === 0) schritt = NEU_SCHRITT_1;
          return (
            <li key={schritt.titel} className={`px-4 py-4 ${jetzt ? (koralle ? 'bg-pm-shell' : 'bg-pm-mint') : 'border-t border-pm-line'}`} aria-current={jetzt ? 'step' : undefined}>
              <div className="flex gap-3">
                <span className={`mt-0.5 flex h-[27px] w-[27px] flex-none items-center justify-center rounded-full text-[13px] font-bold text-white ${jetzt ? (koralle ? 'bg-pm-taupe-ink' : 'bg-pm-green') : 'bg-pm-taupe-deep'}`}>
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-[16.5px] font-bold leading-[1.35] ${jetzt ? (koralle ? 'text-pm-ink' : 'text-pm-green-deep') : 'text-pm-ink'}`}>{schritt.titel}</p>
                  <p className={`mt-1 text-[15px] leading-[1.45] ${jetzt ? 'text-pm-body' : 'text-pm-muted'}`}>{schritt.text}</p>
                </div>
              </div>
              {jetzt && koralle && onEinladen && (
                <button
                  type="button"
                  onClick={onEinladen}
                  className={`${FOKUS} ${KNOPF_BREIT} mt-3.5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[12px] bg-pm-coral px-3 text-[16px] font-bold text-white hover:bg-pm-coral-deep`}
                  data-ablauf-einladen
                >
                  <span className="whitespace-nowrap">Pflegekräfte einladen</span>
                  <ArrowDown className="h-[18px] w-[18px] flex-none" strokeWidth={2.5} aria-hidden="true" />
                </button>
              )}
              {/* Knopf über die ganze Kastenbreite, damit „Pflegesituation vervollständigen“ auch auf dem iPhone SE in eine Zeile passt;
                  unter 340 px (Anzeigezoom) etwas kleiner und ohne Pfeil, sonst ragt der Text über den Rand. */}
              {jetzt && !koralle && onZumFormular && (
                <button
                  type="button"
                  onClick={onZumFormular}
                  className={`${FOKUS} ${KNOPF_BREIT} mt-3.5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[12px] bg-pm-green px-3 text-[16px] font-bold text-white hover:bg-pm-green-deep max-[339px]:text-[15px]`}
                  data-ablauf-link
                >
                  <span className="whitespace-nowrap">{neu ? NEU_KNOPF : 'Pflegesituation vervollständigen'}</span>
                  <ArrowUp className="h-[18px] w-[18px] flex-none max-[339px]:hidden" strokeWidth={2.5} aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Ist das Element im Bild? Über einen Ref-Rückruf statt `useRef`, weil Martas Beratung nach dem Laden den Platz wechselt. */
function useImBild<T extends Element>() {
  const [element, setElement] = useState<T | null>(null);
  const [imBild, setImBild] = useState(false);
  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') { setImBild(false); return; }
    const beobachter = new IntersectionObserver(([e]) => setImBild(e.isIntersecting));
    beobachter.observe(element);
    return () => beobachter.disconnect();
  }, [element]);
  return [setElement, imBild] as const;
}

// ── Die Seite vor dem Speichern: Minimal ──────────────────────────────────────────────────────────────────────────────
export function EinstiegMinimal({
  anrede, lead, onBestpreis, heimEigenanteil, heimQuelle,
  laedt: listeLaedt, zeilen, gesamt = 0, gehalteneEinladungen, vorschlaegeVorhanden, bereitsBearbeitet, formular, sterne, vorgemerkte,
  onListeZumFormular, onObenZumFormular, onAblaufZumFormular, onKostenAufgeklappt, onFaqGeoeffnet, weitereAnzeigen, fassung = 'alt',
}: {
  /** Anrede für „Guten Tag, …“ (customerSalutation), ohne Anrede nur „Guten Tag“. */
  anrede: string | null;
  lead: Lead | null;
  onBestpreis: () => void;
  heimEigenanteil: number;
  heimQuelle: string;
  /** Vorschläge laden noch (Sitzung, Liste oder Einladungsstand) → Platzhalterzeilen. */
  laedt: boolean;
  /** Die sichtbaren Pflegekräfte als `PflegekraftZeile`, in der neuen Fassung als `PassendZeile` (Reihenfolge wie die Karten). */
  zeilen: ReactNode[];
  /** Registry #216: alle passenden, offenen Pflegekräfte mit Foto, für „5 von 267“ neben der Überschrift (`listeZahl`). */
  gesamt?: number;
  gehalteneEinladungen: number;
  vorschlaegeVorhanden: boolean;
  bereitsBearbeitet: ReactNode;
  /** Das offene Formular (AngebotCard mit `stand75b8df8`). */
  formular: ReactNode;
  sterne: SterneStand | null;
  vorgemerkte: VorgemerkteKraft[];
  /** Knopf im Kasten unter der Liste: Sprung zum Formular (Messpunkt `zur_pflegesituation`, Quelle `hauptknopf` wie der
   *  Knopf unter der Liste bis #162). */
  onListeZumFormular?: () => void;
  /** Oberer Knopf der neuen Fassung (Messpunkt `zur_pflegesituation`, Quelle `oben`). */
  onObenZumFormular?: () => void;
  /** A/B-Test (Registry #236): `neu` = PassendeListe statt der Liste hier, dazu andere Worte über dem Formular (`formularKopf`)
   *  und in Schritt 1 des Ablaufs. `wartet`: Der Server hat noch nicht geantwortet, zu sehen sind Platzhalter ohne Text. */
  fassung?: PortalFassung;
  /** ENTWURF 14.11.2026: Textlink „5 weitere Pflegekräfte anzeigen“ unter der letzten Zeile; null = kein Link mehr. */
  weitereAnzeigen?: { anzahl: number; onClick: () => void } | null;
  /** „Pflegesituation vervollständigen“ in „So geht es weiter“: Sprung zum Formular (Messpunkt `zur_pflegesituation`, Quelle
   *  `schritte`). Ohne Rückruf bleibt der Schritt reiner Text. */
  onAblaufZumFormular?: () => void;
  onKostenAufgeklappt?: () => void;
  onFaqGeoeffnet?: (schluessel: string) => void;
}) {
  // Formular im Bild: Martas Reiter klappt dort ein (den festen Knopf, der hier früher wegfuhr, gibt es seit #162 nicht mehr).
  const [formularImBild, setFormularImBild] = useState(false);
  useEffect(() => {
    const ziel = document.getElementById('patientendaten');
    if (!ziel || typeof IntersectionObserver === 'undefined') return;
    const beobachter = new IntersectionObserver(([e]) => setFormularImBild(e.isIntersecting || e.boundingClientRect.top < 0));
    beobachter.observe(ziel);
    return () => beobachter.disconnect();
  }, []);
  // Marta-Kasten im Bild → Reiter weg (sonst steht Marta doppelt da). Seit Registry #216 auch bei ihrer Beratung unter der Liste
  // bzw. unter dem Formular: Dort läge der Reiter sonst über ihrem WhatsApp-Knopf.
  const [martaUnten, martaUntenImBild] = useImBild<HTMLDivElement>();
  const [martaBeratung, martaBeratungImBild] = useImBild<HTMLDivElement>();
  // Marta erreichbar (täglich 8–20 Uhr deutscher Zeit)? Jede Minute neu, damit eine offene Seite um 20 Uhr umspringt.
  const [erreichbar, setErreichbar] = useState(() => istErreichbar());
  useEffect(() => {
    const t = window.setInterval(() => setErreichbar(istErreichbar()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  // Breite Fenster (Registry #229): Preis und Marta links, alles Übrige rechts. Marta steht dort immer im Bild, deshalb entfallen
  // ihr Platz in der Liste, der Reiter am Rand und der Kasten ganz unten.
  const breit = useAbBreite(BREIT_AB);
  const zweiSpalten = useAbBreite(ZWEI_SPALTEN_AB);
  const neu = fassung === 'neu';
  const laedt = listeLaedt || fassung === 'wartet';
  const anzahl = zeilen.length;
  const leer = !laedt && anzahl === 0;
  // Kasten unter der Liste nur, wenn Zeilen da sind; Marta steht dann darin, sonst (Liste lädt oder ist leer) unter dem Formular.
  // Die neue Fassung zeigt beides schon beim Laden: Wer oben den Knopf nimmt, dem springt das Formular sonst weg.
  const mitKasten = (neu ? laedt || anzahl > 0 : !laedt && anzahl > 0) && !!onListeZumFormular;
  const hinweis = (titel: string, text: string) => (
    <div className="border-t border-pm-line-soft px-5 pt-4 pb-5 text-center">
      <p className="text-[15px] font-semibold mb-1 text-pm-ink">{titel}</p>
      <p className="text-[14px] leading-relaxed text-pm-muted">{text}</p>
    </div>
  );
  // ENTWURF 14.11.2026: Textlink unter der letzten Zeile, höchstens zweimal (danach null). Farbe wie die übrigen Links (Taupe,
  // unterstrichen); Grün nur für Knöpfe (Martin 14.11.: „niemals einen grünen Link verwenden“).
  const weitereKnopf = weitereAnzeigen && (
    <button
      type="button"
      onClick={weitereAnzeigen.onClick}
      className={`${FOKUS} focus-visible:outline-offset-[-3px] flex min-h-[52px] w-full items-center justify-center gap-1.5 ${breit ? '' : 'border-t border-pm-line-soft '}px-4 text-[16px] font-semibold text-pm-taupe-ink underline decoration-pm-taupe/40 underline-offset-4 hover:bg-pm-paper hover:decoration-pm-taupe-ink`}
      data-weitere-anzeigen
    >
      {weitereText(weitereAnzeigen.anzahl)}
      <ChevronDown className="h-[18px] w-[18px] flex-none" strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
  const marta = (
    <MartaBox sterne={sterne} erreichbar={erreichbar} hinweisAusserhalb={AUSSERHALB_ZEITEN} ohneVertrauen ohneRahmen mitNummer={breit} titel={MARTA_BERATUNG_TITEL} />
  );
  // Registry #216 (Martin: „oder kontaktieren uns“): der Standard-Baustein von unter dem Formular, hier Teil der Karte.
  const martaInDerListe = mitKasten && !zweiSpalten && (
    <div ref={martaBeratung} className="border-t border-pm-line-soft px-4 pt-4 pb-5 md:px-6" data-marta-beratung>{marta}</div>
  );
  // Rechte Spalte ab 1.200 px, darunter die eine Spalte wie bisher.
  const rechts = 'min-[1200px]:col-start-2 min-[1200px]:mx-0 min-[1200px]:max-w-none min-[1200px]:px-0';
  return (
    // `overflow-x-clip` (kein Scrollbereich, sticky bleibt): der halb eingeschobene Kontakt-Reiter ragt über den rechten
    // Rand und darf keinen Querscroll erzeugen.
    <div className="bg-pm-grund overflow-x-clip" data-einstieg="minimal">
    {/* Registry #229 (Martin 30.12.2026: „eine angepasst desktop-version“): ab 1.200 px zwei Spalten, 396 px für Preis und Marta.
        Immer derselbe Aufbau im Dokument, damit das Formular beim Verändern der Fensterbreite seine Eingaben behält. */}
    <div className="min-[1200px]:mx-auto min-[1200px]:grid min-[1200px]:max-w-[1200px] min-[1200px]:grid-cols-[396px_minmax(0,1fr)] min-[1200px]:gap-x-6 min-[1200px]:px-6 min-[1200px]:pb-12">
      {/* Erster Teil: Gruß, Angebotskarte, Pflegekräfte. */}
      {/* Seitenrand 12 px, unter 375 px 8 px (Android 360: mehr Platz für die Zeilen). */}
      <div className="max-w-3xl mx-auto px-3 max-[374px]:px-2 min-[1200px]:contents">
        {/* Kopf: Gruß klein, Titel groß, Preiskarte (Martin 13.11.2026; Begründung an KopfBereich). */}
        <KopfBereich
          anrede={anrede} lead={lead} heimEigenanteil={heimEigenanteil} heimQuelle={heimQuelle} sterne={sterne}
          onBestpreis={onBestpreis} onKostenAufgeklappt={onKostenAufgeklappt}
          darunter={zweiSpalten ? <div className={`${KARTE} px-6 py-5`} data-marta-beratung>{marta}</div> : undefined}
        />

        {/* id = Sprungziel des Mail-Deeplinks `goto=matches`. Ohne Vorschläge (und ohne Hinweis) entfällt der Abschnitt. */}
        {!(leer && gehalteneEinladungen === 0 && !vorschlaegeVorhanden) && (
          <section id="pflegekraefte" style={{ scrollMarginTop: 96 }} aria-labelledby="pflegekraefte-titel" className={`${KARTE} mt-3 overflow-hidden min-[1200px]:col-start-2 min-[1200px]:mt-0`}>
            {neu && mitKasten && onListeZumFormular ? (
              <PassendeListe
                laedt={laedt} zeilen={zeilen} zahl={listeZahl(anzahl, gesamt)} knopfZeile={LISTE_KNOPF_ZEILE} breit={breit} marta={martaInDerListe}
                onOben={onObenZumFormular ?? onListeZumFormular} onUnten={onListeZumFormular} onWeitere={weitereAnzeigen?.onClick ?? null}
              />
            ) : (<>
            {/* Auch „15 von 267“ passt ab 360 px neben die Überschrift (unter 390 px dafür etwas enger), sonst spränge die Liste
                beim Tipp auf „weitere“. Nur am kleinsten Handy (320 px) steht die Zahl von Anfang an darunter. */}
            <h2 id="pflegekraefte-titel" className={`flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pt-3.5 pb-2.5 text-[18px] font-semibold leading-6 text-pm-ink max-[389px]:gap-x-1.5 max-[374px]:gap-x-1 ${LISTE_KOPF_BREIT}${fassung === 'wartet' ? ' invisible' : ''}`}>
              {LISTE_TITEL}
              {!laedt && anzahl > 0 && (
                <span className="whitespace-nowrap rounded-full bg-pm-grund px-2 py-px text-[13px] font-semibold leading-5 tabular-nums text-pm-muted max-[389px]:px-1.5 max-[389px]:text-[12px]" data-liste-zahl>{listeZahl(anzahl, gesamt)}</span>
              )}
            </h2>
            {(laedt || anzahl > 0) && <p className={`-mt-1 px-4 pb-3.5 text-[15px] leading-5 text-pm-muted ${LISTE_SATZ_BREIT}${fassung === 'wartet' ? ' invisible' : ''}`} data-liste-zeile>{LISTE_ZEILE}</p>}
            {laedt ? (
              <ul className={LISTE_BREIT} aria-busy="true" aria-label="Wir laden Ihre Pflegekräfte …">
                {/* Zweispaltig sechs statt fünf: das sechste Feld trägt danach „5 weitere Pflegekräfte anzeigen“. */}
                {Array.from({ length: breit ? PLATZHALTER + 1 : PLATZHALTER }, (_, i) => <Platzhalterzeile key={i} />)}
              </ul>
            ) : anzahl > 0 ? (
              <>
                <ul className={LISTE_BREIT}>
                  {zeilen}
                  {/* Zweispaltig: im freien Feld neben der letzten Pflegekraft, bei gerader Zahl über beide Spalten. */}
                  {breit && weitereKnopf && (
                    <li className={`flex border-t border-pm-line-soft${anzahl % 2 === 0 ? ' col-span-2 !border-r-0' : ''}`} data-weitere-feld>{weitereKnopf}</li>
                  )}
                  {breit && !weitereKnopf && anzahl % 2 === 1 && <FreiesFeld />}
                </ul>
                {!breit && weitereKnopf}
                {/* Registry #163, 14.11.2026 (Martin: „Im Portal fehlt der Text und Button unter den PKs“): Knopf grün über die ganze
                    Breite, Pfeil nach unten (das Formular steht direkt darunter). Registry #216 (28.12.2026, Martin: „die gucken sich
                    die Pflegekräfte manchmal an und denken: ‚Oh, die passen vielleicht alle gar nicht‘“): Überschrift wie die der
                    Liste statt orangem Warnhinweis, kleine Zeile unter dem Knopf, darunter Marta. */}
                {/* Ab 768 px (Registry #229) stehen Text und Knopf nebeneinander. */}
                {mitKasten && (
                  <div className="border-t border-pm-line-soft px-4 pt-5 pb-5 md:grid md:grid-cols-[minmax(0,1fr)_304px] md:items-center md:gap-x-7 md:px-6 md:py-[22px]" data-liste-knopf>
                    <div>
                      <h3 className="text-[18px] font-semibold leading-6 text-pm-ink max-[374px]:text-[17px]" data-liste-hinweis-titel>{LISTE_HINWEIS_TITEL}</h3>
                      <p className="mt-2 text-[16px] leading-[22px] text-pm-ink" data-liste-hinweis>{LISTE_HINWEIS}</p>
                    </div>
                    <div>
                      <button
                        type="button"
                        onClick={onListeZumFormular}
                        className={`${FOKUS} mt-4 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[12px] bg-pm-green px-3 text-[16px] font-bold text-white hover:bg-pm-green-deep active:scale-[0.99] max-[339px]:text-[15px] md:mt-0`}
                      >
                        <span className="whitespace-nowrap">{LISTE_KNOPF}</span>
                        <ArrowDown className="h-[18px] w-[18px] flex-none max-[339px]:hidden" strokeWidth={2.5} aria-hidden="true" />
                      </button>
                      <p className="mt-2.5 text-center text-[14px] leading-5 text-pm-muted" data-liste-knopf-zeile>{LISTE_KNOPF_ZEILE}</p>
                    </div>
                  </div>
                )}
                {martaInDerListe}
              </>
            ) : gehalteneEinladungen > 0 ? (
              hinweis('Ihre Auswahl ist eingeladen', 'Die Pflegekräfte melden sich meist innerhalb von 1–2 Tagen. Sobald Rückmeldungen da sind, sehen Sie sie hier. Meldet sich niemand, schlagen wir Ihnen automatisch weitere Pflegekräfte vor.')
            ) : (
              hinweis('Alle aktuellen Vorschläge bearbeitet', 'Sie haben alle passenden Pflegekräfte durchgesehen. Wir schlagen Ihnen in Kürze weitere vor. Sie hören von uns.')
            )}
            </>)}
          </section>
        )}

      </div>

      {/* Pflegesituation mit offenem Formular direkt unter der Liste (13.11.2026). */}
      <div className={`max-w-3xl mx-auto px-3 max-[374px]:px-2 pb-4 space-y-4 ${rechts}`}>
        {bereitsBearbeitet && <div className="pt-6">{bereitsBearbeitet}</div>}
        <AbschnittPflegesituation vorgemerkte={vorgemerkte} formular={formular} schlicht />
        {/* Martin 13.11.2026: „einen Marta-Kasten … mit Anbieten von Beratung und dann Schreiben, Anrufen“ (Standard-Baustein
            MartaBox, ohne Siegel und Sterne, die stehen schon im Kopf), darunter „So geht es weiter“ wie in der guten Phase.
            Seit Registry #216 steht er oben in der Karte der Liste; hier nur noch, solange es dort keinen Kasten gibt. */}
        {!mitKasten && !zweiSpalten && (
          <div ref={martaBeratung} className="pt-2" data-marta-beratung>
            <MartaBox sterne={sterne} erreichbar={erreichbar} hinweisAusserhalb={AUSSERHALB_ZEITEN} ohneVertrauen mitNummer={breit} titel={MARTA_BERATUNG_TITEL} />
          </div>
        )}
        <div className="pt-2"><AblaufGutePhase onZumFormular={onAblaufZumFormular} neu={neu} /></div>
      </div>

      {/* Die Kostenkarte entfällt hier: ihre Aufstellung steht unter „Details“ in der Angebotskarte (Martin 08.11.). */}
      <div className={`max-w-3xl mx-auto px-3 max-[374px]:px-2 pt-2 pb-6 space-y-4 ${rechts}`}>
        <div className="pt-6">
          <FaqListe ruhig karte minimal onFrageGeoeffnet={onFaqGeoeffnet} />
        </div>
        {!zweiSpalten && (
          <div className="pt-4" ref={martaUnten}>
            <MartaBox sterne={sterne} erreichbar={erreichbar} hinweisAusserhalb={AUSSERHALB_ZEITEN} mitNummer={breit} />
          </div>
        )}
      </div>
    </div>
      {/* Martas Reiter: eigener Sticky-Anker über die ganze Seite (rechter Rand), im Formular eingeklappt, weg beim Marta-Kasten.
          Zweispaltig steht Marta immer links im Bild, dort gibt es ihn nicht. */}
      {!zweiSpalten && (
        <div className="sticky bottom-0 z-20 h-0" data-reiter-anker>
          <KontaktReiter eingeklappt={formularImBild} erreichbar={erreichbar} sterne={sterne} verborgen={martaUntenImBild || martaBeratungImBild} />
        </div>
      )}
    </div>
  );
}
