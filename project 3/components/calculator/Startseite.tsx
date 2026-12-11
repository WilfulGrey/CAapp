import Image from "next/image";
import { Header } from "@/components/calculator/Header";
import { TestimonialCard } from "@/components/calculator/TestimonialCard";
import { HowItWorks } from "@/components/calculator/HowItWorks";
import { BestpriceGuarantee } from "@/components/calculator/BestpriceGuarantee";
import { BestpreisSiegelLink } from "@/components/calculator/BestpreisSiegelLink";
import { FAQSection } from "@/components/calculator/FAQSection";
import { ComparisonSection, VergleichKurz } from "@/components/calculator/ComparisonSection";
import { FinalCTA } from "@/components/calculator/FinalCTA";
import { Footer } from "@/components/calculator/Footer";
import { MultiStepForm } from "@/components/calculator/MultiStepForm";
import { KeyBenefitsBar } from "@/components/calculator/KeyBenefitsBar";
import { homePageGraph, jsonLdString } from "@/lib/seo-schema";
import { BewertungsZeile } from "@/components/calculator/BewertungsZeile";
import { ladeSterneStand } from "@/lib/sterne-zeile-laden";
import { AUGENBRAUE, H2 } from "@/components/calculator/startStil";
import { AUSZEICHNUNG, ohneUmbruchTeile, TELEFON, ZIELSEITEN, type ZielseitenThema } from "@/lib/zielseiten";

// Die Startseite des Rechners als Baustein (seit 11.12.2026). „/" (app/page.tsx) rendert sie ohne Thema, Zeichen für
// Zeichen wie vorher. Die Zielseiten je Suchabsicht für Google Ads (app/24-stunden-pflege-kosten, …) geben ein Thema mit:
// eigene H1-Zeile, Unterzeile, Knopftext und Themenblock aus lib/zielseiten.ts; ohne Beträge (Plan 11.12.: keine Preise
// und Eigenanteile auf diesen Seiten), deshalb dort ohne Kostenvergleich, ohne Preis-Frage und ohne FAQ-Schema.

// Server-Komponente (seit 17.09.2026, vorher "use client"), damit die
// Bewertungszahl im ersten HTML steht statt nachzuspringen. Alle Bausteine mit
// Zustand oder Klicks tragen ihr eigenes "use client". Die Zahl kommt höchstens
// eine Stunde alt von primundus.de/api/bewertungen-stand (lib/sterne-zeile.ts).
//
// Je Anfrage gerendert, KEIN ISR (Registry #81, 20.09.2026): Mit
// `revalidate = 3600` lieferte Next 13.5.1 die Startseite am 20.09. früh an
// jeden Besucher als HTTP 304 ohne Inhalt aus (`x-nextjs-cache: HIT`, auch
// direkt am Render-Host) — weiße Seite für alle, die den Rechner nicht schon
// im Browser-Cache hatten. Bekannter Fehler dieser Next-Version: nach der
// Hintergrund-Neuberechnung bleibt ein 304 im ISR-Cache hängen. /kosten-berechnen
// rendert seit jeher je Anfrage (`force-dynamic`) und war gesund. Die Sterne
// bleiben trotzdem stündlich gecacht: der Abruf in lib/sterne-zeile-laden.ts
// nutzt den Next-Datencache (`next: { revalidate: 3600 }`), der auch in
// dynamischen Seiten gilt. (`dynamic = 'force-dynamic'` steht deshalb in jeder Seite, die den Baustein rendert.)

// Weihnachtsband unter der Kopfzeile bis einschließlich 26.12.2026 (Ende 27.12. 00:00 Uhr Berlin = 26.12. 23:00 UTC).
const WEIHNACHTEN_BIS = Date.UTC(2026, 11, 26, 23);
function weihnachtsStoererAn(): boolean {
  return Date.now() < WEIHNACHTEN_BIS;
}
// Goldpunkte an den Rändern des Bandes, nur am Computer
const WEIHNACHTS_PUNKTE: { l: string; t: string; g: number; hell?: boolean }[] = [
  { l: '2%', t: '30%', g: 3 }, { l: '6%', t: '72%', g: 2, hell: true }, { l: '10%', t: '24%', g: 2.5 }, { l: '15%', t: '62%', g: 2, hell: true },
  { l: '85%', t: '28%', g: 2.5 }, { l: '89%', t: '70%', g: 2, hell: true }, { l: '93%', t: '34%', g: 3 }, { l: '97%', t: '66%', g: 2 },
];
function WeihnachtsStern() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[13px] w-[13px] flex-none max-[374px]:hidden fill-[#D4A843] drop-shadow-[0_0_4px_rgba(212,168,67,0.6)] md:h-4 md:w-4">
      <path d="M12 1.5l1.9 7.1L21 10.5l-7.1 1.9L12 19.5l-1.9-7.1L3 10.5l7.1-1.9z" />
    </svg>
  );
}

// Text seit dem Abend des 24.10. (Martin nach OpenAI-Prüfung, „gesichert“ klang nach interner Planung): am Handy
// „Betreuung über Weihnachten möglich“ (Martin 13.11.2026, vorher „garantiert“), ab 768 px zusätzlich „, auch kurzfristig“. foto = Lage auf dem Hero-Foto
// (< 1024 px), sonst unter der Kopfzeile (ab 1024 px). Endet am 26.12. um 24 Uhr (Berlin), die Seite rendert dynamisch.
function WeihnachtsBand({ foto = false }: { foto?: boolean }) {
  if (!weihnachtsStoererAn()) return null;
  return (
    <aside
      aria-label="Weihnachten"
      className={`${foto ? 'absolute inset-x-0 top-0 z-10 border-b lg:hidden' : 'relative hidden border-y lg:block'} overflow-hidden border-[#D4A843]/60 bg-gradient-to-r from-[#123222] via-[#2A5C3F] to-[#123222] text-white`}
    >
      {WEIHNACHTS_PUNKTE.map((p) => (
        <span
          key={p.l + p.t}
          aria-hidden="true"
          className={`absolute hidden rounded-full md:block ${p.hell ? 'bg-white/70' : 'bg-[#D4A843]'}`}
          style={{ left: p.l, top: p.t, width: p.g, height: p.g }}
        />
      ))}
      <p className="relative mx-auto flex max-w-[1256px] items-center justify-center gap-2 px-3 py-2.5 min-[375px]:px-3.5 md:gap-3.5 md:px-5 md:py-3">
        <WeihnachtsStern />
        <span className="whitespace-nowrap text-[14px] font-semibold leading-tight max-[374px]:text-[13px] min-[390px]:text-[14.5px] md:text-[16.5px]">
          Betreuung über <strong className="font-extrabold text-[#D4A843]">Weihnachten</strong> möglich
          <span className="hidden md:inline">, auch kurzfristig</span>
        </span>
        <WeihnachtsStern />
      </p>
    </aside>
  );
}

// Anruf direkt unter dem Hero-Knopf (Zielseite „sofort“): ganze Zeile tippbar, Nummer bricht nie um. Zeiten wie im
// Schluss-Band (FinalCTA, Memory erreichbarkeit-notfallnummer).
function AnrufZeile() {
  return (
    <a
      href={TELEFON.href}
      aria-label={`Anrufen: ${TELEFON.anzeige}`}
      className="mt-3 flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#1C1C1C]/15 bg-white px-4 py-2.5 text-[15.5px] text-[#2E2E2E] transition-colors hover:border-[#8B7355]"
    >
      <svg className="h-[18px] w-[18px] flex-none text-[#1C1C1C]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.95.68l1.5 4.5a1 1 0 01-.5 1.21l-2.26 1.13a11.04 11.04 0 005.52 5.52l1.13-2.26a1 1 0 011.21-.5l4.5 1.5a1 1 0 01.68.95V19a2 2 0 01-2 2h-1C9.72 21 3 14.28 3 6V5z" />
      </svg>
      <span>
        <span className="max-[374px]:hidden">{TELEFON.frage} </span>
        <strong className="whitespace-nowrap font-bold text-[#1C1C1C]">{TELEFON.anzeige}</strong>
        <span className="whitespace-nowrap text-[#5A5A5A]"> · {TELEFON.zeiten}</span>
      </span>
    </a>
  );
}

export async function Startseite({ thema }: { thema?: ZielseitenThema } = {}) {
  const bewertung = await ladeSterneStand();
  const z = thema ? ZIELSEITEN[thema] : null;
  return (
    <div className="min-h-screen bg-[#F8F7F5]">
      {/* Service + FAQPage-JSON-LD: landet über den SSR-Prerender im
          initialen HTML. */}
      {!z && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdString(homePageGraph()) }}
        />
      )}
      <Header />
      {/* Weihnachtsband (Martin 24.10.2026, Entwurf A „Nur Band, überall“) — dasselbe Band wie auf primundus.de
          (components/layout/WeihnachtsBand.tsx dort). Am Computer (ab 1024 px) unter der Kopfzeile; darunter liegt es
          deckend auf der Oberkante des Fotos (Martin: „Ja, am Handy aufs Foto“), damit nichts nach unten rutscht. */}
      <WeihnachtsBand />

      {/* Hero Section - Split Layout on Desktop */}
      {/* FESTER Abstand statt vertikaler Zentrierung (Martin 16.08.: "oben
          ist jetzt zu viel Luft zum Menuebalken auf Desktop").
          Vorher: `lg:min-h-[90vh] lg:flex lg:items-center`. Der Hero ist
          aber nur ~580px hoch, der Rest der 90vh wurde als Luft ueber und
          unter dem Inhalt verteilt — gemessen 156px zwischen Header und
          Kicker, und auf hohen Bildschirmen waere es noch mehr geworden.
          Jetzt ein Padding, das auf jeder Bildschirmhoehe gleich bleibt. */}
      <div className="w-full lg:bg-gradient-to-b lg:from-[#F8F7F5] lg:via-white lg:to-white lg:pb-4 lg:pt-12">
       <div className="w-full">
        {/* Mobile/Tablet: Stacked Layout.
            CRO 15.08. (Funnel-Befund): Beim Laden war KEIN Antwort-Button
            sichtbar (erster Button bei 824px, Viewport endet bei 812px) —
            nur 38 % beantworteten die erste Frage, danach liefen 95 % durch.
            Deshalb steht der Wizard direkt unter der H1.

            NEUE GEWICHTUNG (Martin 16.08.: "wirkt so billig"): Bis dahin
            galt "alles über dem Cookie-Banner" als harte Regel — dafür
            wurde das Foto auf einen 188px-Briefschlitz gestaucht, Abstände
            gekürzt und zuletzt sogar ein Logo-Balken aufs Bild gelegt. Das
            Ergebnis wirkte gedrängt und billig, und das Banner ist nach
            EINEM Tipp weg. Bindend ist jetzt nur noch: Frage + ERSTER
            Antwort-Button sofort sichtbar (87 % wählen ohnehin Antwort 1);
            Button 2 darf beim Erstkontakt hinterm Banner liegen. Vertrauens-
            würdigkeit ist bei dieser Kaufentscheidung selbst ein
            Conversion-Faktor. */}
        {/* EIN Hero fuer alle Breiten (Martin 16.08.: "Desktop auch anpassen"
            + "warum waechst das Siegel nicht mit, wenn man den Bildschirm
            groesser zieht — du musst es also responsive machen, alles").

            Vorher waren es ZWEI Heroes: `lg:hidden` mit der neuen Botschaft
            und `hidden lg:grid` mit der alten ("die bezahlbare Alternative
            zum Pflegeheim", Preiszeile, drei andere Bullets). Sie sind
            auseinandergedriftet, weil jede Aenderung nur eine Seite traf —
            und beide H1 standen gleichzeitig im HTML.

            Jetzt: ein Block, mobil gestapelt (Foto oben), ab lg zweispaltig
            (Text links, Foto rechts). Eine H1, ein Text, ein Button.

            SIEGEL skaliert mit dem Foto: Breite in PROZENT statt fester
            Pixelhoehe. Das Foto waechst ueber `aspect-[1100/941]` mit der
            Spalte, das Siegel jetzt genauso — bei 375px ~67px wie bisher,
            darueber proportional (gedeckelt, damit es auf sehr breiten
            Schirmen nicht das Motiv frisst). Auch Abstaende prozentual,
            sonst klebt es bei grossen Breiten in der Ecke. */}
        {/* Der Abstand zum Menue sitzt am Wrapper darueber (lg:pt-12), nicht
            hier — sonst addieren sich zwei Paddings. */}
        {/* Eine Seitenbreite mit primundus.de (Martin 27.09.2026): Inhalt 1216 px, Behälter 1256 px mit
            px-5 — Logo im Kopf, Hero und Fußzeile schließen links und rechts gleich ab. */}
        <div className="mx-auto grid w-full max-w-[1256px] items-center lg:grid-cols-[46fr_54fr] lg:gap-12 lg:px-5 xl:gap-16">

          {/* Kosten-Zielseite: die Textspalte ist mit dem Vergleich lang; am Computer bleibt das Foto oben statt mittig. */}
          <div className={`relative aspect-[1100/941] w-full overflow-hidden bg-[#F8F7F5] lg:order-2 lg:rounded-2xl${z?.vergleich ? ' lg:self-start' : ''}`}>
            <WeihnachtsBand foto />
            <Image
              src="/images/PM-Header-Shooting_hero-v3.webp"
              alt="Betreuungskraft und Seniorin zu Hause im Wohnzimmer"
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 54vw"
              className="object-cover"
            />
            {/* Siegel links im Foto (Martin 16.08.: "nur Siegel im Header
                links wie damals"). Ich hatte es zwischenzeitlich vom Foto
                genommen — Martin hat das revidiert, die Entscheidung steht,
                NICHT wieder "aufraeumen". Klickbar auf die Testsieger-
                Sektion, weil die content-checkliste zur Auszeichnung einen
                Beleg-Link verlangt; das Jahr steht auf dem Siegel selbst. */}
            <a
              href="#testsieger"
              className="absolute bottom-[4%] left-[4%] z-10 block w-[18%] min-w-[62px] max-w-[150px]"
              aria-label="Testsieger DIE WELT, 6× in Folge — zur Original-Veröffentlichung"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/primundus_testsieger-2021.webp"
                alt="Testsieger DIE WELT Service-Champions"
                className="block h-auto w-full drop-shadow-[0_2px_10px_rgba(0,0,0,0.25)]"
              />
            </a>
            {/* Bestpreisgarantie-Siegel rechts im Foto (Martin 12.09.: „das ist
                das Entscheidende — ich will das auf der Website sehen"),
                Gegenstück zum WELT-Siegel links; führt zur Garantie-Seite. */}
            {/* Bestpreisgarantie-Siegel links neben dem WELT-Siegel (Martin 12.09.),
                unten bündig; öffnet das kompakte Pop-up. */}
            <BestpreisSiegelLink className="absolute bottom-[4%] left-[25%] z-10 block w-[34%] min-w-[130px] max-w-[240px]" />
          </div>

          {/* Weisser Grund auf dem Handy (Martin 16.08.): die Medialogos
              bringen eigene weisse Kaesten mit, die sich auf dem warmen
              #F8F7F5 als graue Rechtecke abzeichnen. Ab lg traegt der
              Abschnitt ohnehin seinen eigenen Verlauf. */}
          {/* pb klein: die Beweis-Zeile darunter setzt den weissen Bereich
              fort und bringt ihren eigenen Abstand mit. */}
          <div className="bg-white px-5 pb-2 pt-6 text-left lg:order-1 lg:bg-transparent lg:px-0 lg:py-0">
            <div className="mx-auto max-w-[560px] lg:mx-0 lg:max-w-none">

              {/* DER KERN, NICHT DIE DIENSTLEISTUNG (Martin 16.08.: "warum
                  erklaeren wir die Dienstleistung, statt auf den Kern
                  einzugehen?"). Acht Fassungen davor beschrieben die
                  Mechanik. Der Kern ist die Entscheidung, vor der die
                  Person steht: Heim oder nicht.

                  Belegt durch die Abstimmung mit SEA/SEO (16.08.): die
                  konvertierenden Ads-Suchbegriffe sind Wettbewerber-Namen +
                  "erfahrungen". Wer so sucht, ist in der AUSWAHLPHASE und
                  braucht keine Erklaerung des Modells. 87 % der Warm-up-
                  Antworten sind "fuer eine:n Angehoerige:n".

                  KICKER STEHT IN DER H1 (Martin: "der Kunde muss zumindest
                  einen Kontext haben" + "vielleicht auch 24 Stunden Pflege
                  vom Testsieger") — traegt Kategorie, Keyword und
                  Vertrauensanker in EINER Zeile, das Siegel im Foto belegt
                  ihn. Damit steht "24-Stunden-Pflege" wieder IN der H1. */}
              {/* Zielseite „anbieter“ (Martin 11.12.2026): „6× Testsieger DIE WELT“ statt der Kopfzeile, außerhalb der H1 (dort
                  bleibt das Suchwort allein), Link auf die Testsieger-Karte mit der Veröffentlichung; Siegel im Foto darüber. */}
              {z?.auszeichnung && (
                <a href="#testsieger" className="mb-2.5 inline-block text-[14px] font-semibold uppercase tracking-[0.07em] text-[#E76F63] underline decoration-[#E76F63]/40 underline-offset-4 lg:mb-3 lg:text-[18px] lg:tracking-[0.06em]">
                  {AUSZEICHNUNG}
                </a>
              )}
              <h1 className="mb-3.5 tracking-tight text-[#1C1C1C]">
                {/* Auf dem Desktop groesser (Martin 16.08.): 14px standen
                    dort unter einer 44px-H1 wie eine Fussnote. */}
                {!z?.auszeichnung && (
                <span className="mb-2.5 block text-[14px] font-semibold uppercase tracking-[0.07em] text-[#E76F63] lg:mb-3 lg:text-[18px] lg:tracking-[0.06em]">
                  {/* KEINE Zahl im Hero (Martin 28.08.2026: "hier im Hero
                      nie diese 6x schreiben"). "– 6× in Folge" brach die
                      Zeile auf dem Desktop um und drueckte "IN FOLGE" allein
                      in Zeile zwei. Der Vertrauensanker sitzt ohnehin im
                      Siegel auf dem Foto daneben; die Zahl gehoert dorthin,
                      wo sie ein Argument stuetzt, nicht in die Ueberschrift. */}
                  24-Stunden-Pflege vom Testsieger
                </span>
                )}
                {/* Wortlaut von Martin (31.10.2026, „der Text darunter bleibt“).
                    Zeilenausgleich: „Passende Pflegekräfte“ ist bei 33 px 355 px
                    breit und passte unter 396 px Breite nicht in eine Zeile; die
                    H1 wurde dreizeilig und schob den Knopf 37 px tiefer. Die
                    Schrift folgt deshalb am Handy der Textspalte (Breite − 40 px),
                    ab 402 px bleibt es bei 33 px. Am Computer dasselbe: Bei 44 und
                    50 px brach sie in „Passende / Pflegekräfte sofort / finden.“;
                    die Spalte ist ab 1024 px 430 px und ab 1280 px 530 px breit. */}
                <span className="block text-[length:min(33px,calc((100vw-40px)*0.0911))] font-extrabold leading-[1.1] tracking-[-0.03em] sm:text-[40px] lg:text-[39px] xl:text-[48px]">
                  {z
                    ? ohneUmbruchTeile(z.h1).map((t, i) => (t.ganz ? <span key={i} className="whitespace-nowrap">{t.text}</span> : t.text))
                    : 'Passende Pflegekräfte sofort finden.'}
                </span>
              </h1>

              {/* Wortlaut von Martin (16.08.). Beschreibt nichts mehr, sagt
                  zu, was auf den Klick folgt — fuer den Vergleichs-Sucher
                  ist genau das die neue Information. "Heim" ist die
                  Alternative, die der Kunde selbst erwaegt, kein benannter
                  Wettbewerber (§6 UWG unkritisch). */}
              {/* Zwei Anker im Satz (Martin 17.08.: "wollen wir hier noch mehr
                  Aufmerksamkeit erzeugen, damit es nicht ueberlesen wird, dass
                  wir Angebot und passende Pflegekraefte zeigen?"). Die Zeile war
                  durchgehend grau — beim Ueberfliegen verschwanden genau die
                  beiden Dinge, die sie wertvoll machen. Bewusst NUR zwei —
                  eine dritte Hervorhebung wuerde die Hierarchie aufheben.
                  Dunkelgrau + halbfett statt Koralle — Koralle wuerde mit dem
                  Button direkt darunter konkurrieren. */}
              {/* Satzende seit 17.09.2026 „Anreise in 3 Tagen möglich" statt
                  „100 % kostenfrei und unverbindlich" (Martin: „aus den 5
                  Punkten rausnehmen und im Hero machen statt kostenlos und
                  unverbindlich"). Wortlaut wie in Anzeigen und Ablauf-Plakette
                  (seit 14.09.). Darunter stehen seit Registry #158 die Punkte
                  des Portals (Keine Vorauszahlung / Keine Vermittlungsgebühr /
                  Keine Mindestlaufzeit); „Kein Vertrag vor Ihrer Auswahl"
                  ist dort entfallen (Martin 09.11.). */}
              {z ? (
                <p className="mb-6 max-w-[520px] text-[16px] leading-relaxed text-[#2E2E2E] lg:text-[18px]">
                  {ohneUmbruchTeile(z.unterzeile).map((t, i) => (t.ganz ? <span key={i} className="whitespace-nowrap">{t.text}</span> : t.text))}
                </p>
              ) : (
              <p className="mb-6 max-w-[520px] text-[16px] leading-relaxed text-[#2E2E2E] lg:text-[18px]">
                Sehen Sie in 2 Minuten,{" "}
                <span className="font-semibold text-[#3D3D3D]">was es kostet</span> und{" "}
                {/* Die Zusage bleibt als EINE Zeile zusammen, der Strich haengt
                    am Wort davor. Ohne das brach es auf dem iPhone in
                    „– Anreise" / „in 3 Tagen möglich." (gemessen 390 px). Nach
                    einem Gedankenstrich darf der Browser trotz geschuetztem
                    Leerzeichen umbrechen — deshalb nowrap statt &nbsp;. */}
                <span className="font-semibold text-[#3D3D3D]">welche Pflegekräfte verfügbar sind</span>&nbsp;–{" "}
                <span className="whitespace-nowrap">Anreise in 3 Tagen möglich.</span>
              </p>
              )}

              {/* CTA-Modus jetzt auf ALLEN Breiten. Vorher lief auf dem
                  Desktop der Fragebogen inline und mobil der Button — zwei
                  Interaktionsmodelle auf einer Seite. Das Overlay ist seit
                  heute ein echtes Modal (fixed, oben im Bild, eigener
                  Scrollbereich) und funktioniert in jeder Breite.
                  Die Punkte unter dem Button stecken in MultiStepForm. */}
              <div className="mb-7 max-w-md">
                <MultiStepForm mode="cta" bewertung={bewertung} knopfText={z?.knopf} unterDemKnopf={z?.anruf ? <AnrufZeile /> : undefined} />
                {/* Zielseite „kosten“: Pflegeheim-Vergleich mit Beträgen direkt unter Knopf und Punkten, vor den Sternen. */}
                {z?.vergleich && (
                  <div className="mt-7">
                    <VergleichKurz />
                  </div>
                )}
                {/* Bewertungssterne zentriert unter dem letzten Punkt, vor den
                    Logos (Martin 17.09.2026). */}
                <BewertungsZeile stand={bewertung} />
              </div>

              {/* Themenblock der Zielseite (nur mit Thema): unter Knopf, Punkten und Sternen, vor „Bekannt aus“. */}
              {z && (
                <section aria-labelledby="thema-titel" className="mb-7 max-w-md rounded-[20px] border border-[#E5E3DF] bg-[#F8F7F5] px-5 py-5 lg:bg-white">
                  <h2 id="thema-titel" className="text-[19px] font-bold leading-snug text-[#1C1C1C]">{z.block.titel}</h2>
                  {z.block.absaetze.map((a) => (
                    <p key={a} className="mt-2.5 text-[16px] leading-[1.55] text-[#3D3D3D]">
                      {ohneUmbruchTeile(a).map((t, i) => (t.ganz ? <span key={i} className="whitespace-nowrap">{t.text}</span> : t.text))}
                    </p>
                  ))}
                </section>
              )}

            </div>
          </div>
        </div>

        {/* Nur noch die MEDIALOGOS unter Bild und Text, ueber die volle
            Breite (Martin 16.08.).

            Die Testsieger-Zeile stand hier bis eben daneben und ist RAUS:
            "brauchen wir im Header nicht, weil im Bild und darunter sofort
            sichtbar" — das Siegel liegt im Foto, und die Testsieger-Sektion
            mit dem Beleg-PDF folgt weiter unten auf der Seite. Sie dreimal
            zu zeigen war Wiederholung, kein Beweis. */}
        <div className="bg-white lg:bg-transparent">
          <div className="mx-auto w-full max-w-[1256px] px-5 pb-2 lg:pb-0 lg:pt-10">
            {/* Linie OBEN und UNTEN (Martin 16.08.: "auch unter den Logos
                einen Strich wie drueber") — die Reihe wird dadurch zu einem
                eigenen Band statt zu einem offenen Anhaengsel. */}
            <div className="mx-auto max-w-[560px] border-t border-[#E5E3DF] py-6 lg:mx-0 lg:max-w-none lg:border-b">
              <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8B8B8B]">Bekannt aus</p>
              {/* Ab lg ueber die ganze Breite verteilt statt in einer Ecke
                  geklumpt — dafuer `justify-between`. Bild der Frau + FAZ
                  erst ab sm, sonst wird die Reihe auf dem Handy zu eng. */}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 sm:gap-x-5 lg:gap-x-8">
                <img src="/images/media/ard.webp" alt="ARD" loading="lazy" decoding="async" className="h-[20px] object-contain opacity-80 sm:h-[24px] lg:h-[32px]" />
                <img src="/images/media/ndr.webp" alt="NDR" loading="lazy" decoding="async" className="h-[20px] object-contain opacity-80 sm:h-[24px] lg:h-[32px]" />
                <img src="/images/media/sat1.webp" alt="SAT.1" loading="lazy" decoding="async" className="h-[20px] object-contain opacity-80 sm:h-[24px] lg:h-[32px]" />
                <img src="/images/media/die-welt.webp" alt="Die Welt" loading="lazy" decoding="async" className="h-[20px] object-contain opacity-80 sm:h-[24px] lg:h-[32px]" />
                <img src="/images/media/bild-der-frau.webp" alt="Bild der Frau" loading="lazy" decoding="async" className="hidden h-[20px] object-contain opacity-80 sm:block sm:h-[24px] lg:h-[32px]" />
                <img src="/images/media/frankfurter-allgemeine.webp" alt="Frankfurter Allgemeine" loading="lazy" decoding="async" className="hidden h-[20px] object-contain opacity-80 sm:block sm:h-[24px] lg:h-[32px]" />
              </div>
            </div>
          </div>
        </div>
       </div>
      </div>

      {/* Registry #155 (Martin 09.11.2026: „Pass das mal alles an. Genau so“): unter dem Kopf im Look von Formular und Portal,
          heller Grund, weiße Karten, EINE Reihenfolge für alle Breiten (vorher Ablauf und Karten doppelt im Quelltext, je nach
          Breite versteckt). Entfallen: „Was ist 24-Stunden-Pflege?“, „Ist 24-Stunden-Pflege für Sie geeignet?“ (die Voraussetzung
          „Grundmobilität“ widersprach Frage 4 mit „Bettlägerig“) und „Rundum versorgt“; ihr Kern steht in den Fragen. Die Anker
          #ablauf, #kundenstimmen, #testsieger, #kostenvergleich bleiben (Sitelinks, Pria). */}
      <div className="bg-[#F2F1EE]">
        <HowItWorks />

        {/* ENTWURF 16.11.2026: Stimmen auf dem dunklen Band wie primundus.de (Martin 23.09.: „überall dunkel“), Überschrift im
            Stil von primundus.de; Karten, Wortlaut und Herkunftszeile unverändert. */}
        <section id="kundenstimmen" className="scroll-mt-24 bg-[#191715] px-5 py-14 lg:py-20">
          <div className="mx-auto max-w-[560px] lg:max-w-[1216px]">
            <p className={`${AUGENBRAUE} !text-[#C9B79C]`}>Kundenstimmen</p>
            <h2 className={`${H2} !text-[#F2EDE5] mb-6`}>Das sagen unsere Familien</h2>
            <TestimonialCard bewertung={bewertung} dunkel />
          </div>
        </section>

        <BestpriceGuarantee />
        {!z && <ComparisonSection />}
        <FAQSection ohnePreis={!!z} />
        <FinalCTA bewertung={bewertung} />
      </div>
      <Footer />
    </div>
  );
}
