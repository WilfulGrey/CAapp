-- Partnerprogramm im Kostenrechner (Registry #176, Bauplan docs/partnerprogramm-plan.md,
-- Betriebsdoku docs/partnerprogramm.md).
--
-- Fünf NEUE Tabellen, `leads` bleibt unverändert. Grund: In `leads` darf heute jeder
-- mit dem öffentlichen Anon-Schlüssel Zeilen ändern; an Zuordnung und Prämie hängt Geld.
--   partners              Partner (Anmeldung, Freischaltung, Code, Sperre)
--   partner_login_tokens  Anmeldelinks per E-Mail (nur sha256 des Tokens)
--   partner_clicks        Klicks auf /e/CODE: nur Zeitpunkt, Partner, Test-Kennzeichen.
--                         KEINE IP, kein User-Agent, kein Referrer.
--   partner_referrals     Zuordnung Anfrage → Partner („erster Partner gewinnt“ = unique lead_id)
--   partner_payouts       Prämien (Freigabe und Auszahlung nur von Hand im Admin)
--
-- Nicht gespeichert: IBAN, Anschrift, Telefon, Steuer-ID des Partners (Bedingungen
-- Ziffer 12.5: fragt das Team bei Fälligkeit ab).
--
-- Zugriff nur über Next-Routen des Kostenrechners mit SUPABASE_SERVICE_ROLE_KEY
-- (Admin-Cookie bzw. geprüfte Partner-Sitzung). RLS an, KEINE Policies, Rechte für
-- anon und authenticated entzogen (Muster fb_leads, 20261125120000_fb_leads.sql).
-- Bewusst keine „Admin: alles“-Policy: die Admin-Seite liest über Server-Routen.
-- Keine Realtime-Publikation.
--
-- Rückwärtskompatibel (Święta zasada 3): nur neue Tabellen, alter Code liest und
-- schreibt sie nicht. Idempotent (if not exists / or replace).

-- ─── Zeitstempel-Trigger ────────────────────────────────────────────────
create or replace function public.set_partner_aktualisiert_am()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.aktualisiert_am = now();
  return new;
end;
$$;

-- ─── 1. partners ────────────────────────────────────────────────────────
create table if not exists public.partners (
  id                  uuid        primary key default gen_random_uuid(),
  -- Erst bei der Freischaltung vergeben. Alphabet ohne 0/O und 1/I/L.
  code                text        unique,
  status              text        not null default 'wartet',
  name                text        not null,
  email               text        not null,
  art                 text        not null,
  -- Nachweis der Pflicht-Häkchen: { version, texte: [...], at } (Bedingungen Ziffer 3.4)
  zustimmung          jsonb       not null,
  -- Erster eingelöster Anmeldelink = Double-Opt-in
  email_bestaetigt_am timestamptz,
  freigeschaltet_am   timestamptz,
  gesperrt_am         timestamptz,
  sperr_grund         text,
  notiz               text,
  -- +1 beim Sperren: alle Sitzungen (Cookie pm_partner) werden ungültig
  sitzung_version     integer     not null default 1,
  erstellt_am         timestamptz not null default now(),
  aktualisiert_am     timestamptz not null default now(),
  constraint partners_status_check check (status in ('wartet', 'aktiv', 'gesperrt')),
  constraint partners_art_check check (art in ('privatperson', 'firma', 'website', 'gruppe')),
  constraint partners_code_format check (code is null or code ~ '^[A-HJKMNP-Z2-9]{6}$'),
  constraint partners_aktiv_mit_code check (status <> 'aktiv' or code is not null),
  constraint partners_name_laenge check (char_length(name) between 2 and 120),
  constraint partners_email_laenge check (char_length(email) between 3 and 254)
);

create unique index if not exists partners_email_lower on public.partners (lower(email));

drop trigger if exists partners_aktualisiert_am on public.partners;
create trigger partners_aktualisiert_am
  before update on public.partners
  for each row execute function public.set_partner_aktualisiert_am();

-- ─── 2. partner_login_tokens ────────────────────────────────────────────
create table if not exists public.partner_login_tokens (
  id           uuid        primary key default gen_random_uuid(),
  partner_id   uuid        not null references public.partners (id) on delete cascade,
  -- sha256(token) hex; der Token selbst steht nur in der Mail
  token_hash   text        not null unique,
  zweck        text        not null,
  erstellt_am  timestamptz not null default now(),
  gueltig_bis  timestamptz not null,
  verwendet_am timestamptz,
  constraint partner_login_tokens_zweck_check check (zweck in ('anmeldung', 'login'))
);

-- Für das Limit „höchstens 5 Links je Stunde und Adresse“
create index if not exists partner_login_tokens_partner_zeit
  on public.partner_login_tokens (partner_id, erstellt_am desc);

-- ─── 3. partner_clicks ──────────────────────────────────────────────────
create table if not exists public.partner_clicks (
  id         bigint      generated always as identity primary key,
  partner_id uuid        not null references public.partners (id) on delete cascade,
  at         timestamptz not null default now(),
  test       boolean     not null default false
);

create index if not exists partner_clicks_partner_zeit
  on public.partner_clicks (partner_id, at desc);

-- ─── 4. partner_referrals (Zuordnung) ───────────────────────────────────
create table if not exists public.partner_referrals (
  id                     uuid        primary key default gen_random_uuid(),
  partner_id             uuid        not null references public.partners (id) on delete restrict,
  -- unique = „erster Partner gewinnt“; set null, damit die Abrechnungszeile eine
  -- Löschung des Leads überlebt (Aufbewahrung, Bedingungen Ziffer 14.4)
  lead_id                uuid        unique references public.leads (id) on delete set null,
  -- Das, was Partner und Team nennen: E- + 5 Zeichen aus dem Code-Alphabet
  kennung                text        not null unique,
  quelle                 text        not null,
  -- Zeitpunkt der Anfrage mit Code (Beginn der 90-Tage-Frist)
  angefragt_am           timestamptz not null,
  -- Ergebnis der Neu-Prüfung beim Zuordnen (bzw. Entscheidung des Teams)
  praemie_moeglich       boolean     not null,
  ausschluss_grund       text,
  -- Team: Buchung direkt in mamamia/HP bzw. 28 Betreuungstage erreicht
  gebucht_manuell_am     date,
  vier_wochen_manuell_am date,
  -- Nur quelle = team: Datum des Gesprächs, in dem der Code genannt wurde (Ziffer 11.2)
  team_gespraech_am      date,
  notiz                  text,
  -- Mail „neue Anfrage“ an den Partner verschickt
  benachrichtigt_am      timestamptz,
  erstellt_am            timestamptz not null default now(),
  aktualisiert_am        timestamptz not null default now(),
  constraint partner_referrals_kennung_format check (kennung ~ '^E-[A-HJKMNP-Z2-9]{5}$'),
  constraint partner_referrals_quelle_check check (quelle in ('link', 'team')),
  constraint partner_referrals_grund_check
    check (ausschluss_grund is null or ausschluss_grund in ('schon_bekannt', 'bestandskunde', 'selbst', 'team')),
  constraint partner_referrals_grund_passt check (praemie_moeglich = (ausschluss_grund is null))
);

create index if not exists partner_referrals_partner_zeit
  on public.partner_referrals (partner_id, angefragt_am desc);

drop trigger if exists partner_referrals_aktualisiert_am on public.partner_referrals;
create trigger partner_referrals_aktualisiert_am
  before update on public.partner_referrals
  for each row execute function public.set_partner_aktualisiert_am();

-- ─── 5. partner_payouts (Prämien) ───────────────────────────────────────
create table if not exists public.partner_payouts (
  id                uuid        primary key default gen_random_uuid(),
  -- eine Prämie je Familie (Bedingungen Ziffer 9.4)
  referral_id       uuid        not null unique references public.partner_referrals (id) on delete restrict,
  partner_id        uuid        not null references public.partners (id) on delete restrict,
  -- Wert aus PRAEMIE_CENT zum Zeitpunkt der Freigabe (nachvollziehbar bei späterer Änderung)
  betrag_cent       integer     not null,
  status            text        not null default 'freigegeben',
  freigegeben_am    timestamptz not null default now(),
  ausgezahlt_am     date,
  -- Überweisungsreferenz; die Überweisung selbst macht ein Mensch
  referenz          text,
  notiz             text,
  -- Mail „Prämie fällig“ an den Partner verschickt
  benachrichtigt_am timestamptz,
  erstellt_am       timestamptz not null default now(),
  aktualisiert_am   timestamptz not null default now(),
  constraint partner_payouts_status_check check (status in ('freigegeben', 'ausgezahlt', 'storniert')),
  constraint partner_payouts_betrag_check check (betrag_cent > 0),
  constraint partner_payouts_ausgezahlt_passt check (status <> 'ausgezahlt' or ausgezahlt_am is not null)
);

create index if not exists partner_payouts_partner on public.partner_payouts (partner_id);

drop trigger if exists partner_payouts_aktualisiert_am on public.partner_payouts;
create trigger partner_payouts_aktualisiert_am
  before update on public.partner_payouts
  for each row execute function public.set_partner_aktualisiert_am();

-- ─── 6. RLS: nur service_role ───────────────────────────────────────────
alter table public.partners             enable row level security;
alter table public.partner_login_tokens enable row level security;
alter table public.partner_clicks       enable row level security;
alter table public.partner_referrals    enable row level security;
alter table public.partner_payouts      enable row level security;

-- Keine Policies: nur service_role (Next-Routen des Kostenrechners).
revoke all on table public.partners             from anon, authenticated;
revoke all on table public.partner_login_tokens from anon, authenticated;
revoke all on table public.partner_clicks       from anon, authenticated;
revoke all on table public.partner_referrals    from anon, authenticated;
revoke all on table public.partner_payouts      from anon, authenticated;
