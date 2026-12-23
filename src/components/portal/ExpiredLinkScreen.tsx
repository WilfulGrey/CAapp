import { useState, type FC, type ReactNode } from 'react';
import { Check, Loader2, Phone } from 'lucide-react';
import { KOSTENRECHNER_URL } from '../../lib/leadEvents';
import { TELEFON_HREF } from '../../lib/kontakt';
import { MartaBox } from './MartaBox';

// ENTWURF 23.12.2026 (Martin: „Die Seite … sieht scheiße aus, passt nicht mehr zu unserem neuen Kundenportal-Style … er
// versteht, was hier los ist und dass das ein bisschen leichter für ihn ist“). Aufbau wie das Portal: weiße Kopfzeile mit
// Logo und „Hilfe“, große Überschrift wie „Ihre Suche läuft“, darunter die drei Schritte im Kasten von „So geht es weiter“
// (AblaufGutePhase), am Ende Martas Kasten. Der Ablauf bleibt: Knopf → /api/lead-regenerate-token → Mail mit neuem Link.
//
// Wann diese Seite kommt: fetchLeadByToken liefert nichts (unbekannter Token) oder onboard lehnt den abgelaufenen Token ab
// (14 Tage, getTokenExpiry). Ohne ?token=… in der Adresse kann kein neuer Link verschickt werden: dann nur Kontakt.

type RegenStatus =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'sent'; maskedEmail: string }
  | { kind: 'error'; code: 'unknown_token' | 'lead_closed' | 'network' | 'unknown' };

interface RegenResponse {
  masked_email: string;
  sent: boolean;
  deduped?: boolean;
}

const FOKUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-taupe';
export const BETREFF_NEUER_LINK = 'Ihr neuer Link zum Kundenportal';

function Rahmen({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-100 font-pm md:flex md:items-start md:justify-center md:py-10">
      <div className="min-h-screen md:min-h-0 bg-pm-paper w-full md:w-[390px] md:min-h-[844px] md:rounded-[48px] md:shadow-2xl md:overflow-hidden md:border-[8px] md:border-gray-800">
        <nav className="sticky top-0 z-40 bg-white" style={{ boxShadow: '0 1px 0 #E9E9EB, 0 2px 8px rgba(0,0,0,0.06)' }}>
          <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
            <img src="/LOGO-PRIMUNDUS.webp" alt="Primundus" className="h-6" />
            <a
              href={TELEFON_HREF}
              className="relative flex items-center gap-1.5 bg-white text-[#8B7355] border border-[#E9E9EB] rounded-full px-3 py-1.5 text-xs font-semibold before:absolute before:-inset-y-2 before:inset-x-0 before:content-['']"
            >
              <Phone className="w-3.5 h-3.5" /> Hilfe
            </a>
          </div>
        </nav>
        <main className="max-w-3xl mx-auto px-5 pt-6 pb-10">{children}</main>
      </div>
    </div>
  );
}

function Kopf({ titel, text }: { titel: string; text: ReactNode }) {
  return (
    <>
      <h1 className="mt-6 text-[28px] min-[376px]:text-[31px] font-extrabold leading-[1.1] tracking-[-0.035em] text-pm-ink">{titel}</h1>
      <p className="mt-4 text-pretty text-[17px] leading-[1.55] text-pm-body">{text}</p>
    </>
  );
}

type Schritt = { titel: string; text: ReactNode; knopf?: ReactNode };

/** Drei Schritte im Kasten wie „So geht es weiter“: erledigt = Haken, aktuell = beige hinterlegt. */
function Schritte({ liste, aktiv }: { liste: Schritt[]; aktiv: number }) {
  return (
    <section aria-labelledby="ablauf-link-titel" className="mt-8">
      <h2 id="ablauf-link-titel" className="px-1 pb-3 text-[20px] font-bold leading-[26px] text-pm-ink">So kommen Sie wieder hinein</h2>
      <ol className="overflow-hidden rounded-card border border-pm-line bg-white">
        {liste.map((s, i) => {
          const fertig = i < aktiv;
          const jetzt = i === aktiv;
          return (
            <li key={s.titel} className={`px-4 py-4 ${jetzt ? 'bg-pm-shell' : ''} ${i > 0 ? 'border-t border-pm-line' : ''}`} aria-current={jetzt ? 'step' : undefined}>
              <div className="flex gap-3">
                <span className={`mt-0.5 flex h-[27px] w-[27px] flex-none items-center justify-center rounded-full text-[13px] font-bold ${
                  fertig ? 'bg-pm-mint text-pm-green-deep' : jetzt ? 'bg-pm-taupe-ink text-white' : 'bg-pm-taupe-deep text-white'}`}>
                  {fertig ? <Check className="h-4 w-4" strokeWidth={3} aria-label="erledigt" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-[16.5px] font-bold leading-[1.35] ${fertig ? 'text-pm-muted' : 'text-pm-ink'}`}>{s.titel}</p>
                  <p className={`mt-1 text-[15px] leading-[1.45] ${jetzt ? 'text-pm-body' : 'text-pm-muted'}`}>{s.text}</p>
                </div>
              </div>
              {jetzt && s.knopf}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const KNOPF = `${FOKUS} mt-3.5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[12px] bg-pm-coral px-3 text-[16px] font-bold text-white hover:bg-pm-coral-deep disabled:opacity-70`;

export const ExpiredLinkScreen: FC<{
  token: string | null;
  message: string;
  /** Nur ?preview=abgelaufen: kein Aufruf, „gesendet“ nach kurzer Pause mit Beispiel-Adresse. */
  vorschau?: boolean;
}> = ({ token, message, vorschau = false }) => {
  const [status, setStatus] = useState<RegenStatus>({ kind: 'idle' });

  const requestNewLink = async () => {
    if (!token) return;
    setStatus({ kind: 'loading' });
    if (vorschau) {
      await new Promise((r) => setTimeout(r, 600));
      setStatus({ kind: 'sent', maskedEmail: 'a•••••@gmail.com' });
      return;
    }
    try {
      const res = await fetch(`${KOSTENRECHNER_URL}/api/lead-regenerate-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, source: 'portal' }),
      });
      if (res.ok) {
        const data = (await res.json()) as RegenResponse;
        setStatus({ kind: 'sent', maskedEmail: data.masked_email });
        return;
      }
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      const code = errBody?.error;
      if (code === 'unknown_token') return setStatus({ kind: 'error', code: 'unknown_token' });
      if (code === 'lead_closed') return setStatus({ kind: 'error', code: 'lead_closed' });
      setStatus({ kind: 'error', code: 'unknown' });
    } catch {
      setStatus({ kind: 'error', code: 'network' });
    }
  };

  const marta = (titel: string) => (
    <div className="mt-6">
      <MartaBox sterne={null} ohneVertrauen titel={titel} />
    </div>
  );

  if (!token) {
    return (
      <Rahmen>
        <Kopf titel="Dieser Link ist unvollständig" text={message || 'Bitte öffnen Sie den Link direkt aus unserer E-Mail. Oder rufen Sie uns an, wir helfen Ihnen weiter.'} />
        {marta('Wir helfen Ihnen gern')}
      </Rahmen>
    );
  }

  if (status.kind === 'error' && (status.code === 'unknown_token' || status.code === 'lead_closed')) {
    return (
      <Rahmen>
        <Kopf
          titel={status.code === 'lead_closed' ? 'Diese Anfrage ist abgeschlossen' : 'Diesen Link kennen wir nicht'}
          text={status.code === 'lead_closed'
            ? 'Über diesen Link geht es nicht mehr ins Kundenportal. Rufen Sie uns gerne an, wir helfen Ihnen weiter.'
            : 'Zu diesem Link finden wir keine Anfrage. Rufen Sie uns gerne an, wir helfen Ihnen weiter.'}
        />
        {marta('Wir helfen Ihnen gern')}
      </Rahmen>
    );
  }

  const gesendet = status.kind === 'sent';
  const fehler = status.kind === 'error';

  const schritte: Schritt[] = [
    {
      titel: 'Neuen Link anfordern',
      text: fehler
        ? 'Das hat gerade nicht geklappt. Bitte versuchen Sie es noch einmal.'
        : 'Wir senden ihn an die E-Mail-Adresse aus Ihrer Anfrage.',
      knopf: (
        <button type="button" onClick={requestNewLink} disabled={status.kind === 'loading'} className={KNOPF} data-neuer-link>
          {status.kind === 'loading'
            ? (<><Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> Wird gesendet …</>)
            : fehler ? 'Noch einmal versuchen' : 'Neuen Link per E-Mail erhalten'}
        </button>
      ),
    },
    {
      titel: 'E-Mail öffnen',
      text: gesendet
        ? (<>Öffnen Sie die E-Mail „{BETREFF_NEUER_LINK}“ und tippen Sie dort auf „Angebot & Pflegekräfte ansehen“. Falls Sie die E-Mail nicht finden, schauen Sie bitte auch im Spam-Ordner nach.</>)
        : (<>Betreff: „{BETREFF_NEUER_LINK}“</>),
    },
    {
      titel: 'Weitermachen',
      text: 'Sie sehen wieder Ihr Angebot, Ihre Pflegekräfte und den Stand Ihrer Suche.',
    },
  ];

  return (
    <Rahmen>
      {gesendet ? (
        <Kopf
          titel="Ihr neuer Link ist unterwegs"
          text={(<>Wir haben ihn an <b className="font-semibold text-pm-ink">{status.maskedEmail}</b> geschickt.</>)}
        />
      ) : (
        <Kopf
          titel="Ihr Link ist nicht mehr gültig"
          text="Aus Sicherheitsgründen gilt ein persönlicher Link nur eine gewisse Zeit. Ihr Angebot und alle Ihre Angaben bleiben erhalten."
        />
      )}
      <Schritte liste={schritte} aktiv={gesendet ? 1 : 0} />
      {marta(gesendet ? 'Keine E-Mail bekommen?' : 'Lieber am Telefon?')}
    </Rahmen>
  );
};
