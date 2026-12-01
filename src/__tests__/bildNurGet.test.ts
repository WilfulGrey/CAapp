/*
 * Registry #177: Next 13.5.11 hängt eine Bildadresse bis zum Neustart auf, wenn
 * ein HEAD sie trifft, bevor sie berechnet ist. Die Middleware lässt deshalb auf
 * /_next/image nur GET durch. Dieser Test hält fest, dass die Sperre vor dem
 * Durchreichen steht und der Matcher die Adresse weiter abdeckt (ohne ihn läuft
 * die Middleware dort nie). Ob sie wirkt, zeigt nur ein HEAD gegen Staging.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const mw = readFileSync(join(__dirname, '..', '..', 'project 3', 'middleware.ts'), 'utf8');

describe('/_next/image nimmt nur GET an', () => {
  const start = mw.indexOf("pathname === '/_next/image'");
  const block = mw.slice(start, mw.indexOf('NextResponse.next()', start));

  it('alles außer GET bekommt 405, bevor Next die Anfrage sieht', () => {
    expect(start).toBeGreaterThan(-1);
    expect(block).toMatch(/request\.method !== 'GET'[\s\S]*status: 405/);
  });

  it('der Matcher deckt /_next/image ab', () => {
    expect(mw.slice(mw.indexOf('export const config'))).toContain("'/_next/image'");
  });
});
