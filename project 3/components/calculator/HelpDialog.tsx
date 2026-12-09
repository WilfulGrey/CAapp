"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { KNOPF_ANGEBOT } from '@/components/calculator/FormularPortal';
import { Phone, Calculator, Check } from "lucide-react";
import Image from "next/image";
import { openCalculator } from '@/lib/scroll-to-calculator';

const WA_URL = `https://wa.me/4989200000830?text=${encodeURIComponent("Hallo Frau Kapcio, ich habe eine Rückfrage:")}`;

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="currentColor">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
    </svg>
  );
}

interface HelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Seiten ohne eingebauten Rechner (z. B. /live): wohin der Knopf führt.
   *  Ohne Angabe springt er wie bisher zum Rechner auf derselben Seite. */
  zumRechner?: () => void;
}

export function HelpDialog({ open, onOpenChange, zumRechner }: HelpDialogProps) {
  const features = [
    "Sofort Angebot & passende Pflegekräfte – kostenlos",
    "Alle Zuschüsse & Förderungen aufgeschlüsselt",
    "Persönliche Beratung – kostenlos & unverbindlich"
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} modal={true}>
      <DialogContent className="max-w-[440px] mx-auto bg-white rounded-3xl border-none shadow-2xl p-0 gap-0 max-h-[90vh] overflow-y-auto">
        <DialogHeader className="px-7 pt-8 pb-5">
          <DialogTitle className="text-2xl font-bold text-[#1a1a1a] text-left leading-snug">
            Wie können wir helfen?
          </DialogTitle>
          <p className="text-[#666666] text-sm mt-2 leading-relaxed text-left">
            Sehen Sie in 2 Minuten Ihr Angebot & passende Pflegekräfte – kostenlos & unverbindlich.
          </p>
        </DialogHeader>

        <div className="px-7 pb-5 space-y-3">
          {features.map((feature, index) => (
            <div key={index} className="flex items-start gap-3">
              <div className="w-5 h-5 rounded-full bg-[#E8E3DB] flex items-center justify-center flex-shrink-0 mt-0.5">
                <Check className="w-3 h-3 text-[#8B7355]" strokeWidth={3} />
              </div>
              <p className="text-[#1a1a1a] text-sm leading-snug">
                {feature}
              </p>
            </div>
          ))}
        </div>

        <div className="border-t border-gray-100 px-7 py-5">
          <div className="flex items-center gap-3 mb-5">
            <div className="relative w-12 h-12 rounded-full overflow-hidden flex-shrink-0">
              <Image
                src="/images/marta-kapcio.jpg"
                alt="Marta Kapcio"
                width={48}
                height={48}
                className="object-cover object-top w-full h-full"
              />
            </div>
            <div className="flex-1 text-left">
              <p className="font-semibold text-[#1a1a1a] text-sm">Marta Kapcio</p>
              <p className="text-[#666666] text-xs mb-1">Ihre persönliche Beraterin</p>
              <div className="flex items-center gap-3">
                <a
                  href="tel:+4989200000830"
                  className="flex items-center gap-1.5 text-[#8B7355] hover:text-[#7D6E5D] transition-colors"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span className="text-xs font-semibold">089 200 000 830</span>
                </a>
                <a
                  href={WA_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-[#25D366] hover:text-[#20C05A] transition-colors"
                >
                  <WhatsAppIcon />
                  <span className="text-xs font-semibold">WhatsApp</span>
                </a>
              </div>
            </div>
          </div>

          <a
            href="#calculator-form"
            onClick={(e) => {
              // Zentrale Marke statt CSS-Anker: sonst landet der Sprung
              // anders als bei allen anderen CTAs (CRO 15.08.).
              e.preventDefault();
              onOpenChange(false);
              if (zumRechner) { zumRechner(); return; }
              setTimeout(() => openCalculator('hilfe_dialog'), 60);
            }}
            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#E76F63] hover:bg-[#D65E52] text-white font-semibold text-sm rounded-xl transition-all duration-200 shadow-md hover:shadow-lg"
          >
            <Calculator className="w-4 h-4" />
            <span>{KNOPF_ANGEBOT}</span>
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
