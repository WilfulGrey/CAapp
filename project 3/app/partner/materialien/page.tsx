import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { partnerLink } from '@/lib/partner-programm';
import {
  BESCHREIBUNG,
  KENNZEICHNUNG,
  KENNZEICHNUNG_EINLEITUNG,
  MATERIAL_REGELN,
  UI,
  WERBE_GRENZEN,
  WERBE_IDEEN,
  materialEinsetzen,
  materialien,
  websiteBaustein,
} from '@/lib/partner-texte';
import { basis, fehlerText, modus, partnerAusSitzung, sitzungMoeglich } from '@/lib/partner-server';
import { KopierKnopf } from '../PartnerUebersicht';

/*
 * /partner/materialien (Registry #176): fertige Texte B1–B5 aus texte-final.md Teil B mit
 * eingesetztem Link und Code, Werbe-Ideen, Kennzeichnung je Kanal, Baustein für die eigene Website,
 * Beschreibung von Primundus. Alles ENTWURF (lib/partner-texte.ts) bis OpenAI-Check und Freigabe.
 * Nur für freigeschaltete Partner; sonst zurück auf /partner.
 */
export const dynamic = 'force-dynamic';

const KARTE = 'rounded-2xl border border-[#E5E3DF] bg-white p-6 shadow-[0_1px_2px_rgba(28,28,28,.04),0_14px_38px_-16px_rgba(28,28,28,.18)]';
const H2 = 'mb-3 text-lg font-bold text-[#1C1C1C]';

export default async function MaterialienSeite() {
  if (modus() === 'aus') notFound();
  if (!sitzungMoeglich()) redirect('/partner');
  let partner = null;
  try {
    partner = await partnerAusSitzung(headers().get('cookie'));
  } catch (e) {
    console.error('[partner] Materialien:', fehlerText(e));
  }
  if (!partner || partner.status !== 'aktiv' || !partner.code) redirect('/partner');

  const link = partnerLink(basis(), partner.code);
  const werte = { link, code: partner.code, name: partner.name };
  const baustein = websiteBaustein(link);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold text-[#1C1C1C]">{UI.materialienTitel}</h1>
        <Link href="/partner" className="text-[14px] font-bold text-[#8B7355] underline">{UI.zurUebersicht}</Link>
      </div>
      <p className="text-[15px] leading-relaxed">{UI.materialienEinleitung}</p>

      <section className={KARTE}>
        <h2 className={H2}>{UI.regelnTitel}</h2>
        <ol className="list-decimal space-y-2 pl-5 text-[15px] leading-relaxed">
          {MATERIAL_REGELN.map((r) => <li key={r}>{r}</li>)}
        </ol>
      </section>

      {materialien().map((m) => {
        const text = materialEinsetzen(m.text, werte);
        return (
          <section key={m.id} className={KARTE} data-material={m.id}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-[#1C1C1C]">{m.titel}</h2>
              <KopierKnopf text={m.betreff ? `${UI.betreffLabel}: ${m.betreff}\n\n${text}` : text} label={UI.textKopieren} />
            </div>
            <p className="mb-3 text-[13px] text-[#6B6B6B]">{m.hinweis}</p>
            {m.betreff && <p className="mb-1 text-[14px]"><span className="font-semibold">{UI.betreffLabel}:</span> {m.betreff}</p>}
            {m.vorschau && <p className="mb-3 text-[14px]"><span className="font-semibold">{UI.vorschauLabel}:</span> {m.vorschau}</p>}
            <pre className="whitespace-pre-wrap break-words rounded-xl bg-[#F7F5F1] p-4 font-sans text-[14px] leading-relaxed text-[#2E2E2E]">{text}</pre>
          </section>
        );
      })}

      <section className={KARTE}>
        <h2 className={H2}>{UI.kennzeichnungTitel}</h2>
        <p className="mb-3 text-[15px] leading-relaxed">{KENNZEICHNUNG_EINLEITUNG}</p>
        <dl className="space-y-3 text-[15px]">
          {KENNZEICHNUNG.map((k) => (
            <div key={k.kanal}>
              <dt className="font-semibold">{k.kanal}</dt>
              <dd className="leading-relaxed text-[#2E2E2E]">{k.regel}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={KARTE}>
        <h2 className={H2}>{UI.ideenTitel}</h2>
        <ul className="space-y-3 text-[15px]">
          {WERBE_IDEEN.map((i) => (
            <li key={i.titel}><span className="font-semibold">{i.titel}:</span> {i.text}</li>
          ))}
        </ul>
        <h3 className="mb-2 mt-5 text-[15px] font-bold text-[#1C1C1C]">{UI.grenzenTitel}</h3>
        <ul className="list-disc space-y-1.5 pl-5 text-[15px]">
          {WERBE_GRENZEN.map((g) => <li key={g}>{g}</li>)}
        </ul>
      </section>

      <section className={KARTE}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[#1C1C1C]">{UI.bausteinTitel}</h2>
          <KopierKnopf text={baustein} label={UI.textKopieren} />
        </div>
        <pre className="whitespace-pre-wrap break-all rounded-xl bg-[#F7F5F1] p-4 font-mono text-[13px]">{baustein}</pre>
      </section>

      <section className={KARTE}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[#1C1C1C]">{UI.beschreibungTitel}</h2>
          <KopierKnopf text={[BESCHREIBUNG.kennzeichnung, '', BESCHREIBUNG.absatz, ...BESCHREIBUNG.punkte.map((x) => `• ${x}`), BESCHREIBUNG.kontakt].join('\n')} label={UI.textKopieren} />
        </div>
        <p className="mb-3 text-[13px] text-[#6B6B6B]">{BESCHREIBUNG.hinweis}</p>
        <p className="mb-3 text-[15px] font-semibold leading-relaxed">{BESCHREIBUNG.kennzeichnung}</p>
        <p className="mb-3 text-[15px] leading-relaxed">{BESCHREIBUNG.absatz}</p>
        <ul className="mb-3 list-disc space-y-1 pl-5 text-[15px]">
          {BESCHREIBUNG.punkte.map((x) => <li key={x}>{x}</li>)}
        </ul>
        <p className="text-[15px]">{BESCHREIBUNG.kontakt}</p>
      </section>
    </div>
  );
}
