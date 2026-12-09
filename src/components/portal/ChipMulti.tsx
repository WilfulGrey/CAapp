import { useContext, type FC } from 'react';
import { Check } from 'lucide-react';
import { FormLesbar } from '../ui/FormField';
import { chipSpalten, chipSpaltenLesbar } from './ChipSelect';

/**
 * Mehrfachauswahl im Look von `ChipSelect` (gleiche Chips, gleiche Spaltenregel, Haken als Abzeichen): Tippen wählt an
 * und ab, mehrere Antworten bleiben stehen. `exklusiv` sind Antworten wie „Keine“ oder „Nichts davon“: sie leeren die
 * übrigen und werden von jeder anderen Antwort abgelöst.
 *
 * Ein gespeicherter Wert, den `options` nicht (mehr) kennt, erscheint als zusätzlicher gewählter Chip, damit der Kunde
 * ihn sieht und abwählen kann.
 */
const SPALTEN_KLASSE = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' } as const;

export const ChipMulti: FC<{
  werte: string[];
  onChange: (werte: string[]) => void;
  options: string[];
  exklusiv?: string[];
  invalid?: boolean;
  labels?: Record<string, string>;
  /** Feste Spaltenzahl statt der Regel aus den Beschriftungen (bei 360 px nachgemessen). */
  spalten?: 1 | 2 | 3;
}> = ({ werte, onChange, options, exklusiv = [], invalid = false, labels, spalten: fest }) => {
  const lesbar = useContext(FormLesbar);
  const anzeige = (o: string) => labels?.[o] ?? o;
  const alle = [...options, ...werte.filter(w => !options.includes(w))];
  const spalten = fest ?? (lesbar ? chipSpaltenLesbar : chipSpalten)(alle.map(anzeige));
  const rest = alle.length % spalten;
  const schalte = (o: string) => {
    if (werte.includes(o)) { onChange(werte.filter(w => w !== o)); return; }
    if (exklusiv.includes(o)) { onChange([o]); return; }
    // Reihenfolge wie in der Liste, nicht wie getippt: der gespeicherte Text bleibt gleich, egal in welcher Folge.
    const neu = [...werte.filter(w => !exklusiv.includes(w)), o];
    onChange(alle.filter(a => neu.includes(a)));
  };
  return (
    <div className={`grid gap-2 ${SPALTEN_KLASSE[spalten]}`} data-invalid={invalid ? '1' : undefined} data-mehrfach>
      {alle.map((o, i) => {
        const selected = werte.includes(o);
        const letzter = i === alle.length - 1;
        return (
          <button
            key={o}
            type="button"
            aria-pressed={selected}
            onClick={() => schalte(o)}
            style={letzter && rest ? { gridColumn: `span ${spalten - rest + 1}` } : undefined}
            className={
              (lesbar ? 'relative min-h-[52px] rounded-[14px] border px-2 py-2 text-[16.5px] leading-[1.25] text-center ' : 'relative min-h-[48px] rounded-[14px] border-[1.5px] px-2 py-1.5 text-[15.5px] leading-tight text-center ') +
              'flex items-center justify-center transition-colors ' +
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-taupe ' +
              (selected
                ? (lesbar ? 'border-pm-taupe bg-pm-taupe/[0.18] text-pm-ink' : 'border-pm-taupe bg-pm-taupe/10 ring-2 ring-pm-taupe/25 text-pm-ink font-bold')
                : `bg-white text-pm-body hover:border-pm-taupe-light ${invalid ? (lesbar ? 'border-pm-error ring-1 ring-pm-error' : 'border-pm-error') : 'border-pm-chip'}`)
            }
          >
            {anzeige(o)}
            {selected && (
              <span aria-hidden="true" className={`absolute -top-2 -right-2 flex h-5 w-5 items-center justify-center rounded-full ${lesbar ? 'bg-pm-taupe-ink' : 'bg-pm-taupe'} text-white ring-2 ring-white`}>
                <Check className="h-3 w-3" strokeWidth={3.5} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
