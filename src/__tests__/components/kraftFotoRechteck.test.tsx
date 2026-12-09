/** @vitest-environment jsdom */
// Registry #193 (Martin 09.12.2026: „ich mochte die rechteckigen Fotos aber viel lieber“): Das Foto der Pflegekraft ist im
// Portal ein Hochformat-Rechteck statt eines Kreises: Liste, Bewerbungskarte, „Angebot prüfen“, Ablehnen-Fenster, Profil und
// Gebucht-Seite. Geändert ist nur die Form des Fotos; nach dem Speichern steht „Einladen“ neben dem Foto statt darunter.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Nurse } from '../../types';
import type { Application } from '../../components/portal/shared';
import { KRAFT_FOTO, KRAFT_FOTO_BILD, KRAFT_FOTO_INITIALEN } from '../../components/portal/shared';
import { PflegekraftProfil } from '../../components/portal/PflegekraftProfil';
import { PflegekraftZeile } from '../../components/portal/EinstiegMinimal';
import { DeclineConfirmModal } from '../../components/portal/DeclineConfirmModal';

// Erfundene Testdaten (das Repo ist öffentlich).
const ohneFoto = {
  caregiverId: 4711, name: 'Helena Muster', age: 54, experience: '', experienceYears: 12, availability: '',
  availableSoon: true, language: { level: 'Gut', bars: 3 }, color: '#B5A184', addedTime: '', isLive: true, gender: 'female',
  history: { assignments: 0, avgDurationMonths: 0 },
} as unknown as Nurse;
const mitFoto = { ...ohneFoto, caregiverId: 4712, name: 'Emilia Beispiel', image: 'https://example.test/avatar.jpg' } as Nurse;

const FORM = ['h-[124px]', 'w-[96px]', 'rounded-[12px]', 'ring-1', 'ring-pm-line', 'flex-none'];
const SCHMAL = ['max-[389px]:h-[108px]', 'max-[389px]:w-[84px]', 'max-[359px]:h-[93px]', 'max-[359px]:w-[72px]'];
const hatForm = (el: Element) => { for (const k of [...FORM, ...SCHMAL]) expect(el.className).toContain(k); expect(el.className).not.toContain('rounded-full'); };

describe('Foto der Pflegekraft als Rechteck (Registry #193)', () => {
  it('eine gemeinsame Form: 96 × 124 px, Ecken 12 px, feiner Rand; unter 390 px Breite 84 × 108 px, unter 360 px 72 × 93 px', () => {
    for (const k of [...FORM, ...SCHMAL]) expect(KRAFT_FOTO.split(' ')).toContain(k);
    expect(KRAFT_FOTO).not.toContain('rounded-full');
    // Ausschnitt etwas über der Mitte: quadratische Fotos verlieren nur die Ränder links und rechts.
    expect(KRAFT_FOTO_BILD.split(' ')).toEqual(expect.arrayContaining(['object-cover', 'object-[center_20%]']));
    expect(KRAFT_FOTO_INITIALEN).toContain('text-[18px]');
  });

  it('Bewerbungskarte und „Angebot prüfen“ (PflegekraftProfil): Foto und Initialen im selben Rechteck', () => {
    const { container, unmount } = render(<PflegekraftProfil nurse={mitFoto} onProfil={() => {}} />);
    const bild = container.querySelector('img')!;
    hatForm(bild);
    expect(bild.className).toContain('object-[center_20%]');
    expect(bild).toHaveAttribute('alt', '');
    unmount();
    render(<PflegekraftProfil nurse={ohneFoto} onProfil={() => {}} />);
    const initialen = screen.getByText('HM');
    hatForm(initialen);
    expect(initialen).toHaveAttribute('aria-hidden', 'true');
    expect(initialen.getAttribute('style')).toMatch(/background-color/);
  });

  it('Ablehnen-Fenster: dieselbe Form', () => {
    const app = { id: 'a1', agencyName: 'Primundus', appliedAt: '', status: 'new', message: '', nurse: ohneFoto, offer: {} } as unknown as Application;
    const { container } = render(<DeclineConfirmModal app={app} onCancel={() => {}} onConfirm={() => {}} />);
    hatForm(container.querySelector('[data-ablehnen-pflegekraft] [aria-hidden="true"]')!);
  });

  it('Liste vor dem Speichern: Text mittig neben dem Foto, kein „Einladen“', () => {
    const { container } = render(<ul><PflegekraftZeile nurse={mitFoto} vorgemerkt={false} onNurseClick={() => {}} /></ul>);
    const zeile = container.querySelector('[data-pflegekraft-zeile]')!;
    hatForm(zeile.querySelector('img')!);
    expect(zeile.querySelector('button')!.className).toContain('items-center');
    expect(zeile.querySelector('[data-zeile-einladen]')).toBeNull();
    expect(zeile.innerHTML).not.toContain('pb-[52px]');
  });

  it('Liste nach dem Speichern: Text oben, „Einladen“ neben dem Foto unten an der Zeile, eigener Knopf außerhalb des Profil-Knopfes', () => {
    const einladen = { onInvite: () => true, onInviteConfirm: async () => {}, gesperrt: false };
    const { container } = render(<ul><PflegekraftZeile nurse={mitFoto} vorgemerkt={false} onNurseClick={() => {}} einladen={einladen} /></ul>);
    const zeile = container.querySelector('[data-pflegekraft-zeile]') as HTMLElement;
    expect(zeile.className).toContain('relative');
    const profilKnopf = zeile.firstElementChild as HTMLElement;
    expect(profilKnopf.tagName).toBe('BUTTON');
    expect(profilKnopf.className).toContain('items-start');
    // Der Text hält den Platz für den Knopf frei (12 px Abstand + 40 px Knopf): Bricht er um, rückt der Knopf mit nach unten.
    expect(profilKnopf.querySelector('img')!.nextElementSibling!.className).toContain('pb-[52px]');
    expect(profilKnopf.lastElementChild!.getAttribute('class')).toContain('self-center');
    const halter = zeile.querySelector('[data-zeile-einladen]') as HTMLElement;
    for (const k of ['absolute', 'bottom-4', 'left-[128px]', 'max-[389px]:left-[116px]', 'max-[359px]:left-[104px]']) expect(halter.className).toContain(k);
    expect(halter.parentElement).toBe(zeile);
    expect(profilKnopf.contains(halter)).toBe(false);
    expect(screen.getByRole('button', { name: 'Emilia einladen' }).className).toContain('h-10');
  });

  it('Liste nach dem Speichern, schon eingeladen: grüne Zeile im Text, kein Knopf und kein freigehaltener Platz', () => {
    const einladen = { onInvite: () => true, onInviteConfirm: async () => {}, gesperrt: false };
    const { container } = render(<ul><PflegekraftZeile nurse={mitFoto} vorgemerkt onNurseClick={() => {}} einladen={einladen} /></ul>);
    const zeile = container.querySelector('[data-pflegekraft-zeile]') as HTMLElement;
    expect(zeile.querySelector('[data-zeile-einladen]')).toBeNull();
    expect(zeile.querySelector('[data-zeile-eingeladen]')).not.toBeNull();
    expect(zeile.innerHTML).not.toContain('pb-[52px]');
    expect((zeile.firstElementChild as HTMLElement).className).toContain('items-start');
  });

  it('Quelltext: kein rundes 72-, 92- oder 64-px-Foto der Pflegekraft mehr; Profil 120 × 155 px, Gebucht-Seite 72 × 93 px', () => {
    const lies = (datei: string) => readFileSync(resolve(process.cwd(), 'src/components/portal', datei), 'utf8');
    for (const datei of ['EinstiegMinimal.tsx', 'PflegekraftProfil.tsx', 'DeclineConfirmModal.tsx', 'CustomerNurseModal.tsx']) {
      expect(lies(datei), datei).not.toMatch(/h-\[(72|92)px\] w-\[(72|92)px\][^"'`]*rounded-full/);
    }
    const profil = lies('CustomerNurseModal.tsx');
    expect(profil.match(/h-\[155px\] w-\[120px\] flex-none (?:items-center justify-center )?rounded-\[14px\]/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(profil).toContain('object-[center_20%]');
    // Unter 360 px Breite so breit wie der frühere Kreis (92 px), damit der Name neben dem Foto nicht umbricht.
    expect(profil.match(/max-\[359px\]:h-\[119px\] max-\[359px\]:w-\[92px\]/g)).toHaveLength(2);
    const gebucht = lies('GebuchtSeite.tsx');
    expect(gebucht).not.toMatch(/h-16 w-16 flex-none[^"]*rounded-full/);
    expect(gebucht).toContain('h-[93px] w-[72px] flex-none rounded-[12px] object-cover object-[center_20%]');
    // Der Lade-Platzhalter der Liste hat die Größe des Fotos, damit die Liste beim Laden nicht springt.
    expect(lies('EinstiegMinimal.tsx')).toMatch(/h-\[124px\] w-\[96px\] flex-none animate-pulse rounded-\[12px\] bg-pm-shell max-\[389px\]:h-\[108px\] max-\[389px\]:w-\[84px\] max-\[359px\]:h-\[93px\] max-\[359px\]:w-\[72px\]/);
  });
});
