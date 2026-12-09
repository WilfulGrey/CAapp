import type { Metadata } from 'next';
import { DM_Serif_Display } from 'next/font/google';
import { LiveSeite } from '@/components/live/LiveSeite';
import { TITEL } from '@/lib/live-kraefte';

// Preiszeile wie im Kundenportal in der Serifenschrift.
const serif = DM_Serif_Display({ weight: '400', subsets: ['latin'], variable: '--font-live-serif', display: 'swap' });

// Öffentliche Seite für die eigene Facebook-Gruppe (Martin 09.12.2026).
// noindex: Sie zeigt Vornamen, Fotos und Alter der Pflegekräfte — das soll in
// keiner Suchmaschine landen. Die Daten lädt der Browser (Edge Function
// live-kraefte), die Seite selbst ist statisch: keine Revalidierung, also auch
// keine ISR-304-Falle.
export const metadata: Metadata = {
  title: `${TITEL} | PRIMUNDUS`,
  description: 'Pflegekräfte, die gerade frei sind, mit Startdatum und Preis.',
  robots: { index: false, follow: false },
  alternates: { canonical: '/live' },
  openGraph: {
    type: 'website',
    locale: 'de_DE',
    siteName: 'PRIMUNDUS',
    url: '/live',
    title: `${TITEL} | PRIMUNDUS`,
    description: 'Pflegekräfte, die gerade frei sind, mit Startdatum und Preis.',
    images: [{ url: '/images/primundus_logo_header.webp' }],
  },
};

export default function LivePage() {
  return (
    <div className={serif.variable}>
      <LiveSeite />
    </div>
  );
}
