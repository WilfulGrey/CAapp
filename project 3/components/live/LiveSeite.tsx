'use client';

/* Seite /live — Pflegekräfte der Hot-Liste (Martin 09.12.2026), Look Fassung 5:
   Kopf wie im Kundenportal (Logo + „Hilfe“), Filter-Chips, Karten mit
   rechteckigem Foto, Preis und Knopf unten. Daten und Wortlaut: lib/live-kraefte.ts. */

import Image from 'next/image';
import { ChevronDown, Phone } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { HelpDialog } from '@/components/calculator/HelpDialog';
import { analytics } from '@/lib/analytics';
import { speichereLiveKraft } from '@/lib/live-kraft';
import {
  type Deutsch,
  type Filter,
  type LiveAntwort,
  type LiveKraft,
  ERSTE,
  FEHLER,
  KNOPF,
  LEER_FILTER,
  OHNE_FILTER,
  PREIS_ZUSATZ,
  RECHNER_URL,
  REISEKOSTEN,
  SCHRITT,
  START_OPTIONEN,
  TITEL,
  erfahrungZeile,
  filtere,
  heuteBerlin,
  istGefiltert,
  liesAntwort,
  preisText,
  standText,
  startZeile,
  weitereText,
} from '@/lib/live-kraefte';

type Laden = { zustand: 'laedt' } | { zustand: 'fehler' } | { zustand: 'da'; daten: LiveAntwort; geladenUm: number };

/* Die Foto-Links von mamamia sind signierte S3-Links, 30 Minuten gültig
   (docs/kraefte-vorschau.md); die Funktion hält die Liste bis 10 Minuten.
   Ist die Seite länger als 15 Minuten offen, holt der nächste Filter- oder
   „weitere“-Tipp die Liste neu — sonst blieben neue Karten ohne Foto. */
const NEU_LADEN_MS = 15 * 60 * 1000;

const DEUTSCH_STUFEN: ReadonlyArray<Deutsch> = ['Grund', 'Mittel', 'Gut'];

function Chip({ an, onClick, children, offen }: {
  an: boolean; onClick: () => void; children: React.ReactNode; offen?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={an}
      aria-expanded={offen}
      className={
        'shrink-0 whitespace-nowrap rounded-[14px] px-[11px] py-2 text-[14.5px] leading-5 transition-colors ' +
        (an
          ? 'border-[1.5px] border-pm-taupe bg-[rgba(139,115,85,0.10)] font-bold text-pm-ink shadow-[0_0_0_2px_rgba(139,115,85,0.25)]'
          : 'border-[1.5px] border-[#DDD5C8] bg-white text-pm-body')
      }
    >
      {children}
    </button>
  );
}

function Karte({ k, heute }: { k: LiveKraft; heute: string }) {
  const erfahrung = erfahrungZeile(k.erfahrungJahre);
  return (
    <article className="mx-4 mt-3 rounded-2xl border border-pm-line bg-white p-3.5 shadow-[0_1px_2px_rgba(28,28,28,0.04)]">
      <div className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- Fotos liegen bei mamamia (S3), nicht im Rechner */}
        <img
          src={k.fotoUrl}
          alt={`Foto von ${k.vorname}`}
          width={96}
          height={124}
          loading={k.nr <= ERSTE ? 'eager' : 'lazy'}
          className="h-[124px] w-24 shrink-0 rounded-xl bg-pm-grund object-cover"
          style={{ objectPosition: 'center 20%' }}
        />
        <div className="min-w-0">
          <p className="text-[18px] font-semibold leading-6 text-pm-ink">
            {k.vorname}
            {k.alter ? <span className="font-normal text-[#6B6B6B]">, {k.alter}</span> : null}
          </p>
          {erfahrung && <p className="mt-0.5 text-base leading-[22px] text-pm-ink">{erfahrung}</p>}
          <p className="mt-0.5 text-base leading-[22px] text-pm-ink">Deutsch {k.deutsch}</p>
          <p className="mt-0.5 text-base leading-[22px] text-pm-ink">{startZeile(k.verfuegbarAb, heute)}</p>
        </div>
      </div>
      <div className="mt-3.5 border-t border-pm-line-soft pt-3">
        <p className="text-[13px] font-medium leading-[1.3] text-[#6B6B6B]">Betreuung mit {k.vorname} kostet</p>
        <p
          className="mt-0.5 text-[25px] leading-[1.15] text-pm-ink"
          style={{ fontFamily: 'var(--font-live-serif), Georgia, serif' }}
        >
          ab {preisText(k.preis)} € im Monat
        </p>
        <p className="mt-[3px] text-[12.5px] leading-[1.35] text-[#6B6B6B]">{PREIS_ZUSATZ}</p>
      </div>
      <a
        href={RECHNER_URL}
        onClick={() => {
          speichereLiveKraft({ vorname: k.vorname, fotoUrl: k.fotoUrl, alter: k.alter });
          void analytics.trackEvent('live', 'live_rechner_klick', { nr: k.nr, deutsch: k.deutsch, preis: k.preis });
        }}
        className="mt-3 block rounded-[14px] bg-pm-coral px-2.5 py-3.5 text-center text-[15.5px] font-bold text-white shadow-[0_8px_18px_-10px_rgba(231,111,99,0.9)] hover:bg-pm-coral-deep"
      >
        {KNOPF} →
      </a>
    </article>
  );
}

function Platzhalter() {
  return (
    <div className="mx-4 mt-3 rounded-2xl border border-pm-line bg-white p-3.5" aria-hidden="true">
      <div className="flex items-center gap-4">
        <div className="h-[124px] w-24 animate-pulse rounded-xl bg-pm-grund" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-2/3 animate-pulse rounded bg-pm-grund" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-pm-grund" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-pm-grund" />
        </div>
      </div>
      <div className="mt-4 h-12 animate-pulse rounded-[14px] bg-pm-grund" />
    </div>
  );
}

export function LiveSeite() {
  const [laden, setLaden] = useState<Laden>({ zustand: 'laedt' });
  const [filter, setFilter] = useState<Filter>(OHNE_FILTER);
  const [offen, setOffen] = useState<'deutsch' | 'start' | null>(null);
  const [sichtbar, setSichtbar] = useState(ERSTE);
  const [hilfe, setHilfe] = useState(false);
  const [heute, setHeute] = useState(() => heuteBerlin());

  const holen = (erstesMal: boolean) => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) { setLaden({ zustand: 'fehler' }); return; }
    fetch(`${url}/functions/v1/live-kraefte`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const daten = liesAntwort(j);
        setHeute(heuteBerlin());
        setLaden(daten ? { zustand: 'da', daten, geladenUm: Date.now() } : { zustand: 'fehler' });
        if (daten && erstesMal) void analytics.trackEvent('live', 'live_seite_geladen', { anzahl: daten.kraefte.length });
      })
      .catch(() => setLaden({ zustand: 'fehler' }));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim ersten Aufruf
  useEffect(() => holen(true), []);

  const frisch = () => {
    if (laden.zustand === 'da' && Date.now() - laden.geladenUm > NEU_LADEN_MS) holen(false);
  };

  const treffer = useMemo(
    () => (laden.zustand === 'da' ? filtere(laden.daten.kraefte, filter, heute) : []),
    [laden, filter, heute],
  );
  const rest = treffer.length - sichtbar;

  const setze = (f: Filter) => { frisch(); setFilter(f); setSichtbar(ERSTE); setOffen(null); };
  const deutschAn = filter.deutsch !== null;
  const startAn = filter.start !== 'alle';
  const startText = START_OPTIONEN.find((o) => o.wert === filter.start)?.text;

  return (
    <div className="min-h-screen bg-pm-paper pb-7 font-[Inter,sans-serif] text-pm-ink">
      <header className="sticky top-0 z-40 bg-white shadow-[0_1px_0_#E9E9EB,0_2px_8px_rgba(0,0,0,0.06)]">
        <div className="mx-auto flex max-w-[520px] items-center justify-between px-4 py-3">
          <a href="/" aria-label="Primundus Startseite">
            <Image
              src="/images/primundus_logo_header.webp"
              alt="Primundus"
              width={600}
              height={106}
              sizes="140px"
              className="h-6 w-auto"
              priority
            />
          </a>
          <button
            type="button"
            onClick={() => setHilfe(true)}
            className="flex items-center gap-1.5 rounded-full border border-[#E9E9EB] bg-white px-3 py-1.5 text-xs font-semibold text-pm-taupe"
          >
            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
            Hilfe
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[520px]">
        <section className="px-4 pt-6">
          <h1 className="text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-pm-ink">
            {TITEL}
            {laden.zustand === 'da' && (
              <span className="ml-2 inline-block rounded-full bg-pm-grund px-[9px] align-middle text-sm font-semibold leading-[22px] text-[#6B6B6B]">
                {treffer.length}
              </span>
            )}
          </h1>
          {laden.zustand === 'da' && standText(laden.daten.stand) && (
            <p className="mt-2 text-[15px] leading-5 text-[#6B6B6B]">{standText(laden.daten.stand)}</p>
          )}
        </section>

        {laden.zustand === 'da' && (
          <>
            <div className="flex gap-[7px] overflow-x-auto px-4 pt-4" role="toolbar" aria-label="Filter">
              <Chip an={!istGefiltert(filter)} onClick={() => setze(OHNE_FILTER)}>Alle</Chip>
              <Chip an={deutschAn} offen={offen === 'deutsch'} onClick={() => setOffen(offen === 'deutsch' ? null : 'deutsch')}>
                {deutschAn ? `Deutsch ${filter.deutsch}` : 'Deutsch'} ▾
              </Chip>
              <Chip an={filter.fuehrerschein} onClick={() => setze({ ...filter, fuehrerschein: !filter.fuehrerschein })}>
                Führerschein
              </Chip>
              <Chip an={startAn} offen={offen === 'start'} onClick={() => setOffen(offen === 'start' ? null : 'start')}>
                {startAn ? `Start ${startText}` : 'Start'} ▾
              </Chip>
            </div>

            {offen === 'deutsch' && (
              <div className="flex gap-[7px] px-4 pt-2.5">
                {DEUTSCH_STUFEN.map((d) => (
                  <Chip key={d} an={filter.deutsch === d} onClick={() => setze({ ...filter, deutsch: filter.deutsch === d ? null : d })}>
                    {d}
                  </Chip>
                ))}
              </div>
            )}
            {offen === 'start' && (
              <div className="flex gap-[7px] px-4 pt-2.5">
                {START_OPTIONEN.map((o) => (
                  <Chip key={o.wert} an={filter.start === o.wert} onClick={() => setze({ ...filter, start: filter.start === o.wert ? 'alle' : o.wert })}>
                    {o.text}
                  </Chip>
                ))}
              </div>
            )}

            {treffer.slice(0, sichtbar).map((k) => <Karte key={k.nr} k={k} heute={heute} />)}

            {treffer.length === 0 && (
              <div className="mx-4 mt-3 rounded-2xl border border-pm-line bg-white p-5 text-center">
                <p className="text-base text-pm-ink">{LEER_FILTER}</p>
                <button
                  type="button"
                  onClick={() => setze(OHNE_FILTER)}
                  className="mt-2 text-base font-semibold text-pm-taupe-ink underline decoration-[rgba(139,115,85,0.4)] underline-offset-4"
                >
                  Alle zeigen
                </button>
              </div>
            )}

            {rest > 0 && (
              <button
                type="button"
                onClick={() => { frisch(); setSichtbar(sichtbar + SCHRITT); }}
                className="mx-4 mt-2 flex min-h-[52px] w-[calc(100%-2rem)] items-center justify-center gap-1.5 text-base font-semibold text-pm-taupe-ink underline decoration-[rgba(139,115,85,0.4)] underline-offset-4"
              >
                {weitereText(Math.min(SCHRITT, rest))}
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <p className="mx-4 mt-1 text-center text-[13px] leading-[18px] text-[#6B6B6B]">{REISEKOSTEN}</p>
          </>
        )}

        {laden.zustand === 'laedt' && (
          <div aria-busy="true">
            <Platzhalter />
            <Platzhalter />
            <Platzhalter />
          </div>
        )}

        {laden.zustand === 'fehler' && (
          <p className="mx-4 mt-6 rounded-2xl border border-pm-line bg-white p-5 text-base text-pm-ink" role="alert">
            {FEHLER}
          </p>
        )}
      </main>

      <HelpDialog
        open={hilfe}
        onOpenChange={setHilfe}
        zumRechner={() => { window.location.href = `${RECHNER_URL}-hilfe`; }}
      />
    </div>
  );
}
