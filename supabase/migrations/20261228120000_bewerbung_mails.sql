-- Registry #217: welche Tally-Bewerbung schon beantwortet ist (Tally wiederholt den Aufruf bei Fehlern).
-- Bewusst ohne Namen, Adressen und Antworten. Rückwärtskompatibel: neue Tabelle, alter Code kennt sie nicht.
create table if not exists public.bewerbung_mails (
  submission_id text primary key,
  form_id text not null,
  eingang_at timestamptz not null default now(),
  bestaetigung_at timestamptz,
  team_at timestamptz
);
alter table public.bewerbung_mails enable row level security;
revoke all on public.bewerbung_mails from anon, authenticated;
