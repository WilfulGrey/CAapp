'use client';

/*
 * Übersicht eines freigeschalteten Partners (Registry #176): Link mit Kopierknopf, QR-Code als PNG,
 * „Link testen“, Zähler und die Anfragen mit grobem Stand. Bekommt vom Server nur Tag, Kennung und
 * Stand je Anfrage — keine Daten der Familien.
 */
import Link from 'next/link';
import { useState } from 'react';
import { euro } from '@/lib/partner-programm';
import type { PartnerSicht, PartnerZaehler } from '@/lib/partner-status';
import { UI } from '@/lib/partner-texte';

export interface AnfrageZeile {
  tag: string;
  kennung: string;
  sicht: PartnerSicht;
}

const KARTE = 'rounded-2xl border border-[#E5E3DF] bg-white p-6 shadow-[0_1px_2px_rgba(28,28,28,.04),0_14px_38px_-16px_rgba(28,28,28,.18)]';

const STAND_FARBE: Record<PartnerSicht['key'], string> = {
  eingegangen: 'bg-[#F2F1EE] text-[#2E2E2E]',
  in_beratung: 'bg-[#FDF1E2] text-[#8B5A12]',
  gebucht: 'bg-[#E8F5EE] text-[#2A5C3F]',
  praemie_faellig: 'bg-[#3D7A5C] text-white',
  ausgezahlt: 'bg-[#2A5C3F] text-white',
  keine_praemie: 'bg-[#F7F5F1] text-[#6B6B6B]',
  test: 'border border-dashed border-[#C9BCA8] bg-white text-[#6B5A44]',
};

export function KopierKnopf({ text, label = UI.kopieren, className = '' }: { text: string; label?: string; className?: string }) {
  const [kopiert, setKopiert] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setKopiert(true);
          setTimeout(() => setKopiert(false), 2000);
        } catch {
          /* Zwischenablage gesperrt: der Text steht zum Markieren daneben */
        }
      }}
      className={`rounded-full border-[1.5px] border-[#C9BCA8] bg-white px-4 py-2 text-[14px] font-bold text-[#6B5A44] transition hover:bg-[#F6EFE4] ${className}`}
    >
      {kopiert ? `✓ ${UI.kopiert}` : label}
    </button>
  );
}

function Zahl({ wert, label, zusatz }: { wert: number | string; label: string; zusatz?: string }) {
  return (
    <div className="rounded-xl bg-[#F7F5F1] px-4 py-3">
      <p className="text-2xl font-bold tabular-nums text-[#1C1C1C]">{wert}</p>
      <p className="text-[13px] text-[#6B6B6B]">{label}{zusatz ? ` · ${zusatz}` : ''}</p>
    </div>
  );
}

export function PartnerUebersicht(p: { name: string; code: string; link: string; zaehler: PartnerZaehler | null; zeilen: AnfrageZeile[]; fehler: string | null }) {
  const z = p.zaehler;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold text-[#6B6B6B]">{UI.hallo(p.name)}</p>
          <h1 className="text-2xl font-bold text-[#1C1C1C]">{UI.seitenTitel}</h1>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/partner/materialien" className="text-[14px] font-bold text-[#8B7355] underline">{UI.materialienLink}</Link>
          <form method="post" action="/api/partner/abmelden">
            <button type="submit" className="text-[14px] font-semibold text-[#6B6B6B] underline">{UI.abmelden}</button>
          </form>
        </div>
      </div>

      <section className={KARTE}>
        <div className="grid gap-6 sm:grid-cols-[1fr_auto]">
          <div className="flex min-w-0 flex-col gap-4">
            <div>
              <h2 className="mb-1.5 text-[14px] font-semibold text-[#6B6B6B]">{UI.linkTitel}</h2>
              <p className="mb-2 break-all rounded-xl bg-[#F7F5F1] px-4 py-3 font-mono text-[15px] text-[#1C1C1C]" data-partner-link>{p.link}</p>
              <KopierKnopf text={p.link} />
            </div>
            <div>
              <h2 className="mb-1.5 text-[14px] font-semibold text-[#6B6B6B]">{UI.codeTitel}</h2>
              <p className="text-2xl font-bold tracking-[0.2em] text-[#1C1C1C]" data-partner-code>{p.code}</p>
            </div>
            <div className="flex flex-col gap-2">
              <a href="/api/partner/test" target="_blank" rel="noopener" className="w-fit rounded-full bg-[#E76F63] px-5 py-3 text-[15px] font-bold text-white shadow-md hover:bg-[#D65E52]">
                {UI.linkTesten}
              </a>
              <p className="text-[13px] text-[#6B6B6B]">{UI.testErklaerung}</p>
            </div>
          </div>
          <div className="flex flex-col items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/api/partner/qr?inline=1" alt={`QR-Code für ${p.link}`} width={180} height={180} className="h-[180px] w-[180px] rounded-lg border border-[#E5E3DF]" />
            <a href="/api/partner/qr" download={`primundus-partner-${p.code}.png`} className="text-[14px] font-bold text-[#8B7355] underline">{UI.qrLaden}</a>
          </div>
        </div>
      </section>

      <section className={KARTE}>
        <h2 className="mb-3 text-lg font-bold text-[#1C1C1C]">{UI.zaehlerTitel}</h2>
        {p.fehler && <p className="mb-3 text-[14px] text-red-600" role="alert">{p.fehler}</p>}
        {z && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Zahl wert={z.klicks} label={UI.zaehler.klicks} />
            <Zahl wert={z.testKlicks} label={UI.zaehler.testKlicks} />
            <Zahl wert={z.anfragen} label={UI.zaehler.anfragen} />
            {z.testAnfragen > 0 && <Zahl wert={z.testAnfragen} label={UI.zaehler.testAnfragen} />}
            {z.gebucht !== null && <Zahl wert={z.gebucht} label={UI.zaehler.gebucht} />}
            <Zahl wert={z.faellig.anzahl} label={UI.zaehler.faellig} zusatz={euro(z.faellig.cent)} />
            <Zahl wert={z.ausgezahlt.anzahl} label={UI.zaehler.ausgezahlt} zusatz={euro(z.ausgezahlt.cent)} />
          </div>
        )}
        <p className="mt-4 text-[13px] leading-relaxed text-[#6B6B6B]">{UI.praemieRegel}</p>
      </section>

      <section className={KARTE}>
        <h2 className="mb-3 text-lg font-bold text-[#1C1C1C]">{UI.anfragenTitel}</h2>
        {p.zeilen.length === 0 && !p.fehler ? (
          <p className="text-[15px] text-[#6B6B6B]">{UI.anfragenLeer}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#E5E3DF] text-[13px] text-[#6B6B6B]">
                  <th className="py-2 pr-4 font-semibold">{UI.spalteDatum}</th>
                  <th className="py-2 pr-4 font-semibold">{UI.spalteNummer}</th>
                  <th className="py-2 font-semibold">{UI.spalteStand}</th>
                </tr>
              </thead>
              <tbody>
                {p.zeilen.map((a) => (
                  <tr key={a.kennung} className="border-b border-[#F0EDE8] last:border-0" data-partner-stand={a.sicht.key}>
                    <td className="whitespace-nowrap py-2.5 pr-4 tabular-nums">{a.tag}</td>
                    {/* nowrap: am Handy (390 px) brach die Kennung sonst nach „E-“ um */}
                    <td className="whitespace-nowrap py-2.5 pr-4 font-mono">{a.kennung}</td>
                    <td className="py-2.5"><span className={`inline-block rounded-2xl px-3 py-1 text-[13px] font-semibold leading-snug ${STAND_FARBE[a.sicht.key]}`}>{a.sicht.text}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-4 text-[13px] text-[#6B6B6B]">{UI.anfragenDatenschutz}</p>
      </section>
    </div>
  );
}
