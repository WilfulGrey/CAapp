/**
 * Text eines Hakenpunkts. Wörter mit Bindestrich bleiben zusammen: „Eigenes Personal mit A1-Schein“ brach auf 320 px sonst
 * hinter „A1-“ um (Registry #228).
 */
export function PunktText({ text }: { text: string }) {
  return (
    <span>
      {text.split(/(\S+-\S+)/).map((teil, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{teil}</span> : teil))}
    </span>
  );
}
