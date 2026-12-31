// Neue Fassung der Liste vor dem ersten Speichern (A/B-Test t3, Registry #236, Martin 31.12.2026: „Ja, bauen und starten“).
//
// Freigegebenes Bild: seo-reports/analysen/portal-neu-2026-12-31/vergleich-heute-neu.png. Gegenüber der heutigen Fassung
// (EinstiegMinimal.tsx): erst erklären und der grüne Knopf, dann drei statt fünf Pflegekräfte, an jeder, was zum Kunden passt
// (PassendZeile.tsx), danach noch einmal Erklärung und Knopf. Preis, Formularfelder und alles nach dem Speichern sind gleich.
//
// Beim Laden steht schon alles außer den Pflegekräften da. Der Knopf oben ist dann schon zu sehen (beim ersten Besuch lädt die
// Liste 8–29 s), und das Formular darunter springt nicht weg, wenn sie fertig ist.
import type { ReactNode } from 'react';
import { ArrowDown, ChevronDown } from 'lucide-react';

/** So viele Pflegekräfte zeigt die neue Fassung zuerst; je Tipp auf den Link darunter kommen fünf dazu, höchstens zweimal. */
export const NEU_ANZAHL = 3;
export const NEU_TITEL = 'Passende Pflegekräfte für Sie';
/** „Erst dann“ stimmt: Vor dem ersten Speichern ist der Auftrag für Pflegekräfte nicht sichtbar (CLAUDE.md, `visibility`). */
export const NEU_TEXT = 'Beschreiben Sie kurz, wobei Hilfe benötigt wird. Erst dann sehen Pflegekräfte Ihre Anfrage und können sich bewerben.';
export const NEU_KNOPF = 'Bewerbungen erhalten';
/** Steht einmal über der Liste, damit „100 % passend“ an den Pflegekräften nicht mehr verspricht, als wir wissen. */
export const NEU_STREIFEN = 'Passend zu Ihren bisherigen Angaben';
export const NEU_UNTEN_TITEL = 'Sie entscheiden in Ruhe';
export const NEU_UNTEN_TEXT = 'Ergänzen Sie Ihre Angaben und erhalten Sie Bewerbungen. Danach wählen Sie aus, wer zu Ihnen passt.';
export const NEU_WEITERE = 'Weitere Pflegekräfte ansehen';
/** Kopf über dem Formular. */
export const NEU_FORMULAR_TITEL = 'So erhalten Sie Bewerbungen';
export const NEU_FORMULAR_TEXT = 'Beschreiben Sie noch kurz die Situation, damit die Pflegekräfte verstehen, worauf es bei Ihnen ankommt. Einiges haben wir schon übernommen.';
/** Schritt 1 in „So geht es weiter“; der Knopf darunter heißt wie oben. */
export const NEU_SCHRITT_1 = {
  titel: 'Kurz beschreiben, wobei Hilfe benötigt wird',
  text: 'Erst dann sehen Pflegekräfte Ihre Anfrage und können sich bewerben. Das dauert ca.\u00a02\u00a0Minuten, einiges ist aus Ihren bisherigen Angaben schon übernommen.',
} as const;

/** Foto der neuen Zeile: höher als KRAFT_FOTO, damit das Kästchen „passend“ daneben Platz hat. */
export const PASSEND_FOTO = 'h-[160px] w-[112px] flex-none rounded-[12px] max-[389px]:w-[100px] max-[359px]:w-[92px]';
/** Abstände der Zeile, für die echte Zeile und den Platzhalter dieselben. */
export const PASSEND_ZEILE = 'flex w-full items-start gap-3.5 px-4 py-4 md:pl-6 md:pr-5';

const FOKUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-taupe';
/** Ab 768 px Text links, Knopf rechts (wie der Kasten unter der heutigen Liste). */
const ZWEITEILIG = 'md:grid md:grid-cols-[minmax(0,1fr)_304px] md:items-center md:gap-x-7 md:px-6 md:py-[22px]';

function Knopf({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${FOKUS} flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[12px] bg-pm-green px-3 text-[16px] font-bold text-white hover:bg-pm-green-deep active:scale-[0.99]`}
    >
      <span className="whitespace-nowrap">{NEU_KNOPF}</span>
      <ArrowDown className="h-[18px] w-[18px] flex-none" strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
}

/** Eine Zeile ohne Text, solange die Liste lädt: so hoch wie die echte, damit darunter nichts springt. */
function Platzhalter() {
  return (
    <li className={`${PASSEND_ZEILE} border-t border-pm-line-soft`} data-platzhalter>
      <span className={`${PASSEND_FOTO} animate-pulse bg-pm-shell`} />
      <span className="flex min-w-0 flex-1 flex-col self-stretch">
        <span className="mt-[5px] block h-[14px] w-24 max-w-full animate-pulse rounded bg-pm-shell" />
        <span className="mt-[14px] block h-[11px] w-32 max-w-full animate-pulse rounded bg-pm-line-soft" />
        <span className="mt-auto block h-[59px] animate-pulse rounded-[12px] bg-pm-paper" />
      </span>
    </li>
  );
}

export function PassendeListe({ laedt, zeilen, zahl, knopfZeile, onOben, onUnten, onWeitere, breit, marta }: {
  laedt: boolean;
  /** Die sichtbaren Pflegekräfte als `PassendZeile`. */
  zeilen: ReactNode[];
  /** „3 von 267“ (`listeZahl`). */
  zahl: string;
  /** Kleine Zeile unter dem oberen Knopf (LISTE_KNOPF_ZEILE, wie in der heutigen Fassung). */
  knopfZeile: string;
  /** Die beiden Knöpfe ins Formular (Messpunkt `zur_pflegesituation`, Quelle `oben` und `hauptknopf`). */
  onOben: () => void;
  onUnten: () => void;
  /** null = keine weiteren Pflegekräfte mehr. */
  onWeitere: (() => void) | null;
  /** Ab 768 px stehen zwei Pflegekräfte nebeneinander. */
  breit: boolean;
  /** Martas Beratung als letzter Teil der Karte; ab 1.200 px steht sie links neben der Liste. */
  marta: ReactNode;
}) {
  const link = onWeitere && !laedt && (
    <button
      type="button"
      onClick={onWeitere}
      className={`${FOKUS} focus-visible:outline-offset-[-3px] flex min-h-[52px] w-full items-center justify-center gap-1.5 px-2 text-[15px] font-semibold text-pm-taupe-ink underline decoration-pm-taupe/40 underline-offset-4 hover:decoration-pm-taupe-ink ${breit ? 'hover:bg-pm-paper' : ''}`}
      data-weitere-anzeigen
    >
      {NEU_WEITERE}
      <ChevronDown className="h-[18px] w-[18px] flex-none" strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
  const ungerade = (laedt ? NEU_ANZAHL : zeilen.length) % 2 === 1;
  // Unter dem Knopf steht am Handy der Link mit eigener Höhe; ohne ihn braucht der Block selbst Luft.
  const linkUnten = !breit && (laedt || !!link);
  return (
    <>
      <div className={`px-4 pt-3.5 pb-5 ${ZWEITEILIG}`} data-liste-oben>
        <div>
          <h2 id="pflegekraefte-titel" className="text-[18px] font-semibold leading-6 text-pm-ink md:text-[20px]">{NEU_TITEL}</h2>
          <p className="mt-1.5 text-[16px] leading-[22px] text-pm-ink" data-liste-zeile>{NEU_TEXT}</p>
        </div>
        <div className="mt-3.5 md:mt-0">
          <Knopf onClick={onOben} />
          <p className="mt-2.5 text-center text-[14px] leading-5 text-pm-muted" data-liste-knopf-zeile>{knopfZeile}</p>
        </div>
      </div>
      <p className="flex flex-wrap justify-between gap-x-2.5 border-t border-pm-line-soft bg-pm-paper px-4 py-[9px] text-[14px] leading-5 text-pm-muted md:px-6" data-liste-streifen>
        <span>{NEU_STREIFEN}</span>
        {!laedt && <span className="whitespace-nowrap tabular-nums" data-liste-zahl>{zahl}</span>}
      </p>
      <ul className="md:grid md:grid-cols-2 md:[&>li:nth-child(odd)]:border-r" aria-busy={laedt || undefined} aria-label={laedt ? 'Wir laden Ihre Pflegekräfte …' : undefined}>
        {laedt ? Array.from({ length: NEU_ANZAHL }, (_, i) => <Platzhalter key={i} />) : zeilen}
        {/* Zweispaltig: im freien Feld neben der letzten Pflegekraft, bei gerader Zahl über beide Spalten. */}
        {breit && (link || ungerade) && (
          <li className={`flex border-t border-pm-line-soft${ungerade ? '' : ' col-span-2 !border-r-0'}`} data-weitere-feld={link ? true : undefined} aria-hidden={link ? undefined : true}>{link}</li>
        )}
      </ul>
      <div className={`border-t border-pm-line-soft px-4 pt-5 ${linkUnten ? 'pb-1.5' : 'pb-5'} ${ZWEITEILIG}`} data-liste-knopf>
        <div>
          <h3 className="text-[18px] font-semibold leading-6 text-pm-ink" data-liste-hinweis-titel>{NEU_UNTEN_TITEL}</h3>
          <p className="mt-1.5 text-[16px] leading-[22px] text-pm-ink" data-liste-hinweis>{NEU_UNTEN_TEXT}</p>
        </div>
        <div className="mt-3.5 md:mt-0">
          <Knopf onClick={onUnten} />
          {linkUnten && (link || <div className="h-[52px]" aria-hidden="true" />)}
        </div>
      </div>
      {marta}
    </>
  );
}
