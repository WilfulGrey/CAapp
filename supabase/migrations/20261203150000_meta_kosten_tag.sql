-- Meta-Werbeausgaben je Tag (Facebook & Instagram), Registry #185.
--
-- Martin, 03.12.2026: das SA-Portal soll im Anfragen-Diagramm zeigen, was wir
-- bei Meta ausgeben („Was passiert überhaupt, Social Media, was geben wir aus").
-- Der Primundus Daily holt die Zahl jeden Morgen ohnehin aus den Meta Insights
-- (fetchMetaSpend, Registry #182) und schreibt sie hier mit — die letzten 7 Tage,
-- weil Meta die Werte der Vortage noch nachträgt. Dieselbe Zahl wie im Daily,
-- keine zweite Quelle. Ein Tag ohne Ausgaben steht mit 0 da; fehlt ein Tag, ist
-- er nicht bekannt (z. B. heute).
--
-- Vorbild ads_kosten_tag (Google): nur der Service-Key liest und schreibt.
create table if not exists meta_kosten_tag (
  tag date primary key,
  kosten_netto numeric(10,2) not null default 0,
  aktualisiert_at timestamptz not null default now()
);

comment on table meta_kosten_tag is
  'Werbeausgaben je Tag (EUR, ohne USt.) aus den Meta Insights des Werbekontos (Facebook + Instagram). Gefuellt vom Primundus Daily; gelesen vom SA-Portal (Anfragen, Ansicht Social).';

alter table meta_kosten_tag enable row level security;
-- Keine Policy: der Anon-Key liegt im Browser-Bundle, Kostendaten gehoeren dort nicht hin.
