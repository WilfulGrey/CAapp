-- Registry #206: zastąpiony token portalu nie może odcinać klienta.
-- Każda zmiana leads.token (trasa odnowienia, hochstufung w findOrCreateLead,
-- duplikat portal-leada, ręczny SQL) zapisuje STARY token tutaj. Trasa
-- /api/lead-regenerate-token rozpoznaje po nim leada i wysyła aktualny link
-- na zapisany e-mail. Stary token NIE otwiera portalu — daje tylko prawo do
-- maila na adres z leada.
--
-- Backward-compatible (Święta zasada nr 3): nowa tabela + wyzwalacz, stary kod
-- ich nie widzi.

create table if not exists public.lead_alte_tokens (
  token text primary key,
  lead_id uuid not null references public.leads(id) on delete cascade,
  ersetzt_am timestamptz not null default now()
);

-- Tylko service_role (trasa serwerowa). Klucz anon jest publiczny (Registry #107).
alter table public.lead_alte_tokens enable row level security;
revoke all on public.lead_alte_tokens from anon, authenticated;

create or replace function public.lead_alten_token_merken()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.lead_alte_tokens (token, lead_id)
  values (old.token, old.id)
  on conflict (token) do nothing;
  return new;
end
$$;

drop trigger if exists lead_alten_token_merken on public.leads;
create trigger lead_alten_token_merken
  after update of token on public.leads
  for each row
  when (old.token is not null and old.token is distinct from new.token)
  execute function public.lead_alten_token_merken();

-- Historia: dotychczasowe rotacje zapisywały tylko 8 pierwszych znaków starego
-- tokenu (lead_events.token_regenerated.old_token_prefix). Wpisujemy je jako
-- wiersze o długości 8 — trasa szuka pełnego tokenu ALBO jego prefiksu.
-- ponytail: prefiks = 47 bitów; wystarcza, bo trafienie wysyła mail wyłącznie
-- na adres z leada. Pełne tokeny zapisuje odtąd wyzwalacz.
insert into public.lead_alte_tokens (token, lead_id, ersetzt_am)
select distinct on (e.metadata->>'old_token_prefix')
       e.metadata->>'old_token_prefix', e.lead_id, e.created_at
from public.lead_events e
join public.leads l on l.id = e.lead_id
where e.event_type = 'token_regenerated'
  and length(e.metadata->>'old_token_prefix') = 8
order by e.metadata->>'old_token_prefix', e.created_at
on conflict (token) do nothing;
