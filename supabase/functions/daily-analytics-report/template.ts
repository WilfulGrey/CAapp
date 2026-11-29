// HTML/Text-Template für den Daily-Analytics-Report.
// Stil: kompakte Tabelle mit "Gestern · 7-Tage-Ø · Top-Tag" Spalten,
// plus separate Conversion-Rate-Tabelle und Funnel-Liste, im gewohnten
// Primundus-Mail-Look (Logo-Header, Footer).
//
// Begründung 7-Tage-Ø statt Vorgestern (PR #168):
// Tag-zu-Tag-Vergleiche schwanken stark (Wochenend-Effekt, Kampagnen-
// Spitzen). Ø über 7 Tage gibt einen stabilen Vergleichspunkt, "Top-Tag"
// zeigt das aktuelle Plateau. Conversion-% als Tabelle, weil absolute
// Zahlen wenig aussagen wenn Traffic schwankt.

import { PORTAL_PREISE, UPLOAD_ALARM_STUNDEN } from "./queries.ts";
import type { BesucherKohorte, DailyStats, FacebookStand, LeadKohorte, PeriodStats } from "./queries.ts";

// Spiegelt MultiStepForm.getStepId() — 9 Schritte (Betreuungsbeginn /
// care_start_timing wurde aus dem Funnel entfernt, Kontaktformular ist
// jetzt Schritt 9 statt 10).
const TOTAL_STEPS = 9;
const STEP_NAMES: Record<number, string> = {
  1: "Anzahl Patienten",
  2: "Weitere Person im Haushalt",
  3: "Pflegegrad",
  4: "Mobilität",
  5: "Nachteinsätze",
  6: "Deutschkenntnisse",
  7: "Führerschein",
  8: "Geschlecht",
  9: "Kontaktformular",
};

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString("de-DE");
}

function fmtAvg(n: number): string {
  // Avg darf Nachkommastelle haben damit "1.3" nicht als "1" verschwindet.
  return n.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function fmtPct(p: number): string {
  return `${p.toFixed(1)}%`;
}

function pctRaw(numerator: number, denominator: number): string {
  if (!denominator) return "—";
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}

/** „20.10., 14:12 Uhr" in Berliner Zeit. */
function berlinZeitpunkt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const teile = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(d);
  const t = (typ: string) => teile.find((p) => p.type === typ)?.value ?? "";
  return `${t("day")}.${t("month")}., ${t("hour")}:${t("minute")} Uhr`;
}

/** Eine Zeile zum Google-Upload (Registry #129), für HTML und Text gleich. */
export function uploadZusammenfassung(u: {
  wartendeProfile: number; wartendeBuchungen: number; aeltesteStunden: number; letzterUpload: string | null; error?: string;
}): string {
  if (u.error) return `Google-Upload-Check nicht lesbar: ${u.error}`;
  const letzter = `Letzter Upload: ${u.letzterUpload ? berlinZeitpunkt(u.letzterUpload) : "noch nie"}.`;
  const teile = [
    u.wartendeProfile > 0 ? `${u.wartendeProfile} ${u.wartendeProfile === 1 ? "Profil" : "Profile"}` : "",
    u.wartendeBuchungen > 0 ? `${u.wartendeBuchungen} ${u.wartendeBuchungen === 1 ? "Buchung" : "Buchungen"}` : "",
  ].filter(Boolean);
  if (teile.length === 0) return `Google-Upload: nichts wartet. ${letzter}`;
  const anzahl = u.wartendeProfile + u.wartendeBuchungen;
  return `Google-Upload steht: ${teile.join(" und ")} ${anzahl === 1 ? "wartet" : "warten"} länger als ${UPLOAD_ALARM_STUNDEN} Stunden, `
    + `die älteste seit ${u.aeltesteStunden} Stunden. ${letzter}`;
}

export function buildReportEmail(opts: {
  yesterday: DailyStats;
  period: PeriodStats;     // 7-Tage-Aggregat (avg + top + conv-rates)
  yesterdayLabel: string;
  periodLabel: string;     // z.B. "letzte 7 Tage"
  totalLeads: number;
  bookedCustomers: number;   // distinct lead_ids mit ≥1 Buchung (lifetime)
  totalBookings: number;     // Buchungs-Vorgänge insgesamt (lifetime)
  siteUrl: string;
  mailHealth?: { failed24h: number; overduePending: number; samples: Array<{ type: string; error: string }> };
  /** Registry #82 — unterschrieben, aber Mamamia zeigt die Buchung nicht.
   *  Steht IMMER als Zeile im Report (auch bei 0), damit "kein Block" Gesundheit
   *  heisst und nicht "Abfrage kaputt". */
  buchungHealth?: { offen: number; rows: Array<{ lead: string; leadId: string; applicationId: number; ageHours: number; grund?: string }>; error?: string };
  /** Registry #129 — Profile/Buchungen, die zu lange auf den Google-Upload warten.
   *  Steht wie der Buchungs-Check IMMER als Zeile im Report. */
  uploadHealth?: { wartendeProfile: number; wartendeBuchungen: number; aeltesteStunden: number; letzterUpload: string | null; error?: string };
  prevPeriod?: PeriodStats;   // die 7 Tage VOR der Vergleichsperiode (Trend)
  agentNotes?: { notes: Array<{ source: string; note: string }>; error?: string };
  /** Google-Ads-Kosten (SEA, 16.08.) — null/undefined = Block entfällt (fail-soft). */
  adsSpend?: { yesterday: number; period: number; periodDays: number } | null;
  /** Leads je Anlage-Tag inkl. „hat später ein Profil gefüllt" — für das
   *  gestapelte Balkendiagramm. Fehlt sie, entfällt das Diagramm. */
  leadKohorten?: LeadKohorte[];
  /** Besucher je Tag inkl. Ads-Anteil — erstes Diagramm. Fehlt sie,
   *  entfällt das Diagramm (fail-soft wie die Lead-Kohorten). */
  besucherKohorten?: BesucherKohorte[];
  /** Registry #175 — Facebook & Instagram (Leads über FB/IG + Formular-Kontakte aus der Anzeige).
   *  Fehlt er, entfällt der Abschnitt; mit `error` steht eine sichtbare Fehlerzeile. */
  facebook?: FacebookStand | null;
}): { subject: string; html: string; text: string } {
  const { yesterday, period, yesterdayLabel, periodLabel, totalLeads, bookedCustomers, totalBookings, siteUrl, mailHealth, buchungHealth, uploadHealth, prevPeriod, agentNotes, adsSpend } = opts;
  const leadKohorten = opts.leadKohorten ?? [];
  const besucherKohorten = opts.besucherKohorten ?? [];

  // Ads-Kosten je Stufe (auf Martins Wunsch 16.08.: Spend, €/Lead,
  // €/Patientenprofil — bewusst OHNE Kunden-Stufe). Blended: Spend ÷ ALLE
  // Leads (auch organische) — Kanal-genau wird es erst mit gclid-Historie.
  const euro = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;
  const perPiece = (spend: number, count: number) => (count > 0 ? euro(spend / count) : "—");

  const mailAlarm = mailHealth && (mailHealth.failed24h > 0 || mailHealth.overduePending > 0);
  const buchungAlarm = !!buchungHealth && (buchungHealth.offen > 0 || !!buchungHealth.error);
  const uploadWartend = uploadHealth ? uploadHealth.wartendeProfile + uploadHealth.wartendeBuchungen : 0;
  const uploadAlarm = !!uploadHealth && (uploadWartend > 0 || !!uploadHealth.error);

  // Tagesfazit (Martin, 15.08.): die Mail beantwortet selbst, ob es ein
  // guter Tag war und wohin der Trend zeigt — Klartext oben statt nur
  // Tabellen. Maßstab: echte Leads gestern vs. 7-Tage-Schnitt; Trend:
  // 7-Tage-Schnitt vs. die 7 Tage davor.
  const leadsY = yesterday.wizardCompleted;
  /* Aufteilung (Martin, 05.09.2026): eingekaufte Portal-Leads sind fremder
     Zulauf. Fuer die eigene Leistung und fuer die Kosten je Lead zaehlen nur
     die eigenen. `?? 0` fuer Berichte aus der Zeit vor dem Feld. */
  const eigeneY = yesterday.leadsEigene ?? leadsY;
  const eingekauftY = yesterday.leadsEingekauft ?? 0;
  const profileEigeneY = yesterday.profileEigene ?? yesterday.patientDataSaved;
  const profileEingekauftY = yesterday.profileEingekauft ?? 0;
  const einkaufY = yesterday.kostenEingekauft ?? 0;
  const gesamtKostenY = (adsSpend?.yesterday ?? 0) + einkaufY;
  const leadsAvg = period.wizardCompleted.avg;
  const verdict = leadsY >= Math.max(leadsAvg * 1.25, leadsAvg + 1)
    ? { emoji: "✅", wort: "Guter Tag" }
    : leadsY <= leadsAvg * 0.6
      ? { emoji: "🔻", wort: "Schwacher Tag" }
      : { emoji: "➖", wort: "Normaler Tag" };
  const prevAvg = prevPeriod?.wizardCompleted.avg ?? 0;
  const trendPct = prevAvg > 0 ? ((leadsAvg - prevAvg) / prevAvg) * 100 : 0;
  const trend = prevAvg <= 0
    ? { pfeil: "→", text: "kein Vorwochen-Vergleich" }
    : trendPct > 10
      ? { pfeil: "↗", text: `+${trendPct.toFixed(0)} % vs. Vorwoche (Ø ${leadsAvg.toFixed(1)} nach ${prevAvg.toFixed(1)} Leads/Tag)` }
      : trendPct < -10
        ? { pfeil: "↘", text: `${trendPct.toFixed(0)} % vs. Vorwoche (Ø ${leadsAvg.toFixed(1)} nach ${prevAvg.toFixed(1)} Leads/Tag)` }
        : { pfeil: "→", text: `stabil (Ø ${leadsAvg.toFixed(1)} vs. ${prevAvg.toFixed(1)} Leads/Tag Vorwoche)` };
  const profilQuoteY = leadsY > 0 ? (yesterday.patientDataSaved / leadsY) * 100 : 0;
  const fazitPunkte: string[] = [
    `${leadsY >= leadsAvg ? "✅" : "⚠️"} ${leadsY} neue Leads (7-T-Ø ${leadsAvg.toFixed(1)})`
      + `${(yesterday.leadsEingekauft ?? 0) > 0 ? ` — davon ${yesterday.leadsEigene ?? 0} eigene, ${yesterday.leadsEingekauft} eingekauft` : ""}`,
    `${yesterday.patientDataSaved > 0 ? "✅" : "⚠️"} ${yesterday.patientDataSaved} Patientenprofil(e) ausgefüllt${leadsY > 0 ? ` — ${profilQuoteY.toFixed(0)} % der neuen Leads (Ø ${period.convProfilLead.toFixed(0)} %)` : ""}`,
    `${yesterday.visitors >= period.visitors.avg ? "✅" : "⚠️"} ${yesterday.visitors} Besucher (Ø ${period.visitors.avg.toFixed(0)})`,
  ];
  const fazitHtml = `
        <div style="margin:0 0 18px;padding:14px 16px;background:${verdict.wort === "Guter Tag" ? "#F0FAF4" : verdict.wort === "Schwacher Tag" ? "#FEF5F2" : "#FAF7F0"};border:1px solid #e8ddd0;border-radius:10px;">
          <p style="margin:0 0 6px;font-size:15px;font-weight:700;color:#2D1F0F;">${verdict.emoji} ${verdict.wort} · Trend ${trend.pfeil} <span style="font-weight:400;color:#5C4A32;font-size:13px;">${trend.text}</span></p>
          ${fazitPunkte.map((pt) => `<p style="margin:2px 0;font-size:13px;color:#444;">${pt}</p>`).join("")}
        </div>`;
  const notesHtml = (() => {
    const n = agentNotes?.notes ?? [];
    const inner = n.length > 0
      ? n.map((x) => `<p style="margin:3px 0;font-size:13px;color:#444;line-height:1.6;"><strong style="color:#5C4A32;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;">${x.source}</strong> &middot; ${x.note}</p>`).join("")
      : `<p style="margin:0;font-size:13px;color:#9a8a73;">Keine Notizen der Agenten für diesen Tag.</p>`;
    const errLine = agentNotes?.error ? `<p style="margin:6px 0 0;font-size:11px;color:#b91c1c;">Notizen nicht lesbar: ${agentNotes.error}</p>` : "";
    return `
        <div style="margin-top:16px;padding:14px 16px;background:#fff;border:1px solid #e8ddd0;border-radius:10px;">
          <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#3D2B1F;">🧭 Notizen der Agenten (SEO / SEA)</p>
          ${inner}${errLine}
        </div>`;
  })();

  const subject = `${mailAlarm || buchungAlarm || uploadAlarm ? '🚨 ' : ''}📊 Primundus Daily — ${yesterdayLabel} · ${yesterday.wizardCompleted} neue Leads · ${verdict.wort} ${trend.pfeil}`;

  // Mail-Ausfall-Alarm ganz oben — der stille Reminder-Blackout (25.05.–25.06.,
  // 207 Fehlschläge) darf sich nicht wiederholen.
  const mailAlarmHtml = mailAlarm
    ? `<div style="background:#fef2f2;border:2px solid #fca5a5;border-radius:10px;padding:14px 16px;margin:0 0 16px;">
        <p style="margin:0 0 6px;font-size:15px;font-weight:bold;color:#b91c1c;">🚨 Mail-System: ${mailHealth!.failed24h} fehlgeschlagen (24h) · ${mailHealth!.overduePending} überfällig</p>
        ${mailHealth!.samples.map((s) => `<p style=\"margin:2px 0;font-size:12px;color:#b91c1c;\">· ${s.type}: ${s.error}</p>`).join('')}
       </div>`
    : '';

  // Buchungs-Check (Registry #82): unterschrieben, aber Mamamia zeigt die
  // Confirmation nicht am Job. Der Cron-Alarm feuert nur EINMAL je Zeile —
  // hier bleibt der Befund stehen, bis er weg ist.
  const buchungHtml = !buchungHealth
    ? ''
    : buchungHealth.error
      ? `<div style="background:#fef2f2;border:2px solid #fca5a5;border-radius:10px;padding:14px 16px;margin:0 0 16px;">
        <p style="margin:0;font-size:15px;font-weight:bold;color:#b91c1c;">🚨 Buchungs-Check nicht lesbar: ${buchungHealth.error}</p>
       </div>`
      : buchungHealth.offen > 0
        ? `<div style="background:#fef2f2;border:2px solid #fca5a5;border-radius:10px;padding:14px 16px;margin:0 0 16px;">
        <p style="margin:0 0 6px;font-size:15px;font-weight:bold;color:#b91c1c;">🚨 Buchung nicht in Mamamia sichtbar: ${buchungHealth.offen} offen</p>
        ${buchungHealth.rows.map((r) => `<p style=\"margin:2px 0;font-size:12px;color:#b91c1c;\">· ${r.lead} — Bewerbung ${r.applicationId}, seit ${r.ageHours} h${r.grund ? ` (${r.grund})` : ''}</p>`).join('')}
       </div>`
        : `<p style="margin:0 0 12px;font-size:12px;color:#9a8a73;">Buchungs-Check: 0 offen.</p>`;

  // Google-Upload-Check (Registry #129): Profile und Buchungen mit Klick-ID, die
  // länger als UPLOAD_ALARM_STUNDEN auf den Upload warten. Bei 0 steht trotzdem eine Zeile da.
  const uploadZeile = uploadHealth ? uploadZusammenfassung(uploadHealth) : '';
  const uploadHtml = !uploadHealth
    ? ''
    : uploadAlarm
      ? `<div style="background:#fef2f2;border:2px solid #fca5a5;border-radius:10px;padding:14px 16px;margin:0 0 16px;">
        <p style="margin:0 0 6px;font-size:15px;font-weight:bold;color:#b91c1c;">🚨 ${uploadZeile}</p>
        ${uploadHealth.error ? '' : `<p style="margin:2px 0;font-size:12px;color:#b91c1c;">Prüfen: Cron-Job „upload-offline-conversions“ (läuft er nur als Probelauf?), die Funktion und den Google-Zugang.</p>`}
       </div>`
      : `<p style="margin:0 0 12px;font-size:12px;color:#9a8a73;">${uploadZeile}</p>`;

  // Absolutwerte-Tabelle: Gestern · 7-T-Ø · Top (Datum)
  /* Hier standen eine Kennzahlen-Tabelle (rows/rowsHtml) und darueber adsRows.
     Beide wurden NIE in die Mail eingebaut — die Darstellung laeuft ueber
     Kacheln und Diagramme. Entfernt am 05.09.2026, nachdem eine Ergaenzung dort
     spurlos verschwand: toter Code, der aussieht wie lebender, kostet genau
     einmal eine Fehlersuche. Die Aufteilung eigen/eingekauft steht jetzt in der
     Leads-Kachel, in der Ads-Kachel und im Tagesfazit. */

  // Conversion-Raten-Tabelle: Gestern (Tages-Rate) vs 7-T-Ø (Periode-Rate)
  const convRows: Array<{ label: string; today: string; avg: number }> = [
    { label: "Lead-Conv  (Wizard abgeschl. / Besucher)",         today: pctRaw(yesterday.wizardCompleted, yesterday.visitors),               avg: period.convLeadVisitor },
    { label: "Profil-Conv  (Profil / Lead)",                     today: pctRaw(yesterday.patientDataSaved, yesterday.wizardCompleted),       avg: period.convProfilLead },
    { label: "Invite-Conv  (Eingeladen / Profil)",               today: pctRaw(yesterday.caregiverInvited, yesterday.patientDataSaved),      avg: period.convInviteProfil },
    { label: "Bewerbungs-Conv  (Bewerbung / Eingeladen)",        today: pctRaw(yesterday.applicationReceived, yesterday.caregiverInvited),   avg: period.convAppInvite },
    { label: "Buchungs-Conv  (Buchung / Bewerbung)",             today: pctRaw(yesterday.bookings, yesterday.applicationReceived),           avg: period.convBookingApp },
  ];

  const convRowsHtml = convRows.map((r, i) => {
    const isLast = i === convRows.length - 1;
    const border = isLast ? "" : "border-bottom:1px solid #f0ebe4;";
    return `<tr>
      <td style="padding:10px 12px;${border}color:#3D3D3D;font-size:13px;width:62%;">${r.label}</td>
      <td style="padding:10px 12px;${border}color:#3D3D3D;font-size:14px;font-weight:700;text-align:right;width:18%;">${r.today}</td>
      <td style="padding:10px 12px;${border}color:#666;font-size:13px;text-align:right;width:20%;">${fmtPct(r.avg)}</td>
    </tr>`;
  }).join("");

  // Funnel: Anzahl Sessions, die jeden Step gesehen haben + Drop %. Beim
  // letzten Step (Kontaktformular = TOTAL_STEPS) berechnen wir den Drop
  // gegen die ECHTEN Leads in der DB (wizardCompleted), nicht gegen einen
  // nicht existierenden Step+1 — das ist genau der Übergang, der vorher
  // unsichtbar war ("15 Kontaktformular-Views → 2 echte Leads" sah aus
  // wie ein Bug, ist aber der entscheidende letzte Drop im Funnel).
  /* CTA-Herkunft: welcher Knopf den Wizard geöffnet hat.

     Die Kennung steckt seit dem 18.08. in wizard_opened.source — aufgezeichnet,
     aber nie gezeigt. Sieben CTAs liegen auf der Rechner-Seite, drei Einstiege
     kommen vom Apex (?start=1&src=apex-*). Getrennt ausgewiesen, weil sich
     sonst Website-Verkehr und Direkteinstieg in einer Zahl vermischen.

     Klartext statt Schlüssel: „voraussetzungen" sagt im Report wenig. */
  const CTA_NAMEN: Record<string, string> = {
    hero_cta: "Hero-Button (oben)",
    ablauf: "Abschnitt „So läuft es“",
    voraussetzungen: "Abschnitt „Voraussetzungen“",
    leistungen: "Abschnitt „Leistungen“",
    vergleich: "Abschnitt „Vergleich“",
    final_cta: "Abschluss-CTA (unten)",
    hilfe_dialog: "Hilfe-Dialog",
    "apex-startseite": "primundus.de — Startseite",
    "apex-components": "primundus.de — Bausteine",
    "apex-usp": "primundus.de — USP-Block",
    extern: "Direkteinstieg (ohne Kennung)",
    unbekannt: "ohne Kennung",
  };
  const ctaEintraege = Object.entries(yesterday.wizardOpenedBySource ?? {})
    .sort((a, b) => b[1] - a[1]);
  const ctaGesamt = ctaEintraege.reduce((s, [, n]) => s + n, 0);
  const vomApex = ctaEintraege
    .filter(([q]) => q.startsWith("apex-"))
    .reduce((s, [, n]) => s + n, 0);
  const ctaHtml = ctaEintraege.map(([quelle, anzahl], idx) => `
    <tr style="background:${idx % 2 ? "#fdfbf7" : "#fff"};">
      <td style="padding:7px 12px;font-size:12px;color:#3D2B1F;border-bottom:1px solid #f0e8dc;">
        ${CTA_NAMEN[quelle] ?? quelle}
      </td>
      <td align="right" style="padding:7px 12px;font-size:12px;font-weight:700;color:#3D2B1F;border-bottom:1px solid #f0e8dc;">
        ${anzahl}
      </td>
      <td align="right" style="padding:7px 12px;font-size:11px;color:#9a8a73;border-bottom:1px solid #f0e8dc;">
        ${ctaGesamt ? Math.round((anzahl / ctaGesamt) * 100) : 0}&thinsp;%
      </td>
    </tr>`).join("");

  /* Woher kam der Lead: über das Formular des Kostenrechners oder über den
     Chat-Knopf? Beide sitzen auf DERSELBEN Seite — verglichen wird also der
     Weg zum Angebot, nicht die Seite (Martin, 01.09.). Deshalb absolute
     Zahlen und Anteile statt einer Quote je Besucher: der Nenner wäre für
     beide Wege derselbe und würde nur Genauigkeit vortäuschen.

     Die frühere Dreiteilung (A Startseite · B Formular+Float · C Voll-Chat)
     ist raus — den Voll-Chat auf /sofortangebot gibt es nicht mehr, seine
     Kampagne ist seit dem 28.08. pausiert. Mit ihr fielen die nie
     ausgegebenen Blöcke QUELL_NAMEN/quellHtml/variantenHtml weg; sie wurden
     seit dem Umbau auf Diagramme (PR #585) berechnet und verworfen.

     Leads von vor dem 27.08.2026 tragen alle 'rechner' — die Quelle wurde
     bis dahin hart gesetzt. Ältere Zeiträume zeigen den Chat daher als 0,
     auch wenn es dort Gespräche gab. */
  const istChatQuelle = (quelle: string) =>
    quelle.startsWith("chat:") || quelle === "pria-chat";
  const einstiegSumme = (quellen: Record<string, number>) => {
    let chat = 0, formular = 0;
    for (const [quelle, anzahl] of Object.entries(quellen)) {
      if (istChatQuelle(quelle)) chat += anzahl;
      else formular += anzahl;
    }
    return { chat, formular, gesamt: chat + formular };
  };
  const einstiegGestern = einstiegSumme(yesterday.leadsBySource ?? {});
  const einstiegPeriode = einstiegSumme(period.leadsBySource ?? {});
  const EINSTIEGE = [
    { name: "Kostenrechner (Formular)", wert: einstiegPeriode.formular, gestern: einstiegGestern.formular },
    { name: "Pria (Chat-Knopf)", wert: einstiegPeriode.chat, gestern: einstiegGestern.chat },
  ];

  const funnelHtml = Array.from({ length: TOTAL_STEPS }, (_, i) => i + 1).map((step) => {
    const viewed = yesterday.funnelStepViewed[step] ?? 0;
    const isLastStep = step === TOTAL_STEPS;
    const next = isLastStep
      ? yesterday.wizardCompletedIncludingTests
      : (yesterday.funnelStepViewed[step + 1] ?? 0);
    const dropTo = Math.max(0, viewed - next);
    const dropPct = viewed > 0 ? ((dropTo / viewed) * 100).toFixed(0) : null;
    const dropCell = viewed > 0
      ? `<span style="color:${dropPct && parseFloat(dropPct) >= 50 ? "#B71C1C" : "#9CA3AF"};font-size:12px;">drop ${dropPct}% (${dropTo})</span>`
      : `<span style="color:#9CA3AF;font-size:12px;">—</span>`;
    return `<tr>
      <td style="padding:6px 12px;color:#888;font-size:12px;width:8%;">${step}.</td>
      <td style="padding:6px 12px;color:#3D3D3D;font-size:12px;width:42%;">${STEP_NAMES[step]}</td>
      <td style="padding:6px 12px;color:#3D3D3D;font-size:12px;font-weight:700;text-align:right;width:25%;">${viewed}</td>
      <td style="padding:6px 12px;text-align:right;width:25%;">${dropCell}</td>
    </tr>`;
  }).join("");

  // Brückenzeile NACH Step 9: Lead tatsächlich in der DB gelandet. Vorher
  // endete der Funnel bei "Kontaktformular: 15 — drop —" und die Übersicht
  // oben zeigte "Wizard abgeschlossen: 2" — kein sichtbarer Bezug.
  // Wir rendern hier 2 Zeilen damit der Test-Split offen liegt:
  //   • alle Leads gestern (inkl. Tests)
  //   • davon echte (= wizardCompleted, fließt in alle Conv-Raten)
  const testLeadsHidden = Math.max(
    0,
    yesterday.wizardCompletedIncludingTests - yesterday.wizardCompleted,
  );
  const completionBridgeHtml = `
    <tr style="background:#fafafa;">
      <td style="padding:6px 12px;color:#888;font-size:12px;width:8%;border-top:1px solid #f0ebe4;">→</td>
      <td style="padding:6px 12px;color:#3D3D3D;font-size:12px;width:42%;border-top:1px solid #f0ebe4;">Lead in DB gespeichert (alle, inkl. Tests)</td>
      <td style="padding:6px 12px;color:#3D3D3D;font-size:12px;font-weight:700;text-align:right;width:25%;border-top:1px solid #f0ebe4;">${yesterday.wizardCompletedIncludingTests}</td>
      <td style="padding:6px 12px;text-align:right;width:25%;border-top:1px solid #f0ebe4;"><span style="color:#9CA3AF;font-size:12px;">—</span></td>
    </tr>
    <tr style="background:#fafafa;">
      <td style="padding:6px 12px;color:#888;font-size:12px;width:8%;">→</td>
      <td style="padding:6px 12px;color:#3D3D3D;font-size:12px;width:42%;"><strong style="color:#2D6A4F;">Echte Leads (ohne Tests)</strong>${testLeadsHidden > 0 ? ` <span style="color:#9CA3AF;">· ${testLeadsHidden} Test ausgefiltert</span>` : ""}</td>
      <td style="padding:6px 12px;color:#2D6A4F;font-size:12px;font-weight:700;text-align:right;width:25%;">${yesterday.wizardCompleted}</td>
      <td style="padding:6px 12px;text-align:right;width:25%;"><span style="color:#9CA3AF;font-size:12px;">—</span></td>
    </tr>`;

  // Geräte + Quellen
  const devTotal = yesterday.deviceMobile + yesterday.deviceDesktop + yesterday.deviceTablet || 1;
  const srcTotal = yesterday.sourceDirect + yesterday.sourceReferral || 1;

  /* ═══════════════════════════════════════════════════════════════════
     Diagramm-Mail (28.08.2026). Martins Ansage: „lieber mehr charts …
     die tabellen können erstmal raus." Der frühere Trichter „Besuch →
     Profil" ist bewusst NICHT zurückgekommen: seit dem Chat mischt er
     zwei Wege — Chat-Besucher durchlaufen keine Wizard-Schritte, die
     Stufe „Wizard gestartet" wäre für sie systematisch leer.

     E-MAIL-REGELN, die alles bestimmen: kein JavaScript, kein SVG, keine
     Web-Fonts, kein Flex/Grid — Outlook rendert mit der Word-Engine,
     Gmail entfernt <style>-Blöcke. Deshalb verschachtelte Tabellen,
     Inline-Styles und Balken als eingefärbte Zellen mit Pixel-Höhe. */
  const FARBE = {
    grund: "#FAF7F0", karte: "#FFFFFF", rand: "#E8DDD0",
    tinte: "#2D1F0F", text: "#5C4A32", leise: "#9A8A73",
    balken: "#8A6D3F", balkenLeise: "#D9CBB4",
    gut: "#2F7D5B", warn: "#B45309", schlecht: "#B91C1C",
  };
  const zahl = (n: number, k = 0) => n.toFixed(k).replace(".", ",");

  const kachel = (wert: string, titel: string, fuss: string, farbe: string) => `
    <td width="33%" valign="top" style="padding:0 4px;">
      <table width="100%" cellpadding="0" cellspacing="0" role="presentation"
             style="background:${FARBE.karte};border:1px solid ${FARBE.rand};border-radius:10px;">
        <tr><td style="padding:14px 14px 12px;">
          <p style="margin:0;font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:${FARBE.leise};font-weight:600;">${titel}</p>
          <p style="margin:6px 0 0;font-size:30px;line-height:1.1;font-weight:700;color:${farbe};">${wert}</p>
          <p style="margin:5px 0 0;font-size:12px;color:${FARBE.text};">${fuss}</p>
        </td></tr>
      </table>
    </td>`;

  const pfeilVgl = (ist: number, soll: number) =>
    soll <= 0 ? "" : ist >= soll * 1.1 ? ` <span style="color:${FARBE.gut};">▲</span>`
      : ist <= soll * 0.9 ? ` <span style="color:${FARBE.schlecht};">▼</span>`
        : ` <span style="color:${FARBE.leise};">▬</span>`;

  const kostenProProfilY = adsSpend && yesterday.patientDataSaved > 0
    ? adsSpend.yesterday / yesterday.patientDataSaved : null;
  const kostenProProfilP = adsSpend && period.sums.patientDataSaved > 0
    ? adsSpend.period / period.sums.patientDataSaved : null;
  /* 20 € je Patientenprofil ist Martins Zielgröße, 35 € die Schmerzgrenze. */
  const kostenFarbe = kostenProProfilY === null ? FARBE.leise
    : kostenProProfilY <= 20 ? FARBE.gut : kostenProProfilY <= 35 ? FARBE.warn : FARBE.schlecht;

  const kachelnHtml = `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 16px;">
      <tr>
        ${kachel(String(leadsY), "Leads gestern",
          eingekauftY > 0
            ? `${eigeneY} eigene · ${eingekauftY} eingekauft`
            : `Ø ${zahl(leadsAvg, 1)} in 7 Tagen${pfeilVgl(leadsY, leadsAvg)}`,
          leadsY >= leadsAvg ? FARBE.gut : FARBE.schlecht)}
        ${/* Gesamtkosten ueber beide Bereiche. „Je Profil" steht bewusst NICHT mehr
              hier, sondern je Gruppe: die alte Kachel teilte die WERBEkosten durch
              ALLE Profile (auch die aus eingekauften Leads) und war damit zu guenstig
              (Martin, 05.09.2026: „warum habe ich dort 25,47 und 38,20 euro je
              profil"). */
          kachel(euro(gesamtKostenY), "Kosten gestern",
            leadsY > 0 ? `${perPiece(gesamtKostenY, leadsY)} je Lead über alles` : "keine Leads",
            FARBE.tinte)}
        ${/* Statt des Tagesschnitts die KOSTEN je Profil (Martin, 06.09.2026: „es
              fehlt hier noch die kosten je Profil … mach das im 3. kasten einfach
              statt der 1,7"). Ueber alles gerechnet — die Aufteilung nach Bereich
              steht in den Gruppen darunter. */
          kachel(String(yesterday.patientDataSaved), "Profile gestern",
            yesterday.patientDataSaved > 0
              ? `${perPiece(gesamtKostenY, yesterday.patientDataSaved)} je Profil über alles`
              : "kein Profil",
            yesterday.patientDataSaved >= period.patientDataSaved.avg ? FARBE.gut : FARBE.schlecht)}
      </tr>
    </table>`;

  const diagrammKarte = (titel: string, legende: string, inhalt: string, fuss: string) => `
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation"
           style="background:${FARBE.karte};border:1px solid ${FARBE.rand};border-radius:12px;margin:0 0 16px;">
      <tr><td style="padding:16px 16px 12px;">
        <p style="margin:0 0 2px;font-size:14px;font-weight:700;color:${FARBE.tinte};">${titel}</p>
        <p style="margin:0 0 14px;font-size:11px;color:${FARBE.leise};line-height:1.5;">${legende}</p>
        ${inhalt}
        ${fuss ? `<p style="margin:10px 0 0;font-size:11px;color:${FARBE.leise};line-height:1.5;">${fuss}</p>` : ""}
      </td></tr>
    </table>`;

  const liegenderBalken = (name: string, breite: number, wert: string) => `
      <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 9px;">
        <tr>
          <td width="42%" style="font-size:12px;color:${FARBE.text};padding-right:10px;">${name}</td>
          <td width="40%">
            <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${FARBE.grund};border-radius:4px;">
              <tr><td width="${Math.max(2, breite)}%" style="background:${FARBE.balken};height:13px;border-radius:4px;font-size:0;line-height:0;">&nbsp;</td><td>&nbsp;</td></tr>
            </table>
          </td>
          <td width="18%" align="right" style="font-size:12px;font-weight:700;color:${FARBE.tinte};padding-left:10px;">${wert}</td>
        </tr>
      </table>`;

  /* ── Diagramm 0: Besucher je Tag, davon über Anzeigen ───────────────
     Gleiche Bauart wie das Lead-Diagramm darunter: der Balken IST die
     Besucherzahl, der ausgefüllte Teil wächst von UNTEN. So liest man beide
     Diagramme mit derselben Bewegung.

     Quelle ist analytics_sessions und damit vollständig — anders als alles,
     was aus analytics_events kommt (das zählt nur einwilligende Besucher). */
  const besMax = Math.max(1, ...besucherKohorten.map((k) => k.besucher));
  const besGes = besucherKohorten.reduce((s, k) => s + k.besucher, 0);
  const besAds = besucherKohorten.reduce((s, k) => s + k.ausAds, 0);
  const chartBesucher = besucherKohorten.length === 0 ? "" : diagrammKarte(
    "Besucher je Tag",
    `<span style="display:inline-block;width:9px;height:9px;background:${FARBE.balken};border-radius:2px;"></span> über Anzeigen (unten)` +
    `&nbsp;&nbsp;<span style="display:inline-block;width:9px;height:9px;background:${FARBE.balkenLeise};border-radius:2px;"></span> übrige`,
    `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
      besucherKohorten.map((k, i) => {
        const hGes = k.besucher > 0 ? Math.max(3, Math.round((k.besucher / besMax) * 84)) : 2;
        const hAds = k.besucher > 0 ? Math.round((k.ausAds / k.besucher) * hGes) : 0;
        const hRest = Math.max(0, hGes - hAds);
        const letzter = i === besucherKohorten.length - 1;
        return `
      <td align="center" valign="bottom" style="padding:0 2px;">
        <p style="margin:0 0 3px;font-size:10px;line-height:1.2;color:${letzter ? FARBE.tinte : FARBE.leise};font-weight:${letzter ? "700" : "400"};">${k.besucher || ""}</p>
        ${hRest > 0 ? `<div style="height:${hRest}px;background:${FARBE.balkenLeise};border-radius:${hAds > 0 ? "3px 3px 0 0" : "3px"};font-size:0;line-height:0;">&nbsp;</div>` : ""}
        ${hAds > 0 ? `<div style="height:${hAds}px;background:${FARBE.balken};border-radius:${hRest > 0 ? "0 0 3px 3px" : "3px"};font-size:0;line-height:0;">&nbsp;</div>` : ""}
        <p style="margin:4px 0 0;font-size:9px;line-height:1.2;color:${FARBE.leise};">${k.label.slice(0, 5)}</p>
      </td>`;
      }).join("")
    }</tr></table>`,
    `${besAds} von ${besGes} Besuchern kamen über Anzeigen — ${besGes > 0 ? Math.round((besAds / besGes) * 100) : 0}&thinsp;%. ` +
    `Gezählt werden alle Besucher, auch die ohne Cookie-Einwilligung.`,
  );

  // ── Diagramm 1: Leads je Tag, eingefärbt nach Patientenprofil ──────
  const kohorteMax = Math.max(1, ...leadKohorten.map((k) => k.leads));
  const kohorteLeads = leadKohorten.reduce((s, k) => s + k.leads, 0);
  const kohorteProfile = leadKohorten.reduce((s, k) => s + k.mitProfil, 0);
  const chartLeads = leadKohorten.length === 0 ? "" : diagrammKarte(
    "Leads je Tag",
    `<span style="display:inline-block;width:9px;height:9px;background:${FARBE.balken};border-radius:2px;"></span> mit Patientenprofil (unten)` +
    `&nbsp;&nbsp;<span style="display:inline-block;width:9px;height:9px;background:${FARBE.balkenLeise};border-radius:2px;"></span> ohne`,
    `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
      leadKohorten.map((k, i) => {
        const hGes = k.leads > 0 ? Math.max(3, Math.round((k.leads / kohorteMax) * 84)) : 2;
        /* Der Balken IST die Lead-Anzahl; der ausgefuellte Teil waechst von
           UNTEN nach oben (Martin, 01.09.: "das fuellt sich von unten auf und
           nicht von oben, das ist unlogisch"). In der Tabellen-Zelle heisst
           das: erst der helle Rest zeichnen, dann darunter der dunkle Anteil. */
        const hProfil = k.leads > 0 ? Math.round((k.mitProfil / k.leads) * hGes) : 0;
        const hOhne = Math.max(0, hGes - hProfil);
        const letzter = i === leadKohorten.length - 1;
        return `
      <td align="center" valign="bottom" style="padding:0 2px;">
        <p style="margin:0 0 3px;font-size:10px;line-height:1.2;color:${letzter ? FARBE.tinte : FARBE.leise};font-weight:${letzter ? "700" : "400"};">${k.leads || ""}</p>
        ${hOhne > 0 ? `<div style="height:${hOhne}px;background:${FARBE.balkenLeise};border-radius:${hProfil > 0 ? "3px 3px 0 0" : "3px"};font-size:0;line-height:0;">&nbsp;</div>` : ""}
        ${hProfil > 0 ? `<div style="height:${hProfil}px;background:${FARBE.balken};border-radius:${hOhne > 0 ? "0 0 3px 3px" : "3px"};font-size:0;line-height:0;">&nbsp;</div>` : ""}
        <p style="margin:4px 0 0;font-size:9px;line-height:1.2;color:${FARBE.leise};">${k.label.slice(0, 5)}</p>
      </td>`;
      }).join("")
    }</tr></table>`,
    `${kohorteProfile} von ${kohorteLeads} Leads haben ein Profil gefüllt — ${kohorteLeads > 0 ? Math.round((kohorteProfile / kohorteLeads) * 100) : 0}&thinsp;%. ` +
    `Zugeordnet nach dem Tag, an dem der Lead kam (nicht dem Tag des Profils). Die letzten zwei Balken können noch wachsen.`,
  );

  // ── Diagramm 2: Conversion Besucher → Lead je Tag ──────────────────
  const tage14 = [...(prevPeriod?.days ?? [])].reverse().concat([...period.days].reverse());
  const convTage = tage14.map((d) => ({
    label: d.label.slice(0, 5),
    quote: d.stats.visitors > 0 ? (d.stats.wizardCompleted / d.stats.visitors) * 100 : 0,
  }));
  const mitQuote = convTage.filter((c) => c.quote > 0).length;
  const convSchnitt = mitQuote > 0 ? convTage.reduce((s, c) => s + c.quote, 0) / mitQuote : 0;
  const convMax = Math.max(1, ...convTage.map((c) => c.quote));
  const chartConv = convTage.length === 0 ? "" : diagrammKarte(
    "Conversion je Tag &mdash; Besucher, die zu einem Lead werden",
    `Kräftig = über dem Schnitt der ${convTage.length} Tage (${zahl(convSchnitt, 1)}&thinsp;%), blass = darunter`,
    `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
      convTage.map((c, i) => {
        const h = Math.max(3, Math.round((c.quote / convMax) * 72));
        const letzter = i === convTage.length - 1;
        return `
      <td align="center" valign="bottom" style="padding:0 2px;">
        <p style="margin:0 0 3px;font-size:9px;line-height:1.2;color:${letzter ? FARBE.tinte : FARBE.leise};font-weight:${letzter ? "700" : "400"};">${c.quote > 0 ? zahl(c.quote, 0) : ""}</p>
        <div style="height:${h}px;background:${letzter ? FARBE.tinte : c.quote >= convSchnitt ? FARBE.balken : FARBE.balkenLeise};border-radius:3px 3px 0 0;font-size:0;line-height:0;">&nbsp;</div>
        <p style="margin:4px 0 0;font-size:9px;line-height:1.2;color:${FARBE.leise};">${c.label}</p>
      </td>`;
      }).join("")
    }</tr></table>`,
    "Anteil der Besucher, die ein Angebot anfordern. Zahlen in Prozent.",
  );

  /* ── Diagramm 3: Formular oder Chat? ────────────────────────────────
     Balkenlänge = Anteil an allen Leads des Zeitraums. Keine Quote je
     Besucher — siehe Begründung oben bei einstiegSumme. */
  const chartEinstieg = einstiegPeriode.gesamt === 0 ? "" : diagrammKarte(
    "Woher kamen die Leads",
    `Balkenlänge = Anteil an allen Leads &middot; ${periodLabel}`,
    EINSTIEGE.map((e) =>
      liegenderBalken(
        e.name,
        Math.round((e.wert / Math.max(1, einstiegPeriode.gesamt)) * 100),
        `${e.wert} <span style="font-weight:400;color:${FARBE.leise};">von ${einstiegPeriode.gesamt}` +
        `${e.gestern > 0 ? ` &middot; gestern ${e.gestern}` : ""}</span>`,
      )
    ).join(""),
    "Beide Wege liegen auf derselben Seite — nur der Weg zum Angebot ist ein anderer.",
  );

  /* Zwei Gruppen mit jeweils DENSELBEN drei Kacheln (Martin, 05.09.2026:
     „mach das gleiche auch mit diesen 3 kaesten fuer eingekauft, dann haben wir
     einen besseren vergleich"). Vorher standen dieselben Zahlen zweimal da —
     einmal als Kachelzeile, einmal als Spalte.

     Jede Zahl bleibt in ihrer Gruppe: Werbung erzeugt nur eigene Leads, Einkauf
     nur eingekaufte. Ein „je Profil" ueber alles gaebe es nicht ehrlich,
     deshalb steht es NUR je Gruppe. */
  /* ── Facebook & Instagram (Registry #175) ─────────────────────────────
     Martin 29.11.2026: Formular-Kontakte aus der Anzeige sind KEINE Leads,
     „erst wenn er den Preis anfordert". Deshalb stehen sie hier getrennt und
     nie in „Leads"; die Leads über Facebook/Instagram sind dort schon drin. */
  const fb = opts.facebook;
  const FB_ZEILEN: Array<[string, keyof NonNullable<typeof fb>["gestern"], boolean]> = [
    ["Leads über Facebook/Instagram", "leads", false],
    ["davon mit Profil", "mitProfil", true],
    ["Formular-Kontakte (noch kein Lead)", "kontakte", false],
    ["davon Preis angefordert", "kontakteMitPreis", true],
  ];
  const zelleFb = (wert: string, fett: boolean) =>
    `<td align="right" width="18%" style="padding:6px 0 6px 10px;font-size:12px;font-weight:${fett ? "700" : "400"};color:${FARBE.tinte};border-top:1px solid ${FARBE.rand};">${wert}</td>`;
  const facebookKarte = !fb ? "" : diagrammKarte(
    "Facebook &amp; Instagram",
    `gestern &middot; ${periodLabel}`,
    fb.error
      ? `<p style="margin:0;font-size:12px;color:${FARBE.schlecht};">Zahlen nicht lesbar: ${fb.error.replace(/</g, "&lt;")}</p>`
      : `<table width="100%" cellpadding="0" cellspacing="0" role="presentation">
        <tr><td></td>
          <td align="right" style="padding:0 0 4px 10px;font-size:11px;color:${FARBE.leise};">gestern</td>
          <td align="right" style="padding:0 0 4px 10px;font-size:11px;color:${FARBE.leise};">${period.tage} Tage</td></tr>
        ${FB_ZEILEN.map(([name, k, eingerueckt]) => `<tr>
          <td style="padding:6px 0 6px ${eingerueckt ? "14px" : "0"};font-size:12px;color:${eingerueckt ? FARBE.leise : FARBE.text};border-top:1px solid ${FARBE.rand};">${name}</td>
          ${zelleFb(String(fb.gestern[k]), !eingerueckt)}${zelleFb(String(fb.periode[k]), !eingerueckt)}</tr>`).join("")}
      </table>`,
    "Leads über Facebook/Instagram sind in „Leads“ schon enthalten. Formular-Kontakte aus der Anzeige zählen erst als Lead, wenn der Preis im Kostenrechner angefordert wurde.",
  );
  const facebookText = !fb ? "" : `FACEBOOK & INSTAGRAM (gestern / ${periodLabel})
${fb.error ? `  Zahlen nicht lesbar: ${fb.error}` : FB_ZEILEN.map(([name, k, eingerueckt]) =>
    `  ${(eingerueckt ? "  " + name : name).padEnd(36)} ${String(fb.gestern[k]).padStart(3)} / ${String(fb.periode[k]).padStart(3)}`).join("\n")}
  (Formular-Kontakte sind noch keine Leads)

`;

  const werbungY = adsSpend?.yesterday ?? 0;
  const werbungP = adsSpend?.period ?? 0;
  const einkaufP = period.sums.kostenEingekauft ?? 0;
  const eigeneP = period.sums.leadsEigene ?? 0;
  const eingekauftP = period.sums.leadsEingekauft ?? 0;
  const profEigeneP = period.sums.profileEigene ?? 0;
  const profEingekauftP = period.sums.profileEingekauft ?? 0;

  const ueberschrift = (titel: string, unterzeile: string) => `
    <p style="margin:22px 0 2px;font-size:15px;font-weight:700;color:${FARBE.tinte};">${titel}</p>
    <p style="margin:0 0 10px;font-size:11.5px;color:${FARBE.leise};line-height:1.5;">${unterzeile}</p>`;

  const gruppe = (
    titel: string, unterzeile: string,
    kosten: number, kostenP: number, kostenTitel: string,
    leads: number, leadsP: number, profile: number, profileP: number,
  ) => `
    ${ueberschrift(titel, unterzeile)}
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 0 4px;">
      <tr>
        ${kachel(euro(kosten), kostenTitel, `${euro(kostenP)} in ${period.tage} Tagen`, FARBE.tinte)}
        ${kachel(perPiece(kosten, leads), "je Lead", `${leads} Lead${leads === 1 ? "" : "s"} · Ø ${perPiece(kostenP, leadsP)}`, FARBE.tinte)}
        ${kachel(perPiece(kosten, profile), "je Profil", `${profile} Profil${profile === 1 ? "" : "e"} · Ø ${perPiece(kostenP, profileP)}`, FARBE.tinte)}
      </tr>
    </table>`;

  const fehlendePreise = yesterday.portaleOhnePreis ?? [];
  const preisFussnote = `Einkaufspreise netto: ${Object.entries(PORTAL_PREISE).map(([d, pr]) => `${d} ${euro(Number(pr))}`).join(" · ")}.`
    + (fehlendePreise.length === 0 ? "" : ` <span style="color:${FARBE.schlecht};">Ohne hinterlegten Preis, daher mit 0 € gerechnet: ${fehlendePreise.join(", ")}.</span>`);

  const gruppeEigene = werbungY + werbungP <= 0 ? "" : gruppe(
    "Eigene Leads (Werbung)",
    "Was die Anzeigen gekostet haben — und was daraus geworden ist. Die Diagramme darunter zeigen denselben Weg im Verlauf.",
    werbungY, werbungP, "Ads gestern",
    eigeneY, eigeneP, profileEigeneY, profEigeneP,
  );
  const gruppeEingekauft = einkaufY + einkaufP <= 0 ? "" : gruppe(
    "Eingekaufte Leads (Portale)",
    preisFussnote,
    einkaufY, einkaufP, "Einkauf gestern",
    eingekauftY, eingekauftP, profileEingekauftY, profEingekauftP,
  );

  const html = `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Primundus Daily</title>
</head>
<body style="margin:0;padding:0;background:${FARBE.grund};">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${FARBE.grund};">
    <tr><td align="center" style="padding:22px 12px 40px;">
      <table width="600" cellpadding="0" cellspacing="0" role="presentation" style="width:600px;max-width:100%;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
        <tr><td style="padding:0 0 18px;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>
            <td><img src="${siteUrl}/images/Primundus-Logo_V6.png" alt="Primundus" width="120" style="width:120px;max-width:120px;height:auto;display:block;border:0;" /></td>
            <td align="right" style="font-size:12px;color:${FARBE.leise};">Tagesbericht · ${yesterdayLabel}</td>
          </tr></table>
        </td></tr>
        <tr><td>
          ${mailAlarmHtml}
          ${buchungHtml}
          ${uploadHtml}
          ${fazitHtml}
          ${kachelnHtml}
          ${gruppeEigene}
          ${chartBesucher}
          ${chartLeads}
          ${chartConv}
          ${chartEinstieg}
          ${facebookKarte}
          ${gruppeEingekauft}
          ${notesHtml}
          <p style="margin:20px 0 0;text-align:center;">
            <a href="${siteUrl}/admin/leads" style="display:inline-block;background:${FARBE.balken};color:#fff;padding:11px 22px;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Leads im Admin öffnen</a>
          </p>
          <p style="margin:14px 0 0;text-align:center;font-size:11px;color:${FARBE.leise};line-height:1.6;">
            ${totalLeads} Leads insgesamt · ${bookedCustomers} Kunden gebucht · ${totalBookings} Buchungen<br>
            Testanfragen sind überall herausgefiltert.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = `Primundus Daily — ${yesterdayLabel}

${verdict.emoji} ${verdict.wort} · Trend ${trend.pfeil} ${trend.text}
${fazitPunkte.map((p) => "  " + p.replace(/<[^>]+>/g, "")).join("\n")}
${uploadHealth ? `\n${uploadAlarm ? "🚨 " : ""}${uploadZeile}\n` : ""}

GESTERN
  Besucher                 ${yesterday.visitors}
  Leads                    ${leadsY}  (Ø ${zahl(leadsAvg, 1)})
  Patientenprofile         ${yesterday.patientDataSaved}  (Ø ${zahl(period.patientDataSaved.avg, 1)})
${adsSpend ? `  Ads-Kosten               ${euro(adsSpend.yesterday)}
  je eigenem Lead          ${perPiece(adsSpend.yesterday, eigeneY)}
  je Patientenprofil       ${perPiece(adsSpend.yesterday, yesterday.patientDataSaved)}` : ""}

BESUCHER JE TAG (über Anzeigen / gesamt)
${besucherKohorten.map((k) => `  ${k.label}  ${String(k.ausAds).padStart(3)} / ${String(k.besucher).padStart(3)}`).join("\n")}

LEADS JE TAG (mit Profil / gesamt)
${leadKohorten.map((k) => `  ${k.label}  ${String(k.mitProfil).padStart(2)} / ${String(k.leads).padStart(2)}`).join("\n")}

WOHER KAMEN DIE LEADS (${periodLabel})
${einstiegPeriode.gesamt === 0 ? "  noch keine Leads im Zeitraum" : EINSTIEGE.map((e) => `  ${e.name.padEnd(28)} ${String(e.wert).padStart(3)} von ${einstiegPeriode.gesamt}`).join("\n")}

${facebookText}${agentNotes?.notes?.length ? "NOTIZEN DER AGENTEN\n" + agentNotes.notes.map((n) => `  [${n.source}] ${n.note}`).join("\n") : ""}
Admin: ${siteUrl}/admin/leads
`;

  return { subject, html, text };
}
