// Hält am Computer die Seite hinter „Angebot prüfen“, „Hilfe“, „Ablehnen“ und den übrigen Fenstern fest, die nicht selbst
// sperren (Registry #229). Bis dahin tat das der Handyrahmen: Er scrollte innen, das Fenster dahinter nicht. Unter 768 px wie
// bisher ohne Sperre. Als Baustein statt als Effekt in der Seite: Verschwindet die Seite, geht die Sperre mit.
import { useEffect, type FC } from 'react';
import { BREIT_AB, useAbBreite } from '../../hooks/useAbBreite';
import { sperreScrollen } from '../../lib/scrollSperre';

export const SeiteHalten: FC = () => {
  const breit = useAbBreite(BREIT_AB);
  useEffect(() => (breit ? sperreScrollen() : undefined), [breit]);
  return null;
};
