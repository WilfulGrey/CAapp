import type { Metadata } from 'next';
import { Startseite } from '@/components/calculator/Startseite';
import { zielseitenMetadata } from '@/lib/zielseiten';

// Zielseite für Google Ads (Suchabsicht „sofort"): Startseite des Rechners mit eigenem Thema, noindex, kanonisch „/".
// Texte nur in lib/zielseiten.ts. Entwurf (Plan 11.12.2026, Phase 2), nicht freigegeben.
export const metadata: Metadata = zielseitenMetadata('sofort');
export const dynamic = 'force-dynamic';

export default async function Zielseite() {
  return <Startseite thema="sofort" />;
}
