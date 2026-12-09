/* Von einer Karte auf /live in den Rechner (Martin 09.12.2026: „wenn ich von einer
   Pflegekraft komme und dann sage, Angebot einholen“; danach: keine Mehrfachauswahl,
   im Rechner nur auf der ersten Frage, ohne weiteres Foto).

   Danach (Martin 09.12.): wer von einer Kraft kommt, sieht auf Frage 1 nicht Martas
   allgemeinen Kopf, sondern Foto und Namen dieser Kraft. Seit dem Abend des 09.12. auf allen Fragen
   („normaler Start, hast du Marta, ist das ein Start über die Live-Seite, ist das dann diese Pflegekraft“).

   Beide Seiten liegen auf kostenrechner.primundus.de, also reicht sessionStorage.
   Gespeichert werden Vorname, Alter und Foto-Link (das Alter nur für die Team-Mail: bei ca. 245 Kräften
   kommen Vornamen doppelt vor). Alles gilt 30 Minuten (so lange gilt
   auch der signierte Foto-Link); wer später wiederkommt, sieht den normalen Kopf. Eigene Datei ohne Abhängigkeiten, damit der Rechner
   nichts von der LIVE-Seite mitlädt. */

export const LIVE_KRAFT_KEY = 'pm_live_kraft';
export const LIVE_KRAFT_GUELTIG_MS = 30 * 60 * 1000;

/* Überschrift über den Fragen — gebaut wie die Karte („Betreuung mit {Vorname} kostet ab …“). Darunter steht Martas
   freigegebene Zeile MINI_ABLAUF. Bewusst KEIN „Ihr Angebot für {Vorname}“ / „Preis mit {Vorname}“: das Angebot
   rechnet sich aus den Antworten, und ob die Kraft im Portal erscheint, entscheidet der Abgleich (Textprüfung 09.12.). */
export const liveKraftTitel = (vorname: string) => `Betreuung mit ${vorname} anfragen`;

export type LiveKraft = { vorname: string; fotoUrl: string; alter?: number | null };

type Gespeichert = { at: number } & LiveKraft;

export function speichereLiveKraft(kraft: LiveKraft, jetzt = Date.now()): void {
  try {
    sessionStorage.setItem(LIVE_KRAFT_KEY, JSON.stringify({ at: jetzt, ...kraft } satisfies Gespeichert));
  } catch {
    // Privater Modus ohne Speicher: dann zeigt der Rechner den normalen Kopf.
  }
}

/** Prüft den gespeicherten Wert; alles Unlesbare oder Abgelaufene zählt als „keine Kraft“. */
export function pruefeLiveKraft(roh: string | null, jetzt = Date.now()): LiveKraft | null {
  if (!roh) return null;
  try {
    const g = JSON.parse(roh) as Partial<Gespeichert>;
    if (typeof g.at !== 'number' || jetzt - g.at > LIVE_KRAFT_GUELTIG_MS) return null;
    const v = typeof g.vorname === 'string' ? g.vorname.trim() : '';
    const f = typeof g.fotoUrl === 'string' ? g.fotoUrl : '';
    return v.length > 0 && v.length <= 40 && f.startsWith('https://') ? { vorname: v, fotoUrl: f, alter: liveKraftAlterSicher(g.alter) } : null;
  } catch {
    return null;
  }
}

export function leseLiveKraft(jetzt = Date.now()): LiveKraft | null {
  try {
    return pruefeLiveKraft(sessionStorage.getItem(LIVE_KRAFT_KEY), jetzt);
  } catch {
    return null;
  }
}

/* Vorname der angefragten Kraft für die Anfrage (Team-Mail, Ereignis `live_kraft`). Der Client schickt ihn,
   der Server entscheidet: nur Buchstaben (inkl. polnischer), Leerzeichen, Bindestrich, Apostroph, 1–40 Zeichen —
   so kann nichts anderes in die HTML-Mail gelangen. Martin 09.12.: Marta soll wissen, wen die Familie angefragt hat. */
const VORNAME_ERLAUBT = /^[A-Za-zÀ-ÖØ-öø-žḀ-ỿ][A-Za-zÀ-ÖØ-öø-žḀ-ỿ '\-]{0,39}$/;
export function liveKraftVornameSicher(roh: unknown): string | null {
  const v = typeof roh === 'string' ? roh.trim() : '';
  return VORNAME_ERLAUBT.test(v) ? v : null;
}

/** Alter der Kraft (ganze Zahl 18–99), sonst null — im Browser wie auf dem Server. */
export function liveKraftAlterSicher(roh: unknown): number | null {
  return typeof roh === 'number' && Number.isInteger(roh) && roh >= 18 && roh <= 99 ? roh : null;
}
