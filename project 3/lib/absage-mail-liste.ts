/*
  Absage-Mail in der Liste „Geplante & gesendete Mails“ im Admin (Registry #225).

  Die Zeile steht ab der Absage da, damit das Team sie abwählen kann. Sie geht spätestens nach 30 Minuten raus,
  bei einer neuen Bewerbung oder einem Interesse sofort und immer davor.
  Pure: kein Netz, keine Datenbank (Test: src/__tests__/absageMailListe.test.ts).
*/

/** `error_message` einer von Hand abgewählten Zeile; nur die lässt sich wieder anhaken. */
export const ABSAGE_ABGEWAEHLT = 'im Admin abgewählt';

export interface AbsageMailZeile {
  status: string;
  scheduled_for: string;
  error_message?: string | null;
  metadata?: Record<string, unknown> | null;
}

const MIN = 60_000;
/** Bis dahin lässt sich eine abgewählte Mail wieder anhaken (wie `absageFreigabe` in send-scheduled-emails/kundenMails.ts). */
const offenBis = (m: AbsageMailZeile['metadata']) =>
  Math.max(Date.parse(String(m?.abgesagt_am)) + 48 * 60 * MIN, Date.parse(`${m?.anreise}T23:00:00Z`));
const berlin = (ms: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', ...o }).format(ms);

/** Text hinter dem Namen und Stand des Häkchens; null = nichts mehr zu entscheiden, die Liste zeigt die Zeile wie jede andere. */
export function absageMailZeile(z: AbsageMailZeile, jetzt: Date): { text: string; an: boolean } | null {
  const jetztMs = jetzt.getTime();
  if (z.status === 'cancelled') {
    const offen = z.error_message === ABSAGE_ABGEWAEHLT && jetztMs < offenBis(z.metadata);
    return offen ? { text: 'wird nicht gesendet', an: false } : null;
  }
  if (z.status !== 'pending') return null;
  // Nach der Frist fehlt die Freigabe nur, solange kein Job offen oder der Grund der Absage unklar ist.
  if (z.metadata?.freigegeben !== true && jetztMs > Date.parse(String(z.metadata?.kunde_ab)) + 10 * MIN) {
    return { text: 'geht vor der nächsten Bewerbung raus', an: true };
  }
  const ziel = Date.parse(z.scheduled_for);
  const minuten = Math.ceil((ziel - jetztMs) / MIN);
  if (minuten <= 1) return { text: 'folgt in den nächsten Minuten', an: true };
  if (minuten <= 60) return { text: `folgt in spätestens ${minuten} Minuten`, an: true };
  return {
    text: `folgt spätestens am ${berlin(ziel, { day: '2-digit', month: '2-digit', year: 'numeric' })} um ${berlin(ziel, { hour: '2-digit', minute: '2-digit' })} Uhr`,
    an: true,
  };
}
