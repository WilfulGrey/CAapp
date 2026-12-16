"use client";

/* Registry #207: Fenster über dem Rechner, wenn es zur eingegebenen E-Mail-Adresse schon ein Kundenportal gibt.
   Zwei Wege, beide stehen in derselben Mail: den Link dort öffnen oder den 4-stelligen Code hier eintippen.
   Wer unsere Mails abbestellt hat, wird vor dem Versand gefragt. Wortlaut nur in lib/rechner-bestaetigung.ts.

   Das Fenster behauptet nur, was stimmt: „Wir haben Ihnen eine E-Mail geschickt“ und das Codefeld gibt es erst,
   wenn in diesem Fenster wirklich eine Mail rausging (MAIL_IST_DA) — nicht bei Versandfehler oder Vermittler-Lead. */
import { useEffect, useRef, useState } from "react";
import { BESTAETIGUNG_TEXTE as T, CODE_LAENGE, MAIL_IST_DA, OHNE_NEUEN_VERSAND, type BestaetigungStatus } from "@/lib/rechner-bestaetigung";

export function BestaetigungFenster({ email, status, sendet, onCode, onErneut, onEinwilligen, onSchliessen }: {
  email: string;
  status: BestaetigungStatus;
  sendet: boolean;
  onCode: (code: string) => void;
  onErneut: () => void;
  onEinwilligen: () => void;
  onSchliessen: () => void;
}) {
  const [code, setCode] = useState("");
  const [neuAngefordert, setNeuAngefordert] = useState(false);
  const karte = useRef<HTMLDivElement>(null);
  const mailDaRef = useRef(false);
  if (MAIL_IST_DA.includes(status)) mailDaRef.current = true;
  const mailDa = mailDaRef.current;

  const fragtEinwilligung = status === "einwilligung_noetig";
  const mitFeld = mailDa && status !== "nicht_moeglich";
  const darfErneut = !OHNE_NEUEN_VERSAND.includes(status);
  const hinweis = status === "gesendet" ? (neuAngefordert ? T.neuGesendet : undefined) : T.hinweis[status];
  const fehlerton = status !== "warten" && status !== "gesendet";

  // Abgelaufener oder gesperrter Code: Feld leeren, sonst lädt „Bestätigen“ zum selben Fehler ein.
  useEffect(() => { if (status === "code_abgelaufen" || status === "gesperrt") setCode(""); }, [status]);
  // Fokus ins Fenster (nicht auf den Knopf darunter: Enter schickte sonst das Formular noch einmal ab).
  useEffect(() => { if (fragtEinwilligung) karte.current?.focus(); }, [fragtEinwilligung]);

  const knopf = "w-full rounded-xl py-3.5 text-[16px] font-bold text-white transition-colors disabled:cursor-wait disabled:bg-[#F2B5AE] bg-[#E76F63] hover:bg-[#D65E52]";
  const link = "mt-3 w-full py-2 text-[14px] font-semibold text-[#8B7355] underline underline-offset-2 disabled:opacity-50";
  const neuSenden = () => { setCode(""); setNeuAngefordert(true); onErneut(); };

  return (
    <div className="fixed inset-0 z-[120] flex overflow-y-auto bg-black/50 px-4 py-4" data-bestaetigung={status}
      onKeyDown={(e) => { if (e.key === "Escape" && !sendet) onSchliessen(); }}>
      <div ref={karte} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="bestaetigung-titel"
        className="m-auto w-full max-w-[400px] rounded-[20px] bg-white p-6 shadow-[0_24px_64px_-24px_rgba(28,28,28,.45)] outline-none">
        <h2 id="bestaetigung-titel" className="text-[20px] font-extrabold leading-snug text-[#1C1C1C]">
          {fragtEinwilligung ? T.einwilligungTitel : T.titel}
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-[#555] [overflow-wrap:anywhere]">{T.bekannt(email)}</p>

        {fragtEinwilligung ? (
          <>
            <p className="mt-2 text-[15px] leading-relaxed text-[#555]">{T.einwilligung}</p>
            <p className="mt-3 text-[15px] font-semibold leading-relaxed text-[#1C1C1C]">{T.einwilligungFrage}</p>
            <button type="button" className={`${knopf} mt-5`} disabled={sendet} onClick={onEinwilligen}>
              {T.einwilligungKnopf}
            </button>
            <p className="mt-3 text-center text-[14px] text-[#555]">{T.einwilligungTelefon}</p>
          </>
        ) : (
          <>
            {mailDa && <p className="mt-2 text-[15px] leading-relaxed text-[#555]">{T.mailDa}</p>}
            {hinweis && (
              <p role="alert" className={`mt-3 rounded-lg px-3 py-2 text-[14px] leading-snug ${fehlerton ? "bg-[#FDECEA] text-[#8B3E2F]" : "bg-[#F2F1EE] text-[#555]"}`}>
                {hinweis}
              </p>
            )}
            {mitFeld ? (
              <form className="mt-4" onSubmit={(e) => { e.preventDefault(); if (code.length === CODE_LAENGE && !sendet) onCode(code); }}>
                <label htmlFor="bestaetigung-code" className="block text-[14px] font-semibold text-[#1C1C1C]">{T.feld}</label>
                {/* Kein maxLength: Aus der Mail kopiert kommt der Code mit Leerzeichen — der Browser schnitte vor dem Filtern ab. */}
                <input
                  id="bestaetigung-code"
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, CODE_LAENGE))}
                  className="mt-1.5 w-full rounded-xl border-[1.5px] border-[#D9D4CC] px-4 py-3 text-center text-[26px] font-bold tracking-[0.4em] text-[#1C1C1C] outline-none focus:border-[#8B7355]"
                />
                <button type="submit" className={`${knopf} mt-4`} disabled={sendet || code.length !== CODE_LAENGE}>
                  {T.knopf}
                </button>
                {darfErneut && (
                  <button type="button" disabled={sendet} onClick={neuSenden} className={link}>{T.erneut}</button>
                )}
                <p className="mt-2 text-center text-[13px] leading-snug text-[#888]">{T.spam}</p>
              </form>
            ) : darfErneut && (
              <button type="button" className={`${knopf} mt-4`} disabled={sendet} onClick={neuSenden}>{T.nochmalSenden}</button>
            )}
          </>
        )}

        <button type="button" onClick={onSchliessen} disabled={sendet}
          className="mt-2 w-full py-2 text-[14px] text-[#888] underline underline-offset-2 disabled:opacity-50">
          {T.abbrechen}
        </button>
      </div>
    </div>
  );
}
