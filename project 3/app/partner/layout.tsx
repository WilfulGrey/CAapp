import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { PROGRAMM_NAME } from '@/lib/partner-programm';
import { IST_ENTWURF, UI } from '@/lib/partner-texte';

/*
 * Partnerbereich (Registry #176). Nie indexieren. Die ganze Seite trägt data-clarity-mask: Clarity
 * kommt über GTM (nach Einwilligung) und würde sonst Name und Adresse des Partners aufzeichnen.
 * Look wie Rechner und Portal (Farben PM aus components/calculator/FormularPortal.tsx).
 */
export const metadata: Metadata = {
  title: UI.seitenTitel,
  robots: { index: false, follow: false },
  alternates: { canonical: '/partner' },
};

export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-clarity-mask="true" className="min-h-screen bg-[#F2F1EE] text-[#2E2E2E]">
      <header className="border-b border-[#E5E3DF] bg-white">
        <div className="mx-auto flex h-16 max-w-[880px] items-center justify-between gap-3 px-4">
          <Image src="/images/primundus_logo_header.webp" alt="Primundus Logo" width={600} height={106} className="h-auto w-[150px]" priority />
          <span className="text-right text-[13px] font-semibold text-[#6B6B6B]">{PROGRAMM_NAME}</span>
        </div>
      </header>
      {IST_ENTWURF && (
        <p className="bg-[#FDF1E2] px-4 py-2 text-center text-[13px] font-semibold text-[#8B5A12]" data-partner-entwurf>
          {UI.entwurf}
        </p>
      )}
      <main className="mx-auto max-w-[880px] px-4 py-8">{children}</main>
      <footer className="mx-auto max-w-[880px] px-4 pb-10 text-center text-[13px] text-[#6B6B6B]">
        <p>{UI.kontaktZeile}</p>
        {/* Impressum (§ 5 DDG) und Datenschutz wie im Footer des Rechners (components/calculator/Footer.tsx) */}
        <p className="mt-2 flex justify-center gap-4">
          <Link href="/impressum" className="underline hover:text-[#2E2E2E]">{UI.impressum}</Link>
          <Link href="/datenschutz" className="underline hover:text-[#2E2E2E]">{UI.datenschutz}</Link>
        </p>
      </footer>
    </div>
  );
}
