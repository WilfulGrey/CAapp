// Hält die Seite hinter einem Fenster fest (Pflegekraft-Profil, Pop-ups).
//
// Unter Windows nimmt der Rollbalken Platz ein. Seit das Portal am Computer ohne Handyrahmen im Fenster selbst scrollt
// (Registry #229), rückte die Seite beim Öffnen um die halbe Balkenbreite zur Seite (gemessen 7,5 px), weil der Balken
// verschwindet. Der Innenabstand rechts hält sie an ihrer Stelle. Nur ab 768 px: Am Handy liegt der Balken über der Seite.
import { BREIT_AB } from '../hooks/useAbBreite';

/** Breiter ist kein Rollbalken (Windows 15 bis 17 px); alles darüber wäre ein Messfehler, z. B. bei gezoomter Seite. */
const BALKEN_MAX = 40;

let offeneFenster = 0;
let vorher = { overflow: '', paddingRight: '' };

function balkenBreite(): number {
  if (typeof window.matchMedia !== 'function' || !window.matchMedia(`(min-width: ${BREIT_AB}px)`).matches) return 0;
  const breite = window.innerWidth - document.documentElement.clientWidth;
  return breite > 0 && breite < BALKEN_MAX ? breite : 0;
}

/** Sperrt das Scrollen und gibt die Funktion zum Aufheben zurück. Gezählt: Liegen mehrere Fenster übereinander, scrollt die
 *  Seite erst wieder, wenn das letzte zu ist, egal in welcher Reihenfolge sie schließen. */
export function sperreScrollen(): () => void {
  const stil = document.body.style;
  if (offeneFenster === 0) {
    const balken = balkenBreite(); // vor dem Sperren messen, danach ist er weg
    vorher = { overflow: stil.overflow, paddingRight: stil.paddingRight };
    stil.overflow = 'hidden';
    if (balken) stil.paddingRight = `${balken}px`;
  }
  offeneFenster += 1;
  let gesperrt = true;
  return () => {
    if (!gesperrt) return;
    gesperrt = false;
    offeneFenster -= 1;
    if (offeneFenster > 0) return;
    stil.overflow = vorher.overflow;
    stil.paddingRight = vorher.paddingRight;
  };
}
