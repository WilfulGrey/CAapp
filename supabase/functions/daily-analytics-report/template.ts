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
import type { BesucherKohorte, DailyStats, FacebookStand, LeadKohorte, MetaSpend, PeriodStats, ProfilKohorte, SocialTag } from "./queries.ts";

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

/* ═══════════════════════════════════════════════════════════════════════
   Registry #182 (Martin 02.12.2026): Kopf mit allen Kanälen, darunter Google
   und Facebook/Instagram gleichwertig mit Kosten, Anfragen, € je Anfrage,
   Profilen, € je Profil; danach der Weg je Kanal; moderne Optik.
   Begriffe: Anfrage = Preis im Kostenrechner angefordert. Kontakt = Facebook-
   Formular ohne Kostenrechner (kein Lead). Profil = Patientenprofil, gezählt am
   Tag, an dem es ausgefüllt wurde, auch zu älteren Anfragen (Registry #183).
   E-MAIL-REGELN: kein JavaScript, kein SVG, keine Web-Fonts, kein Flex/Grid —
   Outlook rendert mit der Word-Engine, Gmail entfernt <style>-Blöcke. Deshalb
   verschachtelte Tabellen, Inline-Styles, Balken als eingefärbte Zellen.
   ═══════════════════════════════════════════════════════════════════════ */
export const FARBE = {
  grund: "#F3F4F6", karte: "#FFFFFF", rand: "#E5E7EB", linie: "#F3F4F6",
  tinte: "#111827", text: "#374151", leise: "#6B7280", blass: "#9CA3AF",
  gut: "#059669", schlecht: "#DC2626", warn: "#B45309",
  google: "#1A73E8", facebook: "#D6249F", ohne: "#9CA3AF", eingekauft: "#F59E0B",
  // Hilfsfarben der Diagramme
  balkenLeise: "#E5E7EB",
};

const WOCHENTAG = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
/** „Di, 01.12.2026" aus „01.12.2026". */
export function mitWochentag(label: string): string {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(label);
  if (!m) return label;
  const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12));
  return `${WOCHENTAG[d.getUTCDay()]}, ${label}`;
}

const zahl = (n: number, k = 0) => n.toLocaleString("de-DE", { minimumFractionDigits: k, maximumFractionDigits: k });
const euro = (n: number) => `${zahl(n, 2)}&nbsp;€`;
const euroText = (n: number) => `${zahl(n, 2)} €`;
const jeStueck = (kosten: number | null, anzahl: number) => (kosten === null || anzahl <= 0 ? "–" : zahl(kosten / anzahl, 2));
/** „1 Profil“, „4 Profile“ — Einzahl nur bei genau 1. */
const wort = (n: number, eins: string, viele: string) => (n === 1 ? eins : viele);
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

interface KanalZahlen { anfragen: number; profile: number }

export function buildReportEmail(opts: {
  yesterday: DailyStats;
  period: PeriodStats;     // 7-Tage-Aggregat (avg + top + Summen)
  yesterdayLabel: string;
  periodLabel: string;     // z.B. "letzte 7 Tage"
  totalLeads: number;
  bookedCustomers: number;   // distinct lead_ids mit ≥1 Buchung (lifetime)
  totalBookings: number;     // Buchungs-Vorgänge insgesamt (lifetime)
  siteUrl: string;
  mailHealth?: { failed24h: number; overduePending: number; samples: Array<{ type: string; error: string }> };
  /** Registry #82 — steht IMMER als Zeile im Report (auch bei 0). */
  buchungHealth?: { offen: number; rows: Array<{ lead: string; leadId: string; applicationId: number; ageHours: number; grund?: string }>; error?: string };
  /** Registry #129 — steht wie der Buchungs-Check IMMER als Zeile im Report. */
  uploadHealth?: { wartendeProfile: number; wartendeBuchungen: number; aeltesteStunden: number; letzterUpload: string | null; error?: string };
  prevPeriod?: PeriodStats;   // die 7 Tage VOR der Vergleichsperiode (Trend)
  agentNotes?: { notes: Array<{ source: string; note: string }>; error?: string };
  /** Google-Ads-Kosten und Klicks — null/undefined = nicht lesbar (Karte sagt es). */
  adsSpend?: { yesterday: number; period: number; periodDays: number; clicksYesterday?: number; clicksPeriod?: number } | null;
  /** Registry #182 — Meta-Werbekosten; `error` = nicht lesbar (Karte sagt es, keine stille 0). */
  metaSpend?: MetaSpend | null;
  leadKohorten?: LeadKohorte[];
  besucherKohorten?: BesucherKohorte[];
  /** Registry #175/#182 — Facebook-Wege (Kontakt → Kostenrechner → Profil). */
  facebook?: FacebookStand | null;
  /** Registry #183 — Patientenprofile je Tag nach Kanal; `error` = nicht lesbar (Diagramm sagt es). */
  profilKohorten?: ProfilKohorte[] | { error: string };
  /** Registry #183 — Leads über Facebook & Instagram je Tag; `error` = nicht lesbar (Diagramm sagt es). */
  socialLeads?: SocialTag[] | { error: string };
}): { subject: string; html: string; text: string } {
  const { yesterday, period, yesterdayLabel, periodLabel, totalLeads, bookedCustomers, totalBookings, siteUrl, mailHealth, buchungHealth, uploadHealth, prevPeriod, agentNotes, adsSpend } = opts;
  const leadKohorten = opts.leadKohorten ?? [];
  const besucherKohorten = opts.besucherKohorten ?? [];
  const profilFehler = opts.profilKohorten && "error" in opts.profilKohorten ? opts.profilKohorten.error : null;
  const profilKohorten: ProfilKohorte[] = Array.isArray(opts.profilKohorten) ? opts.profilKohorten : [];
  const socialFehler = opts.socialLeads && "error" in opts.socialLeads ? opts.socialLeads.error : null;
  const socialTage: SocialTag[] = Array.isArray(opts.socialLeads) ? opts.socialLeads : [];
  const meta = opts.metaSpend ?? null;
  const fb = opts.facebook ?? null;

  // ── Zahlen je Kanal ────────────────────────────────────────────────────
  const sums = period.sums;
  const kanalG: KanalZahlen = { anfragen: yesterday.googleLeads ?? 0, profile: yesterday.googleProfile ?? 0 };
  const kanalF: KanalZahlen = { anfragen: yesterday.facebookLeads ?? 0, profile: yesterday.facebookProfile ?? 0 };
  const kanalO: KanalZahlen = { anfragen: yesterday.ohneLeads ?? 0, profile: yesterday.ohneProfile ?? 0 };
  const kanalE: KanalZahlen = { anfragen: yesterday.leadsEingekauft ?? 0, profile: yesterday.profileEingekauft ?? 0 };
  const periodeG: KanalZahlen = { anfragen: sums.googleLeads ?? 0, profile: sums.googleProfile ?? 0 };
  const periodeF: KanalZahlen = { anfragen: sums.facebookLeads ?? 0, profile: sums.facebookProfile ?? 0 };
  const periodeO: KanalZahlen = { anfragen: sums.ohneLeads ?? 0, profile: sums.ohneProfile ?? 0 };
  const periodeE: KanalZahlen = { anfragen: sums.leadsEingekauft ?? 0, profile: sums.profileEingekauft ?? 0 };
  const anfragenY = yesterday.wizardCompleted;
  const profileY = yesterday.patientDataSaved;
  const anfragenP = sums.wizardCompleted;
  const profileP = sums.patientDataSaved;
  const mitEinkauf = kanalE.anfragen + periodeE.anfragen > 0 || (yesterday.kostenEingekauft ?? 0) + (sums.kostenEingekauft ?? 0) > 0;
  // Die Kanäle müssen die Summe ergeben — sonst steht ein Hinweis in der Mail statt einer stillen Abweichung.
  const summeAnfragenKanaele = kanalG.anfragen + kanalF.anfragen + kanalO.anfragen + kanalE.anfragen;
  const summeProfileKanaele = kanalG.profile + kanalF.profile + kanalO.profile + kanalE.profile;
  const summenOk = summeAnfragenKanaele === anfragenY && summeProfileKanaele === profileY;

  // ── Kosten ─────────────────────────────────────────────────────────────
  const googleY = adsSpend ? adsSpend.yesterday : null;
  const googleP = adsSpend ? adsSpend.period : null;
  const metaY = meta && !meta.error ? meta.yesterday : null;
  const metaP = meta && !meta.error ? meta.period : null;
  const werbungY = (googleY ?? 0) + (metaY ?? 0);
  const werbungP = (googleP ?? 0) + (metaP ?? 0);
  const werbungVollstaendig = googleY !== null && metaY !== null;
  const werbeAnfragenY = kanalG.anfragen + kanalF.anfragen;
  const werbeProfileY = kanalG.profile + kanalF.profile;
  const werbeAnfragenP = periodeG.anfragen + periodeF.anfragen;
  const werbeProfileP = periodeG.profile + periodeF.profile;
  const einkaufY = yesterday.kostenEingekauft ?? 0;
  const einkaufP = sums.kostenEingekauft ?? 0;

  // ── Fazit: Tag und Trend (Anfragen gestern vs. 7-Tage-Schnitt) ─────────
  const anfragenAvg = period.wizardCompleted.avg;
  const verdict = anfragenY >= Math.max(anfragenAvg * 1.25, anfragenAvg + 1)
    ? { emoji: "✅", wort: "Guter Tag", grund: "#D1FAE5", farbe: "#065F46" }
    : anfragenY <= anfragenAvg * 0.6
      ? { emoji: "🔻", wort: "Schwacher Tag", grund: "#FEE2E2", farbe: "#991B1B" }
      : { emoji: "➖", wort: "Normaler Tag", grund: "#E5E7EB", farbe: FARBE.text };
  const prevAvg = prevPeriod?.wizardCompleted.avg ?? 0;
  const trendPct = prevAvg > 0 ? ((anfragenAvg - prevAvg) / prevAvg) * 100 : 0;
  const trend = prevAvg <= 0
    ? { pfeil: "→", text: "kein Vorwochen-Vergleich", farbe: FARBE.leise }
    : trendPct > 10
      ? { pfeil: "↗", text: `+${zahl(trendPct)}&nbsp;% zur Vorwoche`, farbe: FARBE.gut }
      : trendPct < -10
        ? { pfeil: "↘", text: `${zahl(trendPct)}&nbsp;% zur Vorwoche`, farbe: FARBE.schlecht }
        : { pfeil: "→", text: `stabil zur Vorwoche`, farbe: FARBE.leise };
  /* Besucher wie im Diagramm (Registry #182, F): dort fallen interne Sitzungen (/admin) heraus, im alten Fazit
     nicht — für den 01.12. stand oben 312, im Diagramm 311. Jetzt beide aus derselben Zählung. */
  const kohorteY = besucherKohorten.find((k) => k.label === yesterdayLabel.slice(0, 6));
  const besucherY = kohorteY ? kohorteY.besucher : yesterday.visitors;
  const letzte7 = besucherKohorten.slice(-7);
  const besucherAvg = letzte7.length > 0 ? letzte7.reduce((s, k) => s + k.besucher, 0) / letzte7.length : period.visitors.avg;

  // ── Alarme ─────────────────────────────────────────────────────────────
  const mailAlarm = !!mailHealth && (mailHealth.failed24h > 0 || mailHealth.overduePending > 0);
  const buchungAlarm = !!buchungHealth && (buchungHealth.offen > 0 || !!buchungHealth.error);
  const uploadWartend = uploadHealth ? uploadHealth.wartendeProfile + uploadHealth.wartendeBuchungen : 0;
  const uploadAlarm = !!uploadHealth && (uploadWartend > 0 || !!uploadHealth.error);
  const uploadZeile = uploadHealth ? uploadZusammenfassung(uploadHealth) : "";
  const alarmKarte = (titel: string, zeilen: string[]) => `
  <tr><td style="padding:0 0 12px;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#FEF2F2;border:1px solid #FECACA;border-radius:12px;">
      <tr><td style="padding:12px 14px;">
        <p style="margin:0;font-size:14px;font-weight:700;color:#991B1B;">${titel}</p>
        ${zeilen.map((z) => `<p style="margin:3px 0 0;font-size:12px;line-height:1.5;color:#B91C1C;">${z}</p>`).join("")}
      </td></tr>
    </table>
  </td></tr>`;
  const alarmeHtml = [
    mailAlarm ? alarmKarte(`Mail-System: ${mailHealth!.failed24h} fehlgeschlagen (24 h), ${mailHealth!.overduePending} überfällig`,
      mailHealth!.samples.map((x) => `${esc(x.type)}: ${esc(x.error)}`)) : "",
    !buchungHealth ? "" : buchungHealth.error
      ? alarmKarte(`Buchungs-Check nicht lesbar`, [esc(buchungHealth.error)])
      : buchungHealth.offen > 0
        ? alarmKarte(`Buchung nicht in Mamamia sichtbar: ${buchungHealth.offen} offen`,
          buchungHealth.rows.map((r) => `${esc(r.lead)} — Bewerbung ${r.applicationId}, seit ${r.ageHours} h${r.grund ? ` (${esc(r.grund)})` : ""}`))
        : "",
    uploadAlarm ? alarmKarte(esc(uploadZeile), uploadHealth!.error ? [] : [`Prüfen: Cron „upload-offline-conversions“ (nur Probelauf?), Funktion, Google-Zugang.`]) : "",
  ].join("");
  // Gesund-Zeilen stehen IMMER da (Registry #82/#129): kein Block heißt „gesund“, nicht „Abfrage kaputt“.
  const gesundZeilen = [
    buchungHealth && !buchungAlarm ? `Buchungs-Check: 0 offen.` : "",
    uploadHealth && !uploadAlarm ? esc(uploadZeile) : "",
  ].filter(Boolean);

  // ── Bausteine der Karten ───────────────────────────────────────────────
  const punkt = (farbe: string) => `<span style="color:${farbe};">&#9679;</span>&nbsp; `;
  const zelle = (label: string, wert: string, fuss: string, opt: { erste?: boolean; dunkel?: boolean; blass?: boolean } = {}) => `
          <td width="25%" valign="top" style="padding:0 8px;${opt.erste ? "" : `border-left:1px solid ${opt.dunkel ? "#1F2937" : FARBE.linie};`}">
            <div style="font-size:10px;letter-spacing:0.03em;text-transform:uppercase;white-space:nowrap;color:${opt.dunkel ? FARBE.blass : FARBE.leise};">${label}</div>
            <div style="font-size:${opt.dunkel ? 24 : 22}px;font-weight:700;line-height:1.25;color:${opt.dunkel ? "#FFFFFF" : opt.blass ? "#D1D5DB" : FARBE.tinte};">${wert}</div>
            <div style="font-size:11px;color:${FARBE.blass};">${fuss}</div></td>`;
  const karte = (o: { titel: string; farbe?: string; dunkel?: boolean; rechts: string; rechtsFuss: string; rechtsWarn?: boolean; zellen: string; unten?: string }) => `
  <tr><td style="padding:0 0 10px;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${o.dunkel ? FARBE.tinte : FARBE.karte};${o.dunkel ? "" : `border:1px solid ${FARBE.rand};`}border-radius:14px;">
      <tr><td style="padding:14px 16px 4px;">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>
          <td style="font-size:15px;font-weight:600;color:${o.dunkel ? "#FFFFFF" : FARBE.tinte};">${o.farbe ? punkt(o.farbe) : ""}${o.titel}</td>
          <td align="right" style="font-size:17px;font-weight:700;color:${o.dunkel ? "#FFFFFF" : FARBE.tinte};">${o.rechts}
            <div style="font-size:11px;font-weight:400;color:${o.rechtsWarn ? FARBE.warn : FARBE.blass};">${o.rechtsFuss}</div></td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:8px 8px 14px;">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${o.zellen}
        </tr></table>
      </td></tr>${o.unten ?? ""}
    </table>
  </td></tr>`;
  const abschnitt = (titel: string) => `
  <tr><td style="padding:14px 2px 8px;">
    <p style="margin:0;font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${FARBE.leise};">${titel}</p>
  </td></tr>`;
  const fussnote = (t: string) => `
  <tr><td style="padding:0 4px 14px;"><p style="margin:0;font-size:11px;line-height:1.5;color:${FARBE.blass};">${t}</p></td></tr>`;
  const sieben = `${period.tage}&nbsp;T`;

  // Karte: Alle Kanäle (dunkel)
  const anteile = [
    { name: "Google", n: kanalG.anfragen, farbe: FARBE.google, hell: "#60A5FA" },
    { name: "Facebook/Instagram", n: kanalF.anfragen, farbe: FARBE.facebook, hell: "#F472B6" },
    { name: "ohne Werbung", n: kanalO.anfragen, farbe: "#6B7280", hell: FARBE.blass },
    ...(mitEinkauf ? [{ name: "eingekauft", n: kanalE.anfragen, farbe: FARBE.eingekauft, hell: "#FBBF24" }] : []),
  ];
  const balkenAnteile = anfragenY <= 0 ? "" : `
      <tr><td style="padding:2px 16px 16px;">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
          anteile.filter((a) => a.n > 0).map((a) => `<td width="${Math.round((a.n / anfragenY) * 100)}%" style="background:${a.farbe};height:8px;font-size:0;line-height:0;">&nbsp;</td>`).join("")
        }</tr></table>
        <p style="margin:8px 0 0;font-size:11.5px;color:#D1D5DB;">${anteile.map((a) => `<span style="color:${a.hell};">&#9679;</span> ${a.name} ${a.n}`).join(" &nbsp; ")}</p>
      </td></tr>`;
  const pfeilAnfragen = anfragenAvg <= 0 ? "" : anfragenY >= anfragenAvg * 1.1 ? ` <span style="color:#34D399;">&#9650;</span>`
    : anfragenY <= anfragenAvg * 0.9 ? ` <span style="color:#F87171;">&#9660;</span>` : "";
  // Profile zählen am Tag des Ausfüllens (#183): eine Quote „Profile ÷ Anfragen gestern“ hätte zwei verschiedene Gruppen.
  const profileAvg = period.patientDataSaved.avg;
  const pfeilProfile = profileAvg <= 0 ? "" : profileY >= profileAvg * 1.1 ? ` <span style="color:#34D399;">&#9650;</span>`
    : profileY <= profileAvg * 0.9 ? ` <span style="color:#F87171;">&#9660;</span>` : "";
  const karteAlle = karte({
    titel: "Alle Kanäle", dunkel: true,
    rechts: euro(werbungY),
    rechtsFuss: werbungVollstaendig ? `Werbung gesamt &middot; ${sieben}: ${euro(werbungP)}`
      : `Werbung gesamt, ohne ${googleY === null ? "Google" : ""}${googleY === null && metaY === null ? " und " : ""}${metaY === null ? "Meta" : ""} (nicht lesbar)`,
    zellen:
      zelle("Anfragen", String(anfragenY), `Ø ${zahl(anfragenAvg, 1)}${pfeilAnfragen}`, { erste: true, dunkel: true }) +
      zelle("€/Anfrage", werbungVollstaendig ? jeStueck(werbungY, werbeAnfragenY) : "–", `aus Werbung: ${werbeAnfragenY}`, { dunkel: true }) +
      zelle("Profile", String(profileY), `Ø ${zahl(profileAvg, 1)}${pfeilProfile}`, { dunkel: true }) +
      zelle("€/Profil", werbungVollstaendig ? jeStueck(werbungY, werbeProfileY) : "–", `aus Werbung: ${werbeProfileY}`, { dunkel: true }),
    unten: balkenAnteile,
  });

  const kanalKarte = (titel: string, farbe: string, kostenY: number | null, kostenP: number | null, kostenFehler: string, y: KanalZahlen, p: KanalZahlen) => karte({
    titel, farbe,
    rechts: kostenY === null ? `<span style="color:${FARBE.blass};">–</span>` : euro(kostenY),
    rechtsFuss: kostenY === null ? kostenFehler : `${sieben}: ${euro(kostenP ?? 0)}`,
    rechtsWarn: kostenY === null,
    zellen:
      zelle("Anfragen", String(y.anfragen), `${sieben}: ${p.anfragen}`, { erste: true }) +
      zelle("€/Anfrage", jeStueck(kostenY, y.anfragen), `${sieben}: ${jeStueck(kostenP, p.anfragen)}`, { blass: kostenY === null }) +
      zelle("Profile", String(y.profile), `${sieben}: ${p.profile}`) +
      zelle("€/Profil", jeStueck(kostenY, y.profile), `${sieben}: ${jeStueck(kostenP, p.profile)}`, { blass: kostenY === null }),
  });
  const karteGoogle = kanalKarte("Google-Anzeigen", FARBE.google, googleY, googleP, "Google-Kosten nicht lesbar", kanalG, periodeG);
  const karteFacebook = kanalKarte("Facebook &amp; Instagram", FARBE.facebook, metaY, metaP,
    `Meta-Kosten nicht lesbar${meta?.error ? `: ${esc(meta.error.slice(0, 80))}` : ""}`, kanalF, periodeF);
  const karteOhne = karte({
    titel: "Ohne Werbung", farbe: FARBE.ohne,
    rechts: `<span style="font-size:12px;font-weight:400;color:${FARBE.leise};">Website, direkt, Empfehlung</span>`, rechtsFuss: "",
    zellen:
      zelle("Anfragen", String(kanalO.anfragen), `${sieben}: ${periodeO.anfragen}`, { erste: true }) +
      zelle("€/Anfrage", "0", "keine Kosten", { blass: true }) +
      zelle("Profile", String(kanalO.profile), `${sieben}: ${periodeO.profile}`) +
      zelle("€/Profil", "0", "keine Kosten", { blass: true }),
  });
  const fehlendePreise = yesterday.portaleOhnePreis ?? [];
  const karteEinkauf = !mitEinkauf ? "" : kanalKarte("Eingekaufte Leads (Portale)", FARBE.eingekauft, einkaufY, einkaufP, "", kanalE, periodeE)
    + fussnote(`Einkaufspreise netto: ${Object.entries(PORTAL_PREISE).map(([d, pr]) => `${d} ${euro(Number(pr))}`).join(" &middot; ")}.`
      + (fehlendePreise.length === 0 ? "" : ` <span style="color:${FARBE.schlecht};">Ohne hinterlegten Preis, daher mit 0&nbsp;€ gerechnet: ${fehlendePreise.map(esc).join(", ")}.</span>`));

  const summenFormel = (werte: number[], gesamt: number) => `${werte.join(" + ")} = ${gesamt}`;
  const werteA = [kanalG.anfragen, kanalF.anfragen, kanalO.anfragen, ...(mitEinkauf ? [kanalE.anfragen] : [])];
  const werteP = [kanalG.profile, kanalF.profile, kanalO.profile, ...(mitEinkauf ? [kanalE.profile] : [])];
  const summenText = `Anfrage = Preis im Kostenrechner angefordert, gezählt am Tag der Anfrage. Profil = Patientenprofil, gezählt am Tag, an dem es ausgefüllt wurde, auch wenn die Anfrage älter ist. `
    + `Die Kanäle ergeben zusammen „Alle Kanäle“: ${summenFormel(werteA, anfragenY)} ${wort(anfragenY, "Anfrage", "Anfragen")}, ${summenFormel(werteP, profileY)} ${wort(profileY, "Profil", "Profile")}. `
    + `€/Anfrage oben = Werbekosten (Google + Meta) geteilt durch die Anfragen aus Werbung.`;
  const summenWarnung = summenOk ? "" : fussnote(`<span style="color:${FARBE.schlecht};font-weight:600;">Achtung: Die Kanäle ergeben ${summeAnfragenKanaele} Anfragen und ${summeProfileKanaele} Profile, oben stehen ${anfragenY} und ${profileY}. Zählung prüfen.</span>`);

  // ── Aufteilung je Kanal: der Weg zum Profil ────────────────────────────
  const wegZeile = (name: string, eingerueckt: number, wert: number, wertP: number | null, max: number, farbe: string) => {
    const breite = max > 0 ? Math.max(wert > 0 ? 4 : 0, Math.round((wert / max) * 100)) : 0;
    return `
        <tr>
          <td width="42%" style="padding:5px 8px 5px ${eingerueckt}px;font-size:12.5px;color:${FARBE.text};">${eingerueckt ? "&rarr; " : ""}${name}</td>
          <td width="38%" style="padding:5px 0;">
            <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${FARBE.linie};border-radius:4px;"><tr>
              ${breite > 0 ? `<td width="${breite}%" style="background:${farbe};height:10px;border-radius:4px;font-size:0;line-height:0;">&nbsp;</td>` : ""}<td style="height:10px;font-size:0;line-height:0;">&nbsp;</td>
            </tr></table>
          </td>
          <td width="20%" align="right" style="padding:5px 0 5px 8px;font-size:13px;font-weight:700;color:${FARBE.tinte};white-space:nowrap;">${wert} <span style="font-weight:400;color:${FARBE.blass};">(${wertP === null ? "–" : wertP})</span></td>
        </tr>`;
  };
  const wegKarte = (titel: string, farbe: string, inhalt: string, fuss: string) => `
  <tr><td style="padding:0 0 10px;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${FARBE.karte};border:1px solid ${FARBE.rand};border-radius:14px;">
      <tr><td style="padding:16px 16px 14px;">
        <p style="margin:0;font-size:15px;font-weight:600;color:${FARBE.tinte};">${punkt(farbe)}${titel}</p>
        <p style="margin:2px 0 10px;font-size:11.5px;color:${FARBE.blass};">gestern &middot; in Klammern ${period.tage} Tage</p>
        ${inhalt}
        <p style="margin:10px 0 0;font-size:11px;line-height:1.5;color:${FARBE.blass};">${fuss}</p>
      </td></tr>
    </table>
  </td></tr>`;
  const unterTitel = (t: string) => `<p style="margin:8px 0 2px;font-size:11.5px;font-weight:600;color:${FARBE.text};">${t}</p>`;
  const tabelle = (zeilen: string) => `<table width="100%" cellpadding="0" cellspacing="0" role="presentation">${zeilen}</table>`;
  const fbHell = "#F0ABD8";
  const facebookWeg = !fb ? "" : wegKarte("Facebook &amp; Instagram: vom Kontakt zum Profil", FARBE.facebook,
    fb.error
      ? `<p style="margin:0;font-size:12px;color:${FARBE.schlecht};">Zahlen nicht lesbar: ${esc(fb.error)}</p>`
      : (() => {
        const g = fb.gestern, p = fb.periode;
        const max = Math.max(1, g.kontakte, g.weg1Anfragen, g.weg2Anfragen);
        return unterTitel("Weg 1: Formular in der Anzeige") + tabelle(
          wegZeile("Kontakte", 0, g.kontakte, p.kontakte, max, FARBE.facebook) +
          wegZeile("Kostenrechner ausgefüllt", 14, g.weg1Anfragen, p.weg1Anfragen, max, FARBE.facebook) +
          wegZeile("Patientenprofil", 28, g.weg1Profile, p.weg1Profile, max, fbHell),
        ) + unterTitel("Weg 2: Klick auf Anzeige oder Beitrag") + tabelle(
          wegZeile("Kostenrechner ausgefüllt", 0, g.weg2Anfragen, p.weg2Anfragen, max, FARBE.facebook) +
          wegZeile("Patientenprofil", 14, g.weg2Profile, p.weg2Profile, max, fbHell),
        );
      })(),
    !fb || fb.error ? "" : `Weg 1 + Weg 2 = Anfragen aus Facebook/Instagram oben (gestern ${fb.gestern.weg1Anfragen} + ${fb.gestern.weg2Anfragen} = ${fb.gestern.leads}, `
      + `${period.tage} Tage ${fb.periode.weg1Anfragen} + ${fb.periode.weg2Anfragen} = ${fb.periode.leads}). Kontakte zählen am Tag des Formulars, `
      + `Kostenrechner am Tag der Anfrage, Profile am Tag des Ausfüllens. Ein Kontakt ohne Kostenrechner ist noch keine Anfrage.`);
  const klicksY = adsSpend?.clicksYesterday;
  const klicksP = adsSpend?.clicksPeriod;
  const googleMax = Math.max(1, klicksY ?? 0, kanalG.anfragen);
  const googleWeg = wegKarte("Google-Anzeigen: vom Klick zum Profil", FARBE.google,
    tabelle(
      (klicksY === undefined ? "" : wegZeile("Klicks auf Anzeigen", 0, klicksY, klicksP ?? null, googleMax, "#93C5FD")) +
      wegZeile("Kostenrechner ausgefüllt", klicksY === undefined ? 0 : 14, kanalG.anfragen, periodeG.anfragen, googleMax, FARBE.google) +
      wegZeile("Patientenprofil", klicksY === undefined ? 14 : 28, kanalG.profile, periodeG.profile, googleMax, "#60A5FA"),
    ),
    `Klicks laut Google Ads. Eine Anfrage zählt zu Google, wenn sie die Klick-Kennung einer Google-Anzeige trägt. Profile zählen am Tag des Ausfüllens.`);

  // ── Verlauf 14 Tage ────────────────────────────────────────────────────
  const diagrammKarte = (titel: string, legende: string, inhalt: string, fuss: string) => `
  <tr><td style="padding:0 0 10px;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${FARBE.karte};border:1px solid ${FARBE.rand};border-radius:14px;">
      <tr><td style="padding:16px 8px 12px;">
        <p style="margin:0 0 2px 4px;font-size:15px;font-weight:600;color:${FARBE.tinte};">${titel}</p>
        <p style="margin:0 0 14px 4px;font-size:11px;color:${FARBE.blass};line-height:1.5;">${legende}</p>
        ${inhalt}
        ${fuss ? `<p style="margin:10px 4px 0;font-size:11px;color:${FARBE.blass};line-height:1.5;">${fuss}</p>` : ""}
      </td></tr>
    </table>
  </td></tr>`;
  const legendePunkt = (farbe: string, t: string) => `<span style="display:inline-block;width:9px;height:9px;background:${farbe};border-radius:2px;"></span> ${t}`;
  /** Ein Balken aus Segmenten; das ERSTE Segment steht UNTEN (Martin 01.09.: „füllt sich von unten“). */
  const saeule = (segmente: Array<{ n: number; farbe: string }>, gesamt: number, max: number, wert: string, label: string, letzter: boolean) => {
    const hGes = gesamt > 0 ? Math.max(3, Math.round((gesamt / max) * 84)) : 2;
    const hoehen = segmente.map((sg) => (gesamt > 0 ? Math.round((sg.n / gesamt) * hGes) : 0));
    const sichtbar = segmente.map((sg, i) => ({ ...sg, h: hoehen[i] })).filter((sg) => sg.h > 0).reverse(); // oben zuerst zeichnen
    return `
      <td align="center" valign="bottom" style="padding:0 1px;">
        <p style="margin:0 0 3px;font-size:10px;line-height:1.2;color:${letzter ? FARBE.tinte : FARBE.blass};font-weight:${letzter ? "700" : "400"};">${wert}</p>
        ${gesamt > 0 ? sichtbar.map((sg, i) => `<div style="height:${sg.h}px;background:${sg.farbe};border-radius:${sichtbar.length === 1 ? "3px" : i === 0 ? "3px 3px 0 0" : i === sichtbar.length - 1 ? "0 0 3px 3px" : "0"};font-size:0;line-height:0;">&nbsp;</div>`).join("")
          : `<div style="height:2px;background:${FARBE.balkenLeise};font-size:0;line-height:0;">&nbsp;</div>`}
        <p style="margin:4px 0 0;font-size:8.5px;line-height:1.2;letter-spacing:-0.02em;color:${letzter ? FARBE.tinte : FARBE.blass};font-weight:${letzter ? "700" : "400"};">${label}</p>
      </td>`;
  };
  const anfragenMax = Math.max(1, ...leadKohorten.map((k) => k.leads));
  const chartAnfragen = leadKohorten.length === 0 ? "" : diagrammKarte(
    "Anfragen je Tag",
    [legendePunkt(FARBE.google, "Google"), legendePunkt(FARBE.facebook, "Facebook/Instagram"), legendePunkt(FARBE.ohne, "ohne Werbung"),
      ...(leadKohorten.some((k) => (k.eingekauft ?? 0) > 0) ? [legendePunkt(FARBE.eingekauft, "eingekauft")] : [])].join("&nbsp;&nbsp;"),
    `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
      leadKohorten.map((k, i) => saeule([
        { n: k.google ?? 0, farbe: FARBE.google },
        { n: k.facebook ?? 0, farbe: FARBE.facebook },
        { n: k.ohne ?? 0, farbe: FARBE.ohne },
        { n: k.eingekauft ?? 0, farbe: FARBE.eingekauft },
      ], k.leads, anfragenMax, k.leads ? String(k.leads) : "", k.label.slice(0, 5), i === leadKohorten.length - 1)).join("")
    }</tr></table>`,
    `${leadKohorten.reduce((s, k) => s + k.mitProfil, 0)} von ${leadKohorten.reduce((s, k) => s + k.leads, 0)} Anfragen der ${leadKohorten.length} Tage haben inzwischen ein Patientenprofil.`,
  );
  /* Registry #183 (Martin 03.12.2026): „wie viele Patientenprofile täglich reinkommen … nach Social Media und Werbung
     und ohne Werbung in einem Balken". Gezählt am Tag des Ausfüllens, Kanal von der Anfrage. */
  const profilMax = Math.max(1, ...profilKohorten.map((k) => k.gesamt));
  const profilSumme = (f: (k: ProfilKohorte) => number) => profilKohorten.reduce((s, k) => s + f(k), 0);
  const mitProfilEinkauf = profilKohorten.some((k) => k.eingekauft > 0);
  const chartProfile = profilFehler
    ? diagrammKarte("Patientenprofile je Tag", "", `<p style="margin:0 4px;font-size:12px;color:${FARBE.schlecht};">Nicht lesbar: ${esc(profilFehler)}</p>`, "")
    : profilKohorten.length === 0 ? "" : diagrammKarte(
      "Patientenprofile je Tag",
      [legendePunkt(FARBE.google, "Google"), legendePunkt(FARBE.facebook, "Facebook/Instagram"), legendePunkt(FARBE.ohne, "ohne Werbung"),
        ...(mitProfilEinkauf ? [legendePunkt(FARBE.eingekauft, "eingekauft")] : [])].join("&nbsp;&nbsp;"),
      `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
        profilKohorten.map((k, i) => saeule([
          { n: k.google, farbe: FARBE.google },
          { n: k.facebook, farbe: FARBE.facebook },
          { n: k.ohne, farbe: FARBE.ohne },
          { n: k.eingekauft, farbe: FARBE.eingekauft },
        ], k.gesamt, profilMax, k.gesamt ? String(k.gesamt) : "", k.label.slice(0, 5), i === profilKohorten.length - 1)).join("")
      }</tr></table>`,
      `${profilSumme((k) => k.gesamt)} ${wort(profilSumme((k) => k.gesamt), "Profil", "Profile")} in ${profilKohorten.length} Tagen: ${profilSumme((k) => k.google)} über Google, `
        + `${profilSumme((k) => k.facebook)} über Facebook/Instagram, ${profilSumme((k) => k.ohne)} ohne Werbung`
        + `${mitProfilEinkauf ? `, ${profilSumme((k) => k.eingekauft)} eingekauft` : ""}. Ein Profil zählt am Tag, an dem es ausgefüllt wurde, auch wenn die Anfrage älter ist.`,
    );
  /* Registry #183 (Martin 03.12.2026): „Verlauf von Leads, die über Social Media reinkommen … im Diagramm geteilt nach
     Instagram und Facebook“. Eine Person zählt am Tag ihres ersten Auftretens (Formular oder Kostenrechner). */
  const socialFarbe = { facebook: "#4267B2", instagram: FARBE.facebook, unbekannt: "#F0ABD8" };
  const socialMax = Math.max(1, ...socialTage.map((k) => k.gesamt));
  const socialSumme = (f: (k: SocialTag) => number) => socialTage.reduce((s, k) => s + f(k), 0);
  const sGesamt = socialSumme((k) => k.gesamt);
  const sUnbekannt = socialSumme((k) => k.unbekannt);
  const chartSocial = socialFehler
    ? diagrammKarte("Leads über Facebook &amp; Instagram je Tag", "", `<p style="margin:0 4px;font-size:12px;color:${FARBE.schlecht};">Nicht lesbar: ${esc(socialFehler)}</p>`, "")
    : socialTage.length === 0 ? "" : diagrammKarte(
      "Leads über Facebook &amp; Instagram je Tag",
      [legendePunkt(socialFarbe.facebook, "Facebook"), legendePunkt(socialFarbe.instagram, "Instagram"),
        ...(sUnbekannt > 0 ? [legendePunkt(socialFarbe.unbekannt, "nicht zuzuordnen")] : [])].join("&nbsp;&nbsp;"),
      `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
        socialTage.map((k, i) => saeule([
          { n: k.facebook, farbe: socialFarbe.facebook },
          { n: k.instagram, farbe: socialFarbe.instagram },
          { n: k.unbekannt, farbe: socialFarbe.unbekannt },
        ], k.gesamt, socialMax, k.gesamt ? String(k.gesamt) : "", k.label.slice(0, 5), i === socialTage.length - 1)).join("")
      }</tr></table>`,
      `${sGesamt} ${wort(sGesamt, "Lead", "Leads")} in ${socialTage.length} Tagen: ${socialSumme((k) => k.facebook)} Facebook, `
        + `${socialSumme((k) => k.instagram)} Instagram${sUnbekannt > 0 ? `, ${sUnbekannt} nicht zuzuordnen` : ""}. `
        + `Bis zum Kostenrechner kamen ${socialSumme((k) => k.rechner + k.profil)}, bis zum Patientenprofil ${socialSumme((k) => k.profil)} `
        + `(Facebook ${socialSumme((k) => k.profilFacebook)}, Instagram ${socialSumme((k) => k.profilInstagram)}). `
        + `Lead = Formular in der Anzeige oder Kostenrechner über Facebook/Instagram; jede Person zählt einmal, am Tag, an dem sie zuerst kam.`
        + (sUnbekannt > 0 ? ` Nicht zuzuordnen = Kostenrechner ohne Formular, dessen Link die Plattform nicht nennt (Klick-Anzeigen bis 03.12.: Facebook und Instagram hatten dasselbe Kennzeichen; seit 03.12. setzt Meta „fb“ oder „ig“ ein).` : ""),
    );
  const besMax = Math.max(1, ...besucherKohorten.map((k) => k.besucher));
  const besGes = besucherKohorten.reduce((s, k) => s + k.besucher, 0);
  const besAds = besucherKohorten.reduce((s, k) => s + k.ausAds, 0);
  const chartBesucher = besucherKohorten.length === 0 ? "" : diagrammKarte(
    "Besucher je Tag",
    `${legendePunkt(FARBE.google, "über Google-Anzeigen (unten)")}&nbsp;&nbsp;${legendePunkt(FARBE.balkenLeise, "übrige")}`,
    `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
      besucherKohorten.map((k, i) => saeule([
        { n: k.ausAds, farbe: FARBE.google },
        { n: Math.max(0, k.besucher - k.ausAds), farbe: FARBE.balkenLeise },
      ], k.besucher, besMax, k.besucher ? String(k.besucher) : "", k.label.slice(0, 5), i === besucherKohorten.length - 1)).join("")
    }</tr></table>`,
    `${besAds} von ${besGes} Besuchern kamen über Google-Anzeigen (${besGes > 0 ? Math.round((besAds / besGes) * 100) : 0}&nbsp;%). Gezählt werden alle Besucher, auch ohne Cookie-Einwilligung, ohne interne Besuche.`,
  );
  const tage14 = [...(prevPeriod?.days ?? [])].reverse().concat([...period.days].reverse());
  const convTage = tage14.map((d) => {
    const kb = besucherKohorten.find((k) => k.label === d.label.slice(0, 6));
    const bes = kb ? kb.besucher : d.stats.visitors;
    return { label: d.label.slice(0, 5), quote: bes > 0 ? (d.stats.wizardCompleted / bes) * 100 : 0 };
  });
  const mitQuote = convTage.filter((c) => c.quote > 0).length;
  const convSchnitt = mitQuote > 0 ? convTage.reduce((s, c) => s + c.quote, 0) / mitQuote : 0;
  const convMax = Math.max(1, ...convTage.map((c) => c.quote));
  const chartConv = convTage.length === 0 ? "" : diagrammKarte(
    "Besucher, die eine Anfrage stellen",
    `Prozent je Tag &middot; kräftig = über dem Schnitt der ${convTage.length} Tage (${zahl(convSchnitt, 1)}&nbsp;%)`,
    `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${
      convTage.map((c, i) => saeule([{ n: c.quote, farbe: i === convTage.length - 1 ? FARBE.tinte : c.quote >= convSchnitt ? "#6B7280" : FARBE.balkenLeise }],
        c.quote, convMax, c.quote > 0 ? zahl(c.quote, c.quote < 10 ? 1 : 0) : "", c.label, i === convTage.length - 1)).join("")
    }</tr></table>`,
    "",
  );

  // ── Notizen der Agenten ────────────────────────────────────────────────
  const notizen = agentNotes?.notes ?? [];
  const notizenHtml = `
  <tr><td style="padding:0 0 10px;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${FARBE.karte};border:1px solid ${FARBE.rand};border-radius:14px;">
      <tr><td style="padding:16px 16px 10px;">
        <p style="margin:0 0 8px;font-size:15px;font-weight:600;color:${FARBE.tinte};">Notizen der Agenten</p>
        ${notizen.length === 0 ? `<p style="margin:0 0 6px;font-size:13px;color:${FARBE.blass};">Keine Notizen für diesen Tag.</p>`
          : notizen.map((x) => `<p style="margin:0 0 8px;font-size:13px;line-height:1.55;color:${FARBE.text};"><span style="display:inline-block;padding:1px 7px;background:${FARBE.linie};border-radius:6px;font-size:10px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${FARBE.leise};">${esc(x.source)}</span>&nbsp; ${esc(x.note)}</p>`).join("")}
        ${agentNotes?.error ? `<p style="margin:4px 0 0;font-size:11px;color:${FARBE.schlecht};">Notizen nicht lesbar: ${esc(agentNotes.error)}</p>` : ""}
      </td></tr>
    </table>
  </td></tr>`;

  const subject = `${mailAlarm || buchungAlarm || uploadAlarm ? "🚨 " : ""}📊 Primundus Daily — ${yesterdayLabel} · ${anfragenY} ${wort(anfragenY, "Anfrage", "Anfragen")} · ${profileY} ${wort(profileY, "Profil", "Profile")} · ${verdict.wort} ${trend.pfeil}`;

  const html = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Primundus Daily</title>
</head>
<body style="margin:0;padding:0;background:${FARBE.grund};">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${FARBE.grund};">
<tr><td align="center" style="padding:20px 12px 40px;">
<table width="600" cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:600px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${FARBE.tinte};">
  <tr><td style="padding:0 2px 14px;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>
      <td style="font-size:20px;font-weight:700;letter-spacing:-0.01em;color:${FARBE.tinte};">Primundus Daily</td>
      <td align="right" style="font-size:13px;color:${FARBE.leise};">${mitWochentag(yesterdayLabel)}</td>
    </tr></table>
    <p style="margin:8px 0 0;font-size:13px;line-height:1.6;color:${FARBE.text};">
      <span style="display:inline-block;padding:2px 9px;background:${verdict.grund};border-radius:999px;font-size:12px;font-weight:600;color:${verdict.farbe};">${verdict.wort}</span>
      &nbsp;Trend <strong style="color:${trend.farbe};">${trend.pfeil} ${trend.text}</strong> &middot; ${besucherY} Besucher (Ø ${zahl(besucherAvg)})
    </p>
    ${gesundZeilen.length ? `<p style="margin:4px 0 0;font-size:11.5px;color:${FARBE.blass};">${gesundZeilen.join(" &middot; ")}</p>` : ""}
  </td></tr>
  ${alarmeHtml}
  ${abschnitt("Gestern auf einen Blick")}
  ${karteAlle}
  ${karteGoogle}
  ${karteFacebook}
  ${karteOhne}
  ${karteEinkauf}
  ${fussnote(summenText)}
  ${summenWarnung}
  ${abschnitt("Aufteilung je Kanal")}
  ${facebookWeg}
  ${googleWeg}
  ${abschnitt(`Verlauf ${Math.max(leadKohorten.length, besucherKohorten.length) || 14} Tage`)}
  ${chartAnfragen}
  ${chartProfile}
  ${chartSocial}
  ${chartBesucher}
  ${chartConv}
  ${notizenHtml}
  <tr><td align="center" style="padding:14px 0 0;">
    <a href="${siteUrl}/admin/leads" style="display:inline-block;background:${FARBE.tinte};color:#FFFFFF;padding:12px 24px;text-decoration:none;border-radius:10px;font-size:13px;font-weight:600;">Anfragen im Admin öffnen</a>
  </td></tr>
  <tr><td align="center" style="padding:14px 0 0;">
    <p style="margin:0;font-size:11px;line-height:1.6;color:${FARBE.blass};">${totalLeads} Anfragen insgesamt &middot; ${bookedCustomers} Kunden gebucht &middot; ${totalBookings} Buchungen<br>Testanfragen sind überall herausgefiltert.</p>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  // ── Textfassung ────────────────────────────────────────────────────────
  const mz = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;
  const tKosten = (k: number | null, p: number | null, fehler: string) => (k === null ? fehler : `${euroText(k)} (${period.tage} T: ${euroText(p ?? 0)})`);
  const tJe = (k: number | null, n: number) => (k === null || n <= 0 ? "–" : euroText(k / n));
  const tZeile = (name: string, k: number | null, p: number | null, fehler: string, y: KanalZahlen, pp: KanalZahlen) =>
    `  ${name}\n    Kosten ${tKosten(k, p, fehler)}\n    ${mz(y.anfragen, "Anfrage", "Anfragen")} (${tJe(k, y.anfragen)} je Anfrage) · ${mz(y.profile, "Profil", "Profile")} (${tJe(k, y.profile)} je Profil)`
    + `\n    ${period.tage} Tage: ${mz(pp.anfragen, "Anfrage", "Anfragen")} (${tJe(p, pp.anfragen)}) · ${mz(pp.profile, "Profil", "Profile")} (${tJe(p, pp.profile)})`;
  const text = `Primundus Daily — ${mitWochentag(yesterdayLabel)}

${verdict.emoji} ${verdict.wort} · Trend ${trend.pfeil} ${trend.text.replace(/&nbsp;/g, " ")} · ${besucherY} Besucher (Ø ${zahl(besucherAvg)})
${mailAlarm ? `🚨 Mail-System: ${mailHealth!.failed24h} fehlgeschlagen (24 h), ${mailHealth!.overduePending} überfällig\n` : ""}${buchungHealth ? (buchungHealth.error ? `🚨 Buchungs-Check nicht lesbar: ${buchungHealth.error}\n` : buchungHealth.offen > 0 ? `🚨 Buchung nicht in Mamamia sichtbar: ${buchungHealth.offen} offen\n` : `Buchungs-Check: 0 offen.\n`) : ""}${uploadHealth ? `${uploadAlarm ? "🚨 " : ""}${uploadZeile}\n` : ""}
GESTERN AUF EINEN BLICK
  Alle Kanäle: ${anfragenY} ${wort(anfragenY, "Anfrage", "Anfragen")} (Ø ${zahl(anfragenAvg, 1)}), ${profileY} ${wort(profileY, "Profil", "Profile")}
    Werbung ${werbungVollstaendig ? `${euroText(werbungY)} (${period.tage} T: ${euroText(werbungP)}) · ${tJe(werbungY, werbeAnfragenY)} je Anfrage aus Werbung (${werbeAnfragenY}) · ${tJe(werbungY, werbeProfileY)} je Profil aus Werbung (${werbeProfileY})` : `unvollständig (${googleY === null ? "Google " : ""}${metaY === null ? "Meta " : ""}nicht lesbar)`}
${tZeile("Google-Anzeigen", googleY, googleP, "nicht lesbar", kanalG, periodeG)}
${tZeile("Facebook & Instagram", metaY, metaP, `nicht lesbar${meta?.error ? ` (${meta.error.slice(0, 80)})` : ""}`, kanalF, periodeF)}
  Ohne Werbung
    ${mz(kanalO.anfragen, "Anfrage", "Anfragen")} · ${mz(kanalO.profile, "Profil", "Profile")} · ${period.tage} Tage: ${mz(periodeO.anfragen, "Anfrage", "Anfragen")} · ${mz(periodeO.profile, "Profil", "Profile")}
${mitEinkauf ? `${tZeile("Eingekaufte Leads (Portale)", einkaufY, einkaufP, "", kanalE, periodeE)}\n` : ""}  Summe: ${summenFormel(werteA, anfragenY)} ${wort(anfragenY, "Anfrage", "Anfragen")}, ${summenFormel(werteP, profileY)} ${wort(profileY, "Profil", "Profile")}${summenOk ? "" : "  ⚠️ geht nicht auf, Zählung prüfen"}

${fb && !fb.error ? `FACEBOOK & INSTAGRAM: VOM KONTAKT ZUM PROFIL (gestern / ${period.tage} Tage)
  Weg 1: Formular in der Anzeige
    Kontakte                     ${fb.gestern.kontakte} / ${fb.periode.kontakte}
    → Kostenrechner ausgefüllt   ${fb.gestern.weg1Anfragen} / ${fb.periode.weg1Anfragen}
    → Patientenprofil            ${fb.gestern.weg1Profile} / ${fb.periode.weg1Profile}
  Weg 2: Klick auf Anzeige oder Beitrag
    Kostenrechner ausgefüllt     ${fb.gestern.weg2Anfragen} / ${fb.periode.weg2Anfragen}
    → Patientenprofil            ${fb.gestern.weg2Profile} / ${fb.periode.weg2Profile}
` : fb?.error ? `FACEBOOK & INSTAGRAM: Zahlen nicht lesbar: ${fb.error}\n` : ""}
GOOGLE-ANZEIGEN: VOM KLICK ZUM PROFIL (gestern / ${period.tage} Tage)
${klicksY === undefined ? "" : `  Klicks auf Anzeigen           ${klicksY} / ${klicksP ?? "–"}\n`}  → Kostenrechner ausgefüllt     ${kanalG.anfragen} / ${periodeG.anfragen}
  → Patientenprofil              ${kanalG.profile} / ${periodeG.profile}

ANFRAGEN JE TAG (Google / Facebook / ohne Werbung${leadKohorten.some((k) => (k.eingekauft ?? 0) > 0) ? " / eingekauft" : ""} = gesamt)
${leadKohorten.map((k) => `  ${k.label}  ${k.google ?? 0} / ${k.facebook ?? 0} / ${k.ohne ?? 0}${leadKohorten.some((x) => (x.eingekauft ?? 0) > 0) ? ` / ${k.eingekauft ?? 0}` : ""} = ${k.leads}`).join("\n")}

${profilFehler ? `PATIENTENPROFILE JE TAG: nicht lesbar: ${profilFehler}
` : profilKohorten.length === 0 ? "" : `PATIENTENPROFILE JE TAG, am Tag des Ausfüllens (Google / Facebook / ohne Werbung${mitProfilEinkauf ? " / eingekauft" : ""} = gesamt)
${profilKohorten.map((k) => `  ${k.label}  ${k.google} / ${k.facebook} / ${k.ohne}${mitProfilEinkauf ? ` / ${k.eingekauft}` : ""} = ${k.gesamt}`).join("\n")}
`}
${socialFehler ? `LEADS ÜBER FACEBOOK & INSTAGRAM JE TAG: nicht lesbar: ${socialFehler}\n` : socialTage.length === 0 ? "" : `LEADS ÜBER FACEBOOK & INSTAGRAM JE TAG, am Tag des ersten Kontakts (Facebook / Instagram / nicht zuzuordnen = gesamt; davon Profil)
${socialTage.map((k) => `  ${k.label}  ${k.facebook} / ${k.instagram} / ${k.unbekannt} = ${k.gesamt}; Profil ${k.profil}`).join("\n")}
`}
BESUCHER JE TAG (über Google-Anzeigen / gesamt)
${besucherKohorten.map((k) => `  ${k.label}  ${String(k.ausAds).padStart(3)} / ${String(k.besucher).padStart(3)}`).join("\n")}

${notizen.length ? "NOTIZEN DER AGENTEN\n" + notizen.map((n) => `  [${n.source}] ${n.note}`).join("\n") + "\n" : ""}
Admin: ${siteUrl}/admin/leads
`;

  return { subject, html, text };
}
