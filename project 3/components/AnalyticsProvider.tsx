'use client';

import { useEffect } from 'react';
import { initAnalytics } from '@/lib/analytics';
import { websiteEinstiegMerken } from '@/lib/website-einstieg';
import { partnerCodeMerken } from '@/lib/partner-code';

export function AnalyticsProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    // Einstieg auf primundus.de aus der Adresse (Registry #120) — vor allem anderen, nur im Arbeitsspeicher
    websiteEinstiegMerken();
    // Partner-Code aus ?p= (Registry #176): im Standard nur Arbeitsspeicher, nichts auf dem Gerät
    partnerCodeMerken();
    initAnalytics();
  }, []);

  return <>{children}</>;
}
