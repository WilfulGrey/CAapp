'use client';

/*
 * Testmodus des Partnerprogramms im Rechner (Registry #176). Nur wenn die Adresse `p=CODE&ptest=1`
 * trägt (Knopf „Link testen“ im Partnerbereich), fragt der Rechner GET /api/partner/testmodus.
 * Antwortet die Sitzung des Partners mit `{ test: true }`, zeigt der Rechner einen Hinweis, und die
 * drei Absende-Wege schicken KEINE Anfrage an /api/angebot-anfordern, sondern legen über
 * POST /api/partner/probe eine Probe-Anfrage an (nur partner_referrals, kein Lead, keine Mail an die
 * Familie oder das Team). Name, E-Mail und Telefon aus dem Formular gehen dabei nicht mit.
 * Familien ohne `ptest` lösen keinen Abruf aus; `ptest` allein schaltet nichts ein.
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

// ─── Probe-Anfrage ─────────────────────────────────────────────────────────

type ProbeStand = { art: 'leer' } | { art: 'sendet' } | { art: 'angelegt'; kennung: string } | { art: 'fehler'; text: string };

let probeStand: ProbeStand = { art: 'leer' };
const hoerer = new Set<(s: ProbeStand) => void>();

function setzen(s: ProbeStand) {
  probeStand = s;
  hoerer.forEach((h) => h(s));
}

/** Statt einer echten Anfrage: Probe-Anfrage anlegen (Absende-Wege in MultiStepForm). */
export function probeAnfrageSenden(code: string): void {
  if (probeStand.art === 'sendet') return;
  setzen({ art: 'sendet' });
  fetch('/api/partner/probe', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
    .then(async (r) => {
      const d = (await r.json().catch(() => ({}))) as { kennung?: string; fehler?: string };
      if (r.ok && d.kennung) return setzen({ art: 'angelegt', kennung: d.kennung });
      setzen({ art: 'fehler', text: r.status === 429 ? TESTMODUS.limit : TESTMODUS.fehler });
    })
    .catch(() => setzen({ art: 'fehler', text: TESTMODUS.fehler }));
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function PartnerTestHinweis({ code }: { code: string }) {
  const [stand, setStand] = useState<ProbeStand>(probeStand);
  useEffect(() => {
    hoerer.add(setStand);
    return () => { hoerer.delete(setStand); };
  }, []);
  return (
    <div role="status" data-partner-testmodus className="mb-2 rounded-xl border border-[#E8C79A] bg-[#FDF1E2] px-4 py-3 text-[14px] leading-snug text-[#8B5A12]">
      <strong className="block">{TESTMODUS.banner(code)}</strong>
      {stand.art === 'leer' && TESTMODUS.hinweis}
      {stand.art === 'sendet' && TESTMODUS.sendet}
      {stand.art === 'angelegt' && (
        <span data-partner-probe={stand.kennung}>
          {TESTMODUS.angelegt(stand.kennung)}{' '}
          <a href="/partner" className="font-bold underline">{TESTMODUS.zumBereich}</a>
        </span>
      )}
      {stand.art === 'fehler' && <span role="alert">{stand.text}</span>}
    </div>
  );
}
