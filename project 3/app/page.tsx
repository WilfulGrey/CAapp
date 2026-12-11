import { Startseite } from "@/components/calculator/Startseite";

// Die Startseite steht seit 11.12.2026 als Baustein in components/calculator/Startseite.tsx, damit die Zielseiten je
// Suchabsicht (app/24-stunden-pflege-kosten, app/polnische-pflegekraefte, app/betreuung-sofort,
// app/24-stunden-pflege-anbieter) dieselbe Seite mit eigenem Thema rendern können. „/" rendert sie ohne Thema, unverändert.
//
// Je Anfrage gerendert, KEIN ISR (Registry #81, 20.09.2026): Mit `revalidate = 3600` lieferte Next 13.5.1 die Startseite
// am 20.09. früh an jeden Besucher als HTTP 304 ohne Inhalt aus. Begründung ausführlich im Baustein.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  return <Startseite />;
}
