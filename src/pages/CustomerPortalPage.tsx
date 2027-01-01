import { useState, useEffect, useMemo, useRef, FC } from 'react';
import { Check, Bell, Clock, Phone, AlertCircle, ChevronDown, X, ArrowLeft, ArrowRight, Heart, FileText, ClipboardCheck } from 'lucide-react';
import { Nurse } from '../types';
import { displayName, initials } from '../components/portal/shared';
import {
  fetchLeadByToken,
  fetchNotfallTelefon,
  Lead,
  cap,
  formatEuro,
  setDeclinedCaregiver,
} from '../lib/supabase';
import { useMamamiaSession } from '../hooks/useMamamiaSession';
import { useCustomer, useCustomerKontakte, useJobOffer, useApplications, useInterests, useDismissedCaregivers, useAcceptedApplications, useMatchings, useCaregiver, useInvitedCaregivers, useInviteRateState, useLeadJobs } from '../lib/mamamia/hooks';
import { fruehereBuchung, vertragVorbelegung } from '../lib/vertragVorbelegung';
import { rankComparator } from '../lib/mamamia/matchingsRanking';
import { glaubhafteJahre } from '../lib/mamamia/badge';
import { prefetchCaregivers } from '../lib/mamamia/caregiverCache';
import { isAboutDeStale, regenerateGermanDescription } from '../lib/mamamia/caregiverAbout';
import { feedbackInRuhezeit, reportLeadEvent, rechnerLinkMelden, fetchLeadEvents, fetchLeadEventsOderNull, KOSTENRECHNER_URL } from '../lib/leadEvents';
import type { CaregiverSnapshot, EinladenQuelle, FormularQuelle, LeadEventMetadata, Messpunkt, ProfilQuelle } from '../lib/leadEvents';
import { identifyClarity } from '../lib/clarity';
import { portalToken } from '../lib/portalToken';
import { usePortalFassung } from '../lib/abTest';
import { EINLADEN_ABSTAND_MS, EINLADEN_VERSUCHE, EINLADEN_VERSUCHE_NACH_SPEICHERN } from '../lib/einladenWiederholung';
import { fehlerKurz, geraetKlasse } from '../lib/messWerte';
import {
  useRejectApplication,
  useStoreConfirmation,
  useInviteCaregiver,
  useDismissCaregiver,
  useUpdateCustomer,
  useUpdateJobDescription,
  useUpdateJobOfferDates,
} from '../lib/mamamia/mutations';
import {
  applyAcceptedOverlay,
  customerDisplayName,
  jobOfferArrivalDisplay,
  mapApplicationToUI,
  mapMatchingToNurse,
  mapCaregiverToNurse,
  mapMamamiaCustomerToPatientForm,
  resolveDeutschWishLevel,
  pickFinalConfirmedJob,
} from '../lib/mamamia/mappers';
import { mapPatientFormToUpdateCustomerInput, splitCustomerName } from '../lib/mamamia/patientFormMapper';
import { customerSalutation } from '../lib/names';
import { callMamamia, MamamiaError, istSitzungsFehler } from '../lib/mamamia/client';
import { buildMonthlyBreakdown, formatDeDate } from '../lib/pricing/monthlyBreakdown';
import {
  type Application,
  type NurseStatus,
  type PatientForm,
} from '../components/portal/shared';
import { BookedScreen } from '../components/portal/BookedScreen';
import { kontaktPositionAusUrl, kontaktVarianteAusUrl, martaUntenAusUrl, notfallAusVorschauUrl, NotfallFeld } from '../components/portal/GebuchtKontakt';
import { GebuchtSeite, notfallImHilfeBlatt } from '../components/portal/GebuchtSeite';
import { gebuchtVorschau, vorschauAlteSeite } from '../components/portal/gebuchtVorschau';
import { berlinTag } from '../lib/gebuchtStand';
import { gebuchtDatenAusPortal } from '../lib/gebuchtDaten';
import { ERREICHBAR } from '../lib/kontakt';
import { VertragSignieren } from '../components/portal/VertragSignieren';
import { AngebotCard } from '../components/portal/AngebotCard';
import { AppCard } from '../components/portal/AppCard';
import { AppCardDone } from '../components/portal/AppCardDone';
import { BeratungCTA } from '../components/portal/BeratungCTA';
// Einstieg wie am 25.09. mittags (Registry #102): Kasten „Noch 2 Minuten“ + schwebende Rückmeldung statt `AngebotFrage`.
import { AngebotsFeedback } from '../components/portal/AngebotsFeedback';
import { SucheStand } from '../components/portal/SucheStand';
import { PunktText } from '../components/portal/PunktText';
import { PORTAL_PUNKTE } from '../lib/heroPunkte';
import { kalenderTag } from '../components/portal/DateField';
import { reserviertBis as berechneReservierung, SCHNELL_ZUSAGEN } from '../lib/reservierung';
import type { FetchedLeadEvent } from '../lib/leadEvents';
import { MatchCard } from '../components/portal/MatchCard';
// Rückbau Registry #122: vor dem ersten Speichern wieder der Einstieg aus Stand 75b8df8 (Kostenkarte, Kasten
// „Noch 2 Minuten“, Karten mit „Einladen“ + Schloss, offenes Formular mit „Speichern“); Kopf und Häufige Fragen wie heute.
import { EinstiegVorSpeichern, WarumSheetVorSpeichern } from '../components/portal/EinstiegVorSpeichern';
import { EinladenSheetVorSpeichern, EinstiegPflegekraefteZuerst, type VorgemerkteKraft } from '../components/portal/EinstiegPflegekraefteZuerst';
import { AblaufGutePhase, EinstiegMinimal, LISTE_TITEL, PflegekraftZeile, TestsiegerKopf, ZeilenListe, formularKopf } from '../components/portal/EinstiegMinimal';
import { NEU_ANZAHL } from '../components/portal/PassendeListe';
import { PassendZeile } from '../components/portal/PassendZeile';
import { einladbareVormerkungen, eingeladenHinweis, ladeVormerkungen, MAX_VORMERKUNGEN, speichereVormerkungen } from '../lib/vormerkungen';
import { DANK_DAUER_MS, useToastWarteschlange } from '../lib/toastWarteschlange';
import { MatchCardVorSpeichern } from '../components/portal/MatchCardVorSpeichern';
import { MatchCardDone } from '../components/portal/MatchCardDone';
import { InterestCard, type InterestActionStatus } from '../components/portal/InterestCard';
import { ExpiredLinkScreen } from '../components/portal/ExpiredLinkScreen';
import type { ContractFormData } from '../components/portal/AngebotPruefenModal';
import { InfoPopup } from '../components/portal/InfoPopup';
import { ContactPopup } from '../components/portal/ContactPopup';
import { DeclineConfirmModal } from '../components/portal/DeclineConfirmModal';
import { InviteRateLimitModal } from '../components/portal/InviteRateLimitModal';
import { AngebotPruefenModal, buildVertragsDaten } from '../components/portal/AngebotPruefenModal';
import { CustomerNurseModal } from '../components/portal/CustomerNurseModal';
import { bedarfAusFormular, bedarfAusRechner, bedarfFuerProfil, type GespeicherteSituation, type KundenBedarf } from '../lib/passtZuIhnen';
import { zeigtSommerzuschlag } from '../components/portal/konditionen';
import { PflegekraftChat } from '../components/portal/PflegekraftChat';
import { SeiteHalten } from '../components/ui/SeiteHalten';
import { TELEFON_HREF } from '../lib/kontakt';
import { useSterneStand } from '../lib/sterne';
import { BestpreisSheet } from '../components/portal/PortalSheets';
import { SoGehtEsWeiter } from '../components/portal/SoGehtEsWeiter';
import { FaqListe } from '../components/portal/FaqListe';
import { MartaBox } from '../components/portal/MartaBox';
import { BewertungsZeile } from '../components/portal/BewertungsZeile';
import { ANGEBOT_ANSEHEN, AngebotAbschnitt, AngebotAblaufStand, BEREICH_TITEL, PFLEGE_ANSEHEN, PFLEGE_STATUS, PFLEGE_TITEL, AngebotEinleitung, AngebotKopfleiste, AngebotLeistung, AngebotPerson, AngebotSicherheit, AngebotSterne, AngebotTestsieger, EINLADEN_TITEL, EINLADEN_ZEILE, KOMPAKT_LOOK, SUCHE_LAEUFT_SATZ, interesseText, KompaktEinleitung, KompaktePflegekraefte, KompaktPflegekraefteBereich, KompaktVertrauen, angebotDatum, angebotFuer } from '../components/portal/KompaktEinstieg';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SectionHeader, EYEBROW, H2 } from '../components/ui/SectionHeader';
import { StatusBadge } from '../components/ui/StatusBadge';

// vdek-Auswertung zum 01.07.2026: bundesweiter Durchschnitt des Eigenanteils im ERSTEN
// Heimjahr. Bewusst das erste Jahr — später sinkt es durch den Leistungszuschlag, und wer
// jetzt entscheidet, vergleicht mit dem, was er zuerst zahlt. Beim nächsten vdek-Update
// (jeweils 01.01. und 01.07.) nachziehen. EINE Konstante für Kostenkarte und Aufklapper
// (bis Teil 3 des Redesigns stand die Zahl zweimal, einmal als Literal).
const HEIM_EIGENANTEIL = 3364;
const HEIM_QUELLE = 'vdek-Auswertung, Stand 1. Juli 2026';
// Registry #166: Profile (getCaregiver) im Hintergrund nur für die ersten Plätze der Reihenfolge vorladen.
const PROFILE_VORLADEN = 20;

// ─── Dev-Only Preview-Mode (NICHT für Production) ──────────────────────────
// Aktiviert via ?preview=bewerbung oder ?preview=interesse. Skipped den
// Token-Lookup + Mamamia und rendert die Portal-Seite mit hardcoded Dummy-
// Daten, damit UI-Iterationen ohne echte Test-Leads getestet werden können.
const PREVIEW_PARAM =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('preview')
    : null;
const IS_PREVIEW_BEWERBUNG = PREVIEW_PARAM === 'bewerbung';
const IS_PREVIEW_INTERESSE = PREVIEW_PARAM === 'interesse';
// Dev-only preview of the post-acceptance "gebucht" screen (BookedScreen).
// Seeds a dummy accepted application so the booked layout renders with
// dummy data — real Mamamia wiring (JobOffer.status==='accepted' + the
// confirmation read) is hooked up later.
const IS_PREVIEW_GEBUCHT = PREVIEW_PARAM === 'gebucht';
// Dev-only prototype of the online-signable Dienstleistungsvertrag (Stufe A).
const IS_PREVIEW_VERTRAG = PREVIEW_PARAM === 'vertrag';
// Dev-only prototype of the (translated, guard-railed) chat with the applied
// caregiver — opens the chat directly over the bewerbung layout.
const IS_PREVIEW_CHAT = PREVIEW_PARAM === 'chat';
// Dev-only preview of the patient form (AngebotCard expanded). Forces
// patientSaved=false + no pending applications, so the Patientendaten-Card
// ist sichtbar und der Wizard durchspielbar — sonst versteckt das Portal
// die Karte sobald entweder Bewerbungen offen sind oder das Profil als
// gespeichert gilt.
const IS_PREVIEW_PATIENT = PREVIEW_PARAM === 'patient';
// Dev-only: ?preview=patient&telefon=0 zeigt den Patientenbogen für einen Lead
// OHNE Rückrufnummer (Kontakt in drei Schritten, Registry #76) — dann steht das
// Pflichtfeld „Telefonnummer für Rückfragen" in „Einsatzort & Start" leer.
const PREVIEW_OHNE_TELEFON =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('telefon') === '0'
    : false;
// Dev-only preview: Profil erfasst, 0 Bewerbungen, 0 Interest → der
// "ready"-State ("Profil vollständig. Bewerbungen werden für Sie
// vorbereitet. ✨"). Wird vom Multi-Job-Vorschau (?preview=jobs) als
// Detail-View für geplante Jobs ohne Bewerbungen genutzt.
const IS_PREVIEW_WARTET = PREVIEW_PARAM === 'wartet';
// ?preview=wartet&leer=1 — keine sichtbaren Pflegekräfte (Leer-Zustand prüfen, 25.09.).
const IS_PREVIEW_LEER =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('leer') === '1';
const IS_PREVIEW_ANY = IS_PREVIEW_BEWERBUNG || IS_PREVIEW_INTERESSE || IS_PREVIEW_GEBUCHT || IS_PREVIEW_CHAT || IS_PREVIEW_PATIENT || IS_PREVIEW_WARTET;

// PROTOTYP 14.10.2026 — Kontaktbereich im ALTEN Gebucht-Bildschirm (BookedScreen + GebuchtKontakt). NUR in der Vorschau
// ?preview=gebucht&seite=alt, außerhalb AUS (undefined). Echte Kunden bekommen die Nummer seit Registry #139 auf der neuen
// GebuchtSeite (RPC notfall_telefon); BookedScreen (Rückweg GEBUCHT_SEITE_NEU = false) bleibt ohne Bereich. Schalter:
//   &kontakt=1|2|3          Variante (ohne Parameter: Empfehlung V1); &kontakt=aus = ohne Bereich (Vergleich mit heute)
//   &unten=marta|siegel     Seitenende: Marta-Kasten wie heute | nur Siegel und Sterne (Entscheidung 4)
//   &kontaktpos=oben|unten  Bereich unter der Einleitung (Standard) | unter „Als Nächstes"
//   &notfall=…              Notfallnummer zur Laufzeit (nie im Code); ohne Parameter der Platzhalter
//   &vertrag=offen          Zustand „Vertrag offen" (Pflegekraft gebucht, Vertrag noch nicht unterschrieben)
const VORSCHAU_SUCHE = IS_PREVIEW_GEBUCHT && typeof window !== 'undefined' ? window.location.search : null;
const GEBUCHT_KONTAKT = VORSCHAU_SUCHE !== null && new URLSearchParams(VORSCHAU_SUCHE).get('kontakt') !== 'aus'
  ? {
      variante: kontaktVarianteAusUrl(VORSCHAU_SUCHE),
      notfallTelefon: notfallAusVorschauUrl(VORSCHAU_SUCHE),
      martaUnten: martaUntenAusUrl(VORSCHAU_SUCHE),
      position: kontaktPositionAusUrl(VORSCHAU_SUCHE),
    }
  : undefined;
// Neue Gebucht-Seite (GebuchtSeite, Spezifikation gebucht-seite-2026-10-15). Vorschau ?preview=gebucht mit Zuständen und
// Schaltern aus components/portal/gebuchtVorschau.ts (&zustand=…, &folge=…, &notfall=… usw.); `&seite=alt` zeigt dort die
// alte Seite (BookedScreen) samt den Schaltern oben.
const GEBUCHT_NEU_VORSCHAU = VORSCHAU_SUCHE !== null && !vorschauAlteSeite(VORSCHAU_SUCHE);
// Registry #139: Echte gebuchte Kunden sehen die neue Gebucht-Seite (Martin 24.10.2026: „Passt so"), Daten aus
// lib/gebuchtDaten.ts. Rückweg ohne Revert: false ⇒ wieder BookedScreen.
const GEBUCHT_SEITE_NEU = true;
/** Vorschau-Zustand „Vertrag offen" (sonst sperrt die Vorschau ihn: PREVIEW_SIGNED_FORM gilt als unterschrieben). */
const IS_PREVIEW_GEBUCHT_VERTRAG_OFFEN = VORSCHAU_SUCHE !== null && new URLSearchParams(VORSCHAU_SUCHE).get('vertrag') === 'offen';

// Sub-Nav-Zeile mit Job-Kontext (Status-Badge + Zeitraum links) +
// "Alle Einsätze →" rechts, wenn der Kunde aus der Multi-Job-Übersicht
// (?preview=jobs) in einen Detail-Preview rein-navigiert ist.
//
// URL-Params:
//   back=jobs                              Sub-Nav anzeigen
//   status=laufend|geplant|abgeschlossen   Badge
//   von=01.07.2026                         Start-Datum
//   bis=12.08.2026                         End-Datum (optional, sonst "offen")
//   count=4                                Gesamtanzahl Einsätze
//                                          ("Alle…"-Link nur wenn >1)
//   abgeschlossen=1                        BookedScreen rendert
//                                          "Einsatz beendet" statt
//                                          "Vielen Dank — gerade gebucht"
function readJobsBackParams() {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  if (q.get('back') !== 'jobs') return null;
  return {
    status: q.get('status') as 'laufend' | 'gebucht' | 'geplant' | 'abgeschlossen' | null,
    von: q.get('von') || '',
    bis: q.get('bis') || '',
    count: Number(q.get('count') || '1'),
    abgeschlossen: q.get('abgeschlossen') === '1',
  };
}
const JOBS_BACK = readJobsBackParams();
const HAS_JOBS_BACK = JOBS_BACK !== null;
const IS_EINSATZ_BEENDET = JOBS_BACK?.abgeschlossen === true;

// Multi-Job (Variant A): a `?job=<lead_jobs.id>` deep link scopes this portal
// to one specific job. Passed to useMamamiaSession → the edge function
// re-onboards with that job_offer_id (ownership-checked; foreign/unknown id
// falls back to the lead's default job). Absent → default job (every old link).
const JOB_ID_PARAM =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('job')
    : null;
// Token kommt nicht mehr aus der Adresse allein: index.html nimmt ihn dort
// heraus, bevor GTM die Seite meldet (Registry #134).
const TOKEN_PARAM = portalToken();
// Diagnose-Leiste auch auf Prod einschaltbar (?debug=1) — siehe Kommentar
// an der Leiste selbst. Bewusst ein URL-Parameter und keine Bauzeit-
// Variable: gebraucht wird sie genau dort, wo nicht gebaut wird.
const DEBUG_PARAM =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('debug') === '1'
    : false;
// Sprungziel aus Mail-CTAs (z. B. goto=bewerbungen aus der Bewerbungs-Mail):
// nach dem Laden der Mamamia-Daten scrollt das Portal zur Ziel-Sektion,
// statt den Kunden oben auf der Startansicht abzusetzen.
const GOTO_PARAM =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('goto')
    : null;
// Deeplink aus der Angebotsmail: `&cg=<caregiver_id>` öffnet direkt das Profil
// der dort empfohlenen Pflegekraft ("Maria kennenlernen →"). Die Mail zeigt
// dieselbe Frau, die hier oben in der Liste steht — der Klick soll sie auch
// wirklich aufschlagen, nicht nur die Startansicht.
// Unbekannte oder nicht mehr verfügbare ID: passiert einfach nichts, der Kunde
// landet regulär im Portal. Keine Fehlermeldung für etwas, das er nicht
// verursacht hat.
const CG_PARAM = (() => {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('cg');
  if (!raw || !/^\d{1,10}$/.test(raw)) return null;
  return Number(raw);
})();
// Link back to the real "Alle meine Einsätze" overview (?view=jobs) — only
// meaningful once we arrived here scoped to a specific job via ?job=…
const JOBS_OVERVIEW_HREF =
  TOKEN_PARAM ? `?${new URLSearchParams({ token: TOKEN_PARAM, view: 'jobs' }).toString()}` : '?view=jobs';

// Feature-Flag: Chat (PflegekraftChat) ist im Backend noch nicht via
// WhatsApp/caregiver-chat angebunden + Brief-Style-UX wird noch getestet.
// Bis explizit freigegeben → keine Chat-Entry-Points für echte Kunden
// (Buttons in MatchCard/AppCard/NurseModal werden ausgeblendet). In allen
// Preview-Modi bleibt der Chat sichtbar, damit wir weiter intern testen
// können. Aktivieren: einfach hier auf `true` flippen + 1 commit.
const CHAT_ENABLED = IS_PREVIEW_ANY;

const PREVIEW_LEAD: Lead = {
  id: 'preview-lead-1',
  email: 'mueller@example.com',
  vorname: 'Anna',
  nachname: 'Müller',
  anrede: 'Frau',
  anrede_text: 'Frau',
  telefon: PREVIEW_OHNE_TELEFON ? null : '+49 89 1234567',
  status: 'angebot_angefordert',
  token: 'preview-token',
  token_expires_at: null,
  token_used: true,
  care_start_timing: 'sofort',
  kalkulation: {
    bruttopreis: 3050,
    eigenanteil: 1718.75,
    // Items 1:1 wie `berechneZuschüsse` (project 3/lib/calculation.ts) sie für
    // diesen Lead liefert — am 12.08.2026 gegen die Live-`subsidies_config`
    // geprüft. Genau DREI Posten stehen auf `in_kalkulation: true`:
    //   pflegegeld · entlastungsbudget_neu · steuervorteil
    // (verhinderungspflege, kurzzeitpflege, entlastungsbetrag,
    // wohnraumanpassung, pflegehilfsmittel, hilfe_zur_pflege sind aktiv, aber
    // NICHT in der Kalkulation.)
    //
    // Werte für diesen Lead (Pflegegrad 4, Brutto 3.050 €):
    //   Pflegegeld PG4      800,00 €/Mon (fix aus subsidies_values)
    //   Entlastungsbudget   197,92 €/Mon (2.375 €/Jahr ÷ 12, seit 1.1.2027)
    //   Steuervorteil       333,33 €/Mon (min(3.050×12×20 %, 4.000) ÷ 12
    //                                     — die 4.000-€-Deckelung greift)
    //   Summe 1.331,25 → Eigenanteil 1.718,75 €
    //
    // Der Mock stand bis 12.08. auf zwei Posten (Pflegegeld 545 €,
    // „Steuerersparnis" 355 €) — das Entlastungsbudget fehlte ganz und die
    // Steuerzahl war frei erfunden. Beim Ändern hier: gegen
    // `berechneZuschüsse` gegenrechnen, nicht schätzen.
    zuschüsse: {
      gesamt: 1331.25,
      items: [
        { name: 'pflegegeld', label: 'Pflegegeld', beschreibung: '', betrag_monatlich: 800, betrag_jaehrlich: 9600, typ: 'monatlich', hinweis: null, in_kalkulation: true },
        { name: 'entlastungsbudget_neu', label: 'Entlastungsbudget (je nach Pflegegrad 1.100 bis 3.000 Euro/Jahr)', beschreibung: '', betrag_monatlich: 197.92, betrag_jaehrlich: 2375, typ: 'jaehrlich', hinweis: 'Bis zu 2.375 €/Jahr (seit 1.1.2027)', in_kalkulation: true },
        { name: 'steuervorteil', label: 'Steuerliche Absetzbarkeit', beschreibung: '', betrag_monatlich: 333.33, betrag_jaehrlich: 4000, typ: 'jaehrlich', hinweis: 'Max. 4.000 € pro Jahr (= ca. 333 €/Monat). 20% der Kosten, direkt von der Steuerschuld abziehbar.', in_kalkulation: true },
      ],
    },
    // Realistischer anspruchsvoller Lead, damit der Chat-Preview die volle
    // Bandbreite kontextueller Chip-Vorschläge zeigt: Ehepaar (couple-care),
    // PG4 (pflegegrad-hoch), Rollstuhl (mobility), Demenz, Nachteinsätze,
    // gutes Deutsch + Deutsch-Confirmation Chip.
    formularDaten: {
      betreuung_fuer: 'ehepaar',
      pflegegrad: 4,
      mobilitaet: 'rollstuhl',
      nachteinsaetze: 'taeglich',
      deutschkenntnisse: 'sehr-gut',
      demenz: 'ja',
      fuehrerschein: 'ja',
      geschlecht: 'weiblich',
    },
    aufschluesselung: [],
  } as any,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as Lead;

// Gespeicherte Pflegesituation der Vorschau nach dem Speichern (?preview=wartet, bewerbung …), dort gibt es kein mamamia.
// Wie im freigegebenen Bild runde5/a_icons_v3 (14.11.2026): zwei Personen, Rollator, Demenz, Harninkontinenz, Nacht.
const PREVIEW_PFLEGESITUATION: GespeicherteSituation = {
  anzahl: '2', mobilitaet: 'Rollatorfähig', demenz: 'Mittelgradig', inkontinenz: 'Harninkontinenz', nacht: 'Bis zu 1 Mal',
};

const PREVIEW_INTEREST_PROFILE = {
  nationality: 'Polnisch',
  yearOfBirth: 1964,
  weight: '51–60 kg',
  height: '151–160 cm',
  maritalStatus: 'Verwitwet',
  drivingLicense: false,
  isNurse: false,
  smoking: 'no' as const,
  qualifications: 'Demenzbetreuung, Mobilisierung, Wundversorgung',
  motivation: 'Ich freue mich, älteren Menschen ein liebevolles Zuhause zu erhalten.',
  aboutDe: 'Maria ist eine ruhige, einfühlsame Frau, die gerne backt und sich für klassische Musik begeistert. Sie ist seit 6 Jahren in der 24h-Pflege tätig und hat in dieser Zeit 14 Familien begleitet — zuletzt zehn Wochen lang eine Familie in München. Was sie besonders auszeichnet: ihre Geduld und ihr feines Gespür für die Tagesform der Patienten — das schenkt Sicherheit und Ruhe in den Alltag.',
  furtherHobbies: 'Sie hört gerne klassische Musik und backt traditionelle polnische Kuchen.',
  hobbies: ['Backen', 'Musik', 'Gartenarbeit'],
  personalities: ['einfühlsam', 'ruhig', 'zuverlässig', 'herzlich'],
  acceptedMobilities: ['Mobil', 'Rollator', 'Bettlägerig'],
  otherLanguages: [{ name: 'Englisch', level: 'A2' }],
};

const PREVIEW_INTEREST_ASSIGNMENTS = [
  { startDate: '10.01.2026', endDate: '20.03.2026', postalCode: '80331', city: 'München', duration: '10 Wochen' },
  { startDate: '01.09.2025', endDate: '15.11.2025', postalCode: '50667', city: 'Köln', duration: '10 Wochen' },
];

const PREVIEW_INTEREST = {
  // Unique caregiver_id (≠ PREVIEW_APPLICATION 999001) damit das Szenario
  // "pending Bewerbung von Maria UND offenes Interesse von Krystyna" im
  // preview=bewerbung Modus getestet werden kann.
  id: 999020,
  caregiver_id: 999020,
  rejected_at: null,
  caregiver: {
    id: 999020,
    first_name: 'Krystyna',
    last_name: 'Nowicka',
    gender: 'female' as const,
    year_of_birth: 1964,
    birth_date: '1964-03-15',
    germany_skill: 'level_3',
    care_experience: '6',
    available_from: new Date().toISOString(),
    last_contact_at: new Date().toISOString(),
    last_login_at: new Date().toISOString(),
    is_active_user: true,
    hp_total_jobs: 14,
    hp_total_days: 1200,
    hp_avg_mission_days: 84,
    avatar_retouched: { aws_url: 'https://i.pravatar.cc/200?img=47' },
  },
};

const PREVIEW_APPLICATION: Application = {
  id: 'preview-app-1',
  nurse: {
    caregiverId: 999001,
    name: 'Maria Kowalska',
    age: 62,
    experience: '6 Jahre Erfahrung',
    experienceYears: 6,
    availability: 'sofort verfügbar',
    availableSoon: true,
    language: { level: 'Gut', bars: 3 },
    color: '#8B7355',
    addedTime: 'vor 12 Min.',
    isLive: true,
    gender: 'female',
    image: 'https://i.pravatar.cc/200?img=47',
    history: { assignments: 14, avgDurationMonths: 2.8 },
    // Demo-PDF (Mozilla pdf.js TraceMonkey-Paper, öffentlich verfügbar) —
    // wird im Preview-Modus gerendert, damit man die Referenz-Download-UX
    // testen kann. Direkter PDF-Link (kein Viewer-HTML), damit der Blob-
    // Download in handleReferenceDownload greift; GitHub Pages liefert
    // Access-Control-Allow-Origin:* — wie der echte S3-Bucket.
    referencePdfUrl: 'https://mozilla.github.io/pdf.js/web/compressed.tracemonkey-pldi-09.pdf',
  },
  agencyName: 'Mamamia',
  appliedAt: 'vor 12 Min.',
  status: 'new',
  isInvited: true,
  message:
    'Ich freue mich auf den Einsatz bei Ihnen. Ich bin seit vielen Jahren in der 24h-Betreuung tätig und habe besondere Erfahrung mit demenziell veränderten Patienten.',
  coverMessage:
    'Guten Tag! Ich habe Ihre Anfrage gesehen und würde Sie sehr gerne unterstützen. Ich habe mehrere Jahre Erfahrung in der Demenzbetreuung, koche gerne und mag es, gemeinsam spazieren zu gehen. Ich freue mich darauf, Sie kennenzulernen. — Maria',
  offer: {
    monatlicheKosten: 2850,
    anreisedatum: '19.05.2026',
    abreisedatum: '19.07.2026',
    anreisekosten: 125,
    abreisekosten: 125,
    reisetage: 'Mo + Mi',
    feiertagszuschlag: 100,
    kuendigungsfrist: '4 Wochen Kündigungsfrist',
    submittedAt: 'vor 12 Min.',
  },
};

// Beispiel-Vertragsdaten für die ?preview=gebucht Ansicht — simuliert einen
// bereits unterschriebenen Vertrag, damit der gebucht-Screen die read-only
// Vertragspräsentation zeigt (statt „Vertrag folgt").
const PREVIEW_SIGNED_FORM: ContractFormData = {
  anrede: 'Frau', vorname: 'Gerda', nachname: 'Krumbholz',
  strasse: 'Musterstraße 12', einsatzort: '80331, München', telefon: '', email: '',
  agGleich: false,
  agAnrede: 'Herr', agVorname: 'Steffen', agNachname: 'Krumbholz',
  agStrasse: 'Beispielweg 5', agOrt: '80333, München', agTelefon: '089 1234567', agEmail: 'steffen@example.de',
  kpAnrede: 'Herr', kpVorname: 'Steffen', kpNachname: 'Krumbholz',
  kpTelefon: '089 1234567', kpEmail: 'steffen@example.de',
  signatur: 'Steffen Krumbholz',
};

// Deutsch-Stufe überall „Gut“ wie der Wunsch des Vorschau-Leads (sehr-gut): live zeigt die Liste nur Kräfte mit der
// Wunsch-Stufe (`matchesGermanyWish`, strikt), und der Minimal-Einstieg zeigt bei jeder Kraft den Preis des Kunden
// (Registry #147, 08.11.2026). Mit gemischten Stufen stünde in der Vorschau neben „Deutsch Grund“ der Preis für „Gut“.
const WEITERE_VORSCHAU: Array<{ nurse: Nurse; caregiverId: number }> = ([
  ['Maria Zielińska', 52, 6, 'Mittel'], ['Barbara Wójcik', 60, 10, 'Gut'], ['Krystyna Mazur', 63, 14, 'Gut'], ['Jolanta Krawczyk', 49, 3, 'Mittel'], ['Teresa Kaczmarek', 58, 9, 'Gut'],
  ['Danuta Piotrowska', 61, 11, 'Gut'], ['Elżbieta Grabowska', 55, 5, 'Mittel'], ['Agnieszka Nowicka', 47, 4, 'Gut'], ['Małgorzata Pawłowska', 59, 8, 'Gut'], ['Renata Michalska', 56, 7, 'Mittel'],
  ['Halina Król', 64, 15, 'Gut'], ['Grażyna Wieczorek', 53, 6, 'Gut'], ['Beata Jabłońska', 50, 5, 'Mittel'], ['Dorota Majewska', 57, 9, 'Gut'], ['Iwona Olszewska', 62, 12, 'Gut'],
] as const).map(([name, age, jahre, stufe], i) => ({ caregiverId: 999020 + i, nurse: {
  caregiverId: 999020 + i, name, age, experience: `${jahre} J. Erfahrung`, experienceYears: jahre, availability: 'sofort verfügbar', availableSoon: true,
  language: { level: stufe, bars: stufe === 'Gut' ? 3 : 2 }, color: ['#8B7355', '#A18973', '#B5A184', '#6B5444'][i % 4], addedTime: 'heute', isLive: true, gender: 'female' as const,
  history: { assignments: 1 + (i % 4), avgDurationMonths: 2.5 },
} }));
// Vorschau: Beispielzahl für „5 von 267“ (Registry #216), weil es hier nur 20 Beispielkräfte gibt. Im echten Portal zählt
// `pflegekraftAuswahl.mitFoto`.
const VORSCHAU_MIT_FOTO = 267;
const PREVIEW_MATCHINGS: Array<{ nurse: Nurse; caregiverId: number }> = [
  { caregiverId: 999010, nurse: { caregiverId: 999010, name: 'Anna Nowak', age: 58, experience: '8 J. Erfahrung', experienceYears: 8, availability: 'sofort verfügbar', availableSoon: true, language: { level: 'Gut', bars: 3 }, color: '#8B7355', addedTime: 'heute', isLive: true, gender: 'female', image: 'https://i.pravatar.cc/200?img=44', history: { assignments: 22, avgDurationMonths: 3.1 } } },
  { caregiverId: 999011, nurse: { caregiverId: 999011, name: 'Ewa Lewandowski', age: 65, experience: '12 J. Erfahrung', experienceYears: 12, availability: 'verfügbar ab 02.06.', availableSoon: true, language: { level: 'Gut', bars: 3 }, color: '#A18973', addedTime: 'gestern', isLive: true, gender: 'female', image: 'https://i.pravatar.cc/200?img=49', history: { assignments: 35, avgDurationMonths: 3.6 } } },
  { caregiverId: 999012, nurse: { caregiverId: 999012, name: 'Helena Wiśniewska', age: 54, experience: '4 J. Erfahrung', experienceYears: 4, availability: 'sofort verfügbar', availableSoon: true, language: { level: 'Gut', bars: 3 }, color: '#B5A184', addedTime: 'vor 2 Tagen', isLive: true, gender: 'female', image: 'https://i.pravatar.cc/200?img=45', history: { assignments: 9, avgDurationMonths: 2.4 } } },
  { caregiverId: 999013, nurse: { caregiverId: 999013, name: 'Pavel Kowalski', age: 61, experience: '7 J. Erfahrung', experienceYears: 7, availability: 'verfügbar ab 26.05.', availableSoon: true, language: { level: 'Gut', bars: 3 }, color: '#6B5444', addedTime: 'heute', isLive: true, gender: 'male', image: 'https://i.pravatar.cc/200?img=12', history: { assignments: 18, avgDurationMonths: 2.9 } } },
  // Fünfte Kraft nur in ?preview=patient (Kompakt-Einstieg, 03.10.): „5 passende Pflegekräfte" wie in
  // der Angebotsmail. Die übrigen Vorschau-Zustände bleiben bei vier und damit vergleichbar.
  ...(IS_PREVIEW_PATIENT
    ? [{ caregiverId: 999014, nurse: { caregiverId: 999014, name: 'Irena Pawlak', age: 57, experience: '7 J. Erfahrung', experienceYears: 7, availability: 'sofort verfügbar', availableSoon: true, language: { level: 'Gut', bars: 3 }, color: '#A18973', addedTime: 'heute', isLive: true, gender: 'female' as const, image: 'https://i.pravatar.cc/200?img=32', history: { assignments: 2, avgDurationMonths: 2.2 } } }]
    : []),
  // Weitere Vorschau-Kräfte für „5 weitere Pflegekräfte anzeigen“ (Entwurf 14.11.2026), nur in ?preview=patient.
  ...(IS_PREVIEW_PATIENT ? WEITERE_VORSCHAU : []),
];

// Ältere Snapshots tragen die ungeprüfte Zahl von damals (Registry #233).
function erfahrungAusSnapshot(s: CaregiverSnapshot): Pick<Nurse, 'experience' | 'experienceYears'> {
  const jahre = glaubhafteJahre(s.experienceYears, s.age);
  return { experience: jahre > 0 ? `${jahre} J. Erfahrung` : '', experienceYears: jahre };
}

// Rekonstruiert eine Nurse aus einem gespeicherten CaregiverSnapshot (volle
// Karte: Foto, Erfahrung, Sprache, Historie) ODER — wenn kein Snapshot da ist
// (z. B. Alt-Einladung, die nur den Namen geloggt hat) — aus dem Namen allein
// (MatchCardDone zeigt dann Initialen + Name + Status, kein Alter). Damit ist
// "Bereits bearbeitet" unabhängig davon, ob Mamamia die PK noch in den
// Matchings zurückgibt.
function nurseFromProcessedEvent(cgId: number, name: string, snapshot?: CaregiverSnapshot): Nurse {
  const base = {
    caregiverId: cgId, availability: '', availableSoon: false, addedTime: '',
    isLive: false, gender: 'female' as const,
  };
  if (snapshot) {
    return {
      ...base,
      name: snapshot.name || name || '?',
      age: snapshot.age ?? 0,
      ...erfahrungAusSnapshot(snapshot),
      language: { level: snapshot.languageLevel ?? '', bars: snapshot.languageBars ?? 0 },
      color: snapshot.color ?? '#71717A',
      image: snapshot.image,
      history: (snapshot.historyAssignments != null || snapshot.historyAvgDurationMonths != null)
        ? { assignments: snapshot.historyAssignments ?? 0, avgDurationMonths: snapshot.historyAvgDurationMonths ?? 0 }
        : undefined,
    };
  }
  return {
    ...base,
    name: name || '?', age: 0, experience: '', experienceYears: 0,
    language: { level: '', bars: 0 }, color: '#B5A184', image: undefined,
  };
}

// Baut einen CaregiverSnapshot aus einer Nurse — beim Einladen mitgeloggt,
// damit "Bereits bearbeitet" die PK später voll rekonstruieren kann, auch wenn
// Mamamia sie nicht mehr in den Matchings liefert. Gleiche Felder wie der
// Snapshot bei caregiver_declined.
function snapshotFromNurse(n: Nurse): CaregiverSnapshot {
  return {
    name: n.name,
    age: n.age,
    image: n.image,
    color: n.color,
    experience: n.experience,
    experienceYears: n.experienceYears,
    languageLevel: n.language?.level,
    languageBars: n.language?.bars,
    historyAssignments: n.history?.assignments,
    historyAvgDurationMonths: n.history?.avgDurationMonths,
  };
}

// Numerische Bridge-Referenz einer accepted App für den
// lead_application_acceptances-Upsert (route.ts verlangt Number.isFinite):
// echte Bewerbungs-IDs sind bereits numerisch; synthetische fc-Apps
// (agentur-seitige Annahme, PR #378) tragen die mamamia-final_confirmation-ID
// hinter dem 'fc-'-Präfix — die einzige echte mamamia-Referenz in dem Fall.
// null = keine belastbare Referenz → der „Vertrag jetzt abschließen"-Button
// wird gar nicht erst angeboten (fail-soft).
function acceptanceApplicationId(appId: string): number | null {
  const raw = appId.startsWith('fc-') ? appId.slice(3) : appId;
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// ─── Main Page ────────────────────────────────────────────────────────────────

const CustomerPortalPage: FC = () => {
  // Prototyp-Takeover: online-signierbarer Vertrag (?preview=vertrag).
  // IS_PREVIEW_VERTRAG ist eine Modul-Konstante → konsistent über alle Renders
  // (Rules-of-Hooks-safe, da der Early-Return-Pfad sich nie ändert).
  if (IS_PREVIEW_VERTRAG) return <VertragSignieren />;

  // ─── Lead loading via token ──────────────────────────────────────────────────
  // Preview-Mode: hardcoded Lead + skip Supabase fetch.
  const [lead, setLead] = useState<Lead | null>(IS_PREVIEW_ANY ? PREVIEW_LEAD : null);
  const [leadLoading, setLeadLoading] = useState(!IS_PREVIEW_ANY);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [leadStoerung, setLeadStoerung] = useState(false);
  // Token the customer arrived with — exposed to ExpiredLinkScreen so its
  // "Neuen Link senden" button can identify the lead. null when no ?token
  // in the URL (different UX branch: no regen offered, just contact CTA).
  const [tokenFromUrl, setTokenFromUrl] = useState<string | null>(null);
  // A/B-Test (Registry #236): die Frage läuft neben dem Laden des Angebots, damit gleich die richtige Fassung dasteht.
  const portalFassung = usePortalFassung(IS_PREVIEW_ANY ? null : portalToken());

  useEffect(() => {
    if (IS_PREVIEW_ANY) return;
    const token = portalToken();
    setTokenFromUrl(token);
    if (!token) {
      // No token → nothing to show. No demo fallback (CLAUDE.md §1).
      setLeadError('Ihr persönlicher Link fehlt. Bitte öffnen Sie die E-Mail erneut und klicken Sie auf den Angebots-Link.');
      setLeadLoading(false);
      return;
    }
    // `m` ist die Quell-Markierung aus den Mail-Links. `best` = Bestätigungsmail des Rechners (Registry #207):
    // erst die wartende Anfrage abschicken lassen, dann das Angebot laden.
    const mailSource = new URLSearchParams(window.location.search).get('m');
    (mailSource === 'best' ? rechnerLinkMelden(token) : Promise.resolve(true)).then((linkOk) => (
      // Ungewiss, ob die neuen Angaben angekommen sind: Störungsseite („Erneut versuchen“ lädt neu und meldet
      // den Link noch einmal) statt des alten Angebots.
      linkOk ? fetchLeadByToken(token) : { lead: null, error: 'rechner-link', stoerung: true }
    )).then(({ lead: l, error, stoerung }) => {
      if (stoerung) {
        // Datenbank/Netz gestört: der Link ist nicht geprüft, also nicht „abgelaufen“ sagen
        // und keinen neuen Link anbieten (der scheitert in der Störung genauso). Registry #189.
        setLeadStoerung(true);
        reportLeadEvent(token, 'portal_ladefehler', { quelle_laden: 'stoerung' }, false);
      } else if (error || !l) {
        setLeadError('Ihr Angebot konnte nicht geladen werden. Bitte öffnen Sie den Link aus Ihrer E-Mail erneut.');
        reportLeadEvent(token, 'portal_ladefehler', { quelle_laden: 'lead' }, false);
      } else {
        setLead(l);
        // Registry #145: vorgemerkte Pflegekräfte dieses Tokens (übersteht ein Neuladen) — nur im Modus „Pflegekräfte
        // zuerst“, nicht bei `?einstieg=alt` / `?einstieg=kompakt` (Nachbesserung 2).
        if (modusPflegekraefteZuerst) setVorgemerkt(ladeVormerkungen(l.token));
        // Im selben Render wie der Lead: kein einziges Bild im Ausgangszustand
        // für Kunden, die schon abgesendet haben (siehe `schonAbgesendet`).
        if (l.patient_form_at) setPatientSaved(true);
        // Report back to the kostenrechner lead so the Nachfass emails know
        // the customer reached the portal. Fire-and-forget. `m` ist die
        // Quell-Markierung aus den Nachfass-Mail-Links (pn1/pn2/pn3/wp) —
        // damit wird messbar, welche Mail den Besuch gebracht hat.
        reportLeadEvent(l.token, 'portal_opened', mailSource ? { mail_source: mailSource } : undefined);
        // Jedes Öffnen zählen: portal_opened wird serverseitig auf das ERSTE
        // Öffnen dedupliziert (Handoff nach dem Wizard), deshalb waren
        // Rückkehrer aus den Mails unsichtbar — Clarity 07.09.2026 zeigte
        // Gmail/t-online/freenet als Referrer, die DB 0 Treffer. Kein
        // Nachfass-Zweig, keine Mail: reine Messung.
        let referrerHost = '';
        try { referrerHost = document.referrer ? new URL(document.referrer).host : ''; } catch { /* kein Referrer */ }
        reportLeadEvent(l.token, 'portal_reopened', {
          ...(mailSource ? { mail_source: mailSource } : {}),
          ...(referrerHost ? { referrer: referrerHost } : {}),
          ...geraetKlasse(navigator.userAgent, window.innerHeight, navigator.maxTouchPoints > 1),
        });
        // Stitch this portal session to the customer's earlier
        // kostenrechner session in Clarity. The kalkulation page does the
        // matching identify on its side. Lead-ID, nie den Token (Kontozugang).
        // Idempotent + retries until the GTM-loaded Clarity tag is ready.
        identifyClarity(l.id);
      }
      setLeadLoading(false);
    });
  }, []);

  // Applications state. Empty by default — populated once Mamamia session
  // is ready and `listApplications` returns. No mock seeds (CLAUDE.md §1).
  const [applications, setApplications] = useState<Application[]>(
    IS_PREVIEW_GEBUCHT
      ? [{ ...PREVIEW_APPLICATION, status: 'accepted' }]
      : (IS_PREVIEW_BEWERBUNG || IS_PREVIEW_CHAT)
      ? [PREVIEW_APPLICATION]
      : [],
  );
  // Per-session local overrides keyed by caregiverId. Server is source of truth
  // for persistence (invitedCaregiverIds via listInvitedCaregiverIds RPC,
  // lead.declined_caregiver_ids via Supabase column). This map only carries
  // optimistic updates between the user's click and the server-side refetch.
  //   - id → 'invited':  user just clicked Einladen (before refetchInvited)
  //   - id → 'declined': user just clicked Nein danke (before lead refresh)
  //   - id → 'pending':  user just undid a declined match (mask server side)
  // Resolved status per caregiver is derived in `nurseStatusById` (useMemo).
  const [statusOverrides, setStatusOverrides] = useState<Map<number, NurseStatus>>(new Map());
  const [selectedNurse, setSelectedNurse] = useState<Nurse | null>(null);
  // Profil mit sofort geöffneter Stufen-Erklärung (Tipp auf die Plakette in der Karte).
  const [nurseModalStufe, setNurseModalStufe] = useState(false);
  // Tracking: kam der gerade geöffnete Profil-Modal aus einer Interest-Card?
  // Wenn ja, zeigt das Modal oben den "Hat Interesse signalisiert"-Hinweis-
  // Block. State wird beim Modal-Close zurückgesetzt.
  const [selectedFromInterestId, setSelectedFromInterestId] = useState<number | null>(null);
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [nurseModalApp, setNurseModalApp] = useState<Application | null>(null);
  const [nurseMatchIdx, setNurseMatchIdx] = useState<number | null>(null);
  const [declineConfirmApp, setDeclineConfirmApp] = useState<Application | null>(null);
  // Unterschriebener Vertrag (Daten + getippte Signatur) aus dem Annahme-Flow.
  // Erlaubt die read-only Präsentation des fertigen Vertrags im gebuchten Portal.
  const [signedForm, setSignedForm] = useState<ContractFormData | null>(
    IS_PREVIEW_GEBUCHT && !IS_PREVIEW_GEBUCHT_VERTRAG_OFFEN ? PREVIEW_SIGNED_FORM : null,
  );
  const [showSignedContract, setShowSignedContract] = useState(false);
  // „Vertrag nachträglich abschließen" (Martin, 2026-07-15): App, für die das
  // AngebotPruefenModal im contractOnly-Modus (NUR Schritt 2 / Vertragsformular)
  // offen ist. Gesetzt vom BookedScreen-Button, wenn die Annahme agentur-seitig
  // erfolgte (synthetische fc-App) und noch kein Vertrag vorliegt.
  const [contractApp, setContractApp] = useState<Application | null>(null);
  // Prototyp: Chat mit der beworbenen Pflegekraft (übersetzt, mit Leitplanken).
  const [chatNurse, setChatNurse] = useState<Nurse | null>(
    IS_PREVIEW_CHAT ? PREVIEW_APPLICATION.nurse : null,
  );
  const [showInfoPopup, setShowInfoPopup] = useState(false);
  const [showContactPopup, setShowContactPopup] = useState(false);
  const [exitingIds, setExitingIds] = useState<Set<string>>(new Set());
  // Toast mit Warteschlange (Registry #145, Nachbesserung 2): der Dank nach dem ersten Speichern wird vom Hinweis des
  // automatischen Einladens nicht mehr ersetzt, der Hinweis folgt danach (lib/toastWarteschlange.ts).
  const { toast, showToast } = useToastWarteschlange();
  // Patientendaten-Card im Preview-Modus normalerweise als „bereits gespeichert"
  // markieren (versteckt die Karte). Ausnahme: ?preview=patient zeigt die
  // Karte explizit — Profile-Card direkt geöffnet, damit man den Wizard
  // visuell testen kann.
  const [patientSaved, setPatientSaved] = useState(IS_PREVIEW_ANY && !IS_PREVIEW_PATIENT);
  // In DIESER Sitzung erfolgreich abgesendet. `mmCustomer` wird nach dem
  // Speichern nicht neu geladen, sein Status bleibt bis zum Neuladen „draft"
  // (Review 25.09.): Ohne diesen Vermerk kippte die Seite beim Ändern direkt
  // nach dem ersten Absenden zurück in den Ausgangszustand.
  const [abgesendetInSitzung, setAbgesendetInSitzung] = useState(false);
  const [triggerOpenPatient, setTriggerOpenPatient] = useState(IS_PREVIEW_PATIENT);

  // Rückmeldung zum Angebot (seit 25.09. die Frage „Passt Ihnen das Angebot?"
  // unter der Kostenkarte, vorher eine schwebende Blase): einmal beantwortet, ist Ruhe —
  // und zwar RUHEZEIT_TAGE lang, nicht nur für diese Sitzung (Martin, 12.08.:
  // „wann zeigen wir das eigentlich?"). Vorher stand hier bewusst KEIN
  // localStorage, mit dem Gedanken „beim nächsten Besuch kann sich die Lage
  // geändert haben". In der Praxis hiess das: antworten, Seite neu laden,
  // sofort wieder gefragt werden. Das ist keine Auffrischung, sondern Nerven.
  //
  // Nach einer Woche darf sie wieder auftauchen — dann IST „Vielleicht später"
  // eine neue Frage. Wer das Formular ausgefüllt hat, sieht sie ohnehin nie
  // wieder (`patientSaved` schaltet sie ab).
  const feedbackKey = lead?.token ? `pm_feedback_${lead.token}` : null;
  const [feedbackWeg, setFeedbackWeg] = useState(false);
  // Gespeicherten Stempel EINMAL lesen, sobald der Token da ist. iOS-WebKit im
  // privaten Modus wirft beim Zugriff → dann bleibt es beim Sitzungsverhalten.
  useEffect(() => {
    if (!feedbackKey || IS_PREVIEW_ANY) return;
    try {
      if (feedbackInRuhezeit(localStorage.getItem(feedbackKey))) setFeedbackWeg(true);
    } catch { /* privater Modus — dann eben nur für die Sitzung */ }
  }, [feedbackKey]);
  const feedbackErledigt = () => {
    setFeedbackWeg(true);
    // In der Vorschau NICHT stempeln — sonst wäre die Blase nach einmal
    // Wegklicken für sieben Tage weg und nicht mehr vorführbar.
    if (IS_PREVIEW_ANY) return;
    try { if (feedbackKey) localStorage.setItem(feedbackKey, String(Date.now())); } catch { /* s.o. */ }
  };

  // ── Schwebende Rückmeldung „Was sagen Sie zum Angebot?“ (zurück seit Registry #102, Stand 25.09. mittags) ──
  // Sie erscheint erst, wenn der Kunde am Angebot und an den Pflegekräften vorbei ist (`feedbackReif`: der
  // Abschnitt #patientendaten kommt ins Bild) UND mindestens 45 s auf der Seite war (`feedbackVerweilt`) —
  // Scrollen allein beweist nicht, dass jemand gelesen hat (Martin, 12.08.). In der Vorschau sofort „reif“,
  // die Vorschau-Umgebung meldet weder Scroll- noch Intersection-Ereignisse (12.08. geprüft).
  const VERWEILDAUER_MS = 45_000;
  const [feedbackVerweilt, setFeedbackVerweilt] = useState(IS_PREVIEW_ANY);
  useEffect(() => {
    if (feedbackVerweilt) return;
    const t = setTimeout(() => setFeedbackVerweilt(true), VERWEILDAUER_MS);
    return () => clearTimeout(t);
  }, [feedbackVerweilt]);

  const [feedbackReif, setFeedbackReif] = useState(IS_PREVIEW_ANY);
  useEffect(() => {
    if (feedbackReif || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) setFeedbackReif(true); },
      { rootMargin: '0px 0px -20% 0px' },
    );
    // Den Abschnitt erst suchen, wenn er dasteht (Befund 06.10.): Beim ersten Render zeigt die Seite „Ihr Angebot wird
    // geladen…“, #patientendaten fehlt noch. Bis dahin gab der Beobachter auf und versuchte es nie wieder; von echten
    // Kunden kam seit dem 12.08. keine Antwort. Deshalb hängt er sich an, sobald der Abschnitt im DOM erscheint, und
    // wechselt mit, wenn React ihn neu einsetzt (Absenden, offene Bewerbungen).
    let beobachtet: Element | null = null;
    const anhaengen = () => {
      const el = document.getElementById('patientendaten');
      if (el === beobachtet) return;
      if (beobachtet) io.unobserve(beobachtet);
      beobachtet = el;
      if (el) io.observe(el);
    };
    anhaengen();
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(anhaengen);
    mo?.observe(document.body, { childList: true, subtree: true });
    return () => { mo?.disconnect(); io.disconnect(); };
  }, [feedbackReif]);

  // Sektion „Pflegesituation" klappt wie „Ihr persönliches Angebot" ueber die
  // Kopfzeile (Martin, 2026-07-12): offen solange nicht gespeichert,
  // danach eingeklappt mit Status-Pill; manueller Toggle gewinnt.
  const [patientExpandedManual, setPatientExpandedManual] = useState<boolean | null>(null);

  // Formular im Blick → Rückmeldung ausblenden: Sie säße unten rechts genau über der mitlaufenden Knopfleiste des
  // Formulars. AngebotCard meldet das selbst (onImBlick), weil sie neu gemountet werden kann.
  const [formularImBlick, setFormularImBlick] = useState(false);

  // Pop-up der Angebotsseite (Portal-Redesign Teil 3). Das zweite, „Warum erst die
  // Pflegesituation?", ist seit Registry #109 weg: Jeder Knopf springt direkt ins Formular.
  const [bestpreisOffen, setBestpreisOffen] = useState(false);
  // Rückbau Registry #122: „Warum erst die Pflegesituation?" (Stand 75b8df8) — hinter „Warum? Mehr" und dem Einladen-Knopf
  // mit Schloss, nur vor dem ersten Speichern.
  const [warumOffen, setWarumOffen] = useState(false);
  // `?einstieg=kompakt`: vor dem Speichern der Kompakt-Einstieg (#780) statt des Rückbaus — nur zum Vergleich und als
  // Rückweg, kein Kunde bekommt den Schalter. Einmal beim Laden gelesen.
  const [einstiegKompakt] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('einstieg') === 'kompakt'; } catch { return false; }
  });
  // Registry #145: `?einstieg=alt` zeigt vor dem Speichern die bisherige Seite (EinstiegVorSpeichern, Stand 75b8df8) statt
  // „Pflegekräfte zuerst“ — Rückweg und Vorher-Vergleich, kein Kunde bekommt den Schalter. Einmal beim Laden gelesen.
  const [einstiegAlt] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('einstieg') === 'alt'; } catch { return false; }
  });
  // Registry #147: `?einstieg=zuerst` zeigt vor dem Speichern „Pflegekräfte zuerst“ (#145) unverändert statt des
  // Minimal-Einstiegs — Vorher-Vergleich und Rückweg, kein Kunde bekommt den Schalter. Vormerken gilt in beiden.
  const [einstiegZuerst] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('einstieg') === 'zuerst'; } catch { return false; }
  });
  // Registry #145, Nachbesserung 2: Vormerkungen gibt es nur im Modus „Pflegekräfte zuerst“ (ohne `?einstieg=alt` und ohne
  // `?einstieg=kompakt`) — nur dort werden sie geladen und nach dem ersten Speichern automatisch eingeladen.
  const modusPflegekraefteZuerst = !einstiegAlt && !einstiegKompakt;
  // Registry #145 (Martin 03.11.2026, „Pflegekräfte zuerst“): Vor dem Speichern merkt „Einladen“ die Pflegekraft vor und
  // öffnet das Fenster „{Name} einladen“; nach dem ersten erfolgreichen Speichern werden alle Vorgemerkten über den
  // bisherigen Einladen-Weg eingeladen. Gemerkt werden nur caregiver_ids, je Token im localStorage (lib/vormerkungen.ts).
  // Gespeicherte Vormerkungen werden im selben Render wie der Lead gelesen (beim Laden des Leads, in der Vorschau sofort),
  // sonst stünde auf einer vorgemerkten Karte nach dem Neuladen kurz „Einladen“.
  const [vorgemerkt, setVorgemerkt] = useState<number[]>(() => (IS_PREVIEW_ANY && modusPflegekraefteZuerst ? ladeVormerkungen(PREVIEW_LEAD.token) : []));
  const [einladenFenster, setEinladenFenster] = useState<{ caregiverId: number; name: string } | null>(null);
  // Gesetzt, sobald das ERSTE Speichern bei mamamia durch ist (onSaveToMamamia); der Effekt unten lädt dann ein.
  const [einladenNachSpeichern, setEinladenNachSpeichern] = useState(false);
  // Registry #164 (Code-Prüfung): wer im automatischen Einladen nach dem Speichern noch wartet — die Zeilen zeigen für sie
  // weiter „Eingeladen“, statt kurz wieder „Einladen“ (der Lauf hält mamamias Sperre bis zu 6 × 5 s aus).
  const [einladenWarteschlange, setEinladenWarteschlange] = useState<number[]>([]);
  // Nachbesserung 2: wer eingeladen wird, steht im Moment des Speicherns fest — genau die Namen der Zeile. Danach lädt
  // mamamia die Liste neu (refetchMatchings, neue Reihenfolge); das darf die Auswahl nicht mehr verschieben.
  const einladenListe = useRef<number[]>([]);
  const vormerkungenSetzen = (ids: number[]) => {
    setVorgemerkt(ids);
    speichereVormerkungen(lead?.token, ids);
  };
  const sterne = useSterneStand();
  // Manual override for the "Ihr Angebot" expand/collapse. null = follow
  // the auto rule below (expanded only in initial state). Toggling sets
  // an explicit value that wins over the auto rule.
  const [offerExpandedManual, setOfferExpandedManual] = useState<boolean | null>(null);
  // Zweiter, unabhängiger Zustand seit 11.08.: Der Kopf-Chevron klappt den
  // ganzen Abschnitt zu (wichtig für spätere Zustände, in denen das Angebot
  // nur noch Referenz ist), „Alle Kosten im Überblick" klappt die
  // Kostenaufstellung IM Kasten auf. Beim Umbau war das kurzzeitig derselbe
  // Schalter — dadurch fehlte das Einklappen des Abschnitts ganz.
  const [costsExpanded, setCostsExpanded] = useState(false);
  // (Der Erstbesuch-Schalter `offerFirstVisit` ist seit 25.09. weg: vor dem Absenden ist das
  // Angebot immer offen, danach eingeklappt mit Preis in der Zeile.)

  // ─── Mamamia session + queries (K2-K4 integration) ───────────────────────
  const { session, ready: mmReady, error: mmError, expired: mmExpired } = useMamamiaSession(lead?.token ?? null, JOB_ID_PARAM);
  // Token lief WÄHREND der Sitzung ab (z. B. beim Speichern erkannt) —
  // gleiches Ziel wie mmExpired: Selbst-Service-Screen für neuen Link.
  const [saveTokenExpired, setSaveTokenExpired] = useState(false);
  const { data: mmCustomer, loading: mmCustomerLoading, error: mmCustomerError, fertig: mmCustomerFertig } = useCustomer(mmReady);
  // Registry #130: ab dem zweiten Einsatz die Personen der letzten Annahme aus
  // Mamamia lesen (nur wenn schon ein anderer Einsatz gebucht ist) — für die
  // Vorbelegung des Vertragsformulars. Fehler egal, dann wie bisher.
  const kontakteNoetig = mmReady && !IS_PREVIEW_ANY && fruehereBuchung(mmCustomer?.job_offers, session?.job_offer_id ?? null);
  const { data: mmKontakte, fertig: mmKontakteFertig } = useCustomerKontakte(kontakteNoetig);
  // Schon abgesendet: in dieser Sitzung, laut Lead oder laut mamamia.
  // `leads.patient_form_at` setzt der Proxy erst nach erfolgreichem
  // UpdateCustomer. Es kommt mit dem Lead, lange vor mamamia: Ohne das sahen
  // wiederkehrende Kunden auf einem neuen Gerät erst den Ausgangszustand mit
  // offenem Formular, bis mamamia antwortete (Review 25.09.).
  const schonAbgesendet = abgesendetInSitzung || !!lead?.patient_form_at || (!!mmCustomer?.status && mmCustomer.status !== 'draft');
  // Auf DIESEM Gerät schon einmal abgesendet (AngebotCard-Vermerk `_isDraft: false`). Solche Kunden
  // gehen am Kompakt-Einstieg vorbei: Dort ist das Formular erst nach einem Tipp gemountet, und nur
  // das gemountete Formular meldet diesen Vermerk als „gespeichert" nach oben (wie bisher).
  const lokalAbgesendet = useMemo(() => {
    if (!lead?.token) return false;
    try {
      const roh = localStorage.getItem(`patient_${lead.token}`);
      return !!roh && (JSON.parse(roh) as { _isDraft?: boolean })._isDraft !== true;
    } catch { return false; }
  }, [lead?.token]);

  // ── Unsichtbare Messpunkte (Registry #123, Martin 14.10.2026: „1,2,3 ja") ──────────────────────────────────────────
  // Was Kunden vor und nach dem ersten Speichern ansehen und antippen: Profil, „Einladen", die Pop-ups „Warum erst die
  // Pflegesituation?" und Bestpreisgarantie, „Alle Kosten im Überblick", Häufige Fragen, Kalender des Startdatums. Für
  // Kunden unsichtbar. Nur echte Leads, nie in den Vorschau-Modi. Reine Aufzeichnung über die Bridge mit `notify: false`:
  // keine Team-Mail, keine Kundenmail, kein Status-Wechsel (project 3/lib/messpunkte.ts). Einmal je Sitzung, Profil und
  // Einladen je Pflegekraft, Fragen je Frage (Schlüssel in leadEvents.ts). Keine Personendaten in metadata.
  // `vor_speichern` = Pflegesituation noch nie gespeichert (weder in dieser Sitzung noch laut Lead oder mamamia).
  const vorSpeichern = !patientSaved && !schonAbgesendet;
  // ENTWURF 14.11.2026 (Martin: „ermöglichen, weitere PKs anzuzeigen mit Textlink unter der letzten. Und spätestens nach 2 x
  // dann bitte Angaben vervollständigen und Bewerbungen erhalten“): im Minimal-Einstieg vor dem Speichern bis zu zweimal je
  // 5 weitere Zeilen.
  const [weitereSeiten, setWeitereSeiten] = useState(0);
  const messen = (punkt: Messpunkt, metadata?: LeadEventMetadata) => {
    if (IS_PREVIEW_ANY) return;
    reportLeadEvent(lead?.token, punkt, metadata, false);
  };
  // Kernmessung (Registry #144): JS-Fehler und Verlassen der Seite, unabhängig davon, ob der Lead schon geladen ist. Der
  // Stand des Bogens kommt aus dem DOM, weil der Bogen nicht in jeder Ansicht eingehängt ist.
  const vorSpeichernRef = useRef(vorSpeichern);
  vorSpeichernRef.current = vorSpeichern;
  useEffect(() => {
    if (IS_PREVIEW_ANY) return;
    const token = portalToken();
    if (!token) return;
    const fehler = (art: 'js' | 'promise', name: unknown, text: unknown) => {
      if (/ResizeObserver loop/.test(String(text))) return; // harmlos, Browser-Eigenheit
      reportLeadEvent(token, 'portal_fehler', { art, name: fehlerKurz(name || 'Error'), text: fehlerKurz(text) }, false);
    };
    const beiFehler = (e: ErrorEvent) => fehler('js', e.error?.name, e.message);
    const beiAblehnung = (e: PromiseRejectionEvent) => {
      // Die Nachricht trägt den Antworttext des Servers: nur die Klasse melden.
      if (e.reason instanceof MamamiaError) fehler('promise', 'MamamiaError', e.reason.status === 401 ? 'zugang' : e.reason.status >= 500 ? 'server' : 'anfrage');
      else fehler('promise', e.reason?.name, e.reason?.message ?? e.reason);
    };
    const verlassen = (art: 'versteckt' | 'verlassen') => {
      const bogen = document.getElementById('pflegesituation-formular');
      const schritt = bogen?.dataset.schritt;
      reportLeadEvent(token, 'portal_verlassen', {
        art,
        sekunden: Math.round(performance.now() / 1000),
        ...(schritt != null ? { schritt: Number(schritt) } : {}),
        formular_offen: !!bogen?.querySelector('[data-field]'),
        vor_speichern: vorSpeichernRef.current,
      }, false);
    };
    const beiSichtwechsel = () => { if (document.visibilityState === 'hidden') verlassen('versteckt'); };
    const beiPagehide = () => verlassen('verlassen');
    window.addEventListener('error', beiFehler);
    window.addEventListener('unhandledrejection', beiAblehnung);
    document.addEventListener('visibilitychange', beiSichtwechsel);
    window.addEventListener('pagehide', beiPagehide);
    return () => {
      window.removeEventListener('error', beiFehler);
      window.removeEventListener('unhandledrejection', beiAblehnung);
      document.removeEventListener('visibilitychange', beiSichtwechsel);
      window.removeEventListener('pagehide', beiPagehide);
    };
  }, []);
  // Woher das nächste Profil geöffnet wird, wo der Zustand es nicht verrät (Liste im Kompakt-Einstieg, Mail-Link `cg=`,
  // „Bereits bearbeitet", gebucht). Sonst folgt die Quelle aus dem Zustand, den derselbe Klick setzt.
  const profilQuelleRef = useRef<ProfilQuelle | null>(null);
  useEffect(() => {
    if (!selectedNurse) return;
    const quelle: ProfilQuelle = profilQuelleRef.current
      ?? (nurseModalApp ? 'bewerbung' : selectedFromInterestId !== null ? 'interesse' : nurseMatchIdx !== null ? 'karte' : 'sonstige');
    profilQuelleRef.current = null;
    messen('profil_geoeffnet', { caregiver_id: selectedNurse.caregiverId, quelle, vor_speichern: vorSpeichern });
    // Nur beim Öffnen eines Profils; die übrigen Zustände setzt derselbe Klick mit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNurse]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (warumOffen) messen('warum_geoeffnet'); }, [warumOffen]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (bestpreisOffen) messen('bestpreis_geoeffnet'); }, [bestpreisOffen]);
  // Kostenaufstellung der Angebotskarte (nach dem Speichern, Kompakt-Einstieg); vor dem Speichern meldet sie
  // KostenkarteVorSpeichern selbst.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (costsExpanded) messen('kosten_aufgeklappt'); }, [costsExpanded]);
  const messeEinladen = (nurse: Nurse, quelle: EinladenQuelle) =>
    messen('einladen_getippt', { caregiver_id: nurse.caregiverId, quelle, vor_speichern: vorSpeichern });
  const messeFrage = (frage: string) => messen('faq_geoeffnet', { frage });
  // Formular im Hinweis „Ihre Pflegesituation ist noch nicht vollständig" aufgeklappt (Kompakt-Einstieg).
  const [formImKasten, setFormImKasten] = useState(false);
  // Startdatum NUR aus dem Formular des Kunden (Martin 25.09.: „Das einzige
  // Datum, was zählt, ist das, was hier im Formular angegeben wird"), nie aus
  // mamamia `arrival_at` (dort kann noch die Onboard-Schätzung stehen).
  // In dieser Sitzung abgesendet → dieses Formular, sonst der gespeicherte Bogen.
  const [abgesendetesFormular, setAbgesendetesFormular] = useState<PatientForm | null>(null);
  const formularStart = kalenderTag(abgesendetesFormular?.startDate ?? (lead?.patient_form?.startDate as string | undefined));
  // „Warum … zu Ihnen passt“ im Profil (Martin 14.11.2026: „was der Kunde wünscht“). Welche Quelle gilt, entscheidet
  // bedarfFuerProfil (lib/passtZuIhnen.ts): vor dem ersten Speichern der Rechner, danach in dieser Sitzung abgesendet >
  // mamamia (nicht im Status „draft“) > Bogen am Lead > Rechner. Die Vorschau nach dem Speichern nimmt ausdrücklich
  // PREVIEW_PFLEGESITUATION.
  const profilBedarf = useMemo<KundenBedarf>(() => (IS_PREVIEW_ANY && !vorSpeichern
    ? bedarfAusFormular(PREVIEW_PFLEGESITUATION)
    : bedarfFuerProfil({
      vorSpeichern,
      rechner: lead?.kalkulation?.formularDaten,
      abgesendet: abgesendetesFormular,
      mamamia: mmCustomer?.patients?.length ? { status: mmCustomer.status, form: mapMamamiaCustomerToPatientForm(mmCustomer) } : null,
      amLead: lead?.patient_form,
    })), [vorSpeichern, lead, mmCustomer, abgesendetesFormular]);
  const { data: mmJobOffer, loading: mmJobOfferLoading, error: mmJobOfferError, refetch: refetchJobOffer } = useJobOffer(mmReady);
  const { data: mmApplications, loading: mmApplicationsLoading, error: mmApplicationsError, refetch: refetchApplications } = useApplications({ limit: 20 }, mmReady);
  // limit=20 is intentional — client-side ranking (see `effectiveMatched`)
  // re-orders the page-1 batch by our own criteria (availability, freshness,
  // experience) rather than relying on Mamamia's server-side `order_by`.
  // limit=200: deckt aktuelle Mamamia-Pools (max ~110 verfügbare Matches
  // pro Lead, Stand 14.06.) mit Sicherheitsmarge ab. Vorher limit=20 hat
  // bei größeren Pools (Krentler: 112 verfügbar) ~80 % der besten PKs
  // verschluckt. Performance bleibt vertretbar — Mamamia liefert pro
  // Match einen schlanken Caregiver-Ref ohne avatar-Blob.
  // Registry #166: 1000 statt 200. Mamamia liefert Kräfte mit Foto zuerst, aber in eigener Reihenfolge — im Prod-Pool vom
  // 14.11.2026 (4.731 Kräfte, 265 mit Foto) lag eine Kraft mit Foto und 10 Jahren auf Platz 249, alle Fotos in den ersten
  // 829. Gleiche Dauer gemessen (ca. 2,5 s bei 200 und 1000).
  const { data: mmMatchings, loading: mmMatchingsLoading, error: mmMatchingsError, refetch: refetchMatchings } = useMatchings({ limit: 1000 }, mmReady);
  // Mamamia's default listMatchings excludes matchings where is_request=true
  // (already-invited caregivers), so without this second call the invited
  // ones simply vanish from the list after F5 — only their ids would survive
  // via useInvitedCaregivers, but the seed-effect below can only flip the
  // status of caregivers that are still in `effectiveMatched`. Fetching the
  // invited matchings explicitly puts them back into the list with full
  // caregiver data so the modal click and badge both work.
  const { data: mmInvitedMatchings } = useMatchings({ limit: 100, filters: { is_request: true } }, mmReady);
  // Kernmessung (Registry #144): wann die erste Liste da ist und wie lang sie ist, oder dass das Laden scheiterte.
  // Dauer ab Seitenstart, weil der Kunde genau so lange wartet.
  const listeGemeldet = useRef(false);
  useEffect(() => {
    if (listeGemeldet.current || !mmMatchings?.data) return;
    listeGemeldet.current = true;
    // `mit_foto` = die Zahl hinter „5 von 267“ (Registry #216), damit sichtbar bleibt, was Kunden dort lesen.
    messen('pflegekraefte_geladen', { anzahl: mmMatchings.data.length, mit_foto: pflegekraftAuswahl.mitFoto, dauer_ms: Math.round(performance.now()), vor_speichern: vorSpeichern });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mmMatchings]);
  useEffect(() => {
    if (mmMatchingsError && !mmMatchings?.data) messen('portal_ladefehler', { quelle_laden: 'pflegekraefte' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mmMatchingsError]);
  // „Verbindung fehlgeschlagen“ und abgelaufener Link sind Vollbilder: Der Kunde kommt nicht zum Bogen.
  useEffect(() => {
    if (mmExpired) messen('portal_ladefehler', { quelle_laden: 'abgelaufen' });
    else if (mmError) messen('portal_ladefehler', { quelle_laden: 'sitzung' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mmError, mmExpired, lead?.token]);
  useEffect(() => {
    if (mmCustomerError && !mmCustomer) messen('portal_ladefehler', { quelle_laden: 'kunde' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mmCustomerError]);
  // Set of caregiver IDs already invited (Request rows in Mamamia). Used
  // below to seed nurseStatuses with 'invited' so the badge survives F5.
  const { data: invitedCaregiverIds, loading: invitedLoading, error: invitedError, refetch: refetchInvited } = useInvitedCaregivers(mmReady);

  // Interests (Pflegekraft signalisiert proaktiv Interesse — precursor
  // to a formal Bewerbung). Surface in a dedicated section between
  // "Ihre Bewerbungen" and matchings. Filter by dismissed_set so
  // caregivers the customer already said "no thanks" to don't reappear
  // after refetch.
  const { data: mmInterests, refetch: refetchInterests } = useInterests(mmReady);
  const { data: dismissedCaregivers, refetch: refetchDismissed } = useDismissedCaregivers(mmReady);
  const [interestStatusOverrides, setInterestStatusOverrides] = useState<Map<number, InterestActionStatus>>(new Map());
  // Preview-Mode-Helper: nach erfolgreicher Einladung wird die Pflegekraft
  // hier abgelegt. In Production passiert das durch Mamamia-Refetch
  // (`mmInvitedMatchings` enthält den frisch invitierten Caregiver mit
  // is_request=true), in Preview simulieren wir das.
  // - Key: caregiverId
  // - Value: Nurse (damit wir sie als invited match in effectiveMatched
  //   einhängen können)
  // Effekt: visibleInterests filtert die Karte aus (über invitedSet) UND
  // sie taucht in effectiveMatched mit Status='invited' wieder auf.
  const [previewInvitedFromInterest, setPreviewInvitedFromInterest] = useState<Map<number, Nurse>>(new Map());

  // Caregiver-IDs die irgendwann mal als Interest aufgetaucht sind. Wird
  // gebraucht damit eine bereits-eingeladene oder bereits-abgelehnte
  // Pflegekraft, die ursprünglich proaktiv Interesse gezeigt hat, im
  // unteren bearbeitet-Bereich der Matching-Liste ein "Hat Interesse"-
  // Badge zusätzlich zum Status-Pill bekommt — der Kunde kann so
  // differenzieren ob die Einladung/Ablehnung aus einem Interest oder
  // einem normalen Matching kam.
  //
  // Akkumulierend über die Session: sourceInterests kann nach Mamamia-
  // Refetch eine Pflegekraft verlieren (z.B. nach Invite/Dismiss), aber
  // wir wollen die Origin-Info trotzdem behalten.
  const [interestOriginIds, setInterestOriginIds] = useState<Set<number>>(new Set());

  // Nurses, die der Kunde aus dem Interest-Bereich abgelehnt hat. Werden im
  // bearbeitet-Bereich (am Ende der Matching-Liste) als virtuelle declined
  // MatchCards mit "Hat Interesse" + "Abgelehnt"-Badges gerendert. Nurse-
  // Daten kommen aus dem Snapshot in lead_events.metadata (initial seed
  // auf Mount, optimistisch bei confirmDismissInterest).
  const [declinedFromInterest, setDeclinedFromInterest] = useState<Map<number, Nurse>>(new Map());

  // Accepted applications (lead_application_acceptances). Written by the
  // kostenrechner bridge after AngebotPruefenModal step 2 → bridge fires
  // info@primundus.de team mail with contract data, no Mamamia call.
  // On portal load we flip the matching app's status to 'accepted' →
  // existing BookedScreen renders. Persists across reload.
  const { data: acceptedApplications, error: acceptedApplicationsError, refetch: refetchAcceptedApplications } = useAcceptedApplications(mmReady);
  // Erst wenn die Annahmen da sind (oder ihr Abruf scheiterte, fail-soft), steht
  // fest, dass eine „neue" Bewerbung nicht längst gebucht ist (Review 25.09.):
  // Sonst sah ein gebuchter Kunde kurz „Sie haben eine aktive Bewerbung", und
  // der Link aus Mail B öffnete „Angebot prüfen" über dem Gebucht-Bildschirm.
  const annahmenBekannt = IS_PREVIEW_ANY || !!acceptedApplications || !!acceptedApplicationsError;

  // Multi-Job (Opcja B, Dachs 8899): die Jobs des Leads — speist den
  // "Alle meine Einsätze"-Link auch OHNE ?job=-Deeplink (vorher war die
  // Übersicht nur von einem ?job=-Einstieg aus erreichbar; Kunden mit
  // Folge-Einsatz konnten den alten gebuchten Job nie wiederfinden).
  // Nebeneffekt erwünscht: listLeadJobs synct best-effort aus Mamamia →
  // der lead_jobs-Spiegel (Basis der Aktiv-Job-Wahl beim Onboard) ist
  // nach jedem Portal-Besuch frisch.
  const { data: leadJobs, error: leadJobsError } = useLeadJobs(mmReady);
  const hasMultipleJobs = (leadJobs?.length ?? 0) > 1;

  // Gebucht-Ableitung aus dem Mamamia-Stand (Fix 2026-07-15):
  // akzeptiert die AGENTUR die Bewerbung im SA-Portal, gibt es keine
  // lead_application_acceptances-Zeile — der einzige Beleg ist
  // JobOffer.final_confirmation (via GET_CUSTOMER job_offers). Fail-soft:
  // liefert der Proxy die job_offers (noch) nicht, bleibt das null und am
  // heutigen Verhalten ändert sich nichts.
  const mamamiaConfirmedJob = useMemo(
    () => pickFinalConfirmedJob(mmCustomer?.job_offers, session?.job_offer_id ?? null),
    [mmCustomer, session],
  );

  // Wenn Mamamia die akzeptierte Application aus listApplications entfernt
  // (kommt vor sobald die Bewerbung dort als abgeschlossen markiert wird),
  // brauchen wir die volle Pflegekraft-Daten getrennt zu laden, um eine
  // synthetische Application zu rekonstruieren.
  //
  // Die Kraft des AKTIVEN Einsatzes hat Vorrang: acceptance-Rows sind
  // LEAD-weit, und bei mehreren Einsaetzen ist rows[0] womoeglich eine
  // alte Buchung. Traegt der Session-Job eine final_confirmation, ist
  // deren Pflegekraft per Definition die richtige (Fall Cisar,
  // 25.08.2026: rows[0] war Felicja vom Juli-Einsatz, gebucht war aber
  // Celina im September). Ohne Confirmation — etwa im ~10-s-Fenster
  // direkt nach einer Portal-Annahme — bleibt rows[0] der Fallback.
  const firstAcceptedCaregiverId = mamamiaConfirmedJob?.final_confirmation?.caregiver?.id
    ?? acceptedApplications?.rows[0]?.caregiver_id
    ?? null;
  const { data: acceptedCaregiverProfile } = useCaregiver(firstAcceptedCaregiverId);

  // K5 mutations
  const rejectAppMutation = useRejectApplication();
  const confirmMutation = useStoreConfirmation();
  const inviteMutation = useInviteCaregiver();
  const dismissCaregiverMutation = useDismissCaregiver();
  const updateCustomerMutation = useUpdateCustomer();
  const updateJobDescriptionMutation = useUpdateJobDescription();
  const updateJobOfferDatesMutation = useUpdateJobOfferDates();
  // Invite rate-limit snapshot from our Supabase ledger
  // (caregiver_invite_attempts). Read on portal load, refetched after
  // every successful invite. Backend hard-gate in mamamia-proxy.inviteCaregiver
  // is the security boundary; this hook drives UX (disable button + modal).
  const { data: inviteRate, error: inviteRateError, refetch: refetchInviteRate } = useInviteRateState(mmReady);
  // Einladungen, die der Server-Stand `inviteRate` noch nicht mitzählt:
  // caregiverId → der `inviteRate`-Stand beim Einladen. Kommt ein neuer Stand,
  // zählt der Server sie selbst (Review 25.09.: sonst rückte nach dem Einladen
  // kurz eine 6. Karte nach und verschwand wieder).
  const einladungStand = useRef(new Map<number, unknown>());
  const [inviteRateModalState, setInviteRateModalState] = useState<{
    retryAfterSeconds: number;
    limit: number;
    windowMinutes: number;
  } | null>(null);
  // Global "an invite is in flight on this page" lock. The race that
  // motivated this: customer rapid-clicks 5+ Einladen buttons before the
  // first backend response returns; each parallel call to mamamia-proxy
  // reads `used < 5` from the ledger and all pass the gate, blowing the
  // 5/hr cap. We serialize at the UI: while one invite is in flight,
  // ALL other Einladen buttons (MatchCard + InterestCard) render
  // disabled via the `globalInviteLocked` prop. The active card carries
  // its own 'sending' spinner; the rest dim. canInviteNurse also rejects
  // pre-emptive clicks while this is true so even a stale (= not yet
  // re-rendered) button still can't fire a parallel mutation.
  const [inviteInFlight, setInviteInFlight] = useState(false);
  // K6 (replaced) — customer-scope auth used to require a verify-mail
  // round-trip. As of the panel-style flow (mamamia-proxy → Sanctum SPA
  // login + ImpersonateCustomer), the Edge Function impersonates the
  // customer server-side, so no banner / token exchange is needed in
  // the browser. Invite simply calls the proxy.

  // Lazy-load full caregiver profile when modal opens — replaces mockProfile().
  // Backed by `caregiverCache` so that prefetched ids (visible matchings +
  // application caregivers) open instantly instead of paying GET_CAREGIVER's
  // 1.7-3.1s round-trip every click.
  const { data: fullCaregiver, loading: caregiverLoading } = useCaregiver(
    selectedNurse?.caregiverId ?? null,
  );

  // "Über die Pflegekraft" — take about_de straight from Mamamia. If it's
  // STALE (Mamamia's old ≤200-char descriptions), regenerate via Mamamia and
  // swap in the fresh text; the modal shows a spinner meanwhile. Fresh (>200)
  // → shown directly, no LLM cost. Error → keep the old (real) text.
  const [aboutRegen, setAboutRegen] = useState<{ forId: number | null; loading: boolean; text: string | null }>(
    { forId: null, loading: false, text: null },
  );
  useEffect(() => {
    if (!fullCaregiver) return;
    const id = fullCaregiver.id;
    if (!isAboutDeStale(fullCaregiver.about_de)) {
      // Fresh Mamamia description → use as-is, no regeneration.
      setAboutRegen({ forId: id, loading: false, text: null });
      return;
    }
    // Stale → regenerate (dedup'd per caregiver). Spinner meanwhile.
    setAboutRegen({ forId: id, loading: true, text: null });
    let cancelled = false;
    regenerateGermanDescription(id)
      .then(({ aboutDe }) => {
        if (!cancelled) setAboutRegen({ forId: id, loading: false, text: aboutDe });
      })
      .catch(() => {
        // Error → drop the spinner, fall back to the old (real) text.
        if (!cancelled) setAboutRegen({ forId: id, loading: false, text: null });
      });
    return () => { cancelled = true; };
  }, [fullCaregiver?.id]);

  const enrichedSelectedNurse = (() => {
    if (!selectedNurse) return null;
    // Preview: Bewerbungs-Pflegekraft hat kein echtes Profil (kein Mamamia-
    // Fetch). Ohne Anreicherung zeigt das Profil-Modal nur „Geschlecht" und
    // wirkt leer/nicht-scrollbar. Wie bei den Interesse-Karten ein volles
    // Dummy-Profil einsetzen, damit der Preview repräsentativ + scrollbar ist.
    if (IS_PREVIEW_ANY && !selectedNurse.profile) {
      return { ...selectedNurse, profile: PREVIEW_INTEREST_PROFILE, detailedAssignments: PREVIEW_INTEREST_ASSIGNMENTS };
    }
    if (!fullCaregiver) return selectedNurse;
    const enriched = mapCaregiverToNurse(fullCaregiver, {
      nowIso: new Date().toISOString(),
      nowYear: new Date().getFullYear(),
    });
    const base = { ...selectedNurse, ...enriched };
    // profile.aboutDe is Mamamia's raw about_de (from the mapper). If it was
    // stale and we regenerated a fresh one, swap that in.
    if (
      aboutRegen.text
      && aboutRegen.forId === fullCaregiver.id
      && base.profile
    ) {
      base.profile = { ...base.profile, aboutDe: aboutRegen.text };
    }
    // Preserve color (deterministic by id, identical anyway) + caregiverId.
    return base;
  })();

  // Caregiver id mapping per match index (for invite flow).
  // effectiveMatched[idx].caregiverId resolves to real Mamamia id. Empty
  // array until session ready — NO mock/demo fallback (CLAUDE.md §1).
  //
  // Client-side ranking — Mamamia returns up to 20 already wish-filtered
  // candidates (gender, skill floor, driving license — verified live
  // 2026-04-29: 0 wish violations across 6 customers / 241 matches).
  // What we add on top: order by signals we care about per business rule.
  //   primary  : available_from ASC  (next available first; null/past = top)
  //   secondary: last_contact_at DESC (recently-active CGs respond faster)
  //   tertiary : hp_total_jobs   DESC (more experience first)
  // ─── Sprach-Strikt-Filter (Kostenrechner 3 Stufen vs Mamamia 5) ────────
  // Kostenrechner kennt nur grund/mittel/gut — Mamamia hat level_0..level_4.
  // Ohne Filter sähe ein Kunde, der "kommunikativ" gewählt hat, auch level_4-
  // Pflegekräfte und würde im Vertrag plötzlich +450 €/Mo Aufpreis sehen.
  // Wir filtern daher strikt auf den passenden Bucket — lieber 1-2 Karten
  // statt 3 mit falscher Preis-Erwartung. Wenn die Form das Feld nicht
  // enthält (alte Leads pre-2025), bleibt der Filter aus.
  // Sprachwunsch — es gibt ZWEI Quellen, und nur eine ist massgeblich.
  //
  //   1. Der im Kostenrechner gewaehlte Wert, eingefroren im Lead.
  //   2. customer_caregiver_wish.germany_skill bei mamamia — der LEBENDE
  //      Stand, den die SA im Portal nachbessern kann.
  //
  // Gematcht wird bei mamamia nach (2). Filtert das Portal nach (1), pruefen
  // wir Vorschlaege gegen einen Wunsch, nach dem gar nicht gesucht wurde.
  // Laufen beide auseinander, bleibt die Liste leer, obwohl hunderte Kraefte
  // anliegen — Fall Kunde 10508 (01.09.2026): mamamia level_3, Rechner
  // "grundlegend", 921 Vorschlaege, davon 0 auf level_1. Der Kunde sah nichts.
  //
  // Deshalb gewinnt (2), solange dort eine echte Stufe steht. 'not_important'
  // und leer heissen "kein Wunsch" → gar nicht filtern. (1) bleibt Rueckfall,
  // solange mamamia noch nichts weiss.
  // Zwei Quellen für den Sprachwunsch — die Auflösung steht als reine
  // Funktion in mappers.ts (dort auch die Begründung und die Tests).
  const deutschWishLevel: string | null = resolveDeutschWishLevel(
    mmCustomer?.customer_caregiver_wish?.germany_skill ?? null,
    (() => {
      const k = lead?.kalkulation as Record<string, unknown> | null | undefined;
      const fd = k?.formularDaten as Record<string, unknown> | null | undefined;
      const v = fd?.deutschkenntnisse;
      return typeof v === 'string' ? v : null;
    })(),
  );

  // Zähler des Matching-Trichters für das ?debug=1-Overlay. Anlass: die
  // Meldung „beim Ablehnen verschwinden mehrere Karten" (11.08.) liess sich
  // in der Vorschau nicht nachstellen — dort geht immer genau eine. Der
  // wahrscheinliche Grund steckt in den beiden Fallback-Filtern unten: sie
  // hängen den GANZEN Rest-Eimer an, solange weniger als TARGET_VISIBLE
  // Kräfte durchkommen, und lassen ihn komplett fallen, sobald die Schwelle
  // erreicht ist. Ohne diese Zahlen ist im Nachhinein nicht zu sehen, ob
  // eine Karte oder ein ganzer Eimer gewandert ist.
  const funnel = {
    merged: 0, langFiltered: 0, young: 0, ageRest: 0, final: 0, ageFallback: false,
  };

  const effectiveMatched = (() => {
    if (IS_PREVIEW_ANY) {
      // Base matchings + post-invite-from-interest (so Maria erscheint nach
      // Einladung in der gleichen Liste mit Status 'invited').
      const fromInterest = [...previewInvitedFromInterest.entries()].map(
        ([caregiverId, nurse]) => ({ caregiverId, nurse }),
      );
      return IS_PREVIEW_LEER ? fromInterest : [...PREVIEW_MATCHINGS, ...fromInterest];
    }
    if (!mmReady || !mmMatchings?.data) return [];
    const now = new Date();
    const nowIso = now.toISOString();
    const nowYear = now.getFullYear();

    // Merge open matchings (default listMatchings) + already-invited matchings
    // (filters: is_request:true). Dedup by caregiver.id — a row should never
    // appear in both lists, but be defensive against backend overlap.
    // invitedIds merken wir uns explizit, weil der Sprach-Strikt-Filter
    // unten eingeladene Pflegekräfte bewusst durchwinkt (sonst würde eine
    // bereits eingeladene CG durch den Filter optisch verschwinden).
    const seen = new Set<number>();
    const invitedIds = new Set<number>();
    const merged: typeof mmMatchings.data = [];
    for (const m of mmMatchings.data) {
      if (seen.has(m.caregiver.id)) continue;
      seen.add(m.caregiver.id);
      merged.push(m);
    }
    if (mmInvitedMatchings?.data) {
      for (const m of mmInvitedMatchings.data) {
        invitedIds.add(m.caregiver.id);
        if (seen.has(m.caregiver.id)) continue;
        seen.add(m.caregiver.id);
        merged.push(m);
      }
    }

    const langFiltered = merged
      .filter(m => m.is_show !== false)
      // Strikter Sprach-Filter: wenn der Kunde ein Tier gewählt hat UND wir die
      // Stufe der Pflegekraft kennen, muss sie EXAKT der Tier-Stufe entsprechen
      // (grundlegend=level_1, kommunikativ=level_2, sehr-gut=level_4 — Preis-
      // Tier-Modell, kein "mind."-Bereich). Pflegekräfte mit fehlendem
      // germany_skill (null) lassen wir durch — ohne Daten lieber zeigen als
      // fälschlich rausfiltern. Bereits eingeladene (invitedIds) immer sichtbar.
      .filter(m => {
        if (invitedIds.has(m.caregiver.id)) return true;
        // Ohne Wunsch (null) oder ohne Angabe an der Kraft: durchlassen —
        // lieber zeigen als auf fehlenden Daten wegfiltern.
        if (!deutschWishLevel) return true;
        const skill = m.caregiver.germany_skill ?? null;
        return !skill || skill === deutschWishLevel;
      })
      .sort(rankComparator(now));

    // Hartfilter mit Fallback (User-Spec 14.06.): Alter ≤ 60 — wer drüber
    // ist, kommt nur rein wenn sonst <5 sichtbar. Der zweite Filter
    // „Badge ≥ Bewährt" (mindestens 2 Einsätze) ist seit Registry #166 weg:
    // er schob eine Kraft mit 2 Einsätzen, ohne Foto und ohne Jahre vor eine
    // mit Foto und 15 Jahren. Die Reihenfolge entscheidet allein rankComparator.
    //
    // Der Filter wird NACH dem rankComparator-Sort angewendet. Eingeladene
    // Pflegekräfte umgehen ihn (sonst würden sie aus Kundensicht
    // verschwinden, was verwirrend wäre).
    //
    // Unbekanntes Geburtsjahr läuft beim Alters-Filter durch (defensiv —
    // könnte jung oder alt sein).
    const TARGET_VISIBLE = 5;
    const MAX_AGE = 60;
    const isTooOld = (yob: number | null): boolean =>
      yob !== null && (nowYear - yob) > MAX_AGE;

    // Alter ≤ 60
    const young = langFiltered.filter(m => {
      if (invitedIds.has(m.caregiver.id)) return true;
      return !isTooOld(m.caregiver.year_of_birth);
    });
    const ageRest = langFiltered.filter(m => {
      if (invitedIds.has(m.caregiver.id)) return false;
      return isTooOld(m.caregiver.year_of_birth);
    });
    const final = young.length >= TARGET_VISIBLE
      ? young
      : [...young, ...ageRest];

    funnel.merged = merged.length;
    funnel.langFiltered = langFiltered.length;
    funnel.young = young.length;
    funnel.ageRest = ageRest.length;
    funnel.final = final.length;
    // true = der Rest-Eimer hängt gerade dran. Kippt dieser Wert zwischen
    // zwei Renders, wandern mehrere Karten auf einmal.
    funnel.ageFallback = young.length < TARGET_VISIBLE;

    return final.map(m => ({
      nurse: mapMatchingToNurse(m, { nowIso, nowYear }),
      caregiverId: m.caregiver.id,
    }));
  })();

  // Server-authoritative override for `patientSaved`. Mamamia flips
  // Customer.status from 'draft' → 'active' on the first patient-form
  // save (StoreCustomer → UpdateCustomer transition). Local state defaults
  // to false and only the AngebotCard's localStorage-hydrate flips it on
  // mount — but that misses (a) customers visiting from a new device /
  // incognito, and (b) customers whose Mamamia profile was completed via
  // a different path (e.g. agency-driven). Any of these would otherwise
  // see the misleading "Achtung: Profil unvollständig" banner despite
  // having a job offer with real applications. We trust Mamamia status as
  // the source of truth and only ever flip TO true, never back to false
  // (so an in-progress mid-edit doesn't accidentally clear the badge).
  useEffect(() => {
    if (schonAbgesendet && !patientSaved) {
      setPatientSaved(true);
    }
  }, [schonAbgesendet, patientSaved]);

  // Sync real applications from Mamamia → local state (keeps existing mutation flow).
  useEffect(() => {
    if (!mmReady || !mmApplications) return;
    const nowIso = new Date().toISOString();
    const nowYear = new Date().getFullYear();
    setApplications(prev => {
      // Preserve local status overlays (accepted/declined) on top of fresh Mamamia data
      const statusById = new Map(prev.map(p => [p.id, p.status]));
      return mmApplications.data.map(a => {
        const mapped = mapApplicationToUI(a, null, { nowIso, nowYear });
        return { ...mapped, status: statusById.get(mapped.id) ?? 'new' };
      });
    });
  }, [mmReady, mmApplications]);

  // Persistence merge — flip status to 'accepted' für Applications, die
  // der Kunde via AngebotPruefenModal step 2 angenommen hat (gespeichert
  // in lead_application_acceptances). Läuft sowohl beim Initial-Mount
  // (nach mmReady + acceptedApplications fetch) als auch nach jedem
  // Refetch. Drei Pfade (Logik extrahiert nach mappers.applyAcceptedOverlay,
  // damit sie testbar ist):
  //
  //   1) Mamamia liefert die akzeptierte Application weiter in
  //      listApplications → wir patchen das vorhandene Objekt auf
  //      status='accepted'.
  //   2) Mamamia liefert sie NICHT mehr (Standardfall ab dem Moment, in
  //      dem die Bewerbung als abgeschlossen markiert ist) → wir
  //      rekonstruieren eine synthetische Application aus dem
  //      contract_snapshot + den getrennt geladenen Caregiver-Daten.
  //      Sonst wäre acceptedApp = null und BookedScreen würde nicht
  //      rendern (Bug Michael Dachs / lead 39def7b2, 11.06.2026).
  //   3) KEINE Portal-Annahme, aber ein Job hat eine Mamamia-
  //      final_confirmation (die Agentur hat im SA-Portal akzeptiert —
  //      Bug 15.07.2026) → synthetische accepted-App aus dem
  //      Job-Stand, damit acceptedApp + BookedScreen trotzdem greifen.
  //
  // mmApplications ist bewusst in den Deps: der Sync-Effect oben ersetzt
  // den applications-State komplett (synthetische Apps fallen raus) — der
  // Overlay muss danach erneut laufen. Idempotent, daher unkritisch.
  useEffect(() => {
    if (!mmReady || !acceptedApplications) return;
    const hasPortalAcceptance = acceptedApplications.application_ids.length > 0;
    // Heutiges Verhalten unverändert, wenn weder Portal-Annahme noch
    // Mamamia-Confirmation existieren (Fail-soft bei alter Proxy-Version).
    if (!hasPortalAcceptance && !mamamiaConfirmedJob) return;

    const nowIso = new Date().toISOString();
    const nowYear = new Date().getFullYear();
    setApplications(prev => applyAcceptedOverlay(prev, {
      acceptances: acceptedApplications,
      confirmedJob: mamamiaConfirmedJob,
      caregiverProfile: acceptedCaregiverProfile,
      firstAcceptedCaregiverId,
      opts: { nowIso, nowYear },
    }));
  }, [mmReady, mmApplications, acceptedApplications, acceptedCaregiverProfile, firstAcceptedCaregiverId, mamamiaConfirmedJob]);

  // Background prefetch full caregiver profiles for visible matchings +
  // applications. GET_CAREGIVER takes 1.7-3.1s on Mamamia beta — without
  // prefetch, every modal open pays full latency. With prefetch, by the
  // time the user clicks the data is already cached.
  // Concurrency capped inside prefetchCaregivers; safe even with 50 ids.
  useEffect(() => {
    if (!mmReady) return;
    const ids = new Set<number>();
    // Registry #166: nur die vorderen Plätze der Reihenfolge (5 sichtbar, zweimal „5 weitere", Rest für Ablehnungen) und
    // die Eingeladenen. Seit 1000 statt 200 Matchings geladen werden, liefe sonst für Hunderte Kräfte je ein getCaregiver
    // bei Mamamia (Ratenlimit ca. 60/min für das ganze Agenturkonto).
    for (const m of effectiveMatched.slice(0, PROFILE_VORLADEN)) ids.add(m.caregiverId);
    for (const m of mmInvitedMatchings?.data ?? []) ids.add(m.caregiver.id);
    if (mmApplications?.data) {
      for (const a of mmApplications.data) ids.add(a.caregiver.id);
    }
    if (ids.size > 0) {
      prefetchCaregivers([...ids]);
    }
    // intentionally not depending on `effectiveMatched` reference identity —
    // its caregiverIds is what we care about, derived from mmMatchings.
  }, [mmReady, mmMatchings, mmInvitedMatchings, mmApplications]);

  // Resolved nurse status per caregiver — DERIVED from server data + local
  // overrides every render. Replaces the previous synced-state pattern
  // (multi-effect setNurseStatuses({...prev})) which caused an infinite
  // render loop because `effectiveMatched` is recomputed each render
  // (new array ref) and the dep would refire the effect → setState → repeat.
  //
  // Precedence: localOverride (this-session click) > server declined >
  // server invited > 'pending'. An override of 'pending' explicitly
  // unwinds the server declined (used by undo).
  const nurseStatusById = useMemo(() => {
    const out = new Map<number, NurseStatus>();
    const invitedServer = new Set(invitedCaregiverIds ?? []);
    const declinedServer = new Set(lead?.declined_caregiver_ids ?? []);
    for (const m of effectiveMatched) {
      const id = m.caregiverId;
      const override = statusOverrides.get(id);
      if (override !== undefined) {
        out.set(id, override);
      } else if (declinedServer.has(id)) {
        out.set(id, 'declined');
      } else if (invitedServer.has(id)) {
        out.set(id, 'invited');
      } else if (IS_PREVIEW_ANY && previewInvitedFromInterest.has(id)) {
        // Preview: invitierte Interest-Caregiver erscheinen mit 'invited'.
        out.set(id, 'invited');
      } else {
        out.set(id, 'pending');
      }
    }
    return out;
  }, [effectiveMatched, invitedCaregiverIds, lead?.declined_caregiver_ids, statusOverrides, previewInvitedFromInterest]);

  const animateThenProcess = (id: string, fn: () => void) => {
    setExitingIds(prev => new Set([...prev, id]));
    setTimeout(() => {
      fn();
      setExitingIds(prev => { const n = new Set(prev); n.delete(id); return n; });
    }, 320);
  };

  const openNurseFromApp = (nurse: Nurse, app: Application) => {
    setSelectedApp(null);
    setNurseModalApp(app);
    setNurseMatchIdx(null);
    setSelectedNurse(nurse);
  };
  const openNurseFromMatch = (nurse: Nurse, idx: number) => {
    setNurseModalApp(null);
    setNurseMatchIdx(idx);
    setSelectedNurse(nurse);
  };

  // Angenommene direkt über die IDs ausschließen: Die Überlagerung auf
  // „accepted" läuft erst im Effekt NACH dem Render, in dem die Annahmen
  // eintreffen. In genau diesem Render öffnete sonst `view=application`.
  const angenommeneIds = new Set((acceptedApplications?.application_ids ?? []).map(Number));
  const pendingApps = annahmenBekannt
    ? applications.filter((a) => a.status === 'new' && !angenommeneIds.has(Number(a.id)))
    : [];

  // Mail-Deeplink goto=bewerbungen: sobald die Bewerbungen geladen sind,
  // EINMAL zur Sektion scrollen (ref-Guard gegen Re-Scroll bei Refetches).
  const gotoScrolledRef = useRef(false);
  useEffect(() => {
    if (GOTO_PARAM !== 'bewerbungen' || gotoScrolledRef.current) return;
    if (pendingApps.length === 0) return;
    gotoScrolledRef.current = true;
    // Nächster Frame — die Sektion muss erst gerendert sein.
    requestAnimationFrame(() => {
      document.getElementById('bewerbungen')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [pendingApps.length]);

  // Mail-Deeplink goto=matches ("Alle passenden Betreuungskräfte ansehen"):
  // zur Vorschlagsliste scrollen, sobald sie steht.
  const matchesScrolledRef = useRef(false);
  useEffect(() => {
    if (GOTO_PARAM !== 'matches' || matchesScrolledRef.current) return;
    if (effectiveMatched.length === 0) return;
    matchesScrolledRef.current = true;
    requestAnimationFrame(() => {
      document.getElementById('pflegekraefte')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [effectiveMatched.length]);

  // Mail-Deeplink cg=<id>: das Profil der empfohlenen Pflegekraft aufschlagen.
  // Läuft EINMAL (ref-Guard), sobald die Matchings geladen sind — sonst würde
  // jeder Refetch dem Kunden das Modal erneut vor die Nase setzen.
  const cgOpenedRef = useRef(false);
  useEffect(() => {
    if (CG_PARAM === null || cgOpenedRef.current) return;
    if (effectiveMatched.length === 0) return;
    const idx = effectiveMatched.findIndex((m) => m.caregiverId === CG_PARAM);
    // Nicht (mehr) in der Liste — z. B. inzwischen vergeben. Guard trotzdem
    // setzen, sonst versucht es jeder Refetch erneut.
    cgOpenedRef.current = true;
    if (idx < 0) return;
    profilQuelleRef.current = 'mail';
    openNurseFromMatch(effectiveMatched[idx].nurse, idx);
  }, [effectiveMatched.length]);
  const doneApps = applications.filter((a) => a.status !== 'new');
  // Declined matches sind jetzt direkt in der Haupt-Matching-Liste am
  // Ende einsortiert (Status='declined', "Abgelehnt"-Pill + Undo im
  // Button). Frühere `declinedMatches`-Liste + MatchCardDone-Pfad
  // entfallen — Status kommt aus dem derived `nurseStatusById`.
  const acceptedApp = applications.find((a) => a.status === 'accepted') ?? null;

  // Registry #139: Gebucht-Seite für echte Kunden. Anreise-Ereignisse der Brücke (null = keine Antwort, Spez. 7 Regel 4;
  // nach 4 s ohne Antwort gilt null, eine späte Antwort zählt trotzdem) und die Notfallnummer aus notfall_telefon (nur bei
  // Buchung, sonst null). undefined = noch nicht gefragt. Nie in den Vorschau-Modi — dort kommt alles aus gebuchtVorschau.ts.
  const gebuchtEcht = GEBUCHT_SEITE_NEU && !IS_PREVIEW_ANY && !!acceptedApp && !!lead?.token;
  const [gebuchtEreignisse, setGebuchtEreignisse] = useState<FetchedLeadEvent[] | null | undefined>(undefined);
  const [notfallTelefon, setNotfallTelefon] = useState<string | null>(null);
  useEffect(() => {
    if (!gebuchtEcht || !lead?.token) return;
    let aktiv = true;
    const frist = setTimeout(() => { if (aktiv) setGebuchtEreignisse((v) => (v === undefined ? null : v)); }, 4000);
    fetchLeadEventsOderNull(lead.token, ['caregiver_arrival_scheduled'])
      .then((ev) => { if (aktiv) setGebuchtEreignisse(ev); });
    fetchNotfallTelefon(lead.token).then((n) => { if (aktiv) setNotfallTelefon(n); });
    return () => { aktiv = false; clearTimeout(frist); };
  }, [gebuchtEcht, lead?.token]);
  const hasPending = pendingApps.length > 0;
  const matchesUnlocked = !hasPending;
  // Kompakt-Einstieg (KompaktEinstieg.tsx): nur VOR dem ersten Absenden der Pflegesituation, ohne
  // offene Bewerbung. Nie für Kunden, die schon abgesendet haben — auch nicht kurz (`schonAbgesendet`).
  const kompakt = !hasPending && !patientSaved && !schonAbgesendet && !lokalAbgesendet;
  // Rückbau Registry #122 (Martin 10.10.: „wir wollen ändern dass wieder mehr patientenprofil machen“): In genau diesem
  // Zustand — vor dem ersten Speichern — zeigt das Portal wieder den Stand 75b8df8 (EinstiegVorSpeichern) statt des
  // Kompakt-Einstiegs. Seit #748 speicherten Google-Kunden in Stunde 1 nur noch 2 von 48 (vorher 42 von 151).
  // Alles nach dem ersten Speichern bleibt wie bisher. Zurück zum Kompakt-Einstieg: hier `false` (oder `?einstieg=kompakt`).
  const rueckbau = kompakt && !einstiegKompakt;
  // Registry #145 (Martin 03.11.2026): In genau diesem Zustand die Seite „Pflegekräfte zuerst“ (EinstiegPflegekraefteZuerst)
  // statt des Stands 75b8df8; `?einstieg=alt` zeigt den bisherigen Stand unverändert.
  const pflegekraefteZuerst = rueckbau && !einstiegAlt;
  // Registry #147 (Martin 07.11.2026, Mockup „Minimal“, Entwurf): in genau diesem Zustand der Minimal-Einstieg
  // (EinstiegMinimal) — Pflegekräfte und Hauptknopf im ersten Bild; Vormerken und Einladen wie #145. `?einstieg=zuerst`
  // zeigt #145 unverändert.
  const minimalEinstieg = pflegekraefteZuerst && !einstiegZuerst;
  // Fassung 31 (Martin 06.10.: „alle 4 ja, aber die anderen screens will ich vorher absegnen"): die Ansicht NACH dem Absenden
  // im Aufbau von Fassung 30 — Kopf wie dort, „So geht es weiter" mit Stand, Pflegekräfte zum Einladen, Angebot und
  // Pflegesituation zugeklappt. Vorerst nur mit `?look=angebot`; ohne Schalter bleibt die heutige Ansicht.
  const nachAbsendenNeu = !kompakt && KOMPAKT_LOOK === 'angebot';

  // „Ihre Suche läuft" (Martin 25.09.): gespeichert, keine offene Bewerbung und
  // die Bewerbungen sind geladen — sonst zeigt der Kopf „Einen Moment …" und
  // die Stand-Karte würde kurz „noch keine Bewerbung" behaupten.
  const sucheLaeuft =
    patientSaved && !hasPending && (IS_PREVIEW_ANY || (mmReady && !mmApplicationsLoading && !!mmApplications && annahmenBekannt));

  // Bewerbungs-Ereignisse für das 72-Stunden-Fenster einer Bewerbung (src/lib/reservierung.ts).
  // Neu laden, sobald sich die Zahl der Bewerbungen ändert.
  const [bewerbungsEvents, setBewerbungsEvents] = useState<FetchedLeadEvent[]>([]);
  useEffect(() => {
    if (!lead?.token || IS_PREVIEW_ANY || !hasPending) return;
    let aktiv = true;
    fetchLeadEvents(lead.token, ['application_received', 'application_accepted_internal', 'application_rejected'])
      .then((ev) => { if (aktiv) setBewerbungsEvents(ev); });
    return () => { aktiv = false; };
  }, [lead?.token, hasPending, pendingApps.map((a) => a.id).join(',')]);
  // Minutentakt fürs Nachladen unten (bis Registry #197 zählte hier auch der Countdown weiter).
  const [uhr, setUhr] = useState(0);
  useEffect(() => {
    if (!hasPending) return;
    const t = setInterval(() => setUhr((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, [hasPending]);
  const reservierungsPaar = (app: Application) => ({
    caregiverId: app.nurse.caregiverId,
    jobOfferId: mmJobOffer?.id,
    standardJobId: lead?.mamamia_job_offer_id ?? null,
    // Registry #136: Frist je Bewerbung (app.id = mamamia application_id).
    applicationId: app.id,
  });

  // Nach Ablauf sagt der Server die Bewerbung ab (Cron, bis ~15 Min. später).
  // Ein offener Tab hätte bis zum Neuladen weiter „Angebot prüfen" für eine
  // vergebene Bewerbung gezeigt (Review 25.09.): Solange eine abgelaufene offen
  // ist, alle 5 Minuten nachladen, und beim Zurückkehren in den Tab sofort.
  useEffect(() => {
    if (IS_PREVIEW_ANY || !hasPending || uhr === 0 || uhr % 5 !== 0) return;
    const jetzt = Date.now();
    // jetzt = 0 → das Ende auch dann, wenn es schon vorbei ist.
    const abgelaufen = pendingApps.some((a) => {
      const ende = berechneReservierung(bewerbungsEvents, reservierungsPaar(a), 0);
      return ende !== null && ende.getTime() <= jetzt;
    });
    if (abgelaufen) refetchApplications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uhr]);
  useEffect(() => {
    if (IS_PREVIEW_ANY || !hasPending) return;
    const sichtbar = () => { if (document.visibilityState === 'visible') refetchApplications(); };
    document.addEventListener('visibilitychange', sichtbar);
    return () => document.removeEventListener('visibilitychange', sichtbar);
  }, [hasPending, refetchApplications]);

  // Mail B verlinkt `&view=application`: bei genau einer offenen Bewerbung
  // direkt „Angebot prüfen" öffnen, sonst zu den Bewerbungen springen. Einmal.
  const viewApplicationErledigt = useRef(false);
  useEffect(() => {
    if (viewApplicationErledigt.current || !hasPending) return;
    if (new URLSearchParams(window.location.search).get('view') !== 'application') return;
    viewApplicationErledigt.current = true;
    if (pendingApps.length === 1) setSelectedApp(pendingApps[0]);
    else setTimeout(() => document.getElementById('bewerbungen')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPending, pendingApps.length]);

  // Mamamia-Matchings vorübergehend nicht erreichbar (Upstream-500/Netzwerk)
  // ODER noch am Laden — UND wir haben (noch) keine Daten. Dann zeigt das
  // Portal einen ruhigen Lade-Zustand statt einer leeren "keine Pflegekräfte"-
  // Seite (2026-06-26: Mamamia-Matchings 500'ten kurz → Kunden sahen 0 PKs).
  // Bei echtem "0 Treffer" ist mmMatchings.data = [] (truthy) → NICHT hier.
  const matchingsLoadingOrError = mmReady && !mmMatchings?.data && (!!mmMatchingsError || mmMatchingsLoading);
  // Die Liste zeigt 5 − Einladungen der letzten 24 h. Bis dieser Stand da ist,
  // lädt sie: sonst standen erst 5 Karten da und dann verschwanden welche.
  const listeLaedt = matchingsLoadingOrError || (mmReady && !IS_PREVIEW_ANY && !inviteRate && !inviteRateError);

  // Auto-Retry, solange die Matchings-Abfrage fehlerhaft ist: alle 8s im
  // Hintergrund nachladen, bis Mamamia wieder antwortet — der Kunde muss
  // nicht selbst neu laden.
  useEffect(() => {
    // Registry #208: 401 heilt kein Nachladen (der Client hat sich schon neu angemeldet).
    if (!mmReady || !mmMatchingsError || istSitzungsFehler(mmMatchingsError)) return;
    const t = setInterval(() => { refetchMatchings(); }, 8000);
    return () => clearInterval(t);
  }, [mmReady, mmMatchingsError, refetchMatchings]);

  // Dasselbe für die Bewerbungen (Review 25.09.): Ohne Nachladen blieb der Kopf
  // nach einem kurzen mamamia-500 dauerhaft auf „Einen Moment — Ihre
  // Bewerbungen werden geladen". Raten („Ihre Suche läuft") wäre falsch, der
  // Kunde kann eine Bewerbung haben, also: ruhig laden, bis mamamia antwortet.
  useEffect(() => {
    if (!mmReady || !mmApplicationsError || istSitzungsFehler(mmApplicationsError)) return;
    const t = setInterval(() => { refetchApplications(); }, 8000);
    return () => clearInterval(t);
  }, [mmReady, mmApplicationsError, refetchApplications]);

  // Vorbelegung des Vertragsformulars (AngebotPruefenModal, „Ihre Angaben"):
  // bisher Lead + mmCustomer, ab dem zweiten Einsatz die drei Personen der
  // letzten Annahme aus Mamamia — lib/vertragVorbelegung.ts (Registry #130).
  // Registry #131: Das Modal liest die Vorbelegung nur beim Öffnen und legt sie
  // sofort als Entwurf ab — also erst öffnen, wenn mmCustomer (und ggf. die
  // Kontakte) geantwortet haben. Sonst nahm der Link aus Mail B die Vorbelegung
  // ohne die Daten der letzten Annahme und behielt sie für die ganze Sitzung.
  const vorbelegungBereit = !mmReady || IS_PREVIEW_ANY || (mmCustomerFertig && (!kontakteNoetig || mmKontakteFertig));
  const pruefenPrefill: Partial<ContractFormData> = vertragVorbelegung({
    lead,
    mmCustomer,
    kontakte: mmKontakte,
    aktuellerJob: session?.job_offer_id ?? null,
  });

  // Compute visible interests — drop rejected-by-caregiver and locally-
  // dismissed-by-customer entries. Also drop interests whose caregiver
  // has already become a pending Application (stronger signal already
  // surfaced) or already been invited (we sent StoreRequest, waiting on
  // their formal application).
  const dismissedSet = new Set(dismissedCaregivers?.caregiver_ids ?? []);
  const applicationCaregiverIds = new Set(
    applications.map((a) => a.nurse?.caregiverId).filter((id): id is number => typeof id === 'number'),
  );
  const invitedSet = new Set(invitedCaregiverIds ?? []);
  // Preview: gemerge invitierte Caregiver in den Filter-Set, damit der
  // InterestCard nach Klick verschwindet (statt auf Mamamia-Refetch zu warten,
  // den es im Preview nicht gibt). Die Pflegekraft taucht stattdessen in
  // effectiveMatched mit Status='invited' wieder auf.
  if (IS_PREVIEW_ANY) previewInvitedFromInterest.forEach((_n, id) => invitedSet.add(id));
  // Preview-Modi: beide (bewerbung + interesse) bekommen die Interest-Dummy
  // damit das Szenario "pending Bewerbung UND offenes Interesse" getestet
  // werden kann.
  // ?preview=wartet simuliert "Profil voll, 0 Bewerbungen, 0 Interest" —
  // ist der einzige Preview-Mode, der KEINE Interest-Dummy haben soll.
  const sourceInterests = IS_PREVIEW_WARTET
    ? []
    : IS_PREVIEW_ANY
      ? [PREVIEW_INTEREST as any]
      : (mmInterests ?? []);
  // Akkumuliere Interest-Origin-IDs aus sourceInterests + Preview-State.
  // Wird in einem Effect synchronisiert (statt direkt in setState im
  // Render) damit React nicht über setState-in-render schreit.
  useEffect(() => {
    const fromSource = (sourceInterests ?? []).map((i: any) => i.caregiver_id).filter((id: any) => typeof id === 'number');
    const fromPreview = Array.from(previewInvitedFromInterest.keys());
    if (fromSource.length === 0 && fromPreview.length === 0) return;
    setInterestOriginIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of fromSource) { if (!next.has(id)) { next.add(id); changed = true; } }
      for (const id of fromPreview) { if (!next.has(id)) { next.add(id); changed = true; } }
      return changed ? next : prev;
    });
  }, [sourceInterests, previewInvitedFromInterest]);

  // Persistenz: auf Mount lead_events laden und
  // (a) Interest-Origin-IDs rehydraten (für "Hat Interesse"-Badge)
  // (b) declined-from-interest aus Snapshots rekonstruieren (für virtuelle
  //     declined MatchCards im bearbeitet-Bereich)
  // Damit überlebt beides F5 + cross-device, auch wenn Mamamia die
  // Pflegekraft inzwischen aus mmInterests gedroppt hat.
  useEffect(() => {
    if (!lead?.token) return;
    let cancelled = false;
    fetchLeadEvents(lead.token, [
      'caregiver_interest_shown',
      'caregiver_declined',
      'caregiver_declined_undone',
    ]).then((events) => {
      if (cancelled || !events.length) return;

      // (a) Interest-Origin
      const interestIds = events
        .filter((e) => e.event_type === 'caregiver_interest_shown')
        .map((e) => Number(e.metadata?.caregiver_id))
        .filter((id) => Number.isFinite(id) && id > 0);
      if (interestIds.length > 0) {
        setInterestOriginIds((prev) => {
          const next = new Set(prev);
          let changed = false;
          for (const id of interestIds) { if (!next.has(id)) { next.add(id); changed = true; } }
          return changed ? next : prev;
        });
      }

      // (b) Declined-from-interest. Logik: per caregiver_id den letzten
      //     caregiver_declined finden (origin=interest, mit snapshot) und
      //     checken ob danach ein caregiver_declined_undone kam → wenn ja,
      //     überspringen. Sonst als declined-from-interest aufnehmen.
      const byCgId = new Map<number, { lastDeclineTs?: string; lastUndoTs?: string; snapshot?: CaregiverSnapshot }>();
      for (const e of events) {
        const cgId = Number(e.metadata?.caregiver_id);
        if (!Number.isFinite(cgId) || cgId <= 0) continue;
        const bucket = byCgId.get(cgId) ?? {};
        if (e.event_type === 'caregiver_declined' && e.metadata?.decline_origin === 'interest') {
          if (!bucket.lastDeclineTs || e.created_at > bucket.lastDeclineTs) {
            bucket.lastDeclineTs = e.created_at;
            bucket.snapshot = e.metadata?.caregiver_snapshot as CaregiverSnapshot | undefined;
          }
        } else if (e.event_type === 'caregiver_declined_undone') {
          if (!bucket.lastUndoTs || e.created_at > bucket.lastUndoTs) {
            bucket.lastUndoTs = e.created_at;
          }
        }
        byCgId.set(cgId, bucket);
      }
      const newDeclined = new Map<number, Nurse>();
      for (const [cgId, bucket] of byCgId.entries()) {
        if (!bucket.lastDeclineTs || !bucket.snapshot) continue;
        // Undo nach letzter Decline → übersprungen
        if (bucket.lastUndoTs && bucket.lastUndoTs > bucket.lastDeclineTs) continue;
        const s = bucket.snapshot;
        const nurse: Nurse = {
          caregiverId: cgId,
          name: s.name || '?',
          age: s.age ?? 0,
          ...erfahrungAusSnapshot(s),
          availability: '',
          availableSoon: false,
          language: { level: s.languageLevel ?? '', bars: s.languageBars ?? 0 },
          color: s.color ?? '#71717A',
          addedTime: '',
          isLive: false,
          gender: 'female',
          image: s.image,
          history: (s.historyAssignments != null || s.historyAvgDurationMonths != null)
            ? { assignments: s.historyAssignments ?? 0, avgDurationMonths: s.historyAvgDurationMonths ?? 0 }
            : undefined,
        };
        newDeclined.set(cgId, nurse);
      }
      if (newDeclined.size > 0) {
        setDeclinedFromInterest((prev) => {
          // Merge: server-state als Basis, lokal-state als overlay
          // (für optimistische frische Dismiss-Aktionen).
          const next = new Map(newDeclined);
          for (const [k, v] of prev.entries()) next.set(k, v);
          return next;
        });
      }
    });
    return () => { cancelled = true; };
  }, [lead?.token]);

  // Vollständige Bearbeitet-Historie aus UNSEREN Events (unabhängig davon, ob
  // Mamamia die PK noch in den Matchings liefert): alle eingeladenen + alle
  // abgelehnten Pflegekräfte. Snapshot → volle Karte, sonst Name-only. Wird im
  // "Bereits bearbeitet"-Bereich für die PKs genutzt, die NICHT mehr in
  // effectiveMatched stecken (3 sichtbar + "Weitere anzeigen").
  const [extraProcessed, setExtraProcessed] = useState<{ caregiverId: number; nurse: Nurse; status: 'invited' | 'declined' }[]>([]);
  useEffect(() => {
    if (!lead?.token) return;
    let cancelled = false;
    fetchLeadEvents(lead.token, ['caregiver_invited', 'caregiver_declined', 'caregiver_declined_undone']).then((events) => {
      if (cancelled) return;
      // Chronologisch: letzte Aktion pro caregiver gewinnt; eine Ablehnung kann
      // per späterem caregiver_declined_undone aufgehoben werden.
      const byId = new Map<number, { status: 'invited' | 'declined'; ts: string; name?: string; snapshot?: CaregiverSnapshot; undoneTs?: string }>();
      const sorted = [...events].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
      for (const e of sorted) {
        const cgId = Number(e.metadata?.caregiver_id);
        if (!Number.isFinite(cgId) || cgId <= 0) continue;
        const b = byId.get(cgId) ?? { status: 'invited', ts: '' };
        const snap = e.metadata?.caregiver_snapshot as CaregiverSnapshot | undefined;
        const nm = e.metadata?.caregiver_name as string | undefined;
        if (e.event_type === 'caregiver_invited') {
          b.status = 'invited'; b.ts = e.created_at; if (nm) b.name = nm; if (snap) b.snapshot = snap;
        } else if (e.event_type === 'caregiver_declined') {
          b.status = 'declined'; b.ts = e.created_at; if (nm) b.name = nm; if (snap) b.snapshot = snap;
        } else if (e.event_type === 'caregiver_declined_undone') {
          b.undoneTs = e.created_at;
        }
        byId.set(cgId, b);
      }
      const out: { caregiverId: number; nurse: Nurse; status: 'invited' | 'declined' }[] = [];
      for (const [cgId, b] of byId.entries()) {
        // Ablehnung durch späteres Undo aufgehoben → nicht als bearbeitet zählen.
        if (b.status === 'declined' && b.undoneTs && b.undoneTs > b.ts) continue;
        out.push({ caregiverId: cgId, nurse: nurseFromProcessedEvent(cgId, b.name ?? '', b.snapshot), status: b.status });
      }
      setExtraProcessed(out);
    });
    return () => { cancelled = true; };
  }, [lead?.token]);

  const [showAllDone, setShowAllDone] = useState(false);

  const visibleInterests = sourceInterests.filter((i) => {
    if (i.rejected_at) return false;
    if (dismissedSet.has(i.caregiver_id)) return false;
    if (applicationCaregiverIds.has(i.caregiver_id)) return false;
    if (invitedSet.has(i.caregiver_id)) return false;
    const override = interestStatusOverrides.get(i.caregiver_id);
    if (override === 'dismissed') return false;
    return true;
  });

  // showToast kommt aus useToastWarteschlange (oben): nur der Timer des LETZTEN Toasts blendet aus, und `hintenAn`-Toasts
  // warten hinter dem geschützten Dank nach dem ersten Speichern.

  // Annahme-Pfad (seit 2026-07-15 automatisch — vorher MVP mit manueller
  // Nacharbeit): die Portal-Annahme führt BEIDES aus:
  //   1. StoreConfirmation in mamamia (über den Proxy, Ownership-geprüft) —
  //      Buchung ist sofort im SA-Portal/mamamia sichtbar, keine manuelle
  //      Annahme mehr nötig.
  //   2. POST an die kostenrechner-Bridge (application_accepted_internal):
  //      Team-Mail mit Vertragsdaten, UPSERT lead_application_acceptances
  //      (BookedScreen nach Reload), Mail C an den Kunden.
  // Schlägt (1) fehl, läuft (2) trotzdem — die Team-Mail trägt dann eine
  // rote Warnung „bitte manuell im SA-Portal annehmen" (alter Ablauf als
  // Fallback). Schlägt (2) fehl, obwohl (1) durch ist, heilt der Detektor
  // nach: er erkennt die final_confirmation und liefert Mails + internen
  // Datensatz beim nächsten Tick (Dedupe-sicher) nach.
  // Event-Metadata für application_accepted_internal — geteilt zwischen
  // acceptApp (Portal-Annahme) und submitContractOnly (Vertrag nachträglich).
  // route.ts baut daraus den lead_application_acceptances-Upsert inkl.
  // contract_snapshot + die Vertragskopie (PDF) für Kunden-/Team-Mail.
  const buildAcceptanceMetadata = (
    appIdNumeric: number,
    targetApp: Application | undefined,
    formData: ContractFormData,
  ) => {
    // Zeitstempel der Unterschrift (menschenlesbar) + vollständige
    // Vertragsdaten — der Server rendert daraus die Vertragskopie (HTML)
    // und hängt sie an Kunden- + Team-Mail (Stufe B).
    const now = new Date();
    const signedAtLabel = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()} um ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} Uhr`;
    const contract = targetApp ? buildVertragsDaten(formData, targetApp.offer) : undefined;
    return {
      application_id: appIdNumeric,
      caregiver_id: targetApp?.nurse?.caregiverId,
      caregiver_name: targetApp?.nurse?.name,
      // Pflegekraft-Profil für die Buchungs-Mail (Mail C) — ohne diese Felder
      // stand in der Kachel nur der Name (Martin, 18.08.: „CG-Box fast kaputt
      // ohne Info"). Quelle ist dasselbe nurse-Objekt wie in der Portal-Karte,
      // damit die Box in Mail = Portal denselben Inhalt zeigt.
      caregiver_age: targetApp?.nurse?.age,
      // Rohwert UND Wort — das nurse-Objekt haelt beides nebeneinander
      // (language.bucket + language.level). Der Rohwert erlaubt es dem
      // Mailversand, spaeter frisch zu beschriften statt einen alten
      // Text zu zeigen (Vorfall 19.08.: "Deutsch A2-B1" in Nachfassmails).
      caregiver_germany_skill: targetApp?.nurse?.language?.bucket,
      caregiver_german_level: targetApp?.nurse?.language?.level,
      caregiver_einsatz_count: targetApp?.nurse?.history?.assignments,
      caregiver_years_experience: targetApp?.nurse?.experienceYears,
      caregiver_photo_url: targetApp?.nurse?.image,
      contract_patient: {
        anrede: formData.anrede,
        vorname: formData.vorname,
        nachname: formData.nachname,
        strasse: formData.strasse,
        einsatzort: formData.einsatzort,
        telefon: formData.telefon,
        email: formData.email,
      },
      contract_contact: {
        anrede: formData.kpAnrede,
        vorname: formData.kpVorname,
        nachname: formData.kpNachname,
        telefon: formData.kpTelefon,
        email: formData.kpEmail,
      },
      // Elektronische Signatur + Vertrags-Snapshot für die Vertragskopie.
      signatur: formData.signatur,
      signed_at: signedAtLabel,
      contract,
      // Multi-Job (Bug #25): Job der Session — die Bridge dedupliziert Mail C
      // pro Application/Job (Folge-Buchungen mailen!), promotet den Wert in
      // die lead_events-Spalte und baut den &job=-Deeplink der Mail C.
      mamamia_job_offer_id: session?.job_offer_id ?? null,
    };
  };

  // (Refactor 2026-07-22) Das Deutsch→Mamamia-Mapping (SALUTATION_TOKEN,
  // einsatzort-Split, contract_patient/contract_contact) lebt jetzt SERVER-SIDE
  // in supabase/functions/_shared/acceptanceSync.ts — der Browser schickt nur
  // noch die deutschen Roh-Felder an die Bridge (buildAcceptanceMetadata).

  // (Refactor 2026-07-22) Der PDF-Upload zu Mamamia (früher hier:
  // download → base64 → uploadSignedContract aus dem Browser) läuft jetzt
  // server-side in sync-acceptance/detect-Cron — mit final_confirmation-
  // Bramka und garantiertem Retry statt Fire-and-forget aus dem Tab.

  const acceptApp = (id: string, formData: ContractFormData) => {
    setSelectedApp(null);
    // Unterschriebenen Vertrag merken → gebucht-Screen kann ihn präsentieren.
    setSignedForm(formData);
    animateThenProcess(id, async () => {
      // Optimistic — flips status to 'accepted' → existing acceptedApp
      // derivation truthy → BookedScreen takes over the layout.
      const targetApp = applications.find((a) => a.id === id);
      setApplications((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: 'accepted' } : a))
      );
      showToast('✓ Vielen Dank — wir bereiten alles vor.');

      // Preview: keine echte Bridge — optimistischen 'accepted'-Status halten,
      // damit der gebucht-Screen (BookedScreen) zuverlässig erscheint.
      if (IS_PREVIEW_ANY) return;

      if (!lead?.token) return;

      // Server-side Sequenz (Refactor 2026-07-22): der Browser macht NUR noch
      // diesen einen POST. Die Bridge persistiert ATOMAR und triggert die Edge
      // Fn sync-acceptance, die Michałs Reihenfolge ausführt:
      //   1. UpdateCustomer (Kontaktdaten aus dem Konfirmationsformular)
      //   2. StoreConfirmation (verbindlicher Akzept)
      //   3. Vertrag rendern → 4. Upload zu Mamamia (nach Verarbeitung)
      //   5. Mails wie bisher (Bridge, unverändert)
      // Fällt irgendwas davon aus, holt der detect-Cron es ≤15 Min nach —
      // die Buchung hängt NICHT mehr am Leben dieses Browser-Tabs.
      try {
        const res = await fetch(`${KOSTENRECHNER_URL}/api/lead-event`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: lead.token,
            event: 'application_accepted_internal',
            metadata: buildAcceptanceMetadata(Number(id), targetApp, formData),
          }),
        });
        if (!res.ok) throw new Error(`bridge HTTP ${res.status}`);
        // Refetch so the persistence merge useEffect re-flips status on
        // next render even if optimistic state somehow drops.
        refetchAcceptedApplications();
      } catch (err) {
        // Bridge-Write fehlgeschlagen ⇒ es existiert KEINE Buchung (weder bei
        // uns noch in Mamamia — der Akzept läuft jetzt server-side hinter dem
        // Upsert). Ehrlich zurückdrehen + Retry anbieten.
        console.error('application_accepted_internal failed:', (err as Error).message);
        setApplications((prev) =>
          prev.map((a) => (a.id === id ? { ...a, status: 'new' } : a))
        );
        showToast('Etwas ist schiefgelaufen. Bitte erneut versuchen oder uns anrufen.');
      }
    });
  };

  // „Vertrag nachträglich abschließen" (Martin, 2026-07-15): Die Annahme kam
  // NICHT aus dem Portal — die Agentur hat im SA-Portal akzeptiert, das Portal
  // zeigt die synthetische fc-App ohne contract_snapshot. Der Kunde holt hier
  // NUR den Vertrag nach; KEIN erneutes Accept: kein Status-Flip (die App ist
  // längst accepted), keine Mamamia-Mutation, keine Annahme-Animation.
  // Gleiche Bridge-Kette wie acceptApp, in zwei Schritten:
  //   1. POST application_accepted_internal → route.ts UPSERTet
  //      lead_application_acceptances inkl. contract_snapshot (der Upsert läuft
  //      dort VOR dem Event-Dedupe). Die Kunden-Buchungsmail (Mail C) ist per
  //      Dedupe geschützt — der Annahme-Detektor hat sie bereits verschickt.
  //   2. POST mit team_only_resend=true → Team-Mail mit Vertragsdaten + PDF,
  //      die der Event-Dedupe in Schritt 1 sonst verschluckt (bestehender
  //      route.ts-Mechanismus: nur Team-Mail, kein DB-Write, keine Kunden-Mail).
  // setSignedForm erst NACH erfolgreichem Upsert — dann zeigt der BookedScreen
  // den Vertrag sofort inkl. PDF-Link (/api/contract-pdf liest die frisch
  // geschriebene Acceptance-Row). Den Mamamia-Teil (Vertrag an die existierende
  // Confirmation hängen) erledigt die von route.ts getriggerte sync-acceptance.
  const submitContractOnly = async (id: string, formData: ContractFormData) => {
    const targetApp = contractApp?.id === id
      ? contractApp
      : applications.find((a) => a.id === id);
    setContractApp(null);
    const appIdNumeric = acceptanceApplicationId(id);
    if (!lead?.token || !targetApp || appIdNumeric === null) {
      // Sollte nie passieren (Button wird nur mit gültiger Referenz angeboten)
      // — Defensive: nicht crashen, Kunde kann anrufen.
      showToast('Etwas ist schiefgelaufen. Bitte erneut versuchen oder uns anrufen.');
      return;
    }
    const metadata = buildAcceptanceMetadata(appIdNumeric, targetApp, formData);
    try {
      const res = await fetch(`${KOSTENRECHNER_URL}/api/lead-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: lead.token,
          event: 'application_accepted_internal',
          metadata,
        }),
      });
      if (!res.ok) throw new Error(`bridge HTTP ${res.status}`);
      // Persistenz ist durch → Vertrag sofort im Kasten präsentieren.
      setSignedForm(formData);
      showToast('✓ Vielen Dank — Ihr Vertrag ist abgeschlossen.');
      refetchAcceptedApplications();
      // PDF-Upload zu Mamamia übernimmt jetzt die Server-Sequenz
      // (sync-acceptance, von der Bridge getriggert): der Guard adoptiert die
      // längst existierende final_confirmation (Match über die Bewerbung, die
      // fc-Kotwica oder Job+Pflegekraft — NIE nur über die Pflegekraft, Registry
      // #78) und hängt den Vertrag dort an — wichtig für PK-Wechsel-Fälle
      // (Schiffer/Dachs 15.07.).
      // Team-Mail-Resend, best-effort: Fehler nur loggen — die kritische
      // Persistenz (Upsert oben) ist bereits erfolgreich gelaufen.
      fetch(`${KOSTENRECHNER_URL}/api/lead-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: lead.token,
          event: 'application_accepted_internal',
          metadata: { ...metadata, team_only_resend: true },
        }),
      }).catch((err) => {
        console.error('contract team mail resend failed:', (err as Error).message);
      });
    } catch (err) {
      console.error('nachtraeglicher Vertrag failed:', (err as Error).message);
      showToast('Etwas ist schiefgelaufen. Bitte erneut versuchen oder uns anrufen.');
    }
  };

  const declineApp = (id: string, message?: string) => {
    // Optimistic update
    setApplications((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: 'declined' } : a))
    );

    // Bridge-Event: Kunde hat eine Bewerbung abgelehnt. Wichtig für den
    // Application-Reminder-Flow (send-scheduled-emails liest dieses Event
    // als "Reaktion erfolgt", auch wenn negativ) — ohne das würden wir
    // 30 Min später eine "Bitte entscheiden Sie"-Mail schicken, obwohl
    // der Kunde längst entschieden hat.
    const app = applications.find((a) => a.id === id);
    reportLeadEvent(lead?.token, 'application_rejected', {
      application_id: id,
      caregiver_id: app?.nurse?.caregiverId,
      caregiver_name: app?.nurse?.name ? displayName(app.nurse.name) : undefined,
      reject_message: message,
    });

    // Persist to Mamamia
    if (mmReady && Number.isFinite(Number(id))) {
      rejectAppMutation.mutate({
        application_id: Number(id),
        reject_message: message,
      }).then(() => refetchApplications())
        .catch(err => {
          console.error('rejectApplication failed:', err);
          setApplications((prev) =>
            prev.map((a) => (a.id === id ? { ...a, status: 'new' } : a))
          );
          showToast('Fehler beim Ablehnen — bitte erneut versuchen.');
        });
    }
  };

  // Mamamia currently has no RestoreApplication mutation (verified 2026-04-24
  // via schema introspection — zero hits for restore/unreject/undo/revert/cancel).
  // Backend will add the mutation later; for now we show a support-contact dialog.
  const [undoErrorOpen, setUndoErrorOpen] = useState(false);
  const undoApp = (_id: string) => {
    setUndoErrorOpen(true);
  };

  /* Ein Weg zum Formular für alle Knöpfe (Mail-Streifen, Schritt 1,
     „Profil vervollständigen & einladen", Hinweis über den Karten): aufklappen,
     Stepper öffnen, hinscrollen. */
  const zurPflegesituation = () => {
    setPatientExpandedManual(true);
    setTriggerOpenPatient(true);
    const ziel = document.getElementById('patientendaten');
    // Kompakt-Einstieg: Das Formular steht im Hinweis „Ihre Pflegesituation ist noch nicht vollständig"
    // (id patientendaten) und klappt erst jetzt auf. Darum ZUERST ohne Animation zum Hinweis, DANN
    // aufklappen — das Formular kommt so unter dem oberen Bildrand dazu. Weich gescrollt bricht WebKit
    // ab, sobald oberhalb Inhalt dazukommt (wie Registry #102): Vom Hinweis bei den Pflegekräften aus
    // landete die Seite einmal 2.326 px unter dem Ziel.
    if (kompakt && !rueckbau) {
      ziel?.scrollIntoView({ block: 'start' });
      setFormImKasten(true);
      return;
    }
    // Rückbau (Stand 75b8df8): Das Formular steht offen unter dem Abschnittskopf, weich dorthin wie damals.
    ziel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // Messpunkt (Registry #132): welcher Knopf ins Formular führte. Nur Tipps des Kunden und der Mail-Link, nie ein
  // Sprung, den das Portal selbst auslöst. Ohne ihn wüssten wir nicht, ob jemand über einen Knopf kam oder selbst scrollte.
  const zurPflegesituationAus = (quelle: FormularQuelle) => () => {
    messen('zur_pflegesituation', { quelle, vor_speichern: vorSpeichern });
    zurPflegesituation();
  };

  // Kompakt-Einstieg (Runde 14): der Textlink „Alle Kosten im Überblick ›" unter der kleinen Schrift
  // öffnet die Kostenaufstellung (samt „Was bleibt für Sie übrig" mit dem Eigenanteil) und springt an
  // ihren Anfang. Sie kommt UNTER dem Link dazu, also ohne Verschiebung über dem Blick; gesprungen wird
  // nach dem Aufklappen, ohne Animation (WebKit, Registry #102).
  const zuAllenKosten = () => {
    setCostsExpanded(true);
    setTimeout(() => document.getElementById('kosten-ueberblick')?.scrollIntoView({ block: 'start' }), 60);
  };

  // Mail-Deeplink goto=anfragen (Knopf „Bewerbungen erhalten" in den Mails, 26.09.):
  // noch nicht abgesendet → Formular öffnen; schon abgesendet → zum Stand; offene
  // Bewerbung → zu den Bewerbungen. Erst wenn feststeht, ob abgesendet wurde
  // (Lead geladen und `patient_form_at` oder mamamia bekannt), und nur einmal.
  // Erst springen, wenn das Ziel wirklich gerendert ist (Staging 26.09.: direkt nach dem
  // Laden des Leads stand weder #stand noch #patientendaten, der Sprung ging ins Leere und
  // der Ref verhinderte jeden zweiten Versuch). Ohne Ziel: beim nächsten Render erneut.
  const anfragenErledigtRef = useRef(false);
  useEffect(() => {
    // Aus der aktuellen URL lesen (wie view=application), nicht aus der Modul-Konstante.
    if (anfragenErledigtRef.current || new URLSearchParams(window.location.search).get('goto') !== 'anfragen') return;
    if (!lead || !(IS_PREVIEW_ANY || lead.patient_form_at || mmCustomer)) return;
    const ziel = hasPending ? document.getElementById('bewerbungen')
      : !schonAbgesendet ? document.getElementById('patientendaten')
      : document.getElementById('stand');
    if (!ziel) return;
    // Rückbau (Registry #122): Das Formular steht UNTER den Pflegekräften. Erst springen, wenn die Liste steht (oder
    // mamamia hakt) — sonst schieben die nachgeladenen Karten das Formular nach dem Sprung um ca. 1.000 px nach unten.
    // Bis der A/B-Test antwortet (Registry #236, höchstens 2,5 s), stehen dort ebenfalls nur Platzhalter.
    if (rueckbau && ((listeLaedt && !mmMatchingsError) || portalFassung === 'wartet')) return;
    anfragenErledigtRef.current = true;
    // Kompakt-Einstieg: Formular im Hinweis öffnen und EINMAL ohne Animation zum Hinweis. Er steht über
    // den Zeilen, spät geladene Zeilen schieben ihn also nicht mehr weg.
    if (kompakt && !rueckbau) {
      setFormImKasten(true);
      setTimeout(() => ziel.scrollIntoView({ block: 'start' }), 60);
      return;
    }
    requestAnimationFrame(() => {
      if (!hasPending && !schonAbgesendet) zurPflegesituationAus('mail')();
      else ziel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead, mmCustomer, mmReady, hasPending, schonAbgesendet, sucheLaeuft, pendingApps.length, listeLaedt, portalFassung]);

  // Registry #145: Pflegekraft vormerken (je Token im localStorage) und das Fenster „{Name} einladen" öffnen. Erneutes
  // Tippen öffnet nur das Fenster. Messpunkt `einladung_vorgemerkt` einmal je Pflegekraft, ohne Namen.
  // Nachbesserung 2: höchstens so viele, wie eingeladen werden können (5, abzüglich der Einladungen dieser Stunde). Ist das
  // voll, öffnet „Einladen" wie im Stand 75b8df8 „Warum erst die Pflegesituation?" (verspricht keine Einladung). Praktisch
  // kommt das kaum vor: es stehen nie mehr als 5 offene Karten da, und abgelehnte/ausgeblendete verlieren ihre Vormerkung.
  const einladungVormerken = (caregiverId: number, nurse: Nurse) => {
    // Schon unter denen, die eingeladen werden („Vorgemerkt ✓"): nur das Fenster.
    if (vorgemerktEinladbar.includes(caregiverId)) {
      setEinladenFenster({ caregiverId, name: displayName(nurse.name) });
      return;
    }
    const bleiben = vorgemerkt.filter((id) => id !== caregiverId && offeneKartenIds.includes(id));
    if (einladbareVormerkungen(bleiben, offeneKartenIds, freieEinladungen).length >= Math.min(MAX_VORMERKUNGEN, freieEinladungen)) {
      setWarumOffen(true);
      return;
    }
    setEinladenFenster({ caregiverId, name: displayName(nurse.name) });
    vormerkungenSetzen([...bleiben, caregiverId]);
    if (!vorgemerkt.includes(caregiverId)) messen('einladung_vorgemerkt', { caregiver_id: caregiverId });
  };

  const canInviteNurse = (_idx: number): boolean => {
    // Strict gate: no invitations until patient profile is complete.
    // Without it, the caregiver can't prepare a meaningful application
    // and we get back-and-forth queries that frustrate both sides.
    if (!patientSaved && pflegekraefteZuerst) {
      // Registry #145: „Einladen" vor dem Speichern merkt die Pflegekraft vor und öffnet „{Name} einladen" mit dem Knopf
      // zum Formular. Eingeladen wird erst nach dem ersten erfolgreichen Speichern (Effekt `einladenNachSpeichern`).
      const m = effectiveMatched[_idx];
      if (m) einladungVormerken(m.caregiverId, m.nurse);
      return false;
    }
    if (!patientSaved && rueckbau) {
      // Rückbau Registry #122 (Stand 75b8df8, heute nur noch `?einstieg=alt`): „Einladen" mit Schloss öffnet „Warum erst
      // die Pflegesituation?" mit dem Knopf zum Formular (Teil 3 des Redesigns, Martin 24.09.).
      setWarumOffen(true);
      return false;
    }
    if (!patientSaved) {
      // „Profil vervollständigen & einladen" springt direkt ins Formular, wie bis
      // 24.09. (Registry #109, Martin 02.10.). Das Fenster „Warum erst die
      // Pflegesituation?" aus Teil 3 (24.09.) ist weg: Seitdem speicherte nur noch
      // jeder 20. Neukunde die Pflegesituation in der ersten Stunde, vorher 28 %.
      zurPflegesituationAus('karte')();
      return false;
    }
    // Serialize concurrent invite clicks. Backend gate is per-request
    // and the rate-limit count read can race with a sibling click that
    // hasn't recorded yet. Reject any click while another invite is
    // still in flight (button is also disabled visually, but stale
    // renders could still let a click through). User waits ~1 s; the
    // active card carries the spinner so they know what's happening.
    if (inviteInFlight) {
      return false;
    }
    // Pre-emptive rate-limit gate. Backend enforces hard limit (5 per 60min),
    // this just spares the user a wasted round-trip + opens the wait modal
    // with the retry_after value the server returned last sync. Race-safe:
    // if our cached count is stale, backend rejects with 429 and the
    // confirmInviteNurse catch block opens the same modal with fresh data.
    if (inviteRate?.blocked) {
      setInviteRateModalState({
        retryAfterSeconds: inviteRate.retry_after_seconds,
        limit: inviteRate.limit,
        windowMinutes: inviteRate.window_minutes,
      });
      return false;
    }
    return true;
  };

  const confirmInviteNurse = (idx: number, name: string): Promise<void> =>
    einladenPflegekraft(effectiveMatched[idx], name);

  // Der Einladen-Weg für Karte und Profil — und seit Registry #145 auch für das automatische Einladen der Vorgemerkten nach
  // dem ersten Speichern (keine neue API, dieselben Fehlermeldungen und Messungen). `nachSpeichern`: kein „✓ … wurde
  // eingeladen!" je Einladung (der automatische Weg meldet am Ende gesammelt) und mehr stille Wiederholungen, weil er
  // mitten in mamamias Sperre nach dem Speichern startet (einladenWiederholung.ts).
  const einladenPflegekraft = async (match: { caregiverId: number; nurse: Nurse } | undefined, name: string, nachSpeichern = false): Promise<void> => {
    if (!mmReady || typeof match?.caregiverId !== 'number') {
      showToast('Einladung derzeit nicht möglich. Bitte später erneut versuchen.', 4000, { hintenAn: nachSpeichern });
      throw new Error('not-ready');
    }

    const id = match.caregiverId;
    const nurseName = match.nurse.name ?? '';

    // Hold the global lock for the full duration of the mutation (incl.
    // any cat=authorization retries below). All OTHER Einladen buttons
    // render disabled via the `globalInviteLocked` prop while this is
    // true — that's what prevents the 5+ concurrent clicks from racing
    // past the rate-limit gate.
    setInviteInFlight(true);
    try {

    // Mamamia's backend translator runs async after patient-form save and
    // transiently wipes patient description fields for ~5-7s. During that
    // window StoreRequest fails with cat=validation. We hide this from the
    // user: flip optimistic state immediately, retry silently for up to
    // 10s (3 attempts × 5s), only surface the toast if every retry fails.
    // 10s covers the worst-case warm-up (translator wipe + a just-opened job
    // needing 3-5s); longer just makes a genuine failure feel laggy.
    // Ausnahme Registry #145: das automatische Einladen nach dem ersten Speichern
    // startet schon ca. 1 s nach updateCustomer — dort 6 Versuche (bis 25 s),
    // der Kunde wartet auf nichts (einladenWiederholung.ts).
    einladungStand.current.set(id, inviteRate);
    setStatusOverrides((prev) => {
      const next = new Map(prev);
      next.set(id, 'invited');
      return next;
    });
    if (nurseName) {
      setApplications((prev) =>
        prev.map((a) => a.nurse.name === nurseName ? { ...a, isInvited: true } : a)
      );
    }

    const RETRY_DELAY_MS = EINLADEN_ABSTAND_MS;
    const MAX_ATTEMPTS = nachSpeichern ? EINLADEN_VERSUCHE_NACH_SPEICHERN : EINLADEN_VERSUCHE;
    let lastErr: Error | null = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        await inviteMutation.mutate({ caregiver_id: id });
        // Report back to the kostenrechner lead — invite = goal reached, the
        // Nachfass chain gets cancelled server-side, and the team gets a
        // notification mail with the caregiver name. Per-caregiver dedupe in
        // reportLeadEvent so each different invite in the same session fires.
        reportLeadEvent(lead?.token, 'caregiver_invited', {
          caregiver_id: id,
          caregiver_name: nurseName,
          caregiver_snapshot: snapshotFromNurse(match.nurse),
        });
        refetchInvited();
        refetchInviteRate();
        if (!nachSpeichern) showToast(`✓ ${name} wurde eingeladen!`);
        return;
      } catch (err) {
        lastErr = err as Error;
        // Rate-limited (HTTP 429): backend says client is over quota.
        // Open the modal with the fresh retry_after, revert optimistic
        // state, and STOP retrying — waiting doesn't change the gate.
        if (err instanceof MamamiaError) {
          const rate = err.rateLimitPayload;
          if (rate) {
            setInviteRateModalState({
              retryAfterSeconds: rate.retry_after_seconds,
              limit: rate.limit,
              windowMinutes: rate.window_minutes,
            });
            // Revert immediately — the rest of the optimistic-revert path
            // below handles UI cleanup uniformly. Skip the retry loop.
            lastErr = err;
            break;
          }
        }
        // Mamamia's panel-mode StoreRequest returns "Unauthorized" with
        // cat=authorization transiently while the just-saved customer is
        // still being processed server-side (translator + permission cache
        // warm-up). Retry only this exact shape — other auth failures
        // (genuine permission denial, expired session, etc.) also surface
        // as cat=authorization, but those won't resolve in 10s either and
        // delaying the toast is the lesser evil vs spamming a confused user.
        const isRaceShape = err instanceof MamamiaError && err.category === 'authorization';
        if (!isRaceShape) break;
        if (attempt < MAX_ATTEMPTS - 1) {
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        }
      }
    }

    // Exhausted retries or hit a non-race error — revert optimistic state.
    console.error('inviteCaregiver failed after retries:', lastErr?.message);
    setStatusOverrides((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
    if (nurseName) {
      setApplications((prev) =>
        prev.map((a) => a.nurse.name === nurseName ? { ...a, isInvited: false } : a)
      );
    }
    // Automatisch nach dem Speichern (Registry #145): erst nach dem Dank zeigen, nicht an seiner Stelle.
    showToast('Einladung konnte nicht gesendet werden. Bitte kontaktieren Sie uns.', 4000, { hintenAn: nachSpeichern });
    throw lastErr ?? new Error('invite-failed');
    } finally {
      setInviteInFlight(false);
    }
  };

  // Interest-side invite handler. Same retry-on-cat=authorization shape as
  // confirmInviteNurse but keyed by caregiver_id (no matching-array index
  // available for interests). Updates interestStatusOverrides + refetches
  // both interests + invited so the next render moves the caregiver out
  // of the Interest section into the invited matchings.
  const confirmInviteInterest = async (caregiverId: number, displayLabel: string): Promise<void> => {
    // Hold the global lock — same rationale as confirmInviteNurse above.
    // Disables other Einladen buttons (MatchCard + InterestCard) until
    // this mutation settles (success / failure / preview-timeout).
    setInviteInFlight(true);
    try {
    // Preview-Mode: simuliere erfolgreiche Einladung lokal (kein Mamamia-Call).
    // Override auf 'invited' → InterestCard zeigt "Einladung gesendet"-Pill;
    // nach 1.5s wird die Pflegekraft in previewInvitedFromInterest abgelegt
    // → Filter entfernt sie aus visibleInterests, effectiveMatched hängt sie
    // mit Status='invited' wieder ein, genau wie der Mamamia-Refetch in
    // Production.
    if (IS_PREVIEW_ANY) {
      // Pflegekraft aus visibleInterests holen, damit wir die Nurse-Daten
      // an previewInvitedFromInterest weiterreichen können.
      const interest = sourceInterests.find((i: any) => i.caregiver_id === caregiverId);
      const interestNurse = interest
        ? mapCaregiverToNurse(interest.caregiver, {
            nowIso: new Date().toISOString(),
            nowYear: new Date().getFullYear(),
          })
        : null;
      einladungStand.current.set(caregiverId, inviteRate);
      setInterestStatusOverrides((prev) => {
        const next = new Map(prev);
        next.set(caregiverId, 'invited');
        return next;
      });
      setTimeout(() => {
        if (interestNurse) {
          setPreviewInvitedFromInterest((prev) => {
            const next = new Map(prev);
            next.set(caregiverId, interestNurse);
            return next;
          });
        }
        showToast(`✓ ${displayLabel} wurde eingeladen!`);
      }, 1500);
      return;
    }
    if (!mmReady) {
      showToast('Einladung derzeit nicht möglich. Bitte später erneut versuchen.');
      throw new Error('not-ready');
    }
    setInterestStatusOverrides((prev) => {
      const next = new Map(prev);
      next.set(caregiverId, 'invited');
      return next;
    });

    const RETRY_DELAY_MS = 5000;
    const MAX_ATTEMPTS = 3;
    let lastErr: Error | null = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        await inviteMutation.mutate({ caregiver_id: caregiverId });
        // Snapshot aus dem Interest-Caregiver mitloggen → volle Karte in
        // "Bereits bearbeitet", auch wenn Mamamia die PK später nicht mehr liefert.
        const interestForSnap = sourceInterests.find((i: { caregiver_id: number }) => i.caregiver_id === caregiverId);
        const snapNurse = interestForSnap
          ? mapCaregiverToNurse((interestForSnap as { caregiver: unknown }).caregiver as Parameters<typeof mapCaregiverToNurse>[0], { nowIso: new Date().toISOString(), nowYear: new Date().getFullYear() })
          : null;
        reportLeadEvent(lead?.token, 'caregiver_invited', {
          caregiver_id: caregiverId,
          caregiver_name: displayLabel,
          ...(snapNurse ? { caregiver_snapshot: snapshotFromNurse(snapNurse) } : {}),
        });
        refetchInvited();
        refetchInterests();
        refetchInviteRate();
        showToast(`✓ ${displayLabel} wurde eingeladen!`);
        return;
      } catch (err) {
        lastErr = err as Error;
        // Rate-limited path — same handling as confirmInviteNurse.
        if (err instanceof MamamiaError) {
          const rate = err.rateLimitPayload;
          if (rate) {
            setInviteRateModalState({
              retryAfterSeconds: rate.retry_after_seconds,
              limit: rate.limit,
              windowMinutes: rate.window_minutes,
            });
            lastErr = err;
            break;
          }
        }
        const isRaceShape = err instanceof MamamiaError && err.category === 'authorization';
        if (!isRaceShape) break;
        if (attempt < MAX_ATTEMPTS - 1) {
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        }
      }
    }

    console.error('inviteCaregiver (interest) failed after retries:', lastErr?.message);
    setInterestStatusOverrides((prev) => {
      const next = new Map(prev);
      next.delete(caregiverId);
      return next;
    });
    showToast('Einladung konnte nicht gesendet werden. Bitte kontaktieren Sie uns.');
    throw lastErr ?? new Error('invite-failed');
    } finally {
      setInviteInFlight(false);
    }
  };

  // Seit Registry #145 (Nachbesserung 2) hier oben, vor den frühen `return`s weiter unten: das Aufräumen der Vormerkungen
  // ist ein Effekt und braucht die Auswahl in seinen Abhängigkeiten. Inhalt unverändert.
  // Sichtbare Vorschläge (Batch-Reveal, Empfehlung zuerst) — EINMAL berechnet: für die Karten
  // (abgesendet) und für die Zeilen des Kompakt-Einstiegs, damit beide dieselbe Auswahl zeigen.
  const pflegekraftAuswahl = (() => {
    // Interest-Pflegekräfte (sowohl invited als auch declined)
    // werden NICHT in der Matching-Liste gerendert sondern unten
    // in der "Bereits bearbeitet"-Sektion (User-Wunsch: gleiche
    // Behandlung wie bei Bewerbungen). Filter: caregiverId raus
    // wenn interestOriginIds das hat UND Status invited/declined.
    const allVisible = effectiveMatched
      .map((m, i) => ({ nurse: m.nurse, i, caregiverId: m.caregiverId, status: nurseStatusById.get(m.caregiverId) ?? 'pending' as NurseStatus, virtualDeclinedFromInterest: false as const }))
      .filter(({ status, caregiverId }) => {
        if (status === 'pending') return true;
        // invited/declined ausschließen wenn aus Interest stammt
        return !interestOriginIds.has(caregiverId);
      });
    // Order: pending (cap 5, oben) → invited → declined (ganz unten,
    // ausgegraut mit "Abgelehnt"-Pill + Undo-Link). User-Wunsch:
    // bearbeitete (normale) Pflegekräfte rutschen nach unten in der
    // Matching-Liste. Interest-Aktionen leben in "Bereits bearbeitet"
    // (siehe unten — InterestActionCards in der doneApps-Sektion).
    // Oben NUR die frischen Vorschläge (max 3). Bereits bearbeitete
    // Matchings (invited/declined) wandern in die gedämpfte
    // "Bereits bearbeitet"-Sektion unten (MatchCardDone) — sonst
    // wirken sie zu prominent / zu ähnlich wie die offenen Vorschläge.
    type VisibleNurse = {
      nurse: Nurse;
      i: number;
      caregiverId: number;
      status: NurseStatus;
      virtualDeclinedFromInterest: boolean;
    };
    // Batch-Reveal (User-Wunsch 25.06.): sichtbarer Pool = 5 −
    // Einladungen der letzten 24h. Einladen hält den Slot 24h (die
    // Pflegekraft wartet auf Antwort); nach 24h ohne Reaktion füllt sich
    // der Pool wieder auf 5 + die "neue Pflegekräfte"-Mail geht raus.
    // Ablehnen zählt NICHT mit (caregiver_invite_attempts erfasst nur
    // echte Einladungen) → rückt sofort nach. used_24h aus getInviteRateState.
    const unbestaetigt = [...einladungStand.current].filter(([id, stand]) =>
      stand === inviteRate
      && (statusOverrides.get(id) === 'invited' || interestStatusOverrides.get(id) === 'invited')).length;
    const heldInvites = (inviteRate?.used_24h ?? 0) + unbestaetigt;
    // Neue Fassung im A/B-Test (Registry #236): vor dem Speichern zuerst drei; der Link darunter bringt wie bisher je fünf dazu.
    const zuerst = minimalEinstieg && vorSpeichern && portalFassung === 'neu' ? NEU_ANZAHL : 5;
    const visibleCount = Math.max(0, zuerst - heldInvites);
    const allePending = allVisible.filter(({ status }) => status === 'pending');
    const pendingNurses: VisibleNurse[] = allePending.slice(0, visibleCount);
    // ENTWURF 14.11.2026: weitere Zeilen hängen hinten an; die Empfehlung wird nur unter den ersten gesucht, damit die oberen
    // Zeilen beim Nachladen stehen bleiben.
    // Vorgemerkte aus den weiteren Zeilen (z. B. nach dem Neuladen) bleiben sichtbar: so viele Seiten wie nötig, höchstens 2;
    // sonst verwürfe das Aufräumen der Vormerkungen sie, und nach dem Speichern würden sie nicht eingeladen.
    const letzteVorgemerkt = Math.max(-1, ...vorgemerkt.map((id) => allePending.findIndex((p) => p.caregiverId === id)));
    const seitenFuerVorgemerkte = letzteVorgemerkt >= visibleCount ? Math.ceil((letzteVorgemerkt - visibleCount + 1) / 5) : 0;
    const seiten = Math.min(2, Math.max(weitereSeiten, seitenFuerVorgemerkte));
    const weitereSichtbar = minimalEinstieg && vorSpeichern ? Math.min(5 * seiten, Math.max(0, allePending.length - visibleCount)) : 0;
    const weitere: VisibleNurse[] = allePending.slice(visibleCount, visibleCount + weitereSichtbar);
    const nochWeitere = minimalEinstieg && vorSpeichern ? Math.max(0, allePending.length - visibleCount - weitereSichtbar) : 0;
    // Bis Registry #166 rückte hier die Kraft mit den meisten Einsätzen auf Platz 1. Seitdem steht die Reihenfolge aus
    // rankComparator (Foto, dann Jahre, dann Einsätze) unverändert — Platz 1 ist schon die beste.
    const visibleNurses: VisibleNurse[] = [...pendingNurses, ...weitere];
    // Registry #216: „5 von 267“ zählt nur Pflegekräfte mit Foto (Martin 28.12.2026); alle zusammen wären bei den meisten Kunden
    // genau 1000, die Grenze der Abfrage. Mit Foto lagen am 14.11. alle in den ersten 829 Treffern (siehe `useMatchings` oben).
    // Wächst der Bestand, ist die Zahl also eher zu niedrig, nie zu hoch.
    const mitFoto = allePending.filter(({ nurse }) => !!nurse.image).length;
    return { allVisible, heldInvites, visibleNurses, nochWeitere, seiten, mitFoto };
  })();

  // Registry #145, Nachbesserung 2: wer nach dem Speichern wirklich eingeladen wird — die Vorgemerkten, die als offene
  // Karte zu sehen sind (nicht abgelehnt, nicht ausgeblendet), höchstens 5 und nie mehr, als in dieser Stunde noch frei ist
  // (Grenze 5 je Stunde, useInviteRateState). Dieselbe Liste für Karte, Zeile und das Einladen nach dem Speichern.
  const offeneKartenIds = pflegekraftAuswahl.visibleNurses.filter((v) => v.status === 'pending').map((v) => v.caregiverId);
  const freieEinladungen = Math.max(0, (inviteRate?.limit ?? MAX_VORMERKUNGEN) - (inviteRate?.used ?? 0));
  const vorgemerktEinladbar = modusPflegekraefteZuerst ? einladbareVormerkungen(vorgemerkt, offeneKartenIds, freieEinladungen) : [];
  // `kartenGeladen`: echte Liste da (für „Runde 28“ unten und das Aufräumen der Vormerkungen).
  const kartenGeladen = !listeLaedt && (IS_PREVIEW_ANY || (mmReady && !!mmMatchings?.data));

  // ── Registry #145: die Vorgemerkten nach dem ersten Speichern einladen ────────────────────────────────────────────────
  // Ausgelöst von onSaveToMamamia (erstes Speichern bei mamamia ok), ausgeführt, sobald die Seite als gespeichert gilt.
  // Nacheinander über den bisherigen Einladen-Weg (einladenPflegekraft): stille Wiederholungen bei mamamias kurzer
  // Sperre direkt nach dem Speichern (cat=authorization; hier 6 × im Abstand von 5 s statt 3 ×, weil der Weg ca. 1 s nach
  // updateCustomer startet — einladenWiederholung.ts), dieselbe Grenze 5 je Stunde (Fenster
  // InviteRateLimitModal, danach kein weiterer Versuch), bei Fehlern die bisher übliche Meldung — die Karte bleibt
  // einladbar. Eingeladen wird nur, wer noch in der Liste steht und offen ist (nicht abgelehnt, nicht schon eingeladen).
  // Am Ende „{Name} ist eingeladen." bzw. „… sind eingeladen.", aber nur ohne Fehlschlag (sonst bleibt die Fehlermeldung
  // stehen). Die Vormerkungen sind danach gelöscht. Vorschau: nur der Zustand, nichts geht an mamamia.
  // Nachbesserung 2: eingeladen werden genau die, die die Zeile beim Speichern nannte (`einladenListe` = damals
  // `vorgemerktEinladbar`: offen und sichtbar, höchstens 5, nie mehr als frei); alle Hinweise dieses Wegs warten hinter
  // dem Dank (`hintenAn`), nur im Modus „Pflegekräfte zuerst“.
  useEffect(() => {
    if (!einladenNachSpeichern || !patientSaved) return;
    setEinladenNachSpeichern(false);
    const ids = einladenListe.current;
    einladenListe.current = [];
    vormerkungenSetzen([]);
    if (!modusPflegekraefteZuerst || ids.length === 0) return;
    const kandidaten = ids
      .map((id) => effectiveMatched.find((m) => m.caregiverId === id))
      .filter((m): m is { caregiverId: number; nurse: Nurse } => !!m && nurseStatusById.get(m.caregiverId) === 'pending');
    setEinladenWarteschlange(kandidaten.map((m) => m.caregiverId));
    void (async () => {
      const eingeladen: string[] = [];
      let fehler = false;
      for (const m of kandidaten) {
        const name = displayName(m.nurse.name);
        if (IS_PREVIEW_ANY) {
          setStatusOverrides((prev) => new Map(prev).set(m.caregiverId, 'invited'));
          eingeladen.push(name);
          continue;
        }
        try {
          await einladenPflegekraft(m, name, true);
          eingeladen.push(name);
        } catch (err) {
          fehler = true;
          // Grenze erreicht: weitere Versuche scheitern genauso (das Fenster mit der Wartezeit ist schon offen).
          if (err instanceof MamamiaError && err.rateLimitPayload) break;
        } finally {
          setEinladenWarteschlange((q) => q.filter((id) => id !== m.caregiverId));
        }
      }
      setEinladenWarteschlange([]);
      messen('einladung_nach_speichern', { anzahl: kandidaten.length, ok: eingeladen.length });
      if (eingeladen.length > 0 && !fehler) showToast(eingeladenHinweis(eingeladen), 4000, { hintenAn: true });
    })();
    // Nur beim Übergang „erstes Speichern ok → gespeichert"; Liste, Status und Vormerkungen gelten aus genau diesem Render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [einladenNachSpeichern, patientSaved]);
  // Vormerkungen von einem früheren Besuch, wenn die Pflegesituation inzwischen anderswo gespeichert wurde (anderes Gerät,
  // Team): Es gibt kein „erstes Speichern" mehr, das sie auslöst — also verwerfen statt liegen lassen.
  useEffect(() => {
    if (!schonAbgesendet || abgesendetInSitzung || einladenNachSpeichern || vorgemerkt.length === 0) return;
    vormerkungenSetzen([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schonAbgesendet, abgesendetInSitzung, einladenNachSpeichern, vorgemerkt.length]);
  // Nachbesserung 2: abgelehnte oder ausgeblendete Karten verlieren ihre Vormerkung auch im localStorage — nur vor dem
  // Speichern und erst, wenn die Liste wirklich geladen ist (sonst wären während des Ladens alle „ausgeblendet").
  useEffect(() => {
    if (!pflegekraefteZuerst || patientSaved || !kartenGeladen || einladenNachSpeichern) return;
    const bleiben = vorgemerkt.filter((id) => offeneKartenIds.includes(id));
    if (bleiben.length !== vorgemerkt.length) vormerkungenSetzen(bleiben);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pflegekraefteZuerst, patientSaved, kartenGeladen, einladenNachSpeichern, vorgemerkt.join(','), offeneKartenIds.join(',')]);

  // Interest-side dismiss handler. Local-only — writes a row to
  // lead_dismissed_caregivers so the next portal refresh / refetch
  // filters this caregiver out. Mamamia is NOT informed; detect-
  // caregiver-events still emails when the caregiver re-appears as a
  // formal application (by design).
  const confirmDismissInterest = async (caregiverId: number): Promise<void> => {
    setInterestStatusOverrides((prev) => {
      const next = new Map(prev);
      next.set(caregiverId, 'dismissed');
      return next;
    });
    // Nurse-Snapshot ins lead_event speichern damit wir die Pflegekraft
    // später im bearbeitet-Bereich rekonstruieren können, auch nach
    // Reload (Mamamia entfernt sie permanent aus mmInterests).
    const interest = sourceInterests.find((i: any) => i.caregiver_id === caregiverId);
    let nurseForSnapshot: Nurse | null = null;
    if (interest) {
      try {
        nurseForSnapshot = mapCaregiverToNurse((interest as any).caregiver, {
          nowIso: new Date().toISOString(),
          nowYear: new Date().getFullYear(),
        });
      } catch {
        nurseForSnapshot = null;
      }
    }
    const snapshot: CaregiverSnapshot | undefined = nurseForSnapshot ? {
      name: nurseForSnapshot.name,
      age: nurseForSnapshot.age,
      image: nurseForSnapshot.image,
      color: nurseForSnapshot.color,
      experience: nurseForSnapshot.experience,
      experienceYears: nurseForSnapshot.experienceYears,
      languageLevel: nurseForSnapshot.language?.level,
      languageBars: nurseForSnapshot.language?.bars,
      historyAssignments: nurseForSnapshot.history?.assignments,
      historyAvgDurationMonths: nurseForSnapshot.history?.avgDurationMonths,
    } : undefined;
    // Optimistisches Lokal-Update: die Pflegekraft soll sofort im
    // bearbeitet-Bereich erscheinen (auch bevor das lead_event-Refetch
    // sie aus dem Backend bringt).
    if (nurseForSnapshot) {
      setDeclinedFromInterest((prev) => {
        const next = new Map(prev);
        next.set(caregiverId, nurseForSnapshot!);
        return next;
      });
    }
    reportLeadEvent(lead?.token, 'caregiver_declined', {
      caregiver_id: caregiverId,
      caregiver_name: nurseForSnapshot ? displayName(nurseForSnapshot.name) : undefined,
      caregiver_snapshot: snapshot,
      decline_origin: 'interest',
    });
    // Preview-Mode: Mamamia-Mutation skippen, optimistischer Lokal-State
    // reicht für UI-Test. Sonst würde der Mock-Caregiver-ID Mamamia mit
    // 404 oder 401 antworten und den optimistischen State zurückrollen.
    if (IS_PREVIEW_ANY) {
      showToast('✓ Pflegekraft abgelehnt');
      return;
    }
    try {
      await dismissCaregiverMutation.mutate({ caregiver_id: caregiverId, kind: 'interest' });
      refetchDismissed();
    } catch (err) {
      console.error('dismissCaregiver failed:', (err as Error).message);
      setInterestStatusOverrides((prev) => {
        const next = new Map(prev);
        next.delete(caregiverId);
        return next;
      });
      // Lokal zurück: Pflegekraft aus declined-Bereich wieder raus
      setDeclinedFromInterest((prev) => {
        const next = new Map(prev);
        next.delete(caregiverId);
        return next;
      });
      showToast('Konnte nicht ablehnen. Bitte erneut versuchen.');
      throw err;
    }
  };

  // Used by modal (calls after own animation). Modal doesn't await — it just
  // needs to know whether the gating check (patient reminder) passed.
  const inviteNurse = (idx: number, name: string): boolean => {
    if (!canInviteNurse(idx)) return false;
    confirmInviteNurse(idx, name).catch(() => { /* already toasted */ });
    return true;
  };

  const declineNurse = (idx: number) => {
    // Optimistic local override — UI flips immediately, customer doesn't wait
    // on the round-trip. Persist to Supabase so the rejection survives F5
    // + cross-device. RPC errors stay silent in the UI; on next mount the
    // server-side lead.declined_caregiver_ids reflects truth and the override
    // collapses naturally.
    const match = effectiveMatched[idx];
    const caregiverId = match?.caregiverId;
    if (caregiverId == null) return;
    setStatusOverrides((prev) => {
      const next = new Map(prev);
      next.set(caregiverId, 'declined');
      return next;
    });
    // Registry #145, Nachbesserung 2: eine abgelehnte Karte verliert ihre Vormerkung (auch nach „Rückgängig").
    if (vorgemerkt.includes(caregiverId)) vormerkungenSetzen(vorgemerkt.filter((id) => id !== caregiverId));
    if (lead?.token) {
      setDeclinedCaregiver(lead.token, caregiverId, true).catch(err => {
        console.error('setDeclinedCaregiver failed:', err);
      });
      // Bridge-Event: Kunde hat eine Pflegekraft abgelehnt (vor Bewerbung).
      // Wichtig für den Interest-Reminder-Flow — wenn die Pflegekraft schon
      // Interesse gezeigt hat (caregiver_interest_shown) und der Kunde sie
      // 30 Min später abgelehnt hat, soll keine "Bitte reagieren"-Mail mehr
      // rausgehen.
      reportLeadEvent(lead.token, 'caregiver_declined', {
        caregiver_id: caregiverId,
        caregiver_name: match?.nurse?.name ? displayName(match.nurse.name) : undefined,
      });
    }
  };

  // Reset a locally-declined match back to 'pending' so the caregiver
  // reappears in the matched-nurses list. Override to 'pending' masks the
  // server lead.declined_caregiver_ids until the RPC completes + lead
  // re-fetches; from then on the override is harmless (server agrees).
  const undoDeclinedMatch = (idx: number) => {
    const caregiverId = effectiveMatched[idx]?.caregiverId;
    if (caregiverId == null) return;
    setStatusOverrides((prev) => {
      const next = new Map(prev);
      next.set(caregiverId, 'pending');
      return next;
    });
    if (lead?.token) {
      setDeclinedCaregiver(lead.token, caregiverId, false).catch(err => {
        console.error('setDeclinedCaregiver(undo) failed:', err);
      });
    }
  };

  // ─── Debug overlay (?debug=1) ────────────────────────────────────────────
  // Renders fixed-bottom black panel with key state. Only active when URL
  // has `?debug=1` so production traffic doesn't see it. Designed for
  // iPhone-side diagnosis where remote DevTools isn't always available —
  // user opens with ?debug=1, screenshots panel, sends.
  //
  // Auth section reflects the dual mechanism added in Bug #13j: cookie
  // (cross-site, often dropped on iOS) AND X-Session-Token header
  // (sessionStorage-backed, bulletproof). The header path is what works
  // on iOS WebKit incognito; cookie is transparent fallback for desktop.
  const debugOn = typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('debug');
  const fmtErr = (e: Error | null) => e ? `${e.name}: ${e.message.slice(0, 80)}` : 'null';
  const fmtVal = (v: unknown) => v == null ? 'null' : typeof v === 'object' ? JSON.stringify(v).slice(0, 60) : String(v);

  // Read auth artifacts safely (guard SSR / private mode throws).
  let sessionTokenInStorage: string | null = null;
  try { sessionTokenInStorage = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('mamamia_session_token') : null; } catch { /* private mode */ }
  const cookieDoc = typeof document !== 'undefined' ? (document.cookie || '') : '';
  const sessionCookieVisible = cookieDoc.includes('session=');
  const hasAnyCookie = cookieDoc.length > 0;

  // Infer which auth method is actively carrying proxy calls. The
  // frontend prefers header when sessionStorage has a token (Bug #13j);
  // otherwise it falls back to credentials: include cookie path. We can
  // verify the cookie path is *probably* live by checking mmReady but
  // not seeing the token in storage — meaning cookie HttpOnly carried it.
  let authMethod: string;
  if (sessionTokenInStorage) {
    authMethod = 'X-Session-Token header (sessionStorage)';
  } else if (sessionCookieVisible) {
    authMethod = 'session cookie (visible — non-HttpOnly?)';
  } else if (mmReady && hasAnyCookie) {
    authMethod = 'session cookie (HttpOnly — JS-invisible)';
  } else if (mmReady) {
    authMethod = 'unknown — mmReady=true but no token visible (proxy calls likely failing)';
  } else {
    authMethod = 'none yet (mmSession not ready)';
  }

  const tokenPreview = (t: string | null) => t ? `${t.slice(0, 12)}…(${t.length} chars)` : '(absent)';

  const debugOverlay = debugOn ? (
    <div style={{position:'fixed',bottom:0,left:0,right:0,zIndex:9999,background:'rgba(0,0,0,0.92)',color:'#0f0',fontFamily:'ui-monospace,Menlo,monospace',fontSize:10,lineHeight:1.4,padding:'8px 10px',maxHeight:'45vh',overflowY:'auto',borderTop:'2px solid #0f0'}}>
      <div style={{color:'#ff0',fontWeight:'bold',marginBottom:4}}>🔧 DEBUG (?debug=1)</div>
      <div>UA: {typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 100) : '?'}</div>
      <div>online: {typeof navigator !== 'undefined' ? String(navigator.onLine) : '?'} · cookieEnabled: {typeof navigator !== 'undefined' ? String(navigator.cookieEnabled) : '?'}</div>
      <div>lead.token: {portalToken()?.slice(0, 12) ?? 'MISSING'}…</div>
      <hr style={{borderColor:'#0f04',margin:'4px 0'}}/>
      <div style={{color:'#ff0'}}>auth via: {authMethod}</div>
      <div>sessionStorage.mamamia_session_token: {tokenPreview(sessionTokenInStorage)}</div>
      <div>document.cookie has any: {String(hasAnyCookie)} · session= visible: {String(sessionCookieVisible)}</div>
      <div>cookie raw (truncated): {cookieDoc.slice(0, 120) || '(empty — iOS WebKit incognito normalny stan)'}</div>
      <hr style={{borderColor:'#0f04',margin:'4px 0'}}/>
      <div>lead: loading={String(leadLoading)} err={leadError ?? 'null'} loaded={lead ? 'yes id='+lead.id.slice(0,8) : 'null'}</div>
      <div>mmSession: ready={String(mmReady)} err={fmtErr(mmError)} session={fmtVal(session)}</div>
      <div>mmCustomer: loading={String(mmCustomerLoading)} err={fmtErr(mmCustomerError)} id={fmtVal(mmCustomer?.id)} status={fmtVal(mmCustomer?.status)}</div>
      <div>mmJobOffer: loading={String(mmJobOfferLoading)} err={fmtErr(mmJobOfferError)} id={fmtVal(mmJobOffer?.id)} status={fmtVal(mmJobOffer?.status)}</div>
      <div>mmApplications: loading={String(mmApplicationsLoading)} err={fmtErr(mmApplicationsError)} total={fmtVal(mmApplications?.total)} count={fmtVal(mmApplications?.data.length)}</div>
      <div>mmMatchings: loading={String(mmMatchingsLoading)} err={fmtErr(mmMatchingsError)} total={fmtVal(mmMatchings?.total)} count={fmtVal(mmMatchings?.data.length)}</div>
      <div>invitedCaregiverIds: loading={String(invitedLoading)} err={fmtErr(invitedError)} count={fmtVal(invitedCaregiverIds?.length)}</div>
      <hr style={{borderColor:'#0f04',margin:'4px 0'}}/>
      {/* Matching-Trichter — für die Diagnose „mehrere Karten verschwinden".
          Beim Ablehnen VORHER und NACHHER ablesen: ändert sich nur `sichtbar`
          um 1, ist alles normal. Kippt `ageFallback`, wandert der ganze
          Eimer ageRest rein oder raus. (Der Badge-Eimer ist seit Registry #166 weg.) */}
      <div style={{color:'#ff0'}}>Matching-Trichter (TARGET_VISIBLE=5)</div>
      <div>merged={funnel.merged} → sprachOk={funnel.langFiltered} → alter≤60={funnel.young} (+rest {funnel.ageRest}{funnel.ageFallback ? ' ANGEHÄNGT' : ' verworfen'}) → final={funnel.final}</div>
      <div>gehaltene Einladungen 24h={fmtVal(inviteRate?.used_24h)} → Slots={Math.max(0, 5 - (inviteRate?.used_24h ?? 0))} · abgelehnt lokal={statusOverrides.size}</div>
    </div>
  ) : null;

  // ─── Loading / Error states ──────────────────────────────────────────────────
  // ?preview=abgelaufen (Registry #214): die Ablauf-Seite ohne Token-Abfrage; „Neuen Link“ ruft nichts auf, schreibt nichts.
  if (PREVIEW_PARAM === 'abgelaufen') {
    return <ExpiredLinkScreen token="vorschau" message="" vorschau />;
  }

  if (leadLoading) {
    return (
      <>
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-2 border-[#8B7355] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-gray-400">Ihr Angebot wird geladen…</p>
        </div>
      </div>
      {debugOverlay}
      </>
    );
  }

  if (leadStoerung) {
    return (
      <>
        <VerbindungsFehler
          titel="Kurze technische Störung"
          text="Ihr Link ist in Ordnung. Bei uns gibt es gerade eine technische Störung. Bitte versuchen Sie es in ein paar Minuten noch einmal."
        />
        {debugOverlay}
      </>
    );
  }

  if (leadError) {
    return (
      <>
        <ExpiredLinkScreen token={tokenFromUrl} message={leadError} />
        {debugOverlay}
      </>
    );
  }

  // Expired/invalid magic-link token: the lead row still loads
  // (fetchLeadByToken ignores token_expires_at) but onboard returns 401, so
  // leadError above is null and we'd otherwise fall through to the generic
  // "Verbindung fehlgeschlagen" screen — a dead end (retry never refreshes the
  // token). Route to the self-service ExpiredLinkScreen ("Neuen Link
  // anfordern") so the customer can request a fresh link themselves.
  if (lead && (mmExpired || saveTokenExpired) && !IS_PREVIEW_ANY) {
    return (
      <>
        <ExpiredLinkScreen token={tokenFromUrl} message={mmError?.message ?? 'Link nicht mehr gültig'} />
        {debugOverlay}
      </>
    );
  }

  // Mamamia session failure — surface it rather than silently falling back.
  if (lead && mmError && !IS_PREVIEW_ANY) {
    return (
      <>
      <VerbindungsFehler
        titel="Verbindung fehlgeschlagen"
        text={mmError.message || 'Bitte versuchen Sie es in wenigen Augenblicken erneut.'}
      />
      {debugOverlay}
      </>
    );
  }

  // Lead loaded but Mamamia session still bootstrapping.
  if (lead && !mmReady && !IS_PREVIEW_ANY) {
    // Einheitliche formale Anrede (Herr/Frau Nachname), sonst neutral — siehe
    // customerSalutation. Kein bloßer Vorname/Nachname mehr.
    const salutation = customerSalutation(lead);
    return (
      <>
      <div className="min-h-screen flex flex-col items-center justify-center relative overflow-hidden px-8"
           style={{background: 'linear-gradient(135deg, #6B5444 0%, #8B7355 55%, #A18973 100%)'}}>

        {/* Decorative blobs */}
        <div className="absolute -top-24 -right-24 w-80 h-80 rounded-full pointer-events-none" style={{background:'rgba(255,255,255,0.07)'}} />
        <div className="absolute -bottom-20 -left-20 w-64 h-64 rounded-full pointer-events-none" style={{background:'rgba(255,255,255,0.07)'}} />
        <div className="absolute top-1/3 -left-12 w-32 h-32 rounded-full pointer-events-none" style={{background:'rgba(255,255,255,0.04)'}} />

        {/* Wordmark */}
        <p className="absolute top-10 text-white/50 text-xs font-semibold tracking-[0.25em] uppercase">Primundus</p>

        {/* Animated card stack */}
        <div className="relative mb-10" style={{animation:'float 3.5s ease-in-out infinite'}}>
          {/* Back card */}
          <div className="absolute w-56 h-[76px] rounded-2xl"
               style={{background:'rgba(255,255,255,0.12)', transform:'rotate(-7deg) translateY(14px) translateX(-10px)'}} />
          {/* Mid card */}
          <div className="absolute w-56 h-[76px] rounded-2xl"
               style={{background:'rgba(255,255,255,0.20)', transform:'rotate(-3.5deg) translateY(7px) translateX(-5px)'}} />
          {/* Front card */}
          <div className="relative w-56 h-[76px] bg-white rounded-2xl shadow-2xl flex items-center gap-3 px-4">
            <div className="w-11 h-11 rounded-xl flex-shrink-0 flex items-center justify-center text-white font-bold text-base"
                 style={{background:'linear-gradient(135deg,#8B7355,#A18973)'}}>A</div>
            <div className="flex-1 min-w-0">
              <div className="h-2.5 rounded-full mb-2" style={{background:'#F5F5F6', width:'72%', animation:'shimmer 1.8s ease-in-out infinite'}} />
              <div className="h-2 rounded-full mb-2.5" style={{background:'#F5F5F6', width:'52%'}} />
              <div className="flex gap-1">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="w-4 h-1.5 rounded-full" style={{background: i < 4 ? '#C4B49A' : '#F5F5F6'}} />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Headline */}
        <div className="text-center mb-8">
          <h2 className="text-[1.7rem] font-bold text-white leading-tight mb-3">
            {salutation ? `${salutation}, wir` : 'Wir'} bereiten<br/>Ihre Pflegekräfte vor
          </h2>
          <p className="text-sm leading-relaxed" style={{color:'rgba(255,255,255,0.72)'}}>
            Gleich sehen Sie Ihr persönliches Angebot<br/>und passende Betreuungspersonen.
          </p>
        </div>

        {/* Bouncing dots */}
        <div className="flex gap-2.5">
          {[0, 160, 320].map(d => (
            <div key={d} className="w-2.5 h-2.5 rounded-full animate-bounce"
                 style={{background:'rgba(255,255,255,0.75)', animationDelay:`${d}ms`}} />
          ))}
        </div>

        <style>{`
          @keyframes float {
            0%, 100% { transform: translateY(0px) rotate(0deg); }
            50% { transform: translateY(-10px) rotate(0.5deg); }
          }
          @keyframes shimmer {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.4; }
          }
        `}</style>
      </div>
      {debugOverlay}
      </>
    );
  }

  // ── Angebots-Sektion als Konstante ────────────────────────────────────
  // Seit 13.08. wandert das Angebot im GESPEICHERTEN Zustand nach unten
  // (Martin: „das Angebot kann eher nach unten rutschen — wir sehen nur
  // Bewerbungen, und wenn nicht da, dann Pflegekräfte"). Dieselbe Sektion
  // an zwei möglichen Stellen — deshalb einmal gebaut und unten je nach
  // Zustand eingehängt, statt 300 Zeilen zu duplizieren.
  // Die vier Punkte der Startseite (Martin 26.09.: „die müssen doch überall gleich sein"):
  // dieselbe Liste wie in der Preiskarte und unter „Angebot prüfen" (AppCard), seit Registry #228 mit
  // der Bestpreisgarantie zuerst; sie öffnet das Pop-up.
  const punktKlasse = 'flex items-center gap-1.5 text-[14px] min-[375px]:text-[14.5px] min-[390px]:gap-2 min-[390px]:text-[15px] leading-snug text-pm-ink';
  const vierPunkte = (listenKlasse: string) => (
    <ul className={listenKlasse}>
      <li className={punktKlasse}>
        <Check className="h-[17px] w-[17px] flex-shrink-0 text-pm-coral" strokeWidth={2.5} aria-hidden="true" />
        <span>
          Bestpreisgarantie{' '}
          <button type="button" onClick={() => setBestpreisOffen(true)} className="inline-flex min-h-[44px] -my-3 items-center font-semibold text-pm-green-deep underline underline-offset-[3px]">
            Mehr Infos
          </button>
        </span>
      </li>
      {PORTAL_PUNKTE.map((punkt) => (
        <li key={punkt} className={punktKlasse}>
          <Check className="h-[17px] w-[17px] flex-shrink-0 text-pm-coral" strokeWidth={2.5} aria-hidden="true" />
          <PunktText text={punkt} />
        </li>
      ))}
    </ul>
  );

  // Kompakt-Einstieg (Runde 15, Designdurchgang): dieselben vier Punkte, aber ruhig gesetzt — feiner
  // Haken im Marken-Grün statt Koralle (Koralle bleibt dem Hauptknopf), 16 px, 12 px Abstand; ein
  // umbrechender Punkt hängt sauber unter seinem Text. „Mehr Infos" als leiser Textlink wie überall im
  // Einstieg (Stil des Link-Knopfs).
  const LINK_RUHIG = 'font-semibold text-pm-taupe-ink underline underline-offset-4 decoration-pm-taupe/40 hover:decoration-pm-taupe-ink';
  const punktKlasseRuhig = 'flex items-start gap-3 text-[16px] leading-[1.45] text-pm-ink';
  const hakenRuhig = <Check className="mt-[3px] h-[18px] w-[18px] flex-none text-pm-green" strokeWidth={2} aria-hidden="true" />;
  const vierPunkteRuhig = (
    <ul className="mt-5 flex flex-col gap-3 border-t border-pm-line pt-5">
      <li className={punktKlasseRuhig}>
        {hakenRuhig}
        <span>
          Bestpreisgarantie{' '}
          <button type="button" onClick={() => setBestpreisOffen(true)} className={`inline-flex min-h-[44px] -my-3 items-center ${LINK_RUHIG}`}>
            Mehr Infos
          </button>
        </span>
      </li>
      {PORTAL_PUNKTE.map((punkt) => (
        <li key={punkt} className={punktKlasseRuhig}>
          {hakenRuhig}
          <PunktText text={punkt} />
        </li>
      ))}
    </ul>
  );

      // Fassung 33: das Formular der Pflegesituation an EINER Stelle gebaut. Vor dem Absenden steht es wie bisher im Hinweis
      // bzw. unter „Pflegesituation", nach dem Absenden (Look „angebot") in der Karte „Angebot und Pflegesituation".
      // `stand75b8df8` (Rückbau Registry #122): Formularschluss und Wortlaut wie im Stand 75b8df8 — nur vor dem ersten Speichern.
      // `schlicht` (Registry #147, Minimal-Einstieg): Karte, Kopf und Knopfleiste im Stil der Karten darüber.
      const patientFormular = (eingebettet: boolean, stand75b8df8 = false, schlicht = false) => (
        <AngebotCard
          eingebettet={eingebettet}
          stand75b8df8={stand75b8df8}
          schlicht={schlicht}
          kopf={schlicht ? formularKopf(portalFassung === 'neu') : undefined}
          onMesspunkt={messen}
          lead={lead}
          mmCustomer={mmCustomer}
          onPatientSaved={(saved) => {
            // Angaben ändern nach dem Absenden (Martin 25.09.: „sobald man
            // irgendwas anklickt, lädt die ganze Seite neu"): Jede Eingabe
            // meldete „nicht gespeichert", der Server-Abgleich unten
            // (mmCustomer.status ≠ draft) setzte sofort zurück — die Seite
            // kippte bei jedem Tipp in den Ausgangszustand und wieder zurück.
            // Führt mamamia den Kunden als aktiv, bleibt die Seite „gespeichert".
            if (!saved && schonAbgesendet) return;
            if (saved && !patientSaved) {
              // Hauptweg zuerst (Martin 24.09.): Bewerbungen, Einladen ist die Zugabe.
              // Geschützt (Registry #145, Nachbesserung 2): der Hinweis des automatischen Einladens wartet dahinter.
              showToast('✓ Vielen Dank! Passende Pflegekräfte können sich jetzt bei Ihnen bewerben.', DANK_DAUER_MS, { geschuetzt: true });
              // Frisch gespeichert → Abschnitt klappt zu (Referenz-Zustand).
              // Ohne den Reset würde ein früher gesetzter manual-Wert den
              // Bogen offen halten, obwohl die Aufgabe erledigt ist.
              setPatientExpandedManual(null);
            }
            setPatientSaved(saved);
          }}
          triggerOpenPatient={triggerOpenPatient}
          onTriggerHandled={() => setTriggerOpenPatient(false)}
          // Im Kompakt-Einstieg meldet der Kasten selbst, ob er im Bild ist (er umschließt das Formular).
          onImBlick={eingebettet ? undefined : setFormularImBlick}
          schonAbgesendet={schonAbgesendet}
          onAbgesendet={(nurAenderung) => {
            setAbgesendetInSitzung(true);
            // Registry #145, nur Vorschau (dort speichert der Bogen ohne mamamia, onSaveToMamamia läuft nicht): das
            // Einladen der Vorgemerkten nach dem ersten Speichern zeigen.
            if (IS_PREVIEW_ANY && !nurAenderung && modusPflegekraefteZuerst) { einladenListe.current = vorgemerktEinladbar; setEinladenNachSpeichern(true); }
            // Angaben geändert (nicht die erste Anfrage): bestätigen und zuklappen.
            if (!nurAenderung) return;
            showToast('✓ Ihre Angaben sind gespeichert.', 5000);
            setPatientExpandedManual(null);
          }}
          gewaehlterStart={formularStart}
          mamamiaEnabled={mmReady}
          onSaveToMamamia={async (form) => {
            const existingPatientIds = mmCustomer?.patients?.map(p => p.id) ?? [];

            // ── Save flow ──────────────────────────────────────────────────
            //
            // One write to land the full patient profile, then a separate
            // narrow write to overlay the AI-generated job_description.
            //
            // Why narrow overlay (proxy action `updateJobDescription`)
            // instead of re-sending the whole patch with AI text spread:
            //   - re-sending the full patch a second time bounces every
            //     association through Mamamia's resolver again — the
            //     resolver takes ~10-15 s to fully validate, during which
            //     panel-side StoreRequest (invite) returns Unauthorized.
            //   - a thin `{ job_description }` payload would trip Mamamia's
            //     "omitted associations = wipe" rule AND the proxy's
            //     defensive `patches=[]` workaround → wipes patients.
            //   - the dedicated proxy action re-fetches current patient
            //     and equipment ids and re-passes them as bare-id stubs,
            //     which Mamamia merges into the existing rows. Nothing
            //     else is touched, no wipe, no 10s lag.
            //
            // Sonnet (generateJobDescription) is fire-and-forget after the
            // gating write so the invite gate opens in ~1 s instead of
            // ~5 s. Mechanical job_description from the mapper is already
            // persisted by the gating write — if AI fails or never lands,
            // the customer profile still has a usable summary.

            // ── Einsatzort-Wall (Registry #65) ───────────────────────────
            // Ohne `location_id` NICHT speichern. Mamamia stempelt bei einem
            // unauflösbaren `location_custom_text` einen Platzhalter (prod:
            // id 16480 für JEDE solche PLZ), kippt den Kunden auf
            // `status='active'` und das Portal zeigt „Vollständig" für ein
            // Profil, das nirgends steht — schlimmer als gar kein Speichern.
            // Der Lookup steht als ERSTES im Handler, also hinterlässt ein
            // Wurf hier nichts: kein Mamamia-Write, kein Snapshot in
            // leads.patient_form, keine Mails. Die Arbeit des Kunden bleibt
            // im localStorage-Entwurf.
            let locationId: number | undefined;
            let lookupDown = false;
            const plz = form.plz?.trim() ?? '';
            const ortEingabe = form.ort?.trim() ?? '';
            if (/^\d{5}$/.test(plz)) {
              try {
                const r = await callMamamia<{
                  LocationsWithPagination: {
                    data: Array<{ id: number; location: string; zip_code: string; country_code: string }>;
                  };
                  // limit 50, nicht 10: eine PLZ kann viele Ortsteile haben
                  // ('04916' → 6 Zeilen), und die Wahl des Kunden muss auf die
                  // Seite passen.
                }>('searchLocations', { search: plz, limit: 50, page: 1 });
                const de = r.LocationsWithPagination.data
                  .filter(l => l.country_code === 'DE' && l.zip_code === plz);
                // Exakte PLZ, nicht „erster Treffer": `search` matcht PRÄFIXE —
                // '503' liefert 50321 Brühl (Sonde 11.09.2026). Unter den
                // Ortsteilen derselben PLZ zuerst den, den der Kunde gewählt hat.
                locationId = (de.find(l => l.location === ortEingabe) ?? de[0])?.id;
              } catch (e) {
                const raw = e instanceof Error ? e.message : String(e ?? '');
                // Abgelaufene Sitzung ist KEIN Suchausfall. Diese Meldung ist die
                // einzige Erkennung eines abgelaufenen Tokens mitten in der
                // Sitzung; sie sitzt sonst im catch der Mutation weiter unten,
                // den ein Wurf von HIER nicht erreicht (der try umschliesst nur
                // die Mutation). Also hier melden und erst dann werfen.
                if (/401|unauthorized|unauthenticated|token/i.test(raw)) {
                  showToast('Ihr Zugangslink ist abgelaufen. Sie können sich gleich einen neuen Link zusenden lassen.');
                  setSaveTokenExpired(true);
                  throw e;
                }
                lookupDown = true;
              }
            }
            if (locationId == null) {
              reportLeadEvent(
                lead?.token,
                'patient_form_location_unresolved',
                { plz, ort: ortEingabe, ...(lookupDown ? { lookup_down: '1' } : {}) },
                // Proxy-Ausfall: Zeile ja, Team-Mail nein — sonst schickt eine
                // 20-Minuten-Störung eine Mail pro Speichern pro Kunde.
                !lookupDown,
              );
              throw new Error(lookupDown ? 'EINSATZORT_LOOKUP' : 'EINSATZORT:' + plz);
            }

            const patch = mapPatientFormToUpdateCustomerInput(form, {
              existingPatientIds,
              locationId,
              // Registry #131: Nach einer Annahme stehen Name/Anrede/Telefon der
              // betreuten Person aus dem Vertragsformular in Mamamia — der Bogen
              // überschreibt sie nicht mehr mit der Kontaktperson aus dem Lead.
              vertragAusAnnahme: fruehereBuchung(mmCustomer?.job_offers, null),
              // Kontaktperson (Osoba Kontaktowa) aus dem Lead → customer_contract
              // (salutation/first_name/last_name), damit das Mamamia-Panel die
              // Kontaktdaten zeigt statt nur Customer.first_name top-level.
              //
              // Vermittler-Lead (Registry #67): die Kontaktspalten tragen dort
              // den Ansprechpartner der Agentur — er gehoert NICHT unter die
              // Adresse des Patienten. Das MM-Team fuellt diesen Bogen ueber den
              // gespiegelten Token aus (gotcha #10), also ist das hier der
              // einzige Weg, auf dem das Formular bei solchen Leads ueberhaupt
              // laeuft; ohne die Fallunterscheidung wuerde es den Server-Fix
              // wieder ueberschreiben.
              ...(lead?.vermittler
                ? {
                    vermittler: true,
                    contact: {
                      anrede: lead?.patient_anrede ?? null,
                      vorname: lead?.patient_vorname ?? null,
                      nachname: lead?.patient_nachname ?? null,
                    },
                  }
                : {
                    contact: {
                      anrede: lead?.anrede_text ?? lead?.anrede ?? null,
                      vorname: lead?.vorname ?? null,
                      nachname: lead?.nachname ?? null,
                    },
                  }),
            });

            // ── Gating write: full mechanical patch. Awaited so the caller
            // (AngebotCard) keeps patientSaved=false until Mamamia has the
            // complete profile — invite gate opens only on success.
            // portal_form_snapshot: der ROHE Patientenbogen — der Proxy friert ihn
            // nach erfolgreichem Write an leads.patient_form ein (SA-Portal zeigt
            // ihn im Anfrage-Block); Mamamia erreicht das Feld nie (Allowlist).
            try {
              await updateCustomerMutation.mutate({
                ...(patch as Record<string, unknown>),
                portal_form_snapshot: form,
              });
              setAbgesendetesFormular(form);
            } catch (err) {
              const raw = err instanceof Error ? err.message : String(err ?? '');
              // Token während des Ausfüllens abgelaufen → ehrlich sagen und in
              // den Selbst-Service (neuen Link anfordern) leiten statt eines
              // ratlosen „fehlgeschlagen".
              if (/401|unauthorized|unauthenticated|token/i.test(raw)) {
                showToast('Ihr Zugangslink ist abgelaufen. Sie können sich gleich einen neuen Link zusenden lassen.');
                setSaveTokenExpired(true);
              } else {
                // Sprechende Meldung statt Ratespiel — häufige mamamia-Ablehnungen übersetzt.
                const friendly = /location/i.test(raw)
                  ? 'Die Postleitzahl konnte nicht zugeordnet werden — bitte PLZ und Ort prüfen.'
                  : /too long|exceeds|max/i.test(raw)
                    ? 'Eine Angabe ist zu lang (z. B. Diagnosen) — bitte etwas kürzen und erneut speichern.'
                    : `Speichern fehlgeschlagen: ${raw.slice(0, 140)}`;
                showToast(friendly);
              }
              // Fürs Team sichtbar machen, WORAN Kunden scheitern (Dashboard/Report).
              reportLeadEvent(lead?.token, 'patient_form_save_failed', { error: raw.slice(0, 200) });
              throw err;
            }

            // Report back to the kostenrechner lead — patient data complete
            // unlocks invites/applications, so the Nachfass switches to the
            // "last step: invite" variant. Fire-and-forget.
            //
            // Pass phone so the kostenrechner endpoint can refresh
            // leads.telefon (kept in sync with Mamamia Customer.phone after
            // a step-4 edit). Dedupe key includes phone, so a follow-up
            // save with an edited number re-fires.
            const phoneForLead = form.phone?.trim();
            const startDateForLead = form.startDate?.trim();
            // Vorname/Nachname für den Bridge-Sync nach leads.vorname/nachname.
            // Identischer Split wie im Mapper (splitCustomerName) → Mamamia
            // Customer.first_name/last_name und die leads-Spalten bleiben
            // konsistent. Der Mapper hat den Namen bereits in den updateCustomer-
            // Patch gelegt; hier nur für die Bridge-Metadaten wiederverwendet.
            const { vorname: vornameForLead, nachname: nachnameForLead } = splitCustomerName(form.name);
            const leadEventMeta: Record<string, string> = {};
            if (phoneForLead) leadEventMeta.phone = phoneForLead;
            if (startDateForLead) leadEventMeta.startDate = startDateForLead;
            if (vornameForLead) leadEventMeta.vorname = vornameForLead;
            if (nachnameForLead) leadEventMeta.nachname = nachnameForLead;
            reportLeadEvent(
              lead?.token,
              'patient_data_saved',
              Object.keys(leadEventMeta).length > 0 ? leadEventMeta : undefined,
            );
            // Registry #145: erstes Speichern ok → die vorgemerkten Pflegekräfte einladen, sobald die Seite umschaltet.
            if (vorSpeichern && modusPflegekraefteZuerst) { einladenListe.current = vorgemerktEinladbar; setEinladenNachSpeichern(true); }
            // Patient form save flippa customer na active + dorzuca pełne
            // patient/wish dane. Mamamia matching engine re-scoreuje całą
            // listę z nowymi inputami — początkowo zwrócone caregivers
            // (na bazie minimal onboard payload) mogą już nie pasować lub
            // mogą się pojawić nowi. Refetch listę żeby user widział
            // aktualny scoring, nie stale wynik z czasu onboardu.
            refetchMatchings();

            // ── JobOffer.arrival_at sync (fire-and-forget).
            // Form Step 5 collects "Voraussichtliches Startdatum" — push it
            // to Mamamia's JobOffer.arrival_at via UpdateJobOfferDates.
            // Onboard set arrival_at as a fuzzy offset from care_start_timing
            // (e.g. "sofort" → +7d); the customer's explicit pick wins.
            //
            // Only fire when the user's pick actually differs from what
            // Mamamia currently holds — avoid no-op writes that would log
            // noise + reload the JobOffer.
            const pickedStartDate = form.startDate?.trim();
            // mamamia liefert „2026-10-15 00:00:00", das Formular „2026-10-15":
            // nur den Tag vergleichen, sonst schreibt jedes Speichern neu.
            const currentArrival = kalenderTag(mmJobOffer?.arrival_at);
            if (pickedStartDate && pickedStartDate !== currentArrival) {
              void (async () => {
                try {
                  await updateJobOfferDatesMutation.mutate({ arrival_at: pickedStartDate });
                  refetchJobOffer();
                } catch (err) {
                  // Best-effort. Customer profile is saved; only the
                  // arrival_at didn't update. Surface a soft toast so the
                  // user knows to retry the form Save if the date was
                  // critical, but don't block the flow.
                  console.warn('updateJobOfferDates failed:', err);
                  showToast('Startdatum konnte nicht aktualisiert werden. Ihre Angaben wurden gespeichert.');
                }
              })();
            }

            // ── AI overlay (fire-and-forget). Only writes job_description.
            // Sonnet polishes the mechanical summary into a 2-3 sentence
            // German text. The proxy's `updateJobDescription` action
            // preserves patients + equipments by re-fetching their ids,
            // so nothing else in the customer state is touched.
            void (async () => {
              try {
                const aiResult = await callMamamia<{ description: string | null }>(
                  'generateJobDescription',
                  {
                    anzahl: form.anzahl,
                    geschlecht: form.geschlecht, geburtsjahr: form.geburtsjahr,
                    pflegegrad: form.pflegegrad, mobilitaet: form.mobilitaet,
                    heben: form.heben, demenz: form.demenz,
                    inkontinenz: form.inkontinenz, nacht: form.nacht,
                    diagnosen: form.diagnosen,
                    p2_geschlecht: form.p2_geschlecht, p2_geburtsjahr: form.p2_geburtsjahr,
                    p2_pflegegrad: form.p2_pflegegrad, p2_mobilitaet: form.p2_mobilitaet,
                    p2_demenz: form.p2_demenz,
                    ort: form.ort, wohnungstyp: form.wohnungstyp,
                    urbanisierung: form.urbanisierung, familieNahe: form.familieNahe,
                    haushalt: form.haushalt, pflegedienst: form.pflegedienst,
                    aufgaben: form.aufgaben, sonstigeWuensche: form.sonstigeWuensche,
                  },
                );
                if (aiResult.description) {
                  await updateJobDescriptionMutation.mutate({ text: aiResult.description });
                }
              } catch (err) {
                // AI overlay is best-effort. Mechanical job_description
                // from the mapper is already persisted by the gating write.
                console.warn('AI job_description overlay failed (mechanical retained):', err);
              }
            })();
          }}
        />
      );

      const angebotSection = (() => {
        // Seit 11.08. steuert dieser Toggle NUR noch die Konditionen und den
        // Mustervertrag — der Preis steht immer. Default zu: Der Kunde soll
        // nach dem Preis direkt bei den Pflegekräften landen, nicht erst an
        // vier Vertrauens-Zeilen vorbei. Wer sie sucht, findet sie über den
        // Chevron („Details").
        // Abschnitt offen beim Erstbesuch und solange die Patientendaten
        // fehlen; sobald eine Bewerbung da ist, hat die Vorrang. Manueller
        // Toggle gewinnt. (Wieder die Regel von vor dem 11.08.-Umbau —
        // Martin: „muss einklappbar sein für spätere Zustände".)
        // Nach dem Absenden eingeklappt, mit dem Preis in der Zeile (Martin 25.09.:
        // dann zählen Bewerbungen, das Angebot ist Nachschlagewerk).
        // Kompakt-Einstieg: kein Einklappen der ganzen Karte, nur „Alle Kosten im Überblick".
        // Fassung 31: nach dem Absenden im Look „angebot" dieselbe Karte wie vorher (Kopfleiste, Leistung, Preis, vier Punkte),
        // zugeklappt mit dem Preis in der Zeile („Angebot ansehen ›"). `k` = Darstellung wie vor dem Absenden.
        const neu = nachAbsendenNeu;
        const k = kompakt || neu;
        // Fassung 32/33: nach dem Absenden zu Beginn zugeklappt (eine Zeile im Bereich „Angebot und Pflegesituation").
        const offerExpanded =
          kompakt || (neu ? (offerExpandedManual ?? false) : (offerExpandedManual ?? (!hasPending && !patientSaved)));
        // Schrift im Kompakt-Einstieg: Fließtext 16 px, kleine Schrift 14 px (sonst wie bisher).
        const grund = k ? 'text-[16px]' : 'text-[15px]';
        const klein = k ? 'text-[14px]' : 'text-[13px]';
        const brutto = lead?.kalkulation?.bruttopreis ?? 3050;
        const tagessatz = Math.round(brutto / 30);
        // Heimvergleich EINMAL berechnet (Karte + Aufklapper): Eigenanteil aus dem
        // ANGEZEIGTEN Brutto minus Posten mit `in_kalkulation` (wie `zuschüsse.gesamt`
        // serverseitig). Nur zeigen, wenn wir wirklich günstiger sind.
        const zuschussPosten = (lead?.kalkulation?.['zuschüsse']?.items ?? [])
          .filter(z => z.in_kalkulation && z.betrag_monatlich > 0);
        const eigenanteil = zuschussPosten.length > 0
          ? Math.max(0, brutto - zuschussPosten.reduce((a, z) => a + z.betrag_monatlich, 0))
          : null;
        const heimErsparnis = eigenanteil !== null ? HEIM_EIGENANTEIL - eigenanteil : 0;
        // Absätze, die im Kompakt-Einstieg nicht am Preis stehen: „Kosten erst …" und der
        // Heimvergleich in der Aufstellung hinter „Alle Kosten im Überblick ›", der Testsieger unten in
        // der Karte (KompaktVertrauen; sonst alle drei unverändert an ihrer Stelle).
        // Kein fünfter Haken (Martin, 09.09.): „Kosten erst, wenn die
        // Pflegekraft da ist" ist eine Erklärung, kein Punkt der Liste.
        const kostenErst = (
          <p className={`mt-3 ${k ? 'text-[14px]' : 'text-[14.5px]'} leading-[1.5] text-pm-muted`}>
            Kosten erst, wenn die Pflegekraft da ist.
          </p>
        );
        // Pflegeheim-Vergleich am Preis (Martin, 07.09.) — ein Satz,
        // Herkunft der Zahl direkt darunter.
        const heimVergleich = eigenanteil !== null && heimErsparnis > 0 && (
          <div className="mt-3 pt-3 border-t border-pm-line-soft">
            <p className={`${k ? 'text-[16px]' : 'text-[14.5px]'} leading-[1.5] text-pm-ink`}>
              Zuhause statt Pflegeheim: rund <b className="text-pm-green-deep">{formatEuro(heimErsparnis)} weniger</b> im Monat.
            </p>
            <p className={`mt-1 ${klein} leading-snug text-pm-muted`}>
              Heim-Eigenanteil im 1. Jahr {formatEuro(HEIM_EIGENANTEIL)}, zuhause mit Primundus nach Zuschüssen etwa {formatEuro(eigenanteil)}. Quelle: {HEIM_QUELLE}.
            </p>
          </div>
        );
        // Beweis-Zeile am Preis (Martin, 13.08.): Welt-Siegel + EIN
        // Satz — Wortlaut von Martin.
        const testsieger = (
          <div className="mt-3 pt-3 border-t border-pm-line-soft flex items-center gap-3">
            <img src="/badge-testsieger.webp" alt="Testsieger Die Welt" className="h-11 w-auto flex-shrink-0 object-contain" />
            <p className="text-[13.5px] leading-snug text-pm-muted">
              <b className="text-[15px] text-pm-ink">6× Testsieger DIE&nbsp;WELT</b><br/>20&nbsp;Jahre Erfahrung · 60.000+ Einsätze
            </p>
          </div>
        );
        // Runde 17 (`?look=angebot`): die Karte als Angebot — Kopf mit Datum und Grundlage, Zeilen statt „Inklusive …".
        const angebotLook = k && KOMPAKT_LOOK === 'angebot';
        const angebotInhalt = (
          <>
                {/* NUR unser Angebot (Martin, 11.08.). Pflegegeld,
                    Steuerersparnis und der daraus gebildete Eigenanteil stehen
                    nicht am Preis — das sind fremde Leistungen mit eigenen
                    Voraussetzungen. */}
                  {k ? (
                    <>
                      {angebotLook && (
                        // Runde 30: EIN Angebot — Kopfleiste mit Datum, Leistung mit Grundlage, was der Kunde bekommt,
                        // dann (Haarlinie) der Preis, am Ende der Karte die vier festen Punkte und das Siegel.
                        <>
                          {!neu && <AngebotKopfleiste datum={angebotDatum(lead?.created_at)} />}
                          <AngebotLeistung fuer={angebotFuer((lead?.kalkulation as Record<string, unknown> | null | undefined)?.formularDaten as Record<string, unknown> | undefined)} />
                          {/* Runde 32 (Martin zu Fassung 26: „nach Rund-um-Betreuung zu Hause muss schon der Preis kommen und
                              nicht, wie es funktioniert"): kein Beschreibungstext mehr in der Karte, der steht in den Fragen. */}
                        </>
                      )}
                      <p className={`${angebotLook ? 'mt-4 ' : ''}flex items-baseline gap-2 whitespace-nowrap`}>
                        <span className={`text-[44px] ${angebotLook ? 'font-extrabold tracking-[-0.04em]' : 'font-bold tracking-[-0.03em]'} leading-none tabular-nums text-pm-ink`}>{formatEuro(brutto)}</span>
                        <span className="text-[16px] text-pm-muted">im Monat</span>
                      </p>
                      {angebotLook ? (
                        // Runde 18: „Alles im Preis" steht oben bei den Vorteilen; am Preis nur, was dazukommt.
                        <p className="mt-3 text-[15px] leading-[1.5] text-pm-muted">
                          {/* Feiertage am Preis, damit „Alles im Preis" oben ehrlich bleibt (Vertrag § 4 Nr. 8: neun Feiertage). */}
                          {/* Runde 25: „alles drin" (Martins Wort) als Satz am Preis. */}
                          Lohn, Steuern, Gebühren: alles drin. Dazu kommen Kost und Logis,{' '}
                          <span className="whitespace-nowrap">125 € Reisekosten</span> pro Fahrt und{' '}
                          <span className="whitespace-nowrap">Feiertagszuschläge.</span>
                        </p>
                      ) : (
                      <p className="mt-3 text-[14px] leading-[1.5] text-pm-muted">
                        {/* Wortlaut der Geschäftsführung (Runde 14). Betrag und Wort zusammen,
                            „pro Fahrt." nie allein in der letzten Zeile. */}
                        Inklusive Lohn, Steuern, Sozialabgaben und Gebühren. Dazu kommen Kost und Logis und{' '}
                        <span className="whitespace-nowrap">125 € Reisekosten</span>{' '}
                        <span className="whitespace-nowrap">pro Fahrt.</span>
                      </p>
                      )}
                      {/* Runde 14: statt der Eigenanteil-Zeilen EIN leiser Textlink, kein Kasten. Er öffnet
                          die Aufstellung unten in der Karte (mit „Was bleibt für Sie übrig" und dem
                          Eigenanteil) und springt an ihren Anfang — einziger Weg dorthin. */}
                      <p className="mt-3 text-[15px] leading-[1.4]">
                        <button
                          type="button"
                          onClick={zuAllenKosten}
                          className={`inline-flex min-h-[44px] -my-3 items-center ${angebotLook ? 'font-semibold text-pm-taupe-ink hover:text-pm-ink' : LINK_RUHIG}`}
                        >
                          {/* Runde 17: ohne „Alle" — die Aufstellung nennt den Feiertagszuschlag nicht. */}
                          {angebotLook ? 'Kosten im Überblick ›' : 'Alle Kosten im Überblick ›'}
                        </button>
                      </p>
                    </>
                  ) : (
                  <>
                  <p className="mt-1 text-[46px] font-extrabold leading-none tracking-[-0.04em] tabular-nums text-pm-ink">{formatEuro(brutto)}</p>
                  <p className="text-[14.5px] mt-2 leading-[1.5] text-pm-muted">
                    Monatlich inkl. Steuern, Gebühren und Sozialabgaben. Zzgl. Kost und Logis sowie Reisekosten (125 € pro Fahrt).
                  </p>
                  </>
                  )}
                  {/* Kompakt-Einstieg: Haarlinie, die vier Punkte der Startseite (Runde 15: feiner grüner Haken,
                      16 px), Haarlinie, Testsieger-Siegel mit Testsieger/Erfahrung und darunter die Sterne. */}
                  {/* Runde 25: im Look „angebot" die Konditionen (kündbar, Bestpreisgarantie) als Teil des Angebots. */}
                  {/* Runde 29: die Konditionen stehen jetzt unter „Ihre Sicherheit". */}
                  {k ? (angebotLook ? null : vierPunkteRuhig) : vierPunkte('mt-4 flex flex-col gap-2.5')}
                  {/* Runde 19: Im Look „angebot" stehen Siegel und Sterne oben unter dem Titel. */}
                  {kompakt && !angebotLook && <KompaktVertrauen sterne={sterne} />}
                  {!k && kostenErst}
                  {!k && heimVergleich}
                  {!k && testsieger}

                  {/* Der Toggle sitzt IM Kasten (Martin, 11.08.) — er gehört
                      zum Angebot, nicht daneben. Kompakt-Einstieg: keine eigene Zeile „Alle Kosten
                      im Überblick" — der Textlink unter der kleinen Schrift öffnet die Aufstellung,
                      die Zeile erscheint nur offen als „Weniger anzeigen". */}
                  {(!k || (costsExpanded && !neu)) && (
                  <button
                    type="button"
                    onClick={() => setCostsExpanded(!costsExpanded)}
                    aria-expanded={costsExpanded}
                    className={`w-full flex items-center justify-between gap-2 border-t pt-2 ${k ? 'mt-5 border-pm-line min-h-[48px] text-[16px]' : 'border-pm-line-soft mt-3 min-h-[48px] text-[15px]'} font-semibold text-pm-taupe-ink`}
                  >
                    {costsExpanded ? 'Weniger anzeigen' : 'Alle Kosten im Überblick'}
                    <ChevronDown className={`w-5 h-5 text-pm-taupe transition-transform duration-200 ${costsExpanded ? 'rotate-180' : ''}`} />
                  </button>
                  )}

                {costsExpanded && (<>

                {/* Kalkulation über 7 Wochen — DEAKTIVIERT 14.06.2026.
                    Begründung: zusammen mit dem aufgeklappten "Ihr Angebot"-
                    Toggle wirkten zwei Klapp-/Detail-Blöcke gleichzeitig
                    überladen. Die Monats-Aufstellung erscheint später beim
                    konkreten Bewerbungs-Vergleich (MonatsAufstellung im
                    AngebotPruefenModal + BookedScreen), wo die Daten zur
                    realen Pflegekraft auch wirklich passen.
                    `false &&` lässt den Code intakt für späteres Re-Enable
                    via Flag / A/B-Test. */}
                {false && (() => {
                  const timingToDays: Record<string, number> = {
                    'sofort': 0,
                    '1-2-wochen': 10,
                    '2-4-wochen': 21,
                    '1-monat': 30,
                    '1-2-monate': 45,
                    'spaeter': 60,
                    'unklar': 30,
                  };
                  const offsetDays = timingToDays[lead?.care_start_timing ?? 'sofort'] ?? 0;
                  const start = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
                  const end = new Date(start.getTime() + 49 * 24 * 60 * 60 * 1000);
                  const startStr = formatDeDate(start);
                  const endStr = formatDeDate(end);
                  // Anreise/Abreise = 125 €, Feiertagszuschlag = tagessatz
                  // (doppelter Tagessatz = 1× tagessatz extra).
                  const rows = buildMonthlyBreakdown(startStr, endStr, tagessatz, 125, 125, tagessatz);
                  if (rows.length === 0) return null;
                  return (
                    <div className="rounded-2xl border mt-3 px-5 py-4" style={{background:'#F4F4F6', borderColor:'#D4D4D8'}}>
                      <p className="text-[12px] font-semibold uppercase tracking-widest mb-1" style={{color:'#8B7355'}}>Kalkulation</p>
                      <p className="text-[12px] mb-3" style={{color:'#71717A'}}>
                        Annahme: 7 Wochen ab {startStr} (bis {endStr}):
                      </p>
                      <div className="space-y-2">
                        {rows.map((r, i) => (
                          <div key={i} className="flex items-start justify-between gap-3 text-[14px]" style={{color:'#18181B'}}>
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold leading-tight">{r.monat}</p>
                              <p className="text-[12px] leading-snug mt-0.5" style={{color:'#71717A'}}>{r.details.join(' · ')}</p>
                            </div>
                            <p className="font-semibold whitespace-nowrap flex-shrink-0">{formatEuro(r.betrag)}</p>
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] mt-3 leading-snug" style={{color:'#71717A'}}>
                        Die tatsächlichen Kosten richten sich nach dem konkreten Einsatzzeitraum der gewählten Pflegekraft.
                      </p>
                    </div>
                  );
                })()}

                {/* „Alle Kosten im Überblick" — die Aufstellung. Keine zweite
                    Überschrift: der Toggle darüber benennt sie schon (Martin,
                    11.08.: „nicht doppeln"). */}
                {/* id = Sprungziel des Textlinks „Alle Kosten im Überblick ›" (nur Kompakt-Einstieg). */}
                <div
                  id={k ? 'kosten-ueberblick' : undefined}
                  className={`mt-1 rounded-[16px] bg-pm-paper px-4 py-3.5 space-y-3${k ? ' scroll-mt-16' : ''}`}
                >
                  {[
                    { label: 'Betreuung', value: `${formatEuro(brutto)} / Monat`, note: '' },
                    { label: 'Entspricht', value: `${formatEuro(tagessatz)} / Tag`, note: 'tagesgenau abgerechnet' },
                    { label: 'Reisekosten', value: '125 € pro Strecke', note: '' },
                    { label: 'Kost & Logis', value: 'stellt der Haushalt', note: '' },
                    /* Sommerzuschlag nur in der Saison zeigen (Martin, 09.09.2026):
                       Diese Uebersicht kennt keinen Einsatzzeitraum, und im
                       September einen Zuschlag fuer Juli/August aufzulisten
                       verwirrt. Berechnet und im Vertrag steht er unveraendert. */
                    ...(zeigtSommerzuschlag()
                      ? [{ label: 'Sommerzuschlag', value: '6,67 € / Tag', note: 'Juli + August' }]
                      : []),
                    // Runde 18: Die Aufstellung nannte die Feiertage nicht (Vertrag § 4 Nr. 8). Vorerst nur im Look
                    // „angebot"; mit der Freigabe für alle Zustände.
                    ...(angebotLook
                      ? [{ label: 'Feiertage', value: 'doppelter Tagessatz', note: 'an 9 Feiertagen im Jahr' }]
                      : []),
                  ].map((row, i) => (
                    <div key={i} className="flex items-baseline justify-between gap-4">
                      <span className={`${grund} flex-shrink-0 text-pm-muted`}>{row.label}</span>
                      <span className="text-right">
                        <span className={`block ${grund} tabular-nums text-pm-ink`}>{row.value}</span>
                        {row.note && <span className={`block ${klein} mt-0.5 text-pm-muted`}>{row.note}</span>}
                      </span>
                    </div>
                  ))}
                </div>
                {k && kostenErst}

                {/* ── Was bleibt für Sie übrig (Martin, 12.08.): Eigenanteil HIER,
                    nicht am Hauptpreis. Gerechnet aus dem ANGEZEIGTEN Brutto
                    (siehe `eigenanteil` oben), nicht aus `kalkulation.eigenanteil`
                    — der gespeicherte Wert driftet, sobald das Angebot angepasst
                    wird. Der Heimvergleich steht seit Teil 3 nur noch an der Karte. */}
                {eigenanteil !== null && (
                    <div className="mt-2.5 rounded-[16px] bg-pm-paper px-4 py-3.5">
                      <p className={k ? 'mb-3 text-[15px] font-semibold text-pm-ink' : `${EYEBROW} mb-3`}>Was bleibt für Sie übrig</p>
                      <div className="space-y-3">
                        <div className="flex items-baseline justify-between gap-4">
                          <span className={`${grund} flex-shrink-0 text-pm-muted`}>Betreuung</span>
                          <span className={`${grund} tabular-nums text-pm-ink`}>{formatEuro(brutto)}</span>
                        </div>
                        {zuschussPosten.map((z, i) => (
                          <div key={i} className="flex items-baseline justify-between gap-4">
                            <span className={`${grund} min-w-0 text-pm-muted`}>
                              {/* `label` kommt aus subsidies_config und ist für
                                  die Admin-Oberfläche geschrieben — die Klammer
                                  („(3.539 Euro/Jahr ab Pflegegrad 2)") fliegt
                                  raus; die Jahreszahl steht im `hinweis`. */}
                              {z.label.replace(/\s*\([^)]*\)\s*$/, '')}
                              {/* Der Vorbehalt steht AM Posten, nicht im FAQ. */}
                              {(z.hinweis || z.name === 'steuervorteil') && (
                                <span className={`block ${klein} mt-0.5 leading-snug`}>
                                  {/* Fallback nur, falls jemand den hinweis in
                                      subsidies_config leert. §35a ist ein direkter
                                      Abzug von der Steuerschuld. */}
                                  {z.hinweis ?? 'Setzt voraus, dass entsprechend Steuern anfallen.'}
                                </span>
                              )}
                            </span>
                            <span className={`${grund} tabular-nums whitespace-nowrap flex-shrink-0 text-pm-ink`}>
                              − {formatEuro(z.betrag_monatlich)}
                            </span>
                          </div>
                        ))}
                        <div className="flex items-baseline justify-between gap-4 pt-3 border-t border-pm-line">
                          <span className={`${grund} font-semibold flex-shrink-0 text-pm-ink`}>Ihr Eigenanteil</span>
                          <span className="text-[17px] font-bold tabular-nums text-pm-ink">{formatEuro(eigenanteil)}</span>
                        </div>
                      </div>
                      <p className={`${klein} leading-snug mt-3 text-pm-muted`}>
                        Pflegegeld, Entlastungsbudget und Steuervorteil sind Leistungen
                        Dritter mit eigenen Voraussetzungen — die Beträge sind eine
                        Orientierung, keine Zusage. Jahresbeträge sind auf den Monat umgelegt.
                      </p>
                    </div>
                )}
                {k && heimVergleich}

                <a
                  href="/primundus-mustervertrag.pdf"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 flex min-h-[44px] items-center justify-center gap-1.5 text-[14px] text-pm-ink underline underline-offset-2"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
                    <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="12" x2="12" y2="18"/><polyline points="9 15 12 18 15 15"/>
                  </svg>
                  Mustervertrag als PDF herunterladen
                </a>
                </>)}
                {/* Runde 30: Martins „Hemmnisnehmer" als Abschluss derselben Karte (keine eigene Überschrift mehr). */}
                {angebotLook && <AngebotSicherheit onBestpreis={() => setBestpreisOffen(true)} />}
          </>
        );
        // Fassung 33 (Martin zu 32: „Vielleicht kann man Ihr Angebot und die Patientensituation irgendwie zusammen machen, so ein
        // bisschen in so einen eigenen Bereich darunter"): nach dem Absenden EIN Bereich „Angebot und Pflegesituation" mit zwei
        // aufklappbaren Zeilen in einer Karte. Zeile 1 klappt die Angebotskarte auf (mit offener Bewerbung ohne Preis in der Zeile:
        // Die Bewerbung nennt ihren eigenen Tagessatz, Review 25.09.), Zeile 2 das Formular (eingebettet, „Änderungen speichern").
        // Kein Link zum Ändern oben in den Schritten (Martin zu 31). Keine `overflow-hidden` an der Karte: Die mitlaufende
        // Knopfleiste des Formulars (sticky) bliebe sonst in der Karte hängen.
        if (neu) {
          const mitPflege = patientSaved || schonAbgesendet;
          const pflegeOffen = patientExpandedManual ?? false;
          const datum = angebotDatum(lead?.created_at);
          // Drei Zeilen je Eintrag: Titel, Stand, Aktion (die Aktion brach sonst bei 390 px mitten im Wortpaar um).
          const zeileKlasse = '-mx-5 flex w-[calc(100%+2.5rem)] min-h-[64px] items-start gap-3 px-5 py-4 text-left';
          const symbol = 'mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-[10px]';
          const aktion = 'mt-1 block text-[15px] font-semibold leading-[1.35] text-pm-taupe-ink';
          return (
            <div id="angebot" className="max-w-3xl mx-auto px-5 pt-10 scroll-mt-20">
              {mitPflege
                ? <h2 className="text-[22px] font-extrabold leading-[1.2] tracking-[-0.02em] text-pm-ink">{BEREICH_TITEL}</h2>
                : <h2 className="sr-only">Ihr Angebot</h2>}
              <Card ton="hervorgehoben" className={`${mitPflege ? 'mt-4 ' : ''}px-5`}>
                <button
                  type="button"
                  onClick={() => setOfferExpandedManual(!offerExpanded)}
                  aria-expanded={offerExpanded}
                  className={`${zeileKlasse} ${offerExpanded ? 'mb-5 rounded-t-[18.5px] bg-pm-shell' : ''}`}
                >
                  <span aria-hidden="true" className={`${symbol} ${offerExpanded ? 'bg-white' : 'bg-pm-shell'} text-pm-taupe-ink`}>
                    <FileText className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold leading-[1.3] tabular-nums text-pm-ink">
                      {datum ? `Ihr Angebot vom ${datum}` : 'Ihr Angebot'}
                    </span>
                    {!offerExpanded && !hasPending && (
                      <span className="mt-0.5 block text-[15px] leading-[1.35] tabular-nums text-pm-muted">{formatEuro(brutto)} im Monat</span>
                    )}
                    {!offerExpanded && <span className={aktion}>{ANGEBOT_ANSEHEN}</span>}
                  </span>
                  <ChevronDown className={`mt-2 h-5 w-5 flex-none text-pm-taupe transition-transform duration-200 ${offerExpanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                {offerExpanded && <div className="pb-6">{angebotInhalt}</div>}
                {mitPflege && (
                  <div id="patientendaten" className="-mx-5 scroll-mt-20 border-t border-pm-line px-5">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !pflegeOffen;
                        setPatientExpandedManual(next);
                        // Gleich im bearbeitbaren Formular landen, ohne zweiten Tipp (wie bisher beim Aufklappen).
                        if (next) setTriggerOpenPatient(true);
                      }}
                      aria-expanded={pflegeOffen}
                      className={zeileKlasse}
                    >
                      <span aria-hidden="true" className={`${symbol} bg-pm-mint text-pm-green-deep`}>
                        <ClipboardCheck className="h-[18px] w-[18px]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[16px] font-semibold leading-[1.3] text-pm-ink">{PFLEGE_TITEL}</span>
                        <span className="mt-0.5 flex items-center gap-1 text-[15px] font-semibold leading-[1.35] text-pm-green-deep">
                          <Check className="h-4 w-4 flex-none" strokeWidth={3} aria-hidden="true" />
                          {PFLEGE_STATUS}
                        </span>
                        {!pflegeOffen && <span className={aktion}>{PFLEGE_ANSEHEN}</span>}
                      </span>
                      <ChevronDown className={`mt-2 h-5 w-5 flex-none text-pm-taupe transition-transform duration-200 ${pflegeOffen ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {pflegeOffen && <div className="border-t border-pm-line-soft">{patientFormular(true)}</div>}
                  </div>
                )}
              </Card>
            </div>
          );
        }
        return (
        <div id={angebotLook ? 'angebot' : undefined} className={`max-w-3xl mx-auto ${kompakt ? `px-5 ${KOMPAKT_LOOK === 'angebot' ? 'scroll-mt-20 pt-7' : 'pt-10'}` : neu ? 'px-5 pt-10 scroll-mt-20' : `px-3.5 ${!patientSaved && !hasPending ? '-mt-6' : 'pt-5'}`}`}>
          {/* Karte im Look des Rechners (Teil 3, Martin 24.09.). „Ihr persönliches
              Angebot" steht im Kopf — der Abschnitt heißt nach seinem Inhalt. Der
              Chevron klappt den ganzen Abschnitt zu, sobald er nur noch Referenz ist
              (Martin: „muss einklappbar sein für spätere Zustände"). */}
          {/* Kompakt-Einstieg (Runde 15): weiß, 20 px Radius, ohne Rand, weicher zweilagiger Schatten, 24 px Innenabstand. */}
          <Card ton={angebotLook ? 'hervorgehoben' : 'standard'} className={`relative ${angebotLook ? 'overflow-hidden px-5 pt-6 pb-6' : kompakt ? `shadow-lift !border-0 px-6 pt-6 ${costsExpanded ? 'pb-2' : 'pb-6'}` : 'shadow-lift px-5 pt-3 pb-4'}`}>
            {k ? (
              // Runde 13: keine Versalien-Zeile mehr — die Karte beginnt mit dem Preis; der Name bleibt
              // für Screenreader.
              <h2 className="sr-only">{neu ? 'Ihr Angebot' : 'Ihre Betreuungskosten'}</h2>
            ) : (
            <button
              type="button"
              onClick={() => setOfferExpandedManual(!offerExpanded)}
              aria-expanded={offerExpanded}
              className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left"
            >
              {/* Preis UNTER dem Label: Nebeneinander brach bei 360 px beides um
                  („Ihre Betreuungs-/kosten", „3.050 € /" „Monat"). */}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={EYEBROW}>{hasPending ? 'Ihr Angebot' : 'Ihre Betreuungskosten'}</span>
                {/* Preis nur ohne offene Bewerbung: Die Bewerbung nennt ihren eigenen
                    Tagessatz, zwei Preise nebeneinander widersprächen sich (Review 25.09.). */}
                {!offerExpanded && !hasPending && (
                  <span className="whitespace-nowrap text-[17px] font-bold tabular-nums text-pm-ink">
                    {formatEuro(brutto)}<span className="text-[15px] font-normal text-pm-muted"> / Monat</span>
                  </span>
                )}
              </span>
              <ChevronDown className={`w-5 h-5 flex-shrink-0 text-pm-taupe transition-transform duration-200 ${offerExpanded ? 'rotate-180' : ''}`} />
            </button>
            )}

          {/* Die Kosten stehen IMMER (Martin, 11.08.), solange der Abschnitt offen
              ist. Der MONATSBETRAG führt, nicht der Tagessatz: Angehörige rechnen
              in Monaten. */}
          {offerExpanded && angebotInhalt}
          </Card>
        </div>
        );
      })();

  // Runde 28 (Look „angebot", Martin 06.10.: „Fokus auf die Pflegekräfte"): die Empfehlung steht direkt unter der Einleitung,
  // die übrigen Vorschläge unter „So geht es weiter". Dieselbe Karte wie im Portal (MatchCard „V"). `geladen`: echte Liste da.
  const angebotKarten = (() => {
    const { visibleNurses } = pflegekraftAuswahl;
    // Empfehlung = erste offene Karte; die Reihenfolge (rankComparator) stellt die beste nach vorn (Registry #166).
    const recIdx = visibleNurses.findIndex(({ status }) => status === 'pending');
    const karte = (idx: number) => {
      const { nurse, i, status } = visibleNurses[idx];
      return (
        <MatchCard
          profilFehlt={!patientSaved}
          key={`k-${i}`}
          nurse={nurse}
          status={status}
          isRecommended={idx === recIdx}
          onNurseClick={() => openNurseFromMatch(nurse, i)}
          onStufeClick={() => { setNurseModalStufe(true); openNurseFromMatch(nurse, i); }}
          onInvite={() => { messeEinladen(nurse, 'karte'); return canInviteNurse(i); }}
          onInviteConfirm={() => confirmInviteNurse(i, displayName(nurse.name))}
          onUndoDecline={status === 'declined' ? () => undoDeclinedMatch(i) : undefined}
          globalInviteLocked={inviteInFlight}
        />
      );
    };
    const obenIdx = visibleNurses.length ? (recIdx >= 0 ? recIdx : 0) : -1;
    return {
      alle: visibleNurses.map((_, idx) => karte(idx)),
      oben: obenIdx >= 0 ? karte(obenIdx) : null,
      // Vorname der Empfehlung für den Satz unter ihrem Knopf („… dann kann sich Ewa bei Ihnen bewerben").
      obenVorname: obenIdx >= 0 ? (displayName(visibleNurses[obenIdx].nurse.name).split(' ')[0] || null) : null,
      rest: visibleNurses.map((_, idx) => idx).filter((idx) => idx !== obenIdx).map(karte),
    };
  })();

  // Rückbau Registry #122: die Karten vor dem ersten Speichern wie im Stand 75b8df8 (MatchCardVorSpeichern) — dieselbe
  // Auswahl wie oben (Batch-Reveal, Empfehlung zuerst), genau EINE „Unsere Empfehlung für Sie": die erste offene Karte
  // (seit Registry #166; vorher die mit den meisten Einsätzen).
  const kartenVorSpeichern = !rueckbau || minimalEinstieg ? [] : (() => {
    const { visibleNurses } = pflegekraftAuswahl;
    // Empfehlung = erste offene Karte; die Reihenfolge (rankComparator) stellt die beste nach vorn (Registry #166).
    const recIdx = visibleNurses.findIndex(({ status }) => status === 'pending');
    return visibleNurses.map(({ nurse, i, status, caregiverId }, idx) => (
      <MatchCardVorSpeichern
        profilFehlt={!patientSaved}
        einladenAktiv={pflegekraefteZuerst}
        vorgemerkt={pflegekraefteZuerst && vorgemerktEinladbar.includes(caregiverId)}
        key={`m-${i}`}
        nurse={nurse}
        status={status}
        isRecommended={idx === recIdx}
        onNurseClick={() => openNurseFromMatch(nurse, i)}
        onStufeClick={() => { setNurseModalStufe(true); openNurseFromMatch(nurse, i); }}
        onInvite={() => { messeEinladen(nurse, 'karte'); return canInviteNurse(i); }}
        onInviteConfirm={() => confirmInviteNurse(i, displayName(nurse.name))}
        onUndoDecline={status === 'declined' ? () => undoDeclinedMatch(i) : undefined}
        globalInviteLocked={inviteInFlight}
      />
    ));
  })();

  // Registry #147: dieselbe Auswahl im Minimal-Einstieg als kompakte Zeilen (PflegekraftZeile) — Reihenfolge, Handler und
  // Messpunkte wie die Karten (`einladen_getippt` und `profil_geoeffnet` mit Quelle `karte`).
  const zeilenVorSpeichern = !minimalEinstieg ? [] : pflegekraftAuswahl.visibleNurses.map(({ nurse, i, caregiverId }) => {
    const zeile = { nurse, vorgemerkt: vorgemerktEinladbar.includes(caregiverId), onNurseClick: () => openNurseFromMatch(nurse, i) };
    if (portalFassung !== 'neu') return <PflegekraftZeile key={`z-${i}`} {...zeile} />;
    return (
      <PassendZeile
        key={`z-${i}`}
        {...zeile}
        passung={{
          ganz: IS_PREVIEW_ANY || mmMatchings?.data.find((m) => m.caregiver.id === caregiverId)?.percentage_match === 100,
          bedarf: bedarfAusRechner(lead?.kalkulation?.formularDaten),
          deutschGewaehlt: deutschWishLevel !== null,
          profilId: IS_PREVIEW_ANY ? null : caregiverId,
        }}
      />
    );
  });

  // Registry #163: Profilfenster im Minimal-Einstieg vor dem Speichern. Einladen nur für offene Karten der Liste (genau die
  // kann der Lauf #145 nach dem Speichern einladen), sonst der Knopf ins Formular wie seit #162. Kennung der angetippten
  // Pflegekraft (`selectedNurse`), nicht der nachgeladenen Profildaten: die kommen erst nach einem Effekt.
  const profilVorSpeichern = minimalEinstieg && vorSpeichern && !nurseModalApp;
  // Listenplatz der Pflegekraft JETZT (über die Kennung); -1 = nicht mehr in der Liste. Ohne Kennung (Vorschau-Altdaten) der
  // Platz vom Öffnen.
  const matchIndexVon = (n: Nurse | null, beimOeffnen: number): number => {
    const id = n?.caregiverId;
    if (id === undefined) return beimOeffnen;
    return effectiveMatched.findIndex((m) => m.caregiverId === id);
  };
  const profilKennung = selectedNurse?.caregiverId;
  // Höchstens so viele wie nach dem Speichern eingeladen werden können (5, nie mehr als frei): Wer schon 5 vorgemerkt hat,
  // bekommt bei der sechsten den Knopf ins Formular (Entwurf 14.11.2026, „5 weitere Pflegekräfte anzeigen“).
  const vormerkPlatzFrei = (id: number) => vorgemerktEinladbar.includes(id)
    || vorgemerktEinladbar.length < Math.min(MAX_VORMERKUNGEN, freieEinladungen);
  const profilEinladbarVorSpeichern = profilVorSpeichern && profilKennung !== undefined && offeneKartenIds.includes(profilKennung)
    && vormerkPlatzFrei(profilKennung);

  // Die nächsten 5 Zeilen: Link unter der Liste (#164) und „Weitere Pflegekräfte ansehen“ im Profil (#216). null = keine mehr
  // (höchstens zwei Seiten).
  const weitereSeiteZeigen = pflegekraftAuswahl.seiten < 2 && pflegekraftAuswahl.nochWeitere > 0
    ? (quelle?: 'profil') => {
        const seite = pflegekraftAuswahl.seiten + 1;
        setWeitereSeiten(seite);
        messen('weitere_pflegekraefte', { seite, ...(quelle ? { quelle } : {}) });
      }
    : null;

  // Registry #145: die Vorgemerkten für die Zeile über dem Formular — genau die, die nach dem Speichern eingeladen werden
  // (`vorgemerktEinladbar`, Nachbesserung 2: nie mehr Namen, als eingeladen werden können).
  const vorgemerkteKraefte: VorgemerkteKraft[] = !pflegekraefteZuerst ? [] : vorgemerktEinladbar.flatMap((id) => {
    const m = effectiveMatched.find((x) => x.caregiverId === id);
    if (!m) return [];
    return [{ caregiverId: id, name: displayName(m.nurse.name), image: m.nurse.image, color: m.nurse.color, initialen: initials(m.nurse.name) }];
  });

  // ── SECTION: Bereits bearbeitet ──
  // Immer unten sichtbar wenn doneApps ODER bearbeitete Matchings
  // existieren. Bewusst gedämpft (MatchCardDone: kompakt, grau) +
  // klar getrennt unter den frischen Vorschlägen — sonst wirken die
  // bearbeiteten Karten zu ähnlich wie die offenen. Sammelt:
  // - bearbeitete Bewerbungen (AppCardDone)
  // - eingeladene Pflegekräfte (normal + aus Interesse) — kein Undo
  //   (Mamamia kennt keine uninvite-Mutation)
  // - abgelehnte Pflegekräfte (normal + aus Interesse) — mit Undo
  // Reihenfolge: eingeladen zuerst, abgelehnt (ausgegraut) zuletzt.
  // Steht im Kompakt-Einstieg unter den Zeilen der Pflegekräfte, sonst am Ende der Liste.
  const bereitsBearbeitet = (() => {
    // Normale Matchings (NICHT aus Interesse) nach Status, mit
    // effectiveMatched-Index für die Undo-/Detail-Handler.
    const matchInvited = effectiveMatched
      .map((m, i) => ({ m, i }))
      .filter(({ m }) => nurseStatusById.get(m.caregiverId) === 'invited' && !interestOriginIds.has(m.caregiverId))
      .map(({ m, i }) => ({ nurse: m.nurse, caregiverId: m.caregiverId, status: 'invited' as const, key: `mi-${m.caregiverId}`, matchIdx: i, interest: false }));
    const matchDeclined = effectiveMatched
      .map((m, i) => ({ m, i }))
      .filter(({ m }) => nurseStatusById.get(m.caregiverId) === 'declined' && !interestOriginIds.has(m.caregiverId))
      .map(({ m, i }) => ({ nurse: m.nurse, caregiverId: m.caregiverId, status: 'declined' as const, key: `md-${m.caregiverId}`, matchIdx: i, interest: false }));
    // Aktionen die aus einer Interest-Karte stammen (♥ Interesse-Label).
    const interestInvited = effectiveMatched
      .filter((m) => nurseStatusById.get(m.caregiverId) === 'invited' && interestOriginIds.has(m.caregiverId))
      .map((m) => ({ nurse: m.nurse, caregiverId: m.caregiverId, status: 'invited' as const, key: `ii-${m.caregiverId}`, matchIdx: -1, interest: true }));
    const interestDeclined = Array.from(declinedFromInterest.entries())
      .map(([cgId, nurse]) => ({ nurse, caregiverId: cgId, status: 'declined' as const, key: `id-${cgId}`, matchIdx: -1, interest: true }));
    // Eingeladen zuerst, abgelehnt zuletzt. Aus effectiveMatched (volle
    // Daten + Undo-Handler).
    const fromMatched = [...matchInvited, ...interestInvited, ...matchDeclined, ...interestDeclined]
      .map((d) => ({ ...d, fromEvent: false as const }));
    // Bearbeitete PKs, die Mamamia NICHT mehr in den Matchings liefert →
    // aus unseren Events rekonstruiert (Snapshot/Name). Dedupe gegen das,
    // was schon aus effectiveMatched kommt + Interesse-Aktionen.
    const matchedIds = new Set(fromMatched.map((d) => d.caregiverId));
    const fromEvents = extraProcessed
      .filter((p) => !matchedIds.has(p.caregiverId) && !interestOriginIds.has(p.caregiverId))
      .map((p) => ({ nurse: p.nurse, caregiverId: p.caregiverId, status: p.status, key: `ev-${p.caregiverId}`, matchIdx: -1, interest: false, fromEvent: true as const }));
    // Eingeladene zuerst, dann Abgelehnte (über beide Quellen).
    const allDone = [...fromMatched, ...fromEvents]
      .sort((a, b) => (a.status === b.status ? 0 : a.status === 'invited' ? -1 : 1));
    const hasAny = doneApps.length > 0 || allDone.length > 0;
    if (!hasAny) return null;
    // 3 sichtbar, Rest hinter "Weitere anzeigen" (User-Wunsch 26.06.).
    const VISIBLE_DONE = 3;
    const shownDone = showAllDone ? allDone : allDone.slice(0, VISIBLE_DONE);
    const moreCount = allDone.length - shownDone.length;
    return (
      <div className="space-y-2">
        <p className={kompakt && !rueckbau ? 'px-1 text-[15px] font-semibold text-pm-ink' : 'text-[11.5px] font-bold uppercase tracking-[.15em] text-pm-mute px-1'}>Bereits bearbeitet</p>
        {doneApps.map((app) => (
          <AppCardDone key={app.id} app={app} onNurseClick={(n, a) => { profilQuelleRef.current = 'bearbeitet'; setNurseModalApp(a); setSelectedNurse(n); }} onUndo={undoApp} />
        ))}
        {shownDone.map(({ nurse, caregiverId, status, key, matchIdx, interest, fromEvent }) => (
          <MatchCardDone
            key={key}
            nurse={nurse}
            status={status}
            hasInterestOrigin={interest}
            onNurseClick={() => { profilQuelleRef.current = 'bearbeitet'; if (fromEvent || interest) setSelectedNurse(nurse); else openNurseFromMatch(nurse, matchIdx); }}
            // Kein „Rückgängig" für abgelehnte Interessenten (Review 25.09.): Die
            // Ablehnung steht serverseitig in lead_dismissed_caregivers, und der
            // Proxy kennt kein Zurücknehmen. Das lokale Rückgängig ließ die Karte
            // verschwinden, statt sie zurückzubringen, auch nach dem Neuladen.
            onUndo={(!fromEvent && status === 'declined' && !interest) ? () => undoDeclinedMatch(matchIdx) : undefined}
          />
        ))}
        {!showAllDone && moreCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAllDone(true)}
            className="w-full text-center text-[13px] font-semibold py-2.5 rounded-xl transition-colors"
            style={{ color: '#8B7355', background: '#F6F2EC' }}
          >
            Weitere anzeigen ({moreCount})
          </button>
        )}
      </div>
    );
  })();

  // Vorschau der Gebucht-Seite (?preview=gebucht): Eingaben nur hier, alle Daten relativ zu heute (gebuchtVorschau.ts).
  // Echte Kunden: gebuchtSeiteEcht (lib/gebuchtDaten.ts).
  const gebuchtNeu = GEBUCHT_NEU_VORSCHAU && acceptedApp && VORSCHAU_SUCHE !== null
    ? gebuchtVorschau({
        search: VORSCHAU_SUCHE,
        heute: berlinTag(),
        nurse: acceptedApp.nurse,
        kopf: {
          name: lead ? customerSalutation(lead) : 'Herr Mustermann',
          kuerzel: lead && (lead.vorname || lead.nachname)
            ? initials([lead.vorname, lead.nachname].filter(Boolean).join(' ').trim()).toUpperCase().slice(0, 2)
            : null,
        },
      })
    : null;

  // vertragSigned aus zwei Quellen ableiten:
  //   1) signedForm — frisch im Annahme-Flow gesetzt (in-memory, lebt nur bis Page-Reload)
  //   2) acceptedApplications.rows[].contract_snapshot — vom Server persistiert. Nach Reload ist signedForm null, die
  //      Acceptance-Row aber noch in der DB. Wenn contract_snapshot existiert, hat der Kunde signiert (Stufe-B-Update
  //      schreibt signatur + contract_snapshot zusammen).
  // Sonst zeigte BookedScreen "Vertrag · Folgt" obwohl die Mail-PDF längst raus ist — Michael-Dachs-Reproducer 12.06.
  const hasPersistedContract = (acceptedApplications?.rows ?? []).some((r) => !!r.contract_snapshot);
  const vertragSigned = !!signedForm?.signatur || hasPersistedContract;
  // Vertrag nachträglich abschließen (Martin, 2026-07-15): Fehlt der unterschriebene Vertrag (Annahme kam agentur-seitig
  // → synthetische fc-App ohne signedForm/contract_snapshot), wird der Vertrag zum aktiven Schritt. Nur mit belastbarer
  // numerischer Bridge-Referenz (fail-soft) + echtem Lead-Token; nie im Preview, nie für beendete Einsätze, nie wenn der
  // Vertrag schon vorliegt.
  const contractAppId = acceptedApp ? acceptanceApplicationId(acceptedApp.id) : null;
  const canCompleteContract =
    !!acceptedApp
    && !vertragSigned
    && !IS_EINSATZ_BEENDET
    && !IS_PREVIEW_ANY
    && !!lead?.token
    && contractAppId !== null;

  // Registry #139: Daten der Gebucht-Seite für echte Kunden — erst wenn Annahmen, Einsätze und die Brücke da sind.
  const gebuchtSeiteEcht = gebuchtEcht && acceptedApp && lead && annahmenBekannt
    && (leadJobs !== null || !!leadJobsError) && gebuchtEreignisse !== undefined
    ? gebuchtDatenAusPortal({
        heute: berlinTag(),
        kopf: {
          name: customerSalutation(lead),
          kuerzel: lead.vorname || lead.nachname
            ? initials([lead.vorname, lead.nachname].filter(Boolean).join(' ').trim()).toUpperCase().slice(0, 2)
            : null,
        },
        lead: { id: lead.id, token: lead.token ?? null, email: lead.email ?? null, vermittler: lead.vermittler ?? null },
        app: acceptedApp,
        signiertInDieserSitzung: !!signedForm?.signatur,
        annahmen: acceptedApplications?.rows ?? null,
        kannVertragNachholen: canCompleteContract,
        jobs: leadJobs,
        jobOfferId: mmJobOffer?.id ?? session?.job_offer_id ?? null,
        jobOffer: mmJobOffer ? { arrival_at: mmJobOffer.arrival_at, departure_at: mmJobOffer.departure_at } : null,
        ereignisse: gebuchtEreignisse,
        notfallTelefon,
        kostenrechnerUrl: KOSTENRECHNER_URL,
      })
    : null;
  /** Daten der Gebucht-Seite, die gerade zu sehen ist (Vorschau oder echt) — fürs Hilfe-Blatt und das Profil. */
  const gebuchtDaten = gebuchtNeu?.daten ?? gebuchtSeiteEcht;

  /** Kopfleiste und Seitengrund des Minimal-Einstiegs (Siegel statt „Hilfe“). */
  const kopfMinimal = minimalEinstieg && !acceptedApp;
  // Breite der Kopfleiste = Breite des Inhalts darunter, damit Logo und Karten an einer Kante stehen (Registry #229).
  const kopfBreite = `max-w-3xl mx-auto px-4 ${kopfMinimal ? 'md:px-3 min-[1200px]:max-w-[1200px] min-[1200px]:px-6' : 'md:px-5'}`;

  return (
    <>
    {/* Registry #229 (Martin 30.12.2026: „warum wird das kundenportal so angezeigt auch desktop“): kein Handyrahmen mehr am
        Computer, das Fenster selbst scrollt. Der Grund reicht ab 768 px auch unter kurzen Seiten bis zum Fensterrand. */}
    <div className={`min-h-screen bg-white font-pm ${kopfMinimal ? 'md:bg-pm-grund' : 'md:bg-pm-paper'}`}>
      {/* Toast. Der Rahmen mit role="status" steht immer da (Registry #145, Nachbesserung 2): Bildschirmleser lesen jeden
          neuen Hinweis höflich vor, ohne die laufende Ansage zu unterbrechen. */}
      <div role="status" aria-live="polite" aria-atomic="true" data-toast>
      {toast && (
        <div
          className="fixed top-5 left-1/2 -translate-x-1/2 z-[60] max-w-[85vw] bg-white border border-[#E8D0EA] text-gray-800 px-4 py-3 rounded-2xl shadow-lg text-sm font-medium flex items-center gap-2.5"
          style={{ animation: 'slideDown 0.25s ease-out' }}
        >
          <div className="w-5 h-5 rounded-full bg-[#9B1FA1] flex items-center justify-center flex-shrink-0" aria-hidden="true">
            <Check className="w-3 h-3 text-white" strokeWidth={3} />
          </div>
          <span className="leading-snug">{toast.replace(/^✓\s*/, '')}</span>
        </div>
      )}
      </div>

      {/* Navbar */}
      <nav className="sticky top-0 z-40" style={{background:'white', boxShadow:'0 1px 0 #E9E9EB, 0 2px 8px rgba(0,0,0,0.06)'}}>
        {/* Handy 52 px (mit Siegel) bzw. 56 px, ab 768 px überall 72 px; Sprungziele: scroll-padding in index.css. */}
        <div className={`${kopfBreite} flex items-center justify-between md:h-[72px] md:py-0 ${kopfMinimal ? 'h-[52px]' : 'py-3'}`}>
          <div className="flex items-center gap-3">
            <img src="/LOGO-PRIMUNDUS.webp" alt="Primundus" className="h-6 md:h-8" />
          </div>
          {/* Registry #147: im Minimal-Einstieg rechts „6× Testsieger / DIE WELT“ mit Siegel (Mockup); Anrufen, Rückruf und
              WhatsApp stehen dort im ersten Bild unter dem Hauptknopf. */}
          {kopfMinimal ? <TestsiegerKopf immerKlein={HAS_JOBS_BACK} /> : (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowContactPopup(true)}
              // Tippfläche ≥ 44 px über ein unsichtbares ::before, die Pille bleibt 32 px hoch.
              className="relative flex items-center gap-1.5 bg-white hover:bg-[#F5F5F6] text-[#8B7355] border border-[#E9E9EB] rounded-full px-3 py-1.5 text-xs font-semibold transition-colors before:absolute before:-inset-y-2 before:inset-x-0 before:content-['']"
            >
              <Phone className="w-3.5 h-3.5" />
              Hilfe
            </button>
          </div>
          )}
        </div>
        {/* Sub-Nav: Einsatz-Kontext (Status + Zeitraum) links, Link zur
            Einsätze-Übersicht rechts. Logo bleibt darüber sichtbar.
            Rendert nur wenn ?back=jobs gesetzt (= aus Multi-Job-Übersicht
            rein-navigiert). Wird später durch das echte Multi-Job-Routing
            (lead_jobs Tabelle) ersetzt. */}
        {HAS_JOBS_BACK && JOBS_BACK && (() => {
          const statusStyle = {
            laufend: { label: 'Laufend', cls: 'bg-green-50 text-green-700 border-green-200' },
            gebucht: { label: 'Gebucht', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
            geplant: { label: 'Geplant', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
            abgeschlossen: { label: 'Abgeschlossen', cls: 'bg-gray-100 text-gray-600 border-gray-200' },
          } as const;
          const s = JOBS_BACK.status ? statusStyle[JOBS_BACK.status] : null;
          const zeitraum = JOBS_BACK.bis
            ? `${JOBS_BACK.von} – ${JOBS_BACK.bis}`
            : JOBS_BACK.von ? `ab ${JOBS_BACK.von}` : '';
          return (
            <div className={`${kopfBreite} pb-2 -mt-1 flex items-center justify-between gap-3`}>
              <div className="flex items-center gap-2 min-w-0">
                {s && (
                  <span className={`text-[10px] font-bold border px-1.5 py-0.5 rounded-full flex-shrink-0 ${s.cls}`}>{s.label}</span>
                )}
                {zeitraum && (
                  <span className="text-xs font-semibold text-gray-700 truncate">{zeitraum}</span>
                )}
              </div>
              {JOBS_BACK.count > 1 && (
                <a
                  href="?preview=jobs"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B7355] hover:text-[#6B5444] flex-shrink-0"
                >
                  Alle Einsätze
                  <ArrowLeft className="w-3 h-3 rotate-180" />
                </a>
              )}
            </div>
          );
        })()}
        {/* Real Multi-Job back-link: sichtbar wenn (a) das Portal via
            ?job=<lead_jobs.id> auf einen Job scoped ist ODER (b) der Lead
            mehrere Einsätze hat (Opcja B, Dachs 8899 — ohne den Link war
            die ?view=jobs-Übersicht von einem Deeplink-losen Einstieg aus
            unerreichbar). Suppressed unter dem ?back=jobs Mock-Flow oben,
            der seinen eigenen "Alle Einsätze"-Link rendert. */}
        {(JOB_ID_PARAM || hasMultipleJobs) && !HAS_JOBS_BACK && (
          <div className={`${kopfBreite} pb-2 -mt-1 flex items-center`}>
            <a
              href={JOBS_OVERVIEW_HREF}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B7355] hover:text-[#6B5444]"
            >
              <ArrowLeft className="w-3 h-3" />
              Alle meine Einsätze
            </a>
          </div>
        )}
      </nav>

      {acceptedApp && gebuchtNeu ? (
        <div className="bg-pm-paper">
          <GebuchtSeite
            daten={gebuchtNeu.daten}
            kontaktTitel={gebuchtNeu.kontaktTitel}
            seitenende={gebuchtNeu.seitenende}
            sterne={sterne}
            onPflegekraft={() => { profilQuelleRef.current = 'gebucht'; setSelectedNurse(acceptedApp.nurse); }}
            // Vorschau: kein Lead, kein Server — die Knöpfe zeigen nur, wohin sie führen würden.
            onVertragAbschliessen={() => showToast('Vorschau: Hier öffnet sich der Vertrag („Ihre Angaben" → „Unterschrift").')}
            onEinsatz={() => showToast('Vorschau: Hier öffnet sich dieser Einsatz.')}
          />
        </div>
      ) : acceptedApp && gebuchtEcht ? (
        gebuchtSeiteEcht ? (
          <div className="bg-pm-paper">
            <GebuchtSeite
              daten={gebuchtSeiteEcht}
              kontaktTitel="a"
              seitenende="b"
              sterne={sterne}
              onPflegekraft={() => { profilQuelleRef.current = 'gebucht'; setSelectedNurse(acceptedApp.nurse); }}
              // Vertrag nachholen nur unter derselben Bedingung wie bisher (kein toter Knopf).
              onVertragAbschliessen={canCompleteContract ? () => setContractApp(acceptedApp) : undefined}
              // Rückfall ohne PDF-Link: der in dieser Sitzung unterschriebene Vertrag im Portal.
              onVertragAnsehen={signedForm?.signatur ? () => setShowSignedContract(true) : undefined}
              einsatzHref={(jobId) => `/?${new URLSearchParams({ token: lead?.token ?? '', job: jobId }).toString()}`}
            />
          </div>
        ) : (
          // Bis Annahmen, Einsätze und die Brücke da sind (höchstens 4 s): kein Zwischenstand, der gleich wieder kippt.
          <div className="flex justify-center bg-pm-paper py-16" aria-busy="true">
            <div className="w-10 h-10 border-2 border-[#8B7355] border-t-transparent rounded-full animate-spin" />
          </div>
        )
      ) : acceptedApp ? (
            <div className="bg-pm-paper">
            <BookedScreen
              kopf={{
                name: lead ? customerSalutation(lead) : 'Herr Mustermann',
                kuerzel: lead && (lead.vorname || lead.nachname)
                  ? initials([lead.vorname, lead.nachname].filter(Boolean).join(' ').trim()).toUpperCase().slice(0, 2)
                  : null,
              }}
              sterne={sterne}
              kontakt={GEBUCHT_KONTAKT}
              app={acceptedApp}
              onNurseClick={(n) => { profilQuelleRef.current = 'gebucht'; setSelectedNurse(n); }}
              vertragSigned={vertragSigned}
              onSignContract={
                canCompleteContract
                  ? () => setContractApp(acceptedApp)
                  // Vorschau „Vertrag offen": Knopf sichtbar, schließt aber nichts ab (kein Lead, kein Server).
                  : IS_PREVIEW_GEBUCHT_VERTRAG_OFFEN ? () => showToast('Vorschau: Hier wird kein Vertrag abgeschlossen.') : undefined
              }
              // leadId + Token aktivieren den eingebetteten PDF-Viewer im
              // Vertrag-Milestone (Mustervertrag-Look via /api/contract-pdf).
              // Wenn das Lead oder der URL-Token fehlt → Fallback Modal mit
              // React-VertragSignieren (onShowContract).
              leadId={lead?.id}
              leadToken={lead?.token ?? undefined}
              onShowContract={
                signedForm?.signatur && !(lead?.id && lead?.token)
                  ? () => setShowSignedContract(true)
                  : undefined
              }
              // Multi-Job-Vorschau: abgeschlossener Einsatz → Header
              // "📋 Einsatz beendet" statt "🎊 Vielen Dank gebucht".
              einsatzBeendet={IS_EINSATZ_BEENDET}
            />
            </div>
      ) : minimalEinstieg ? (
        // Registry #147 (Martin 07.11.2026, Entwurf): vor dem ersten Speichern der Minimal-Einstieg — Gruß, kompakte
        // Angebotskarte, Pflegekräfte als Zeilen, Hauptknopf ins Formular, Rückruf und Nummer im ersten Bild; darunter
        // Pflegesituation, Kostenkarte, So geht es weiter, Fragen, Marta (EinstiegMinimal.tsx). Rückweg `?einstieg=zuerst`.
        <EinstiegMinimal
          anrede={lead ? customerSalutation(lead) : 'Herr Mustermann'}
          lead={lead}
          onBestpreis={() => setBestpreisOffen(true)}
          heimEigenanteil={HEIM_EIGENANTEIL}
          heimQuelle={HEIM_QUELLE}
          // Auch bevor die Sitzung steht (Onboard beim Erstbesuch bis ca. 10 s): Platzhalter statt leerer Liste.
          laedt={listeLaedt || (!IS_PREVIEW_ANY && !mmReady && !mmError)}
          zeilen={zeilenVorSpeichern}
          gesamt={IS_PREVIEW_ANY ? VORSCHAU_MIT_FOTO : pflegekraftAuswahl.mitFoto}
          gehalteneEinladungen={pflegekraftAuswahl.heldInvites}
          vorschlaegeVorhanden={pflegekraftAuswahl.allVisible.length > 0}
          bereitsBearbeitet={bereitsBearbeitet}
          formular={patientFormular(false, true, true)}
          sterne={sterne}
          vorgemerkte={vorgemerkteKraefte}
          onListeZumFormular={zurPflegesituationAus('hauptknopf')}
          onObenZumFormular={zurPflegesituationAus('oben')}
          weitereAnzeigen={weitereSeiteZeigen
            ? { anzahl: Math.min(5, pflegekraftAuswahl.nochWeitere), onClick: () => weitereSeiteZeigen() }
            : null}
          onAblaufZumFormular={zurPflegesituationAus('schritte')}
          onKostenAufgeklappt={() => messen('kosten_aufgeklappt')}
          onFaqGeoeffnet={messeFrage}
          fassung={portalFassung}
        />
      ) : pflegekraefteZuerst ? (
        // Registry #145 (Martin 03.11.2026): vor dem ersten Speichern „Pflegekräfte zuerst" — Preis oben, sofort die
        // Pflegekräfte, dann die Pflegesituation (EinstiegPflegekraefteZuerst.tsx). Seit #147 hinter `?einstieg=zuerst`;
        // Rückweg `?einstieg=alt`.
        <EinstiegPflegekraefteZuerst
          anrede={lead ? customerSalutation(lead) : 'Herr Mustermann'}
          kuerzel={lead && (lead.vorname || lead.nachname)
            ? initials([lead.vorname, lead.nachname].filter(Boolean).join(' ').trim()).toUpperCase().slice(0, 2)
            : null}
          lead={lead}
          onBestpreis={() => setBestpreisOffen(true)}
          heimEigenanteil={HEIM_EIGENANTEIL}
          heimQuelle={HEIM_QUELLE}
          laedt={listeLaedt}
          karten={kartenVorSpeichern}
          gehalteneEinladungen={pflegekraftAuswahl.heldInvites}
          vorschlaegeVorhanden={pflegekraftAuswahl.allVisible.length > 0}
          bereitsBearbeitet={bereitsBearbeitet}
          formular={patientFormular(false, true)}
          sterne={sterne}
          vorgemerkte={vorgemerkteKraefte}
          onKostenAufgeklappt={() => messen('kosten_aufgeklappt')}
          onFaqGeoeffnet={messeFrage}
        />
      ) : rueckbau ? (
        // Rückbau Registry #122: vor dem ersten Speichern die Seite aus Stand 75b8df8 (EinstiegVorSpeichern.tsx), Kopf und
        // Häufige Fragen wie heute (Martin 10.10.); Initialen wie im Kopf des Kompakt-Einstiegs. Seit Registry #145 nur
        // noch mit `?einstieg=alt`.
        <EinstiegVorSpeichern
          anrede={lead ? customerSalutation(lead) : 'Herr Mustermann'}
          kuerzel={lead && (lead.vorname || lead.nachname)
            ? initials([lead.vorname, lead.nachname].filter(Boolean).join(' ').trim()).toUpperCase().slice(0, 2)
            : null}
          lead={lead}
          onBestpreis={() => setBestpreisOffen(true)}
          heimEigenanteil={HEIM_EIGENANTEIL}
          heimQuelle={HEIM_QUELLE}
          onWarum={() => setWarumOffen(true)}
          onVervollstaendigen={zurPflegesituationAus('kasten')}
          laedt={listeLaedt}
          karten={kartenVorSpeichern}
          gehalteneEinladungen={pflegekraftAuswahl.heldInvites}
          vorschlaegeVorhanden={pflegekraftAuswahl.allVisible.length > 0}
          bereitsBearbeitet={bereitsBearbeitet}
          formular={patientFormular(false, true)}
          sterne={sterne}
          onKostenAufgeklappt={() => messen('kosten_aufgeklappt')}
          onFaqGeoeffnet={messeFrage}
        />
      ) : (
      // Angebotsseite auf „paper" wie primundus.de; Karten weiß (Teil 3 des Redesigns).
      <div className="bg-pm-paper">
      {/* ── Hero — state-aware copy ── */}
      {(() => {
        // Einheitliche formale Anrede (Herr/Frau Nachname), abgeleitet via
        // Geschlechts-Erkennung wenn das anrede-Feld leer ist; sonst neutral
        // ("Guten Tag."). Nie bloßer Nachname. Siehe customerSalutation.
        const heroNameLine = lead ? customerSalutation(lead) : 'Herr Mustermann';

        // Hero copy adapts to where the customer is in the flow:
        //   pending  — at least one application waiting on a decision
        //              → focus the customer on reviewing it now
        //   ready    — patient profile saved, no applications yet
        //              → encourage them to invite a Wunschkraft
        //   initial  — fresh portal, profile not filled
        //              → explain what the portal does next
        const n = pendingApps.length;

        // Offene Bewerbung: Der Kunde soll reagieren (Martin 25.09.: „Maria möchte Sie betreuen
        // ist Schwachsinn … aktive Bewerbung, reagieren Sie“). Bis Registry #197 stand dazu ein
        // Countdown aus der 72-Stunden-Reservierung im Kopf; seit 09.12.2026 (Martin: „wir
        // reservieren keine 72 Stunden mehr“, nichts Negatives) steht dort ohne Frist die Zeile
        // `SCHNELL_ZUSAGEN`, solange eine Bewerbung offen ist.
        const heroCopy = hasPending
          ? {
              title: n > 1
                ? `Sie haben ${n} aktive Bewerbungen`
                : 'Sie haben eine aktive Bewerbung',
              // Menschlich, ohne Datum (Martin 25.09.: „hält sich frei … zu viele
              // Daten, zu unmenschlich"). Seit Registry #197 auch kein Countdown mehr.
              subtitle: '',
              pill: '',
              steps: null as 'initial' | 'saved' | null,
            }
          : patientSaved && !IS_PREVIEW_ANY && (!mmReady || mmApplicationsLoading || !mmApplications || !annahmenBekannt)
          ? {
              // Mamamia-Daten laden noch (oder der Abruf hakt) — hier NICHT
              // "werden vorbereitet" behaupten: Wer aus der Bewerbungs-Mail
              // kommt, hat nachweislich eine Bewerbung (Martin, 2026-07-09).
              //
              // In der Vorschau ist dieser Zweig ausgeschlossen: ohne echtes
              // mamamia wird `mmReady` nie true, dadurch hing JEDER gespeicherte
              // Zustand lokal auf "Einen Moment" fest — auch ?preview=wartet,
              // das genau den Zweig darunter zeigen soll (Übergabe 11.08.).
              title: 'Einen Moment — Ihre Bewerbungen werden geladen.',
              subtitle: 'Wir holen gerade den aktuellen Stand Ihrer Anfrage. Das dauert nur wenige Sekunden.',
              pill: 'Portal wird geladen',
              steps: null as 'initial' | 'saved' | null,
            }
          : patientSaved
          ? {
              // Nach dem Speichern ist die Seite kein Angebot mehr, sondern
              // der Arbeitsplatz des Kunden (Martin, 13.08.: „Ihr
              // Betreuungsportal" — „Ihr persönliches Angebot" passte nicht
              // mehr, das Angebot rutscht in diesem Zustand auch nach unten).
              // Martin 25.09.: nach dem Absenden zählt, dass die Suche läuft und
              // Bewerbungen kommen („Ihr Betreuungsportal" sagte nichts davon).
              title: 'Ihre Suche läuft',
              subtitle: nachAbsendenNeu ? SUCHE_LAEUFT_SATZ : 'Sobald sich eine Pflegekraft bewirbt, bekommen Sie eine E\u2011Mail.',
              // Kein Pill (Martin, 13.08.): „unverbindlich" steht schon im
              // Satz darüber — die Zeile war eine Wiederholung.
              pill: '',
              steps: 'saved' as 'initial' | 'saved' | null,
            }
          : {
              // Der Header IST die Überschrift des Angebots (Martin, 11.08.) —
              // keine Statusmeldung („fertig"), sondern die Sache selbst. Der
              // Abschnitt darunter heißt deshalb „Ihre Betreuungskosten" und
              // wiederholt den Titel nicht.
              title: 'Ihr persönliches Angebot',
              // Wird im Ausgangszustand NICHT im Hero gerendert: Die Begründung
              // steht dort, wo gehandelt wird — als Einleitung über dem
              // Formular (Martin, 11.08.: erst Angebot und Pflegekräfte
              // zeigen, dann um die Pflegesituation bitten).
              // Strecke v2 (Martin, 11.09.): keine Unterzeile im
              // Ausgangszustand. Der nächste Schritt steht dort, wo gehandelt
              // wird — als Block „Jetzt konkrete Bewerbungen erhalten" über dem
              // Formular. Vorher stand hier „Preis, Konditionen … Als Nächstes:
              // …" mit drei Aufgaben in einem Satz.
              subtitle: '',
              // Kein Pill hier: Der Einleitungssatz darüber sagt bereits, was
              // den Kunden erwartet. In den anderen Zuständen trägt die Zeile
              // echten Status („1 Bewerbung aktiv") — dort bleibt sie.
              pill: '',
              steps: 'initial' as 'initial' | 'saved' | null,
            };

        // Die nummerierte Schritt-Checkliste (Martin, 2026-07-12: „der Kunde
        // soll SEHEN, dass genau ein Schritt fehlt") ist am 11.08. entfallen.
        // Sie war inhaltlich richtig, kostete aber den halben ersten Bildschirm
        // und erzählte genau die Struktur, die die Abschnitte darunter ohnehin
        // tragen. Der Kunde kommt aus dem Kostenrechner von „✓ Ihr Angebot ist
        // fertig" + Button „Angebot & Pflegekräfte anzeigen →" — und muss genau
        // das sehen, nicht eine Aufgabenliste davor. Die Führung liegt jetzt in
        // der Reihenfolge der Abschnitte selbst:
        //   Angebot → Passende Pflegekräfte → Pflegesituation → Vorteile/FAQ

        // Look wie primundus.de (Teil 3 des Redesigns): Fläche „shell", Begrüßung in
        // Taupe, Titel in 800. Im Ausgangszustand liegt die Kostenkarte leicht über
        // der Unterkante (pb-10 + -mt-6 an der Karte).
        // Kompakt-Einstieg (Runde 15, Designdurchgang): KEINE Fläche — der Kopf steht auf dem Seitengrund
        // (paper), 20 px Rand wie alle Abschnitte; Begrüßung 16 px muted, Titel 30 px (bis 375 px: 28) in 700,
        // die Kostenkarte folgt mit 40 px Abstand (statt über der Kante zu liegen).
        return (
          <div className={kompakt || nachAbsendenNeu ? '' : 'bg-pm-shell'}>
            <div className={`max-w-3xl mx-auto ${kompakt || nachAbsendenNeu ? 'px-5 pt-6' : `px-[18px] pt-6 ${(!patientSaved && !hasPending) || sucheLaeuft ? 'pb-10' : 'pb-7'}`}`}>
              {/* Runde 22 (`?look=angebot`): Kopf wie ein Konto — Initialen, Begrüßung, „Ihr persönlicher Bereich". */}
              {(kompakt || nachAbsendenNeu) && KOMPAKT_LOOK === 'angebot' ? (
                <AngebotPerson
                  name={heroNameLine}
                  kuerzel={lead && (lead.vorname || lead.nachname)
                    ? initials([lead.vorname, lead.nachname].filter(Boolean).join(' ').trim()).toUpperCase().slice(0, 2)
                    : null}
                />
              ) : (
              <p className={`text-[16px] ${kompakt ? 'text-pm-muted' : 'text-pm-taupe-ink'}`}>
                Guten Tag{heroNameLine ? `, ${heroNameLine}` : ''}.
              </p>
              )}
              {/* Kompakt-Einstieg (Runde 5): Titel wie der Betreff der Angebotsmail; höchstens zwei Zeilen —
                  „24-Stunden-Betreuung" bricht nicht um (sonst „24-" allein am Zeilenende). */}
              <h1 className={kompakt || nachAbsendenNeu
                ? `${KOMPAKT_LOOK === 'angebot' ? 'mt-6 text-[28px] min-[376px]:text-[31px] font-extrabold leading-[1.1] tracking-[-0.035em]' : 'mt-2 text-[28px] min-[376px]:text-[30px] font-bold leading-[1.15] tracking-[-0.025em]'} text-pm-ink`
                : 'mt-1 font-extrabold leading-[1.08] tracking-[-0.035em] text-pm-ink text-[31px]'}>
                {kompakt ? (
                  <>Ihr Angebot zur <span className="whitespace-nowrap">24-Stunden-Betreuung</span></>
                ) : heroCopy.title}
              </h1>
              {/* Kompakt-Einstieg (Runde 13, „ruhig"): nur die Einleitung — keine Fakten-Zeile, kein Knopf,
                  keine Haken. Betont sind auf der Seite nur Kostenkarte und Hinweis. */}
              {/* Runde 19 (`?look=angebot`): oben nur unsere Vorteile — Siegel, Testsieger, Erfahrung, Sterne und vier
                  Punkte. Die Situation (Personen, Pflegegrad) steht unten in der Preiskarte. */}
              {kompakt && KOMPAKT_LOOK === 'angebot' ? (
                <>
                  {/* Runde 25 (Martin zu Fassung 19: „ein Angebot inkl. Einleitung und Beschreibung dessen, was der Kunde
                      bekommt"): Siegel und Sterne am Titel, dann seine Einleitung; direkt darunter die Kosten. Der Weg in
                      vier Schritten steht erst unter dem Angebot (KompaktPflegekraefteBereich). */}
                  {/* Runde 26: Sterne unter dem Titel, das Siegel steht neben dem Testsieger-Satz der Einleitung. */}
                  <AngebotSterne sterne={sterne} />
                  <AngebotEinleitung />
                  {/* Runde 32 (Martin zu Fassung 26: „das mit dem Testsieger hätte ich vielleicht hier"): Siegel mit Satz direkt
                      unter der Einleitung, getrennt von den Sternen über ihr (Martin zu Fassung 20). */}
                  <AngebotTestsieger className="mt-5" klein />
                </>
              ) : kompakt && <KompaktEinleitung />}
              {/* Offene Bewerbung (Martin 25.09.): Kopf nur Titel + eine Zeile, direkt
                  danach die Bewerbung. Die Zeile war bis Registry #197 der Countdown „Noch 52 Stunden
                  für Sie reserviert“; Martin 09.12.2026: keine Reservierung, keine Frist, „schnelle
                  Antwort, um die Pflegekraft zu sichern“. Sie steht bei jeder offenen Bewerbung (wie
                  bisher nicht bei Vermittler-Leads); „Angebot prüfen" und die Vorteile der
                  Kostenrechner-Startseite stehen IN der Karte (AppCard `vorteile`). */}
              {hasPending && !lead?.vermittler && (
                <p className="mt-3 inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[14.5px] font-bold bg-pm-amber-tint text-pm-amber-ink">
                  <Clock className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                  {SCHNELL_ZUSAGEN}
                </p>
              )}
              {heroCopy.subtitle && (
                <p className={nachAbsendenNeu ? 'mt-4 text-pretty text-[17px] leading-[1.55] text-pm-body' : 'mt-3 text-[16px] leading-[1.55] text-pm-muted'}>
                  {heroCopy.subtitle}
                </p>
              )}
              {/* Status-Zeile ohne Fläche (z. B. „Portal wird geladen"). */}
              {!hasPending && heroCopy.pill && (
                <p className="mt-3 inline-flex items-center gap-2 text-[15px] text-pm-ink">
                  <Check className="w-4 h-4 flex-shrink-0 text-pm-taupe" strokeWidth={3} />
                  {heroCopy.pill}
                </p>
              )}

            </div>
          </div>
        );
      })()}

      {/* ── Stand heute (Martin 25.09.): nach dem Absenden liegt diese Karte über
           der Kante des Kopfs, wie vorher die Kostenkarte. ── */}
      {/* ENTWURF 14.11.2026 (Martin: „So geht es weiter … der erledigte Schritt weg … so wie vorher auch, nur dass du jetzt
          einen Schritt weiter bist“): derselbe Kasten wie vor dem Speichern, ab Schritt 2. */}
      {sucheLaeuft && nachAbsendenNeu && (
        <div id="stand" className="max-w-3xl mx-auto px-3 pt-8 scroll-mt-20 md:px-5">
          <AblaufGutePhase
            ab={1}
            onEinladen={applications.length === 0 && pflegekraftAuswahl.visibleNurses.length > 0 ? () => document.getElementById('pflegekraefte')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) : undefined}
          />
        </div>
      )}
      {sucheLaeuft && !nachAbsendenNeu && (
        <div id="stand" className="max-w-3xl mx-auto px-3.5 -mt-6 scroll-mt-24">
          <SucheStand
            // Abgelehnte zählen nicht als „gefunden" — sonst widerspräche die Zahl
            // der Liste darunter (Review 25.09.).
            passende={IS_PREVIEW_ANY || (mmReady && !matchingsLoadingOrError)
              ? effectiveMatched.filter((m) => (nurseStatusById.get(m.caregiverId) ?? 'pending') !== 'declined').length
              : null}
            bisherigeBewerbungen={applications.length}
            wunschstart={formularStart}
            onAngaben={zurPflegesituationAus('stand')}
          />
        </div>
      )}

      {/* ── SECTION: Ihr Angebot (collapsible) ── */}
      {!patientSaved && angebotSection}

      {/* Die Frage „Passt Ihnen das Angebot?“ (#748/#751, 25./26.09.) stand hier. Seit Registry #102 wieder raus
          (Martin 28.09.: „alle 3 machen und dabei 1a“): Danach speicherte kein Neukunde mehr die Pflegesituation
          (0 von 6, vorher 30 %; 80 % der Patientendaten entstehen beim ersten Besuch). Der Weg zum Formular ist
          wieder der Kasten „Noch 2 Minuten“ über den Pflegekräften, die Rückmeldung wieder die schwebende Frage.
          Die Komponente `AngebotFrage` bleibt für einen späteren, gemessenen Versuch liegen. */}

      {/* Im Kompakt-Einstieg stehen die Profile und „Bereits bearbeitet" UNTER der Pflegekräfte-Karte
          (weiter unten); Bewerbungen und Interesse gibt es dort nicht. */}
      {!kompakt && (
      <div className={`max-w-3xl mx-auto ${nachAbsendenNeu ? 'px-5 pt-6 pb-2' : 'px-3.5 pt-1 pb-6'} space-y-4`}>


        {/* ── SECTION HEADER: Ihre Bewerbungen — NUR bei offenen
             Bewerbungen. Der Header war state-aware für beide Listen; seit
             13.08. ist er geteilt, weil das Interesse ZWISCHEN beide rückt:
             Bewerbung zuerst (Hero kündigt sie an, Entscheidung eilt), dann
             Interesse, dann die Matching-Liste. Vorher stand die
             Interesse-Karte VOR der Bewerbung — der Hero sagte „Sie haben
             eine neue Bewerbung" und das Erste im Bild war etwas anderes. */}
        {/* Keine zweite Überschrift „Ihre Bewerbungen" mehr (Martin 25.09.):
            Der Kopf sagt „Sie haben eine aktive Bewerbung", danach kommt direkt
            die Karte. */}


        {/* ── SECTION: Pending Applications ──
             Höchste Priorität: pending Bewerbungen wollen eine Entscheidung
             vom Kunden — die kommen ZUERST, vor allem anderen. */}
        {hasPending && (
          <div id="bewerbungen" className="space-y-3 scroll-mt-4">
            {pendingApps.map((app) => (
              <AppCard
                key={app.id}
                app={app}
                exiting={exitingIds.has(app.id)}
                onReview={() => setSelectedApp(app)}
                onDecline={() => setDeclineConfirmApp(app)}
                onNurseClick={(n) => openNurseFromApp(n, app)}
                // ENTWURF 14.11.2026 (Martin: „Frage an Maria stellen, ich glaube, die Funktion gibt es gar nicht richtig“): echte
                // Kunden sahen den Knopf nie (CHAT_ENABLED nur in der Vorschau); auch in der Vorschau weg.
                onChat={undefined}
                vorteile={app.id === pendingApps[0].id ? { onBestpreis: () => setBestpreisOffen(true), sterne } : undefined}
              />
            ))}
            {/* Beratungs-CTA direkt unter den Bewerbungen — Bewerbungen sind
                der entscheidungsstärkste Moment, hier sind Kunden besonders
                empfänglich für persönliche Hilfe. */}
            <BeratungCTA
              headline="Fragen zur Bewerbung?"
              body="Ich gehe das Angebot gerne mit Ihnen durch und beantworte alle offenen Fragen."
            />
          </div>
        )}

        {/* ── SECTION: Interest-Karten ──
             NUR ohne offene Bewerbung (Martin, 13.08.: „interessierte würde
             ich ausblenden, weil Bewerbung doch wichtiger"): Liegt eine
             Bewerbung zur Entscheidung, ist alles andere Ablenkung — das
             Interesse taucht wieder auf, sobald entschieden ist. Sonst ÜBER
             der Matching-Liste (Interest ist heißer als ein normales
             Matching).

             NUR bei vollständiger Pflegesituation (Martin, 13.08.): Vorher
             ist der Kunde in mamamia `draft`, der Job nicht öffentlich —
             keine Pflegekraft kann ihn sehen, Interesse ist dort eine
             logische Unmöglichkeit. Real käme der Fall nie vor (Interests
             existieren erst ab `active`), aber die Vorschau-Mocks zeigten
             ihn und stifteten Verwirrung; das Gate macht Darstellung und
             Wirklichkeit deckungsgleich. */}
        {!hasPending && patientSaved && visibleInterests.length > 0 && (<>
          {/* Kleine Abschnitts-Überschrift wie bei den Nachbarn (Martin,
              13.08.) — der Kasten hing vorher ohne Einordnung zwischen
              Kosten und Pflegekräften. */}
          {nachAbsendenNeu ? (
            <div className="pt-4">
              <h2 className="text-[22px] font-extrabold leading-[1.2] tracking-[-0.02em] text-pm-ink">
                {visibleInterests.length === 1 ? 'Interessierte Pflegekraft' : 'Interessierte Pflegekräfte'}
              </h2>
              <p className="mt-2 text-pretty text-[16px] leading-[1.55] text-pm-muted">{interesseText(visibleInterests.length)}</p>
            </div>
          ) : (<>
          <div className="px-1 pt-2">
            <h2 className={H2}>
              {visibleInterests.length === 1 ? 'Interessierte Pflegekraft' : 'Interessierte Pflegekräfte'}
            </h2>
          </div>
          {/* Erklärtext ÜBER dem Kasten (gleiches Muster wie bei den
              passenden Pflegekräften): Was heißt „Interesse", und was
              passiert beim Einladen (Martin, 13.08.) — die Pflegekraft
              findet den Einsatz gut, ein Mitarbeiter stößt nach der
              Einladung die offizielle Bewerbung an. */}
          <p className="text-[16px] leading-relaxed px-1 mb-3" style={{ color: '#18181B' }}>
            {visibleInterests.length === 1
              ? 'Diese Pflegekraft hat Ihre Anfrage gesehen und würde die Betreuung gerne übernehmen. Wenn Sie sie einladen, stößt ein Mitarbeiter von uns die offizielle Bewerbung an — für Sie ganz unverbindlich.'
              : 'Diese Pflegekräfte haben Ihre Anfrage gesehen und würden die Betreuung gerne übernehmen. Wenn Sie eine einladen, stößt ein Mitarbeiter von uns die offizielle Bewerbung an — für Sie ganz unverbindlich.'}
          </p>
          </>)}
          {/* Eigener, hervorgehobener Kasten ÜBER den passenden Pflegekräften
             (Martin, 11.08.): Proaktives Interesse ist mehr wert als ein
             Matching — vorher lag es optisch gleichauf in derselben Liste und
             ging unter. Kräftigerer Rahmen als die Matching-Karten. Seit dem
             Fragment-Umbau 13.08. MUSS das ein JSX-Kommentar sein — als
             blanker /*-Block zwischen Elementen wurde er als TEXT gerendert
             und stand wörtlich auf der Seite. */}
          <div className="rounded-3xl px-3 py-4 border space-y-3" style={{ background: '#FFFFFF', borderColor: '#F0B0A4' }}>
            {/* Coral „Interesse"-Kopf wie im Profil-Modal (CustomerNurseModal):
                Herz im Kreis + coral Fettzeile. Proaktives Interesse soll auch
                in der Liste warm/hervorgehoben wirken statt blass-braun
                (Martin, 18.08.). */}
            <div className="flex items-center gap-2.5 px-1">
              <div className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center" style={{ background: '#FFCFC4' }}>
                <Heart className="w-3.5 h-3.5" fill="currentColor" style={{ color: '#C04A40' }} />
              </div>
              <p className="text-[15px] font-bold leading-snug" style={{ color: '#C04A40' }}>
                {visibleInterests.length === 1
                  ? 'Eine Pflegekraft interessiert sich für die Betreuung'
                  : `${visibleInterests.length} Pflegekräfte interessieren sich für die Betreuung`}
              </p>
            </div>
            {visibleInterests.map((i) => {
              const baseNurse = mapCaregiverToNurse(i.caregiver, {
                nowIso: new Date().toISOString(),
                nowYear: new Date().getFullYear(),
              });
              const nurse = IS_PREVIEW_ANY
                ? { ...baseNurse, profile: PREVIEW_INTEREST_PROFILE, detailedAssignments: PREVIEW_INTEREST_ASSIGNMENTS }
                : baseNurse;
              const status: InterestActionStatus =
                interestStatusOverrides.get(i.caregiver_id) ?? 'idle';
              const label = displayName(nurse.name);
              return (
                <InterestCard
                  profilFehlt={!patientSaved}
                  key={`interest-${i.id}`}
                  nurse={nurse}
                  status={status}
                  onNurseClick={() => {
                    setSelectedNurse(nurse);
                    setSelectedFromInterestId(i.caregiver_id);
                  }}
                  onStufeClick={() => {
                    setNurseModalStufe(true);
                    setSelectedNurse(nurse);
                    setSelectedFromInterestId(i.caregiver_id);
                  }}
                  onInvite={() => { messeEinladen(nurse, 'interesse'); return canInviteNurse(0); }}
                  onInviteConfirm={() => confirmInviteInterest(i.caregiver_id, label)}
                  onDismiss={() => confirmDismissInterest(i.caregiver_id)}
                  globalInviteLocked={inviteInFlight}
                />
              );
            })}
          </div>
        </>)}

        {/* ── SECTION HEADER: Passende Pflegekräfte einladen — nur ohne
             offene Bewerbungen (mit Bewerbung ist die Matching-Liste eh
             ausgeblendet, der Kunde soll erst entscheiden). */}
        {/* Das `id` ist zugleich das Sprungziel des Mail-Deeplinks
             `goto=matches` ("Alle N Betreuungskräfte ansehen" in der
             Angebotsmail) — die Ueberschrift steht ueber der Liste, also
             genau da, wo der Kunde landen soll. Deshalb KEIN zweiter Anker
             weiter unten: doppelte ids sind ungueltig, und getElementById
             nimmt ohnehin den ersten. */}
        {/* ENTWURF 14.11.2026: nach dem Speichern steht Überschrift und Satz in der Liste selbst (ZeilenListe unten). */}
        {!hasPending && !nachAbsendenNeu && (
          <div className="px-1 pt-6" id="pflegekraefte" style={{scrollMarginTop:96}}>
            {/* Vor dem Absenden wieder der Wortlaut der guten Phase bis 24.09. (Registry #109,
                Martin 02.10.: „4 ja“): Was „Einladen“ heißt und dass es nichts kostet und
                nicht bindet. Der Link „Warum? Mehr“ und sein Pop-up sind weg. Keine feste
                Zahl in der Überschrift: bereits eingeladene Kräfte zählen nicht mit. */}
            <SectionHeader
              // Nach dem Absenden ist Einladen die Zugabe für die Wartezeit
              // (Martin 24./25.09.) — der Stand oben trägt die Bewerbungen.
              eyebrow={patientSaved ? 'In der Zwischenzeit' : 'Für Sie ausgewählt'}
              titel={patientSaved ? 'Selbst einladen' : 'Passende Pflegekräfte'}
              zeile={patientSaved
                ? 'Laden Sie ein, wer Ihnen gefällt. Die Pflegekraft meldet sich meist innerhalb von 1–2 Tagen.'
                : 'Gefällt Ihnen eine Pflegekraft, laden Sie sie ein, sich bei Ihnen zu bewerben. Das ist kostenlos und unverbindlich: Ein Vertrag entsteht erst, wenn Sie eine Bewerbung annehmen und im Portal unterschreiben.'}
            />
          </div>
        )}

        {/* ── SECTION: Matched Nurses — pending + invited + Interests, nur
             wenn keine offenen Bewerbungen. Interest-Karten (Pflegekräfte,
             die proaktiv Interesse signalisiert haben) werden ganz oben in
             die gleiche Liste eingehängt — keine eigene Section, kein
             Erklär-Text. ── */}
        {/* Mamamia-Matchings vorübergehend nicht erreichbar / noch am Laden →
            ruhiger Lade-Zustand STATT einer leeren "keine Pflegekräfte"-Seite.
            Auto-Retry (useEffect oben) lädt im Hintergrund nach. */}
        {!hasPending && listeLaedt && (
          <div className="rounded-card px-5 py-8 border border-[#EFEBE4] bg-white text-center">
            <div className="inline-block w-6 h-6 rounded-full border-2 animate-spin mb-3" style={{ borderColor: '#C4B49A', borderTopColor: 'transparent' }} />
            <p className="text-[15px] font-semibold mb-1" style={{ color: '#18181B' }}>Wir laden Ihre Pflegekräfte …</p>
            <p className="text-[14px] leading-relaxed" style={{ color: '#71717A' }}>Einen Moment bitte — gleich sehen Sie Ihre persönlichen Vorschläge.</p>
          </div>
        )}

        {!hasPending && !listeLaedt && (() => {
          const { allVisible, heldInvites, visibleNurses } = pflegekraftAuswahl;
          const hasAnyCard = visibleNurses.length > 0;
          return (
            <>
              {hasAnyCard && (
                <>
                {/* Der Erklärtext steht ÜBER dem Kasten auf Weiß (Martin,
                    11.08.), nicht darin: Er beschreibt, was im Kasten kommt —
                    innen wirkte er wie ein weiteres Element der Liste und
                    schob die erste Pflegekraft nach unten. */}
                {/* Der eine Schritt, markant und positiv (Martin, 08.09.): steht
                    nur hier über den Pflegekräften, nicht mehr zusätzlich unter
                    den Kosten. Kein „Kostenrechner", kein „erst danach" —
                    Erwartung statt Schranke. Wortlaut seit Registry #109 wieder wie
                    bis 24.09. (Einladen + Bewerbungen, „Jetzt vervollständigen →“),
                    ohne die Statuszeile „Pflegesituation unvollständig“; der Look
                    (Hinweis-Karte, Koralle-Knopf) bleibt. Nie für Kunden, die schon
                    abgeschickt haben — auch nicht kurz, bis mamamia antwortet
                    (`schonAbgesendet`, Review 25.09.). */}
                {!patientSaved && !schonAbgesendet && (
                <Card ton="hinweis" className="p-5 mb-5">
                  <p className="text-[17.5px] font-extrabold leading-[1.25] text-pm-ink">Noch 2 Minuten bis zum Einladen</p>
                  <p className="mt-2 mb-4 text-[14.5px] leading-[1.5] text-pm-muted">
                    Vervollständigen Sie kurz Ihre Pflegesituation. Danach können Sie diese Pflegekräfte einladen und erhalten Bewerbungen mit Foto, Erfahrung, Anreisedatum und Preis. Vieles ist schon ausgefüllt.
                  </p>
                  {/* Einziger Hauptknopf der Pflegekräfte (Koralle); einzeilig bei
                      360 px — deshalb schmale Innenabstände. */}
                  <Button breit onClick={zurPflegesituationAus('kasten')} className="px-2 whitespace-nowrap">
                    Jetzt vervollständigen →
                  </Button>
                </Card>
                )}
                {/* Kein grauer Kasten mehr um die Karten (Teil 3): jede Karte
                    bekommt so ~26 px mehr Breite. */}
                {nachAbsendenNeu ? (
                  // ENTWURF 14.11.2026 (Martin: „immer die, die wir jetzt haben, mit dem Foto, mit den 3 Infos … wenn Daten
                  // vervollständigt sind, kann man hier auch machen, einladen“): dieselben Zeilen wie vor dem Speichern, mit
                  // „Einladen“ in Koralle. Handler und Messpunkte wie die Karte.
                  <div className="pt-6">
                    <ZeilenListe id="pflegekraefte" titel={LISTE_TITEL} zeile={EINLADEN_ZEILE} anzahl={visibleNurses.length}>
                      {visibleNurses.map(({ nurse, i, caregiverId }) => (
                        <PflegekraftZeile
                          key={`zn-${i}`}
                          nurse={nurse}
                          vorgemerkt={einladenWarteschlange.includes(caregiverId)}
                          onNurseClick={() => openNurseFromMatch(nurse, i)}
                          einladen={{
                            onInvite: () => { messeEinladen(nurse, 'karte'); return canInviteNurse(i); },
                            onInviteConfirm: () => confirmInviteNurse(i, displayName(nurse.name)),
                            gesperrt: inviteInFlight,
                          }}
                        />
                      ))}
                    </ZeilenListe>
                  </div>
                ) : (
                <div>
                  <div className="space-y-3">
                    {/* Interest-Karten werden jetzt OBEN in einer eigenen
                        always-visible Section gerendert (siehe oben), nicht
                        mehr hier — damit sie auch bei hasPending sichtbar
                        bleiben. */}
                    {(() => {
                      // Genau EINE "Empfehlung des Beraters": die erste
                      // pending Pflegekraft — die Reihenfolge (rankComparator:
                      // Foto, Jahre, Einsätze) stellt die beste nach vorn
                      // (Registry #166). Eine klare Empfehlung wirkt stärker als zwei.
                      const recIdx = visibleNurses.findIndex(({ status }) => status === 'pending');
                      return visibleNurses.map(({ nurse, i, status }, idx) => {
                        const isRecommended = idx === recIdx;
                        return (
                          <MatchCard
                            profilFehlt={!patientSaved}
                            key={`m-${i}`}
                            nurse={nurse}
                            status={status}
                            isRecommended={isRecommended}
                            onNurseClick={() => openNurseFromMatch(nurse, i)}
                            onStufeClick={() => { setNurseModalStufe(true); openNurseFromMatch(nurse, i); }}
                            onInvite={() => { messeEinladen(nurse, 'karte'); return canInviteNurse(i); }}
                            onInviteConfirm={() => confirmInviteNurse(i, displayName(nurse.name))}
                            onUndoDecline={status === 'declined' ? () => undoDeclinedMatch(i) : undefined}
                            globalInviteLocked={inviteInFlight}
                            breit={nachAbsendenNeu}
                          />
                        );
                      });
                    })()}
                  </div>

                  {/* Beratungs-CTA — direkt unter den 3 Match-Karten.
                       Fängt Kunden ab die überfordert oder unsicher sind
                       und sonst still abspringen würden. */}
                  {patientSaved && !nachAbsendenNeu && (
                    <div className="mt-4">
                      <BeratungCTA
                        headline="Unsicher bei der Auswahl?"
                        body="Ich helfe Ihnen gerne, die passende Pflegekraft für Ihre Situation zu finden — schnell und unverbindlich."
                      />
                    </div>
                  )}
                </div>
                )}
                </>
              )}

              {/* Warte-Hinweis: alle frischen Slots sind durch Einladungen der
                  letzten 24h "gehalten" (visibleCount 0). Ruhig formuliert —
                  kein Drängen. Nach 24h ohne Reaktion füllt sich der Pool wieder
                  auf + die "neue Pflegekräfte"-Mail geht raus. Nur zeigen, wenn
                  wirklich gehalten (heldInvites > 0), nicht wenn der Pool leer ist. */}
              {!hasAnyCard && heldInvites > 0 && (
                <div className="rounded-card px-5 py-5 border border-[#EFEBE4] bg-white text-center">
                  <p className="text-[15.5px] font-bold text-pm-ink">Ihre Auswahl ist eingeladen</p>
                  <p className="mt-1 text-[14px] leading-relaxed text-pm-muted">
                    Die Pflegekräfte melden sich meist innerhalb von 1&ndash;2 Tagen. Sobald Rückmeldungen da sind, sehen Sie sie hier &mdash; meldet sich niemand, schlagen wir Ihnen automatisch weitere Pflegekräfte vor.
                  </p>
                </div>
              )}

              {/* Alle Vorschläge bearbeitet (abgelehnt), keine offene Einladung
                  und nichts Frisches mehr im Pool → sonst stünde hier nur die
                  Überschrift ohne Karten (wirkt wie ein Bug). Ruhiger Hinweis,
                  dass weitere folgen (Martin, 18.08.). */}
              {!hasAnyCard && heldInvites === 0 && allVisible.length > 0 && (
                <div className="rounded-card px-5 py-5 border border-[#EFEBE4] bg-white text-center">
                  <p className="text-[15.5px] font-bold text-pm-ink">Alle aktuellen Vorschläge bearbeitet</p>
                  <p className="mt-1 text-[14px] leading-relaxed text-pm-muted">
                    Sie haben alle passenden Pflegekräfte durchgesehen. Wir schlagen Ihnen in Kürze weitere vor &mdash; Sie hören von uns.
                  </p>
                </div>
              )}

              {/* Keine sichtbare Pflegekraft und nichts eingeladen (z. B. strenger
                  Deutsch-Filter, Martin 25.09.: Filter bleibt). Vorher stand dann
                  nur die Überschrift da. */}
              {/* Nur mit wirklich geladenen Matchings — nicht, solange die Sitzung
                  lädt oder hakt (Święta zasada nr 1, Review 25.09.). */}
              {!hasAnyCard && heldInvites === 0 && allVisible.length === 0 && (IS_PREVIEW_ANY || (mmReady && !!mmMatchings?.data)) && (
                <div className="rounded-card px-5 py-6 border border-[#EFEBE4] bg-white text-center">
                  <p className="text-[15.5px] font-bold text-pm-ink">Gerade keine weiteren Vorschläge</p>
                  <p className="mt-1 text-[14px] leading-relaxed text-pm-muted">
                    Neue passende Pflegekräfte erscheinen hier.{patientSaved ? ' Bewerbungen bekommen Sie trotzdem per E\u2011Mail.' : ''}
                  </p>
                  <a
                    href={TELEFON_HREF}
                    className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-full border-[1.5px] border-pm-chip px-5 text-[15px] font-bold text-pm-taupe-ink hover:border-pm-taupe"
                  >
                    Mit Marta sprechen
                  </a>
                </div>
              )}

              {/* "Bereits bearbeitet" wird einheitlich unten gerendert
                  (außerhalb dieser IIFE) — beide Branches (hasPending /
                  !hasPending) sehen dieselbe Sektion am Ende. */}
            </>
          );
        })()}

        {bereitsBearbeitet}

      </div>
      )}

      {/* Fassung 31: nach dem Absenden steht das Angebot vor der Pflegesituation, wie vor dem Absenden. */}
      {patientSaved && nachAbsendenNeu && angebotSection}

      {!hasPending && (
      <div>
      <div className={`max-w-3xl mx-auto ${kompakt ? `px-5 ${KOMPAKT_LOOK === 'angebot' ? 'pt-10' : 'pt-10'}` : nachAbsendenNeu ? 'px-5 pb-2' : 'px-3.5 pt-1 pb-4 space-y-4'}`}>
        {/* ── SECTION: 2 · Patientendaten — der Onboarding-Schritt steht VOR
             den Pflegekräften (vorher lag die Karte zwischen PK-Header und
             PK-Karten — genau die „zwei Kästen"-Verwirrung, Martin 2026-07-12). ── */}
        {/* Die Hervorhebung sitzt seit 13.08. am FORMULAR selbst (brauner
             Rand + Schatten in AngebotCard), nicht mehr als Rahmen um Kopf
             UND Formular: Auf dem Handy presste der Aussenrahmen Einleitung
             und Formular aneinander (Martin: „zu eng"). Die Dringlichkeit
             traegt seit 11.09. der Block „Jetzt konkrete Bewerbungen
             erhalten" darueber. Das div bleibt als neutraler Anker.
             Kompakt-Einstieg (Runde 8): „Für Sie ausgewählt / Ihre passenden Pflegekräfte" mit dem
             Hinweis „Ihre Pflegesituation ist noch nicht vollständig" (das Formular klappt darin auf) und den echten
             Profilen darunter (sonst bleibt `KompaktPflegekraefteBereich` dieses neutrale div). */}
        <KompaktPflegekraefteBereich
          aktiv={kompakt}
          look={KOMPAKT_LOOK}
          offen={formImKasten}
          onOeffnen={() => setFormImKasten(true)}
          onImBlick={setFormularImBlick}
          liste={KOMPAKT_LOOK === 'angebot' && kartenGeladen && pflegekraftAuswahl.visibleNurses.length > 0 ? (
            // Runde 29: alle Vorschläge unter „Ihre passenden Pflegekräfte", die Empfehlung zuerst (MatchCard wie im Portal).
            <div className="space-y-3">{angebotKarten.alle}</div>
          ) : (
            <KompaktePflegekraefte
              eintraege={pflegekraftAuswahl.visibleNurses}
              laedt={listeLaedt}
              alleBearbeitet={pflegekraftAuswahl.visibleNurses.length === 0 && pflegekraftAuswahl.allVisible.length > 0}
              keineVorschlaege={pflegekraftAuswahl.allVisible.length === 0 && (IS_PREVIEW_ANY || (mmReady && !!mmMatchings?.data))}
              onProfil={(n, i) => { profilQuelleRef.current = 'liste'; openNurseFromMatch(n, i); }}
              telefonHref={TELEFON_HREF}
              gross={KOMPAKT_LOOK === 'angebot'}
            />
          )}
        >
        {/* Fassung 32: nach dem Absenden im Look „angebot" keine Pflegesituation zum Ändern mehr (Martin zu 31: „Die sollen doch
            nicht plötzlich irgendwas ändern, das wollen wir nicht"). Wer etwas ändern muss, meldet sich bei Marta (Kasten unten). */}
        {!hasPending && !kompakt && !(nachAbsendenNeu && (patientSaved || schonAbgesendet)) && (() => {
          // Unvollständig = IMMER offen (Martin, 13.08.): Solange die
          // Angaben fehlen, gibt es nichts wegzuklappen — der Bogen ist die
          // Aufgabe. Erst „Vollständig" macht den Abschnitt zur Referenz,
          // die eingeklappt startet und per Chevron zu öffnen ist.
          const patientExpanded = patientSaved ? (patientExpandedManual ?? false) : true;
          // Der Abschnitt ist die SCHRANKE: ohne ihn keine Bewerbungen.
          // Optisch hatte er bis 12.08. aber dasselbe Gewicht wie „So
          // funktioniert's" oder die FAQ (Martin: „sollten wir den nicht
          // prominenter machen, ohne den geht nichts?"). Jetzt trägt er
          // denselben hervorgehobenen Rahmen wie der Interesse-Kasten — weiß
          // mit braunem Rand. Bewusst KEIN neues Gestaltungsmittel: Diese
          // Hervorhebung ist im Portal seit dem 11.08. etabliert und genau
          // für „das hier ist wichtiger als der Rest" reserviert. Nur solange
          // offen — nach dem Speichern ist es Referenz und fällt auf den
          // ruhigen Rahmen zurück.
          return (
          <div id="patientendaten" className="px-1 pt-6 scroll-mt-24">
            {/* Ein Kopf (Teil 3, Entwurf v4): Eyebrow, Status, Titel, ein Satz. Titel
                und Satz seit Registry #109 wieder wie bis 24.09. („Jetzt konkrete
                Bewerbungen erhalten“, Strecke v2, 11.09.): der Nutzen in der
                Überschrift, „Pflegesituation“ als Eyebrow. Kein eigener Knopf: das
                Formular beginnt direkt darunter. Farbe des Status: Bernstein
                (Koralle nur für Knöpfe). */}
            {!patientSaved ? (
              <SectionHeader
                eyebrow="Pflegesituation"
                titel="Jetzt konkrete Bewerbungen erhalten"
                rechts={<StatusBadge ton="warnung">Unvollständig</StatusBadge>}
                zeile="Vervollständigen Sie die Pflegesituation, damit Sie Pflegekräfte einladen und Bewerbungen erhalten können. Dauert etwa 2 Minuten, vieles ist schon ausgefüllt."
              />
            ) : (
              <button
                type="button"
                aria-expanded={patientExpanded}
                className="w-full min-h-[44px] flex items-end justify-between gap-3 text-left"
                onClick={() => {
                  const next = !patientExpanded;
                  setPatientExpandedManual(next);
                  // Nach dem Speichern direkt in den bearbeitbaren Stepper
                  // springen — sonst braeuchte es einen zweiten Klick.
                  if (next) setTriggerOpenPatient(true);
                }}
              >
                <span className="min-w-0">
                  <span className={`block ${EYEBROW}`}>Für Ihre Bewerbungen</span>
                  <span className={`block mt-1.5 ${H2}`}>Pflegesituation</span>
                </span>
                <span className="flex items-center gap-2 flex-shrink-0 pb-1">
                  <StatusBadge ton="fertig">✓ Vollständig</StatusBadge>
                  <ChevronDown className={`w-5 h-5 text-pm-taupe transition-transform duration-200 ${patientExpanded ? 'rotate-180' : ''}`} />
                </span>
              </button>
            )}

          </div>
          );
        })()}
        {/* ── Kombinierte Karte: Identität + Anfrage + Stepper ──
             Hidden once a Bewerbung is in: customer should focus on the
             pending application, not on revisiting saved patient data. */}
        {!hasPending && !(nachAbsendenNeu && (patientSaved || schonAbgesendet)) && (kompakt ? formImKasten : (patientSaved ? (patientExpandedManual ?? false) : true)) && (
        <div>
        {patientFormular(kompakt)}
        </div>
        )}
        </KompaktPflegekraefteBereich>{/* Ende Hervorhebung Pflegesituation (Kopf + Formular) */}

      </div>
      </div>
      )}

      {/* Kompakt-Einstieg: unter den Profilen „Bereits bearbeitet" (z. B. im Profil mit „Nein danke"
          abgelehnt); die Profile selbst stehen im Pflegekräfte-Bereich darüber. */}
      {kompakt && bereitsBearbeitet && (
        <div className="max-w-3xl mx-auto px-5 pt-6">
          {bereitsBearbeitet}
        </div>
      )}

      {/* Im gespeicherten Zustand steht das Angebot HIER — unter Bewerbungen/
          Pflegekräften und der Pflegesituation, vor dem FAQ-Block (Martin,
          13.08.). Der Kunde hat den Preis längst gesehen; jetzt ist die Seite
          sein Betreuungsportal, und oben gehören die Dinge hin, auf die er
          wartet. Als Referenz bleibt das Angebot vollständig erreichbar. */}
      {patientSaved && !nachAbsendenNeu && angebotSection}

      {/* Kompakt-Einstieg (Runde 15): 20 px Rand, 40 px Abstand zum Abschnitt darüber, FAQ-Kopf ohne Eyebrow. */}
      <div className={`max-w-3xl mx-auto ${kompakt || nachAbsendenNeu ? `px-5 ${KOMPAKT_LOOK === 'angebot' ? 'pt-14' : 'pt-10'}` : 'px-3.5 pt-1'} pb-6 space-y-4`}>
        {/* ── So geht es weiter · Häufige Fragen · Marta (Teil 3 des Redesigns).
             Schritt 1 = Pflegesituation gespeichert, Schritt 2 = Bewerbung da. ── */}
        {/* Nach dem Absenden ersetzt „Stand heute" diese Liste (Martin 25.09.).
            Schritt 1 trägt seit Registry #109 wieder den Knopf ins Formular. */}
        {!patientSaved && !kompakt && (
          <div className="pt-6">
            <SoGehtEsWeiter erledigt={[patientSaved, hasPending, false]} onVervollstaendigen={zurPflegesituationAus('schritte')} />
          </div>
        )}
        <div className={kompakt || nachAbsendenNeu ? '' : 'pt-6'}>
          <FaqListe ruhig={kompakt || nachAbsendenNeu} karte={(kompakt || nachAbsendenNeu) && KOMPAKT_LOOK === 'angebot'} onFrageGeoeffnet={messeFrage} />
        </div>
        <div className="pt-4">
          <MartaBox sterne={sterne} ohneVertrauen={kompakt && KOMPAKT_LOOK === 'angebot'} />
        </div>

      </div>
      </div>
      )}

      {/* Profil und Pop-ups mit `Sheet` halten die Seite selbst fest. */}
      {(showContactPopup || showInfoPopup || undoErrorOpen || declineConfirmApp || inviteRateModalState
        || ((selectedApp || contractApp) && vorbelegungBereit) || (showSignedContract && signedForm && acceptedApp)) && <SeiteHalten />}

      {/* Unterschriebenen Vertrag ansehen (read-only) — vom gebucht-Screen */}
      {showSignedContract && signedForm && acceptedApp && (
        <>
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50" onClick={() => setShowSignedContract(false)} />
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 pointer-events-none" style={{ animation: 'fadeIn 0.2s ease-out' }}>
            <div
              className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl max-h-[92dvh] overflow-hidden pointer-events-auto shadow-2xl flex flex-col"
              style={{ animation: 'slideSheet 0.3s cubic-bezier(0.32,0.72,0,1)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
                <h2 className="text-lg font-bold text-gray-900">Ihr Vertrag</h2>
                <button onClick={() => setShowSignedContract(false)} className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center transition-colors">
                  <X className="w-4 h-4 text-gray-500" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-5">
                <VertragSignieren
                  embedded
                  readOnly
                  daten={buildVertragsDaten(signedForm, acceptedApp.offer)}
                  initialSignedName={signedForm.signatur}
                />
              </div>
            </div>
          </div>
        </>
      )}

      {/* Nachrichten an die Pflegekraft (Prototyp).
          Bewusst KEIN klassischer Chat — Backend sendet via WhatsApp an
          die PK, also schreibt der Kunde eine kompakte Nachricht, drückt
          Senden und wartet auf die Antwort (siehe PflegekraftChat.tsx).
          Doppelte Sperre: Modal rendert nur wenn CHAT_ENABLED — selbst
          falls irgendwann unerwartet setChatNurse() ausgelöst wird,
          bleibt das UI bei echten Kunden unsichtbar. */}
      {chatNurse && CHAT_ENABLED && (
        <PflegekraftChat nurse={chatNurse} onClose={() => setChatNurse(null)} />
      )}

      {/* Pop-up der Angebotsseite (Teil 3 des Redesigns). */}
      <BestpreisSheet offen={bestpreisOffen} onClose={() => setBestpreisOffen(false)} />
      {/* Rückbau Registry #122: „Warum erst die Pflegesituation?" nur vor dem ersten Speichern (Stand 75b8df8). */}
      <WarumSheetVorSpeichern offen={rueckbau && warumOffen} onClose={() => setWarumOffen(false)} onVervollstaendigen={zurPflegesituationAus('warum')} />
      {/* Registry #145: „{Name} einladen" nach dem Tipp auf „Einladen" vor dem ersten Speichern (Pflegekräfte zuerst). */}
      <EinladenSheetVorSpeichern
        offen={pflegekraefteZuerst && !!einladenFenster}
        name={einladenFenster?.name ?? ''}
        onClose={() => setEinladenFenster(null)}
        onVervollstaendigen={zurPflegesituationAus('einladen_fenster')}
        gruen={minimalEinstieg}
      />

      {/* ── Rückmeldung zum Angebot (schwebend, unten rechts), zurück seit Registry #102 ────────────
           Als Kasten im Fluss saß sie ~3000 px weit unten und wurde kaum gesehen (Martin, 12.08.).
           Schwebend mit Martas Gesicht: erst zusammengeklappt als ein Satz, wegklickbar, und sie taucht erst
           auf, wenn der Kunde am Angebot und an den Pflegekräften vorbei ist (`feedbackReif`) und 45 s da war.
           Nur solange das Profil offen ist (nie nach dem Absenden, auch nicht kurz: `schonAbgesendet`), nicht
           bei offenen Bewerbungen, nicht über dem Formular. Chat und Modale liegen auf z-[60]+. */}
      {/* Rückbau Registry #122: vor dem ersten Speichern NICHT — im Stand 75b8df8 war sie wegen eines Fehlers bei echten
          Kunden nie sichtbar (Registry #114); die Kunden sollen erleben, was sie damals erlebt haben. */}
      {!rueckbau && !hasPending && !patientSaved && !schonAbgesendet && !feedbackWeg && feedbackReif && feedbackVerweilt && !formularImBlick && !chatNurse && !selectedApp && !selectedNurse && (
        <AngebotsFeedback
          onDismiss={feedbackErledigt}
          onGoToForm={zurPflegesituationAus('frage')}
          onAnswer={(answer, detail, endgueltig) => {
            // Der erste Tap geht STILL raus (notify:false) — er sichert die Antwort, falls der Kunde jetzt
            // abbricht, löst aber keine Mail aus. Die Team-Mail hängt am endgültigen Aufruf, der genau einmal
            // kommt (Martin, 12.08.: „ich will immer eine Antwort erhalten“ — eine, nicht zwei).
            reportLeadEvent(
              lead?.token,
              'angebots_feedback',
              {
                feedback_answer: answer,
                feedback_detail: detail,
                ...(endgueltig ? { feedback_final: '1' } : {}),
              },
              endgueltig ? undefined : false,
            );
          }}
        />
      )}

      {/* Angebot prüfen Modal */}
      {selectedApp && vorbelegungBereit && (
        <AngebotPruefenModal
          app={selectedApp}
          prefill={pruefenPrefill}
          onClose={() => setSelectedApp(null)}
          onAccept={acceptApp}
          onNurseClick={(n) => openNurseFromApp(n, selectedApp)}
        />
      )}

      {/* Vertrag nachträglich abschließen — gleiches Modal, NUR Schritt 2
          (Vertragsformular). app.offer trägt die Eckdaten der gebuchten
          Kraft/des Jobs (Anreise/Abreise/Konditionen aus der fc-Synthese),
          pruefenPrefill die Personendaten aus Lead + mmCustomer. */}
      {contractApp && vorbelegungBereit && (
        <AngebotPruefenModal
          app={contractApp}
          prefill={pruefenPrefill}
          contractOnly
          onClose={() => setContractApp(null)}
          onAccept={submitContractOnly}
          // Nur Profil-Ansicht (wie im BookedScreen) — KEIN nurseModalApp,
          // sonst böte das Profil-Modal „Angebot prüfen"/„Ablehnen" für die
          // längst gebuchte Pflegekraft an.
          onNurseClick={(n) => { profilQuelleRef.current = 'gebucht'; setSelectedNurse(n); }}
        />
      )}

      {/* Nurse Detail Modal */}
      {selectedNurse && enrichedSelectedNurse && (
        <CustomerNurseModal
          nurse={enrichedSelectedNurse}
          profileLoading={caregiverLoading && !fullCaregiver}
          aboutLoading={
            // Spinner instead of the old text while we regenerate a STALE
            // about_de. Fresh descriptions skip this entirely.
            !!fullCaregiver
            && aboutRegen.forId === fullCaregiver.id
            && aboutRegen.loading
          }
          // Profil ohne Stufen seit 14.11.2026 (`nurseModalStufe` öffnete die Stufen-Erklärung); stattdessen „Warum … passt“.
          kundenBedarf={profilBedarf}
          onClose={() => { setSelectedNurse(null); setNurseModalApp(null); setNurseMatchIdx(null); setSelectedFromInterestId(null); setNurseModalStufe(false); }}
          app={nurseModalApp ?? undefined}
          // Gebucht oder Vertrag offen: nur das Profil, kein „Einladen" (Review 25.09.).
          nurProfil={!!acceptedApp || !!contractApp}
          onReview={() => { setSelectedNurse(null); setSelectedApp(nurseModalApp); setNurseModalApp(null); setSelectedFromInterestId(null); }}
          onDecline={() => { setDeclineConfirmApp(nurseModalApp); setSelectedNurse(null); setNurseModalApp(null); setSelectedFromInterestId(null); }}
          onChat={CHAT_ENABLED && nurseModalApp ? () => { const n = enrichedSelectedNurse; setSelectedNurse(null); setNurseModalApp(null); setNurseMatchIdx(null); setSelectedFromInterestId(null); setChatNurse(n); } : undefined}
          hasInterest={selectedFromInterestId !== null && enrichedSelectedNurse.caregiverId === selectedFromInterestId}
          onUndo={() => { if (nurseModalApp) undoApp(nurseModalApp.id); setNurseModalApp(null); }}
          /* Eingeladen wird an der PFLEGEKRAFT festgemacht, nicht daran, WIE
             das Profil geoeffnet wurde. Vorher haengte es an `nurseMatchIdx`
             — den setzt aber nur der Weg ueber eine Matching-Karte. Aus einer
             Interesse-Karte und aus den aus Events rekonstruierten Eintraegen
             (beide `matchIdx: -1`, siehe MatchCardDone) blieb der Index null,
             also stand im Profil wieder „Einladen", obwohl die Karte daneben
             „Einladung gesendet" zeigte (Martin, 09.09.2026, prod). */
          isInvited={
            enrichedSelectedNurse.caregiverId !== undefined
            && (invitedSet.has(enrichedSelectedNurse.caregiverId)
              || statusOverrides.get(enrichedSelectedNurse.caregiverId) === 'invited'
              || interestStatusOverrides.get(enrichedSelectedNurse.caregiverId) === 'invited')
          }
          // Registry #163, 14.11.2026 (Martin: „einladen zur Bewerbung … Dann Popup, wenn Daten noch fehlen“): im Minimal-Einstieg vor dem
          // Speichern EIN Knopf; er merkt vor und öffnet „{Name} einladen“ (Logik #145, `einladungVormerken` über die
          // Kennung, nicht den Listenplatz), eingeladen wird nach dem ersten Speichern. „Nein danke“ entfällt dort. Nur für
          // offene Karten der Liste (`offeneKartenIds`): Nur die lädt der Lauf nach dem Speichern ein. Andere Profile vor dem
          // Speichern (bereits bearbeitet, Interesse, Mail-Link `cg=` außerhalb der Liste) behalten den Knopf ins Formular
          // aus #162, sonst verspräche das Fenster eine Einladung, die nie verschickt wird.
          einladenVorSpeichern={profilEinladbarVorSpeichern ? () => {
            const kraft = selectedNurse;
            const id = kraft.caregiverId!;
            messeEinladen(kraft, 'profil');
            setSelectedNurse(null); setNurseModalApp(null); setNurseMatchIdx(null); setSelectedFromInterestId(null); setNurseModalStufe(false);
            einladungVormerken(id, kraft);
          } : undefined}
          // Registry #216 (28.12.2026): wem diese Pflegekraft nicht zusagt, der kommt mit einem Tipp zu den nächsten der Liste statt
          // nur zurück zu denselben fünf. Gescrollt wird erst nach dem Schließen (das Profil hält die Seite fest) zur ersten
          // neuen Zeile; sie kommt UNTER den bisherigen dazu, oben verschiebt sich nichts.
          weitereAnsehen={profilEinladbarVorSpeichern && weitereSeiteZeigen ? () => {
            const ersteNeue = pflegekraftAuswahl.visibleNurses.length;
            setSelectedNurse(null); setNurseModalApp(null); setNurseMatchIdx(null); setSelectedFromInterestId(null); setNurseModalStufe(false);
            weitereSeiteZeigen('profil');
            setTimeout(() => {
              const zeile = document.querySelectorAll('#pflegekraefte [data-pflegekraft-zeile]')[ersteNeue];
              zeile?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              // Fokus mitnehmen: Mit dem Fenster verschwindet auch der angetippte Link, Tastatur und Vorleser stünden sonst wieder
              // am Seitenanfang.
              zeile?.querySelector('button')?.focus({ preventScroll: true });
            }, 60);
          } : undefined}
          zumFormular={profilVorSpeichern && !profilEinladbarVorSpeichern ? () => {
            setSelectedNurse(null); setNurseModalApp(null); setNurseMatchIdx(null); setSelectedFromInterestId(null); setNurseModalStufe(false);
            setTimeout(() => zurPflegesituationAus('karte')(), 60);
          } : undefined}
          onInvite={
            minimalEinstieg && vorSpeichern ? undefined
            : nurseMatchIdx !== null
              ? async () => {
                  // Registry #164 (Code-Prüfung): Listenplatz über die Kennung neu bestimmen — lädt die Liste nach dem Öffnen
                  // neu (z. B. nach dem ersten Speichern), zeigte der alte Platz auf eine andere Pflegekraft.
                  const idx = matchIndexVon(selectedNurse, nurseMatchIdx);
                  messeEinladen(selectedNurse, 'profil');
                  if (idx < 0) { setSelectedNurse(null); setNurseMatchIdx(null); throw new Error('Pflegekraft nicht mehr in der Liste'); }
                  // Modal animation is driven by the returned Promise — surfaces
                  // failure to the user instead of fake success (CLAUDE.md §1).
                  try {
                    if (canInviteNurse(idx)) {
                      await confirmInviteNurse(idx, displayName(selectedNurse.name));
                    }
                  } finally {
                    setSelectedNurse(null); setNurseMatchIdx(null);
                  }
                }
              : selectedFromInterestId !== null
              ? async () => {
                  // Modal wurde aus einer Interest-Karte geöffnet —
                  // Einladen ruft denselben Interest-Invite-Pfad wie der
                  // Card-Footer-Button.
                  const cgId = selectedFromInterestId;
                  messeEinladen(selectedNurse, 'profil');
                  try {
                    await confirmInviteInterest(cgId, displayName(selectedNurse.name));
                  } finally {
                    setSelectedNurse(null); setSelectedFromInterestId(null);
                  }
                }
              : undefined
          }
          onDeclineMatch={
            minimalEinstieg && vorSpeichern ? undefined
            : nurseMatchIdx !== null
              ? () => {
                  const idx = matchIndexVon(selectedNurse, nurseMatchIdx);
                  if (idx >= 0) declineNurse(idx);
                  setSelectedNurse(null); setNurseMatchIdx(null);
                }
              : selectedFromInterestId !== null
              ? () => {
                  // Modal wurde aus einer Interest-Karte geöffnet —
                  // "Nein danke" feuert den Dismiss-Flow analog zum
                  // Ablehnen-Button auf der Card. Optimistic: die Karte
                  // rutscht via declinedFromInterest in den bearbeitet-
                  // Bereich.
                  const cgId = selectedFromInterestId;
                  confirmDismissInterest(cgId).catch(() => { /* parent zeigt Toast */ });
                  setSelectedNurse(null); setSelectedFromInterestId(null);
                }
              : undefined
          }
        />
      )}

      {/* Info Popup */}
      {showInfoPopup && <InfoPopup onClose={() => setShowInfoPopup(false)} />}

      {undoErrorOpen && (
        <>
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60]" onClick={() => setUndoErrorOpen(false)}
            style={{ animation: 'fadeIn 0.15s ease-out' }} />
          <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4 pointer-events-none"
            style={{ animation: 'fadeIn 0.15s ease-out' }}>
            <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl pointer-events-auto shadow-2xl"
              style={{ animation: 'slideSheet 0.25s cubic-bezier(0.32,0.72,0,1)' }}
              onClick={e => e.stopPropagation()}>
              <div className="flex justify-center pt-3 pb-1 sm:hidden"><div className="w-10 h-1 rounded-full bg-gray-300" /></div>
              <div className="px-5 pt-4 pb-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center flex-shrink-0 text-xl">⚠️</div>
                  <div>
                    <h2 className="text-base font-bold text-gray-900">Rückgängig machen derzeit nicht möglich</h2>
                    <p className="text-sm text-gray-600 mt-1 leading-relaxed">
                      Eine abgelehnte Bewerbung kann aktuell nicht automatisch wiederhergestellt werden.
                      Bitte kontaktieren Sie Ihre Ansprechpartnerin — sie kann die Bewerbung manuell
                      reaktivieren.
                    </p>
                  </div>
                </div>
                <a
                  href={TELEFON_HREF}
                  className="flex items-center justify-center gap-2 w-full bg-[#9B1FA1] hover:bg-[#7B1A85] text-white rounded-xl py-3 text-sm font-bold transition-colors"
                >
                  <Phone className="w-4 h-4" />
                  Beraterin anrufen: 089 200 000 830
                </a>
                <button
                  onClick={() => setUndoErrorOpen(false)}
                  className="w-full text-gray-500 font-semibold py-2 text-sm"
                >
                  Schließen
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Contact Popup */}
      {showContactPopup && (
        <ContactPopup
          onClose={() => setShowContactPopup(false)}
          // Gebucht-Seite (Vorschau und echt, Registry #139): Notfallfeld vor Martas Tageskontakt (Martin 24.10.), solange
          // der berechnete Zustand nicht „beendet" ist (Spezifikation 6.10, Entscheidung 3), „täglich 8–20 Uhr" statt
          // „Mo–So, 8–20 Uhr" (Entscheidung 10). Dieselbe Nummer wie auf der Seite.
          vorKontakt={gebuchtDaten && notfallImHilfeBlatt(gebuchtDaten) ? <NotfallFeld nummer={gebuchtDaten.notfallTelefon} /> : undefined}
          zeiten={gebuchtDaten ? ERREICHBAR : undefined}
        />
      )}


      {/* Decline Confirm Modal */}
      {declineConfirmApp && (
        <DeclineConfirmModal
          app={declineConfirmApp}
          onCancel={() => setDeclineConfirmApp(null)}
          onConfirm={(msg) => {
            const id = declineConfirmApp.id;
            setDeclineConfirmApp(null);
            animateThenProcess(id, () => {
              declineApp(id, msg);
              showToast('Bewerbung abgelehnt' + (msg ? ' — Nachricht wurde gesendet.' : '.'));
            });
          }}
        />
      )}

      {/* Invite Rate-Limit Modal — fires when canInviteNurse pre-emptively
          detects the customer is over their 5/hr quota OR when the
          backend returns HTTP 429 mid-invite (race / DevTools bypass). */}
      {inviteRateModalState && (
        <InviteRateLimitModal
          retryAfterSeconds={inviteRateModalState.retryAfterSeconds}
          limit={inviteRateModalState.limit}
          windowMinutes={inviteRateModalState.windowMinutes}
          onClose={() => {
            setInviteRateModalState(null);
            // Re-query the ledger after close — countdown may have
            // expired in the modal, oldest attempt may have aged out,
            // and the gate may now be open.
            refetchInviteRate();
          }}
        />
      )}

      <style>{`
        @keyframes slideDown {
          from { opacity: 0; transform: translate(-50%, -12px); }
          to   { opacity: 1; transform: translate(-50%, 0); }
        }
        @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes slideSheet { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: translateY(0) } }
        @keyframes exitCard { 0% { opacity: 1; transform: translateY(0) } 100% { opacity: 0; transform: translateY(16px) } }
      `}</style>
    </div>

    {/* Diagnose-Leiste.
        Bis 25.08.2026 hing sie an VITE_DEBUG — einer BAUZEIT-Variablen, die
        auf Prod nie gesetzt ist. Genau dort braucht man sie aber: Im Fall
        Cisar zeigte die Einsatzuebersicht „Gebucht · Celina M.", die
        Detailansicht desselben Einsatzes das normale Matching. Ohne Blick
        auf den Stand, den das Portal WIRKLICH sieht, blieb nur Raten — und
        der Umweg ueber den Netzwerk-Tab war fuer den Alltag zu fummelig.
        Jetzt zusaetzlich per `?debug=1` einschaltbar, samt der Kette, die
        ueber „gebucht" entscheidet. Zeigt ausschliesslich Daten DIESES
        token-geschuetzten Kunden, keine fremden. */}
    {(import.meta.env.VITE_DEBUG === '1' || DEBUG_PARAM) && (
      <div className="fixed bottom-0 inset-x-0 bg-black/85 text-white text-[11px] font-mono px-3 py-2 z-[100] overflow-x-auto whitespace-nowrap">
        <span className="text-emerald-400">Mamamia</span>
        {' '}ready={String(mmReady)}
        {mmError && <span className="text-red-400"> · err={mmError.message}</span>}
        {session && (
          <>
            {' · '}cust={session.customer_id}
            {' · '}job={session.job_offer_id}
            {' · '}apps={mmApplications?.total ?? '…'}
            {' · '}matches={mmMatchings?.total ?? '…'}
            {' · '}name={customerDisplayName(mmCustomer) ?? '…'}
            {' · '}arrival={jobOfferArrivalDisplay(mmJobOffer) ?? '…'}
          </>
        )}
        {/* Die Gebucht-Kette, Glied fuer Glied — hier bricht sie sichtbar. */}
        <span className="text-amber-300">
          {' · jobs='}{mmCustomer?.job_offers?.length ?? '—'}
          {' · fc='}
          {(mmCustomer?.job_offers ?? [])
            .map((j) => {
              const fc = j?.final_confirmation as
                { caregiver?: { id?: unknown; first_name?: string } | null } | null | undefined;
              if (!fc) return `${j?.id ?? '?'}:null`;
              /* Typ mit ausgeben: `#38202` und `#"38202"` sehen sonst gleich
                 aus, entscheiden aber ueber jeden ID-Vergleich (Fall Cisar). */
              const cid = fc.caregiver?.id;
              const gezeigt = cid === undefined || cid === null
                ? '-'
                : (typeof cid === 'string' ? `"${cid}"` : String(cid));
              return `${j?.id ?? '?'}:${fc.caregiver?.first_name ?? 'ohneKraft'}#${gezeigt}`;
            })
            .join(',') || '—'}
          {' · confirmedJob='}{mamamiaConfirmedJob?.id ?? 'null'}
          {/* Der Tuersteher vor Pfad 3: ist `acceptedApplications` null —
              etwa weil listAcceptedApplications fehlschlaegt —, laeuft der
              Overlay-Effekt gar nicht erst an, und die Agentur-Annahme wird
              nie gebaut. Genau dieses Glied fehlte in der Leiste, als der
              Fall Cisar untersucht wurde. */}
          {' · accApps='}
          {acceptedApplications
            ? `${acceptedApplications.application_ids?.length ?? '?'}`
            : 'NULL'}
          {' · apps='}{applications.length}
          {' · acceptedApp='}{acceptedApp ? acceptedApp.status : 'null'}
        </span>
      </div>
    )}
    {debugOverlay}
    </>
  );
};

// Vollbild, wenn Datenbank oder Mamamia nicht antworten: neu laden oder anrufen. Kein „Neuen Link
// senden“ — der Link ist dabei nicht das Problem (Registry #189).
function VerbindungsFehler({ titel, text }: { titel: string; text: string }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6" style={{background:'linear-gradient(160deg,#F8F5F1 0%,#EFE8DE 100%)'}}>
      <div className="text-center space-y-5 max-w-xs">
        <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto" style={{background:'#E76F6320'}}>
          <AlertCircle className="w-8 h-8" style={{color:'#E76F63'}} />
        </div>
        <div>
          <p className="text-lg font-bold text-gray-900 mb-2">{titel}</p>
          <p className="text-sm text-gray-500 leading-relaxed">{text}</p>
        </div>
        <div className="flex gap-2 justify-center">
          <button onClick={() => window.location.reload()}
                  className="text-sm font-bold rounded-2xl px-5 py-3 border"
                  style={{color:'#8B7355', borderColor:'#C4B49A', background:'white'}}>
            Erneut versuchen
          </button>
          <a href={TELEFON_HREF}
             className="inline-flex items-center gap-2 text-sm font-bold text-white rounded-2xl px-5 py-3"
             style={{background:'#8B7355'}}>
            <Phone className="w-4 h-4" /> Kontakt
          </a>
        </div>
      </div>
    </div>
  );
}

export default CustomerPortalPage;
