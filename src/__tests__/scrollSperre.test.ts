/** @vitest-environment jsdom */
// Seite hinter einem Fenster festhalten, ohne dass sie am Windows-Computer zur Seite rückt (Registry #229).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { sperreScrollen } from '../lib/scrollSperre';

const fenster = (innen: number, sichtbar: number, ab768 = true) => {
  Object.defineProperty(window, 'innerWidth', { value: innen, configurable: true });
  Object.defineProperty(document.documentElement, 'clientWidth', { value: sichtbar, configurable: true });
  window.matchMedia = ((q: string) => ({ matches: ab768 && q === '(min-width: 768px)', media: q })) as unknown as typeof window.matchMedia;
};
const stil = () => [document.body.style.overflow, document.body.style.paddingRight];

beforeEach(() => { document.body.removeAttribute('style'); });
afterEach(() => { document.body.removeAttribute('style'); delete (window as unknown as { matchMedia?: unknown }).matchMedia; });

describe('sperreScrollen', () => {
  it('Windows-Computer (Rollbalken 15 px): sperrt und füllt den Platz des Balkens, danach wie vorher', () => {
    fenster(1440, 1425);
    const auf = sperreScrollen();
    expect(stil()).toEqual(['hidden', '15px']);
    auf();
    expect(stil()).toEqual(['', '']);
  });

  it('Mac und Tablet (Balken liegt über der Seite): nur sperren', () => {
    fenster(1440, 1440);
    const auf = sperreScrollen();
    expect(stil()).toEqual(['hidden', '']);
    auf();
    expect(stil()).toEqual(['', '']);
  });

  it('Handy: nie ein Abstand, auch wenn eine zu breite Seite wie ein Rollbalken aussieht', () => {
    fenster(329, 320, false);
    sperreScrollen()();
    const auf = sperreScrollen();
    expect(stil()).toEqual(['hidden', '']);
    auf();
  });

  it('ohne Medienabfragen und bei unglaubwürdiger Breite kein Abstand', () => {
    fenster(1440, 0);
    let auf = sperreScrollen();
    expect(stil()).toEqual(['hidden', '']);
    auf();
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
    auf = sperreScrollen();
    expect(stil()).toEqual(['hidden', '']);
    auf();
  });

  it('zwei Fenster übereinander: frei erst, wenn beide zu sind, egal in welcher Reihenfolge', () => {
    for (const reihenfolge of [['innen', 'aussen'], ['aussen', 'innen']]) {
      fenster(1440, 1425);
      const auf: Record<string, () => void> = { aussen: sperreScrollen() };
      fenster(1440, 1440); // Balken ist weg, solange gesperrt ist
      auf.innen = sperreScrollen();
      auf[reihenfolge[0]]();
      auf[reihenfolge[0]](); // doppelt aufheben zählt nur einmal
      expect(stil()).toEqual(['hidden', '15px']);
      auf[reihenfolge[1]]();
      expect(stil()).toEqual(['', '']);
    }
  });
});
