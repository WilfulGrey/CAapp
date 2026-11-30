"use client";

/*
 * Admin → Partner (Registry #176, Menü „Mehr“). Partnerliste (freischalten, sperren, entsperren,
 * Notiz), je Partner die Anfragen mit interner Stufe, betreuten Tagen und Prämie; Team-Aktionen
 * „gebucht“ und „4 Wochen erreicht“ von Hand (Buchungen direkt in mamamia/HP kennt CAapp nicht),
 * „keine Prämie“, „Prämie freigeben“ (300 €, zentral in lib/partner-programm.ts) mit Prüfpunkten,
 * „als ausgezahlt markieren“. Keine automatische Auszahlung.
 *
 * Daten über /api/admin/partner/* (Service-Key hinter dem Admin-Cookie): die Tabellen haben RLS
 * ohne Policies. Logik: lib/partner-status.ts, lib/partner-admin.ts.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { euro, tagText } from '@/lib/partner-programm';
import { AUSSCHLUSS_GRUENDE, FREIGABE_PRUEFPUNKTE, GRUND_LABEL, STUFE_LABEL } from '@/lib/partner-admin';
import type { AusschlussGrund, InterneStufe, KeinePraemieGrund } from '@/lib/partner-status';
import { ARTEN } from '@/lib/partner-texte';

type Status = 'wartet' | 'aktiv' | 'gesperrt';
interface Partner {
  id: string;
  code: string | null;
  status: Status;
  name: string;
  email: string;
  art: string;
  email_bestaetigt_am: string | null;
  freigeschaltet_am: string | null;
  gesperrt_am: string | null;
  sperr_grund: string | null;
  notiz: string | null;
  erstellt_am: string;
  zaehler: { klicks: number; testKlicks: number; anfragen: number; testAnfragen: number; mitPraemie: number; gebucht: number; datumFehlt: number; offeneFreigaben: number; faellig: number; ausgezahltCent: number };
}
interface Zuordnung {
  id: string;
  kennung: string;
  quelle: 'link' | 'team';
  test: boolean;
  angefragt_am: string;
  praemie_moeglich: boolean;
  ausschluss_grund: AusschlussGrund | null;
  gebucht_manuell_am: string | null;
  vier_wochen_manuell_am: string | null;
  team_gespraech_am: string | null;
  notiz: string | null;
  benachrichtigt_am: string | null;
  lead: { id: string; email: string | null; vorname: string | null; nachname: string | null; status: string | null; adminUrl: string } | null;
  weitereLeads: { id: string; adminUrl: string }[];
  stand: { stufe: InterneStufe; grund: KeinePraemieGrund | null; betreuteTage: number; gebuchtAm: string | null; buchungsdatumFehlt: boolean; fristVorbei: boolean; test: boolean; quellen: string[] };
  payout: { id: string; status: 'freigegeben' | 'ausgezahlt' | 'storniert'; betrag_cent: number; freigegeben_am: string; ausgezahlt_am: string | null; referenz: string | null } | null;
  freigebbar: boolean;
}

const STATUS_FARBE: Record<Status, string> = {
  wartet: 'bg-amber-100 text-amber-800',
  aktiv: 'bg-emerald-100 text-emerald-800',
  gesperrt: 'bg-red-100 text-red-700',
};
const STUFE_FARBE: Record<InterneStufe, string> = {
  eingegangen: 'bg-gray-100 text-gray-700',
  in_beratung: 'bg-amber-50 text-amber-800',
  gebucht: 'bg-emerald-50 text-emerald-800',
  vier_wochen: 'bg-emerald-200 text-emerald-900',
  praemie_faellig: 'bg-[#3D7A5C] text-white',
  ausgezahlt: 'bg-[#2A5C3F] text-white',
  keine_praemie: 'bg-gray-100 text-gray-500',
};
const MODUS_TEXT: Record<string, string> = {
  aus: 'Programm aus (PARTNER_PROGRAMM nicht gesetzt oder „aus“): /partner antwortet 404, Kurzlinks leiten ohne Zählung weiter, keine Zuordnung, keine Mails.',
  test: 'Testbetrieb (PARTNER_PROGRAMM=test): alle Partner-Mails gehen an PARTNER_MAILS_TEST_AN.',
  live: 'Live (PARTNER_PROGRAMM=live): Partner-Mails gehen an die echten Adressen.',
};

const heute = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });

async function senden(url: string, methode: 'POST' | 'PATCH', body: unknown) {
  const r = await fetch(url, { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.fehler ?? `HTTP ${r.status}`);
  return d as { mail?: { gesendet: boolean; grund?: string } | null };
}

export default function PartnerAdminPage() {
  const [liste, setListe] = useState<Partner[]>([]);
  const [modus, setModus] = useState<string>('aus');
  const [praemieCent, setPraemieCent] = useState<number>(0);
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);
  const [hinweis, setHinweis] = useState<string | null>(null);
  const [filter, setFilter] = useState<'alle' | Status>('alle');
  const [offen, setOffen] = useState<string | null>(null);

  const laden = useCallback(() => {
    setLaedt(true);
    fetch('/api/admin/partner')
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.fehler || `HTTP ${r.status}`);
        return d;
      })
      .then((d) => { setListe(d.partner ?? []); setModus(d.modus ?? 'aus'); setPraemieCent(d.praemieCent ?? 0); setFehler(null); })
      .catch((e) => setFehler(e instanceof Error ? e.message : String(e)))
      .finally(() => setLaedt(false));
  }, []);
  useEffect(() => { laden(); }, [laden]);

  const anzahl = useMemo(() => {
    const z = { alle: liste.length, wartet: 0, aktiv: 0, gesperrt: 0 };
    for (const p of liste) z[p.status] += 1;
    return z;
  }, [liste]);
  const sichtbar = filter === 'alle' ? liste : liste.filter((p) => p.status === filter);

  async function partnerAktion(p: Partner, aktion: 'freischalten' | 'sperren' | 'entsperren' | 'notiz') {
    let body: Record<string, unknown> = { aktion };
    if (aktion === 'sperren') {
      const grund = window.prompt(`Sperren: ${p.name}. Grund (nur intern)?`);
      if (!grund) return;
      body = { aktion, grund };
    } else if (aktion === 'notiz') {
      const notiz = window.prompt('Notiz (nur intern):', p.notiz ?? '');
      if (notiz === null) return;
      body = { aktion, notiz };
    } else if (aktion === 'freischalten' && !window.confirm(`${p.name} freischalten? Es wird ein Code vergeben und eine Mail verschickt.`)) {
      return;
    }
    try {
      const d = await senden(`/api/admin/partner/${p.id}`, 'PATCH', body);
      setHinweis(d.mail && !d.mail.gesendet ? `Gespeichert. Mail nicht gesendet: ${d.mail.grund ?? 'unbekannt'}` : 'Gespeichert.');
      laden();
    } catch (e) {
      setHinweis(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#3D2B1F]">Partner</h1>
          <p className="mt-1 text-sm text-gray-600">Partnerprogramm: Anmeldungen freischalten, Anfragen prüfen, Prämien freigeben ({euro(praemieCent || 0)} je Familie). Ausgezahlt wird von Hand.</p>
        </div>
        <button type="button" onClick={laden} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-50">
          <RefreshCw className="h-4 w-4" /> Neu laden
        </button>
      </div>

      <p className={`mt-4 rounded-lg px-4 py-3 text-sm ${modus === 'live' ? 'bg-emerald-50 text-emerald-900' : modus === 'test' ? 'bg-amber-50 text-amber-900' : 'bg-gray-100 text-gray-700'}`} data-partner-modus={modus}>
        {MODUS_TEXT[modus] ?? modus}
      </p>
      {hinweis && (
        <p className="mt-3 flex items-center justify-between rounded-lg bg-blue-50 px-4 py-2 text-sm text-blue-900">
          {hinweis}
          <button type="button" onClick={() => setHinweis(null)} aria-label="Hinweis schließen"><X className="h-4 w-4" /></button>
        </p>
      )}

      <HandZuordnung onFertig={(t) => { setHinweis(t); laden(); }} />

      <div className="mt-6 flex w-fit flex-wrap gap-1 rounded-lg border border-gray-200 bg-white p-0.5">
        {(['alle', 'wartet', 'aktiv', 'gesperrt'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-md px-3 py-1.5 text-sm font-medium ${filter === f ? 'bg-[#5C4A32] text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
            {f === 'alle' ? 'Alle' : f[0].toUpperCase() + f.slice(1)} <span className="tabular-nums opacity-70">{anzahl[f]}</span>
          </button>
        ))}
      </div>

      {laedt && <p className="mt-6 flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Lädt …</p>}
      {fehler && <p className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{fehler}</p>}
      {!laedt && !fehler && sichtbar.length === 0 && <p className="mt-6 text-sm text-gray-500">Keine Partner.</p>}

      <div className="mt-4 flex flex-col gap-3">
        {sichtbar.map((p) => (
          <div key={p.id} className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#3D2B1F]">{p.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_FARBE[p.status]}`}>{p.status}</span>
                  {p.code && <span className="rounded bg-gray-100 px-2 py-0.5 font-mono text-xs">{p.code}</span>}
                  {p.zaehler.offeneFreigaben > 0 && <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">{p.zaehler.offeneFreigaben} zur Freigabe</span>}
                  {p.zaehler.datumFehlt > 0 && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">{p.zaehler.datumFehlt} Buchungsdatum fehlt</span>}
                </p>
                <p className="mt-0.5 text-sm text-gray-600">
                  {p.email} · {ARTEN.find((a) => a.wert === p.art)?.label ?? p.art} · angemeldet {tagText(p.erstellt_am)}
                  {p.email_bestaetigt_am ? ' · Adresse bestätigt' : ' · Adresse NICHT bestätigt'}
                </p>
                {p.sperr_grund && <p className="mt-0.5 text-sm text-red-700">Sperrgrund: {p.sperr_grund}</p>}
                {p.notiz && <p className="mt-0.5 text-sm text-gray-500">Notiz: {p.notiz}</p>}
                <p className="mt-1 text-xs text-gray-500 tabular-nums">
                  Klicks {p.zaehler.klicks} · Test {p.zaehler.testKlicks} · Anfragen {p.zaehler.anfragen} (mit möglicher Prämie {p.zaehler.mitPraemie}) · Probe {p.zaehler.testAnfragen} · gebucht {p.zaehler.gebucht} · fällig {p.zaehler.faellig} · ausgezahlt {euro(p.zaehler.ausgezahltCent)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {/* Freischalten erst nach dem Double-Opt-in (die Route antwortet sonst 409). */}
                {p.status === 'wartet' && p.email_bestaetigt_am && <Knopf farbe="gruen" onClick={() => partnerAktion(p, 'freischalten')}>Freischalten</Knopf>}
                {p.status === 'wartet' && !p.email_bestaetigt_am && <span className="self-center text-xs text-gray-500">wartet auf Bestätigung der Adresse (wird nach 7 Tagen gelöscht)</span>}
                {p.status !== 'gesperrt' && <Knopf onClick={() => partnerAktion(p, 'sperren')}>Sperren</Knopf>}
                {p.status === 'gesperrt' && <Knopf onClick={() => partnerAktion(p, 'entsperren')}>Entsperren</Knopf>}
                <Knopf onClick={() => partnerAktion(p, 'notiz')}>Notiz</Knopf>
                <Knopf onClick={() => setOffen(offen === p.id ? null : p.id)}>{offen === p.id ? 'Anfragen zu' : `Anfragen (${p.zaehler.anfragen})`}</Knopf>
              </div>
            </div>
            {offen === p.id && <Zuordnungen partnerId={p.id} praemieCent={praemieCent} onGeaendert={(t) => { setHinweis(t); laden(); }} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function Knopf({ children, onClick, farbe }: { children: React.ReactNode; onClick: () => void; farbe?: 'gruen' }) {
  return (
    <button type="button" onClick={onClick} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${farbe === 'gruen' ? 'bg-[#2A7A4B] text-white hover:bg-[#23673F]' : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}>
      {children}
    </button>
  );
}

function HandZuordnung({ onFertig }: { onFertig: (t: string) => void }) {
  const [offen, setOffen] = useState(false);
  const [d, setD] = useState({ lead: '', code: '', gespraech_am: heute(), notiz: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  if (!offen) {
    return <button type="button" onClick={() => setOffen(true)} className="mt-4 text-sm font-semibold text-[#5C4A32] underline">Anfrage von Hand zuordnen (Code am Telefon, per WhatsApp oder Mail genannt)</button>;
  }
  return (
    <form
      className="mt-4 grid gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setFehler(null);
        try {
          await senden('/api/admin/partner/zuordnungen', 'POST', d);
          onFertig('Zugeordnet.');
          setOffen(false);
          setD({ lead: '', code: '', gespraech_am: heute(), notiz: '' });
        } catch (err) {
          setFehler(err instanceof Error ? err.message : String(err));
        }
      }}
    >
      <label className="text-sm sm:col-span-2">Lead-ID oder E-Mail der Anfrage<input required value={d.lead} onChange={(e) => setD({ ...d, lead: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" /></label>
      <label className="text-sm">Partner-Code<input required value={d.code} onChange={(e) => setD({ ...d, code: e.target.value.toUpperCase() })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-mono" /></label>
      <label className="text-sm">Datum des Gesprächs (Pflicht)<input type="date" required value={d.gespraech_am} onChange={(e) => setD({ ...d, gespraech_am: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" /></label>
      <label className="text-sm sm:col-span-3">Notiz (intern)<input value={d.notiz} onChange={(e) => setD({ ...d, notiz: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" /></label>
      <div className="flex items-end gap-2">
        <button type="submit" className="rounded-lg bg-[#5C4A32] px-4 py-2 text-sm font-medium text-white">Zuordnen</button>
        <button type="button" onClick={() => setOffen(false)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">Abbrechen</button>
      </div>
      <p className="text-xs text-gray-500 sm:col-span-4">Gleiche Neu-Prüfung wie beim Link. Ist die Anfrage schon zugeordnet, gilt der erste Partner. Nach Bedingungen 11.2 zählt der Code nur, wenn die Familie ihn im ersten Gespräch zu dieser Anfrage nennt.</p>
      {fehler && <p className="text-sm text-red-700 sm:col-span-4" role="alert">{fehler}</p>}
    </form>
  );
}

function Zuordnungen({ partnerId, praemieCent, onGeaendert }: { partnerId: string; praemieCent: number; onGeaendert: (t: string) => void }) {
  const [zeilen, setZeilen] = useState<Zuordnung[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [freigabe, setFreigabe] = useState<Zuordnung | null>(null);

  const laden = useCallback(() => {
    fetch(`/api/admin/partner/${partnerId}/zuordnungen`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.fehler || `HTTP ${r.status}`);
        return d;
      })
      .then((d) => { setZeilen(d.zuordnungen ?? []); setFehler(null); })
      .catch((e) => setFehler(e instanceof Error ? e.message : String(e)));
  }, [partnerId]);
  useEffect(() => { laden(); }, [laden]);

  async function aktion(z: Zuordnung, body: Record<string, unknown>) {
    try {
      const d = await senden(`/api/admin/partner/zuordnungen/${z.id}`, 'PATCH', body);
      onGeaendert(d.mail && !d.mail.gesendet ? `Gespeichert. Mail nicht gesendet: ${d.mail.grund ?? 'unbekannt'}` : 'Gespeichert.');
      laden();
    } catch (e) {
      onGeaendert(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const mitDatum = (z: Zuordnung, a: 'gebucht' | 'vier_wochen' | 'ausgezahlt', frage: string) => {
    const datum = window.prompt(`${frage} (JJJJ-MM-TT)`, heute());
    if (!datum) return;
    if (a === 'ausgezahlt') {
      const referenz = window.prompt('Überweisungsreferenz (optional):') ?? '';
      void aktion(z, { aktion: a, datum, referenz });
    } else {
      void aktion(z, { aktion: a, datum });
    }
  };

  if (fehler) return <p className="mt-3 text-sm text-red-700" role="alert">{fehler}</p>;
  if (!zeilen) return <p className="mt-3 flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Lädt …</p>;
  if (zeilen.length === 0) return <p className="mt-3 text-sm text-gray-500">Noch keine Anfragen.</p>;

  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b text-xs text-gray-500">
            <th className="py-2 pr-3">Kennung</th>
            <th className="py-2 pr-3">Anfrage</th>
            <th className="py-2 pr-3">Lead</th>
            <th className="py-2 pr-3">Stand (intern)</th>
            <th className="py-2 pr-3">Tage</th>
            <th className="py-2 pr-3">Prämie</th>
            <th className="py-2">Aktionen</th>
          </tr>
        </thead>
        <tbody>
          {zeilen.map((z) => (
            <tr key={z.id} className="border-b align-top last:border-0">
              <td className="py-2 pr-3 font-mono">{z.kennung}<div className="text-xs text-gray-500">{z.test ? 'Probe (Link testen)' : z.quelle === 'team' ? `von Hand${z.team_gespraech_am ? `, Gespräch ${tagText(z.team_gespraech_am)}` : ''}` : 'Link'}</div></td>
              <td className="py-2 pr-3 tabular-nums">{tagText(z.angefragt_am)}</td>
              <td className="py-2 pr-3">
                {z.lead ? (
                  <Link href={z.lead.adminUrl} className="text-[#5C4A32] underline">{[z.lead.vorname, z.lead.nachname].filter(Boolean).join(' ') || z.lead.email || z.lead.id.slice(0, 8)}</Link>
                ) : (
                  <span className="text-gray-400">{z.test ? 'kein Lead (Probe)' : 'Lead gelöscht'}</span>
                )}
                {z.lead?.status && <div className="text-xs text-gray-500">{z.lead.status}</div>}
                {z.weitereLeads.length > 0 && (
                  <div className="text-xs text-gray-500">
                    weitere Anfragen dieser Adresse (zählen mit):{' '}
                    {z.weitereLeads.map((l, i) => (
                      <span key={l.id}>{i > 0 && ', '}<Link href={l.adminUrl} className="underline">{l.id.slice(0, 8)}</Link></span>
                    ))}
                  </div>
                )}
              </td>
              <td className="py-2 pr-3">
                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${STUFE_FARBE[z.stand.stufe]}`}>{STUFE_LABEL[z.stand.stufe]}</span>
                {z.stand.grund && <div className="text-xs text-gray-500">{GRUND_LABEL[z.stand.grund]}</div>}
                {z.stand.buchungsdatumFehlt && (
                  <div className="text-xs font-semibold text-amber-700">Gebucht laut mamamia-Spiegel, Vertragsdatum unbekannt: bitte das Datum aus mamamia als „gebucht“ eintragen (90-Tage-Frist).</div>
                )}
                <div className="text-xs text-gray-500">
                  {z.stand.gebuchtAm ? `gebucht ${tagText(z.stand.gebuchtAm)} (${z.stand.quellen.join(', ')})` : z.stand.buchungsdatumFehlt ? `Signale: ${z.stand.quellen.join(', ')}` : 'keine Buchung bekannt'}
                  {z.vier_wochen_manuell_am ? ` · 4 Wochen von Hand ${tagText(z.vier_wochen_manuell_am)}` : ''}
                </div>
                {z.notiz && <div className="text-xs text-gray-500">Notiz: {z.notiz}</div>}
              </td>
              <td className="py-2 pr-3 tabular-nums">{z.stand.betreuteTage}</td>
              <td className="py-2 pr-3 text-xs">
                {z.payout ? (
                  <>
                    {euro(z.payout.betrag_cent)} · {z.payout.status}
                    {z.payout.ausgezahlt_am && <div>ausgezahlt {tagText(z.payout.ausgezahlt_am)}{z.payout.referenz ? ` · ${z.payout.referenz}` : ''}</div>}
                  </>
                ) : z.praemie_moeglich ? 'möglich' : 'keine'}
              </td>
              <td className="py-2">
                {z.test ? (
                  <Klein onClick={() => { const n = window.prompt('Notiz (intern):', z.notiz ?? ''); if (n !== null) void aktion(z, { aktion: 'notiz', notiz: n }); }}>Notiz</Klein>
                ) : (
                <div className="flex flex-wrap gap-1.5">
                  <Klein onClick={() => mitDatum(z, 'gebucht', 'Vertrag geschlossen am (aus mamamia)')}>gebucht</Klein>
                  <Klein onClick={() => mitDatum(z, 'vier_wochen', '28 Betreuungstage erreicht am')}>4 Wochen erreicht</Klein>
                  {z.freigebbar && <Klein gruen onClick={() => setFreigabe(z)}>Prämie freigeben</Klein>}
                  {z.payout?.status === 'freigegeben' && <Klein gruen onClick={() => mitDatum(z, 'ausgezahlt', 'Überwiesen am')}>als ausgezahlt markieren</Klein>}
                  {z.payout?.status === 'freigegeben' && <Klein onClick={() => window.confirm('Freigegebene Prämie stornieren?') && aktion(z, { aktion: 'praemie_stornieren' })}>Prämie stornieren</Klein>}
                  {z.praemie_moeglich && z.payout?.status !== 'ausgezahlt' && (
                    <select
                      aria-label="Keine Prämie"
                      defaultValue=""
                      onChange={(e) => {
                        const grund = e.target.value;
                        e.target.value = '';
                        if (!grund) return;
                        const notiz = window.prompt('Notiz zum Ausschluss (intern):') ?? '';
                        void aktion(z, { aktion: 'keine_praemie', grund, notiz });
                      }}
                      className="rounded border border-gray-300 px-1.5 py-1 text-xs"
                    >
                      <option value="">keine Prämie …</option>
                      {AUSSCHLUSS_GRUENDE.map((g) => <option key={g} value={g}>{GRUND_LABEL[g]}</option>)}
                    </select>
                  )}
                  {!z.praemie_moeglich && <Klein onClick={() => aktion(z, { aktion: 'ausschluss_aufheben', notiz: window.prompt('Notiz (intern):') ?? '' })}>Ausschluss aufheben</Klein>}
                  {(z.gebucht_manuell_am || z.vier_wochen_manuell_am) && <Klein onClick={() => window.confirm('Daten von Hand (gebucht / 4 Wochen) löschen?') && aktion(z, { aktion: 'zuruecksetzen' })}>zurücksetzen</Klein>}
                  <Klein onClick={() => { const n = window.prompt('Notiz (intern):', z.notiz ?? ''); if (n !== null) void aktion(z, { aktion: 'notiz', notiz: n }); }}>Notiz</Klein>
                </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {freigabe && (
        <FreigabeDialog
          z={freigabe}
          praemieCent={praemieCent}
          onAbbrechen={() => setFreigabe(null)}
          onBestaetigt={() => { const z = freigabe; setFreigabe(null); void aktion(z, { aktion: 'praemie_freigeben', bestaetigt: true }); }}
        />
      )}
    </div>
  );
}

function Klein({ children, onClick, gruen }: { children: React.ReactNode; onClick: () => void; gruen?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`rounded px-2 py-1 text-xs font-medium ${gruen ? 'bg-[#2A7A4B] text-white' : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}>
      {children}
    </button>
  );
}

function FreigabeDialog({ z, praemieCent, onAbbrechen, onBestaetigt }: { z: Zuordnung; praemieCent: number; onAbbrechen: () => void; onBestaetigt: () => void }) {
  const [haken, setHaken] = useState<boolean[]>(FREIGABE_PRUEFPUNKTE.map(() => false));
  const alle = haken.every(Boolean);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
        <h2 className="text-lg font-bold text-[#3D2B1F]">Prämie freigeben: {z.kennung}</h2>
        <p className="mt-1 text-sm text-gray-600">Betrag {euro(praemieCent)}. Danach bekommt der Partner die Mail „Prämie fällig“. Überwiesen wird nichts; das macht ein Mensch.</p>
        <div className="mt-4 flex flex-col gap-2">
          {FREIGABE_PRUEFPUNKTE.map((t, i) => (
            <label key={t} className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={haken[i]} onChange={(e) => setHaken(haken.map((h, j) => (j === i ? e.target.checked : h)))} className="mt-0.5" />
              {t}
            </label>
          ))}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onAbbrechen} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">Abbrechen</button>
          <button type="button" disabled={!alle} onClick={onBestaetigt} className="rounded-lg bg-[#2A7A4B] px-4 py-2 text-sm font-medium text-white disabled:opacity-40">Freigeben</button>
        </div>
      </div>
    </div>
  );
}
