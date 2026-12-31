"use client";

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { adminDb as supabase } from '@/lib/admin-db';
import { Loader as Loader2, ArrowLeft, Mail, Phone, Calendar, MapPin, FileText, Clock, Download, CreditCard as Edit, Save, X, RefreshCw, User, BellOff, CircleCheck as CheckCircle, MessageSquare, Copy, Check } from 'lucide-react';
import { PORTAL_BASIS } from '@/lib/portal-url';
import { LABELS, FD_LABEL_KEYS } from '@/lib/angaben-labels';
import { kontaktAnzeige } from '@/lib/portal-lead';
import { ABSAGE_ABGEWAEHLT, absageMailZeile } from '@/lib/absage-mail-liste';
import { sendezeitIso } from '@/lib/quiet-hours';

export default function LeadDetailPage() {
  const params = useParams();
  const router = useRouter();
  const leadId = params.id as string;

  const [lead, setLead] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [scheduledEmails, setScheduledEmails] = useState<any[]>([]);
  // Multi-Job (Bug #25): Einsätze des Kunden aus dem lead_jobs-Mirror
  // (detect-Cron aktualisiert alle 15 Min; Discovery reaktivierter Leads
  // spätestens alle 6h). RLS: anon-read seit Migration 20260804090000.
  const [leadJobs, setLeadJobs] = useState<any[]>([]);
  const [vertrag, setVertrag] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editedData, setEditedData] = useState<any>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  // Admin-Korrektur der Angaben (Registry #55): Häkchen für die Kundenmail
  // (greift nur bei Neuberechnung mit Preisänderung) + Ergebnis des letzten
  // Speicherns (Mamamia-Sync, Mail) für die Statuszeile.
  const [kundenMail, setKundenMail] = useState(true);
  const [angabenStatus, setAngabenStatus] = useState<{
    mamamia: { status: 'ok' | 'skipped' | 'error'; message: string; patient_ids?: number[] };
    mail?: 'angestossen' | 'skipped' | 'error';
    unveraendert?: boolean;
    fehler?: string;
  } | null>(null);
  const [isResyncing, setIsResyncing] = useState(false);
  const [isEditingContact, setIsEditingContact] = useState(false);
  const [editedContact, setEditedContact] = useState<any>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [isSavingStatus, setIsSavingStatus] = useState(false);
  // Token recovery UI: feedback flags for the two Copy buttons. Each
  // flips to true for 2s then back so the icon/label shows "Kopiert".
  const [tokenCopied, setTokenCopied] = useState(false);
  const [urlCopied, setUrlCopied] = useState(false);
  // Token rotation UI state. After a successful POST we surface a small
  // confirmation chip + refetch the lead so the rotated token, expiry, and
  // token_used flag all reflect the new state.
  const [isRotating, setIsRotating] = useState(false);
  const [rotateStatus, setRotateStatus] = useState<
    | { kind: 'idle' }
    | { kind: 'success'; sentEmail: boolean }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' });

  // Gab es ein Gespraech mit Pria? Die Lead-Seite fragt nur nach dem Ob und
  // bekommt die sid zum Verlinken — das Gespraech selbst liegt hinter der
  // Service-Role-Route, nicht im Browser-Client.
  const [priaSid, setPriaSid] = useState<string | null>(null);

  useEffect(() => {
    loadLeadDetails();
  }, [leadId]);

  useEffect(() => {
    if (!leadId) return;
    fetch(`/api/admin/pria-gespraeche?leadId=${encodeURIComponent(String(leadId))}`)
      .then((r) => r.json())
      .then((d) => setPriaSid(d?.sid ?? null))
      .catch(() => {});
  }, [leadId]);

  const loadLeadDetails = async () => {
    try {
      setLoading(true);

      const { data: leadData } = await supabase
        .from('leads')
        .select('*')
        .eq('id', leadId)
        .single();

      const { data: eventsData } = await supabase
        .from('lead_events')
        .select('*')
        .eq('lead_id', leadId)
        .order('created_at', { ascending: false });

      const { data: vertragData } = await supabase
        .from('vertraege')
        .select('*')
        .eq('lead_id', leadId)
        .maybeSingle();

      const { data: scheduledEmailsData } = await supabase
        .from('scheduled_emails')
        .select('*')
        .eq('lead_id', leadId)
        .order('scheduled_for', { ascending: true });

      const { data: leadJobsData } = await supabase
        .from('lead_jobs')
        .select('*')
        .eq('lead_id', leadId)
        .order('mamamia_job_offer_id', { ascending: false });

      if (leadData) {
        setLead(leadData);
        setAdminNotes(leadData.admin_notes || '');
      }
      if (eventsData) setEvents(eventsData);
      if (vertragData) setVertrag(vertragData);
      if (scheduledEmailsData) setScheduledEmails(scheduledEmailsData);
      if (leadJobsData) setLeadJobs(leadJobsData);

      setLoading(false);
    } catch (error) {
      console.error('Fehler beim Laden der Lead-Details:', error);
      setLoading(false);
    }
  };

  // Editor liest NUR kalkulation.formularDaten (kein Fallback aus der
  // aufschluesselung, keine Default-Werte): der Diff in der Route vergleicht
  // gegen genau diese Quelle — jeder eingemischte Default wäre eine
  // Phantom-Änderung. care_start_timing ist die SPALTE, nicht fd.
  const handleEditStart = () => {
    const fd = lead?.kalkulation?.formularDaten;
    if (!fd) return;
    const data: Record<string, unknown> = {};
    for (const k of FD_LABEL_KEYS) data[k] = fd[k] ?? '';
    data.care_start_timing = lead.care_start_timing ?? '';
    setEditedData(data);
    setAngabenStatus(null);
    setIsEditMode(true);
  };

  const handleEditCancel = () => {
    setIsEditMode(false);
    setEditedData(null);
  };

  // Speichern (ohne Neuberechnung) / Neu berechnen & speichern — beides über
  // die Admin-Route: Diff, optional berechnePreis, leads-Update, Mamamia-Sync
  // (diff-driven), Event/Mail. Kein Browser-Write auf leads.kalkulation mehr.
  const handleSaveAngaben = async (neuBerechnen: boolean) => {
    if (!editedData) return;
    if (neuBerechnen) setIsRecalculating(true); else setIsSaving(true);
    try {
      const res = await fetch(`/api/admin/leads/${leadId}/angaben`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ angaben: editedData, neuBerechnen, kundenMail }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = Array.isArray(body?.fehler) ? ` — ${body.fehler.join('; ')}` : '';
        setAngabenStatus({ mamamia: { status: 'error', message: '' }, fehler: `${body?.error ?? `HTTP ${res.status}`}${detail}` });
        return;
      }
      if (body.unveraendert) {
        setAngabenStatus({ mamamia: { status: 'skipped', message: 'Keine Änderung' }, unveraendert: true });
        setIsEditMode(false);
        setEditedData(null);
        return;
      }
      setAngabenStatus({ mamamia: body.mamamia, mail: body.mail });
      await loadLeadDetails();
      setIsEditMode(false);
      setEditedData(null);
    } catch (error) {
      setAngabenStatus({ mamamia: { status: 'error', message: '' }, fehler: error instanceof Error ? error.message : String(error) });
    } finally {
      setIsRecalculating(false);
      setIsSaving(false);
    }
  };

  // Retry des Mamamia-Syncs aus kalkulation.mamamia_sync_pending (Body B).
  const handleResyncRetry = async () => {
    setIsResyncing(true);
    try {
      const res = await fetch(`/api/admin/leads/${leadId}/angaben`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resync: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAngabenStatus({ mamamia: { status: 'error', message: '' }, fehler: body?.error ?? `HTTP ${res.status}` });
        return;
      }
      setAngabenStatus({ mamamia: body.mamamia });
      await loadLeadDetails();
    } finally {
      setIsResyncing(false);
    }
  };

  const handleOpenKalkulation = () => {
    window.open(`/kalkulation/${leadId}`, '_blank');
  };

  const handleEditContactStart = () => {
    setEditedContact({
      vorname: lead.vorname || '',
      nachname: lead.nachname || '',
      anrede: lead.anrede || '',
      anrede_text: (lead as any).anrede_text || '',
      email: lead.email || '',
      email_cc: (lead as any).email_cc || '',
      telefon: lead.telefon || '',
      telefon_2: lead.telefon_2 || '',
    });
    setIsEditingContact(true);
  };

  const handleEditContactCancel = () => {
    setIsEditingContact(false);
    setEditedContact(null);
  };

  const handleSetStatus = async (newStatus: string) => {
    setIsSavingStatus(true);
    try {
      const { error } = await supabase
        .from('leads')
        .update({ status: newStatus })
        .eq('id', leadId);

      if (!error) {
        if (newStatus === 'nicht_interessiert') {
          await supabase
            .from('scheduled_emails')
            .update({ status: 'cancelled' })
            .eq('lead_id', leadId)
            .eq('status', 'pending');
        }
        await loadLeadDetails();
      }
    } catch (error) {
      console.error('Fehler beim Status-Update:', error);
    } finally {
      setIsSavingStatus(false);
    }
  };

  // Absage-Mail an den Kunden ab- oder wieder anwählen (Registry #225). `metadata` bleibt unberührt, die Bridge
  // schreibt dort gleichzeitig die Freigabe; vor dem Versand prüft send-scheduled-emails alles noch einmal.
  const handleAbsageMail = async (email: any, an: boolean) => {
    const { data, error } = await supabase
      .from('scheduled_emails')
      .update({
        ...(an
          ? { status: 'pending', error_message: null, scheduled_for: sendezeitIso(new Date(Math.max(Date.parse(email.scheduled_for), Date.now()))) }
          : { status: 'cancelled', error_message: ABSAGE_ABGEWAEHLT }),
        updated_at: new Date().toISOString(),
      })
      .eq('id', email.id)
      .eq('status', an ? 'cancelled' : 'pending')
      .select('id');
    if (error) alert(`Nicht gespeichert: ${error.message}`);
    else if (!data?.length) alert('Nicht gespeichert: Der Stand dieser E-Mail hat sich gerade geändert. Bitte prüfen Sie die Liste.');
    await loadLeadDetails();
  };

  const handleSaveNotes = async () => {
    try {
      await supabase
        .from('leads')
        .update({ admin_notes: adminNotes })
        .eq('id', leadId);
      setIsEditingNotes(false);
      await loadLeadDetails();
    } catch (error) {
      console.error('Fehler beim Speichern der Notizen:', error);
    }
  };

  const handleSaveContact = async () => {
    if (!editedContact) return;

    setIsSaving(true);
    try {
      const vorname = editedContact.vorname || null;
      const nachname = editedContact.nachname || null;
      const anrede = editedContact.anrede || null;
      const anrede_text = editedContact.anrede_text || null;
      const email = editedContact.email || null;
      const telefon = editedContact.telefon || null;
      // Kopie-Adresse: leer = keine Kopie (null); nie in `email` hineinmischen.
      const email_cc = (editedContact.email_cc || '').trim() || null;
      // Zweite Nummer (Registry #56): leer = null — der einzige Weg, sie zu loeschen.
      const telefon_2 = (editedContact.telefon_2 || '').trim() || null;

      const { data, error } = await supabase.rpc('update_lead_contact', {
        lead_id: leadId,
        p_vorname: vorname,
        p_nachname: nachname,
        p_anrede: anrede,
        p_anrede_text: anrede_text
      });

      const emailChanged = email !== lead.email;

      const ccChanged = email_cc !== ((lead as any).email_cc || null);
      const t2Changed = telefon_2 !== (lead.telefon_2 || null);
      if (!error && (emailChanged || ccChanged || t2Changed || telefon !== lead.telefon)) {
        await supabase
          .from('leads')
          .update({ email, telefon, email_cc, telefon_2 })
          .eq('id', leadId);
      }

      if (error) {
        console.error('Fehler beim Speichern:', error);
        alert(`Fehler beim Speichern: ${error.message}`);
        return;
      }

      // Adressänderung auf die Warteschlange durchschreiben. scheduled_emails
      // hält eine KOPIE der Adresse vom Zeitpunkt der Einplanung — ohne das hier
      // gingen alle bereits geplanten Mails weiter an die alte Adresse.
      // Verlauf (sent/failed/cancelled) und laufende Sends (processing) bleiben
      // unangetastet; needs_review bekommt die neue Adresse, behält aber die
      // Flagge (das Entsperren bleibt eine bewusste manuelle Entscheidung).
      if (emailChanged && email) {
        const { data: requeued, error: queueError } = await supabase
          .from('scheduled_emails')
          .update({ recipient_email: email, updated_at: new Date().toISOString() })
          .eq('lead_id', leadId)
          .in('status', ['pending', 'needs_review'])
          .select('id');

        if (queueError) {
          console.error('Warteschlange-Update fehlgeschlagen:', queueError);
          alert(
            `Kontakt gespeichert, aber die geplanten E-Mails wurden NICHT auf ${email} umgestellt ` +
            `(${queueError.message}). Sie gehen sonst weiter an die alte Adresse — bitte melden.`
          );
        } else {
          console.log(`✅ ${requeued?.length ?? 0} geplante E-Mail(s) auf ${email} umgestellt`);
        }
      }

      console.log('✅ Kontaktdaten gespeichert');
      await loadLeadDetails();
      setIsEditingContact(false);
      setEditedContact(null);
    } catch (error) {
      console.error('Fehler beim Speichern:', error);
      alert(`Fehler: ${error instanceof Error ? error.message : 'Unbekannter Fehler'}`);
    } finally {
      setIsSaving(false);
    }
  };

  // Token rotation. 'admin-silent' rotates without sending an email — admin
  // hands off the new URL via their own channel (DM, phone call). 'admin-
  // with-email' rotates AND sends the standard regen email to lead.email.
  // After success we refetch the lead so the rotated token/expiry/used flag
  // render immediately in the Vertrags-Token section.
  const handleRotateToken = async (source: 'admin-silent' | 'admin-with-email') => {
    if (!lead?.id || isRotating) return;
    setIsRotating(true);
    setRotateStatus({ kind: 'idle' });
    try {
      const res = await fetch('/api/lead-regenerate-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_id: lead.id, source }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setRotateStatus({
          kind: 'error',
          message: (errBody as { error?: string })?.error ?? `HTTP ${res.status}`,
        });
        return;
      }
      setRotateStatus({ kind: 'success', sentEmail: source === 'admin-with-email' });
      await loadLeadDetails();
    } catch (err) {
      setRotateStatus({
        kind: 'error',
        message: err instanceof Error ? err.message : 'unknown',
      });
    } finally {
      setIsRotating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-[#5C4A32]" />
      </div>
    );
  }

  if (!lead) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-600">Lead nicht gefunden</p>
        <Button onClick={() => router.push('/admin/leads')} className="mt-4">
          Zurück zur Übersicht
        </Button>
      </div>
    );
  }

  const kalkulation = lead.kalkulation;

  const getFormularDatenDisplay = () => {
    if (kalkulation?.formularDaten) {
      return kalkulation.formularDaten;
    }

    if (kalkulation?.aufschluesselung && Array.isArray(kalkulation.aufschluesselung)) {
      const aufschluesselung = kalkulation.aufschluesselung;
      const extractedData: any = {};

      aufschluesselung.forEach((item: any) => {
        if (item.kategorie && item.antwort) {
          if (item.kategorie === 'care_start_timing') {
            extractedData.care_start_timing = item.antwort;
          } else if (item.kategorie === 'betreuung_fuer') {
            extractedData.betreuung_fuer = item.antwort;
          } else if (item.kategorie === 'pflegegrad') {
            extractedData.pflegegrad = item.antwort;
          } else if (item.kategorie === 'weitere_personen') {
            extractedData.weitere_personen = item.antwort;
          } else if (item.kategorie === 'mobilitaet') {
            extractedData.mobilitaet = item.antwort;
          } else if (item.kategorie === 'nachteinsaetze') {
            extractedData.nachteinsaetze = item.antwort;
          } else if (item.kategorie === 'deutschkenntnisse') {
            extractedData.deutschkenntnisse = item.antwort;
          } else if (item.kategorie === 'erfahrung') {
            extractedData.erfahrung = item.antwort;
          } else if (item.kategorie === 'fuehrerschein') {
            extractedData.fuehrerschein = item.antwort;
          } else if (item.kategorie === 'geschlecht') {
            extractedData.geschlecht = item.antwort;
          }
        }
      });

      if (Object.keys(extractedData).length > 0) {
        return extractedData;
      }
    }

    return null;
  };

  const formularDaten = getFormularDatenDisplay();

  // Select für den Editor: rendert den aktuell gespeicherten Wert als
  // Extra-Option, wenn er außerhalb des Kanons liegt (sehr-gut-sa aus dem
  // SA-Portal, 1-2-wochen aus dem alten Select) — ein kontrollierter Select
  // mit unbekanntem value zeigt sonst die erste Option, und der nächste Save
  // erzeugte einen Phantom-Diff. `leer` = Option „— nicht angegeben —" ('').
  // pflegegrad ist eine Zahl (0 = Kein Pflegegrad).
  const angabenSelect = (field: string, options: Array<[string, string]>, leer = false) => {
    const raw = editedData?.[field];
    const value = raw == null ? '' : String(raw);
    const known = options.some(([v]) => v === value) || (leer && value === '');
    return (
      <select
        value={value}
        onChange={(e) => setEditedData({ ...editedData, [field]: field === 'pflegegrad' ? parseInt(e.target.value, 10) : e.target.value })}
        className="w-full px-3 py-2 border rounded-md"
      >
        {leer && <option value="">— nicht angegeben —</option>}
        {!known && <option value={value}>{value} (gespeicherter Wert)</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="outline"
            onClick={() => router.push('/admin/leads')}
            className="flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Zurück
          </Button>
          <div>
            <h1 className="text-3xl font-bold text-gray-900">
              {kontaktAnzeige(lead).name} #{lead.id.slice(0, 8)}
            </h1>
            <p className="text-gray-600 mt-1">Lead-Details und Timeline</p>
          </div>
        </div>
        {kalkulation && (
          <Button
            onClick={handleOpenKalkulation}
            className="flex items-center gap-2 bg-[#5C4A32] hover:bg-[#4A3A28]"
          >
            <FileText className="w-4 h-4" />
            Kalkulation anzeigen
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="p-6">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold">Kontaktinformationen</h2>
              {!isEditingContact && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleEditContactStart}
                  className="flex items-center gap-2"
                >
                  <Edit className="w-4 h-4" />
                  Bearbeiten
                </Button>
              )}
            </div>

            {isEditingContact ? (
              <div className="space-y-4">
                <div>
                  <label className="text-sm font-medium text-gray-700 block mb-1">
                    Anrede
                  </label>
                  <select
                    value={editedContact.anrede}
                    onChange={(e) =>
                      setEditedContact({ ...editedContact, anrede: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#5C4A32]"
                  >
                    <option value="">Automatisch ermitteln</option>
                    <option value="Herr">Herr</option>
                    <option value="Frau">Frau</option>
                    <option value="Familie">Familie</option>
                  </select>
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 block mb-1">
                    Vorname
                  </label>
                  <input
                    type="text"
                    value={editedContact.vorname}
                    onChange={(e) =>
                      setEditedContact({ ...editedContact, vorname: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#5C4A32]"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 block mb-1">
                    Nachname
                  </label>
                  <input
                    type="text"
                    value={editedContact.nachname}
                    onChange={(e) =>
                      setEditedContact({ ...editedContact, nachname: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#5C4A32]"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 block mb-1">
                    Anrede-Text (individuell)
                  </label>
                  <input
                    type="text"
                    value={editedContact.anrede_text || ''}
                    onChange={(e) =>
                      setEditedContact({ ...editedContact, anrede_text: e.target.value })
                    }
                    placeholder="z.B. Sehr geehrte Frau Schmidt"
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#5C4A32]"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Optional: Überschreibt die automatische Anrede in der Kalkulation
                  </p>
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 block mb-1">
                    E-Mail
                  </label>
                  <input
                    type="email"
                    value={editedContact.email || ''}
                    onChange={(e) =>
                      setEditedContact({ ...editedContact, email: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#5C4A32]"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 block mb-1">
                    E-Mail in Kopie <span className="text-gray-400 font-normal">(optional)</span>
                  </label>
                  <input
                    type="email"
                    value={editedContact.email_cc || ''}
                    onChange={(e) =>
                      setEditedContact({ ...editedContact, email_cc: e.target.value })
                    }
                    placeholder="z. B. Tochter oder Sohn"
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#5C4A32]"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Bekommt jede Kundenmail als Kopie — beide Adressen sehen einander.
                  </p>
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 block mb-1">
                    Telefon
                  </label>
                  <input
                    type="tel"
                    value={editedContact.telefon || ''}
                    onChange={(e) =>
                      setEditedContact({ ...editedContact, telefon: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#5C4A32]"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 block mb-1">
                    Telefon 2
                  </label>
                  <input
                    type="tel"
                    value={editedContact.telefon_2 || ''}
                    onChange={(e) =>
                      setEditedContact({ ...editedContact, telefon_2: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#5C4A32]"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <Button
                    onClick={handleSaveContact}
                    disabled={isSaving}
                    className="flex-1 bg-[#5C4A32] hover:bg-[#4A3A28]"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Speichern...
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4 mr-2" />
                        Speichern
                      </>
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={handleEditContactCancel}
                    disabled={isSaving}
                    className="flex-1"
                  >
                    <X className="w-4 h-4 mr-2" />
                    Abbrechen
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Bei einem Vermittler-Lead adressieren die Felder oben die
                    Agentur; der Haushalt steht in patient_* und war hier bisher
                    nirgends zu sehen (der Block weiter unten haengt an
                    order_confirmed_at, das ein Vermittler-Lead nie hat). */}
                {lead.vermittler && lead.patient_nachname && (
                  <div className="flex items-start gap-3 rounded-md bg-amber-50 border border-amber-200 p-3">
                    <User className="w-5 h-5 text-amber-700 mt-0.5" />
                    <div>
                      <p className="text-sm text-amber-800">Kunde (über Vermittler)</p>
                      <p className="font-medium">
                        {[lead.patient_anrede, lead.patient_vorname, lead.patient_nachname].filter(Boolean).join(' ')}
                      </p>
                      {(lead.patient_street || lead.kalkulation?.formularDaten?.plz) && (
                        <p className="text-sm text-gray-600">
                          {[lead.patient_street, [lead.kalkulation?.formularDaten?.plz, lead.kalkulation?.formularDaten?.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
                        </p>
                      )}
                    </div>
                  </div>
                )}
                {lead.anrede && (
                  <div className="flex items-center gap-3">
                    <User className="w-5 h-5 text-gray-400" />
                    <div>
                      <p className="text-sm text-gray-600">Anrede</p>
                      <p className="font-medium">{lead.anrede}</p>
                    </div>
                  </div>
                )}
                {lead.vorname && (
                  <div className="flex items-center gap-3">
                    <User className="w-5 h-5 text-gray-400" />
                    <div>
                      <p className="text-sm text-gray-600">Vorname</p>
                      <p className="font-medium">{lead.vorname}</p>
                    </div>
                  </div>
                )}
                {lead.nachname && (
                  <div className="flex items-center gap-3">
                    <User className="w-5 h-5 text-gray-400" />
                    <div>
                      <p className="text-sm text-gray-600">Nachname</p>
                      <p className="font-medium">{lead.nachname}</p>
                    </div>
                  </div>
                )}
                {(lead as any).anrede_text && (
                  <div className="flex items-center gap-3">
                    <User className="w-5 h-5 text-gray-400" />
                    <div>
                      <p className="text-sm text-gray-600">Individuelle Anrede</p>
                      <p className="font-medium">{(lead as any).anrede_text}</p>
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <Mail className="w-5 h-5 text-gray-400" />
                  <div>
                    <p className="text-sm text-gray-600">E-Mail</p>
                    <p className="font-medium">{lead.email}</p>
                  </div>
                </div>
                {lead.telefon && (
                  <div className="flex items-center gap-3">
                    <Phone className="w-5 h-5 text-gray-400" />
                    <div>
                      <p className="text-sm text-gray-600">Telefon</p>
                      <p className="font-medium">{lead.telefon}</p>
                    </div>
                  </div>
                )}
                {lead.telefon_2 && (
                  <div className="flex items-center gap-3">
                    <Phone className="w-5 h-5 text-gray-400" />
                    <div>
                      <p className="text-sm text-gray-600">Telefon 2</p>
                      <p className="font-medium">{lead.telefon_2}</p>
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <Calendar className="w-5 h-5 text-gray-400" />
                  <div>
                    <p className="text-sm text-gray-600">Erstellt am</p>
                    <p className="font-medium">
                      {new Date(lead.created_at).toLocaleString('de-DE')}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </Card>

          {lead.order_confirmed_at && (
            <Card className="p-6">
              <div className="flex items-center gap-2 mb-5">
                <MapPin className="w-5 h-5 text-[#5C4A32]" />
                <h2 className="text-xl font-bold">Beauftragung & Einsatzort</h2>
                <span className="ml-auto text-xs text-gray-500">
                  {new Date(lead.order_confirmed_at).toLocaleString('de-DE')}
                </span>
              </div>

              <div className="space-y-5">
                {/* Kontaktperson (aktualisiert bei Beauftragung) */}
                <div>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Kontaktperson (bestätigt)</p>
                  <div className="grid grid-cols-2 gap-3">
                    {lead.anrede_text && (
                      <div>
                        <p className="text-sm text-gray-500">Anrede</p>
                        <p className="font-medium">{lead.anrede_text}</p>
                      </div>
                    )}
                    {lead.vorname && (
                      <div>
                        <p className="text-sm text-gray-500">Name</p>
                        <p className="font-medium">{lead.vorname} {lead.nachname}</p>
                      </div>
                    )}
                    {lead.email && (
                      <div>
                        <p className="text-sm text-gray-500">E-Mail</p>
                        <p className="font-medium">{lead.email}</p>
                      </div>
                    )}
                    {lead.telefon && (
                      <div>
                        <p className="text-sm text-gray-500">Telefon</p>
                        <p className="font-medium">{lead.telefon}</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Einsatzort / Zu betreuende Person */}
                {(lead.patient_vorname || lead.patient_street) && (
                  <div className="border-t pt-4">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Zu betreuende Person & Einsatzort</p>
                    <div className="grid grid-cols-2 gap-3">
                      {(lead.patient_anrede || lead.patient_vorname || lead.patient_nachname) && (
                        <div className="col-span-2">
                          <p className="text-sm text-gray-500">Person</p>
                          <p className="font-medium">
                            {[lead.patient_anrede, lead.patient_vorname, lead.patient_nachname].filter(Boolean).join(' ')}
                          </p>
                        </div>
                      )}
                      {lead.patient_street && (
                        <div className="col-span-2">
                          <p className="text-sm text-gray-500">Adresse</p>
                          <p className="font-medium">
                            {lead.patient_street}, {lead.patient_zip} {lead.patient_city}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Besondere Anforderungen */}
                {lead.special_requirements && (
                  <div className="border-t pt-4">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Besondere Anforderungen</p>
                    <p className="text-sm text-gray-700 whitespace-pre-wrap">{lead.special_requirements}</p>
                  </div>
                )}
              </div>
            </Card>
          )}

          {vertrag && (
            <Card className="p-6">
              <h2 className="text-xl font-bold mb-4">Vertragsdaten</h2>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-gray-600">Patient</p>
                    <p className="font-medium">
                      {vertrag.patient_vorname} {vertrag.patient_nachname}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600">Geburtsdatum</p>
                    <p className="font-medium">
                      {new Date(vertrag.patient_geburtsdatum).toLocaleDateString('de-DE')}
                    </p>
                  </div>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Adresse</p>
                  <p className="font-medium">
                    {vertrag.patient_strasse}, {vertrag.patient_plz}{' '}
                    {vertrag.patient_ort}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Einsatzort</p>
                  <p className="font-medium">
                    {vertrag.einsatzort_strasse}, {vertrag.einsatzort_plz}{' '}
                    {vertrag.einsatzort_ort}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Gewünschter Start</p>
                  <p className="font-medium">
                    {new Date(vertrag.startdatum).toLocaleDateString('de-DE')}
                  </p>
                </div>
              </div>
            </Card>
          )}

          {kalkulation && (
            <>
              {formularDaten && (
                <Card className="p-6">
                  <div className="flex justify-between items-center mb-4">
                    <h2 className="text-xl font-bold">Eingaben des Kunden</h2>
                    {!isEditMode ? (
                      lead.kalkulation?.formularDaten ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleEditStart}
                          className="flex items-center gap-2"
                        >
                          <Edit className="w-4 h-4" />
                          Bearbeiten
                        </Button>
                      ) : (
                        <span className="text-xs text-gray-500">Legacy-Lead ohne formularDaten — nicht bearbeitbar</span>
                      )
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 justify-end">
                        <label className="flex items-center gap-1 text-xs text-gray-600 mr-2">
                          <input type="checkbox" checked={kundenMail} onChange={(e) => setKundenMail(e.target.checked)} />
                          Kunden per E-Mail über den neuen Preis informieren
                        </label>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleEditCancel}
                          disabled={isSaving || isRecalculating}
                          className="flex items-center gap-2"
                        >
                          <X className="w-4 h-4" />
                          Abbrechen
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSaveAngaben(false)}
                          disabled={isSaving || isRecalculating}
                          className="flex items-center gap-2"
                        >
                          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                          Speichern
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => handleSaveAngaben(true)}
                          disabled={isSaving || isRecalculating}
                          className="flex items-center gap-2 bg-[#5C4A32] hover:bg-[#4A3A28]"
                        >
                          {isRecalculating ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <RefreshCw className="w-4 h-4" />
                          )}
                          Neu berechnen &amp; speichern
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Ab wann wird eine Betreuung benötigt?</p>
                      {isEditMode ? (
                        angabenSelect('care_start_timing', [['sofort', 'Sofort'], ['2-4-wochen', 'In 2–4 Wochen'], ['1-2-monate', 'In 1–2 Monaten'], ['unklar', 'Ich informiere mich nur']], true)
                      ) : (
                        <p className="font-medium">
                          {lead.care_start_timing
                            ? (LABELS.care_start_timing[lead.care_start_timing] ?? lead.care_start_timing)
                            : '—'}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Betreuung für</p>
                      {isEditMode ? (
                        angabenSelect('betreuung_fuer', [['1-person', '1 Person'], ['ehepaar', 'Ehepaar']])
                      ) : (
                        <p className="font-medium">
                          {formularDaten.betreuung_fuer === '1-person' ? '1 Person' : 'Ehepaar'}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Pflegegrad</p>
                      {isEditMode ? (
                        angabenSelect('pflegegrad', [['0', 'Kein Pflegegrad'], ['1', 'Pflegegrad 1'], ['2', 'Pflegegrad 2'], ['3', 'Pflegegrad 3'], ['4', 'Pflegegrad 4'], ['5', 'Pflegegrad 5']])
                      ) : (
                        <p className="font-medium">Pflegegrad {formularDaten.pflegegrad}</p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Weitere Personen im Haushalt</p>
                      {isEditMode ? (
                        angabenSelect('weitere_personen', [['nein', 'Nein'], ['ja', 'Ja']])
                      ) : (
                        <p className="font-medium">
                          {formularDaten.weitere_personen === 'ja' ? 'Ja' : 'Nein'}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Mobilität</p>
                      {isEditMode ? (
                        angabenSelect('mobilitaet', [['mobil', 'Mobil'], ['rollator', 'Rollator'], ['rollstuhl', 'Rollstuhl'], ['bettlaegerig', 'Bettlägerig']])
                      ) : (
                        <p className="font-medium capitalize">{formularDaten.mobilitaet}</p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Nachteinsätze</p>
                      {isEditMode ? (
                        angabenSelect('nachteinsaetze', [['nein', 'Nein'], ['gelegentlich', 'Gelegentlich'], ['taeglich', 'Täglich'], ['mehrmals', 'Mehrmals']])
                      ) : (
                        <p className="font-medium capitalize">{formularDaten?.nachteinsaetze || 'Nein'}</p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Deutschkenntnisse</p>
                      {isEditMode ? (
                        angabenSelect('deutschkenntnisse', [['grundlegend', 'Grundlegend'], ['kommunikativ', 'Kommunikativ'], ['sehr-gut', 'Gut']])
                      ) : (
                        <p className="font-medium capitalize">
                          {formularDaten?.deutschkenntnisse?.replace('-', ' ') || 'Grundlegend'}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Erfahrung</p>
                      {isEditMode ? (
                        angabenSelect('erfahrung', [['einsteiger', 'Einsteiger'], ['erfahren', 'Erfahren'], ['sehr-erfahren', 'Sehr erfahren']], true)
                      ) : (
                        <p className="font-medium capitalize">
                          {formularDaten?.erfahrung?.replace('-', ' ') || 'Einsteiger'}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Führerschein</p>
                      {isEditMode ? (
                        angabenSelect('fuehrerschein', [['egal', 'Egal'], ['ja', 'Ja'], ['nein', 'Nein']], true)
                      ) : (
                        <p className="font-medium capitalize">
                          {formularDaten?.fuehrerschein === 'egal' ? 'Egal' : formularDaten?.fuehrerschein === 'ja' ? 'Ja' : formularDaten?.fuehrerschein === 'nein' ? 'Nein' : 'Egal'}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 mb-1">Geschlecht Betreuungskraft</p>
                      {isEditMode ? (
                        angabenSelect('geschlecht', [['egal', 'Egal'], ['weiblich', 'Weiblich'], ['maennlich', 'Männlich']], true)
                      ) : (
                        <p className="font-medium capitalize">
                          {formularDaten?.geschlecht === 'egal' ? 'Egal' : formularDaten?.geschlecht === 'weiblich' ? 'Weiblich' : formularDaten?.geschlecht === 'maennlich' ? 'Männlich' : 'Egal'}
                        </p>
                      )}
                    </div>
                  </div>
                  {isEditMode && (
                    <div className="mt-4 p-3 bg-blue-50 rounded-md text-sm text-blue-800 space-y-1">
                      <p>
                        <strong>Speichern</strong> übernimmt die Angaben ohne neuen Preis; <strong>Neu berechnen &amp; speichern</strong>
                        {' '}rechnet die Kalkulation neu (Kundenmail „Aktualisiertes Angebot" nur bei Preisänderung und gesetztem Häkchen).
                      </p>
                      <p>
                        Nach Mamamia gehen nur die geänderten Felder: Personenzahl, Pflegegrad, Mobilität, Nachteinsätze
                        (gelten dort für beide Personen), weitere Personen, Wunsch-Sprache/-Führerschein/-Geschlecht,
                        Budget bei Neuberechnung. Nicht nach Mamamia: Betreuungsbeginn, Erfahrung.
                      </p>
                    </div>
                  )}
                  {angabenStatus && (
                    <div className={`mt-4 p-3 rounded-md text-sm ${
                      angabenStatus.fehler || angabenStatus.mamamia.status === 'error' ? 'bg-red-50 text-red-800'
                        : angabenStatus.mamamia.status === 'ok' ? 'bg-green-50 text-green-800'
                        : 'bg-gray-50 text-gray-700'}`}>
                      {angabenStatus.fehler ? (
                        <p>❌ {angabenStatus.fehler}</p>
                      ) : angabenStatus.unveraendert ? (
                        <p>Keine Änderung — nichts gespeichert.</p>
                      ) : (
                        <>
                          <p>
                            Mamamia: {angabenStatus.mamamia.status === 'ok' ? '✅' : angabenStatus.mamamia.status === 'error' ? '❌' : '—'}{' '}
                            {angabenStatus.mamamia.message}
                            {angabenStatus.mamamia.patient_ids?.length ? ` — Patienten ${angabenStatus.mamamia.patient_ids.join(', ')} im MM-Panel reduzieren` : ''}
                          </p>
                          {angabenStatus.mail && (
                            <p>
                              Kundenmail: {angabenStatus.mail === 'angestossen' ? 'angestoßen' : angabenStatus.mail === 'error' ? 'Fehler (siehe Server-Log)' : 'nicht gesendet'}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  {lead.kalkulation?.mamamia_sync_pending && (
                    <div className="mt-3 p-3 rounded-md bg-amber-50 text-amber-900 text-sm flex flex-wrap items-center justify-between gap-2">
                      <span>
                        ⚠️ Mamamia-Sync ausstehend ({lead.kalkulation.mamamia_sync_pending.felder.join(', ') || 'Budget'}):
                        {' '}{lead.kalkulation.mamamia_sync_pending.error}
                      </span>
                      <Button size="sm" variant="outline" onClick={handleResyncRetry} disabled={isResyncing} className="flex items-center gap-2">
                        {isResyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                        Mamamia erneut synchronisieren
                      </Button>
                    </div>
                  )}
                </Card>
              )}

              <Card className="p-6">
                <h2 className="text-xl font-bold mb-4">Preisberechnung</h2>
                <div className="space-y-3">
                  {kalkulation.aufschluesselung && kalkulation.aufschluesselung.length > 0 ? (
                    <>
                      <div className="bg-[#F8F7F5] rounded-lg p-3">
                        <div className="flex justify-between items-center">
                          <span className="text-sm font-medium text-gray-700">Basispreis</span>
                          <span className="font-bold text-gray-900">
                            {(
                              kalkulation.bruttopreis -
                              kalkulation.aufschluesselung.reduce(
                                (sum: number, item: any) => sum + item.aufschlag,
                                0
                              )
                            ).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}{' '}
                            €
                          </span>
                        </div>
                      </div>
                      {kalkulation.aufschluesselung.map((item: any, idx: number) => (
                        <div key={idx} className="bg-blue-50 rounded-lg p-3">
                          <div className="flex justify-between items-center">
                            <div>
                              <p className="text-sm font-medium text-gray-700">
                                {item.label}
                              </p>
                              <p className="text-xs text-gray-500 capitalize">
                                {item.kategorie.replace('_', ' ')}
                              </p>
                            </div>
                            <span className="font-bold text-blue-700">
                              + {item.aufschlag.toLocaleString('de-DE')} €
                            </span>
                          </div>
                        </div>
                      ))}
                      <div className="bg-gray-100 rounded-lg p-3 border-t-2 border-gray-300">
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-gray-900">Bruttopreis gesamt</span>
                          <span className="text-xl font-bold text-gray-900">
                            {kalkulation.bruttopreis?.toLocaleString('de-DE')} €
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="bg-[#F8F7F5] rounded-lg p-4">
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-gray-600">Bruttopreis</span>
                        <span className="font-bold text-gray-900">
                          {kalkulation.bruttopreis?.toLocaleString('de-DE')} €
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </Card>

              <Card className="p-6">
                <h2 className="text-xl font-bold mb-4">Entlastungen & Zuschüsse</h2>
                <div className="space-y-3">
                  {kalkulation.zuschüsse?.items && kalkulation.zuschüsse.items.length > 0 ? (
                    <>
                      {kalkulation.zuschüsse.items.map((zuschuss: any, idx: number) => (
                        <div
                          key={idx}
                          className={`rounded-lg p-4 ${
                            zuschuss.in_kalkulation
                              ? 'bg-green-50 border-2 border-green-200'
                              : 'bg-gray-50'
                          }`}
                        >
                          <div className="flex justify-between items-start mb-2">
                            <div className="flex-1">
                              <p className="font-medium text-gray-900">{zuschuss.label}</p>
                              {zuschuss.beschreibung && (
                                <p className="text-xs text-gray-600 mt-1">
                                  {zuschuss.beschreibung}
                                </p>
                              )}
                            </div>
                            <div className="text-right ml-4">
                              <p className="font-bold text-green-700">
                                {zuschuss.betrag_monatlich?.toLocaleString('de-DE')} €
                              </p>
                              <p className="text-xs text-gray-500">pro Monat</p>
                            </div>
                          </div>
                          {zuschuss.hinweis && (
                            <p className="text-xs text-gray-600 mt-2 italic">
                              💡 {zuschuss.hinweis}
                            </p>
                          )}
                          {zuschuss.in_kalkulation && (
                            <p className="text-xs text-green-700 font-medium mt-2">
                              ✓ In Eigenanteil-Berechnung berücksichtigt
                            </p>
                          )}
                        </div>
                      ))}
                      <div className="bg-green-100 rounded-lg p-4 border-t-2 border-green-300 mt-4">
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-gray-900">
                            Entlastung gesamt (in Kalkulation)
                          </span>
                          <span className="text-xl font-bold text-green-700">
                            - {kalkulation.zuschüsse.gesamt?.toLocaleString('de-DE')} €
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-gray-500">Keine Zuschüsse verfügbar</p>
                  )}
                </div>
              </Card>

              <Card className="p-6 bg-gradient-to-br from-[#5C4A32] to-[#8B7355]">
                <h2 className="text-xl font-bold mb-4 text-white">
                  Finales Angebot (monatlich)
                </h2>
                <div className="space-y-3">
                  <div className="flex justify-between items-center text-white/90">
                    <span className="text-sm">Bruttopreis</span>
                    <span className="font-medium">
                      {kalkulation.bruttopreis?.toLocaleString('de-DE')} €
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-white/90">
                    <span className="text-sm">Abzgl. Entlastungen</span>
                    <span className="font-medium">
                      - {kalkulation.zuschüsse?.gesamt?.toLocaleString('de-DE')} €
                    </span>
                  </div>
                  <div className="border-t border-white/30 pt-3">
                    <div className="flex justify-between items-center">
                      <span className="text-lg font-bold text-white">
                        Eigenanteil des Kunden
                      </span>
                      <span className="text-3xl font-bold text-white">
                        {kalkulation.eigenanteil?.toLocaleString('de-DE')} €
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-white/70 mt-2">
                    Zzgl. Kost & Logis, Fahrtkosten sowie Feiertagszuschläge
                  </p>
                </div>
              </Card>
            </>
          )}
        </div>

        <div className="space-y-6">
          {/* Wartet hier jemand auf einen Anruf, gehoert das nach oben und
              nicht in die Ereignisliste — mit der Nummer als Wahl-Link, damit
              man sie nicht abtippt. Der juengste Eintrag zaehlt: wer zweimal
              bittet, wartet immer noch. */}
          {(() => {
            const bitten = events.filter((e: any) => e.event_type === 'rueckruf_erbeten');
            if (!bitten.length) return null;
            const r = bitten[0].metadata || {};
            const wann = bitten[0].created_at
              ? new Date(bitten[0].created_at).toLocaleString('de-DE',
                  { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
              : null;
            return (
              <Card className="p-5 bg-amber-50 border-amber-300">
                <div className="flex items-start gap-3">
                  <Phone className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-amber-900">
                      Dieser Kunde hat um einen Rückruf gebeten
                      {bitten.length > 1 && <> · {bitten.length}×</>}
                    </p>
                    <p className="text-sm text-amber-900 mt-1">
                      {r.name || '—'}
                      {r.telefon && (
                        <> · <a href={`tel:${String(r.telefon).replace(/[^\d+]/g, '')}`}
                               className="font-semibold hover:underline">{r.telefon}</a></>
                      )}
                      {wann && <span className="text-amber-700"> · {wann}</span>}
                    </p>
                    {r.anlass && (
                      <p className="text-sm text-amber-800 mt-1">Es ging um: „{r.anlass}"</p>
                    )}
                    <p className="text-xs text-amber-800 mt-2">
                      Pria hat zugesagt, dass sich jemand meldet — täglich zwischen 8 und 20 Uhr.
                    </p>
                  </div>
                </div>
              </Card>
            );
          })()}

          {priaSid && (
            <Card className="p-5 bg-emerald-50 border-emerald-200">
              <div className="flex items-start gap-3">
                <MessageSquare className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-emerald-900">Dieser Lead kam aus dem Chat</p>
                  <p className="text-sm text-emerald-800 mt-0.5">
                    Pria hat das Gespräch mitgeschrieben — inklusive der Fragen vor der Kontaktaufnahme.
                  </p>
                  <a
                    href={`/admin/gespraeche?sid=${encodeURIComponent(priaSid)}`}
                    className="inline-flex items-center gap-1.5 mt-2 text-sm font-semibold text-emerald-800 hover:underline"
                  >
                    Gespräch ansehen →
                  </a>
                </div>
              </div>
            </Card>
          )}

          <Card className="p-6">
            <h2 className="text-xl font-bold mb-4">Status</h2>
            <div className="space-y-4">
              <div>
                <p className="text-sm text-gray-600 mb-2">Aktueller Status</p>
                <span
                  className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                    lead.status === 'vertrag_abgeschlossen'
                      ? 'bg-green-100 text-green-800'
                      : lead.status === 'angebot_requested'
                      ? 'bg-orange-100 text-orange-800'
                      : lead.status === 'folge_einsatz'
                      ? 'bg-blue-100 text-blue-800'
                      : lead.status === 'nicht_interessiert'
                      ? 'bg-gray-200 text-gray-600'
                      : 'bg-yellow-100 text-yellow-800'
                  }`}
                >
                  {lead.status === 'vertrag_abgeschlossen'
                    ? 'Vertrag abgeschlossen'
                    : lead.status === 'angebot_requested'
                    ? 'Angebot angefordert'
                    : lead.status === 'info_requested'
                    ? 'Info angefordert'
                    : lead.status === 'folge_einsatz'
                    ? 'Folge-Einsatz'
                    : lead.status === 'nicht_interessiert'
                    ? 'Nicht interessiert'
                    : lead.status}
                </span>
              </div>

              {lead.status !== 'nicht_interessiert' && lead.status !== 'vertrag_abgeschlossen' && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-gray-700">Aktionen</p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSavingStatus}
                    onClick={() => handleSetStatus('nicht_interessiert')}
                    className="w-full flex items-center gap-2 border-gray-300 text-gray-700 hover:bg-gray-50 hover:border-gray-400"
                  >
                    <BellOff className="w-4 h-4" />
                    Nachfassmails stoppen
                  </Button>
                </div>
              )}

              {lead.status === 'nicht_interessiert' && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSavingStatus}
                  onClick={() => handleSetStatus('angebot_requested')}
                  className="w-full flex items-center gap-2 border-[#5C4A32] text-[#5C4A32] hover:bg-[#5C4A32] hover:text-white"
                >
                  <CheckCircle className="w-4 h-4" />
                  Lead reaktivieren
                </Button>
              )}
              {lead.token && (() => {
                const portalBase =
                  PORTAL_BASIS;
                const portalUrl = `${portalBase}/?token=${encodeURIComponent(lead.token)}`;
                const copy = async (
                  text: string,
                  setFlag: (v: boolean) => void,
                ): Promise<void> => {
                  try {
                    await navigator.clipboard.writeText(text);
                    setFlag(true);
                    setTimeout(() => setFlag(false), 2000);
                  } catch (err) {
                    console.error('clipboard write failed:', err);
                  }
                };
                const isExpired =
                  lead.token_expires_at &&
                  new Date(lead.token_expires_at) < new Date();
                return (
                  <div className="space-y-3">
                    <p className="text-sm text-gray-600">Vertrags-Token</p>
                    {/* Token + Copy */}
                    <div className="flex items-start gap-2">
                      <p className="flex-1 text-xs font-mono bg-gray-100 p-2 rounded break-all">
                        {lead.token}
                      </p>
                      <button
                        type="button"
                        onClick={() => copy(lead.token, setTokenCopied)}
                        title="Token kopieren"
                        className="px-3 py-2 text-xs font-semibold text-gray-700 hover:text-gray-900 hover:bg-gray-100 rounded border border-gray-200 flex items-center gap-1.5 transition-colors flex-shrink-0"
                      >
                        {tokenCopied ? (
                          <Check className="w-3.5 h-3.5 text-green-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {tokenCopied ? 'Kopiert' : 'Token'}
                      </button>
                    </div>
                    {/* Portal URL + Copy */}
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Portal-Link für den Kunden</p>
                      <div className="flex items-start gap-2">
                        <p className="flex-1 text-xs font-mono bg-gray-50 p-2 rounded break-all text-gray-600">
                          {portalUrl}
                        </p>
                        <button
                          type="button"
                          onClick={() => copy(portalUrl, setUrlCopied)}
                          title="Portal-Link kopieren"
                          className="px-3 py-2 text-xs font-semibold text-white bg-[#5C4A32] hover:bg-[#4A3B26] rounded flex items-center gap-1.5 transition-colors flex-shrink-0"
                        >
                          {urlCopied ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {urlCopied ? 'Kopiert' : 'Link'}
                        </button>
                      </div>
                    </div>
                    {lead.token_used && (
                      <p className="text-xs text-green-600">✓ Verwendet</p>
                    )}
                    {lead.token_expires_at && !isExpired && (
                      <p className="text-xs text-gray-500">
                        Gültig bis:{' '}
                        {new Date(lead.token_expires_at).toLocaleDateString('de-DE')}
                      </p>
                    )}
                    {isExpired && (
                      <p className="text-xs text-red-600 font-semibold">
                        ⚠ Token abgelaufen ({new Date(lead.token_expires_at).toLocaleDateString('de-DE')}) — der Kunde kann den Link nicht mehr nutzen.
                      </p>
                    )}
                    {/* Token rotation buttons — admin can force a fresh
                        token (extends expiry +14 days, marks token_used=false).
                        Silent variant skips the customer e-mail. */}
                    <div className="flex flex-col gap-2 pt-2 border-t border-gray-100">
                      <p className="text-xs text-gray-500">Token erneuern</p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isRotating}
                          onClick={() => handleRotateToken('admin-silent')}
                          className="flex items-center gap-1.5"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isRotating ? 'animate-spin' : ''}`} />
                          Nur rotieren (ohne Mail)
                        </Button>
                        <Button
                          size="sm"
                          disabled={isRotating}
                          onClick={() => handleRotateToken('admin-with-email')}
                          className="flex items-center gap-1.5 bg-[#5C4A32] hover:bg-[#4A3B26]"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Rotieren + Mail an Kunden
                        </Button>
                      </div>
                      {rotateStatus.kind === 'success' && (
                        <p className="text-xs text-green-600 font-semibold">
                          ✓ Neuer Token aktiv{rotateStatus.sentEmail && ' — E-Mail an Kunden versendet'}
                        </p>
                      )}
                      {rotateStatus.kind === 'error' && (
                        <p className="text-xs text-red-600 font-semibold">
                          ✗ Rotation fehlgeschlagen ({rotateStatus.message})
                        </p>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Mamamia-Verknüpfung (read-only) — welcher Mamamia-Kunde
                  diesem Lead beim Portal-Onboarding zugeordnet wurde. Daten
                  stammen aus dem leads-Select('*'); reiner Abgleich fürs Team
                  (z.B. um Doppel-Anlagen in Mamamia zu erkennen). Gesetzt erst
                  beim Onboarding — vorher ist der Kunde noch nicht verknüpft. */}
              <div className="pt-3 border-t border-gray-100">
                <p className="text-sm text-gray-600 mb-1">Mamamia</p>
                {lead.mamamia_customer_id ? (
                  <div className="space-y-1">
                    <p className="text-xs text-gray-700">
                      Kunden-ID (MM):{' '}
                      <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">{lead.mamamia_customer_id}</span>
                    </p>
                    {lead.mamamia_job_offer_id && (
                      <p className="text-xs text-gray-700">
                        Job-Offer-ID:{' '}
                        <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">{lead.mamamia_job_offer_id}</span>
                      </p>
                    )}
                    {lead.mamamia_onboarded_at && (
                      <p className="text-xs text-gray-500">
                        Onboardet: {new Date(lead.mamamia_onboarded_at).toLocaleString('de-DE')}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">Noch nicht im Portal onboardet</p>
                )}
              </div>
            </div>
          </Card>

          {/* Multi-Job (Bug #25): alle Einsätze des Kunden aus dem lead_jobs-
              Mirror. Follow-up-Jobs (neuer Termin in Mamamia) erscheinen hier
              mit Status + Zeitraum + Bewerbungszähler — Konditionen können
              sich pro Einsatz ändern, der Mirror wird vom detect-Cron alle
              15 Min (aktive Leads) bzw. ≤6h (Discovery) aktualisiert. */}
          {leadJobs.length > 0 && (
            <Card className="p-6">
              <h2 className="text-xl font-bold mb-3">
                Einsätze (Mamamia) {leadJobs.length > 1 && (
                  <span className="ml-1 text-sm font-semibold text-[#8B7355]">× {leadJobs.length}</span>
                )}
              </h2>
              <div className="space-y-2">
                {leadJobs.map((job: any) => {
                  const jobStatusStyles: Record<string, { label: string; className: string }> = {
                    geplant: { label: 'Geplant', className: 'bg-blue-50 text-blue-700 border-blue-200' },
                    gebucht: { label: 'Gebucht', className: 'bg-green-50 text-green-700 border-green-200' },
                    abgeschlossen: { label: 'Abgeschlossen', className: 'bg-gray-100 text-gray-600 border-gray-200' },
                    storniert: { label: 'Storniert', className: 'bg-red-50 text-red-600 border-red-200' },
                  };
                  const s = jobStatusStyles[job.status] ?? { label: job.status, className: 'bg-gray-100 text-gray-600 border-gray-200' };
                  const zeitraum = job.anreise
                    ? `${new Date(job.anreise).toLocaleDateString('de-DE')}${job.abreise ? ` – ${new Date(job.abreise).toLocaleDateString('de-DE')}` : ' – offen'}`
                    : '—';
                  return (
                    <div key={job.id} className="flex items-center justify-between gap-3 rounded-lg border border-gray-100 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-800">
                          Job <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded text-xs">{job.mamamia_job_offer_id}</span>
                          {job.mamamia_job_offer_id === lead.mamamia_job_offer_id && (
                            <span className="ml-1.5 text-[10px] text-gray-400">(Erst-Einsatz)</span>
                          )}
                        </p>
                        <p className="text-xs text-gray-500">
                          {zeitraum}
                          {job.pflegekraft ? ` · ${job.pflegekraft}` : ''}
                          {job.status === 'geplant' && job.bewerbungen != null ? ` · ${job.bewerbungen} Bewerbung${job.bewerbungen === 1 ? '' : 'en'}` : ''}
                        </p>
                      </div>
                      <span className={`text-[10px] font-bold border px-1.5 py-0.5 rounded-full flex-shrink-0 ${s.className}`}>{s.label}</span>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          <Card className="p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-gray-400" />
                Interne Notizen
              </h2>
              {!isEditingNotes && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsEditingNotes(true)}
                  className="text-xs"
                >
                  <Edit className="w-3 h-3 mr-1" />
                  Bearbeiten
                </Button>
              )}
            </div>
            {isEditingNotes ? (
              <div className="space-y-2">
                <textarea
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  rows={4}
                  placeholder="z.B. Kunde hat sich gemeldet, ruft nächste Woche zurück..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[#5C4A32] resize-none"
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={handleSaveNotes}
                    className="flex-1 bg-[#5C4A32] hover:bg-[#4A3A28] text-xs"
                  >
                    <Save className="w-3 h-3 mr-1" />
                    Speichern
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { setIsEditingNotes(false); setAdminNotes(lead.admin_notes || ''); }}
                    className="flex-1 text-xs"
                  >
                    <X className="w-3 h-3 mr-1" />
                    Abbrechen
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-600 whitespace-pre-wrap">
                {lead.admin_notes || <span className="text-gray-400 italic">Keine Notizen vorhanden</span>}
              </p>
            )}
          </Card>

          <Card className="p-6">
            <h2 className="text-xl font-bold mb-1">Timeline</h2>
            {scheduledEmails.length > 0 && (
              <div className="mb-5">
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Geplante & gesendete Mails</p>
                <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg overflow-hidden">
                  {scheduledEmails.map((email) => {
                    const emailTypeLabels: Record<string, string> = {
                      angebot: 'Angebot',
                      nachfass_1: 'Nachfassmail 1',
                      nachfass_2: 'Nachfassmail 2',
                      absage_nach_buchung: 'Absage-Mail',
                    };
                    const statusConfig: Record<string, { label: string; className: string }> = {
                      pending: { label: 'Geplant', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
                      processing: { label: 'Wird gesendet', className: 'bg-blue-50 text-blue-700 border border-blue-200' },
                      sent: { label: 'Gesendet', className: 'bg-green-50 text-green-700 border border-green-200' },
                      failed: { label: 'Fehlgeschlagen', className: 'bg-red-50 text-red-700 border border-red-200' },
                      cancelled: { label: 'Abgebrochen', className: 'bg-gray-100 text-gray-500 border border-gray-200' },
                    };
                    const absage = email.email_type === 'absage_nach_buchung' ? absageMailZeile(email, new Date()) : null;
                    const cfg = absage?.an === false ? { ...statusConfig.cancelled, label: 'Abgewählt' } : statusConfig[email.status] ?? { label: email.status, className: 'bg-gray-100 text-gray-500 border border-gray-200' };
                    const dateValue = email.status === 'sent' ? email.sent_at : email.scheduled_for;
                    const dateLabel = email.status === 'sent' ? 'Gesendet' : 'Geplant für';
                    return (
                      <div key={email.id} className="flex items-center gap-3 px-3 py-2.5 bg-white">
                        <Mail className="w-4 h-4 text-gray-400 flex-shrink-0" />
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-medium text-gray-800">
                            {emailTypeLabels[email.email_type] ?? email.email_type}
                          </span>
                          {(absage || dateValue) && (
                            <span className={`text-xs text-gray-400 ${absage ? 'block' : 'ml-2'}`}>
                              {absage ? absage.text : `${dateLabel}: ${new Date(dateValue).toLocaleString('de-DE')}`}
                            </span>
                          )}
                          {/* Empfänger nur bei noch nicht versendeten Mails: dort ist
                              er änderbar (Kontaktformular schreibt ihn um) und damit
                              die einzige Stelle, an der man das nachprüfen kann. */}
                          {(email.status === 'pending' || email.status === 'needs_review') && email.recipient_email && (
                            <span className="block text-xs text-gray-400 truncate">
                              An: {email.recipient_email}
                            </span>
                          )}
                        </div>
                        {absage && (
                          <label className="flex items-center gap-1.5 text-xs text-gray-600 flex-shrink-0 cursor-pointer">
                            <input type="checkbox" checked={absage.an} onChange={(e) => handleAbsageMail(email, e.target.checked)} />
                            Senden
                          </label>
                        )}
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${cfg.className}`}>
                          {cfg.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Aktivitäten</p>
            <div className="space-y-0">
              {events.length === 0 ? (
                <p className="text-sm text-gray-500">Keine Events vorhanden</p>
              ) : (
                events.map((event, idx) => {
                  const eventLabels: Record<string, { label: string; color: string }> = {
                    angebot_requested: { label: 'Anfrage eingegangen', color: 'bg-blue-600' },
                    angebot_requested_duplicate: { label: 'Erneute Anfrage (Duplikat)', color: 'bg-gray-400' },
                    website_einstieg: { label: 'Einstieg auf primundus.de', color: 'bg-gray-400' },
                    info_requested: { label: 'Info angefordert', color: 'bg-blue-400' },
                    info_requested_duplicate: { label: 'Info erneut angefordert (Duplikat)', color: 'bg-gray-400' },
                    email_eingangsbestaetigung_sent: { label: 'Eingangsbestätigung gesendet', color: 'bg-green-600' },
                    email_eingangsbestaetigung_failed: { label: 'Eingangsbestätigung fehlgeschlagen', color: 'bg-red-500' },
                    email_angebot_scheduled: { label: 'Angebotsmail geplant', color: 'bg-amber-500' },
                    email_angebot_schedule_failed: { label: 'Angebotsmail konnte nicht geplant werden', color: 'bg-red-500' },
                    email_angebot_sent: { label: 'Angebotsmail gesendet', color: 'bg-green-600' },
                    email_angebot_failed: { label: 'Angebotsmail fehlgeschlagen', color: 'bg-red-500' },
                    email_nachfass_1_sent: { label: 'Nachfassmail 1 gesendet', color: 'bg-green-600' },
                    email_nachfass_1_failed: { label: 'Nachfassmail 1 fehlgeschlagen', color: 'bg-red-500' },
                    email_nachfass_1_cancelled: { label: 'Nachfassmail 1 abgebrochen', color: 'bg-gray-400' },
                    email_nachfass_2_sent: { label: 'Nachfassmail 2 gesendet', color: 'bg-green-600' },
                    email_nachfass_2_failed: { label: 'Nachfassmail 2 fehlgeschlagen', color: 'bg-red-500' },
                    email_nachfass_2_cancelled: { label: 'Nachfassmail 2 abgebrochen', color: 'bg-gray-400' },
                    email_kalkulation_sent: { label: 'Kalkulations-Mail gesendet', color: 'bg-green-600' },
                    team_notified: { label: 'Team benachrichtigt', color: 'bg-[#5C4A32]' },
                    team_notified_beauftragt: { label: 'Team über Beauftragung informiert', color: 'bg-[#5C4A32]' },
                    betreuung_beauftragt: { label: 'Betreuung beauftragt', color: 'bg-green-700' },
                    status_upgrade_to_angebot_requested: { label: 'Status auf Angebot hochgestuft', color: 'bg-blue-500' },
                    // Portal-/Mamamia-Events (Bug #25 — vorher nur roher
                    // event_type-Fallback, „application received" sah aus wie
                    // Datenmüll und niemand wusste, ob eine Mail rausging):
                    portal_opened: { label: 'Portal geöffnet', color: 'bg-blue-500' },
                    portal_reopened: { label: 'Portal erneut geöffnet', color: 'bg-blue-300' },
                    patient_data_saved: { label: 'Patientendaten gespeichert', color: 'bg-green-600' },
                    patient_form_location_unresolved: { label: 'Einsatzort unbekannt — nicht gespeichert', color: 'bg-red-600' },
                    caregiver_invited: { label: 'Pflegekraft eingeladen', color: 'bg-[#8B7355]' },
                    caregiver_interest_shown: { label: 'Pflegekraft-Interesse (Mail A)', color: 'bg-[#8B7355]' },
                    caregiver_declined: { label: 'Pflegekraft abgelehnt (Kunde)', color: 'bg-gray-400' },
                    caregiver_declined_undone: { label: 'Ablehnung zurückgenommen', color: 'bg-gray-400' },
                    application_received: { label: 'Bewerbung eingegangen (Mail B)', color: 'bg-[#E76F63]' },
                    application_rejected: { label: 'Bewerbung abgelehnt (Kunde)', color: 'bg-gray-500' },
                    application_accepted_internal: { label: 'Pflegekraft gebucht (Mail C)', color: 'bg-green-700' },
                    // Registry #119 — metadata.test = nur ans Team (ANREISE_MAILS=test).
                    caregiver_arrival_scheduled: { label: 'Anreisedaten aus Mamamia (Mail eingeplant)', color: 'bg-green-600' },
                    email_anreise_sent: { label: 'Anreise-Mail gesendet', color: 'bg-green-600' },
                    email_anreise_failed: { label: 'Anreise-Mail fehlgeschlagen', color: 'bg-red-500' },
                    email_anreise_cancelled: { label: 'Anreise-Mail abgebrochen', color: 'bg-gray-400' },
                    // Registry #221, #225 — metadata.skipped = Eintrag ohne Kundenmail (vom Team abgewählt, Ersatz gebucht, Kunde wollte nicht mehr, Vermittler, keine Adresse).
                    caregiver_cancelled: { label: 'Gebuchte Pflegekraft kommt nicht (Team-Mail)', color: 'bg-red-600' },
                    caregiver_cancelled_customer_info: { label: 'Absage: Info an den Kunden', color: 'bg-amber-500' },
                    email_absage_nach_buchung_sent: { label: 'Absage-Mail gesendet', color: 'bg-green-600' },
                    email_absage_nach_buchung_failed: { label: 'Absage-Mail fehlgeschlagen', color: 'bg-red-500' },
                    email_absage_nach_buchung_cancelled: { label: 'Absage-Mail abgebrochen', color: 'bg-gray-400' },
                    offer_updated: { label: 'Angebot angepasst', color: 'bg-amber-500' },
                    bonus_updated: { label: 'Anreisebonus angepasst', color: 'bg-amber-500' },
                    acceptance_sync_alarm: { label: '🚨 Mamamia-Sync-Alarm (Team-Mail)', color: 'bg-red-600' },
                    acceptance_contact_alarm: { label: '⚠️ Kontaktdaten nicht in Mamamia (Team-Mail)', color: 'bg-amber-500' },
                    token_regenerated: { label: 'Portal-Link erneuert', color: 'bg-blue-400' },
                    rechner_bestaetigung_gesendet: { label: 'Erneute Anfrage: Bestätigungsmail (Link + Code) verschickt', color: 'bg-blue-400' },
                    rechner_bestaetigung_ok: { label: 'Erneute Anfrage: per Code bestätigt', color: 'bg-green-500' },
                    mail_einwilligung_erneut: { label: 'E-Mails wieder erlaubt (vom Kunden bestätigt)', color: 'bg-green-500' },
                    email_unsubscribed_aufgehoben: { label: 'E-Mail-Abmeldung (inzwischen aufgehoben)', color: 'bg-gray-400' },
                    folge_einsatz_detected: { label: 'Folge-Einsatz erkannt (neuer Mamamia-Job)', color: 'bg-[#E76F63]' },
                    angebots_feedback: { label: 'Rückmeldung zum Angebot', color: 'bg-[#8B7355]' },
                    rueckruf_erbeten: { label: '📞 Rückruf erbeten (aus dem Chat)', color: 'bg-amber-500' },
                    kunde_kein_interesse: { label: '🛑 Kunde abgemeldet (Nachfrage-Mail)', color: 'bg-gray-600' },
                    // Registry #198: „Ja, ich habe noch Interesse" (Nachfrage) oder „Anfrage wieder öffnen" (Abschluss-Mail); metadata.quelle sagt, welche.
                    kunde_interesse_mail: { label: '👍 Kunde hat Interesse (Knopf in Nachfrage- oder Abschluss-Mail)', color: 'bg-green-600' },
                    kunde_wieder_aktiv: { label: '🔓 Wieder offen: Kunde hat das Profil selbst ausgefüllt', color: 'bg-green-600' },
                    kunde_pausiert: { label: '⏸ Kunde: später melden (Wiedervorlage)', color: 'bg-amber-500' },
                    kontakt_variante: { label: '🧪 Kontakt-Variante im Rechner', color: 'bg-gray-400' },
                    ab_test_portal: { label: '🧪 A/B-Test im Kundenportal', color: 'bg-gray-400' },
                    telefon_nachgetragen: { label: '📞 Telefonnummer nachgetragen', color: 'bg-blue-500' },
                    kunde_rueckmeldung: { label: '💬 Kunde nennt Grund (Nachfrage-Mail)', color: 'bg-amber-600' },
                    rueckruf_erbeten_mail: { label: '📞 Rückruf erbeten (Nachfrage- oder Abschluss-Mail)', color: 'bg-amber-500' },
                    email_wiedervorlage_sent: { label: 'Wiedervorlage gesendet', color: 'bg-green-600' },
                    // Postfach-Protokoll (Registry #47): Mail wurde kein
                    // echter Lead — Details (Betreff, Grund, Auszug) in
                    // den Metadaten.
                    portal_mail_fehler: { label: 'Portal-Mail nicht verarbeitbar', color: 'bg-red-500' },
                    portal_mail_uebersprungen: { label: 'Portal-Mail übersprungen (Schutzregel)', color: 'bg-gray-500' },
                  };
                  const cfg = eventLabels[event.event_type] ?? { label: event.event_type.replace(/_/g, ' '), color: 'bg-[#5C4A32]' };
                  // Seed-Events (Multi-Job-Erstscan, notify=false) haben NIE
                  // eine Mail ausgelöst — ohne Kennzeichnung denkt das Team
                  // bei Vorfällen wie 9239, die Kundin sei informiert worden.
                  const isSeeded = event.metadata?.seeded === true || event.metadata?.seeded === 'true';
                  // Rückmeldung zum Angebot: den Enum-Wert lesbar machen und
                  // nach oben holen. Roh stand da „feedback_answer:
                  // passt_nicht" zwischen den anderen Metadata-Zeilen — das
                  // muss man erst entziffern.
                  const FEEDBACK_ANTWORT: Record<string, string> = {
                    passt_nicht: 'Passt nicht',
                    spaeter: 'Vielleicht später',
                    loslegen: 'Interessant',
                  };
                  const feedbackText = event.event_type === 'angebots_feedback'
                    ? [
                        FEEDBACK_ANTWORT[String(event.metadata?.feedback_answer ?? '')]
                          ?? event.metadata?.feedback_answer,
                        event.metadata?.feedback_detail,
                      ].filter(Boolean).join(' — ')
                    : '';
                  // Der erste Tap geht still raus (notify:false). Ohne
                  // Kennzeichnung sähen beide Zeilen gleich aus und niemand
                  // wüsste, welche die Team-Mail ausgelöst hat.
                  const isFeedbackZwischenstand =
                    event.event_type === 'angebots_feedback' && !event.metadata?.feedback_final;
                  return (
                    <div key={event.id} className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <div className={`w-8 h-8 rounded-full ${cfg.color} flex items-center justify-center flex-shrink-0`}>
                          <Clock className="w-4 h-4 text-white" />
                        </div>
                        {idx < events.length - 1 && (
                          <div className="w-px flex-1 bg-gray-200 my-1" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 pb-4">
                        <p className="text-sm font-semibold text-gray-900">
                          {cfg.label}
                          {(event.mamamia_job_offer_id ?? event.metadata?.mamamia_job_offer_id) != null && (
                            <span className="ml-2 text-xs font-normal text-gray-400">
                              Job {String(event.mamamia_job_offer_id ?? event.metadata?.mamamia_job_offer_id)}
                            </span>
                          )}
                          {isSeeded && (
                            <span className="ml-2 text-xs font-normal text-amber-600">
                              (Seed — keine Mail versendet)
                            </span>
                          )}
                          {isFeedbackZwischenstand && (
                            <span className="ml-2 text-xs font-normal text-amber-600">
                              (Zwischenstand — keine Mail versendet)
                            </span>
                          )}
                        </p>
                        {feedbackText && (
                          <p className="text-sm font-semibold text-[#8B7355]">{feedbackText}</p>
                        )}
                        <p className="text-xs text-gray-400 mb-1">
                          {new Date(event.created_at).toLocaleString('de-DE')}
                        </p>
                        {event.metadata && Object.keys(event.metadata).length > 0 && (
                          <div className="mt-1 bg-gray-50 border border-gray-100 rounded-md px-3 py-2 space-y-1">
                            {Object.entries(event.metadata).map(([key, value]) => (
                              <div key={key} className="flex gap-2 text-xs min-w-0">
                                <span className="text-gray-400 flex-shrink-0 font-medium">{key}:</span>
                                <span className="text-gray-700 break-all">{String(value)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
