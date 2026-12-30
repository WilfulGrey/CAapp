-- Registry #226: Fragebogen vor dem Bewerbungsgespräch (/bewerbung/<token>) mit Terminwahl.
-- Rückwärtskompatibel: nur neue Spalten. RLS ohne Policy gilt weiter ⇒ nur service_role.
alter table public.bewerbungen
  add column if not exists fragebogen_token uuid not null default gen_random_uuid(),
  add column if not exists fragebogen jsonb not null default '{}'::jsonb,
  add column if not exists fragebogen_at timestamptz,
  add column if not exists fragebogen_team_at timestamptz,
  -- Berliner Uhrzeit als Text („2027-01-04T10:00“): ein Termin gehört genau einem Bewerber.
  add column if not exists termin text,
  -- true ⇒ der nächste Lauf schickt einmal die Einladung (für Bewerber von vor dem Fragebogen).
  add column if not exists einladung_soll boolean not null default false,
  add column if not exists einladung_at timestamptz;
create unique index if not exists bewerbungen_fragebogen_token_idx on public.bewerbungen (fragebogen_token);
create unique index if not exists bewerbungen_termin_idx on public.bewerbungen (termin) where termin is not null;

-- Wer die ausgefüllten Fragebögen zusätzlich zu info@ bekommt, steht im Vault (`bewerber_kopie_an`), nicht im öffentlichen Repo.
create or replace function public.get_bewerber_kopie_an() returns text
language sql security definer set search_path = '' as
$$ select decrypted_secret from vault.decrypted_secrets where name = 'bewerber_kopie_an' limit 1 $$;
revoke all on function public.get_bewerber_kopie_an() from public, anon, authenticated;
grant execute on function public.get_bewerber_kopie_an() to service_role;
