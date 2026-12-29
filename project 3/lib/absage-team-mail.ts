/*
  Team-Mail „Die gebuchte Pflegekraft kommt nicht“ (Registry #225).

  Geht sofort raus, wenn detect-caregiver-events eine Absage findet, und sagt, wann der Kunde
  seine Info-Mail bekommt. So hat das Team die Frist über Zeit, selbst anzurufen.

  Pure: kein Netz, keine Datenbank (Test: src/__tests__/absageTeamMail.test.ts).
*/

export interface AbsageTeamLead {
  anrede?: string | null;
  vorname?: string | null;
  nachname?: string | null;
  telefon?: string | null;
  email?: string | null;
}

export interface AbsageTeamInfo {
  pflegekraft: string | null;
  profilNr: number | null;
  hatAbgesagt: boolean;
  abgesagtAm: Date;
  /** YYYY-MM-DD */
  anreise: string | null;
  storniertVon: 'agentur' | 'sa_portal' | null;
  grundOffen: boolean;
  sucheOffen: boolean;
  /** Spätester Zeitpunkt der Kundenmail, Nachtruhe schon eingerechnet. */
  kundeAb: Date;
  /** Gesetzt ⇒ dieser Kunde bekommt keine Mail. */
  ohneMail: 'vermittler' | 'keine_email' | null;
  adminUrl: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const berlin = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', ...o }).format(d);
const tag = (d: Date) => berlin(d, { day: '2-digit', month: '2-digit', year: 'numeric' });
const uhr = (d: Date) => berlin(d, { hour: '2-digit', minute: '2-digit' });

/** Was der Kunde wann erfährt; was das Team dafür tun muss, steht zuerst. */
function kundenHinweis(a: AbsageTeamInfo, jetzt: Date): string[] {
  if (a.ohneMail) {
    const warum = a.ohneMail === 'vermittler' ? 'er kam über einen Vermittler' : 'es ist keine Adresse hinterlegt';
    return [`Der Kunde bekommt keine automatische E-Mail, denn ${warum}.`, 'Bitte geben Sie dem Kunden selbst Bescheid.'];
  }
  const inhalt = 'Die Pflegekraft kommt nicht, wir suchen bereits eine neue.';
  const wann = a.kundeAb.getTime() <= jetzt.getTime() ? 'in den nächsten Minuten'
    : tag(a.kundeAb) === tag(jetzt) ? `spätestens heute um ${uhr(a.kundeAb)} Uhr`
    : `spätestens am ${tag(a.kundeAb)} um ${uhr(a.kundeAb)} Uhr`;
  return [
    ...(a.sucheOffen ? [] : ['Bitte öffnen Sie den Job wieder. Solange er geschlossen ist, wartet die Absage-Mail an den Kunden.']),
    ...(a.grundOffen ? ['Der Grund der Absage ist noch offen. Bis er feststeht, wartet die Absage-Mail an den Kunden.'] : []),
    a.sucheOffen && !a.grundOffen
      ? `Der Kunde bekommt ${wann} automatisch die Absage-Mail: ${inhalt}`
      : `Danach bekommt der Kunde sie automatisch: ${inhalt}`,
    'Bewirbt sich vorher eine andere Pflegekraft oder zeigt sie Interesse, geht die Absage-Mail sofort raus, noch vor der Mail zur neuen Pflegekraft.',
    'Soll der Kunde die Absage-Mail nicht bekommen, nehmen Sie im Admin unter „Geplante & gesendete Mails“ das Häkchen bei „Senden“ weg.',
  ];
}

export function absageTeamMail(lead: AbsageTeamLead, a: AbsageTeamInfo, jetzt: Date): { subject: string; text: string; html: string } {
  const kraft = a.pflegekraft?.trim() || 'Pflegekraft';
  const kunde = [lead.anrede, lead.vorname, lead.nachname].map((x) => x?.trim()).filter(Boolean).join(' ') || lead.email?.trim() || 'Kunde ohne Namen';
  const was = a.hatAbgesagt ? 'hat abgesagt' : 'kommt nicht';
  const titel = a.pflegekraft?.trim() ? `Die gebuchte Pflegekraft ${kraft} ${was}.` : `Die gebuchte Pflegekraft ${was}.`;
  const zeilen = ([
    ['Kunde', kunde],
    ['Telefon', lead.telefon?.trim() || 'nicht hinterlegt'],
    ['E-Mail', lead.email?.trim() || 'nicht hinterlegt'],
    ['Pflegekraft', a.profilNr ? `${kraft} (Profil-Nr. ${a.profilNr})` : kraft],
    ['Geplante Anreise', a.anreise && /^\d{4}-\d{2}-\d{2}$/.test(a.anreise) ? a.anreise.split('-').reverse().join('.') : 'nicht bekannt'],
    ['Storniert', `${tag(a.abgesagtAm)}, ${uhr(a.abgesagtAm)} Uhr${a.storniertVon === 'agentur' ? ', von der Agentur der Pflegekraft' : a.storniertVon === 'sa_portal' ? ', im SA-Portal' : ''}`],
  ] as Array<[string, string]>);
  const hinweis = kundenHinweis(a, jetzt);
  const text = [titel, '', ...zeilen.map(([k, v]) => `${k}: ${v}`), '', ...hinweis, '', `Kunde im Admin öffnen: ${a.adminUrl}`].join('\n');
  const html = `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#333;">
<p style="font-size:18px;font-weight:bold;margin:0 0 14px;">${esc(titel)}</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${
    zeilen.map(([k, v]) => `<tr><td style="padding:3px 18px 3px 0;color:#666;vertical-align:top;">${esc(k)}</td><td style="padding:3px 0;">${esc(v)}</td></tr>`).join('')
  }</table>
<div style="background:#FFF8E7;border-left:4px solid #5C4A32;padding:12px 15px;margin:18px 0;">${
    hinweis.map((s, i) => `<p style="margin:${i ? '8px' : '0'} 0 0;">${esc(s)}</p>`).join('')
  }</div>
<p><a href="${esc(a.adminUrl)}" style="color:#0066CC;font-weight:bold;">Kunde im Admin öffnen</a></p>
</body></html>`;
  return { subject: `⚠️ Absage: ${kraft} kommt nicht zu ${kunde}`, text, html };
}
