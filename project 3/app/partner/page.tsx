import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { BEDINGUNGEN_URL, partnerLink, tagText } from '@/lib/partner-programm';
import { partnerSicht, partnerZaehler } from '@/lib/partner-status';
import { UI } from '@/lib/partner-texte';
import { formularStempel } from '@/lib/partner-sitzung';
import { anfragenMitStand, basis, fehlerText, klickZahlen, modus, partnerAusSitzung, sitzungMoeglich, turnstileSiteKey } from '@/lib/partner-server';
import { PartnerUebersicht, type AnfrageZeile } from './PartnerUebersicht';
import { PartnerZugang } from './PartnerZugang';

/*
 * /partner (Registry #176): ohne Sitzung Anmelden / Partner werden, „wartet“ = Hinweis, „aktiv“ =
 * Übersicht mit Link, QR, Test, Zählern und Anfragen. PARTNER_PROGRAMM=aus ⇒ 404.
 *
 * An den Browser gehen NUR: Name, Code, Link, Zähler und je Anfrage Tag, Kennung, Stand. Nie
 * Namen, Orte oder Pflegeangaben der Familien (lib/partner-status.ts partnerSicht). Probe-Anfragen
 * aus „Link testen“ stehen mit dem Stand „Test-Anfrage“ in der Liste und zählen nicht mit.
 */
export const dynamic = 'force-dynamic';

function Karte({ children }: { children: React.ReactNode }) {
  return <section className="rounded-2xl border border-[#E5E3DF] bg-white p-6 shadow-[0_1px_2px_rgba(28,28,28,.04),0_14px_38px_-16px_rgba(28,28,28,.18)]">{children}</section>;
}

export default async function PartnerSeite() {
  if (modus() === 'aus') notFound();
  if (!sitzungMoeglich()) {
    return (
      <Karte>
        <h1 className="mb-2 text-xl font-bold text-[#1C1C1C]">{UI.seitenTitel}</h1>
        <p className="text-[15px]">{UI.nichtMoeglich}</p>
      </Karte>
    );
  }

  let partner = null;
  try {
    partner = await partnerAusSitzung(headers().get('cookie'));
  } catch (e) {
    console.error('[partner] Sitzung lesen:', fehlerText(e));
    return (
      <Karte>
        <p className="text-[15px]" role="alert">{UI.fehlerAllgemein}</p>
      </Karte>
    );
  }

  if (!partner) {
    // Startzeit des Formulars vom Server signiert (Mindest-Ausfüllzeit, lib/partner-sitzung.ts).
    return <PartnerZugang bedingungenUrl={BEDINGUNGEN_URL} formular={formularStempel(Date.now(), process.env.PARTNER_SESSION_SECRET)} turnstileSiteKey={turnstileSiteKey()} />;
  }

  if (partner.status !== 'aktiv' || !partner.code) {
    return (
      <Karte>
        <p className="mb-1 text-[13px] font-semibold text-[#6B6B6B]">{UI.hallo(partner.name)}</p>
        <h1 className="mb-3 text-xl font-bold text-[#1C1C1C]">{UI.wartetTitel}</h1>
        <p className="mb-5 text-[15px] leading-relaxed">{UI.wartetText}</p>
        <form method="post" action="/api/partner/abmelden">
          <button type="submit" className="text-[14px] font-semibold text-[#8B7355] underline">{UI.abmelden}</button>
        </form>
      </Karte>
    );
  }

  let zeilen: AnfrageZeile[] = [];
  let zaehler = null;
  let ladeFehler: string | null = null;
  try {
    const [anfragen, klicks] = await Promise.all([anfragenMitStand(partner.id), klickZahlen(partner.id)]);
    zeilen = anfragen.map((a) => ({ tag: tagText(a.referral.angefragt_am), kennung: a.referral.kennung, sicht: partnerSicht(a.stand) }));
    zaehler = partnerZaehler(klicks, anfragen.map((a) => ({ stufe: a.stand.stufe, test: a.referral.test, payout: a.payout ? { status: a.payout.status, betrag_cent: a.payout.betrag_cent } : null })));
  } catch (e) {
    console.error('[partner] Übersicht laden:', fehlerText(e));
    ladeFehler = UI.fehlerAllgemein;
  }

  return (
    <PartnerUebersicht
      name={partner.name}
      code={partner.code}
      link={partnerLink(basis(), partner.code)}
      zaehler={zaehler}
      zeilen={zeilen}
      fehler={ladeFehler}
    />
  );
}
