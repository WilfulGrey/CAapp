// Eine Pflegekraft in der neuen Fassung der Liste (A/B-Test t3, Registry #236): wie PflegekraftZeile, dazu das Kästchen
// „100 % passend“ mit den Angaben des Kunden, zu denen sie passt (Martin 31.12.2026: „wie gut die Pflegekraft passt … ein
// bisschen prominenter darstellen … so ein Häkchen“).
import { useEffect, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import type { Nurse } from '../../types';
import { useCaregiver } from '../../lib/mamamia/hooks';
import { DEUTSCH_PASST, passtAngaben, type KundenBedarf } from '../../lib/passtZuIhnen';
import { EINGELADEN, zeilenFakten } from './EinstiegMinimal';
import { PASSEND_FOTO, PASSEND_ZEILE } from './PassendeListe';
import { initials, KRAFT_FOTO_BILD, KRAFT_FOTO_INITIALEN } from './shared';

export const PASST_GANZ = '100\u00a0% passend';
/** Wenn mamamia weniger als 100 meldet, das Profil der Mobilität des Kunden widerspricht oder nicht zu laden ist. */
export const PASST = 'Passend';
/** So lange wartet das Kästchen höchstens auf das Profil; der Aufruf selbst hat kein Zeitlimit. */
export const PROFIL_WARTEN_MS = 6000;

export interface Passung {
  /** mamamia meldet für diese Pflegekraft `percentage_match` 100. */
  ganz: boolean;
  /** Nur die Antworten aus dem Rechner (bedarfAusRechner), nichts Angenommenes. */
  bedarf: KundenBedarf;
  /** Der Kunde hat eine Deutsch-Stufe gewählt; die Liste zeigt dann nur Pflegekräfte mit genau dieser Stufe. */
  deutschGewaehlt: boolean;
  /** Kennung für das Profil bei mamamia; null in der Vorschau. */
  profilId: number | null;
}

export function PassendZeile({ nurse, vorgemerkt, onNurseClick, passung }: {
  nurse: Nurse;
  /** Registry #145: vorgemerkt → grüne Zeile `EINGELADEN` unter den Angaben. */
  vorgemerkt: boolean;
  /** Tipp auf die Zeile: Profil (Messpunkt `profil_geoeffnet`, Quelle `karte`). */
  onNurseClick: () => void;
  passung: Passung;
}) {
  const vorname = nurse.name.split(' ')[0] || nurse.name;
  // Welche Mobilität eine Pflegekraft annimmt, steht nur in ihrem Profil. Das Portal lädt es für die ersten Plätze ohnehin vor;
  // bis es da ist, hält das Kästchen den Platz frei. So steht nie kurz „Rollstuhl“ da und verschwindet wieder.
  const mitMobilitaet = passung.bedarf.mobilitaet !== null && passung.bedarf.mobilitaet !== 'mobil';
  const profilId = mitMobilitaet ? passung.profilId : null;
  const { data: profil, loading } = useCaregiver(profilId);
  const offen = profilId !== null && !profil;
  const [zuLange, setZuLange] = useState(false);
  useEffect(() => {
    if (!offen) return;
    const uhr = setTimeout(() => setZuLange(true), PROFIL_WARTEN_MS);
    return () => clearTimeout(uhr);
  }, [offen]);
  const wartet = offen && loading && !zuLange;
  // Kommt kein Profil (Störung, Anfragelimit), wissen wir nichts über die Mobilität: dann „Passend“ ohne sie, nie „100 %“.
  const { angaben, widerspruch } = passtAngaben(offen ? { ...passung.bedarf, mobilitaet: null } : passung.bedarf, profil?.mobilities?.map((m) => m.mobility));
  const stufeBekannt = !!nurse.language?.level && nurse.language.level !== '—';
  const zeile = angaben.join(', ') || (passung.deutschGewaehlt && stufeBekannt ? DEUTSCH_PASST : '');
  return (
    <li className="scroll-mt-[52px] border-t border-pm-line-soft" data-pflegekraft-zeile={nurse.caregiverId} data-vorgemerkt={vorgemerkt || undefined}>
      <button type="button" onClick={onNurseClick} className={`${PASSEND_ZEILE} text-left hover:bg-pm-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-pm-taupe`}>
        {nurse.image ? (
          <img src={nurse.image} alt="" className={`${PASSEND_FOTO} ring-1 ring-pm-line ${KRAFT_FOTO_BILD}`} />
        ) : (
          <span aria-hidden="true" className={`${PASSEND_FOTO} ring-1 ring-pm-line ${KRAFT_FOTO_INITIALEN}`} style={{ backgroundColor: nurse.color }}>
            {initials(nurse.name).slice(0, 2)}
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col self-stretch">
          <span className="flex items-center justify-between gap-2 text-[18px] font-semibold leading-6 text-pm-ink">
            <span className="min-w-0">
              {vorname}
              {nurse.age ? <span className="font-normal text-pm-muted">, {nurse.age}</span> : null}
            </span>
            <ChevronRight className="h-5 w-5 flex-none text-pm-muted" aria-hidden="true" />
          </span>
          {zeilenFakten(nurse).map((teil) => (
            <span key={teil} className="mt-0.5 block text-[16px] leading-[22px] text-pm-ink">{teil}</span>
          ))}
          {vorgemerkt && (
            <span className="mt-1 flex items-center gap-1 text-[15.5px] font-bold leading-[22px] text-pm-green-deep" data-zeile-eingeladen>
              <Check aria-hidden="true" className="h-[18px] w-[18px] flex-none" strokeWidth={3} />{EINGELADEN}
            </span>
          )}
          <span className="mt-auto block pt-2">
            <span className="block rounded-[12px] bg-pm-shell px-2.5 pt-2 pb-[9px]" data-passt>
              <span className={wartet ? 'invisible block' : 'block'}>
                <span className="flex items-center gap-1.5 text-[16px] font-bold leading-[21px] text-pm-ink">
                  <Check aria-hidden="true" className="h-[17px] w-[17px] flex-none text-pm-green" strokeWidth={3.2} />
                  {passung.ganz && !widerspruch && !offen ? PASST_GANZ : PASST}
                </span>
                {zeile && <span className="mt-0.5 block text-[14.5px] leading-[19px] text-pm-ink max-[374px]:text-[14px]" data-passt-angaben>{zeile}</span>}
              </span>
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}
