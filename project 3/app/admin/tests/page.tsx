"use client";

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Messlatte as Mass, Seite, TagStand, Verlauf, Zahlen } from '@/lib/ab-auswertung';
import type { Idee } from '@/lib/ab-verlauf';
import css from './tests.module.css';

/*
 * Admin → Mehr → Tests (Registry #232, Martin 31.12.2026: „Tagesansicht musst du natürlich bauen“).
 *
 * Vorn der laufende Vergleich mit einer Entscheidung für jeden Tag, die Historie in einem eigenen Reiter (Martin
 * 30.12.2026). Die Zahlen rechnet /api/admin/tests auf dem Server (lib/ab-auswertung.ts); hier wird nur gezeichnet.
 */

type Frueher = { schluessel: string; titel: string; zeitraum: string; urteil: string; satz: string; tage: Omit<TagStand, 'urteil'>[] | null };
type Test = Verlauf & {
  titel: string; basis: string; werte: string[]; haupt: number; bremse: number; soll: number; regel: string; alt: string; neu: string;
  messlatte: Mass & { jetzt: number | null };
  phase: 'aus' | 'leerlauf' | 'laeuft'; naechste: Idee[]; frueher: Frueher[]; ohneTest: [string, string][];
};
type Antwort = { stand: string; heute: string; tests: Record<Seite, Test> };
type Lage = 'neu' | 'alt' | 'gleich' | 'unklar' | 'frueh';

const SEITEN: Seite[] = ['start', 'kontakt', 'portal'];
const NAME: Record<Seite, string> = { start: 'Startseite', kontakt: 'Kontaktseite', portal: 'Kundenportal' };
const REITER = [['jetzt', 'Läuft gerade'], ['plan', 'Als Nächstes'], ['historie', 'Historie']] as const;
const TEXT: Record<Lage, string> = { neu: 'Neu liegt vorn', alt: 'Original liegt vorn', gleich: 'Beide gleichauf', unklar: 'Noch unklar', frueh: 'Noch zu früh' };
const KURZ: Record<Lage, string> = { neu: 'Neu vorn', alt: 'Original vorn', gleich: 'Gleichauf', unklar: 'Unklar', frueh: 'Zu früh' };
/* Geänderte Stelle im Bild, in Prozent: links, oben, breit, hoch. Rand = Farbe der Handy-Statusleiste. */
const BILD: Record<Seite, { rand: string; adresse: string; ansehen: (h: 'alt' | 'neu') => string; alt: number[]; neu: number[] }> = {
  start: { rand: '#fff', adresse: 'kostenrechner.primundus.de', ansehen: (h) => `/?t1=${h}`, alt: [3.59, 65.88, 92.82, 10.44], neu: [3.59, 65.88, 92.82, 10.44] },
  kontakt: { rand: '#939392', adresse: 'kostenrechner.primundus.de', ansehen: (h) => `/?t2=${h}`, alt: [17.95, 6.82, 79.49, 8.45], neu: [17.95, 6.82, 79.49, 11.83] },
  portal: { rand: '#fff', adresse: 'kundenportal.primundus.de', ansehen: (h) => `https://kundenportal.primundus.de/?preview=patient&t3=${h}`, alt: [2.82, 35.46, 94.36, 8.18], neu: [2.82, 35.46, 94.36, 11.02] },
};

const k = (...namen: (string | false | undefined)[]) => namen.filter(Boolean).map((n) => css[n as string]).join(' ');
const prozent = (teil: number, basis: number) => (basis ? (teil / basis) * 100 : 0);
/** Kleine Werte mit einer Stelle hinter dem Komma, sonst sähen 3,8 und 4,4 gleich aus. */
const zahl = (v: number, fein: boolean) => (fein ? v.toFixed(1).replace('.', ',') : String(Math.round(v)));
const gerundet = (v: number, fein: boolean) => Number(zahl(v, fein).replace(',', '.'));
const abstand = (neu: number, alt: number, fein: boolean) => {
  const d = gerundet(neu, fein) - gerundet(alt, fein);
  const text = zahl(Math.abs(d), fein);
  return Number(text.replace(',', '.')) === 0 ? '0' : `${d > 0 ? '+' : '−'}${text}`;
};
const mittag = (tag: string) => new Date(`${tag}T12:00:00Z`);
const morgen = (tag: string) => new Date(mittag(tag).getTime() + 86400000).toISOString().slice(0, 10);
const tagKurz = (tag: string) => `${mittag(tag).toLocaleDateString('de-DE', { weekday: 'short', timeZone: 'UTC' })} ${Number(tag.slice(8))}.`;
const tagLang = (tag: string) => mittag(tag).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const letzter = (t: Test) => t.tage[t.tage.length - 1];

/** Vorn liegt nur, wer beim Hauptziel vorn und beim zweiten Wert nicht hinten ist. */
function lage(t: Test): Lage {
  if (t.ergebnis) return t.ergebnis;
  const { alt, neu } = letzter(t);
  if (alt[0] + neu[0] < t.soll / 4) return 'frueh';
  const d = neu[t.haupt + 1] - alt[t.haupt + 1], e = neu[t.bremse + 1] - alt[t.bremse + 1];
  return !d && !e ? 'gleich' : d >= 0 && e >= 0 ? 'neu' : d <= 0 && e <= 0 ? 'alt' : 'unklar';
}

function Legende() {
  return <div className={css.leg}><span><i />Original</span><span><i className={css.neu} />Neu</span></div>;
}

/** Kurve und Tabelle: jeder Tag mit dem Stand seit dem Start. `bis` hält Platz für die Tage, die noch kommen. */
function Kurve({ tage, wert, heute, bis, fertig }: { tage: { tag: string; alt: Zahlen; neu: Zahlen; urteil?: string }[]; wert: number; heute?: string; bis: string; fertig?: string }) {
  const da = tage.map((t) => [prozent(t.alt[wert], t.alt[0]), prozent(t.neu[wert], t.neu[0])]);
  const spalten = tage.map((t) => t.tag);
  while (spalten[spalten.length - 1] < bis) spalten.push(morgen(spalten[spalten.length - 1]));
  const n = spalten.length, alle = da.flat(), max = Math.max(...alle), min = Math.min(...alle);
  const fein = max < 20, schritt = fein ? (max > 9 ? 4 : 2) : 10;
  const boden = Math.max(0, Math.floor((min - (fein ? 0.5 : 4)) / schritt) * schritt);
  const decke = boden + Math.ceil((max + (fein ? 0.5 : 2) - boden) / schritt) * schritt;
  const x = (i: number) => ((i + 0.5) / n) * 1000, y = (v: number) => 8 + 224 * (1 - (v - boden) / (decke - boden));
  const linie = (h: 0 | 1) => da.map((t, i) => `${i ? 'L' : 'M'}${x(i)} ${y(t[h])}`).join('');
  const marken = [0, 0.5, 1].map((q) => boden + (decke - boden) * q);
  const zelle = (zeile: number, spalte: number) => ({ gridRow: zeile, gridColumn: spalte });
  const urteil = (i: number) => {
    const t = tage[i];
    if (t.tag === fertig) return <b>{t.urteil === 'neu' ? 'Neu gewinnt' : 'Original bleibt'}</b>;
    return i === 0 && t.urteil === 'start' ? 'Start' : 'weiter';
  };
  const name = (i: number) => (spalten[i] === heute ? 'Heute' : heute ? tagKurz(spalten[i]) : `${spalten[i].slice(8)}.${spalten[i].slice(5, 7)}.`);
  const plus = (i: number) => { const a = abstand(da[i][1], da[i][0], fein); return <span className={k('ab', a.startsWith('+') && 'plus')}>{a}</span>; };
  const zeilen: [string, (i: number) => React.ReactNode, string?][] = [
    ['Original', (i) => `${zahl(da[i][0], fein)} %`], ['Neu', (i) => `${zahl(da[i][1], fein)} %`, 'dick'], ['Abstand', plus],
    ...(heute ? [['Entscheidung', urteil, 'klein'] as [string, (i: number) => React.ReactNode, string]] : []),
  ];
  return (
    <>
      <div className={css.rolle}>
        <div className={css.lauf} style={{ gridTemplateColumns: `112px repeat(${n}, minmax(0, 1fr))`, minWidth: 112 + n * 46 }}>
          {heute && spalten.includes(heute) && <div className={css.spalte} style={{ gridColumn: spalten.indexOf(heute) + 2 }} />}
          <div className={css.ax}>{marken.map((v) => <span key={v} style={{ top: `${(y(v) / 240) * 100}%` }}>{zahl(v, v % 1 !== 0)} %</span>)}</div>
          <div className={css.kurve}>
            <svg viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true">
              {marken.map((v) => <line key={v} x1="0" x2="1000" y1={y(v)} y2={y(v)} stroke="rgba(11,15,25,.09)" vectorEffect="non-scaling-stroke" />)}
              <path d={linie(0)} fill="none" stroke="#8D96AB" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
              <path d={linie(1)} fill="none" stroke="#0B0F19" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {da.flatMap((t, i) => ([0, 1] as const).map((h) => (
              <i key={`${i}-${h}`} className={k('pt', h === 1 && 'neu')} style={{ left: `${x(i) / 10}%`, top: `${(y(t[h]) / 240) * 100}%` }} />
            )))}
          </div>
          {spalten.map((t, i) => <div key={t} className={k('c', 'tag')} style={zelle(2, i + 2)}>{t === heute ? <b>Heute</b> : name(i)}</div>)}
          {zeilen.map(([titel, wertAm, art], z) => [
            <div key={titel} className={k('c', 'links')} style={zelle(z + 3, 1)}>{titel}</div>,
            ...spalten.map((t, i) => <div key={`${titel}-${t}`} className={k('c', i < da.length ? art : 'leer')} style={zelle(z + 3, i + 2)}>{i < da.length ? wertAm(i) : '·'}</div>),
          ])}
        </div>
      </div>
      <table className={css.liste}>
        <thead><tr><th>Tag</th>{zeilen.map(([titel]) => <th key={titel}>{titel}</th>)}</tr></thead>
        <tbody>
          {tage.map((t, i) => (
            <tr key={t.tag} className={t.tag === heute ? css.jetzt : undefined}>
              <td>{name(i)}</td>{zeilen.map(([titel, wertAm, art]) => <td key={titel} className={art === 'dick' ? css.dick : undefined}>{wertAm(i)}</td>)}
            </tr>
          )).reverse()}
        </tbody>
      </table>
    </>
  );
}

function Handy({ seite, haelfte, text }: { seite: Seite; haelfte: 'alt' | 'neu'; text: string }) {
  const b = BILD[seite], [links, oben, breit, hoch] = b[haelfte];
  return (
    <figure className={k('fig', haelfte === 'neu' && 'figNeu')}>
      <div className={css.geh}><div className={css.glas}><div className={css.schirm} style={{ background: b.rand }}>
        <div className={css.leiste}><span>9:41</span>
          <svg viewBox="0 0 42 12" fill="currentColor" aria-hidden="true"><rect y="8" width="3" height="4" rx="1" /><rect x="4.6" y="5.6" width="3" height="6.4" rx="1" /><rect x="9.2" y="3" width="3" height="9" rx="1" /><rect x="13.8" width="3" height="12" rx="1" /><rect x="21.5" y=".5" width="18" height="11" rx="3.2" fill="none" stroke="currentColor" opacity=".45" /><rect x="23" y="2" width="15" height="8" rx="2" /></svg>
        </div>
        <i className={css.insel} />
        <div className={css.blick}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/images/tests/${seite}-${haelfte}.webp`} width={780} height={1408} alt={`${NAME[seite]}, ${haelfte === 'neu' ? 'neue' : 'bisherige'} Fassung`} />
          <i className={css.ring} style={{ left: `${links}%`, top: `${oben}%`, width: `${breit}%`, height: `${hoch}%` }} />
        </div>
        <div className={css.adr}><span>{b.adresse}</span><i /></div>
      </div></div></div>
      <figcaption><span>{haelfte === 'neu' ? 'Neu' : 'Original'}</span>„{text}“<br /><a href={b.ansehen(haelfte)} target="_blank" rel="noreferrer">Live ansehen</a></figcaption>
    </figure>
  );
}

function Jetzt({ seite, t, antwort }: { seite: Seite; t: Test; antwort: Antwort }) {
  const [gewaehlt, setGewaehlt] = useState(t.haupt);
  const { alt, neu, tag } = letzter(t);
  const l = lage(t), summe = alt[0] + neu[0];
  const seiten = [['alt', 'Original', alt], ['neu', 'Neu', neu]] as const;
  const fein = (w: number) => Math.max(prozent(alt[w], alt[0]), prozent(neu[w], neu[0])) < 20;
  const uhr = new Date(antwort.stand).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  // Startseite: nach 7 Tagen fällt fast immer die Entscheidung. Sonst ist am ersten Prüftag nur bei großem Abstand Schluss.
  const zweiPruefungen = seite !== 'start' && t.bis < t.ende;
  const ziel = morgen(zweiPruefungen ? t.ende : t.bis);
  const entscheidung = t.ergebnis
    ? (t.ergebnis === 'neu' ? 'Der Test ist fertig. Die neue Fassung sollen ab jetzt alle sehen.' : 'Der Test ist fertig. Alle sollen wieder das Original sehen.')
    : `weiterlaufen lassen. ${zweiPruefungen ? `Erste Prüfung am ${tagLang(morgen(t.bis))}, Ergebnis bis ${tagLang(morgen(t.ende))}.` : `Wir entscheiden am ${tagLang(morgen(t.bis))}.`}`;
  return (
    <>
      <section className={css.tafel}>
        <div className={css.oben}>
          <div>
            <p>{t.titel} · {t.tage.length === 1 ? 'heute gestartet' : `Tag ${t.tage.length - 1}`}</p>
            <h1>{t.ergebnis === 'neu' ? 'Neu gewinnt' : t.ergebnis === 'alt' ? 'Original bleibt' : TEXT[l]}</h1>
            <p className={css.heute}><b>{t.ergebnis ? '' : 'Entscheidung heute: '}</b>{entscheidung}</p>
          </div>
          <span className={css.live}>{t.phase === 'laeuft' ? `Live, Stand ${uhr} Uhr` : 'Pausiert'}</span>
        </div>
        <Handy seite={seite} haelfte="alt" text={t.alt} />
        <div className={css.duell}>
          <div className={css.was}>{t.werte[t.haupt]}<span>Hauptziel</span></div>
          {seiten.map(([h, name, z]) => {
            const w = t.haupt + 1, p = prozent(z[w], z[0]);
            return (
              <div key={h} className={h === 'neu' ? css.seiteNeu : undefined}>
                <div className={css.nm}>{name}</div>
                <div className={css.gr}>{z[0] ? zahl(p, fein(w)) : '–'}<i>%</i></div>
                <div className={css.balken}><i style={{ width: `${Math.min(100, p * (fein(w) ? 5 : 1))}%` }} /></div>
                <small>{z[w]} von {z[0]} {t.basis}</small>
              </div>
            );
          })}
          {t.werte.map((titel, i) => i !== t.haupt && (
            <div key={titel} className={css.neben}>
              <h4>{titel}</h4>
              {seiten.map(([h, , z]) => (
                <div key={h} className={h === 'neu' ? css.seiteNeu : undefined}><b>{z[0] ? zahl(prozent(z[i + 1], z[0]), fein(i + 1)) : '–'} %</b><small>{z[i + 1]} von {z[0]}</small></div>
              ))}
            </div>
          ))}
          <div className={css.fortschritt}>
            <p>{summe} von ca. {t.soll} {t.basis}<span>{t.ergebnis ? 'fertig' : `Ergebnis ${zweiPruefungen ? 'bis' : 'am'} ${Number(ziel.slice(8))}.${Number(ziel.slice(5, 7))}.`}</span></p>
            <div className={css.balken}><i style={{ width: `${Math.min(100, (summe / t.soll) * 100)}%` }} /></div>
          </div>
        </div>
        <Handy seite={seite} haelfte="neu" text={t.neu} />
      </section>
      <section className={css.blatt}>
        <div className={css.kopf}><div><h2>Jeder Tag im Vergleich</h2><p>So viele von 100 {t.basis}, seit dem Start gezählt</p></div><Legende /></div>
        <div className={css.wahl} role="group" aria-label="Wert">
          {t.werte.map((w, i) => <button key={w} type="button" aria-pressed={i === gewaehlt} onClick={() => setGewaehlt(i)}>{w}</button>)}
        </div>
        <Kurve tage={t.tage} wert={gewaehlt + 1} heute={antwort.heute} bis={t.bis} fertig={t.ergebnis ? tag : undefined} />
      </section>
      <p className={css.fuss}>{t.regel}</p>
    </>
  );
}

/** Steht in jedem Reiter ganz oben: Durchschnitt und Bestwert von vor den Tests, unveränderlich (Martin 31.12.2026). */
function Messlatte({ tests }: { tests: Record<Seite, Test> }) {
  const wert = (v: number | null) => (v === null ? '–' : `${Math.round(v)} %`);
  return (
    <section className={css.latte} aria-labelledby="messlatte">
      <h2 id="messlatte">So lief es vor den Tests</h2>
      <div className={css.stufen}>
        {SEITEN.map((s) => {
          const m = tests[s].messlatte, von = tests[s].tage[0].tag;
          return (
            <div key={s} className={css.mass}>
              <h3>{NAME[s]}<small>{m.was}</small></h3>
              <p><small>Durchschnitt</small><b>{wert(m.schnitt)}</b><small>{m.schnittWann}</small></p>
              <p className={css.best}><small>Bestwert</small><b>{wert(m.best)}</b><small>{m.bestWann}</small></p>
              <p className={css.nun}><small>Jetzt</small><b>{wert(m.jetzt)}</b><small>{m.jetzt === null ? 'noch zu früh' : `seit ${Number(von.slice(8))}.${Number(von.slice(5, 7))}.`}</small></p>
            </div>
          );
        })}
      </div>
      <p className={css.klein}>Von 100 Google-Besuchern, im Kundenportal von 100 neuen Kunden mit 7 Tagen Zeit. „Jetzt“ zählt genauso, Original und Neu zusammen.</p>
    </section>
  );
}

function Plan({ t }: { t: Test }) {
  return (
    <>
      <div className={css.titel}><h1>Das testen wir danach</h1><p>Immer nur eine Änderung. Du siehst jede neue Fassung, bevor sie startet.</p></div>
      <div className={css.plan}>
        {t.naechste.map((i, nr) => (
          <article key={i.titel} className={css.idee}>
            <div className={css.nr}>{nr + 1}</div>
            <div>
              <h3>{i.titel}</h3><p className={css.warum}>{i.warum}</p>
              <div className={css.an}><span>Heute</span><div>{i.heute}</div><span>Neu</span><div><em>{i.neu}</em></div></div>
            </div>
            <div className={css.braucht}><b>{i.dauer}</b><small>{i.umfang}</small></div>
          </article>
        ))}
      </div>
    </>
  );
}

function Historie({ t }: { t: Test }) {
  return (
    <>
      <div className={css.titel}><h1>Historie</h1></div>
      {t.frueher.length === 0 && <div className={css.nix}>Auf dieser Seite gab es vor dem laufenden Test noch keinen.</div>}
      {t.frueher.map((f, i) => {
        const ende = f.tage?.[f.tage.length - 1];
        return (
          <details key={f.schluessel} className={css.alter} open={i === 0}>
            <summary>
              <div><h3>{f.titel}</h3><p className={css.d}>{f.zeitraum}</p></div>
              {ende && <><div className={css.z}><small>Original</small><b>{zahl(prozent(ende.alt[2], ende.alt[0]), true)} %</b></div><div className={css.z}><small>Neu</small><b>{zahl(prozent(ende.neu[2], ende.neu[0]), true)} %</b></div></>}
              <div className={css.pl}>{f.urteil}</div><i className={css.pf} />
            </summary>
            <div className={css.in}><div className={css.kopf}><p>{f.satz}</p>{ende && <Legende />}</div>{f.tage && ende && <Kurve tage={f.tage} wert={2} bis={ende.tag} />}</div>
          </details>
        );
      })}
      <details className={css.ohne}>
        <summary>{t.ohneTest.length} Änderungen ohne Test</summary>
        <ul>{t.ohneTest.map(([datum, was]) => <li key={datum + was}><time>{datum}</time>{was}</li>)}</ul>
      </details>
    </>
  );
}

export default function TestsPage() {
  const [antwort, setAntwort] = useState<Antwort | null>(null);
  const [fehler, setFehler] = useState('');
  const [seite, setSeite] = useState<Seite>('start');
  const [reiter, setReiter] = useState<(typeof REITER)[number][0]>('jetzt');

  const laden = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/tests', { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? d.fehler ?? `Fehler ${r.status}`);
      setAntwort(d); setFehler('');
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void laden();
    // Jede Minute neu, solange die Seite zu sehen ist.
    const uhr = setInterval(() => { if (!document.hidden) void laden(); }, 60_000);
    return () => clearInterval(uhr);
  }, [laden]);

  if (!antwort) {
    return fehler
      ? <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">Die Zahlen ließen sich nicht laden: {fehler}</p>
      : <div className="flex h-64 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-gray-500" /></div>;
  }
  const t = antwort.tests[seite];
  return (
    <div className={css.wurzel}>
      <div className={css.kopfzeile}>
        <span className={css.name}>Tests</span>
        <div className={css.tabs} role="tablist">
          {REITER.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={reiter === id} onClick={() => setReiter(id)}>{name}</button>)}
        </div>
      </div>
      <div className={css.drei} role="group" aria-label="Seite">
        {SEITEN.map((s) => {
          const l = lage(antwort.tests[s]);
          return [
            <button key={s} type="button" aria-pressed={s === seite} onClick={() => setSeite(s)}>
              <b>{NAME[s]}</b><span><i className={k('punkt', (l === 'neu' || l === 'alt') && l)} /><em className={css.lang}>{TEXT[l]}</em><em className={css.kurz}>{KURZ[l]}</em></span>
            </button>,
            <svg key={`${s}-pfeil`} className={css.pfeil} viewBox="0 0 9 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m1.5 1.5 6 6.5-6 6.5" /></svg>,
          ];
        })}
        <p className={css.ziel}>Unser Ziel<b>Profil fertig</b></p>
      </div>
      {fehler && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Gerade nicht aktualisiert: {fehler}</p>}
      <Messlatte tests={antwort.tests} />
      {reiter === 'jetzt' && <Jetzt key={seite} seite={seite} t={t} antwort={antwort} />}
      {reiter === 'plan' && <Plan t={t} />}
      {reiter === 'historie' && <Historie t={t} />}
    </div>
  );
}
