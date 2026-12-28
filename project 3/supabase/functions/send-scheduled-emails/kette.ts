// Nachfass-Kette nach Mail 1 (Eingangsbestätigung). Pure Daten, separat wegen
// Testbarkeit. nachfass_3 hängt nicht hier, sondern an nachfass_2 (+48 h).
//
//   0h    Eingangsbestätigung
//   +4h   profil_nudge_1        („Ihre Pflegekräfte-Auswahl": Liste + „So finden Sie die richtige Pflegekraft")
//   +28h  profil_nudge_2        („Soll ich die Angaben zur Pflege für Sie eintragen?")
//   +48h  warum_primundus       („Unverbindlich, bis Sie einer Pflegekraft zusagen")
//   +72h  nachfass_2            (Nachfrage mit den drei Antwortknöpfen)
//   +120h nachfass_3            (Dank und Abschluss, ein Knopf „Anfrage wieder öffnen")
//
// Wortlaut seit Registry #198 (Martin 10.12.2026) wie im Portal und ohne Druck, siehe kundenMails.ts.
// Nach nachfass_3 kommt keine Erinnerung mehr. Die Anfrage bleibt im System offen: Der Status
// nicht_interessiert würde auch die Bewerbungs-Mails abschalten (detect-caregiver-events lässt
// solche Anfragen aus). Wer in der Nachfrage antwortet, bekommt die Abschluss-Mail nicht mehr:
// „später" und „nicht mehr relevant" stoppen alles Geplante, „Ja" und „Rückruf" stoppen nachfass_3
// (project 3/app/api/rueckmeldung/route.ts).
//
// reaktivierung_wechsel (+49 d, „Steht bei Ihnen ein Pflegekraft-Wechsel an?") ist
// gestoppt (Martin 15.11.2026, Registry #167): Der Portal-Link galt damals fest
// 14 Tage (project 3/lib/calculation.ts), an Tag 49 war er in 27 von 27 Fällen
// abgelaufen. Seit 23.12.2026 (Registry #215) verlängert er sich bei jedem Besuch
// und jeder Mail um bis zu 14 Tage, höchstens 90 Tage nach Ausgabe; die Zahl von
// damals gilt also nicht mehr. Ob sie mit frischem Link zurückkommt, entscheidet Martin.
//
// profil_nudge_3 (+7 d, „Können wir Sie bei etwas unterstützen?") ist
// gestrichen (Martin 14.09.2026, Registry #70): Sie kam zwei Tage nach der
// Abschiedsmail. Seit 14.08. bekamen 34 von 65 Kunden sie nach dem Abschied.

export const KETTE_NACH_MAIL1: ReadonlyArray<readonly [typ: string, minuten: number]> = [
  ["profil_nudge_1", 4 * 60],
  ["profil_nudge_2", 28 * 60],
  ["warum_primundus", 48 * 60],
  ["nachfass_2", 72 * 60],
];

/** Nicht mehr versendete Mail-Typen. Schon eingeplante Zeilen verfallen beim Versand. */
export const GESTRICHENE_MAILS: ReadonlySet<string> = new Set(["profil_nudge_3", "reaktivierung_wechsel"]);

/** Die drei Antwortknöpfe (seit Registry #198 in der Nachfrage nachfass_2, vorher in der
 *  Abschiedsmail) — Spiegel von project 3/lib/rueckmeldung.ts (Edge Fn kann nicht aus lib/
 *  importieren; ein Test prüft den Gleichlauf). */
export type RueckmeldungKnopf = "interesse" | "aktuell-nicht" | "nicht-relevant";

/** Beschriftung der drei Knöpfe (Vorschau v2, 26.09.2026: „die Knöpfe … nicht professionell").
 *  Wortgleich zu KNOEPFE in lib/rueckmeldung.ts — die Seite zitiert sie in der Team-Mail. */
export const RUECKMELDUNG_KNOEPFE: Record<RueckmeldungKnopf, string> = {
  "interesse": "Ja, ich habe noch Interesse",
  "aktuell-nicht": "Aktuell nicht, vielleicht später",
  "nicht-relevant": "Nicht mehr relevant",
};

/** Aus welcher Mail der Klick kommt: nf2 = Nachfrage (nachfass_2), nf3 = Abschluss (nachfass_3).
 *  Spiegel von MAIL_HERKUNFT in project 3/lib/rueckmeldung.ts. Links ohne Angabe stammen aus der
 *  Abschiedsmail vor Registry #198 und zählen dort als nachfass_3. */
export type RueckmeldungHerkunft = "nf2" | "nf3";

/** Ziel der Antwortknöpfe (Registry #72): /rueckmeldung im Kostenrechner. „Später" wählt dort
 *  einen Termin, „nicht relevant" nennt einen Grund, „Interesse" führt ins Portal oder fordert
 *  einen Rückruf an. Der Knopf „Anfrage wieder öffnen" der Abschluss-Mail nutzt „interesse" mit
 *  Herkunft nf3. */
export function rueckmeldungLink(siteUrl: string, token: string, knopf: RueckmeldungKnopf, herkunft?: RueckmeldungHerkunft): string {
  return `${siteUrl.replace(/\/$/, "")}/rueckmeldung?token=${encodeURIComponent(token)}&knopf=${knopf}${herkunft ? `&m=${herkunft}` : ""}`;
}

/** Kunden-Aktivität nach Beginn einer Pause: dann gilt die Pause als beendet und
 *  die Wiedervorlage entfällt (der Kunde hat sich schon selbst gemeldet).
 *  Bewusst OHNE portal_reopened — das Team öffnet das Portal per Token auch.
 *  Bewusst OHNE kunde_interesse_mail („Ja" in der Nachfrage, Registry #198): Das Signal kann vom
 *  blossen Verlassen der Rückmeldeseite stammen, und danach kommt keine Mail mehr von selbst.
 *  Die Wiedervorlage zum gewählten Termin bleibt deshalb als Netz stehen. */
export const AKTIVITAET_NACH_PAUSE = [
  "angebot_requested_duplicate",
  "patient_data_saved",
  "caregiver_invited",
  "application_accepted_internal",
  "rueckruf_erbeten_mail",
] as const;

/** Pause aktiv: Termin liegt in der Zukunft und der Kunde war seitdem nicht aktiv. */
export function pauseAktiv(bis: string | null | undefined, jetzt: Date, aktivSeitPause: boolean): boolean {
  if (aktivSeitPause || !bis) return false;
  const t = Date.parse(bis);
  return Number.isFinite(t) && t > jetzt.getTime();
}

/** Status, bei denen die Wiedervorlage noch Sinn ergibt (offene Anfrage). */
export const OFFENE_STATUS: ReadonlySet<string> = new Set(["angebot_requested", "info_requested", "manuell_pruefen"]);
