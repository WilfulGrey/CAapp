-- Registry #207: ponowne wysłanie kalkulatora na adres, który ma już portal,
-- wymaga potwierdzenia skrzynki — link z maila albo 4-cyfrowy kod.
-- Tu leży wyłącznie skrót kodu (sha256), termin i licznik prób.
--
-- Backward-compatible (Święta zasada nr 3): nowa tabela + funkcja, stary kod
-- ich nie widzi.

create table if not exists public.lead_bestaetigungscodes (
  lead_id uuid primary key references public.leads(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  versuche integer not null default 0,
  created_at timestamptz not null default now()
);
-- Oczekujące zapytanie z kalkulatora (treść żądania + user-agent). Klik w link z maila wysyła je
-- dalej tak samo jak wpisany kod; znika razem z wierszem. `add column`, bo staging miał już tabelę.
alter table public.lead_bestaetigungscodes add column if not exists anfrage jsonb;

-- Tylko service_role (trasa serwerowa). Klucz anon jest publiczny (Registry #107).
alter table public.lead_bestaetigungscodes enable row level security;
revoke all on public.lead_bestaetigungscodes from anon, authenticated;

-- Sprawdzenie kodu w JEDNYM zapytaniu: licznik rośnie atomowo, zanim cokolwiek
-- porównamy — równoległe zgadywanie nie obejdzie limitu 5 prób na kod.
-- ponytail: 4 cyfry × 5 prób na kod × 10 kodów na dobę (limit w trasie)
-- = 50 prób na dobę z 10 000 (0,5 %); przy realnym ataku przejść na 6 cyfr.
create or replace function public.lead_code_pruefen(p_lead_id uuid, p_hash text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  z public.lead_bestaetigungscodes;
begin
  update public.lead_bestaetigungscodes
     set versuche = versuche + 1
   where lead_id = p_lead_id
   returning * into z;
  if not found then return 'kein_code'; end if;
  if z.expires_at < now() then return 'abgelaufen'; end if;
  if z.versuche > 5 then return 'gesperrt'; end if;
  if z.code_hash <> p_hash then return 'falsch'; end if;
  delete from public.lead_bestaetigungscodes where lead_id = p_lead_id;
  return 'ok';
end
$$;

revoke all on function public.lead_code_pruefen(uuid, text) from public, anon, authenticated;
grant execute on function public.lead_code_pruefen(uuid, text) to service_role;

-- Neuen Kod zapisuje JEDNO zapytanie: wstaw albo nadpisz, ale tylko gdy poprzedni
-- kod jest starszy niż p_sperre_sek. Dwa równoległe żądania nie wyślą dwóch maili —
-- wygrywa jedno (true), drugie dostaje false („warten”). Czekające zapytanie (`p_anfrage`)
-- zapisuje ta sama funkcja: mail nie wyjdzie bez zapisanego zapytania. Przy „warten” kod
-- zostaje, a zapytanie jest podmieniane na najnowsze (liczą się ostatnie odpowiedzi klienta).
drop function if exists public.lead_code_anlegen(uuid, text, integer, integer); -- wersja bez p_anfrage (tylko staging)
create or replace function public.lead_code_anlegen(
  p_lead_id uuid, p_hash text, p_gueltig_sek integer, p_sperre_sek integer, p_anfrage jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.lead_bestaetigungscodes as c (lead_id, code_hash, expires_at, versuche, created_at, anfrage)
  values (p_lead_id, p_hash, now() + make_interval(secs => p_gueltig_sek), 0, now(), p_anfrage)
  on conflict (lead_id) do update
     set code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         versuche = 0,
         created_at = excluded.created_at,
         anfrage = excluded.anfrage
   where c.created_at < now() - make_interval(secs => p_sperre_sek);
  if found then return true; end if;
  update public.lead_bestaetigungscodes set anfrage = p_anfrage where lead_id = p_lead_id and p_anfrage is not null;
  return false;
end
$$;

revoke all on function public.lead_code_anlegen(uuid, text, integer, integer, jsonb) from public, anon, authenticated;
grant execute on function public.lead_code_anlegen(uuid, text, integer, integer, jsonb) to service_role;
