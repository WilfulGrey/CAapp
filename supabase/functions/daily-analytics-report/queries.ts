// SQL-Helper für den daily-analytics-report. Alle Queries laufen auf den
// Tabellen analytics_sessions / analytics_events / leads / lead_events.
// Zeitraum wird via Berlin-Tagesgrenzen berechnet (Helper unten).

import { type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { isRealLead, istTestAnfrage } from "../_shared/echterLead.ts";

// Test-Lead-Filter: gleicher Set wie das Live-Dashboard (/api/analytics/stats).
// Wendet sich auf vorname / nachname / email an, damit interne QA-Submits
// (z.B. m.kepinski+test...@mamamia.app, *example.com, *mailinator.com) nicht
// die echten Conversion-Zahlen verfälschen.
/**
 * Einkaufspreis je Portal, NETTO in Euro (Martin, 05.09.2026).
 *
 * Eine Stelle — hier aendern genuegt. Portale ohne Eintrag werden gezaehlt,
 * kosten in der Rechnung aber 0 und tauchen in `portaleOhnePreis` auf, damit
 * ein fehlender Preis auffaellt statt die Kosten still zu druecken.
 */
export const PORTAL_PREISE: Record<string, number> = {
  "pflegehilfe.org": 37,
  "pflege-helfer24.de": 50,
  // Vermittler: die Anfrage kostet nichts, die Provision faellt erst mit dem
  // Auftrag an. Der Eintrag MUSS existieren — sonst landet Pflegena taeglich
  // in `portaleOhnePreis` und der Report meldet einen Fehler, den es nicht gibt.
  "pflegena.com": 0,
};

/** Kennen wir den Einkaufspreis dieses Portals? 0 zaehlt als bekannt. */
export function portalPreisBekannt(source: string | null | undefined): boolean {
  const s = String(source ?? "").toLowerCase();
  if (!s.startsWith("portal:")) return false;
  return s.slice("portal:".length) in PORTAL_PREISE;
}

/** "portal:pflegehilfe.org" → 37 (0, wenn der Preis fehlt). */
export function portalPreis(source: string | null | undefined): number {
  const s = String(source ?? "").toLowerCase();
  if (!s.startsWith("portal:")) return 0;
  return PORTAL_PREISE[s.slice("portal:".length)] ?? 0;
}

// Regel für echte Anfragen: EINE Stelle für Morgenbericht und Google-Upload (Registry #200).
export { isRealLead };

/* Registry #179 (Martin 01.12.2026: „in beiden Mails gleich zählen“): Kanal einer Anfrage, dieselbe Regel wie
   die Leiter im Morgenbericht (seo-reports/morgenbericht.py, kanal_von). utm_source Facebook/Instagram zuerst,
   sonst Google-Klick-Kennung, sonst ohne Werbung. */
export type Kanal = "google" | "facebook" | "ohne";
export function kanalVon(l: { utm_source?: string | null; gclid?: string | null; gbraid?: string | null; wbraid?: string | null }): Kanal {
  if (istFacebookQuelle(l.utm_source)) return "facebook";
  if (l.gclid || l.gbraid || l.wbraid) return "google";
  return "ohne";
}

export interface DailyStats {
  visitors: number;            // Unique analytics_sessions
  wizardStarted: number;       // Sessions mit mind. einem step_view-Event
  wizardCompleted: number;     // Leads angelegt + isRealLead() (= Step 9 submitted ohne Tests)
  /** Alle Leads im Zeitraum — inkl. Test-Vornamen/-Emails. Wird im Funnel
   *  als Brücke zwischen "Step 9 viewed" und "echte Leads" gebraucht,
   *  damit der Test-Split sichtbar ist und 15 → 2 nicht magisch wirkt. */
  wizardCompletedIncludingTests: number;
  /** Davon selbst erzeugt (Formular/Chat) — die Zahl, an der Werbung gemessen wird. */
  leadsEigene: number;
  /** Davon eingekauft (`source` = "portal:…"). */
  leadsEingekauft: number;
  /** Patientenprofile aus eigenen Leads, gezählt am Tag des Ausfüllens (Registry #183). */
  profileEigene: number;
  /** Patientenprofile aus eingekauften Leads. */
  profileEingekauft: number;
  /** Einkaufskosten des Tages, netto in Euro (Summe der Portalpreise). */
  kostenEingekauft: number;
  /** Portale ohne hinterlegten Preis — Hinweis statt stiller Null. */
  portaleOhnePreis: string[];
  /** Registry #183 (Martin 03.12.2026): Patientenprofile, die an DIESEM Tag ausgefüllt wurden (erstes
   *  patient_data_saved je Lead), auch zu älteren Anfragen. #179 zählte sie am Tag der Anfrage; dadurch fiel ein
   *  Profil, das erst nach dem Versand des Berichts kam (Beispiel 02.12.2026: Anfrage 01.12. abends, Profil 02.12. nachmittags), aus jedem
   *  Bericht heraus. */
  patientDataSaved: number;
  /** Registry #179: eigene Anfragen über Google-Anzeigen (Klick-Kennung); Profile (#183) am Tag des Ausfüllens. */
  googleLeads: number;
  googleProfile: number;
  /** Registry #182: Anfragen über Facebook/Instagram (utm_source) und ohne Werbung, je mit Profil.
   *  google + facebook + ohne = leadsEigene, Profile ebenso = profileEigene (Test sichert das ab).
   *  Profile je Kanal zählen am Tag des Ausfüllens, der Kanal kommt von der Anfrage (Registry #183). */
  facebookLeads: number;
  facebookProfile: number;
  ohneLeads: number;
  ohneProfile: number;
  caregiverInvited: number;    // lead_events.caregiver_invited
  interestShown: number;       // lead_events.caregiver_interest_shown
  applicationReceived: number; // lead_events.application_received
  bookings: number;            // lead_events.application_accepted_internal
  deviceMobile: number;
  deviceDesktop: number;
  deviceTablet: number;
  sourceDirect: number;
  sourceReferral: number;
  // Funnel: Anzahl unique sessions, die step N gesehen haben (1..10)
  funnelStepViewed: Record<number, number>;
  /** Sessions je CTA, die den Wizard geöffnet haben (wizard_opened.source).
   *  Die Kennung wurde seit dem 18.08. aufgezeichnet, aber nirgends gezeigt. */
  wizardOpenedBySource: Record<string, number>;
  /** Echte Leads je Herkunfts-SEITE (`leads.source`): 'rechner' = Formular
   *  auf dem Kostenrechner, 'pria-chat' = Voll-Chat auf /sofortangebot.
   *  Andere Dimension als wizardOpenedBySource (das ist der KNOPF, dies ist
   *  die SEITE). Leads vor dem 27.08.2026 tragen alle 'rechner', weil die
   *  Quelle bis dahin hart gesetzt wurde — ältere Zeiträume zeigen deshalb
   *  keinen echten Split. */
  leadsBySource: Record<string, number>;
  /** Besucher je Landingpage — trennt die Test-Varianten (siehe oben). */
  besucherJeSeite: Record<string, number>;
}

/**
 * Berechnet Start/End-ISO-Strings für den Berlin-Tag „heute − daysAgo".
 * Robust gegen DST (Sommer/Winter) — Offset wird aus einer UTC-Probe
 * Mitternacht auf dem Zieltag abgeleitet.
 */
export function berlinDayRange(daysAgo: number): { start: string; end: string; label: string; iso: string } {
  const now = new Date();
  const todayBerlin = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const [y, m, d] = todayBerlin.split("-").map(Number);

  // UTC Date für den Berlin-Zieltag (Mittag, um DST-Edges zu meiden).
  const target = new Date(Date.UTC(y, m - 1, d - daysAgo));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth();
  const td = target.getUTCDate();

  // Berlin-Offset für diesen Tag bestimmen: format eine UTC-Mittag-Date in
  // Berlin und schau, welche Stunde rauskommt.
  const probe = new Date(Date.UTC(ty, tm, td, 12, 0, 0));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(probe);
  const berlinHour = parseInt(parts.find((p) => p.type === "hour")!.value, 10);
  const offsetHours = berlinHour - 12; // 1 (CET) oder 2 (CEST)

  const startUTC = new Date(Date.UTC(ty, tm, td, -offsetHours, 0, 0));
  const endUTC = new Date(startUTC.getTime() + 24 * 60 * 60 * 1000);

  const isoDateStr = `${ty}-${String(tm + 1).padStart(2, "0")}-${String(td).padStart(2, "0")}`;
  const label = `${String(td).padStart(2, "0")}.${String(tm + 1).padStart(2, "0")}.${ty}`;

  return {
    start: startUTC.toISOString(),
    end: endUTC.toISOString(),
    label,
    iso: isoDateStr,
  };
}

/**
 * Liefert alle Tageskennzahlen für ein gegebenes Berlin-Datum (start..end-Strings).
 * Die Lead-Filter „test"-Vornamen/-Nachnamen/-Emails werden hier nicht angewandt
 * (anders als im Live-Dashboard) — kommt eventuell später dazu, fürs erste
 * sehen wir die Roh-Zahlen.
 */
/** Lead-IDs mit Ereignis patient_data_saved (egal wann), in Stücken — PostgREST schneidet bei 1.000 Zeilen. */
export async function profilLeadIdsVon(supabase: SupabaseClient, ids: string[]): Promise<Set<string>> {
  const mitProfil = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const teil = ids.slice(i, i + 200);
    const { data: ev, error } = await supabase
      .from("lead_events").select("lead_id").eq("event_type", "patient_data_saved").in("lead_id", teil);
    if (error) throw new Error(`lead_events (Profile): ${error.message}`);
    for (const e of ev ?? []) mitProfil.add(String((e as { lead_id: string }).lead_id));
  }
  return mitProfil;
}

/* ── Profile am Tag des Ausfüllens (Registry #183, Martin 03.12.2026) ─────────────────
   Ein am Vortag ausgefülltes Profil fehlte im Bericht; „es fehlt mir die Verteilung, wie viele Patientenprofile
   täglich reinkommen." Ein Profil zählt am Berliner Tag seines ERSTEN patient_data_saved
   (späteres Speichern ist Bearbeiten, kein neues Profil), der Kanal kommt von der Anfrage (kanalVon). */
export interface ProfilEingang {
  leadId: string;
  /** Zeitpunkt des ersten Speicherns. */
  zeit: string;
  lead: { id: string; created_at: string; source?: string | null; utm_source?: string | null; utm_medium?: string | null;
    gclid?: string | null; gbraid?: string | null; wbraid?: string | null; email?: string | null;
    vorname?: string | null; nachname?: string | null; ist_test?: boolean | null };
}

/** Rein: frühestes Speichern je Lead im Fenster; Leads, die schon vorher gespeichert hatten, fallen heraus. */
export function erstesSpeichernImFenster(
  ereignisse: Array<{ lead_id: string; created_at: string }>,
  schonVorher: Set<string>,
): Map<string, string> {
  const erstes = new Map<string, string>();
  for (const e of ereignisse) {
    const id = String(e.lead_id);
    if (schonVorher.has(id)) continue;
    const bisher = erstes.get(id);
    if (!bisher || new Date(e.created_at).getTime() < new Date(bisher).getTime()) erstes.set(id, e.created_at);
  }
  return erstes;
}

export type ProfilKanal = Kanal | "eingekauft";
export function profilKanal(lead: ProfilEingang["lead"]): ProfilKanal {
  if (String(lead.source ?? "").toLowerCase().startsWith("portal:")) return "eingekauft";
  return kanalVon(lead);
}

/** Rein: Profile je Kanal. google + facebook + ohne + eingekauft = Anzahl der Eingänge. */
export function profileJeKanal(eingaenge: ProfilEingang[]): Record<ProfilKanal, number> {
  const n: Record<ProfilKanal, number> = { google: 0, facebook: 0, ohne: 0, eingekauft: 0 };
  for (const e of eingaenge) n[profilKanal(e.lead)]++;
  return n;
}

/** Erste Profile zwischen `von` und `bis` mit der Anfrage dazu, Testleads heraus. */
export async function fetchProfilEingaenge(supabase: SupabaseClient, von: string, bis: string): Promise<ProfilEingang[]> {
  const SEITE = 1000;
  const ereignisse: Array<{ lead_id: string; created_at: string }> = [];
  for (let ab = 0; ; ab += SEITE) {
    const { data, error } = await supabase
      .from("lead_events").select("lead_id, created_at").eq("event_type", "patient_data_saved")
      .gte("created_at", von).lt("created_at", bis).order("created_at").range(ab, ab + SEITE - 1);
    if (error) throw new Error(`lead_events (Profile im Zeitraum): ${error.message}`);
    const teil = (data ?? []) as Array<{ lead_id: string; created_at: string }>;
    ereignisse.push(...teil);
    if (teil.length < SEITE) break;
  }
  const ids = [...new Set(ereignisse.map((e) => String(e.lead_id)))];
  const schonVorher = new Set<string>();
  const leads = new Map<string, ProfilEingang["lead"]>();
  for (let i = 0; i < ids.length; i += 200) {
    const teil = ids.slice(i, i + 200);
    const { data: frueher, error: fErr } = await supabase
      .from("lead_events").select("lead_id").eq("event_type", "patient_data_saved").lt("created_at", von).in("lead_id", teil);
    if (fErr) throw new Error(`lead_events (Profile vorher): ${fErr.message}`);
    for (const e of frueher ?? []) schonVorher.add(String((e as { lead_id: string }).lead_id));
    const { data: zeilen, error: lErr } = await supabase
      .from("leads")
      .select("id, created_at, source, utm_source, utm_medium, gclid, gbraid, wbraid, email, vorname, nachname, ist_test")
      .in("id", teil);
    if (lErr) throw new Error(`leads (Profile): ${lErr.message}`);
    for (const l of zeilen ?? []) leads.set(String((l as { id: string }).id), l as ProfilEingang["lead"]);
  }
  const eingaenge: ProfilEingang[] = [];
  for (const [leadId, zeit] of erstesSpeichernImFenster(ereignisse, schonVorher)) {
    const lead = leads.get(leadId);
    if (!lead || lead.ist_test || !isRealLead(lead)) continue;
    eingaenge.push({ leadId, zeit, lead });
  }
  return eingaenge;
}

export interface ProfilKohorte {
  /** TT.MM. */
  label: string;
  /** YYYY-MM-DD (Berlin) */
  iso: string;
  gesamt: number;
  google: number;
  facebook: number;
  ohne: number;
  eingekauft: number;
}

/** Rein: Eingänge nach Berliner Tag und Kanal, leere Tage bleiben stehen. */
export function profileJeTag(eingaenge: ProfilEingang[], tage: Array<{ label: string; iso: string }>): ProfilKohorte[] {
  const ergebnis = tage.map((t) => ({ label: t.label, iso: t.iso, gesamt: 0, google: 0, facebook: 0, ohne: 0, eingekauft: 0 }));
  const nachIso = new Map(ergebnis.map((k) => [k.iso, k]));
  for (const e of eingaenge) {
    const iso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date(e.zeit));
    const k = nachIso.get(iso);
    if (!k) continue;
    k.gesamt++;
    k[profilKanal(e.lead)]++;
  }
  return ergebnis;
}

export async function fetchProfilKohorten(supabase: SupabaseClient, daysBack: number): Promise<ProfilKohorte[]> {
  const tage: Array<{ label: string; iso: string }> = [];
  for (let i = daysBack; i >= 1; i--) {
    const r = berlinDayRange(i);
    tage.push({ label: r.label.slice(0, 6), iso: r.iso });
  }
  const eingaenge = await fetchProfilEingaenge(supabase, berlinDayRange(daysBack).start, berlinDayRange(1).end);
  return profileJeTag(eingaenge, tage);
}

export async function fetchDailyStats(
  supabase: SupabaseClient,
  start: string,
  end: string,
): Promise<DailyStats> {
  // 1) Sessions (Besucher) + Devices + Quellen
  const { data: sessions, error: sErr } = await supabase
    .from("analytics_sessions")
    .select("id, device_type, referrer, landing_page")
    .gte("started_at", start)
    .lt("started_at", end);
  if (sErr) throw new Error(`analytics_sessions: ${sErr.message}`);

  const visitors = sessions?.length ?? 0;
  let deviceMobile = 0, deviceDesktop = 0, deviceTablet = 0;
  let sourceDirect = 0, sourceReferral = 0;
  /* Besucher je Landingpage — die drei Test-Varianten (Martin, 27.08.):
     "/" = Formular ohne Chat, "/kosten-berechnen" = Formular + Pria-Float,
     "/sofortangebot" = Voll-Chat. Ohne diese Zeile sieht der Report zwar
     die Leads je Variante, aber nicht, wie viele Besucher dafür nötig
     waren — und genau das ist der Vergleich. */
  const besucherJeSeite: Record<string, number> = {};
  for (const s of sessions ?? []) {
    const dev = (s as any).device_type;
    if (dev === "mobile") deviceMobile++;
    else if (dev === "tablet") deviceTablet++;
    else deviceDesktop++;
    const ref = (s as any).referrer;
    if (!ref || ref === "") sourceDirect++;
    else sourceReferral++;
    const seite = String((s as any).landing_page ?? "").trim() || "/";
    besucherJeSeite[seite] = (besucherJeSeite[seite] ?? 0) + 1;
  }

  // 2) Wizard-Events (step_view) für den Funnel + Wizard-Started
  const { data: events, error: eErr } = await supabase
    .from("analytics_events")
    .select("session_id, event_name, event_data")
    .eq("event_type", "wizard")
    .gte("created_at", start)
    .lt("created_at", end);
  if (eErr) throw new Error(`analytics_events: ${eErr.message}`);

  const startedSessions = new Set<string>();
  const funnelStepViewed: Record<number, number> = {};
  const stepViewSessions: Record<number, Set<string>> = {};
  /* Welcher CTA den Wizard geöffnet hat. Sieben Knöpfe auf der Rechner-Seite
     (hero_cta, ablauf, voraussetzungen, leistungen, vergleich, final_cta,
     hilfe_dialog) plus der Direkteinstieg vom Apex per ?start=1&src=apex-*.
     Gezählt werden SESSIONS, nicht Klicks: wer zweimal öffnet, ist ein
     Interessent, nicht zwei. */
  const openedSessions: Record<string, Set<string>> = {};
  for (const e of events ?? []) {
    const ev = e as any;
    if (ev.event_name === "wizard_opened") {
      const quelle = typeof ev.event_data?.source === "string" && ev.event_data.source
        ? String(ev.event_data.source).slice(0, 40)
        : "unbekannt";
      (openedSessions[quelle] ??= new Set()).add(ev.session_id);
    }
    if (ev.event_name === "step_view") {
      startedSessions.add(ev.session_id);
      const step: unknown = ev.event_data?.step;
      if (typeof step === "number") {
        (stepViewSessions[step] ??= new Set()).add(ev.session_id);
      }
    }
  }
  // Wizard hat 9 Schritte (siehe MultiStepForm.totalSteps + template.ts
  // TOTAL_STEPS). Schritt 10 existiert nicht mehr — bis n<=10 zu zählen war
  // historisches Artefakt aus der Zeit mit care_start_timing.
  for (let n = 1; n <= 9; n++) {
    funnelStepViewed[n] = stepViewSessions[n]?.size ?? 0;
  }
  const wizardStarted = startedSessions.size;
  const wizardOpenedBySource: Record<string, number> = {};
  for (const [quelle, sessions] of Object.entries(openedSessions)) {
    wizardOpenedBySource[quelle] = sessions.size;
  }

  // 3) Wizard abgeschlossen = Leads angelegt im Zeitraum.
  // Test-Leads (m.kepinski+test*@mamamia.app, *example.com, etc.)
  // werden über isRealLead() rausgefiltert, damit interne QA die
  // echten Conversion-Zahlen nicht verfälscht.
  const { data: leadsInPeriod, error: lErr } = await supabase
    .from("leads")
    .select("id, email, vorname, nachname, source, ist_test, utm_source, gclid, gbraid, wbraid")
    .gte("created_at", start)
    .lt("created_at", end);
  if (lErr) throw new Error(`leads: ${lErr.message}`);
  const wizardCompletedIncludingTests = leadsInPeriod?.length ?? 0;
  /* Testleads: seit 05.09.2026 entscheidet das ausdrueckliche Kennzeichen
     `leads.ist_test` (im Admin setzbar und zuruecknehmbar). isRealLead() bleibt
     als Netz fuer Altbestand ohne Kennzeichen — es RAET am Namen und uebersah
     damit z. B. E2E-Laeufe ohne das Wort "test". */
  const echteLeads = (leadsInPeriod ?? []).filter((l) => !(l as { ist_test?: boolean }).ist_test && isRealLead(l));
  const wizardCompleted = echteLeads.length;

  /* Eingekaufte Leads getrennt ausweisen (Martin, 05.09.2026: „wir kaufen ja
     leads ein, daher muessen wir die eingekauften trennen … wir muessen fuer
     unsere zahlen wissen, wie viele von uns und wie viele eingekaufte").

     Eingekauft = `source` beginnt mit "portal:" (pflegehilfe.org, pflegebund.eu).
     Der Unterschied ist nicht kosmetisch: Werbeausgaben erzeugen ausschliesslich
     EIGENE Leads. Wer die eingekauften mitzaehlt, rechnet sich die Kosten je
     Lead zu guenstig. */
  const istEingekauft = (l: unknown) =>
    String((l as { source?: string | null }).source ?? "").toLowerCase().startsWith("portal:");
  const leadsEingekauft = echteLeads.filter(istEingekauft).length;
  const leadsEigene = wizardCompleted - leadsEingekauft;

  // Herkunft NUR aus echten Leads — sonst färben Test-Anfragen den Split.
  const leadsBySource: Record<string, number> = {};
  for (const l of echteLeads) {
    const quelle = String((l as any).source ?? "").trim() || "unbekannt";
    leadsBySource[quelle] = (leadsBySource[quelle] ?? 0) + 1;
  }

  // 4) Lead-Events pro Typ
  const { data: leadEvents, error: leErr } = await supabase
    .from("lead_events")
    .select("event_type, lead_id")
    // Nur die unten ausgewerteten Typen: Die Messpunkte des Portals (Registry #144) füllen die Tabelle, und PostgREST
    // schneidet still bei 1.000 Zeilen ab. Ohne Filter fehlten dann zufällig Profile und Buchungen im Bericht.
    .in("event_type", ["patient_data_saved", "caregiver_invited", "caregiver_interest_shown", "application_received", "application_accepted_internal"])
    .gte("created_at", start)
    .lt("created_at", end);
  if (leErr) throw new Error(`lead_events: ${leErr.message}`);

  /* Anfragen je Kanal am Tag der Anfrage. Profile (Registry #183) am Tag des Ausfüllens, auch zu älteren
     Anfragen, Kanal von der Anfrage; getrennt nach eigen/eingekauft (Martin 05.09.2026). */
  let googleLeads = 0;
  let facebookLeads = 0;
  let ohneLeads = 0;
  for (const l of echteLeads) {
    if (istEingekauft(l)) continue;
    const kanal = kanalVon(l as Record<string, string | null>);
    if (kanal === "google") googleLeads++;
    else if (kanal === "facebook") facebookLeads++;
    else ohneLeads++;
  }
  const profileKanal = profileJeKanal(await fetchProfilEingaenge(supabase, start, end));
  const googleProfile = profileKanal.google;
  const facebookProfile = profileKanal.facebook;
  const ohneProfile = profileKanal.ohne;
  const profileEingekauft = profileKanal.eingekauft;
  const profileEigene = googleProfile + facebookProfile + ohneProfile;

  /* Einkaufskosten des Tages: Preis je eingekauftem Lead, summiert. Portale
     ohne hinterlegten Preis landen in `portaleOhnePreis` — ein fehlender Preis
     soll auffallen, nicht die Kosten still druecken. */
  let kostenEingekauft = 0;
  const portaleOhnePreis = new Set<string>();
  for (const l of echteLeads) {
    const quelle = String((l as { source?: string | null }).source ?? "");
    if (!quelle.toLowerCase().startsWith("portal:")) continue;
    /* Nach BEKANNT unterscheiden, nicht nach `> 0`: ein Portal, dessen Preis
       bewusst 0 ist (Vermittler), ist nicht dasselbe wie ein Portal, dessen
       Preis wir vergessen haben einzutragen. */
    if (portalPreisBekannt(quelle)) kostenEingekauft += portalPreis(quelle);
    else portaleOhnePreis.add(quelle.slice("portal:".length));
  }

  const patientDataSaved = profileEigene + profileEingekauft;
  let caregiverInvited = 0;
  let interestShown = 0;
  let applicationReceived = 0;
  let bookings = 0;
  for (const le of leadEvents ?? []) {
    const t = (le as any).event_type;
    if (t === "caregiver_invited") caregiverInvited++;
    else if (t === "caregiver_interest_shown") interestShown++;
    else if (t === "application_received") applicationReceived++;
    else if (t === "application_accepted_internal") bookings++;
  }

  return {
    visitors,
    wizardStarted,
    wizardCompleted,
    wizardCompletedIncludingTests,
    leadsEigene,
    leadsEingekauft,
    profileEigene,
    profileEingekauft,
    kostenEingekauft,
    portaleOhnePreis: [...portaleOhnePreis],
    patientDataSaved,
    googleLeads,
    googleProfile,
    facebookLeads,
    facebookProfile,
    ohneLeads,
    ohneProfile,
    caregiverInvited,
    interestShown,
    applicationReceived,
    bookings,
    deviceMobile,
    deviceDesktop,
    deviceTablet,
    sourceDirect,
    sourceReferral,
    funnelStepViewed,
    wizardOpenedBySource,
    leadsBySource,
    besucherJeSeite,
  };
}

// Aggregations-Result für die letzten N Tage. Pro Metrik:
//   avg — arithmetisches Mittel über die N Tage
//   top — höchster Tageswert
//   topDate — Label-Datum (TT.MM.JJJJ) des Top-Tages
// Conversion-Rates werden aus den aufsummierten Zahlen über den ganzen
// Zeitraum gebaut (nicht avg der Tages-Rates), damit kleine Tage mit
// wenig Traffic die Rate nicht verzerren.
export interface PeriodStat { avg: number; top: number; topDate: string }
export interface PeriodSums {
  wizardCompleted: number;
  /** Davon selbst erzeugt — Bezugsgroesse fuer Kosten je Lead. */
  leadsEigene: number;
  /** Davon eingekauft (portal:…). */
  leadsEingekauft: number;
  patientDataSaved: number;
  /** Profile aus eigenen bzw. eingekauften Leads. */
  profileEigene: number;
  profileEingekauft: number;
  /** Einkaufskosten der Periode, netto in Euro. */
  kostenEingekauft: number;
  /** Registry #179: Anfragen und Profile über Google-Anzeigen. */
  googleLeads: number;
  googleProfile: number;
  /** Registry #182: Facebook/Instagram und ohne Werbung. */
  facebookLeads: number;
  facebookProfile: number;
  ohneLeads: number;
  ohneProfile: number;
}
export interface PeriodStats {
  /** Perioden-SUMMEN (nicht Ø) — für Kosten-je-Stück-Rechnungen (Ads). */
  sums: PeriodSums;
  /** Wie viele Tage die Periode umfasst — fuer Ø aus Summen. */
  tage: number;
  visitors: PeriodStat;
  wizardStarted: PeriodStat;
  wizardCompleted: PeriodStat;
  patientDataSaved: PeriodStat;
  caregiverInvited: PeriodStat;
  interestShown: PeriodStat;
  applicationReceived: PeriodStat;
  bookings: PeriodStat;
  // Conversion-Raten als Prozentzahlen über die Periode (0..100).
  // Berechnet aus den jeweiligen Summen, nicht aus den Tages-Avg.
  convLeadVisitor: number;        // wizardCompleted / visitors
  convProfilLead: number;         // patientDataSaved / wizardCompleted
  convInviteProfil: number;       // caregiverInvited / patientDataSaved
  convAppInvite: number;          // applicationReceived / caregiverInvited
  convBookingApp: number;
  /** Echte Leads je Herkunfts-Seite, aufsummiert über den Zeitraum. */
  leadsBySource: Record<string, number>;         // bookings / applicationReceived
  besucherJeSeite: Record<string, number>;       // Besucher je Landingpage (Test-Varianten)
  // Tageskennzahl der einzelnen 7 Tage — für Mini-Sparkline/Debug.
  days: { label: string; stats: DailyStats }[];
}

/**
 * Holt N Tageskennzahlen (Tag −1 bis Tag −N) und aggregiert sie zu avg+top.
 * Lädt sequenziell um Supabase-Connection-Pool nicht zu sprengen.
 */
export async function fetchPeriodStats(
  supabase: SupabaseClient,
  daysBack: number,
  // offsetDays: 0 = letzte N Tage ab gestern; 7 = die 7 Tage DAVOR
  // (Vorwochen-Vergleich für den Trend-Pfeil im Tagesfazit, 15.08.).
  offsetDays = 0,
): Promise<PeriodStats> {
  const perDay: { label: string; stats: DailyStats }[] = [];
  for (let i = 1 + offsetDays; i <= daysBack + offsetDays; i++) {
    const r = berlinDayRange(i);
    const stats = await fetchDailyStats(supabase, r.start, r.end);
    perDay.push({ label: r.label, stats });
  }

  const aggregate = (pick: (s: DailyStats) => number): PeriodStat => {
    let sum = 0; let top = -1; let topDate = perDay[0]?.label ?? "";
    for (const d of perDay) {
      const v = pick(d.stats);
      sum += v;
      if (v > top) { top = v; topDate = d.label; }
    }
    return { avg: perDay.length > 0 ? sum / perDay.length : 0, top: top < 0 ? 0 : top, topDate };
  };

  const sumOf = (pick: (s: DailyStats) => number): number =>
    perDay.reduce((acc, d) => acc + pick(d.stats), 0);
  const rate = (num: number, den: number): number =>
    den > 0 ? (num / den) * 100 : 0;

  const visitorsSum = sumOf((s) => s.visitors);
  const wizardCompletedSum = sumOf((s) => s.wizardCompleted);
  const leadsEigeneSum = sumOf((s) => s.leadsEigene ?? 0);
  const leadsEingekauftSum = sumOf((s) => s.leadsEingekauft ?? 0);
  const profileEigeneSum = sumOf((s) => s.profileEigene ?? 0);
  const profileEingekauftSum = sumOf((s) => s.profileEingekauft ?? 0);
  const kostenEingekauftSum = sumOf((s) => s.kostenEingekauft ?? 0);
  const patientDataSavedSum = sumOf((s) => s.patientDataSaved);
  const caregiverInvitedSum = sumOf((s) => s.caregiverInvited);
  const applicationReceivedSum = sumOf((s) => s.applicationReceived);
  const bookingsSum = sumOf((s) => s.bookings);

  const leadsBySourceSum: Record<string, number> = {};
  const besucherJeSeiteSum: Record<string, number> = {};
  for (const d of perDay) {
    for (const [quelle, n] of Object.entries(d.stats.leadsBySource ?? {})) {
      leadsBySourceSum[quelle] = (leadsBySourceSum[quelle] ?? 0) + n;
    }
    for (const [seite, n] of Object.entries(d.stats.besucherJeSeite ?? {})) {
      besucherJeSeiteSum[seite] = (besucherJeSeiteSum[seite] ?? 0) + n;
    }
  }

  return {
    sums: {
      wizardCompleted: wizardCompletedSum,
      leadsEigene: leadsEigeneSum,
      leadsEingekauft: leadsEingekauftSum,
      patientDataSaved: patientDataSavedSum,
      profileEigene: profileEigeneSum,
      profileEingekauft: profileEingekauftSum,
      kostenEingekauft: kostenEingekauftSum,
      googleLeads: sumOf((s) => s.googleLeads ?? 0),
      googleProfile: sumOf((s) => s.googleProfile ?? 0),
      facebookLeads: sumOf((s) => s.facebookLeads ?? 0),
      facebookProfile: sumOf((s) => s.facebookProfile ?? 0),
      ohneLeads: sumOf((s) => s.ohneLeads ?? 0),
      ohneProfile: sumOf((s) => s.ohneProfile ?? 0),
    },
    tage: perDay.length,
    visitors: aggregate((s) => s.visitors),
    wizardStarted: aggregate((s) => s.wizardStarted),
    wizardCompleted: aggregate((s) => s.wizardCompleted),
    patientDataSaved: aggregate((s) => s.patientDataSaved),
    caregiverInvited: aggregate((s) => s.caregiverInvited),
    interestShown: aggregate((s) => s.interestShown),
    applicationReceived: aggregate((s) => s.applicationReceived),
    bookings: aggregate((s) => s.bookings),
    convLeadVisitor: rate(wizardCompletedSum, visitorsSum),
    convProfilLead: rate(patientDataSavedSum, wizardCompletedSum),
    convInviteProfil: rate(caregiverInvitedSum, patientDataSavedSum),
    convAppInvite: rate(applicationReceivedSum, caregiverInvitedSum),
    convBookingApp: rate(bookingsSum, applicationReceivedSum),
    leadsBySource: leadsBySourceSum,
    besucherJeSeite: besucherJeSeiteSum,
    days: perDay,
  };
}

/**
 * Echte Leads im System (lifetime, ohne Test-Submits). Konstante Referenz
 * für Watershed-Zahl im Report-Footer.
 */
export async function fetchTotalLeads(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase
    .from("leads")
    .select("email, vorname, nachname");
  if (error) throw new Error(`leads (total): ${error.message}`);
  return (data ?? []).filter(isRealLead).length;
}

/**
 * Kunden mit mindestens einer bestätigten Buchung (lifetime).
 * Primärquelle: lead_application_acceptances (PR #125).
 * Fallback: distinct lead_id in lead_events mit
 *   event_type='application_accepted_internal' — für ältere DB-Stände
 *   in denen die Tabelle nicht existiert.
 *
 * Liefert:
 *   uniqueCustomers — Anzahl distinct Kunden, die mindestens 1× gebucht haben
 *   totalBookings    — Anzahl Buchungs-Vorgänge insgesamt (Re-Buchungen
 *                       desselben Kunden zählen mit)
 */
export async function fetchBookedCustomers(supabase: SupabaseClient): Promise<{
  uniqueCustomers: number;
  totalBookings: number;
}> {
  // Erst: alle Booking-Rows holen (lead_id)
  let bookingLeadIds: string[] = [];
  const { data: accRows, error: accErr } = await supabase
    .from("lead_application_acceptances")
    .select("lead_id");
  if (!accErr && Array.isArray(accRows)) {
    bookingLeadIds = accRows.map((r: any) => r.lead_id);
  } else {
    const { data: evRows, error: evErr } = await supabase
      .from("lead_events")
      .select("lead_id")
      .eq("event_type", "application_accepted_internal");
    if (evErr) {
      console.error("fetchBookedCustomers fallback failed:", evErr.message);
      return { uniqueCustomers: 0, totalBookings: 0 };
    }
    bookingLeadIds = (evRows ?? []).map((r: any) => r.lead_id);
  }

  if (bookingLeadIds.length === 0) {
    return { uniqueCustomers: 0, totalBookings: 0 };
  }

  // Test-Leads ausfiltern: hole zugehörige Lead-Daten + isRealLead-Check.
  const uniqueIds = [...new Set(bookingLeadIds)];
  const { data: leadRows, error: lErr } = await supabase
    .from("leads")
    .select("id, email, vorname, nachname")
    .in("id", uniqueIds);
  if (lErr) {
    console.error("fetchBookedCustomers leads fetch failed:", lErr.message);
    // Fallback: ungefiltert zählen
    return { uniqueCustomers: uniqueIds.length, totalBookings: bookingLeadIds.length };
  }
  const realLeadIds = new Set(
    (leadRows ?? []).filter(isRealLead).map((l: any) => l.id),
  );
  const realBookings = bookingLeadIds.filter((id) => realLeadIds.has(id));
  return { uniqueCustomers: realLeadIds.size, totalBookings: realBookings.length };
}

// ── Mail-Ausfall-Überwachung: der Reminder-Blackout 25.05.–25.06.2026 (207
// stille Fehlschläge, „Buffer is not defined") darf nie wieder unbemerkt bleiben.
export interface MailHealth {
  failed24h: number;
  overduePending: number;              // scheduled_for > 2h überfällig, status pending
  samples: Array<{ type: string; error: string }>;
}

export async function fetchMailHealth(supabase: SupabaseClient): Promise<MailHealth> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const overdueBefore = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

  const [failedRes, overdueRes] = await Promise.all([
    supabase.from("scheduled_emails")
      .select("email_type,error_message", { count: "exact" })
      .eq("status", "failed").gte("updated_at", since).limit(5),
    supabase.from("scheduled_emails")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending").lt("scheduled_for", overdueBefore),
  ]);

  return {
    failed24h: failedRes.count ?? 0,
    overduePending: overdueRes.count ?? 0,
    samples: (failedRes.data ?? []).map((r) => ({
      type: String(r.email_type ?? "?"),
      error: String(r.error_message ?? "").slice(0, 120),
    })),
  };
}

/**
 * Notizen der SEO-/SEA-Agenten für den Report-Tag (Tabelle
 * daily_report_notes, Migration 20260815090000). Agenten schreiben nach
 * jedem Lauf 1-3 Kernerkenntnisse hinein; der Report nimmt alles seit
 * Tagesbeginn des Report-Tags mit (deckt „gestern" + heutigen Morgenlauf
 * vor Mailversand ab). Fehler wird sichtbar zurückgegeben, nicht
 * verschluckt (Święta zasada 1).
 */
export interface AgentNotes { notes: Array<{ source: string; note: string }>; error?: string }
export async function fetchAgentNotes(supabase: SupabaseClient, sinceIso: string): Promise<AgentNotes> {
  const { data, error } = await supabase
    .from("daily_report_notes")
    .select("source, note, created_at")
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) return { notes: [], error: error.message };
  return { notes: (data ?? []).map((r: { source?: string; note?: string }) => ({ source: String(r.source || "?"), note: String(r.note || "") })) };
}

// ─── Buchungs-Check (Registry #82) ─────────────────────────────────────────
// Der Cron-Alarm feuert EINMAL je Zeile (`!row.mamamia_sync_alerted_at`) und
// nach 30 Tagen sieht der Cron die Zeile gar nicht mehr. Ein übersehener Alarm
// wäre damit für immer weg — diese Zeile ist der bleibende Kanal.
//
// WAS HIER NICHT STEHEN DARF: "Confirm-Stempel da, PDF-Stempel fehlt" als
// Beweis für "Mamamia zeigt die Buchung nicht". Das war der erste Versuch und
// es ist falsch (Michał, 22.09.2026: „nie możemy mieć fałszywych alarmów").
// Der fehlende PDF-Stempel hat MEHRERE Ursachen: Renderer liefert kein PDF,
// StoreFile scheitert, sha passt nicht, Lead-Token fehlt — oder der Cron hat
// nach 30 Tagen schlicht aufgehört zu schauen. In all diesen Fällen KANN die
// Buchung in Mamamia völlig in Ordnung sein. Der Stempel beweist nur eine
// Richtung: Upload passiert ⇒ Mamamia hat sie gezeigt. Umgekehrt gilt nichts.
//
// Deshalb zählt nur, was der Code WIRKLICH festgestellt hat: die Upload-Bramka
// hat nachgelesen und `booking_not_visible` gesetzt, und der Alarm hat das als
// `lead_events.acceptance_sync_alarm` mit genau diesem Feld protokolliert.
// Ohne diesen Beleg behaupten wir nichts.
//
// NICHT geprüft wird, ob eine einmal sichtbare Confirmation später wieder
// verschwindet — das ist ein STORNO in Mamamia, ein legitimer Vorgang.
export interface BuchungHealth {
  offen: number;
  rows: Array<{ lead: string; leadId: string; applicationId: number; ageHours: number; grund: string }>;
  error?: string;
}

/** Ein Befund gilt als offen, solange der Upload nicht durch ist. */
export function offeneBuchungen(
  belege: Array<{ leadId: string; applicationId: number; grund: string }>,
  zeilen: Array<{ leadId: string; applicationId: number; signedAt: string; pdfHochgeladen: boolean }>,
  jetzt: number,
): Array<{ leadId: string; applicationId: number; ageHours: number; grund: string }> {
  const belegt = new Map(belege.map((b) => [`${b.leadId}:${b.applicationId}`, b.grund]));
  return zeilen
    .filter((z) => !z.pdfHochgeladen && belegt.has(`${z.leadId}:${z.applicationId}`))
    .map((z) => ({
      leadId: z.leadId,
      applicationId: z.applicationId,
      grund: belegt.get(`${z.leadId}:${z.applicationId}`)!,
      ageHours: Math.round((jetzt - Date.parse(z.signedAt)) / 3600000),
    }));
}

export async function fetchBuchungHealth(supabase: SupabaseClient): Promise<BuchungHealth> {
  // 1. Belege: Alarme, die "Buchung nicht sichtbar" festgestellt haben.
  const { data: evs, error: evErr } = await supabase
    .from("lead_events")
    .select("lead_id, metadata")
    .eq("event_type", "acceptance_sync_alarm")
    .not("metadata->>booking_not_visible", "is", null)
    .order("created_at", { ascending: false })
    .limit(200);
  // Fehler sichtbar (Muster fetchAgentNotes) — NICHT `count ?? 0` wie
  // fetchMailHealth, sonst sieht ein kaputtes Query aus wie Gesundheit.
  if (evErr) return { offen: 0, rows: [], error: evErr.message };
  const belege = (evs ?? []).flatMap((e: Record<string, unknown>) => {
    const m = (e.metadata ?? {}) as Record<string, unknown>;
    const app = Number(m.application_id);
    if (!Number.isFinite(app)) return [];
    return [{ leadId: String(e.lead_id), applicationId: app, grund: String(m.booking_not_visible) }];
  });
  if (belege.length === 0) return { offen: 0, rows: [] };

  // 2. Aktueller Stand der belegten Zeilen — der Upload beendet den Befund.
  const leadIds = [...new Set(belege.map((b) => b.leadId))];
  const { data, error } = await supabase
    .from("lead_application_acceptances")
    .select("lead_id, application_id, signed_at, mamamia_pdf_uploaded_at, leads!inner(vorname, nachname, email)")
    .in("lead_id", leadIds);
  if (error) return { offen: 0, rows: [], error: error.message };

  const namen = new Map<string, { l: Record<string, unknown> | null }>();
  const zeilen = (data ?? []).map((r: Record<string, unknown>) => {
    const l = r.leads as Record<string, unknown> | null;
    namen.set(`${r.lead_id}:${r.application_id}`, { l });
    return {
      leadId: String(r.lead_id),
      applicationId: Number(r.application_id),
      signedAt: String(r.signed_at),
      pdfHochgeladen: r.mamamia_pdf_uploaded_at != null,
    };
  });

  const rows = offeneBuchungen(belege, zeilen, Date.now())
    .map((t) => {
      const l = namen.get(`${t.leadId}:${t.applicationId}`)?.l as
        | { vorname?: string; nachname?: string; email?: string }
        | null;
      return {
        ...t,
        lead: [l?.vorname, l?.nachname].filter(Boolean).join(" ") || String(l?.email ?? "?"),
        _real: isRealLead(l),
      };
    })
    .filter((r) => r._real)
    .map(({ _real: _drop, ...r }) => r);
  return { offen: rows.length, rows };
}

// ─── Google-Upload-Check (Registry #129) ────────────────────────────────────
// Vom 02. bis 20.10.2026 rief der Cron `upload-offline-conversions` die Funktion
// nur als Probelauf auf ({"dryRun": true}, von Hand in der Datenbank gesetzt).
// Die Funktion antwortete 200 und loggte nichts, pg_cron meldete „succeeded":
// 18 Tage lang sah Google kein Profil und keine Buchung, und niemand merkte es.
//
// Geprüft wird deshalb das ERGEBNIS, nicht eine Einstellung: Wartet ein Profil
// oder eine Buchung mit Klick-ID länger als UPLOAD_ALARM_STUNDEN, steht der
// Upload — egal ob Probelauf, Cron aus, Google-Zugang tot oder Funktion kaputt.
// Die Auswahl spiegelt `upload-offline-conversions/index.ts`: erstes
// patient_data_saved bzw. erste Annahme je Lead in 90 Tagen, Lead mit
// gclid/wbraid/gbraid oder gclid_cookie, keine Testanfrage (`istTestAnfrage`,
// Registry #200), noch ohne Zeile in der Statustabelle. Ändert sich die Auswahl
// dort, gehört sie hier mit.
//
// 12 h: Der Upload läuft seit Registry #200 alle 3 h (xx:20 UTC) und nimmt nur,
// was mindestens 6 h alt ist — ein Profil ist spätestens nach gut 9 h bei Google.
// 12 h lassen einen ausgefallenen Lauf zu; was älter ist, ist liegen geblieben.
// (Bis #200: täglicher Upload, Grenze 32 h.)
export const UPLOAD_ALARM_STUNDEN = 12;
const UPLOAD_FENSTER_TAGE = 90;

export interface UploadHealth {
  wartendeProfile: number;
  wartendeBuchungen: number;
  /** Alter der ältesten wartenden Conversion in Stunden, 0 wenn keine wartet. */
  aeltesteStunden: number;
  /** Jüngster erfolgreicher Upload (Profil oder Buchung), null = noch nie. */
  letzterUpload: string | null;
  error?: string;
}

/** Erstes Ereignis je Lead (Zeilen aufsteigend nach Zeit sortiert übergeben). */
export function erstesJeLead(zeilen: Array<{ leadId: string; zeit: string }>): Map<string, string> {
  const erste = new Map<string, string>();
  for (const z of zeilen) if (!erste.has(z.leadId)) erste.set(z.leadId, z.zeit);
  return erste;
}

/** Alter (Stunden) aller Conversions, die mit Klick-ID zu lange auf den Upload warten. */
export function wartendeUploads(
  ersteJeLead: Map<string, string>,
  mitKlickId: Set<string>,
  erledigt: Set<string>,
  jetzt: number,
  grenzeStunden = UPLOAD_ALARM_STUNDEN,
): number[] {
  const alter: number[] = [];
  for (const [leadId, zeit] of ersteJeLead) {
    if (erledigt.has(leadId) || !mitKlickId.has(leadId)) continue;
    const stunden = (jetzt - Date.parse(zeit)) / 3_600_000;
    if (Number.isFinite(stunden) && stunden > grenzeStunden) alter.push(Math.floor(stunden));
  }
  return alter;
}

/** Würde `upload-offline-conversions` diesen Lead hochladen? Klick-ID da (auch aus dem
 *  Klick-Cookie, `gclid_cookie`) und keine Testanfrage — Spiegel von `klickIdsVomLead`
 *  + `istTestAnfrage` im Upload (Registry #200). */
export function wirdHochgeladen(l: Record<string, unknown>): boolean {
  if (!(l.gclid || l.wbraid || l.gbraid || l.gclid_cookie)) return false;
  return !istTestAnfrage(l as { ist_test?: boolean | null; vorname?: string | null; nachname?: string | null; email?: string | null });
}

type Seite = { data: unknown[] | null; error: { message: string } | null };

/** PostgREST liefert je Antwort höchstens 1.000 Zeilen — darum seitenweise. */
async function seitenweise(abfrage: (von: number, bis: number) => PromiseLike<Seite>): Promise<Record<string, unknown>[]> {
  const SEITE = 1000;
  const alle: Record<string, unknown>[] = [];
  for (let von = 0; ; von += SEITE) {
    const { data, error } = await abfrage(von, von + SEITE - 1);
    if (error) throw new Error(error.message);
    const teil = (data ?? []) as Record<string, unknown>[];
    alle.push(...teil);
    if (teil.length < SEITE) return alle;
  }
}

export async function fetchUploadHealth(supabase: SupabaseClient): Promise<UploadHealth> {
  try {
    const seit = new Date(Date.now() - UPLOAD_FENSTER_TAGE * 86_400_000).toISOString();
    const [profile, buchungen, upProfile, upBuchungen] = await Promise.all([
      seitenweise((von, bis) =>
        supabase.from("lead_events").select("lead_id, created_at")
          .eq("event_type", "patient_data_saved").gte("created_at", seit)
          .order("created_at", { ascending: true }).range(von, bis)),
      seitenweise((von, bis) =>
        supabase.from("lead_application_acceptances").select("lead_id, accepted_at")
          .gte("accepted_at", seit).order("accepted_at", { ascending: true }).range(von, bis)),
      seitenweise((von, bis) => supabase.from("offline_conversion_uploads").select("lead_id, status, uploaded_at").range(von, bis)),
      seitenweise((von, bis) => supabase.from("offline_booking_uploads").select("lead_id, status, uploaded_at").range(von, bis)),
    ]);

    const erstesProfil = erstesJeLead(profile.map((r) => ({ leadId: String(r.lead_id), zeit: String(r.created_at) })));
    const ersteBuchung = erstesJeLead(buchungen.map((r) => ({ leadId: String(r.lead_id), zeit: String(r.accepted_at) })));
    // Wie die Upload-Funktion: jede Zeile (hochgeladen ODER dauerhaft gescheitert) gilt als erledigt.
    const profilErledigt = new Set(upProfile.map((r) => String(r.lead_id)));
    const buchungErledigt = new Set(upBuchungen.map((r) => String(r.lead_id)));

    // Klick-IDs nur für die offenen Kandidaten lesen.
    const offen = [...new Set([
      ...[...erstesProfil.keys()].filter((id) => !profilErledigt.has(id)),
      ...[...ersteBuchung.keys()].filter((id) => !buchungErledigt.has(id)),
    ])];
    const mitKlickId = new Set<string>();
    for (let i = 0; i < offen.length; i += 100) {
      const { data, error } = await supabase.from("leads")
        .select("id, gclid, wbraid, gbraid, gclid_cookie, ist_test, email, vorname, nachname").in("id", offen.slice(i, i + 100));
      if (error) throw new Error(error.message);
      for (const l of (data ?? []) as Array<Record<string, unknown>>) {
        if (wirdHochgeladen(l)) mitKlickId.add(String(l.id));
      }
    }

    const jetzt = Date.now();
    const profilAlter = wartendeUploads(erstesProfil, mitKlickId, profilErledigt, jetzt);
    const buchungAlter = wartendeUploads(ersteBuchung, mitKlickId, buchungErledigt, jetzt);
    const hochgeladen = [...upProfile, ...upBuchungen]
      .filter((r) => r.status === "uploaded" && r.uploaded_at)
      .map((r) => String(r.uploaded_at))
      .sort();
    return {
      wartendeProfile: profilAlter.length,
      wartendeBuchungen: buchungAlter.length,
      aeltesteStunden: Math.max(0, ...profilAlter, ...buchungAlter),
      letzterUpload: hochgeladen.at(-1) ?? null,
    };
  } catch (e) {
    // Sichtbar (Muster fetchBuchungHealth) — ein kaputtes Query darf nicht wie „nichts wartet" aussehen.
    return { wartendeProfile: 0, wartendeBuchungen: 0, aeltesteStunden: 0, letzterUpload: null, error: e instanceof Error ? e.message : String(e) };
  }
}

// ─── Google-Ads-Kosten (SEA, 16.08.) ───────────────────────────────────────
// Spend gestern + Perioden-Summe fürs Kosten-je-Stück im Report. Fail-soft:
// jeder Fehler (fehlende Vault-Secrets auf Staging, API-Ausfall) → null,
// die Mail geht IMMER raus — dann ohne Ads-Block.

import {
  adsSearch,
  fetchAdsAccessToken,
  getGoogleAdsSecrets,
} from "../_shared/googleAdsAuth.ts";

export interface AdsSpend {
  yesterday: number; // € am Report-Tag (Berlin-Kalendertag = Konto-Zeitzone)
  period: number;    // € Summe der letzten `periodDays` Tage bis gestern
  periodDays: number;
  /** Registry #182: Klicks auf die Anzeigen (erste Stufe des Google-Wegs). */
  clicksYesterday?: number;
  clicksPeriod?: number;
}

export async function fetchAdsSpend(
  supabase: SupabaseClient,
  periodDays: number,
  daysAgo = 1,
): Promise<AdsSpend | null> {
  try {
    const secrets = await getGoogleAdsSecrets(supabase);
    if (!secrets) {
      console.log("fetchAdsSpend: keine Google-Secrets (Staging?) — Ads-Block entfällt");
      return null;
    }
    const endIso = berlinDayRange(daysAgo).iso;
    const startIso = berlinDayRange(daysAgo + periodDays - 1).iso;
    const token = await fetchAdsAccessToken(secrets);
    const rows = await adsSearch(
      token,
      secrets,
      `SELECT segments.date, metrics.cost_micros, metrics.clicks FROM campaign WHERE segments.date BETWEEN '${startIso}' AND '${endIso}'`,
    );
    let period = 0;
    let yesterday = 0;
    let clicksPeriod = 0;
    let clicksYesterday = 0;
    for (const r of rows) {
      const cost = Number((r as any)?.metrics?.costMicros ?? 0) / 1e6;
      const klicks = Number((r as any)?.metrics?.clicks ?? 0);
      period += cost;
      clicksPeriod += klicks;
      if ((r as any)?.segments?.date === endIso) { yesterday += cost; clicksYesterday += klicks; }
    }
    return { yesterday, period, periodDays, clicksYesterday, clicksPeriod };
  } catch (e) {
    console.error("fetchAdsSpend:", e instanceof Error ? e.message : String(e));
    return null;
  }
}

/* ── Lead-Kohorten je Tag ──────────────────────────────────────────────
   Für das gestapelte Balkendiagramm (Martin 28.08.): „von DEN Leads dieses
   Tages haben so viele später ein Patientenprofil gefüllt".

   Wichtig und der Grund für eine eigene Abfrage: `patientDataSaved` in
   DailyStats zählt die EREIGNISSE eines Tages — ein Lead von Montag, der
   am Mittwoch sein Profil füllt, landet dort im Mittwoch. Für die Frage
   „wie gut war der Montag?" ist das die falsche Zuordnung. Hier wird
   deshalb nach ANLAGE-Tag des Leads gruppiert und geprüft, ob dieser Lead
   IRGENDWANN ein Profil gefüllt hat.

   Reife-Vorbehalt: die jüngsten ein bis zwei Tage können nur noch wachsen —
   wer gestern Abend kam, füllt sein Profil vielleicht heute. Die Balken der
   letzten Tage sind also Mindestwerte, nie Endstände. */
/**
 * Kam die Sitzung über eine Anzeige?
 *
 * Zwei Wege, weil Google Ads beide benutzt: die manuelle UTM-Kennzeichnung
 * (`utm_medium=cpc`) und das automatische Tagging, das nur eine Klick-ID setzt
 * (`gclid`, bei iOS/Web-to-App `wbraid`/`gbraid`). Wer nur auf „cpc" prüft,
 * zählt Klick-ID-Besucher zu den organischen.
 */
export function istAusAds(s: Record<string, unknown>): boolean {
  if (String(s.utm_medium ?? "") === "cpc") return true;
  return ["gclid", "wbraid", "gbraid"].some((k) => String(s[k] ?? "").trim() !== "");
}

export interface BesucherKohorte {
  /** TT.MM. — Anzeigelabel */
  label: string;
  /** YYYY-MM-DD (Berlin) */
  iso: string;
  besucher: number;
  /** davon über Anzeigen (utm_medium = 'cpc' ODER Google-Klick-ID) */
  ausAds: number;
}

export interface LeadKohorte {
  /** TT.MM. — Anzeigelabel */
  label: string;
  /** YYYY-MM-DD (Berlin) */
  iso: string;
  leads: number;
  mitProfil: number;
  /** Registry #182: Anfragen je Kanal (google + facebook + ohne + eingekauft = leads). */
  google?: number;
  facebook?: number;
  ohne?: number;
  eingekauft?: number;
}

/* Besucher je Tag, aufgeteilt nach Herkunft (Anzeigen vs. Rest).
   Bewusst aus analytics_sessions: die Sitzung wird fuer JEDEN Besucher
   angelegt, unabhaengig von der Cookie-Einwilligung — anders als die
   Ereignisse in analytics_events, die nur einwilligende Besucher erfassen.
   Diese Zahl ist also vollstaendig.

   Interne Sitzungen (jemand aus dem Team war im /admin) fliegen ueber den
   Fingerabdruck raus, gleiche Regel wie im SEA-Lauf. */
export async function fetchBesucherKohorten(
  supabase: SupabaseClient,
  daysBack: number,
): Promise<BesucherKohorte[]> {
  const aeltester = berlinDayRange(daysBack);
  const juengster = berlinDayRange(1);

  /* Seitenweise lesen: 14 Tage Sitzungen liegen schon bei ~900 Zeilen, und
     PostgREST liefert ohne range() hoechstens 1.000 — ohne Schleife wuerde
     der Rest ab dem naechsten Wachstumsschritt STILL fehlen und das
     Diagramm zu wenig Besucher zeigen. */
  const SEITE = 1000;
  const sitzungen: Array<Record<string, unknown>> = [];
  for (let von = 0; ; von += SEITE) {
    const { data, error } = await supabase
      .from("analytics_sessions")
      .select("fingerprint, landing_page, utm_medium, gclid, wbraid, gbraid, started_at")
      .gte("started_at", aeltester.start)
      .lt("started_at", juengster.end)
      .range(von, von + SEITE - 1);
    if (error) throw new Error(`analytics_sessions (Besucher-Kohorten): ${error.message}`);
    const teil = data ?? [];
    sitzungen.push(...teil);
    if (teil.length < SEITE) break;
  }
  const intern = new Set(
    sitzungen
      .filter((s: any) => String(s.landing_page ?? "").startsWith("/admin"))
      .map((s: any) => s.fingerprint)
      .filter(Boolean),
  );

  const tage: BesucherKohorte[] = [];
  const nachIso = new Map<string, BesucherKohorte>();
  for (let i = daysBack; i >= 1; i--) {
    const r = berlinDayRange(i);
    const k: BesucherKohorte = { label: r.label.slice(0, 6), iso: r.iso, besucher: 0, ausAds: 0 };
    tage.push(k);
    nachIso.set(r.iso, k);
  }
  for (const s of sitzungen) {
    if ((s as any).fingerprint && intern.has((s as any).fingerprint)) continue;
    const iso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date((s as any).started_at));
    const k = nachIso.get(iso);
    if (!k) continue;
    k.besucher++;
    /* Anzeige erkannt an utm_medium=cpc ODER an einer Google-Klick-ID
         (gclid/wbraid/gbraid). Das automatische Tagging von Google Ads setzt
         die Klick-ID, aber nicht zwingend utm_medium — gemessen am 06.09.2026
         kamen so 9 von 728 Ads-Sitzungen ohne „cpc" an und galten faelschlich
         als organisch. */
      if (istAusAds(s as Record<string, unknown>)) k.ausAds++;
  }
  return tage;
}

export async function fetchLeadCohorts(
  supabase: SupabaseClient,
  daysBack: number,
): Promise<LeadKohorte[]> {
  const aeltester = berlinDayRange(daysBack);
  const juengster = berlinDayRange(1);

  const { data: leads, error: lErr } = await supabase
    .from("leads")
    .select("id, email, vorname, nachname, ist_test, created_at, source, utm_source, gclid, gbraid, wbraid")
    .gte("created_at", aeltester.start)
    .lt("created_at", juengster.end);
  if (lErr) throw new Error(`leads (Kohorten): ${lErr.message}`);

  // Registry #179: wie „Leads gestern“ ohne ausdrücklich markierte Testleads
  const echte = (leads ?? []).filter((l: any) => !l.ist_test && isRealLead(l));
  const ids = echte.map((l: any) => l.id);

  // Profile ohne Zeitfenster: das Ereignis darf beliebig viel später liegen.
  const mitProfil = await profilLeadIdsVon(supabase, ids);

  // Gerüst über alle Tage, damit leere Tage als Lücke sichtbar bleiben
  // statt aus dem Diagramm zu verschwinden.
  const tage: LeadKohorte[] = [];
  const nachIso = new Map<string, LeadKohorte>();
  for (let i = daysBack; i >= 1; i--) {
    const r = berlinDayRange(i);
    const k: LeadKohorte = { label: r.label.slice(0, 6), iso: r.iso, leads: 0, mitProfil: 0, google: 0, facebook: 0, ohne: 0, eingekauft: 0 };
    tage.push(k);
    nachIso.set(r.iso, k);
  }
  for (const l of echte) {
    // Berlin-Tag des Leads — Intl statt Handrechnung, damit die Sommer-/
    // Winterzeit-Grenze genauso fällt wie in berlinDayRange().
    const iso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date((l as any).created_at));
    const k = nachIso.get(iso);
    if (!k) continue;
    k.leads++;
    if (mitProfil.has((l as any).id)) k.mitProfil++;
    if (String((l as any).source ?? "").toLowerCase().startsWith("portal:")) k.eingekauft = (k.eingekauft ?? 0) + 1;
    else {
      const kanal = kanalVon(l as Record<string, string | null>);
      k[kanal] = (k[kanal] ?? 0) + 1;
    }
  }
  return tage;
}

/* ── Facebook & Instagram (Registry #175, Martin 29.11.2026) ───────────────
   „In der Morgen-Mail auch Facebook mit aufnehmen, damit wir sehen, was da
   passiert." Zwei Wege, getrennt gezählt:
   1. Leads über Facebook/Instagram = Preis im Kostenrechner angefordert, mit
      utm_source facebook/instagram (Klick-Anzeige, Formular-Mail, Danke-Seite,
      Seite/Beiträge). Sie stecken schon in „Leads" — hier nur sichtbar gemacht.
   2. Formular-Kontakte = Sofortformular in der Anzeige (Tabelle fb_leads).
      Martin: „Das ist kein echter Lead, wenn er keinen Preis angefordert hat."
      Sie zählen NIE in „Leads"; „davon Preis angefordert" = verknüpft
      (fb_leads.lead_id, Registry #172) oder ein echter Lead mit derselben
      E-Mail-Adresse, der NACH dem Kontakt angelegt wurde (Registry #179 — vorher
      zählte auch eine ältere Anfrage derselben Person; gleiche Regel wie der
      Morgenbericht). */
export interface FacebookZahlen {
  /** Anfragen über Facebook/Instagram (utm_source) = weg1Anfragen + weg2Anfragen, am Tag der Anfrage. */
  leads: number;
  /** Profile zu Facebook-Anfragen am Tag des Ausfüllens (Registry #183) = weg1Profile + weg2Profile. */
  mitProfil: number;
  /** Formular-Kontakte (fb_leads) am Tag des Formulars — noch keine Anfragen. */
  kontakte: number;
  /** Davon (bis heute) den Preis im Kostenrechner angefordert. */
  kontakteMitPreis: number;
  /** Registry #182 — Weg 1: erst Formular in der Anzeige, dann Kostenrechner (Mail, Danke-Seite oder gleiche Adresse). */
  weg1Anfragen: number;
  weg1Profile: number;
  /** Weg 2: Klick auf Anzeige oder Beitrag direkt in den Kostenrechner, ohne Formular vorher. */
  weg2Anfragen: number;
  weg2Profile: number;
}
export interface FacebookStand { gestern: FacebookZahlen; periode: FacebookZahlen; error?: string }

export const FACEBOOK_QUELLEN = ["facebook", "instagram", "fb", "ig"];
export function istFacebookQuelle(utmSource: string | null | undefined): boolean {
  return FACEBOOK_QUELLEN.includes(String(utmSource ?? "").trim().toLowerCase());
}
/** utm_medium der Wege nach dem Formular: Bestätigungsmail (lead_mail) und Danke-Seite (lead_form). */
export const FORMULAR_MEDIEN = ["lead_mail", "lead_form"];

const leereFacebookZahlen = (): FacebookZahlen => ({
  leads: 0, mitProfil: 0, kontakte: 0, kontakteMitPreis: 0, weg1Anfragen: 0, weg1Profile: 0, weg2Anfragen: 0, weg2Profile: 0,
});

/** Reine Zählung (getestet): Anfragen und Kontakte zwischen `von` und `bis`, „gestern" ab `gesternVon`.
 *  `kontakte` = ALLE Formular-Kontakte (auch ältere), gezählt wird nur, was im Fenster liegt; die älteren
 *  braucht es, um eine Anfrage Weg 1 zuzuordnen, deren Formular vor dem Fenster lag.
 *  Profile (Registry #183) zählen zur Zeit aus `profilZeiten` (erstes Speichern), nicht am Tag der Anfrage;
 *  `leads` muss deshalb auch ältere Anfragen enthalten, deren Profil im Fenster liegt. */
export function zaehleFacebook(eingabe: {
  leads: Array<{ id: string; created_at: string; utm_source?: string | null; utm_medium?: string | null; email?: string | null; vorname?: string | null; nachname?: string | null; ist_test?: boolean | null }>;
  /** Lead-ID → Zeitpunkt des ersten Profils. */
  profilZeiten: Map<string, string>;
  kontakte: Array<{ created_time: string; name?: string | null; email?: string | null; status?: string | null; lead_id?: string | null }>;
  /** E-Mail (klein) → Anlagezeitpunkte echter Leads mit dieser Adresse. */
  leadMails: Map<string, string[]>;
  von: string; gesternVon: string; bis: string;
}): { gestern: FacebookZahlen; periode: FacebookZahlen } {
  const gestern = leereFacebookZahlen();
  const periode = leereFacebookZahlen();
  const fenster = (zeit: string) => {
    const t = new Date(zeit).getTime();
    if (!(t >= new Date(eingabe.von).getTime() && t < new Date(eingabe.bis).getTime())) return [];
    return t >= new Date(eingabe.gesternVon).getTime() ? [gestern, periode] : [periode];
  };
  const echteKontakte = eingabe.kontakte.filter((k) => (k.status ?? "") !== "Test" && isRealLead({ vorname: k.name, email: k.email }));
  const verknuepft = new Set(echteKontakte.map((k) => k.lead_id).filter(Boolean) as string[]);
  const ersterKontakt = new Map<string, number>();
  for (const k of echteKontakte) {
    const m = String(k.email ?? "").trim().toLowerCase();
    if (!m) continue;
    const t = new Date(k.created_time).getTime();
    if (!ersterKontakt.has(m) || t < ersterKontakt.get(m)!) ersterKontakt.set(m, t);
  }
  for (const l of eingabe.leads) {
    if (l.ist_test || !isRealLead(l) || !istFacebookQuelle(l.utm_source)) continue;
    const mail = String(l.email ?? "").trim().toLowerCase();
    const weg1 = FORMULAR_MEDIEN.includes(String(l.utm_medium ?? "").trim().toLowerCase())
      || verknuepft.has(l.id)
      || (ersterKontakt.has(mail) && ersterKontakt.get(mail)! <= new Date(l.created_at).getTime());
    for (const z of fenster(l.created_at)) {
      z.leads++;
      if (weg1) z.weg1Anfragen++; else z.weg2Anfragen++;
    }
    const profilZeit = eingabe.profilZeiten.get(l.id);
    for (const z of profilZeit ? fenster(profilZeit) : []) {
      z.mitProfil++;
      if (weg1) z.weg1Profile++; else z.weg2Profile++;
    }
  }
  for (const k of echteKontakte) {
    const kontaktZeit = new Date(k.created_time).getTime();
    const mitPreis = !!k.lead_id || (eingabe.leadMails.get(String(k.email ?? "").trim().toLowerCase()) ?? [])
      .some((z) => new Date(z).getTime() >= kontaktZeit);
    for (const z of fenster(k.created_time)) {
      z.kontakte++;
      if (mitPreis) z.kontakteMitPreis++;
    }
  }
  return { gestern, periode };
}

export async function fetchFacebook(
  supabase: SupabaseClient,
  daysAgo: number,
  periodDays: number,
): Promise<FacebookStand> {
  const tag = berlinDayRange(daysAgo);
  const von = berlinDayRange(daysAgo + periodDays - 1).start;

  const { data: leads, error: lErr } = await supabase
    .from("leads")
    .select("id, email, vorname, nachname, ist_test, created_at, utm_source, utm_medium")
    .gte("created_at", von)
    .lt("created_at", tag.end)
    .or(FACEBOOK_QUELLEN.map((q) => `utm_source.ilike.${q}`).join(","));
  if (lErr) throw new Error(`leads (Facebook): ${lErr.message}`);

  /* Profile im Fenster (Registry #183), auch zu älteren Facebook-Anfragen: deren Anfrage kommt dazu, damit der Weg
     bestimmt werden kann; als Anfrage zählt sie nur, wenn sie selbst im Fenster liegt. */
  const profilZeiten = new Map<string, string>();
  const alleLeads = new Map<string, any>((leads ?? []).map((l: any) => [l.id, l]));
  for (const e of await fetchProfilEingaenge(supabase, von, tag.end)) {
    if (!istFacebookQuelle(e.lead.utm_source)) continue;
    profilZeiten.set(e.leadId, e.zeit);
    if (!alleLeads.has(e.leadId)) alleLeads.set(e.leadId, e.lead);
  }

  // Alle Formular-Kontakte bis Fensterende (die Tabelle ist klein): ältere ordnen Anfragen Weg 1 zu.
  const { data: kontakte, error: kErr } = await supabase
    .from("fb_leads")
    .select("created_time, name, email, status, lead_id")
    .lt("created_time", tag.end)
    .limit(5000);
  if (kErr) throw new Error(`fb_leads: ${kErr.message}`);

  // Preis angefordert ohne Verknüpfung: echter Lead mit derselben Adresse (z. B. über die Danke-Seite).
  const mails = [...new Set((kontakte ?? []).map((k: any) => String(k.email ?? "").trim()).filter(Boolean))];
  const leadMails = new Map<string, string[]>();
  for (let i = 0; i < mails.length; i += 200) {
    const teil = mails.slice(i, i + 200);
    const varianten = [...new Set(teil.flatMap((m) => [m, m.toLowerCase()]))];
    const { data: treffer, error: tErr } = await supabase
      .from("leads").select("email, vorname, nachname, ist_test, created_at").in("email", varianten);
    if (tErr) throw new Error(`leads (Formular-Adressen): ${tErr.message}`);
    for (const t of treffer ?? []) {
      if (!(t as any).ist_test && isRealLead(t as any)) {
        const m = String((t as any).email).trim().toLowerCase();
        leadMails.set(m, [...(leadMails.get(m) ?? []), String((t as any).created_at)]);
      }
    }
  }

  return zaehleFacebook({ leads: [...alleLeads.values()], profilZeiten, kontakte: (kontakte ?? []) as any, leadMails, von, gesternVon: tag.start, bis: tag.end });
}

/* ── Leads über Facebook & Instagram je Tag (Registry #183, Martin 03.12.2026) ─────────────
   „Dann fehlt aber noch eine Info, so für den Verlauf von Leads, die über Social Media reinkommen.“
   Lead hier = Person, die über Facebook/Instagram kam: Formular in der Anzeige (fb_leads) ODER Kostenrechner mit
   utm_source Facebook/Instagram. Eine Person zählt EINMAL, am Berliner Tag ihres ersten Auftretens; die Stufe zeigt,
   wie weit sie bis heute gekommen ist: nur Formular → Kostenrechner (Anfrage) → Patientenprofil.
   Martin 03.12.: „im Diagramm geteilt nach Instagram und Facebook“. Plattform: aus dem Formular (fb_leads.platform fb/ig),
   sonst utm_source instagram/ig bzw. fb, sonst utm_source facebook ohne Anzeige (Seite, Beitrag) = Facebook. Ein Klick auf
   eine Anzeige ohne Formular (paid_social, Danke-Seite ohne gefundenes Formular) war bis 03.12. nicht zuzuordnen: die
   Klick-Anzeigen trugen für beide Plattformen utm_source=facebook. Seit 03.12. setzt Meta {{site_source_name}} ein (fb/ig).
   Zusammengeführt wird über fb_leads.lead_id, sonst über die E-Mail-Adresse, sonst über die Telefonnummer (letzte 9 Ziffern):
   am 30.11. gab eine Person im Formular eine andere Adresse an als im Kostenrechner, Name und Nummer waren gleich. */
export interface SocialTag {
  label: string;
  iso: string;
  gesamt: number;
  /** nur Formular, (noch) kein Kostenrechner */
  kontakt: number;
  /** Kostenrechner ausgefüllt, (noch) kein Profil */
  rechner: number;
  profil: number;
  /** Plattform: facebook + instagram + unbekannt = gesamt. */
  facebook: number;
  instagram: number;
  unbekannt: number;
  /** Davon bis zum Patientenprofil, je Plattform. */
  profilFacebook: number;
  profilInstagram: number;
}

export type SocialPlattform = "facebook" | "instagram" | "unbekannt";
/** Rein: Plattform aus fb_leads.platform bzw. utm_source/utm_medium einer Anfrage. */
export function socialPlattform(o: { platform?: string | null; utm_source?: string | null; utm_medium?: string | null }): SocialPlattform {
  const p = String(o.platform ?? "").trim().toLowerCase();
  if (p === "ig" || p === "instagram") return "instagram";
  if (p === "fb" || p === "facebook") return "facebook";
  const q = String(o.utm_source ?? "").trim().toLowerCase();
  if (q === "instagram" || q === "ig") return "instagram";
  if (q === "fb") return "facebook";
  if (q === "facebook" && !["paid_social", ...FORMULAR_MEDIEN].includes(String(o.utm_medium ?? "").trim().toLowerCase())) return "facebook";
  return "unbekannt";
}

export function socialLeadsJeTag(eingabe: {
  kontakte: Array<{ created_time: string; name?: string | null; email?: string | null; phone?: string | null; platform?: string | null; status?: string | null; lead_id?: string | null }>;
  leads: Array<{ id: string; created_at: string; utm_source?: string | null; utm_medium?: string | null; email?: string | null; telefon?: string | null; vorname?: string | null; nachname?: string | null; ist_test?: boolean | null }>;
  profilLeadIds: Set<string>;
  tage: Array<{ label: string; iso: string }>;
}): SocialTag[] {
  type Person = { erst: number; rechner: boolean; profil: boolean; plattform: SocialPlattform };
  const personen = new Map<string, Person>();
  const nachLead = new Map<string, string>();
  const merke = (schluessel: string, zeit: number) => {
    const p = personen.get(schluessel);
    if (!p) personen.set(schluessel, { erst: zeit, rechner: false, profil: false, plattform: "unbekannt" });
    else if (zeit < p.erst) p.erst = zeit;
    return personen.get(schluessel)!;
  };
  const mailVon = (m: string | null | undefined) => String(m ?? "").trim().toLowerCase();
  const nummerVon = (t: string | null | undefined) => {
    const ziffern = String(t ?? "").replace(/\D/g, "");
    return ziffern.length >= 8 ? ziffern.slice(-9) : "";
  };
  const nachNummer = new Map<string, string>();
  const echteKontakte = eingabe.kontakte.filter((k) => (k.status ?? "") !== "Test" && isRealLead({ vorname: k.name, email: k.email }));
  for (const k of echteKontakte) {
    const mail = mailVon(k.email);
    const schluessel = mail ? `mail:${mail}` : `kontakt:${k.created_time}:${k.name ?? ""}`;
    const person = merke(schluessel, new Date(k.created_time).getTime());
    // Das Formular kennt die Plattform sicher; es gewinnt gegen jede Angabe aus der Anfrage.
    if (socialPlattform({ platform: k.platform }) !== "unbekannt") person.plattform = socialPlattform({ platform: k.platform });
    if (k.lead_id) nachLead.set(k.lead_id, schluessel);
    const nummer = nummerVon(k.phone);
    if (nummer && !nachNummer.has(nummer)) nachNummer.set(nummer, schluessel);
  }
  for (const l of eingabe.leads) {
    if (l.ist_test || !isRealLead(l) || !istFacebookQuelle(l.utm_source)) continue;
    const zeit = new Date(l.created_at).getTime();
    const mail = mailVon(l.email);
    const nummer = nummerVon(l.telefon);
    const schluessel = nachLead.get(l.id)
      ?? (mail && personen.has(`mail:${mail}`) ? `mail:${mail}` : undefined)
      ?? (nummer ? nachNummer.get(nummer) : undefined)
      ?? (mail ? `mail:${mail}` : `lead:${l.id}`);
    const p = merke(schluessel, zeit);
    p.rechner = true;
    if (p.plattform === "unbekannt") p.plattform = socialPlattform(l);
    if (eingabe.profilLeadIds.has(l.id)) p.profil = true;
  }
  const ergebnis: SocialTag[] = eingabe.tage.map((t) => ({ label: t.label, iso: t.iso, gesamt: 0, kontakt: 0, rechner: 0, profil: 0,
    facebook: 0, instagram: 0, unbekannt: 0, profilFacebook: 0, profilInstagram: 0 }));
  const nachIso = new Map(ergebnis.map((k) => [k.iso, k]));
  for (const p of personen.values()) {
    const iso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date(p.erst));
    const k = nachIso.get(iso);
    if (!k) continue;
    k.gesamt++;
    if (p.profil) k.profil++; else if (p.rechner) k.rechner++; else k.kontakt++;
    k[p.plattform]++;
    if (p.profil && p.plattform === "facebook") k.profilFacebook++;
    if (p.profil && p.plattform === "instagram") k.profilInstagram++;
  }
  return ergebnis;
}

export async function fetchSocialLeads(supabase: SupabaseClient, daysBack: number): Promise<SocialTag[]> {
  const tage: Array<{ label: string; iso: string }> = [];
  for (let i = daysBack; i >= 1; i--) {
    const r = berlinDayRange(i);
    tage.push({ label: r.label.slice(0, 6), iso: r.iso });
  }
  /* Ohne Untergrenze: Wer vor dem Fenster schon kam (Formular oder Kostenrechner), zählt im Fenster nicht neu. Beide Mengen
     sind klein (Facebook-Werbung seit 11/2026); stößt eine Abfrage an die 1.000-Zeilen-Grenze von PostgREST, steht
     das als Fehler im Diagramm statt still gekappter Balken. */
  const { data: kontakte, error: kErr } = await supabase
    .from("fb_leads").select("created_time, name, email, phone, platform, status, lead_id").limit(1000);
  if (kErr) throw new Error(`fb_leads (Verlauf): ${kErr.message}`);
  const { data: leads, error: lErr } = await supabase
    .from("leads")
    .select("id, created_at, utm_source, utm_medium, email, telefon, vorname, nachname, ist_test")
    .or(FACEBOOK_QUELLEN.map((q) => `utm_source.ilike.${q}`).join(","))
    .limit(1000);
  if (lErr) throw new Error(`leads (Verlauf Facebook): ${lErr.message}`);
  if ((kontakte ?? []).length >= 1000 || (leads ?? []).length >= 1000) {
    throw new Error("mehr als 1.000 Zeilen, Abfrage muss blättern");
  }
  const profilLeadIds = await profilLeadIdsVon(supabase, (leads ?? []).map((l: any) => String(l.id)));
  return socialLeadsJeTag({ kontakte: (kontakte ?? []) as any, leads: (leads ?? []) as any, profilLeadIds, tage });
}

/* ── Meta-Werbekosten (Registry #182, Martin 02.12.2026: „Facebook-Kosten fehlen") ──────────
   Dieselbe Quelle wie der Morgenbericht „SEO & SEA“: Meta Insights des Werbekontos, Ausgaben je Tag
   (Konto-Zeitzone Europe/Berlin), Summe über alle Kampagnen. Zugang: Env META_PAGE_TOKEN oder der
   Systemnutzer-Token aus dem Vault (`get_meta_leads_secrets`, derselbe wie für die Formular-Leads; er
   hat ads_read). Nicht lesbar ⇒ `error`, die Karte zeigt das sichtbar — keine stille 0. */
export const META_WERBEKONTO = "act_1357917132982741";
export interface MetaSpend {
  yesterday: number; period: number; periodDays: number; error?: string;
  /** Ausgaben je Tag des Zeitraums, Tage ohne Ausgaben mit 0 (Registry #185: landet in `meta_kosten_tag`). */
  tage?: Array<{ tag: string; kosten: number }>;
}

export function summiereMetaKosten(zeilen: Array<{ spend?: string | number; date_start?: string }>, gesternIso: string): { yesterday: number; period: number } {
  let period = 0;
  let yesterday = 0;
  for (const z of zeilen) {
    const n = Number(z.spend ?? 0);
    if (!Number.isFinite(n)) continue;
    period += n;
    if (z.date_start === gesternIso) yesterday += n;
  }
  return { yesterday, period };
}

/** Ausgaben je Tag für genau die angefragten Tage. Meta liefert für Tage ohne Ausgaben keine Zeile —
    die stehen hier mit 0, damit „0 ausgegeben" und „nicht bekannt" unterscheidbar bleiben. */
export function metaKostenJeTag(zeilen: Array<{ spend?: string | number; date_start?: string }>, tageIso: string[]): Array<{ tag: string; kosten: number }> {
  const jeTag = new Map<string, number>(tageIso.map((t) => [t, 0]));
  for (const z of zeilen) {
    const n = Number(z.spend ?? 0);
    if (!Number.isFinite(n) || !z.date_start || !jeTag.has(z.date_start)) continue;
    jeTag.set(z.date_start, jeTag.get(z.date_start)! + n);
  }
  return tageIso.map((tag) => ({ tag, kosten: Math.round(jeTag.get(tag)! * 100) / 100 }));
}

export async function fetchMetaSpend(
  supabase: SupabaseClient,
  periodDays: number,
  daysAgo = 1,
): Promise<MetaSpend> {
  const leer = (error: string): MetaSpend => ({ yesterday: 0, period: 0, periodDays, error });
  try {
    let token = Deno.env.get("META_PAGE_TOKEN")?.trim() || "";
    if (!token) {
      const { data, error } = await supabase.rpc("get_meta_leads_secrets");
      if (error) return leer(`Meta-Zugang nicht lesbar (${error.message})`);
      const v = Array.isArray(data) ? data[0] : data;
      token = String((v as any)?.pageToken ?? "").trim();
    }
    if (!token) return leer("kein Meta-Zugang hinterlegt");
    const konto = Deno.env.get("META_AD_ACCOUNT_ID")?.trim() || META_WERBEKONTO;
    const endIso = berlinDayRange(daysAgo).iso;
    const startIso = berlinDayRange(daysAgo + periodDays - 1).iso;
    const url = `https://graph.facebook.com/v21.0/${konto}/insights?` + new URLSearchParams({
      fields: "spend", time_increment: "1", limit: "100",
      time_range: JSON.stringify({ since: startIso, until: endIso }),
    });
    // Token nur im Header, nie in der Adresse (Protokolle).
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return leer(`Meta antwortet ${res.status}: ${String((body as any)?.error?.message ?? "").slice(0, 120)}`);
    const zeilen = ((body as any)?.data ?? []) as any[];
    const tageIso = Array.from({ length: periodDays }, (_, i) => berlinDayRange(daysAgo + periodDays - 1 - i).iso);
    return { ...summiereMetaKosten(zeilen, endIso), periodDays, tage: metaKostenJeTag(zeilen, tageIso) };
  } catch (e) {
    return leer(e instanceof Error ? e.message : String(e));
  }
}
