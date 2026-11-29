'use client';

/*
 * Testmodus des Partnerprogramms im Rechner (Registry #176). Nur wenn die Adresse `p=CODE&ptest=1`
 * trägt (Knopf „Link testen“ im Partnerbereich), fragt der Rechner GET /api/partner/testmodus.
 * Antwortet die Sitzung des Partners mit `{ test: true }`, zeigt der Rechner einen Hinweis und
 * sperrt das Absenden. Die Sperre gilt auch serverseitig (/api/angebot-anfordern ⇒ 409).
 * Familien ohne `ptest` lösen keinen Abruf aus; `ptest` allein sperrt nichts.
 */
import { useEffect, useState } from 'react';
import { codeAusAdresse, istTestAufruf } from '@/lib/partner-code';
import { TESTMODUS } from '@/lib/partner-texte';

let pruefung: Promise<string | null> | null = null;

function testmodusPruefen(): Promise<string | null> {
  if (pruefung) return pruefung;
  const suche = window.location.search;
  const code = codeAusAdresse(suche);
  if (!code || !istTestAufruf(suche)) {
    pruefung = Promise.resolve(null);
    return pruefung;
  }
  pruefung = fetch(`/api/partner/testmodus?c=${encodeURIComponent(code)}`, { credentials: 'same-origin', cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { test?: boolean } | null) => (d?.test === true ? code : null))
    .catch(() => null);
  return pruefung;
}

/** Code des Partners, wenn der Testmodus aktiv ist, sonst null. */
export function usePartnerTestmodus(): string | null {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let aktiv = true;
    testmodusPruefen().then((c) => { if (aktiv) setCode(c); });
    return () => { aktiv = false; };
  }, []);
  return code;
}

export function PartnerTestHinweis({ code }: { code: string }) {
  return (
    <div role="status" data-partner-testmodus className="mb-2 rounded-xl border border-[#E8C79A] bg-[#FDF1E2] px-4 py-3 text-[14px] leading-snug text-[#8B5A12]">
      <strong className="block">{TESTMODUS.banner(code)}</strong>
      {TESTMODUS.sperre}
    </div>
  );
}
