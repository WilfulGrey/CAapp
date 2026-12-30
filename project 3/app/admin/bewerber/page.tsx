"use client";

/*
 * Admin → Bewerber (Martin, 29.12.2026: „Bewerber und genau die beiden getrennten … neueste oben“).
 *
 * Alle, die sich über die Facebook-Anzeigen auf einen Job bei Primundus beworben haben, je Stelle getrennt.
 * Gelesen wird über /api/admin/bewerber (Service-Key): die Tabelle hat RLS ohne Policy.
 * Fragen, Übersetzung und Reihenfolge: lib/bewerber-admin.ts.
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Loader2, Phone } from 'lucide-react';
import type { BewerberFragebogen, BewerberGruppe } from '@/lib/bewerber-admin';

function Fragebogen({ f }: { f: BewerberFragebogen }) {
  const stand = !f.fertig ? 'angefangen, noch nicht abgeschickt' : f.termin ? `Anruf am ${f.termin}` : 'fertig, kein Termin passte';
  return (
    <details className="rounded-lg bg-[#FAF8F5] px-3.5 py-2.5 text-[15px]">
      <summary className="cursor-pointer font-semibold text-[#5C4A32]">Fragebogen: {stand}</summary>
      <dl className="mt-3 grid gap-3 leading-snug">
        {f.antworten.map((a) => (
          <div key={a.frage}>
            <dt className="text-[13px] text-gray-500">{a.frage}</dt>
            <dd className="whitespace-pre-line text-gray-900 [overflow-wrap:anywhere]">{a.wert}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export default function BewerberPage() {
  const [gruppen, setGruppen] = useState<BewerberGruppe[]>([]);
  const [grenze, setGrenze] = useState<number | null>(null);
  const [aktiv, setAktiv] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);

  const laden = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/bewerber', { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.fehler || `HTTP ${r.status}`);
      setGruppen(d.gruppen ?? []);
      setGrenze(d.grenze ?? null);
      setFehler(null);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      setLaedt(false);
    }
  }, []);

  // Auch beim Zurückkehren in den Tab laden: neue Bewerbungen stehen dann ohne Neuladen oben.
  useEffect(() => {
    laden();
    const sichtbar = () => { if (document.visibilityState === 'visible') laden(); };
    document.addEventListener('visibilitychange', sichtbar);
    return () => document.removeEventListener('visibilitychange', sichtbar);
  }, [laden]);

  const gruppe = gruppen.find((g) => g.slug === aktiv) ?? gruppen[0];

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-bold text-[#3D2B1F]">Bewerber</h1>
      <p className="mt-1 text-sm text-gray-600">
        Alle, die sich über unsere Facebook-Anzeigen auf einen Job bei Primundus beworben haben. Neueste oben.
        {gruppe?.uebersetzt && gruppe.bewerber.length > 0 && ' Die Antworten sind aus dem Polnischen übersetzt.'}
      </p>

      {fehler && <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{fehler}</p>}
      {laedt && <div className="flex justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-gray-400" /></div>}

      {gruppe && (
        <>
          <div className="mt-5 flex w-fit flex-wrap gap-1 rounded-lg border border-gray-200 bg-white p-0.5">
            {gruppen.map((g) => (
              <button
                key={g.slug}
                type="button"
                aria-pressed={g === gruppe}
                onClick={() => setAktiv(g.slug)}
                className={`rounded-md px-3.5 py-2 text-sm font-medium transition-colors ${g === gruppe ? 'bg-[#5C4A32] text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                {g.stelle} <span className="tabular-nums opacity-70">{g.bewerber.length}</span>
              </button>
            ))}
          </div>

          {grenze !== null && (
            <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Es werden nur die neuesten {grenze} Bewerber gezeigt.
            </p>
          )}

          {gruppe.bewerber.length === 0 ? (
            <p className="mt-4 rounded-lg border border-gray-200 bg-white p-8 text-center text-gray-500">Noch keine Bewerber für diese Stelle.</p>
          ) : (
            <>
              <div className="mt-4 hidden overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm md:block">
                <table className="w-full text-left text-[15px] leading-snug">
                  <thead className="bg-[#FAF8F5] text-[13px] text-gray-500">
                    <tr>
                      <th scope="col" className="w-[17%] px-3.5 py-3 align-bottom font-semibold">Name</th>
                      <th scope="col" className="w-[25%] px-3.5 py-3 align-bottom font-semibold">Kontakt</th>
                      {gruppe.fragen.map((f) => <th key={f} scope="col" className="px-3.5 py-3 align-bottom font-semibold">{f}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {gruppe.bewerber.map((b) => (
                      <Fragment key={b.id}>
                      <tr className="border-t border-gray-100 align-top text-gray-900">
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold">{b.name}</div>
                          <div className="whitespace-nowrap text-[13px] tabular-nums text-gray-500">{b.eingang}</div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <a href={`tel:${b.telefon}`} className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-[#5C4A32] hover:underline">
                            <Phone className="h-4 w-4" />{b.telefon}
                          </a>
                          <a href={`mailto:${b.email}`} className="block text-[13px] text-gray-500 [overflow-wrap:anywhere] hover:underline">{b.email}</a>
                        </td>
                        {b.antworten.map((a, i) => <td key={i} className="px-3.5 py-2.5">{a}</td>)}
                      </tr>
                      {b.fragebogen && <tr><td colSpan={2 + gruppe.fragen.length} className="px-3.5 pb-3"><Fragebogen f={b.fragebogen} /></td></tr>}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 grid gap-3 md:hidden">
                {gruppe.bewerber.map((b) => (
                  <div key={b.id} className="rounded-xl border border-gray-200 bg-white p-4 text-gray-900 shadow-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[17px] font-bold">{b.name}</span>
                      <span className="shrink-0 text-[13px] tabular-nums text-gray-500">{b.eingang}</span>
                    </div>
                    <dl className="mt-3 grid gap-2 text-[15px] leading-snug">
                      {b.antworten.map((a, i) => (
                        <div key={i}>
                          <dt className="text-[13px] text-gray-500">{gruppe.fragen[i]}</dt>
                          <dd className="font-medium">{a}</dd>
                        </div>
                      ))}
                    </dl>
                    {b.fragebogen && <div className="mt-3"><Fragebogen f={b.fragebogen} /></div>}
                    <a href={`tel:${b.telefon}`} className="mt-3.5 flex items-center justify-center gap-2 rounded-lg bg-[#5C4A32] px-4 py-3 font-semibold text-white hover:bg-[#4A3B28]">
                      <Phone className="h-4 w-4" />{b.telefon} anrufen
                    </a>
                    <a href={`mailto:${b.email}`} className="mt-2.5 block text-center text-sm text-gray-500 [overflow-wrap:anywhere] hover:underline">{b.email}</a>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
