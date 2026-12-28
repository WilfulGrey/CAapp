-- Registry #218: Bewerbungen aus den eigenen Formularen (/bewerbung/…). Ersetzt den Tally-Weg aus #217.
-- Rückwärtskompatibel: neue Tabelle. Personendaten ⇒ nur service_role.
create table if not exists public.bewerbungen (
  id uuid primary key,
  stelle text not null,
  name text not null,
  telefon text not null,
  email text not null,
  antworten jsonb not null,
  utm jsonb not null default '{}'::jsonb,
  ip_hash text,
  eingang_at timestamptz not null default now(),
  bestaetigung_at timestamptz,
  team_at timestamptz
);
create index if not exists bewerbungen_eingang_idx on public.bewerbungen (eingang_at desc);
alter table public.bewerbungen enable row level security;
revoke all on public.bewerbungen from anon, authenticated;
