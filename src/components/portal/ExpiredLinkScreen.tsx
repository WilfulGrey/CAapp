import { useState, type FC, type ReactNode } from 'react';
import { Loader2, Phone } from 'lucide-react';
import { KOSTENRECHNER_URL } from '../../lib/leadEvents';
import { MartaBox } from './MartaBox';
import { ContactPopup } from './ContactPopup';

// ENTWURF 23.12.2026 (Martin: „Die Seite … sieht scheiße aus, passt nicht mehr zu unserem neuen Kundenportal-Style … er
// versteht, was hier los ist und dass das ein bisschen leichter für ihn ist“). Fassung 3 nach Martins Rückmeldung zur
// Fassung mit drei Schritten („viel Inhalt … Da stand, Link ist abgelaufen und dann hast du nur 2 Optionen gehabt …
// deutlich klarer“): Portal-Kopfzeile, Überschrift, zwei kurze Sätze, EIN Knopf, darunter Martas Kasten. Der Ablauf bleibt:
// Knopf → /api/lead-regenerate-token → Mail mit neuem Link.
//
// Wann diese Seite kommt: fetchLeadByToken liefert nichts (unbekannter Token) oder onboard lehnt den abgelaufenen Token ab
// (14 Tage, getTokenExpiry). Ohne ?token=… in der Adresse kann kein neuer Link verschickt werden: dann nur Kontakt.

type RegenStatus =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'sent' }
  | { kind: 'error'; code: 'unknown_token' | 'lead_closed' | 'network' | 'unknown' };

const FOKUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-taupe';

function Rahmen({ children }: { children: ReactNode }) {
  // „Hilfe“ öffnet dasselbe Kontaktblatt wie im Portal (Anrufen, WhatsApp, Rückruf).
  const [hilfe, setHilfe] = useState(false);
  return (
    <div className="min-h-screen bg-gray-100 font-pm md:flex md:items-start md:justify-center md:py-10">
      <div className="min-h-screen md:min-h-0 bg-pm-paper w-full md:w-[390px] md:min-h-[844px] md:rounded-[48px] md:shadow-2xl md:overflow-hidden md:border-[8px] md:border-gray-800">
        <nav className="sticky top-0 z-40 bg-white" style={{ boxShadow: '0 1px 0 #E9E9EB, 0 2px 8px rgba(0,0,0,0.06)' }}>
          <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
            <img src="/LOGO-PRIMUNDUS.webp" alt="Primundus" className="h-6" />
            <button
              type="button"
              onClick={() => setHilfe(true)}
              className={`${FOKUS} relative flex items-center gap-1.5 bg-white hover:bg-[#F5F5F6] text-[#8B7355] border border-[#E9E9EB] rounded-full px-3 py-1.5 text-xs font-semibold transition-colors before:absolute before:-inset-y-2 before:inset-x-0 before:content-['']`}
            >
              <Phone className="w-3.5 h-3.5" /> Hilfe
            </button>
          </div>
        </nav>
        <main className="max-w-3xl mx-auto px-5 pt-6 pb-10">{children}</main>
      </div>
      {hilfe && <ContactPopup onClose={() => setHilfe(false)} />}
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

const KNOPF = `${FOKUS} mt-7 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[12px] bg-pm-coral px-3 text-[16px] font-bold text-white hover:bg-pm-coral-deep disabled:opacity-70`;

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
      setStatus({ kind: 'sent' });
      return;
    }
    try {
      const res = await fetch(`${KOSTENRECHNER_URL}/api/lead-regenerate-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, source: 'portal' }),
      });
      if (res.ok) {
        // Keine (maskierte) Adresse anzeigen: wer einen alten Link hat, soll keine Angaben über den Kunden sehen
        // (OpenAI-Prüfung 23.12.2026).
        setStatus({ kind: 'sent' });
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

  const fehler = status.kind === 'error';

  if (status.kind === 'sent') {
    return (
      <Rahmen>
        <Kopf
          titel="Ihr neuer Link ist unterwegs"
          text="Wir haben Ihnen eine E-Mail geschickt. Klicken Sie dort auf den neuen Link. Falls Sie die E-Mail nicht finden, schauen Sie bitte auch im Spam-Ordner nach."
        />
        {marta('Keine E-Mail bekommen?')}
      </Rahmen>
    );
  }

  return (
    <Rahmen>
      <Kopf
        titel="Ihr Link ist abgelaufen"
        text="Aus Sicherheitsgründen ist Ihr bisheriger Link nicht mehr gültig. Ihr Angebot und alle Ihre Angaben bleiben erhalten."
      />
      <button type="button" onClick={requestNewLink} disabled={status.kind === 'loading'} className={KNOPF} data-neuer-link>
        {status.kind === 'loading'
          ? (<><Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> Wird gesendet …</>)
          : fehler ? 'Noch einmal versuchen' : 'Neuen Link per E-Mail erhalten'}
      </button>
      <p className="mt-2.5 text-center text-[14px] leading-[1.45] text-pm-muted" role={fehler ? 'alert' : undefined}>
        {fehler ? 'Das hat gerade nicht geklappt. Bitte versuchen Sie es noch einmal.' : 'Wir senden ihn an die E-Mail-Adresse aus Ihrer Anfrage.'}
      </p>
      {marta('Lieber persönlich?')}
    </Rahmen>
  );
};
