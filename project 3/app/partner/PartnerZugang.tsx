'use client';

/*
 * Partnerbereich ohne Sitzung (Registry #176): Reiter „Anmelden“ (Anmeldelink per Mail) und
 * „Partner werden“ (Name bzw. Firma, E-Mail, Art, sichtbare Liste der ausgeschlossenen Gruppen,
 * vier Pflicht-Häkchen nach Bedingungen 3.4). Honigtopf-Feld `website` wie das Bewertungsformular;
 * die Startzeit ist ein vom Server signierter Stempel (`formular`). Turnstile nur, wenn der Server
 * einen Site-Key mitgibt (PARTNER_TURNSTILE_SITE_KEY). Texte: lib/partner-texte.ts (ENTWURF).
 */
import { useEffect, useRef, useState } from 'react';
import { ARTEN, AUSSCHLUSS_TITEL, HAEKCHEN, UI, ausschlussGruppen } from '@/lib/partner-texte';

type Reiter = 'anmelden' | 'werden';
type Zustand = { art: 'leer' } | { art: 'sendet' } | { art: 'gesendet'; hinweis?: string } | { art: 'fehler'; text: string; felder?: Record<string, string> };

const EINGABE = 'w-full rounded-xl border-[1.5px] border-[#CFC6B8] bg-white px-4 py-3 text-base focus:border-[#8B7355] focus:outline-none focus:ring-1 focus:ring-[#8B7355]/40';
const KNOPF = 'w-full rounded-full bg-[#E76F63] px-5 py-3.5 text-base font-bold text-white shadow-md transition hover:bg-[#D65E52] disabled:cursor-wait disabled:bg-[#F2B5AE]';

async function senden(url: string, body: unknown): Promise<Zustand> {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = (await r.json().catch(() => ({}))) as { fehler?: string; felder?: Record<string, string>; testHinweis?: string };
    if (!r.ok) return { art: 'fehler', text: d.fehler ?? UI.fehlerAllgemein, felder: d.felder };
    return { art: 'gesendet', hinweis: d.testHinweis };
  } catch {
    return { art: 'fehler', text: UI.fehlerAllgemein };
  }
}

function Meldung({ z, erfolg }: { z: Zustand; erfolg: string }) {
  if (z.art === 'gesendet') {
    return (
      <div className="rounded-xl bg-[#E8F5EE] px-4 py-3 text-[15px] text-[#2A5C3F]" role="status">
        {erfolg}
        {z.hinweis && <p className="mt-2 text-[13px] text-[#8B5A12]">Testmodus: {z.hinweis}</p>}
      </div>
    );
  }
  if (z.art === 'fehler') return <p className="text-[14px] text-red-600" role="alert">{z.text}</p>;
  return null;
}

type TurnstileApi = { render: (el: HTMLElement, o: Record<string, unknown>) => string; remove?: (id: string) => void };

/** Cloudflare Turnstile (explizit gerendert); lädt das Skript erst, wenn ein Site-Key da ist. */
function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (t: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let widget: string | undefined;
    const api = () => (window as unknown as { turnstile?: TurnstileApi }).turnstile;
    const zeichnen = () => {
      const ts = api();
      if (!ts || !ref.current || widget) return;
      widget = ts.render(ref.current, { sitekey: siteKey, language: 'de', callback: onToken, 'expired-callback': () => onToken(''), 'error-callback': () => onToken('') });
    };
    if (api()) zeichnen();
    else {
      const id = 'cf-turnstile-skript';
      let skript = document.getElementById(id) as HTMLScriptElement | null;
      if (!skript) {
        skript = document.createElement('script');
        skript.id = id;
        skript.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        skript.async = true;
        document.head.appendChild(skript);
      }
      skript.addEventListener('load', zeichnen, { once: true });
    }
    return () => {
      const ts = api();
      if (widget && ts?.remove) ts.remove(widget);
    };
  }, [siteKey, onToken]);
  return <div ref={ref} />;
}

export function PartnerZugang({ bedingungenUrl, formular, turnstileSiteKey }: { bedingungenUrl: string | null; formular: string; turnstileSiteKey: string | null }) {
  const [reiter, setReiter] = useState<Reiter>('anmelden');
  return (
    <div className="mx-auto max-w-[520px]">
      <h1 className="mb-5 text-center text-2xl font-bold text-[#1C1C1C]">{UI.seitenTitel}</h1>
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-full border border-[#E5E3DF] bg-white p-1" role="tablist">
        {(['anmelden', 'werden'] as const).map((r) => (
          <button
            key={r}
            type="button"
            role="tab"
            aria-selected={reiter === r}
            onClick={() => setReiter(r)}
            className={`rounded-full px-4 py-2 text-[15px] font-semibold transition ${reiter === r ? 'bg-[#6B5A44] text-white' : 'text-[#6B6B6B] hover:bg-[#F2F1EE]'}`}
          >
            {r === 'anmelden' ? UI.reiterAnmelden : UI.reiterWerden}
          </button>
        ))}
      </div>
      <section className="rounded-2xl border border-[#E5E3DF] bg-white p-6 shadow-[0_1px_2px_rgba(28,28,28,.04),0_14px_38px_-16px_rgba(28,28,28,.18)]">
        {reiter === 'anmelden' ? <Anmelden /> : <Werden bedingungenUrl={bedingungenUrl} formular={formular} turnstileSiteKey={turnstileSiteKey} />}
      </section>
    </div>
  );
}

function Anmelden() {
  const [email, setEmail] = useState('');
  const [z, setZ] = useState<Zustand>({ art: 'leer' });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setZ({ art: 'sendet' });
        setZ(await senden('/api/partner/login-link', { email }));
      }}
    >
      <p className="text-[15px] leading-relaxed">{UI.loginEinleitung}</p>
      <label className="flex flex-col gap-1.5 text-[14px] font-semibold">
        {UI.feldEmail}
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={EINGABE} />
      </label>
      <button type="submit" disabled={z.art === 'sendet'} className={KNOPF}>{UI.loginKnopf}</button>
      <Meldung z={z} erfolg={UI.loginGesendet} />
    </form>
  );
}

function Werden({ bedingungenUrl, formular, turnstileSiteKey }: { bedingungenUrl: string | null; formular: string; turnstileSiteKey: string | null }) {
  const [d, setD] = useState({ name: '', email: '', art: '', website: '', bedingungen: false, beruf: false, kunde: false, volljaehrig: false });
  const [turnstileToken, setTurnstileToken] = useState('');
  const [z, setZ] = useState<Zustand>({ art: 'leer' });
  const felder = z.art === 'fehler' ? z.felder ?? {} : {};
  const fehlerText = (f: string) => (felder[f] ? <span className="text-[13px] font-normal text-red-600">{felder[f]}</span> : null);

  if (z.art === 'gesendet') return <Meldung z={z} erfolg={UI.anmeldungGesendet} />;

  const haken = (feld: 'bedingungen' | 'beruf' | 'kunde' | 'volljaehrig', text: React.ReactNode) => (
    <label className="flex items-start gap-3 text-[14px] leading-snug">
      <input type="checkbox" checked={d[feld]} onChange={(e) => setD({ ...d, [feld]: e.target.checked })} className="mt-0.5 h-5 w-5 flex-shrink-0 accent-[#8B7355]" required />
      <span className="flex flex-col gap-0.5">{text}{fehlerText(feld)}</span>
    </label>
  );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setZ({ art: 'sendet' });
        setZ(await senden('/api/partner/anmeldung', { ...d, formular, ...(turnstileSiteKey ? { turnstile_token: turnstileToken } : {}) }));
      }}
    >
      <p className="text-[15px] leading-relaxed">{UI.anmeldungEinleitung}</p>
      <label className="flex flex-col gap-1.5 text-[14px] font-semibold">
        {UI.feldName}
        <input required minLength={2} maxLength={120} autoComplete="name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} className={EINGABE} />
        {fehlerText('name')}
      </label>
      <label className="flex flex-col gap-1.5 text-[14px] font-semibold">
        {UI.feldEmail}
        <input type="email" required autoComplete="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} className={EINGABE} />
        {fehlerText('email')}
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-[14px] font-semibold">{UI.feldArt}</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {ARTEN.map((a) => (
            <label key={a.wert} className={`flex cursor-pointer items-center gap-2 rounded-xl border-[1.5px] px-3 py-2.5 text-[14px] ${d.art === a.wert ? 'border-[#8B7355] bg-[#F6EFE4]' : 'border-[#E5E3DF]'}`}>
              <input type="radio" name="art" value={a.wert} checked={d.art === a.wert} onChange={() => setD({ ...d, art: a.wert })} required className="accent-[#8B7355]" />
              {a.label}
            </label>
          ))}
        </div>
        {fehlerText('art')}
      </fieldset>
      {/* Honigtopf: für Menschen unsichtbar, Bots füllen es aus */}
      <div aria-hidden="true" className="absolute left-[-9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={d.website} onChange={(e) => setD({ ...d, website: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-col gap-3 rounded-xl bg-[#F7F5F1] p-4">
        {haken(
          'bedingungen',
          <>
            {HAEKCHEN.bedingungen}{' '}
            {bedingungenUrl ? (
              <a href={bedingungenUrl} target="_blank" rel="noreferrer" className="font-semibold text-[#8B7355] underline">{UI.bedingungenLink}</a>
            ) : (
              <span className="text-[13px] text-[#8B5A12]">{UI.bedingungenFehlen}</span>
            )}
          </>,
        )}
        {/* Bedingungen 3.4: die Gruppen aus 3.1 (und 3.3 nach E4) stehen sichtbar über dem Häkchen. */}
        <div className="text-[13px] leading-snug text-[#2E2E2E]" data-partner-ausschluss>
          <p className="mb-1 font-semibold">{AUSSCHLUSS_TITEL}</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {ausschlussGruppen().map((g) => <li key={g}>{g}</li>)}
          </ul>
        </div>
        {haken('beruf', HAEKCHEN.beruf)}
        {haken('kunde', HAEKCHEN.kunde)}
        {haken('volljaehrig', HAEKCHEN.volljaehrig)}
        <p className="text-[13px] text-[#6B6B6B]">{UI.kundenHinweis}</p>
      </div>
      {turnstileSiteKey && <Turnstile siteKey={turnstileSiteKey} onToken={setTurnstileToken} />}
      <button type="submit" disabled={z.art === 'sendet' || (!!turnstileSiteKey && !turnstileToken)} className={KNOPF}>{UI.anmeldungKnopf}</button>
      {/* Art. 13 DSGVO: Hinweis bei der Erhebung. Der Partner-Abschnitt der Datenschutzerklärung fehlt
          noch (Bedingung für live, docs/partnerprogramm.md §10). */}
      <p className="text-[13px] text-[#6B6B6B]">
        {UI.datenschutzVor}{' '}
        <a href="/datenschutz" target="_blank" rel="noreferrer" className="font-semibold text-[#8B7355] underline">{UI.datenschutzLink}</a>.
      </p>
      <Meldung z={z} erfolg={UI.anmeldungGesendet} />
    </form>
  );
}
