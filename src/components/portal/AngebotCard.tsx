import { Fragment, useEffect, useRef, useState } from 'react';
import type { ElementType, FC, ReactNode } from 'react';
import { Check, Lock, Users } from 'lucide-react';
import {
  Lead,
  prefillPatientFromLead,
} from '../../lib/supabase';
import { ChipSelect } from './ChipSelect';
import { ChipMulti } from './ChipMulti';
import { Card } from '../ui/Card';
import { FormField, FormLesbar } from '../ui/FormField';
import { FormNav } from '../ui/FormNav';
import { ProgressSteps } from '../ui/ProgressSteps';
import { EYEBROW } from '../ui/SectionHeader';
import { DateField, kalenderTag, localTodayIso } from './DateField';
import { enthaeltVorschlag } from './VorschlagText';
import { StartWahl, startDatumAus, type StartWahlSchluessel } from './StartWahl';
import { callMamamia } from '../../lib/mamamia/client';
import { reportLeadEvent } from '../../lib/leadEvents';
import { neuBelegteFelder } from '../../lib/messWerte';
import type { LeadEventMetadata } from '../../lib/leadEvents';
import type { PatientForm } from './shared';
import { STEP_LABELS, einsatzortHinweis } from './shared';
import type { MamamiaCustomer } from '../../lib/mamamia/types';
import { mapMamamiaCustomerToPatientForm, germanySkillLabel } from '../../lib/mamamia/mappers';
import {
  S_PERSON, S_PFLEGE, S_ZUHAUSE, S_WUNSCH, SEITEN, nachtOffen, KRAFT, liste, alsText, personName,
  MOBILITAET, MOBILITAET_ANZEIGE, nichtMobil, hebenAus, INKONTINENZ, INKONTINENZ_ANZEIGE,
  DEMENZ, DEMENZ_ANZEIGE, istAuffaellig, NACHT, NACHT_ANZEIGE, TIERE, AUFGABE_AUTO,
  LAGE, WOHNFORM, WOHNFORM_ANZEIGE, UNTERBRINGUNG,
  UNTERBRINGUNG_ANZEIGE, FUEHRERSCHEIN_ANZEIGE, GETRIEBE, RAUCHEN_PK, RAUCHEN_PK_ANZEIGE,
  mitAbgeleitetenFeldern, AUS_LETZTEM_BOGEN, NUR_BERATERIN,
  geburtsjahre, GEBURTSJAHR_MIN, GEBURTSJAHR_MAX,
} from './pflegesituation';

// Plausibilitäts-Check für Telefonnummern — bewusst lax, dieselbe Regel wie
// im Kostenrechner (project 3/lib/telefon.ts): 8–15 Ziffern, führendes „+"
// oder „00" erlaubt, Leerzeichen/Bindestrich/Klammer egal. Seit das Feld im
// Profil immer steht und aus dem Rechner vorbelegt ist (Registry #76), darf
// es nicht strenger sein als der Rechner — sonst sperrte eine dort gültige
// +41-/+43-Nummer den Schritt. Soll Tippfehler / Unsinn abfangen, NICHT als
// Format-Pflicht wirken.
function isPlausibleGermanPhone(raw: string): boolean {
  if (!raw) return false;
  const cleaned = raw.replace(/[\s\-/().]/g, '');
  const ziffern = cleaned.replace(/^\+/, '').replace(/^00/, '');
  return /^\d{8,15}$/.test(ziffern);
}

// Birth year is optional; a stored year outside the list has to be corrected.
function geburtsjahrGueltig(jahr: string): boolean {
  if (jahr === '') return true;
  if (!/^\d{4}$/.test(jahr)) return false;
  const n = Number(jahr);
  return n >= GEBURTSJAHR_MIN && n <= GEBURTSJAHR_MAX;
}

// Auswahl-Werte bleiben, wie mamamia und der Mapper sie kennen; die Chips zeigen
// kürzere Beschriftungen, damit drei in eine Zeile passen (Einheit steht im Label).
const GEWICHT = ['Unter 50 kg','51-60 kg','61-70 kg','71-80 kg','81-90 kg','91-100 kg','Über 100 kg'];
const GEWICHT_KURZ: Record<string, string> = {
  'Unter 50 kg': 'bis 50', '51-60 kg': '51–60', '61-70 kg': '61–70', '71-80 kg': '71–80',
  '81-90 kg': '81–90', '91-100 kg': '91–100', 'Über 100 kg': 'über 100',
};
const PFLEGEGRAD = ['Kein/e','Pflegegrad 1','Pflegegrad 2','Pflegegrad 3','Pflegegrad 4','Pflegegrad 5'];
const PFLEGEGRAD_KURZ: Record<string, string> = {
  'Kein/e': 'Keiner', 'Pflegegrad 1': '1', 'Pflegegrad 2': '2', 'Pflegegrad 3': '3', 'Pflegegrad 4': '4', 'Pflegegrad 5': '5',
};

// ── Pflegesituation 12/2026 (Fragen, Listen und Regeln: pflegesituation.ts) ──
// Antworten je betreuter Person; Person 2 trägt das Präfix p2_.
type PersonFeld = 'fuerWen' | 'geschlecht' | 'geburtsjahr' | 'gewicht' | 'groesse' | 'pflegegrad' | 'mobilitaet' | 'transfer'
  | 'heben' | 'inkontinenz' | 'demenz' | 'verhalten' | 'diagnosen' | 'besonderheiten' | 'nacht' | 'nachtDetail';
const feldVon = (i: number, k: PersonFeld) => (i === 0 ? k : `p2_${k}`) as keyof PatientForm;
type Werte = Partial<Record<keyof PatientForm, string>>;
const mit = (p: PatientForm, werte: Werte) => ({ ...p, ...werte }) as PatientForm;
// Pflichtfragen je Person: im Hinweis über dem Knopf steht beim Ehepaar dabei, wen sie betreffen.
const JE_PERSON = new Set(['geschlecht', 'geburtsjahr', 'mobilitaet', 'heben', 'demenz', 'nacht']);
// Was „Wie bei Person 1 übernehmen“ auf der Seite „Pflegebedarf“ kopiert.
const UEBERNEHMEN: PersonFeld[] = ['mobilitaet', 'heben', 'inkontinenz', 'demenz', 'nacht'];
// Seiten mit Feld-Messung (Registry #132): Zur Person (mit Einstieg), Wohnen mit Einsatzort, Start.
const FELD_MESSUNG = [S_PERSON, S_ZUHAUSE, S_WUNSCH];
// Gespeicherter Wert außerhalb der Liste (alter Entwurf, SA-Portal) bleibt als Antwort sichtbar.
const mitWert = (optionen: string[], wert: string) => (!wert || optionen.includes(wert) ? optionen : [...optionen, wert]);

export const AngebotCard: FC<{
  lead?: Lead | null;
  /** Snapshot of the customer's Mamamia state — used to seed the
   *  patient-form wizard with the real backend values, not just the
   *  stage-A calculator answers. Source-of-truth when available. */
  mmCustomer?: MamamiaCustomer | null;
  onPatientSaved?: (saved: boolean) => void;
  triggerOpenPatient?: boolean;
  onTriggerHandled?: () => void;
  mamamiaEnabled?: boolean;
  onSaveToMamamia?: (form: PatientForm) => Promise<void>;
  /** Nach jedem erfolgreichen Absenden; `nurAenderung` = Angaben wurden nur geändert. */
  onAbgesendet?: (nurAenderung: boolean) => void;
  /** Startdatum aus dem zuletzt abgesendeten Formular (`leads.patient_form`),
   *  nie aus mamamia. Vor dem ersten Absenden gibt es keins: Feld bleibt leer. */
  gewaehlterStart?: string | null;
  /** Schon abgesendet (laut mamamia oder in dieser Sitzung): nur noch „Änderungen speichern". */
  schonAbgesendet?: boolean;
  /** Formular im Bild ja/nein — die schwebende Rückmeldung blendet sich dann aus (zurück seit Registry #102). */
  onImBlick?: (imBlick: boolean) => void;
  /** Im Kasten „So geht es weiter" (Kompakt-Einstieg): ohne eigene Karte, der Kasten ist der Rahmen. */
  eingebettet?: boolean;
  /** Rückbau Registry #122 (vor dem ersten Speichern, EinstiegVorSpeichern): Formularschluss und Wortlaut wie im Stand
   *  75b8df8 — letzter Knopf „Speichern" mit „Zurück" daneben, kein Satz darüber, Ladetext „Speichern…", beim
   *  festen Wert „Aus Ihrem Kostenrechner übernommen". Datenfluss, Prüfungen und Speichern bleiben wie heute. */
  stand75b8df8?: boolean;
  /** Minimal-Einstieg (Registry #147, Martin 08.11.): weiße Karte ohne Rahmen wie die Karten darüber, oben Titel und Satz
   *  (`kopf`), Fortschritt schlicht. Stellt die Seite `AussenKnopf` bereit, übernimmt ihr fester Knopf „Weiter“ und das
   *  Absenden („Zurück“ steht dann klein in der Schrittzeile); sonst Knopfleiste als Band. */
  schlicht?: boolean;
  kopf?: { titel: string; zeile: string; aussen?: boolean };
  /** Unsichtbare Messpunkte des Patientenbogens: Kalender geöffnet / zu ohne Datum (Registry #123), Feld-Messung
   *  (Registry #132): erstes Feld im Bild, Feld auf Seite 1 oder 3 angetippt, „Weiter“ mit offenen Pflichtfeldern.
   *  Das Portal meldet sie nur für echte Leads; ohne Rückruf passiert nichts. */
  onMesspunkt?: (
    punkt: 'kalender_geoeffnet' | 'kalender_zu_ohne_datum' | 'formular_sichtbar' | 'feld_beruehrt' | 'weiter_blockiert'
      | 'weiter_getippt' | 'knopf_im_bild' | 'feld_gewaehlt' | 'hinweis_im_bild' | 'speichern_gestartet' | 'speichern_antwort',
    metadata?: LeadEventMetadata,
  ) => void;
}> = ({ lead, mmCustomer, onPatientSaved, triggerOpenPatient, onTriggerHandled, mamamiaEnabled, onSaveToMamamia, onAbgesendet, gewaehlterStart, schonAbgesendet, onImBlick, eingebettet = false, stand75b8df8 = false, onMesspunkt, schlicht = false, kopf }) => {
  // Offen, sobald die Karte gerendert wird: Seit dem Wegfall des
  // Zwischenkopfs (11.08.) steuert allein der Abschnittskopf in
  // CustomerPortalPage, ob dieser Block überhaupt erscheint.
  const [patientOpen, setPatientOpen] = useState(true);
  // Fehler zeigen erst nach einem Fehlversuch mit „Weiter"/„Speichern" — vorher
  // standen die roten Rahmen ab dem ersten Rendern und das Formular sah falsch
  // aus, bevor jemand getippt hatte. Welche Felder rot sind, ergibt sich live
  // aus `missingFields`.
  const [fehlerZeigen, setFehlerZeigen] = useState(false);
  const [step, setStep] = useState(0);
  const speicherVersuch = useRef(0);
  const [priceInfo, setPriceInfo] = useState<string|null>(null);

  // ─── localStorage key per lead/token ────────────────────────────────────────
  const storageKey = lead?.token ? `patient_${lead.token}` : null;

  // Load saved patient data from localStorage (or fall back to formularDaten prefill).
  // localStorage now carries an `_isDraft` flag so partially-filled drafts
  // (auto-saved on every field change) don't masquerade as a complete
  // submission. Only `_isDraft: false` (set when user clicks the final
  // "Daten speichern") flips the customer-portal "Patientendaten" card
  // to its green-checked "Vollständig" state.
  // Three prefill sources, applied in priority order (highest wins):
  //   1. localStorage draft (`_isDraft: true`) — user mid-edit, must
  //      survive refreshes between steps.
  //   2. Mamamia state — what the backend currently knows (latest save).
  //   3. formularDaten prefill from the calculator — coarse, stage-A
  //      stub. Only used for fields neither (1) nor (2) cover.
  // Final-saved localStorage (`_isDraft: false`) sits at level 1 too —
  // it's identical to Mamamia state by construction (the save is what
  // wrote both) so its position relative to (2) doesn't matter.
  // Registry #131: Einsatzort auch aus dem zuletzt abgesendeten Bogen
  // (`leads.patient_form`) — Mamamia liefert ihn nach einer Annahme oft nicht
  // mehr (Singular = Zeile des Auftraggebers, mappers.ts patientenVertrag).
  const zuletzt = (lead?.patient_form ?? {}) as Record<string, unknown>;
  const prefill = lead
    ? {
        ...prefillPatientFromLead(lead),
        ...(typeof zuletzt.plz === 'string' && zuletzt.plz
          ? { plz: zuletzt.plz, ort: typeof zuletzt.ort === 'string' ? zuletzt.ort : '' }
          : {}),
      }
    : {};
  // Bug #13: onboard no longer ships patient.gender (kalkulator nie pyta);
  // Mamamia returns null until patient form save → reverse mapper outputs
  // '' for gender so dropdown stays empty. No more patientGenderKnown opt.
  const mmPrefill = mapMamamiaCustomerToPatientForm(mmCustomer ?? null);
  const savedData: Partial<PatientForm> & { _isDraft?: boolean; _geaendert?: string[]; _stand?: string } = storageKey
    ? (() => { try { return JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { return {}; } })()
    : {};
  // Registry #196: a draft older than the last submitted form was replaced by that save (e.g. on another device).
  const ueberholt = savedData._isDraft === true && Date.parse(savedData._stand ?? '') < Date.parse(lead?.patient_form_at ?? '');
  const hasFinalSave = storageKey
    ? !!localStorage.getItem(storageKey) && (savedData._isDraft !== true || ueberholt)
    : false;

  // pick(field) — return the first non-empty value across the three
  // sources. Empty strings are treated as "missing" so a partial draft
  // doesn't black-hole a Mamamia value for a field the user hasn't
  // touched yet.
  // Registry #196: only an unsaved draft beats Mamamia. A copy of an earlier save sits below it, since the
  // advisor may have changed Mamamia since (SA portal); saving that copy again overwrote her answers.
  const entwurf = savedData._isDraft === true && !ueberholt;
  // A draft wins only for answers the customer changed and has not submitted since; a draft from before this list counts as all changed.
  // The live code left `_isDraft: true` after every save, so an answer equal to the last submitted form is no change.
  const geaendert = useRef<Set<string>>(new Set((!entwurf ? [] : Array.isArray(savedData._geaendert) ? savedData._geaendert
    : Object.keys(savedData).filter(k => !k.startsWith('_') && (savedData as Record<string, unknown>)[k] !== ''))
    .filter(k => !lead?.patient_form || zuletzt[k] !== (savedData as Record<string, unknown>)[k])));
  const pick = <K extends keyof PatientForm>(field: K): string => {
    const fromMm = (mmPrefill as Record<string, string | undefined>)[field as string];
    if (mmCustomer && NUR_BERATERIN.includes(field as string)) return fromMm ?? '';
    const fromLocal = savedData[field] as string | undefined;
    const lokal = fromLocal != null && fromLocal !== '';
    // A changed answer wins even when the form emptied it (heben after „Vollständig mobil“, transfer after „Nein“).
    if (entwurf && fromLocal != null && geaendert.current.has(field as string)) return fromLocal;
    if (fromMm != null && fromMm !== '') return fromMm;
    if (lokal) return fromLocal;
    const fromCalc = (prefill as Record<string, string | undefined>)[field as string];
    if (fromCalc != null && fromCalc !== '') return fromCalc;
    // Die neuen Fragen (12/2026) kennt mamamia nicht: ohne lokalen Entwurf kommen sie aus dem zuletzt abgesendeten Bogen.
    const ausBogen = AUS_LETZTEM_BOGEN.includes(field as string) ? zuletzt[field as string] : undefined;
    if (typeof ausBogen === 'string' && ausBogen !== '') return ausBogen;
    return '';
  };

  const [saved, setSaved] = useState(hasFinalSave);
  // Tracks the Mamamia updateCustomer round-trip kicked off from "Speichern".
  // While true: button stays disabled with "Speichern…" label, form stays
  // visible (no premature collapse), invite gate stays closed. Flips back
  // to false in both success and failure paths inside the click handler.
  const [isSaving, setIsSaving] = useState(false);

  // Propagate saved → parent. The hasFinalSave hydration above flips
  // `saved=true` on mount when the customer revisits with a previously
  // submitted patient form, but without this useEffect the parent's
  // patientSaved would stay false (onPatientSaved is only called from
  // the explicit "Daten speichern" click handler) — meaning the strict
  // invite-gate would block invitations for a returning customer who
  // already has a complete profile.
  //
  // ABER: Dieser Effekt meldet AUSSCHLIESSLICH Aufwertungen (saved=true).
  // Martin, 13.08., prod: Daten in mamamia komplett, Kunde tippt den
  // Abschnittskopf an, das Formular mountet — auf dem Gerät liegt kein
  // localStorage-Vermerk, `saved` startet false, und der Effekt überschrieb
  // das server-bestätigte „Vollständig" mit „Noch offen". localStorage ist
  // GERÄTE-Wissen, mamamia ist die Wahrheit — ein fehlender lokaler Vermerk
  // ist kein Beleg für „unvollständig". (Erster Fix war ein Mount-Ref und
  // hielt StrictMode nicht stand — Doppel-Ausführung verbraucht den Ref.)
  // Die Abwertung läuft NUR noch über updatePatient, also über eine echte
  // Bearbeitung durch den Kunden.
  useEffect(() => {
    if (saved) onPatientSaved?.(true);
  }, [saved]);

  // Open the Patientendaten row when the parent flips `triggerOpenPatient`
  // (e.g. customer clicks "Jetzt Patientendaten ausfüllen" in the
  // invite-gate popup or in the So-funktioniert's stepper). The prop was
  // declared but never wired up, so the click was a no-op apart from the
  // scrollIntoView — the row stayed collapsed.
  useEffect(() => {
    if (triggerOpenPatient) {
      setPatientOpen(true);
      onTriggerHandled?.();
    }
  }, [triggerOpenPatient]);
  const [patient, setPatient] = useState<PatientForm>(() => ({
    anzahl: (pick('anzahl') as '1' | '2' | '') || '1',
    geschlecht: pick('geschlecht'), geburtsjahr: pick('geburtsjahr'),
    pflegegrad: pick('pflegegrad'), gewicht: pick('gewicht'), groesse: pick('groesse'),
    mobilitaet: pick('mobilitaet') || 'Rollstuhlfähig',
    heben: pick('heben'), demenz: pick('demenz'), inkontinenz: pick('inkontinenz'),
    nacht: pick('nacht') || 'Nein',
    p2_geschlecht: pick('p2_geschlecht'), p2_geburtsjahr: pick('p2_geburtsjahr'),
    p2_pflegegrad: pick('p2_pflegegrad'), p2_gewicht: pick('p2_gewicht'), p2_groesse: pick('p2_groesse'),
    p2_mobilitaet: pick('p2_mobilitaet'), p2_heben: pick('p2_heben'),
    p2_demenz: pick('p2_demenz'), p2_inkontinenz: pick('p2_inkontinenz'), p2_nacht: pick('p2_nacht'),
    diagnosen: pick('diagnosen'),
    plz: pick('plz'), ort: pick('ort'),
    haushalt: pick('haushalt'),
    wohnungstyp: pick('wohnungstyp'), urbanisierung: pick('urbanisierung'),
    familieNahe: pick('familieNahe'), pflegedienst: pick('pflegedienst'), internet: pick('internet'),
    pflegedienstHaeufigkeit: pick('pflegedienstHaeufigkeit'),
    pflegedienstAufgaben: pick('pflegedienstAufgaben'),
    tiere: pick('tiere'), unterbringung: pick('unterbringung'), badezimmer: pick('badezimmer'), aufgaben: pick('aufgaben'),
    fuehrerschein: pick('fuehrerschein'),
    wunschGeschlecht: pick('wunschGeschlecht'),
    rauchen: pick('rauchen'), sonstigeWuensche: pick('sonstigeWuensche'),
    wunschGetriebe: pick('wunschGetriebe'),
    name: pick('name'),
    phone: pick('phone'),
    startDate: pick('startDate'),
    hilfsmittel: pick('hilfsmittel'), p2_hilfsmittel: pick('p2_hilfsmittel'),
    nachtDetail: pick('nachtDetail'), p2_nachtDetail: pick('p2_nachtDetail'),
    einkaeufe: pick('einkaeufe'), einkaeufeWie: pick('einkaeufeWie'),
    raucherhaushalt: pick('raucherhaushalt'),
    fuerWen: pick('fuerWen'), p2_fuerWen: pick('p2_fuerWen'), mitbewohner: pick('mitbewohner'), mbAndere: pick('mbAndere'),
    veraendert: pick('veraendert'), p2_veraendert: pick('p2_veraendert'),
    entlassen: pick('entlassen'), p2_entlassen: pick('p2_entlassen'),
    transfer: pick('transfer'), p2_transfer: pick('p2_transfer'),
    hilfe: pick('hilfe'), p2_hilfe: pick('p2_hilfe'),
    verhalten: pick('verhalten'), p2_verhalten: pick('p2_verhalten'),
    besonderheiten: pick('besonderheiten'), p2_besonderheiten: pick('p2_besonderheiten'),
    p2_diagnosen: pick('p2_diagnosen'),
    einkaufWer: pick('einkaufWer'), ausstattung: pick('ausstattung'), familieWo: pick('familieWo'),
  }));

  // Startdatum beim Ändern (Martin 25.09.): Auf einem anderen Gerät (kein
  // lokaler Entwurf) war das Feld leer und musste neu gewählt werden. Einmal
  // aus dem zuletzt abgesendeten Formular vorbelegen, nur wenn leer und das
  // Datum nicht schon vorbei ist, sonst wählt der Kunde neu.
  const startVorbelegt = useRef(false);
  useEffect(() => {
    if (startVorbelegt.current) return;
    const tag = kalenderTag(gewaehlterStart);
    if (!tag || tag < localTodayIso()) return;
    startVorbelegt.current = true;
    setPatient(p => (p.startDate ? p : { ...p, startDate: tag }));
  }, [gewaehlterStart]);

  const zwei = patient.anzahl === '2';
  // Schon abgeschickt (lokal oder laut mamamia aktiv) → nur Angaben ändern: kein erneutes
  // „Bewerbungen erhalten", kein Satz über dem Knopf (Review 25.09.).
  // `hasFinalSave` allein reicht nicht: Die erste Änderung überschreibt den
  // lokalen Vermerk mit `_isDraft: true` (Review 25.09.).
  const nurAenderung = hasFinalSave || !!schonAbgesendet || (mmCustomer?.status != null && mmCustomer.status !== 'draft');
  // Antwort als Text; die neuen Fragen (12/2026) fehlen in alten Entwürfen.
  const a = (k: keyof PatientForm): string => (patient[k] as string | undefined) ?? '';
  const personen = zwei ? [0, 1] : [0];
  const geschlechtOffen = personen.some(i => !a(feldVon(i, 'geschlecht')));
  const nameVon = personName;
  // „Nacht“ hat auf der Seite „Pflegebedarf“ nur dann einen Abschnitt, wenn dort etwas zu beantworten ist.
  const nachtZeigen = nachtOffen(patient);
  const letzterSchritt = step === S_WUNSCH;
  // 13.11.2026: Formularkopf über der Karte, Personenzahl oben in der Karte, weniger Linien (Martin: „das mit den Strichen wirkt
  // so, als wäre das Formular noch unterteilt“). „Weiter“ und Fortschrittsbalken grün wie der Knopf in „So geht es weiter“
  // (Martin auf „Soll der Button auch grün sein?“: „gefühlt würde ich das quasi gleich machen“), die Spur des Balkens beige.
  const personenImKopf = schlicht && !!kopf?.aussen;
  // Minimal-Einstieg (Registry #147, Martin 08.11.: „beim ersten … deutlich kleiner machen, damit man sofort den Button sieht und
  // sieht, dass das jetzt weitergeht … vielleicht nur eine Frage dort. Und dann geht es halt eben zur nächsten und dann kommt
  // der Fragebogen“): erste Seite mit EINER Frage zum Antippen, ohne Schrittzeile; nach der Antwort geht es von selbst weiter.
  // Die Frage ist das Geschlecht, beim Ehepaar je Person; wer die Person für den Kunden ist, fragt die Beraterin (Martin 09.12.2026).
  // Grund: 22 von 34 echten Anfragen fingen das Formular nie an, wer anfing, wurde zu 83 % fertig (Auswertung 03.09.2026).
  // Schon beantwortet → keine Seite.
  const einstiegSeite = useRef(schlicht && geschlechtOffen).current;
  const [einstieg, setEinstieg] = useState(einstiegSeite);
  const einstiegAktiv = schlicht && einstieg;

  // userDirty — set ONLY by user-driven setPatient (set() / ChipSelect
  // onChange wrappers below). Programmatic merges (mm-rehydrate) leave
  // this false, so they don't masquerade as "user is editing".
  //
  // Why: previously we treated every render as potentially user-edited
  // and autosaved the patient state with _isDraft=true. That wrote a
  // pristine snapshot to localStorage on first mount (before mmCustomer
  // arrived), then flagged it as a draft — blocking the subsequent
  // mm-rehydrate from filling Geschlecht / Pflegegrad / etc., because
  // the rehydrate refused to overwrite "user-edited" data.
  const userDirty = useRef(false);

  // updatePatient — wrap setPatient for user actions. Never call this
  // from programmatic effects.
  // Bug #13h: any user-driven edit reverts saved → false so the form
  // again shows "Unvollständig / Bitte ergänzen" until next Save click.
  // Pre-Bug-#13h the chevron click handler stomped saved=false unconditionally
  // — peeking the form (without editing) reset state and triggered autosave
  // with `_isDraft: true`, breaking refresh persistence.
  const updatePatient = (updater: (prev: PatientForm) => PatientForm) => {
    userDirty.current = true;
    setSaved(false);
    // Abwertung EXPLIZIT nach oben melden — der saved-Effekt oben propagiert
    // bewusst nur Aufwertungen (siehe Kommentar dort). Eine Bearbeitung ist
    // der einzige legitime Weg von „Vollständig" zurück zu „Unvollständig".
    onPatientSaved?.(false);
    setPatient(prev => {
      const next = updater(prev);
      for (const k of Object.keys(next) as (keyof PatientForm)[]) if (next[k] !== prev[k]) geaendert.current.add(k as string);
      return next;
    });
  };

  // Re-hydrate patient state when mmCustomer arrives async (after the
  // initial render with mmCustomer=null). Skip cases:
  //   - answers the customer changed (`geaendert`: draft + this visit) —
  //     never stomped. Until 09.12.2026 one click skipped the whole merge.
  //   - already merged for this customer.id (fingerprint guard).
  //
  // Per-field merge fills blanks AND known-default seed values
  // (Rollstuhlfähig / Nein / Ehepartner/in / "3" pure-digit pflegegrad),
  // so Mamamia's "Pflegegrad 3" correctly replaces the calculator's
  // "3" stub.
  const mmMergedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!mmCustomer) return;
    if (mmMergedFor.current === mmCustomer.id) return;
    const fresh = mapMamamiaCustomerToPatientForm(mmCustomer);
    mmMergedFor.current = mmCustomer.id;
    setPatient(prev => {
      const next = { ...prev };
      let changed = false;
      for (const [k, v] of Object.entries(fresh)) {
        if (v == null || v === '') continue;
        // Registry #196: what the customer changed (draft or this visit) stays; the rest merges even after a first click.
        if (geaendert.current.has(k) && !NUR_BERATERIN.includes(k)) continue;
        const cur = (prev as unknown as Record<string, string | undefined>)[k];
        // Registry #196: a copy of an earlier save, or a draft answer the customer did not change, gives way to Mamamia.
        const isDefault = hasFinalSave
          || (entwurf && !geaendert.current.has(k))
          || NUR_BERATERIN.includes(k)
          || (cur === '' || cur == null)
          || (k === 'mobilitaet' && cur === 'Rollstuhlfähig')
          || (k === 'nacht' && cur === 'Nein')
          || (k === 'haushalt' && cur === 'Ehepartner/in')
          // calculator prefill stores raw digit "3"; Mamamia "Pflegegrad 3"
          // is the proper UI label — let it win over the bare digit.
          // Both Person 1 and Person 2 (couple flow) get the digit-only
          // prefill from the calculator — pre-2026-05-05 we only handled
          // pflegegrad and Person 2 stayed at raw "4" while Person 1 was
          // upgraded to "Pflegegrad 4".
          || ((k === 'pflegegrad' || k === 'p2_pflegegrad') && /^\d$/.test(cur ?? ''));
        if (isDefault) {
          (next as unknown as Record<string, string>)[k] = v as string;
          changed = true;
        }
      }
      // What Mamamia does not give back for an advisor-only question is unknown, not the older copy's answer.
      for (const k of NUR_BERATERIN) {
        const v = (fresh as Record<string, string | undefined>)[k];
        const rec = next as unknown as Record<string, string | undefined>;
        if ((v == null || v === '') && rec[k]) { rec[k] = ''; changed = true; }
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mmCustomer?.id]);

  // Autosave draft on every patient field change so a user who navigates
  // away mid-form (close tab / refresh / back-to-step-1) sees their
  // existing answers when they return — instead of starting from the
  // prefill again. Only writes when the user has actually edited
  // something; pristine state never reaches localStorage (which avoided
  // the previous bug where mount-time autosave shadowed mm-rehydrate).
  const initialMountRef = useRef(true);
  useEffect(() => {
    if (!storageKey) return;
    if (initialMountRef.current) { initialMountRef.current = false; return; }
    if (!userDirty.current && !saved) return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ ...patient, _isDraft: !saved, ...(saved ? {} : { _geaendert: [...geaendert.current], _stand: new Date().toISOString() }) }),
      );
    } catch (err) {
      // iOS Private Mode / volle Quota: Entwurf kann lokal nicht gehalten
      // werden — nicht crashen; der echte Save geht ohnehin zum Server.
      console.warn('Draft konnte nicht lokal gespeichert werden:', err);
    }
  }, [patient, storageKey, saved]);

  // Registry #196: the parent may unmount the form on success before the effect above runs, so mark the copy final here.
  const alsFertigMerken = (stand: PatientForm) => {
    geaendert.current = new Set();
    if (!storageKey) return;
    try { localStorage.setItem(storageKey, JSON.stringify({ ...stand, _isDraft: false })); } catch { /* mamamia holds the save */ }
  };

  // ── Pflegesituation 12/2026: Folgen einer Antwort ──────────────────────────────────────────────────────────────────────
  const setze = (k: keyof PatientForm, v: string) => updatePatient(p => mit(p, { [k]: v } as Werte));

  // Was die Beraterin dazu aufnimmt (wie genau gehoben wird, Alltag bei Demenz, Hilfe in der Nacht), hängt an einer Antwort
  // des Kunden. Passt es nicht mehr dazu, geht es mit, damit kein Text zu einer überholten Antwort an mamamia geht.
  const ohneUeberholtes = (p: PatientForm, i: number): PatientForm => {
    const w = (f: PersonFeld) => (p[feldVon(i, f)] as string | undefined) ?? '';
    return mit(p, {
      ...(hebenAus(w('transfer')) === w('heben') ? {} : { [feldVon(i, 'transfer')]: '' }),
      ...(istAuffaellig(w('demenz')) ? {} : { [feldVon(i, 'verhalten')]: '' }),
      ...(w('nacht') === '' || w('nacht') === 'Nein' ? { [feldVon(i, 'nachtDetail')]: '' } : {}),
    } as Werte);
  };
  const waehle = (i: number, f: PersonFeld, v: string) =>
    updatePatient(p => ohneUeberholtes(mit(p, { [feldVon(i, f)]: v } as Werte), i));

  // Wer ohne Hilfe läuft, wird nicht nach dem Heben gefragt.
  const waehleMobilitaet = (i: number, v: string) =>
    updatePatient(p => ohneUeberholtes(mit(p, {
      [feldVon(i, 'mobilitaet')]: v,
      ...(nichtMobil(v) ? {} : { [feldVon(i, 'heben')]: '' }),
    } as Werte), i));

  const uebernehme = () => {
    updatePatient(p => ohneUeberholtes(mit(p, Object.fromEntries(
      UEBERNEHMEN.map(k => [feldVon(1, k), (p[feldVon(0, k)] as string | undefined) ?? '']),
    ) as Werte), 1));
  };

  // PLZ-Lookup wie im SA-Kundenformular: ab 4 Ziffern echte Orte aus der
  // mamamia-Ortsdatenbank vorschlagen; Auswahl füllt PLZ + Ort verifiziert.
  // Der Lookup ist reiner Komfort — schlägt er fehl, bleibt Freitext gültig
  // (der Mapper klärt die location_id ohnehin nochmal beim Speichern).
  const [plzSuggestions, setPlzSuggestions] = useState<Array<{ zip: string; city: string }>>([]);
  const [plzVerified, setPlzVerified] = useState(false);
  const plzLookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Laufende Nummer der Ortssuche: ein spät eintreffendes älteres Ergebnis darf
  // weder die Liste noch (schlimmer) per Auto-Pick das Feld überschreiben.
  const plzLookupSeq = useRef(0);
  // Ortssuche nicht erreichbar (Debounce-catch ODER Save-Wall). Reine Meldung,
  // KEINE Sperre: sonst hinge ein Kunde, der „76229 Karlsruhe" aus der Liste
  // gewählt hat, an einem kurzen Proxy-Aussetzer fest. Der Wall prüft ohnehin
  // bei jedem Speichern (Registry #65).
  const [lookupFehler, setLookupFehler] = useState(false);
  // 5-stellige PLZ, Mamamia antwortete mit [] — dann ist „aus der Liste wählen"
  // eine Aufforderung ins Leere; das wissen wir schon im Debounce.
  const [keinTreffer, setKeinTreffer] = useState(false);
  // Ortsname ohne volle PLZ getippt, die Suche kennt ihn nicht (Stadtteile stehen nicht in der Ortsliste).
  const [keinOrt, setKeinOrt] = useState(false);
  // PLZ, die der Save-Wall abgelehnt hat. `null` (nicht ''), sonst gälte ein
  // leeres Feld als abgelehnt.
  const [abgelehntePlz, setAbgelehntePlz] = useState<string | null>(null);

  const pickPlz = (o: { zip: string; city: string }) => {
    updatePatient(p => ({ ...p, plz: o.zip, ort: o.city }));
    setOrtQuery(`${o.zip} ${o.city}`);
    setPlzVerified(true);
    setPlzSuggestions([]);
  };

  // EIN Feld für PLZ ODER Ort (Martin, 11.08.: „das müsste doch nur ein Feld
  // sein"). Vorher zwei getrennte Eingaben, und die Suche hing allein am
  // PLZ-Feld — wer den Ortsnamen tippte, bekam keinen Vorschlag. Jetzt nimmt
  // dieselbe mamamia-Ortsdatenbank beides entgegen; die Auswahl füllt PLZ und
  // Ort gemeinsam, denn `location_id` hängt an der PLZ (ohne sie bleibt der
  // Kunde `draft`).
  const [ortQuery, setOrtQuery] = useState('');

  // Eigene Funktion, weil die Liste nicht nur beim Tippen gebraucht wird: seit
  // die Auswahl aus ihr Pflicht ist (Registry #65), muss sie auch beim Fokus
  // zurückkommen — `onBlur` räumt sie ab, und wer danebengeklickt hat, stünde
  // sonst vor leerem Feld und der Aufforderung, aus einer Liste zu wählen.
  const runLookup = async (q: string) => {
    const digits = q.replace(/\D/g, '').slice(0, 5);
    // Bei voller PLZ mit der PLZ suchen, nicht mit dem Rohtext: eine eingefügte
    // Adresse („50321 Brühl") fände sonst nichts.
    const term = digits.length === 5 ? digits : q.trim();
    // Der Wächter sass bis Registry #65 VOR dem Timer. Er muss mit hier herein,
    // sonst schickt ein Fokus ins leere Feld `search: ''` — der Proxy reicht
    // den leeren String weiter und der Kunde bekäme die ersten Katalogeinträge
    // als „Vorschläge".
    if (term.length < 3) { setPlzSuggestions([]); return; }
    const seq = ++plzLookupSeq.current;
    // Ohne mamamia-Verbindung (lokale Vorschau) liefert der Lookup nichts —
    // dort ein paar echte Orte, damit die Liste überhaupt beurteilbar ist.
    // Greift NUR wenn `mamamiaEnabled` false ist, also nie im Betrieb.
    if (!mamamiaEnabled) {
      const demo = [
        { zip: '25524', city: 'Itzehoe' }, { zip: '25541', city: 'Brunsbüttel' },
        { zip: '25551', city: 'Hohenlockstedt' }, { zip: '25554', city: 'Wilster' },
        { zip: '80331', city: 'München' }, { zip: '80333', city: 'München' },
        { zip: '10115', city: 'Berlin' }, { zip: '20095', city: 'Hamburg' },
      ].filter(o => o.zip.startsWith(term) || o.city.toLowerCase().startsWith(term.toLowerCase()));
      setPlzSuggestions(demo.slice(0, 8));
      setKeinOrt(digits.length < 5 && /[a-zA-ZäöüÄÖÜß]/.test(q) && demo.length === 0);
      return;
    }
    try {
      const r = await callMamamia<{
        LocationsWithPagination: { data: Array<{ id: number; location: string; zip_code: string; country_code: string }> };
      }>('searchLocations', { search: term, limit: 12, page: 1 });
      const seen = new Set<string>();
      const opts = (r.LocationsWithPagination?.data ?? [])
        .filter(l => l.country_code === 'DE' && l.location && l.zip_code)
        .map(l => ({ zip: l.zip_code, city: l.location }))
        .filter(o => { const k = `${o.zip} ${o.city}`; if (seen.has(k)) return false; seen.add(k); return true; })
        .slice(0, 8);
      // Vergleich VOR pickPlz — ein verspätetes Ergebnis darf das Feld nicht
      // umschreiben, nicht nur die Liste.
      if (seq !== plzLookupSeq.current) return;
      // Beide Flaggen ZUWEISEN, nicht nur setzen: sonst könnte der Fokus-Pfad
      // einen Zustand, den er selbst gesetzt hat, nie wieder aufheben.
      setLookupFehler(false);
      setKeinTreffer(digits.length === 5 && opts.length === 0);
      setKeinOrt(digits.length < 5 && /[a-zA-ZäöüÄÖÜß]/.test(q) && opts.length === 0);
      // Auto-Pick nur, wenn der Kunde die blosse PLZ getippt hat. Bei
      // „50321 Brühl" zeigen wir den Vorschlag, damit das Löschen einzelner
      // Zeichen das Feld nicht sofort wieder zurückschnappen lässt.
      if (digits.length === 5 && opts.length === 1 && !/[a-zA-ZäöüÄÖÜß]/.test(q)) { pickPlz(opts[0]); return; }
      setPlzSuggestions(opts);
    } catch {
      if (seq !== plzLookupSeq.current) return;
      // Bis Registry #65 wurde hier still die Liste geleert. Seit die Auswahl
      // Pflicht ist, wäre Schweigen die Aufforderung, aus einer Liste zu
      // wählen, die es nicht gibt (Święta zasada nr 1).
      setPlzSuggestions([]);
      setLookupFehler(true);
    }
  };

  const onOrtInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setOrtQuery(q);
    const digits = q.replace(/\D/g, '').slice(0, 5);
    // `ort` wird beim Tippen von Ziffern GELEERT (früher: alter Wert behalten).
    // Nur so bedeutet „5-stellige PLZ und `ort` gefüllt" wirklich „aus der
    // Vorschlagsliste gewählt (oder aus Mamamia vorbefüllt)" — sonst reichte
    // „Karlsruhe" tippen, dann „50348", um mit einem erfundenen Paar
    // durchzukommen (Registry #65).
    updatePatient(p => ({ ...p, plz: digits, ort: /\d/.test(q) ? '' : q.trim() }));
    setPlzVerified(false);
    setLookupFehler(false);
    setKeinTreffer(false);
    setKeinOrt(false);
    if (plzLookupTimer.current) clearTimeout(plzLookupTimer.current);
    plzLookupTimer.current = setTimeout(() => { void runLookup(q); }, 300);
  };

  // Welche Pflichtfelder fehlen — statt nur „vollständig ja/nein".
  // Der Weiter-Button war bis 11.08. ein stiller No-op: kein `disabled`, aber
  // grau, und bei unvollständigem Schritt passierte schlicht NICHTS. Kein
  // Hinweis, welches Feld fehlt; auf Touch nicht einmal ein Hover, der die
  // Sperre andeutet. (Beim Prüfen bin ich zweimal selbst hängengeblieben.)
  // Startwahl wie in der CG-App (StartWahl.tsx): ein schon gespeichertes Datum erscheint als „Ab einem Datum“.
  const [startWahl, setStartWahl] = useState<StartWahlSchluessel | ''>(() => (patient.startDate ? 'datum' : ''));

  // Kurznamen für den Hinweis über dem Knopf („… fehlt“); Fragen je Person ohne Präfix, der Name der Person kommt dazu.
  const FIELD_LABELS: Record<string, string> = {
    anzahl: 'Anzahl zu betreuender Personen',
    geschlecht: 'Geschlecht', geburtsjahr: 'Geburtsjahr',
    mobilitaet: 'Mobilität', heben: 'Heben erforderlich',
    demenz: 'Angabe zum Gedächtnis', nacht: 'Angabe zur Nacht',
    plz: 'Einsatzort', wohnungstyp: 'Wohnform', urbanisierung: 'Lage', unterbringung: 'Unterkunft',
    wunschGeschlecht: 'Gewünschtes Geschlecht', fuehrerschein: 'Führerschein',
    startDate: 'Startdatum',
    phone: 'Telefonnummer',
  };

  // Der angezeigte Feldtext — eine Quelle für `value`, `onFocus` und den
  // Hinweis, damit die drei nicht auseinanderlaufen.
  const einsatzortFeldWert =
    ortQuery || (patient.plz || patient.ort ? `${patient.plz} ${patient.ort}`.trim() : '');

  const einsatzortStand = {
    plz: patient.plz,
    ort: patient.ort,
    eingabe: einsatzortFeldWert,
    lookupFehler,
    keinTreffer,
    keinOrt,
    abgelehnt: abgelehntePlz !== null && patient.plz === abgelehntePlz,
  };
  const einsatzortFehler = einsatzortHinweis(einsatzortStand);

  const missingFields = (s: number): string[] => {
    const m: string[] = [];
    // Die neuen Pflichtfragen (12/2026) gelten vor dem ersten Absenden. Wer schon abgesendet hat und nur etwas ändert,
    // bleibt nicht an Fragen hängen, die es bei seinem Absenden noch nicht gab.
    const neuPflicht = !nurAenderung;
    // Reihenfolge wie auf der Seite: der Hinweis über dem Knopf nennt die Felder in dieser Folge.
    if (s === S_PERSON) {
      if (!patient.anzahl) m.push('anzahl');
      personen.forEach(i => {
        // SA-Linie (Martin, 2026-07-08): nur aktivierungsrelevante Felder
        // blockieren — Geburtsjahr/Pflegegrad sind wie im SA-Wizard optional.
        if (a(feldVon(i, 'geschlecht')) === '') m.push(feldVon(i, 'geschlecht'));
        // Geburtsjahr bleibt optional. Seit es ein Zahlenfeld ist (24.09.), hält
        // nur ein angefangenes oder unmögliches Jahr den Schritt auf — sonst
        // ginge „19" oder „1492" an mamamia (dort still verworfen).
        if (!geburtsjahrGueltig(a(feldVon(i, 'geburtsjahr')))) m.push(feldVon(i, 'geburtsjahr'));
      });
    }
    if (s === S_PFLEGE) {
      personen.forEach(i => {
        const mob = a(feldVon(i, 'mobilitaet'));
        if (mob === '') m.push(feldVon(i, 'mobilitaet'));
        // „Heben erforderlich?“ nur bei Personen, die nicht ohne Hilfe laufen; sonst gilt Nein (`mitAbgeleitetenFeldern`).
        else if (nichtMobil(mob) && !a(feldVon(i, 'heben'))) m.push(feldVon(i, 'heben'));
        if (a(feldVon(i, 'demenz')) === '') m.push(feldVon(i, 'demenz'));
        if (nachtZeigen && a(feldVon(i, 'nacht')) === '') m.push(feldVon(i, 'nacht'));
      });
    }
    if (s === S_ZUHAUSE) {
      // `haushalt` ist read-only (kommt aus dem Angebot) — NIE prüfen, sonst
      // Deadlock bei fehlendem Wert.
      // Einsatzort: nicht „nicht leer", sondern „auflösbar" (Registry #65).
      // `lookupFehler` bleibt hier bewusst AUSSEN vor — er ist eine Meldung,
      // keine Sperre: er soll niemanden festhalten, der nichts falsch gemacht
      // hat, und zu schützen gibt es nichts, weil der Save-Wall die PLZ bei
      // jedem Speichern erneut prüft.
      if (einsatzortHinweis({ ...einsatzortStand, lookupFehler: false }) !== null) m.push('plz');
      (['urbanisierung','wohnungstyp'] as const).forEach(k => { if (patient[k] === '') m.push(k); });
      if (neuPflicht && patient.unterbringung === '') m.push('unterbringung');
    }
    if (s === S_WUNSCH) {
      if (patient.startDate === '') m.push('startDate');
      // Rückrufnummer immer Pflicht (Martin, 17.09.: „muss auf jeden Fall
      // vorhanden sein") — vorbelegt aus Rechner oder mamamia, hier zu prüfen
      // oder zu ergänzen; ohne sie kann das Team nicht nachfassen (Registry #76).
      if (!isPlausibleGermanPhone(patient.phone)) m.push('phone');
      (['wunschGeschlecht','fuehrerschein'] as const).forEach(k => { if (patient[k] === '') m.push(k); });
    }
    return m;
  };

  // Offene Angaben des aktuellen Schritts — live, damit Rahmen und Hinweis
  // verschwinden, sobald der Kunde das Feld ausfüllt (vorher blieb die
  // Meldung stehen, bis er erneut „Weiter" drückte).
  const offen = fehlerZeigen ? missingFields(step) : [];

  // Fehler direkt am Feld. Chips brauchen keinen Feldnamen — der steht
  // darüber; Eingabefelder sagen, was genau nicht stimmt.
  const fehlerFuer = (k: string): string | undefined => {
    if (!fehlerZeigen) return undefined;
    // Der Einsatzort zeigt auch den Suchfehler, der nicht sperrt (s. o.).
    if (k === 'plz') return einsatzortFehler ?? undefined;
    if (!offen.includes(k)) return undefined;
    if (k === 'geburtsjahr' || k === 'p2_geburtsjahr') return `Bitte ein Jahr zwischen ${GEBURTSJAHR_MIN} und ${GEBURTSJAHR_MAX} wählen`;
    // Startwahl (Minimal-Einstieg): ohne Wahl wie bei allen Auswahlen, bei „Ab einem Datum“ ohne Tag wie bisher.
    if (k === 'startDate') return schlicht && startWahl !== 'datum' ? 'Bitte eine Antwort wählen' : 'Bitte ein Datum wählen. Eine Schätzung reicht.';
    if (k === 'phone') {
      return patient.phone.trim() ? 'Die Nummer ist zu kurz oder zu lang. Bitte prüfen.' : 'Bitte eine Telefonnummer eintragen';
    }
    return 'Bitte eine Antwort wählen';
  };

  // Beim Ehepaar steht dabei, wen die Frage betrifft — sonst stünde „Geschlecht, Geschlecht" im Hinweis.
  const feldName = (k: string) => {
    const basis = k.replace(/^p2_/, '');
    const label = FIELD_LABELS[basis] ?? k;
    return zwei && JE_PERSON.has(basis) ? `${label} (${nameVon(k.startsWith('p2_') ? 1 : 0)})` : label;
  };
  // Kurzfassung über den Knöpfen: „Geschlecht fehlt" statt „1 Angabe fehlt"
  // (GPT-5-Prüfung 24.09.). Tippen springt zum Feld.
  const navHinweis = (() => {
    if (!fehlerZeigen) return null;
    // Suchfehler beim Einsatzort sperrt nicht, soll aber gesehen werden.
    // Nur im Schritt, in dem der Einsatzort steht (Prüfung 09.11.2026: nach einer Korrektur in einem anderen Schritt stand hier
    // der Postleitzahl-Hinweis, und Tippen darauf bewirkte nichts; so auch im Live-Stand).
    if (offen.length === 0) return step === S_ZUHAUSE ? einsatzortFehler : null;
    if (offen.length === 1 && offen[0] === 'plz' && einsatzortFehler) return einsatzortFehler;
    const kurz = (k: string) => {
      if (k === 'geburtsjahr' || k === 'p2_geburtsjahr') return `${feldName(k)} prüfen`;
      if (k === 'phone' && patient.phone.trim()) return `${feldName(k)} prüfen`;
      return `${feldName(k)} fehlt`;
    };
    return offen.length === 1
      ? kurz(offen[0])
      : `${offen.length} Angaben offen: ${offen.map(feldName).join(', ')}`;
  })();

  // Schritt-Tracking (einmal je Schritt/Sitzung): endlich sichtbar, WO im
  // Patientenbogen die Abbrüche passieren (lead_events → Dashboard/Report).
  const trackedSteps = useRef<Set<number>>(new Set());
  const trackStep = (s: number) => {
    if (!lead?.token || trackedSteps.current.has(s)) return;
    trackedSteps.current.add(s);
    reportLeadEvent(lead.token, 'patient_form_step', { step: s });
  };

  const inputCls =
    `w-full min-h-[48px] rounded-[14px] ${schlicht ? 'border' : 'border-[1.5px]'} border-pm-chip bg-white px-3.5 py-3 text-pm-ink ` +
    (schlicht ? 'text-[16.5px] placeholder:text-pm-muted ' : 'text-[16px] placeholder:text-pm-mute ') +
    'focus:outline-none focus:border-pm-taupe focus:ring-2 focus:ring-pm-taupe/15 transition-colors';
  const inputFehlerCls = schlicht ? ' !border-pm-error ring-1 ring-pm-error' : ' !border-pm-error';

  // Desktop: the phone-frame div (#portal-scroll-container) is the scroller.
  // Mobile: that div has no overflow, so `window` is the actual scroller.
  // Scroll both — each is a harmless no-op where it doesn't apply.
  // Used for the final save: jump to the very top of the page („Ihre Suche läuft“).
  // Erst NACH dem Umbau der Seite und ohne Animation (Registry #102, Martin 28.09.: „wenn ich das speichere, dann
  // lande ich unten und nicht oben“): Nach dem Absenden klappt das Formular zu und die Seite wird kürzer als die
  // Stelle, an der der Kunde steht. Safari/WebKit brach das weiche Scrollen dann ab und blieb am neuen Seitenende
  // (gemessen: 3.180 von 3.180 px; Chrome kam oben an). setTimeout statt rAF wie bei `zumErstenFehler`: nach einem
  // await sind wir in keinem diskreten Event, rAF kann dem Commit zuvorkommen.
  const scrollPortalToTop = () => {
    setTimeout(() => {
      document.getElementById('portal-scroll-container')?.scrollTo({ top: 0 });
      window.scrollTo({ top: 0 });
    }, 60);
  };

  // Step changes (open form / Weiter / Zurück) scroll to the top of the
  // patient form, not the page top. scrollIntoView picks the right scroller
  // (phone-frame on desktop, window on mobile); `scroll-mt-16` on the form
  // wrapper keeps it clear of the sticky portal nav.
  const patientFormRef = useRef<HTMLDivElement>(null);
  const scrollToFormTop = () => {
    setTimeout(() => {
      patientFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };
  // Zum ersten roten Feld — nach dem Render, damit die Rahmen schon stehen.
  // setTimeout statt rAF: nach einem await oder einem Schrittwechsel sind wir
  // in keinem diskreten Event, rAF kann dem Commit zuvorkommen.
  const zumErstenFehler = () => {
    setTimeout(() => {
      patientFormRef.current
        ?.querySelector('[data-invalid="1"]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  // Sichtbarkeit melden (s. Prop `onImBlick`, zurück seit Registry #102).
  useEffect(() => {
    const el = patientFormRef.current;
    if (!el || !onImBlick || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(entries => onImBlick(entries.some(e => e.isIntersecting)));
    io.observe(el);
    return () => { io.disconnect(); onImBlick(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientOpen]);

  const zurueck = () => {
    setFehlerZeigen(false);
    setStep(Math.max(S_PERSON, step - 1));
    scrollToFormTop();
  };

  // Kernmessung (Registry #144): Sieht der Kunde nach einem gestoppten „Weiter“ das rote Feld?
  const pruefeHinweisImBild = (schritt: number) => {
    window.setTimeout(() => {
      const feld = patientFormRef.current?.querySelector('[data-invalid="1"]');
      const r = feld?.getBoundingClientRect();
      const im_bild = !!r && r.top + r.height / 2 >= 0 && r.top + r.height / 2 <= window.innerHeight;
      onMesspunkt?.('hinweis_im_bild', { schritt, im_bild });
    }, 1000);
  };

  const weiter = () => {
    if (missingFields(step).length === 0) {
      if (letzterSchritt) return;
      const naechster = step + 1;
      setFehlerZeigen(false);
      trackStep(naechster); setStep(naechster); scrollToFormTop();
      return;
    }
    // Kein `disabled` und kein stummes Nichts: Felder rot, Kurzfassung über
    // den Knöpfen, Sprung zum ersten offenen Feld.
    onMesspunkt?.('weiter_blockiert', { schritt: step, offen: missingFields(step), vor_speichern: !nurAenderung });
    setFehlerZeigen(true);
    zumErstenFehler();
    pruefeHinweisImBild(step);
  };

  const speichern = async () => {
    if (isSaving) return;
    // „Speichern" ist immer aktiv (Martin, 24.09.): Tippen zeigt, was fehlt,
    // und springt zum ersten offenen Schritt und Feld. Vorher war der Knopf
    // still ausgegraut, wenn auf einem früheren Schritt etwas fehlte.
    const ersterOffener = SEITEN.find(i => missingFields(i).length > 0);
    if (ersterOffener !== undefined) {
      onMesspunkt?.('weiter_blockiert', {
        schritt: step, offen: SEITEN.flatMap(i => missingFields(i)), vor_speichern: !nurAenderung,
      });
      setFehlerZeigen(true);
      // Die erste Frage steht im Minimal-Einstieg auf ihrer eigenen Seite.
      if (ersterOffener === S_PERSON && schlicht && einstiegSeite && geschlechtOffen) setEinstieg(true);
      setStep(ersterOffener);
      zumErstenFehler();
      pruefeHinweisImBild(ersterOffener);
      return;
    }
    const versuch = ++speicherVersuch.current;
    const speicherStart = Date.now();
    onMesspunkt?.('speichern_gestartet', { versuch, vor_speichern: !nurAenderung });
    const speicherAntwort = (ergebnis: NonNullable<LeadEventMetadata['ergebnis']>, fehler_art?: LeadEventMetadata['fehler_art']) =>
      onMesspunkt?.('speichern_antwort', {
        versuch, ergebnis, ...(fehler_art ? { fehler_art } : {}), dauer_ms: Date.now() - speicherStart, vor_speichern: !nurAenderung,
      });
    // Hier stand bis Registry #65 ein `_isDraft:false` VOR dem
    // Speichern — nach einem abgelehnten Save las der Reload
    // „Vollständig", obwohl in Mamamia nichts steht. Ersatzlos
    // gestrichen: der Autosave-Effekt schreibt `_isDraft:!saved`
    // ohnehin bei jeder Änderung von `saved`, also false erst
    // nach Erfolg.
    // ── Save flow ─────────────────────────────────────
    // Previously we collapsed the form and flipped
    // patientSaved BEFORE the Mamamia round-trip — the
    // customer could then click "Einladen" while Mamamia
    // still had a half-populated profile (job_description
    // missing), which made StoreRequest reject the
    // invite. Now: button stays disabled, form stays
    // visible, gate stays closed until updateCustomer
    // resolves. On error: form re-opens, gate stays
    // closed, parent shows a toast.
    // Startwahl (Martin 10.11.2026: „immer den ersten Wert“ ab heute): beim Speichern frisch rechnen, falls der Tab seit dem Tipp
    // über Nacht offen war. Nach einem Neuladen steht die Wahl als „Ab einem Datum“ da, dann bleibt das gespeicherte Datum.
    const frischerStart = startWahl && startWahl !== 'datum' ? startDatumAus(startWahl) : null;
    // Dazu „Heben erforderlich?“ = Nein für Personen, die ohne Hilfe laufen (die Frage zum Aufstehen stellt sich ihnen nicht).
    const zuSpeichern = mitAbgeleitetenFeldern(
      frischerStart && frischerStart !== patient.startDate ? { ...patient, startDate: frischerStart } : patient,
    );
    if (zuSpeichern !== patient) setPatient(zuSpeichern);
    if (mamamiaEnabled && onSaveToMamamia) {
      setIsSaving(true);
      try {
        await onSaveToMamamia(zuSpeichern);
        alsFertigMerken(zuSpeichern);
        speicherAntwort('ok');
        setSaved(true);
        setPatientOpen(false);
        onPatientSaved?.(true);
        onAbgesendet?.(nurAenderung);
        scrollPortalToTop();
      } catch (err) {
        // Parent already toasted; keep form open so the
        // customer can retry without re-entering data.
        setPatientOpen(true);
        const m = err instanceof Error ? err.message : '';
        if (m.startsWith('EINSATZORT')) speicherAntwort('einsatzort');
        else speicherAntwort('fehler', /401|unauthor|unauthenticated|token/i.test(m) ? 'zugang' : /network|fetch|load failed|timeout|abort/i.test(m) ? 'netz' : 'sonst');
        if (!m.startsWith('EINSATZORT')) {
          console.error('UpdateCustomer failed:', err);
        } else {
          // Der Einsatzort steht im Schritt „Wohnen“,
          // „Speichern" im letzten — ohne Rücksprung sieht der Kunde
          // gar nichts und klickt wieder (Registry #65).
          // Die Meldung selbst entsteht im nächsten Render aus
          // lookupFehler/abgelehntePlz (einsatzortFehler).
          if (m === 'EINSATZORT_LOOKUP') setLookupFehler(true);
          else if (m.startsWith('EINSATZORT:') && m.slice(11) === patient.plz) setAbgelehntePlz(m.slice(11));
          setStep(S_ZUHAUSE);
          setFehlerZeigen(true);
          zumErstenFehler();
        }
      } finally {
        setIsSaving(false);
      }
    } else {
      // Mamamia disabled (e.g. local dev) — fall back to
      // the old immediate-collapse path.
      speicherAntwort('ohne_verbindung');
      alsFertigMerken(zuSpeichern);
      setSaved(true);
      setPatientOpen(false);
      onPatientSaved?.(true);
      onAbgesendet?.(nurAenderung);
      scrollPortalToTop();
    }
  };

  // Werte aus dem Kostenrechner (bestimmen den Preis) — fest, mit Schloss.
  // Tippen erklärt, warum; vorher war das ein 14-px-Info-Knopf neben dem Label.
  // Minimal-Einstieg (Martin 09.11.2026: „zu klein und teilweise zu viel“): der feste Wert steht rechts in der Zeile der Frage,
  // ohne Kasten über die ganze Breite und ohne die Zeile „Aus Ihrem Kostenrechner übernommen“; der Tipp erklärt wie bisher.
  const festHinweis = (key: string) => (priceInfo === key
    ? 'Diese Angabe bestimmt den Preis. Ändern kann sie Ihre Beraterin, dann schicken wir Ihnen ein neues Angebot.'
    // 13.11.2026 (Martin: „Kein Mensch weiß, was ein Kostenrechner ist … aus Ihren Angaben … vorherigen Angaben übernommen“).
    : 'Aus Ihren bisherigen Angaben übernommen');
  const festWert = (key: string, wert: ReactNode) => schlicht ? (
    <button
      type="button"
      onClick={() => setPriceInfo(priceInfo === key ? null : key)}
      aria-expanded={priceInfo === key}
      className="-my-2 flex min-h-[44px] items-center gap-2 text-left text-[17px] font-semibold text-pm-ink"
    >
      <span>{wert}</span>
      <Lock className="w-4 h-4 flex-none text-pm-muted" aria-hidden="true" />
    </button>
  ) : (
    <>
      <button
        type="button"
        onClick={() => setPriceInfo(priceInfo === key ? null : key)}
        aria-expanded={priceInfo === key}
        className="w-full min-h-[48px] rounded-[14px] bg-pm-paper px-3.5 py-2.5 text-left text-[16px] text-pm-ink flex items-center justify-between gap-3"
      >
        <span>{wert}</span>
        <Lock className="w-4 h-4 flex-none text-pm-mute" aria-hidden="true" />
      </button>
      <p className="mt-2 text-[13.5px] leading-snug text-pm-muted">
        {priceInfo === key
          ? 'Diese Angabe bestimmt den Preis. Ändern kann sie Ihre Beraterin, dann schicken wir Ihnen ein neues Angebot.'
          : stand75b8df8 ? 'Aus Ihrem Kostenrechner übernommen' : 'Aus Ihrer Anfrage übernommen'}
      </p>
    </>
  );

  // Zwischenkopf („Person 1"); das Feld direkt darunter braucht keine eigene Trennlinie.
  // Minimal-Einstieg (Martin 08.11.: „man erkennt kaum, wo Person 1 und Person 2 steht. Das muss deutlich markanter sein“; er las
  // „Nachteinsätze“ zweimal): Band über die ganze Kartenbreite mit Nummer im Kreis statt der kleinen Überschrift.
  // `nr` = Zahl im Kreis vor „Person 1“ / „Person 2“; `zusatz` = Knopf rechts im Band („Wie bei Person 1 übernehmen“).
  const personKopf = (text: string, nr?: number, zusatz?: ReactNode) => {
    const kreis = nr != null && (
      <span aria-hidden="true" className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-pm-ink text-[12.5px] font-bold text-white">
        {nr}
      </span>
    );
    if (personenImKopf) {
      return (
        <div className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-[12px] bg-pm-grund px-3 py-2.5" data-person-kopf>
          {kreis}
          <p className="text-[18px] font-bold text-pm-ink">{text}</p>
          {zusatz}
        </div>
      );
    }
    if (schlicht) {
      return (
        <div className="-mx-4 mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 border-y border-pm-line bg-pm-grund px-4 py-2.5 [&+[data-field]]:border-t-0" data-person-kopf>
          {kreis}
          <p className="text-[18px] font-bold text-pm-ink">{text}</p>
          {zusatz}
        </div>
      );
    }
    return zusatz ? (
      <div className="flex flex-wrap items-center gap-x-3 pt-6 [&+[data-field]]:border-t-0 [&+[data-field]]:pt-3">
        <p className={EYEBROW}>{text}</p>
        {zusatz}
      </div>
    ) : (
      <p className={`${EYEBROW} pt-6 [&+[data-field]]:border-t-0 [&+[data-field]]:pt-3`}>{text}</p>
    );
  };
  // Kopf je betreuter Person (nur beim Ehepaar). Auf der Seite „Pflegebedarf“ lassen sich bei der zweiten Person die
  // Antworten der ersten übernehmen: ein Paar teilt vieles, und niemand soll dieselben Antworten zweimal tippen.
  const kopfPerson = (i: number, uebernehmbar = false) => zwei && personKopf(nameVon(i), i + 1, i === 1 && uebernehmbar ? (
    <button
      type="button"
      onClick={uebernehme}
      data-uebernehmen
      className="-my-2 ml-auto inline-flex min-h-[44px] items-center text-left text-[15px] font-semibold text-pm-taupe-ink underline decoration-pm-taupe/40 underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pm-taupe"
    >
      Wie bei Person 1 übernehmen
    </button>
  ) : undefined);
  // Gender of one cared-for person: alone on the entry page, otherwise first question of "Zur Person".
  const geschlechtFeld = (i: number, onChange: (v: string) => void) => {
    const feld = feldVon(i, 'geschlecht');
    return (
      <FormField feld={feld} label="Geschlecht" pflicht fehler={fehlerFuer(feld)}>
        <ChipSelect invalid={!!fehlerFuer(feld)} value={a(feld)} onChange={onChange} options={['Männlich', 'Weiblich']} />
      </FormField>
    );
  };
  // „Mehrere möglich“ hinter der Frage, wo mehr als eine Antwort stehen bleibt.
  const mehrfach = (frage: string, pflicht = false) => (
    <>{frage}{pflicht && <span className="text-pm-error ml-1" aria-hidden="true">*</span>} <span className={`whitespace-nowrap font-normal text-pm-muted ${schlicht ? 'text-[15px]' : 'text-[13.5px]'}`}>Mehrere möglich</span></>
  );

  // „Kurz nachgefragt“: zwei Antworten passen nicht zusammen. Der Kunde ändert eine oder bestätigt mit „Stimmt so“;
  // gesperrt wird nichts. Look wie der Hinweis im Fenster „Angebot prüfen“.
  const [bestaetigt, setBestaetigt] = useState<ReadonlySet<string>>(() => new Set<string>());
  const nachfrage = (id: string, text: ReactNode, aktion?: { text: string; tun: () => void }) => !bestaetigt.has(id) && (
    <div className="mt-1 mb-3.5 rounded-2xl border border-pm-amber/40 bg-pm-amber-tint px-4 py-3.5" data-nachfrage={id} role="note">
      <p className={`${schlicht ? 'text-[15.5px]' : 'text-[14.5px]'} leading-[1.45] text-pm-ink`}>
        <b className="text-pm-amber-ink">Kurz nachgefragt: </b>{text}
      </p>
      <div className="mt-1 flex flex-wrap gap-x-5">
        {aktion && (
          <button type="button" onClick={aktion.tun}
            className="inline-flex min-h-[44px] items-center text-[15px] font-bold text-pm-ink underline decoration-pm-amber/60 underline-offset-4">
            {aktion.text}
          </button>
        )}
        <button type="button" onClick={() => setBestaetigt(s => new Set([...s, id]))}
          className="inline-flex min-h-[44px] items-center text-[15px] font-semibold text-pm-amber-ink underline decoration-pm-amber/60 underline-offset-4">
          Stimmt so
        </button>
      </div>
    </div>
  );

  // The empty row sits between the two halves, so the open list starts at this year minus 75 without a preselected year.
  const jahrgaenge = useRef(geburtsjahre(new Date().getFullYear())).current;
  const geburtsjahrFeld = (k: 'geburtsjahr' | 'p2_geburtsjahr') => {
    const wert = patient[k];
    const inListe = wert === '' || jahrgaenge.juenger.includes(wert) || jahrgaenge.aelter.includes(wert);
    return (
      <select
        value={wert}
        onChange={e => updatePatient(p => ({ ...p, [k]: e.target.value }))}
        aria-label="Geburtsjahr"
        aria-invalid={!!fehlerFuer(k)}
        className={inputCls + ' max-w-[160px] tabular-nums' + (wert === '' ? (schlicht ? ' !text-pm-muted' : ' !text-pm-mute') : '') + (fehlerFuer(k) ? inputFehlerCls : '')}
      >
        {!inListe && <option>{wert}</option>}
        {jahrgaenge.juenger.map(j => <option key={j}>{j}</option>)}
        <option value="">Bitte wählen</option>
        {jahrgaenge.aelter.map(j => <option key={j}>{j}</option>)}
      </select>
    );
  };

  // Telefonfeld im Minimal-Einstieg: EINMAL beim ersten Anzeigen des Schritts mit Start und Telefon entscheiden, nicht bei
  // jeder Eingabe (Prüfung 09.11.2026: sonst verschwand das Feld bei einer Anfrage ohne Nummer nach der 8. Ziffer mitten im
  // Tippen). Wer es einmal gesehen hat, behält es bis zum Absenden.
  const telefonFeld = useRef<boolean | null>(null);
  if (step === S_WUNSCH && telefonFeld.current === null) telefonFeld.current = !isPlausibleGermanPhone(patient.phone);
  const telefonZeigen = !schlicht || telefonFeld.current !== false;

  // Eingebettet trägt der Kasten Rand und Innenabstand (px-6, passend zur mitlaufenden Knopfleiste mit `ruhig`).
  const Rahmen: ElementType = eingebettet || schlicht ? 'div' : Card;

  // ── Feld-Messung (Registry #132, für Kunden unsichtbar) ──────────────────────────────────────────────────────────────
  // Wo steigen Kunden im Patientenbogen aus? Gemeldet wird, ob das erste Feld überhaupt ins Bild kommt, welche Felder in den
  // Seiten `FELD_MESSUNG` (Zur Person mit Einstieg, Wohnen mit Einsatzort, Start) angetippt werden, und welche Pflichtfelder bei
  // „Weiter“ fehlen (oben in `weiter`/`speichern`). `schritt` ist die Seitennummer aus pflegesituation.ts (0–3, vier Seiten wie
  // im Bogen davor). Nur Schlüssel (`data-field`), nie ein eingegebener Wert. Die Refs halten die Listener stabil; die
  // Sitzungs-Dedupe macht `reportLeadEvent`.
  const messStand = useRef({ step, vorSpeichern: !nurAenderung, melden: onMesspunkt });
  messStand.current = { step, vorSpeichern: !nurAenderung, melden: onMesspunkt };
  // Kernmessung (Registry #144, Beschreibung unten): „Weiter“/„Speichern“ zur Hälfte im Bild.
  useEffect(() => {
    const knopf = patientFormRef.current?.querySelector('[data-mess="weiter"]');
    if (!knopf || !patientOpen || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      const { step: s, vorSpeichern, melden } = messStand.current;
      melden?.('knopf_im_bild', { schritt: s, vor_speichern: vorSpeichern });
    }, { threshold: 0.5 });
    io.observe(knopf);
    return () => io.disconnect();
  }, [patientOpen, step]);
  const sichtbarGemeldet = useRef(false);
  useEffect(() => {
    const el = patientFormRef.current;
    if (!el || !patientOpen || sichtbarGemeldet.current || typeof IntersectionObserver === 'undefined') return;
    const erstesFeld = el.querySelector('[data-field]');
    if (!erstesFeld) return;
    const io = new IntersectionObserver(entries => {
      if (sichtbarGemeldet.current || !entries.some(e => e.isIntersecting)) return;
      sichtbarGemeldet.current = true;
      const { step: s, vorSpeichern, melden } = messStand.current;
      melden?.('formular_sichtbar', { schritt: s, vor_speichern: vorSpeichern });
      io.disconnect();
    }, { threshold: 0.5 });
    io.observe(erstesFeld);
    return () => io.disconnect();
  }, [patientOpen, step]);
  useEffect(() => {
    const el = patientFormRef.current;
    if (!el) return;
    const beruehrt = (e: Event) => {
      const { step: s, vorSpeichern, melden } = messStand.current;
      if (!FELD_MESSUNG.includes(s)) return;
      const feld = (e.target as Element | null)?.closest?.('[data-field]')?.getAttribute('data-field');
      if (feld) melden?.('feld_beruehrt', { schritt: s, feld, vor_speichern: vorSpeichern });
    };
    el.addEventListener('pointerdown', beruehrt, true);
    el.addEventListener('focusin', beruehrt, true);
    return () => {
      el.removeEventListener('pointerdown', beruehrt, true);
      el.removeEventListener('focusin', beruehrt, true);
    };
  }, []);

  // ── Kernmessung (Registry #144, für Kunden unsichtbar) ────────────────────────────────────
  // Zeigt, ob Kunden nicht tippen oder etwas bricht: Knopf im Bild, Tipp auf den Knopf (pointerup, also auch ein Tipp, der
  // keinen Klick auslöst; Wischen endet in pointercancel), Feld wirklich gewählt. Nur Schlüssel und Zähler.
  const tippZaehler = useRef<Record<number, number>>({});
  const zaehleTipp = () => {
    const { step: s, vorSpeichern, melden } = messStand.current;
    const tipp = (tippZaehler.current[s] ?? 0) + 1;
    tippZaehler.current[s] = tipp;
    if (tipp <= 5) melden?.('weiter_getippt', { schritt: s, tipp, vor_speichern: vorSpeichern });
  };
  useEffect(() => {
    const el = patientFormRef.current;
    if (!el) return;
    const getippt = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('[data-mess="weiter"]')) zaehleTipp();
    };
    el.addEventListener('pointerup', getippt, true);
    return () => el.removeEventListener('pointerup', getippt, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Minimal-Einstieg (Registry #147): erste Seite = das Geschlecht je Person (siehe `einstiegSeite`).
  // Danach folgt die zweite Hälfte derselben Seite („Zur Person“).
  const einstiegFertig = () => {
    setFehlerZeigen(false);
    setEinstieg(false);
    scrollToFormTop();
  };
  const einstiegOffen: string[] = personen.map(i => feldVon(i, 'geschlecht')).filter(k => !a(k));
  // Hinweis im Format von `navHinweis` („Geschlecht fehlt“, „2 Angaben offen: …“).
  const einstiegHinweis = fehlerZeigen && einstiegOffen.length
    ? (einstiegOffen.length === 1 ? `${feldName(einstiegOffen[0])} fehlt` : `${einstiegOffen.length} Angaben offen: ${einstiegOffen.map(feldName).join(', ')}`)
    : null;
  const einstiegWeiter = () => {
    if (einstiegOffen.length === 0) { einstiegFertig(); return; }
    onMesspunkt?.('weiter_blockiert', { schritt: S_PERSON, offen: einstiegOffen, vor_speichern: !nurAenderung });
    setFehlerZeigen(true);
    zumErstenFehler();
  };
  // Nach der Antwort kurz die Auswahl zeigen, dann von selbst weiter (wie die Frage im Kostenrechner). Wer in der Zeit
  // noch umwählt oder abwählt, startet die Frist neu bzw. bleibt auf der Seite.
  const einstiegFrist = useRef<number | null>(null);
  const einstiegGewaehlt = (i: number, v: string) => {
    setze(feldVon(i, 'geschlecht'), v);
    const danach = personen.map(j => (j === i ? v : a(feldVon(j, 'geschlecht'))));
    if (einstiegFrist.current !== null) window.clearTimeout(einstiegFrist.current);
    // A couple moves on once both persons are answered.
    einstiegFrist.current = danach.every(Boolean) ? window.setTimeout(einstiegFertig, 350) : null;
  };
  useEffect(() => () => { if (einstiegFrist.current !== null) window.clearTimeout(einstiegFrist.current); }, []);
  // Nur Änderungen des Kunden: Vorbelegung und Nachladen aus mamamia laufen ohne userDirty. Nicht gemeldet werden die
  // bisherigen Felder, die aus einer neuen Antwort folgen (`ABGELEITET`), und Vorauswahlen, die der Kunde noch nicht berührt hat.
  const letzterPatient = useRef(patient);
  useEffect(() => {
    const vorher = letzterPatient.current;
    letzterPatient.current = patient;
    if (!userDirty.current) return;
    const { step: s, vorSpeichern, melden } = messStand.current;
    neuBelegteFelder(vorher, patient)
      .forEach(feld => melden?.('feld_gewaehlt', { schritt: s, feld, vor_speichern: vorSpeichern }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient]);

  const tiere = liste(patient.tiere, ',');

  return (
    <div ref={patientFormRef} id="pflegesituation-formular" data-schritt={step} className="scroll-mt-16">
      {patientOpen && (
        <>
        {/* 13.11.2026 (Martin: „mit diesem riesigen Kopf sieht es nicht aus wie ein gut sichtbares, getrenntes Formular“, „Titel
            nicht doppeln“): ein Titel und der Satz stehen über der Karte auf dem Seitengrund, wie in der guten Phase (f062df3);
            die Karte selbst beginnt mit Rahmen und Schrittzeile. */}
        {schlicht && kopf?.aussen && (
          <div className="px-1 pb-3" data-formular-kopf-aussen>
            <h2 className="text-[20px] font-bold leading-[26px] text-pm-ink">{kopf.titel}</h2>
            {step === 0 && kopf.zeile && <p className="mt-1.5 text-[15px] leading-[1.45] text-pm-body">{kopf.zeile}</p>}
          </div>
        )}
        <Rahmen className={schlicht ? (kopf?.aussen ? `rounded-card bg-white px-4 shadow-lift ring-1 ring-pm-taupe-light/60 [&_[data-knopfleiste]]:border-t-0 [&_[data-mess=weiter]]:!bg-pm-green [&_[role=progressbar]>span]:!bg-pm-green [&_[role=progressbar]]:!bg-pm-chip` : 'rounded-card bg-white px-4 shadow-lift ring-1 ring-pm-coral/20') : eingebettet ? 'pt-4' : 'px-5 pt-5'}>
          {/* Minimal-Einstieg: Kopf der Karte mit Personenzahl und Fortschritt auf pm-paper, Karte mit Schatten und Taupe-Rahmen
              (bis 13.11.2026 Titel, Satz und Fortschritt auf hellem Koralle-Grund). Ohne `overflow-hidden`: der Kalender klappt
              über den Kartenrand. */}
          <div className={schlicht ? (kopf?.aussen ? '-mx-4 rounded-t-card bg-pm-paper px-4 pt-3.5 pb-3.5' : '-mx-4 mb-1 rounded-t-card bg-pm-coral-tint px-4 pt-4 pb-3.5') : ''}>
          {/* 13.11.2026 (Martin: „1 Person oder 2 ist eine wichtige Info, die gut sichtbar sein muss“): Personenzahl oben in
              jeder Seite der Karte statt als Feld „Anzahl zu betreuender Personen“; Tippen erklärt wie bisher, warum sie fest ist. */}
          {personenImKopf && (
            <div className="mb-2.5" data-personenzahl>
              <button
                type="button"
                onClick={() => setPriceInfo(priceInfo === 'anzahl' ? null : 'anzahl')}
                aria-expanded={priceInfo === 'anzahl'}
                className="-my-1.5 flex min-h-[44px] items-center gap-2.5 text-left"
              >
                <Users className="h-5 w-5 flex-none text-pm-taupe-ink" strokeWidth={2.25} aria-hidden="true" />
                <span className="text-[17px] font-bold leading-6 text-pm-ink">Betreuung für {zwei ? '2\u00a0Personen' : '1\u00a0Person'}</span>
                <Lock className="h-4 w-4 flex-none text-pm-muted" aria-hidden="true" />
              </button>
              {priceInfo === 'anzahl' && <p className="mt-1 text-[14px] leading-5 text-pm-muted">{festHinweis('anzahl')}</p>}
            </div>
          )}
          <ProgressSteps
            schritte={STEP_LABELS}
            aktuell={step}
            onSchritt={i => { setFehlerZeigen(false); setStep(i); scrollToFormTop(); }}
            schlicht={schlicht}
            // Einstiegsseite = erste Hälfte von Schritt 1 (Martin 08.11.: „man sieht jetzt nicht, wie viele Schritte wir da
            // haben … das würde ich schon irgendwie einblenden“).
            anteil={einstiegAktiv ? 0.5 / SEITEN.length : undefined}
            onZurueck={schlicht ? (step > 0 ? zurueck : einstiegSeite && !einstiegAktiv ? () => { setFehlerZeigen(false); setEinstieg(true); scrollToFormTop(); } : undefined) : undefined}
          />
          </div>

          {/* Minimal-Einstieg: Felder etwas enger (Martin 08.11.: „die Abstände … einen Tick verkleinern“), 14 statt 18 px. */}
          <FormLesbar.Provider value={schlicht}>
          <div className={schlicht ? `mt-2 [&_[data-field]]:pb-[14px] [&_[data-field]:not(:first-child)]:pt-[14px]${personenImKopf ? ' mt-3 [&_[data-field]]:border-t-0 [&>[data-person-kopf]:first-child]:mt-0' : ''}` : 'mt-2'}>
            {/* ── Einstieg (Minimal), erste Hälfte von Schritt 1: EINE Frage zum Antippen (das Geschlecht, beim Ehepaar je
                Person), die Antwort führt von selbst weiter. ── */}
            {step === S_PERSON && einstiegAktiv && (
              <>
                {!personenImKopf && (
                <FormField feld="anzahl" label="Anzahl zu betreuender Personen" hinweis={schlicht ? festHinweis('anzahl') : undefined}>
                  {festWert('anzahl', patient.anzahl === '2' ? '2 Personen' : '1 Person')}
                </FormField>
                )}
                {personen.map(i => (
                  <Fragment key={i}>
                    {kopfPerson(i)}
                    {geschlechtFeld(i, v => einstiegGewaehlt(i, v))}
                  </Fragment>
                ))}
              </>
            )}
            {/* ── Seite 1: Zur Person ── */}
            {step === S_PERSON && !einstiegAktiv && !(schlicht && einstiegSeite) && !personenImKopf && (
              <FormField feld="anzahl" label="Anzahl zu betreuender Personen" hinweis={schlicht ? festHinweis('anzahl') : undefined}>
                {festWert('anzahl', patient.anzahl === '2' ? '2 Personen' : '1 Person')}
              </FormField>
            )}
            {step === S_PERSON && !einstiegAktiv && personen.map(i => {
              const k = (f: PersonFeld) => feldVon(i, f);
              return (
                <Fragment key={i}>
                  {kopfPerson(i)}
                  {/* Nach der Einstiegsseite steht das Geschlecht schon fest; ändern geht über „Zurück“. */}
                  {!(schlicht && einstiegSeite) && geschlechtFeld(i, v => setze(k('geschlecht'), v))}
                  <FormField feld={k('geburtsjahr')} label="Geburtsjahr" fehler={fehlerFuer(k('geburtsjahr'))}>
                    {geburtsjahrFeld(i === 0 ? 'geburtsjahr' : 'p2_geburtsjahr')}
                  </FormField>
                  <FormField feld={k('gewicht')} label="Ungefähres Gewicht in kg"
                    hinweis="Wichtig, wenn beim Aufstehen geholfen werden muss. Eine Schätzung reicht.">
                    <ChipSelect value={a(k('gewicht'))} onChange={v => setze(k('gewicht'), v)} options={GEWICHT} labels={GEWICHT_KURZ} />
                  </FormField>
                  {/* Die Größe fragt die Beraterin (Martin 09.12.2026). */}
                  <FormField feld={k('pflegegrad')} label="Pflegegrad">
                    <ChipSelect value={a(k('pflegegrad'))} onChange={v => setze(k('pflegegrad'), v)} options={PFLEGEGRAD} labels={PFLEGEGRAD_KURZ} />
                  </FormField>
                </Fragment>
              );
            })}

            {/* ── Seite 2: Pflegebedarf (je Person: Mobilität, Heben, Kontinenz, Gedächtnis, Nacht). Wie genau geholfen wird,
                Erkrankungen und Besonderheiten fragt die Beraterin (Martin 09.12.2026). ── */}
            {step === S_PFLEGE && personen.map(i => {
              const k = (f: PersonFeld) => feldVon(i, f);
              const mob = a(k('mobilitaet'));
              const demenz = a(k('demenz'));
              const nacht = a(k('nacht'));
              return (
                <Fragment key={i}>
                  {kopfPerson(i, true)}
                  {/* Person 1: aus der Anfrage, bestimmt den Preis und steht fest. */}
                  {i === 0 ? (
                  <FormField feld="mobilitaet" label="Mobilität" zeile={schlicht && 'frei'} hinweis={schlicht ? festHinweis('mobilitaet') : undefined}>
                    {festWert('mobilitaet', MOBILITAET_ANZEIGE[patient.mobilitaet] ?? patient.mobilitaet)}
                  </FormField>
                  ) : (
                  <FormField feld="p2_mobilitaet" label="Wie bewegt sich die Person in der Wohnung?" pflicht fehler={fehlerFuer('p2_mobilitaet')}>
                    <ChipSelect invalid={!!fehlerFuer('p2_mobilitaet')} value={mob} onChange={v => waehleMobilitaet(1, v)}
                      options={mitWert(MOBILITAET, mob)} labels={MOBILITAET_ANZEIGE} />
                  </FormField>
                  )}
                  {/* Ja/Nein wie im Bogen davor, nur bei Personen, die nicht ohne Hilfe laufen. */}
                  {nichtMobil(mob) && (
                    <FormField feld={k('heben')} label="Heben erforderlich?" pflicht fehler={fehlerFuer(k('heben'))}>
                      <ChipSelect invalid={!!fehlerFuer(k('heben'))} value={a(k('heben'))} onChange={v => waehle(i, 'heben', v)}
                        options={['Ja', 'Nein']} />
                    </FormField>
                  )}
                  <FormField feld={k('inkontinenz')} label="Kann die Person Blase und Darm kontrollieren?">
                    <ChipSelect value={a(k('inkontinenz'))} onChange={v => setze(k('inkontinenz'), v)}
                      options={mitWert(INKONTINENZ, a(k('inkontinenz')))} labels={INKONTINENZ_ANZEIGE} />
                  </FormField>
                  <FormField feld={k('demenz')} label="Wie sind Gedächtnis und Orientierung?" pflicht fehler={fehlerFuer(k('demenz'))}>
                    <ChipSelect invalid={!!fehlerFuer(k('demenz'))} value={demenz} onChange={v => waehle(i, 'demenz', v)}
                      options={mitWert(DEMENZ, demenz)} labels={DEMENZ_ANZEIGE} spalten={2} />
                  </FormField>
                  {/* Nacht: entfällt bei einer Person ohne Nachteinsätze (`nachtOffen`). Person 1 steht aus der Anfrage fest. */}
                  {nachtZeigen && (i === 0 ? (
                  <FormField feld="nacht" label="Nachteinsätze" zeile={schlicht && 'frei'} hinweis={schlicht ? festHinweis('nacht') : undefined}>
                    {festWert('nacht', NACHT_ANZEIGE[patient.nacht] ?? patient.nacht)}
                  </FormField>
                  ) : (
                  <FormField feld="p2_nacht" label="Wie oft muss nachts jemand aufstehen?" pflicht fehler={fehlerFuer('p2_nacht')}
                    hinweis="Denken Sie an die letzten Nächte, nicht an eine ruhige.">
                    <ChipSelect invalid={!!fehlerFuer('p2_nacht')} value={nacht} onChange={v => waehle(1, 'nacht', v)}
                      options={mitWert(NACHT, nacht)} labels={NACHT_ANZEIGE} />
                  </FormField>
                  ))}
                </Fragment>
              );
            })}
            {/* Ob ein Pflegedienst kommt, fragt die Beraterin (Martin 09.12.2026). */}

            {/* ── Seite 3: Wohnen & Haushalt (Einsatzort zuerst, wie im Bogen davor) ── */}
            {step === S_ZUHAUSE && (
              <>
                <FormField feld="plz" label="Einsatzort" pflicht fehler={fehlerFuer('plz')}>
                  <div className="relative">
                    <input
                      value={einsatzortFeldWert}
                      onChange={onOrtInput}
                      // Liste zurückholen: `onBlur` räumt sie ab, und seit die
                      // Auswahl Pflicht ist, gäbe es sonst keinen Weg zurück
                      // (Registry #65).
                      onFocus={() => { if (!plzVerified) void runLookup(einsatzortFeldWert); }}
                      onBlur={() => setTimeout(() => setPlzSuggestions([]), 150)}
                      autoComplete="off"
                      placeholder="PLZ oder Ort eingeben"
                      aria-invalid={!!fehlerFuer('plz')}
                      className={inputCls + (fehlerFuer('plz') ? inputFehlerCls : '') + (plzVerified ? ' pr-10' : '')}
                    />
                    {plzVerified && (
                      <Check className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-pm-green pointer-events-none" strokeWidth={3} />
                    )}
                    {plzSuggestions.length > 0 && (
                      <div className="absolute z-20 top-full mt-1.5 left-0 right-0 bg-white border-[1.5px] border-pm-line rounded-[14px] shadow-lift overflow-hidden">
                        {plzSuggestions.map(o => (
                          <button
                            key={`${o.zip} ${o.city}`}
                            type="button"
                            // onMouseDown statt onClick — feuert vor dem Blur
                            // des Inputs, das die Liste schließt.
                            onMouseDown={() => pickPlz(o)}
                            className="flex w-full min-h-[48px] items-center gap-2 text-left px-4 py-2.5 text-[16px] border-b last:border-b-0 border-pm-line-soft hover:bg-pm-paper transition-colors"
                          >
                            <span className="font-semibold tabular-nums text-pm-ink">{o.zip}</span>
                            <span className="text-pm-muted">{o.city}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </FormField>
                {/* Bleibt auch im Minimal-Einstieg (Martin 10.11.2026: „preisrelevant und müssen bleiben“), dort wie „Anzahl“. */}
                <FormField feld="haushalt" label="Weitere Personen im Haushalt" hinweis={schlicht ? festHinweis('haushalt') : undefined}>
                  {festWert('haushalt', patient.haushalt || <span className="text-pm-mute">Nicht angegeben</span>)}
                </FormField>
                <FormField feld="urbanisierung" label="Wo liegt die Wohnung?" pflicht fehler={fehlerFuer('urbanisierung')}>
                  <ChipSelect invalid={!!fehlerFuer('urbanisierung')} value={patient.urbanisierung} onChange={v => setze('urbanisierung', v)}
                    options={mitWert(LAGE, patient.urbanisierung)} />
                </FormField>
                <FormField feld="wohnungstyp" label={zwei ? 'Wie wohnen die betreuten Personen?' : 'Wie wohnt die betreute Person?'} pflicht fehler={fehlerFuer('wohnungstyp')}>
                  <ChipSelect invalid={!!fehlerFuer('wohnungstyp')} value={patient.wohnungstyp} onChange={v => setze('wohnungstyp', v)}
                    options={mitWert(WOHNFORM, patient.wohnungstyp)} labels={WOHNFORM_ANZEIGE} />
                </FormField>
                <FormField feld="unterbringung" label={`Wo wohnt die ${KRAFT}?`} pflicht={!nurAenderung} fehler={fehlerFuer('unterbringung')}
                  hinweis="Ein eigenes, möbliertes Zimmer ist Voraussetzung.">
                  <ChipSelect invalid={!!fehlerFuer('unterbringung')} value={patient.unterbringung} onChange={v => setze('unterbringung', v)}
                    options={mitWert(UNTERBRINGUNG, patient.unterbringung)} labels={UNTERBRINGUNG_ANZEIGE} spalten={2} />
                </FormField>
                {/* Ausstattung der Unterkunft, Familie in der Nähe, Aufgaben und Einkäufe fragt die Beraterin (Martin 09.12.2026). */}
                <FormField feld="tiere" label={mehrfach('Gibt es Haustiere im Haushalt?')}>
                  <ChipMulti werte={tiere} onChange={w => setze('tiere', alsText(w, ','))} options={TIERE} exklusiv={['Keine']} />
                </FormField>
              </>
            )}

            {/* ── Seite 4: Wünsche & Start ── */}
            {step === S_WUNSCH && (
              <>
                {/* Startdatum (Martin, 11.08.): Das Feld bleibt
                    Pflicht und bleibt LEER — bewusst nicht aus `arrival_at`
                    vorbelegt: Der Kostenrechner fragt den Termin nicht ab, der
                    Onboard-Wert ist eine Schätzung, und ein vorbelegtes Datum
                    würde arglos bestätigt und der Job mit falschem Termin
                    angelegt. */}
                {schlicht ? (
                <FormField feld="startDate" label="Voraussichtliches Startdatum" pflicht fehler={fehlerFuer('startDate')}
                  hinweis="Noch unklar? Eine grobe Schätzung reicht.">
                  <StartWahl
                    name="Voraussichtliches Startdatum"
                    wert={startWahl}
                    invalid={!!fehlerFuer('startDate')}
                    onWahl={key => {
                      setStartWahl(key);
                      // „Ab einem Datum“: Feld leeren, bis der Kunde einen Tag wählt (sonst bliebe der Tag der vorigen Wahl).
                      updatePatient(p => ({ ...p, startDate: startDatumAus(key) ?? (key === 'datum' && startWahl === 'datum' ? p.startDate : '') }));
                    }}
                    datumFeld={
                      <DateField
                        value={patient.startDate}
                        min={startDatumAus('sofort') ?? localTodayIso()}
                        invalid={!!fehlerFuer('startDate')}
                        onChange={iso => updatePatient(p => ({ ...p, startDate: iso }))}
                        onGeoeffnet={() => onMesspunkt?.('kalender_geoeffnet')}
                        onGeschlossen={(gewaehlt) => { if (!gewaehlt && !patient.startDate) onMesspunkt?.('kalender_zu_ohne_datum'); }}
                      />
                    }
                  />
                </FormField>
                ) : (
                <FormField feld="startDate" label="Voraussichtliches Startdatum" pflicht fehler={fehlerFuer('startDate')}
                  hinweis="Noch unklar? Eine grobe Schätzung reicht.">
                  <DateField
                    value={patient.startDate}
                    min={localTodayIso()}
                    invalid={!!fehlerFuer('startDate')}
                    onChange={iso => updatePatient(p => ({ ...p, startDate: iso }))}
                    onGeoeffnet={() => onMesspunkt?.('kalender_geoeffnet')}
                    onGeschlossen={(gewaehlt) => { if (!gewaehlt && !patient.startDate) onMesspunkt?.('kalender_zu_ohne_datum'); }}
                  />
                </FormField>
                )}
                {/* Rückrufnummer IMMER hier, neben dem Termin (Martin, 17.09.:
                    „dass die Telefonnummer immer dort steht, man kann sie
                    überprüfen, anpassen oder ergänzen — muss auf jeden Fall
                    vorhanden sein"). Vorbelegt aus dem Rechner (leads.telefon)
                    oder aus mamamia; Kontakt in drei Schritten (Registry #76)
                    liefert Leads ohne Nummer, dann steht sie leer und ist
                    Pflicht. Geht mit dem Speichern nach mamamia
                    (patientFormMapper: Customer.phone + customer_contract.phone)
                    und über lead-event zurück in leads.telefon — beide Wege
                    gab es schon. Nicht wieder nach Step 5 auslagern: 06.–14.06.
                    halbierte das die Tel-Quote (67 % → 34 %). */}
                {/* Minimal-Einstieg (Martin 09.11.2026: „die telefonnummer würde ich rausnehmen, weil wir die doch schon haben“): das
                    Feld steht nur noch, wenn die Nummer fehlt oder nicht stimmt (seit 10.10. kam jede Anfrage mit Nummer). */}
                {telefonZeigen && (
                <FormField feld="phone" label="Telefonnummer für Rückfragen" pflicht fehler={fehlerFuer('phone')}
                  // Martin 17.09.: nicht „bitte prüfen" — sagen, WANN wir anrufen.
                  hinweis="Nur bei Rückfragen oder wenn etwas dringend geklärt werden muss.">
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={patient.phone}
                    onChange={e => updatePatient(p => ({ ...p, phone: e.target.value }))}
                    placeholder="z. B. 0170 1234567"
                    aria-invalid={!!fehlerFuer('phone')}
                    className={inputCls + (fehlerFuer('phone') ? inputFehlerCls : '')}
                  />
                </FormField>
                )}
                <FormField feld="wunschGeschlecht" label={`Gewünschtes Geschlecht der ${KRAFT}`} pflicht fehler={fehlerFuer('wunschGeschlecht')}>
                  <ChipSelect invalid={!!fehlerFuer('wunschGeschlecht')} value={patient.wunschGeschlecht} onChange={v => updatePatient(p=>({...p,wunschGeschlecht:v}))}
                    options={['Egal','Weiblich','Männlich']} />
                </FormField>
                {!(schlicht && !germanySkillLabel(mmCustomer?.customer_caregiver_wish?.germany_skill)) && (
                <FormField feld="sprache" label="Sprachniveau" zeile={schlicht && 'frei'} hinweis={schlicht ? festHinweis('sprache') : undefined}>
                  {festWert('sprache', germanySkillLabel(mmCustomer?.customer_caregiver_wish?.germany_skill) || '—')}
                </FormField>
                )}
                <FormField feld="fuehrerschein" label={`Braucht die ${KRAFT} einen Führerschein?`} pflicht fehler={fehlerFuer('fuehrerschein')}>
                  <ChipSelect invalid={!!fehlerFuer('fuehrerschein')} value={patient.fuehrerschein}
                    onChange={v => updatePatient(p => ({ ...p, fuehrerschein: v, wunschGetriebe: v === 'Nein' ? '' : p.wunschGetriebe }))}
                    options={['Ja', 'Nein']} labels={FUEHRERSCHEIN_ANZEIGE} spalten={2} />
                </FormField>
                {enthaeltVorschlag(patient.aufgaben, AUFGABE_AUTO) && patient.fuehrerschein !== 'Ja' && nachfrage('fahren', (
                  <>Die {KRAFT} soll Auto fahren. Dann braucht sie einen Führerschein.</>
                ), { text: 'Führerschein: Ja, unbedingt', tun: () => setze('fuehrerschein', 'Ja') })}
                {/* Automatik oder Schaltung: sagt, welches Auto im Haushalt steht (Martin 12/2026: „manche fahren nur Automatik,
                    manche nur Schalter“). */}
                {patient.fuehrerschein === 'Ja' && (
                  <FormField feld="wunschGetriebe" label={`Welches Auto soll die ${KRAFT} fahren?`}
                    hinweis="Viele Betreuungskräfte fahren nur Automatik oder nur Schaltung.">
                    <ChipSelect value={patient.wunschGetriebe}
                      onChange={v => updatePatient(p => ({ ...p, wunschGetriebe: v }))}
                      options={mitWert(GETRIEBE, patient.wunschGetriebe)} />
                  </FormField>
                )}
                <FormField feld="rauchen" label={`Darf die ${KRAFT} rauchen?`}>
                  <ChipSelect value={patient.rauchen} onChange={v => updatePatient(p=>({...p,rauchen:v}))}
                    options={mitWert(RAUCHEN_PK, patient.rauchen)} labels={RAUCHEN_PK_ANZEIGE} spalten={3} />
                </FormField>
                {/* Sonstige Wünsche nimmt die Beraterin im Gespräch auf (Martin 09.12.2026). */}
                {/* Was das Absenden bedeutet, direkt über „Bewerbungen erhalten“: kostenlos,
                    unverbindlich, Vertrag erst mit Annahme und Unterschrift (Registry #109,
                    Martin 02.10.). Vorher stand hier die 72-h-Reservierung (Registry #90);
                    die steht weiter in „Stand heute“ und an der Bewerbung. */}
                {/* Rückbau Registry #122: im Stand 75b8df8 stand hier kein Satz. */}
                {!nurAenderung && !stand75b8df8 && (
                  <p className="mt-2 pt-4 border-t border-pm-line-soft text-[14.5px] leading-[1.5] text-pm-body">
                    Kostenlos und unverbindlich. Ein Vertrag entsteht erst, wenn Sie eine Bewerbung annehmen und im Portal unterschreiben.
                  </p>
                )}
              </>
            )}
          </div>
          </FormLesbar.Provider>

          <FormNav
            ruhig={eingebettet}
            stand75b8df8={stand75b8df8}
            band={schlicht}
            // Minimal-Einstieg: „Zurück“ steht klein in der Schrittzeile, unter dem Formular nur der eine Knopf.
            onZurueck={!schlicht && step > 0 ? zurueck : undefined}
            onWeiter={einstiegAktiv ? einstiegWeiter : letzterSchritt ? () => { void speichern(); } : weiter}
            // „Bewerbungen erhalten" statt „Speichern" (Martin 25./26.09.): Der Kunde hat
            // unter der Kostenkarte „Ja" gesagt; der Knopf nennt, was er jetzt bekommt.
            // Rückbau Registry #122: vor dem ersten Speichern wieder „Speichern", „Zurück" als Knopf daneben (Stand 75b8df8).
            // Minimal-Einstieg: im letzten Schritt „Bewerbungen erhalten“ (Martin 08.11.: „wozu brauche ich dann Bewerbungen
            // erhalten? … dann ist es vorbei“, also erst am Ende), davor „Weiter →“.
            // Seit 10.11.2026 im Minimal-Einstieg nur „Speichern“ (Martin: „letzter Schritt Button nur: Speichern“).
            weiterText={letzterSchritt ? (nurAenderung ? 'Änderungen speichern' : schlicht || stand75b8df8 ? 'Speichern' : 'Bewerbungen erhalten') : 'Weiter →'}
            zurueckAlsLink={letzterSchritt && !stand75b8df8 && !schlicht ? `Zurück zu Schritt ${step}` : undefined}
            laedt={isSaving}
            ladeText={nurAenderung || schlicht || stand75b8df8 ? 'Speichern…' : 'Wird gesendet…'}
            hinweis={(einstiegAktiv ? einstiegHinweis : navHinweis) && (
              <button
                type="button"
                onClick={zumErstenFehler}
                className="inline-flex min-h-[44px] -my-2.5 items-center px-2 underline decoration-pm-error/40 underline-offset-4"
              >
                {einstiegAktiv ? einstiegHinweis : navHinweis}
              </button>
            )}
          />
        </Rahmen>
        </>
      )}
      {/* Unter der Karte statt in der mitlaufenden Leiste — dort kostete die
          zweite Zeile auf dem Handy Platz über dem Formular. */}
      {patientOpen && (
        <p className={`mt-3 text-center ${schlicht ? 'text-[14.5px]' : 'text-[13px]'} text-pm-muted`}>Ihre Eingaben bleiben auf diesem Gerät gespeichert.</p>
      )}
    </div>
  );
};
