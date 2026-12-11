-- Golaço FG · status dos jogadores no mercado: provável titular, reserva, dúvida, machucado, suspenso.
--
-- Fonte: Sportmonks (escalação oficial, escalação esperada/prevista quando o plano liberar e
-- "sidelined" para lesões e suspensões). Gravado pela rotina 'availability' da Edge Function
-- score-round (supabase/functions/_shared/availability), a cada 15 minutos com o mercado aberto.
-- No ambiente de testes (replay), vem da escalação e dos desfalques reais do jogo de 2026.

create type public.availability_status as enum ('probable', 'reserve', 'doubtful', 'injured', 'suspended');
create type public.availability_source as enum ('official_lineup', 'expected_lineup', 'predicted_lineup', 'sidelined', 'replay', 'admin');

create table public.player_availability (
  round_id bigint not null references public.rounds (id) on delete cascade,
  player_id bigint not null references public.players (id) on delete cascade,
  status public.availability_status,          -- nulo = sem informação
  source public.availability_source,
  reason text,                                -- detalhe em português para o selo
  expected_return date,                       -- lesão: volta prevista
  updated_at timestamptz not null default now(),
  primary key (round_id, player_id)
);
create index player_availability_player_idx on public.player_availability (player_id);

alter table public.player_availability enable row level security;
revoke all on public.player_availability from anon;
revoke insert, update, delete, truncate on public.player_availability from authenticated;
create policy "Leitura para usuários logados" on public.player_availability for select to authenticated using (true);

alter table public.rounds add column availability_updated_at timestamptz;

-- Mercado com o status (colunas novas no fim, como o "create or replace view" exige).
create or replace view public.market_players
with (security_invoker = on)
as
select
  pp.round_id,
  p.id as player_id,
  p.display_name,
  p.name,
  p.position,
  c.id as club_id,
  c.code as club_code,
  c.short_name as club_short_name,
  c.primary_color as club_primary_color,
  c.secondary_color as club_secondary_color,
  pp.price,
  pp.variation,
  coalesce(s.games, 0) as games,
  s.average,
  pa.status as availability,
  pa.source as availability_source,
  pa.reason as availability_reason,
  pa.expected_return as availability_return
from public.player_prices pp
join public.players p on p.id = pp.player_id and p.is_active and p.position is not null
left join public.clubs c on c.id = p.club_id
join public.rounds r on r.id = pp.round_id
left join public.player_availability pa on pa.round_id = pp.round_id and pa.player_id = p.id
left join lateral (
  select count(*)::integer as games, round(avg(prs.points), 2) as average
  from public.player_round_scores prs
  join public.rounds r2 on r2.id = prs.round_id
  where prs.player_id = p.id and prs.played and prs.status = 'final'
    and r2.season_id = r.season_id and r2.number < r.number
) s on true;

grant select on public.market_players to authenticated;

create or replace function private.due_scoring_jobs()
returns table (job text, round_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with season as (
    select id, data_source, consolidation_delay from public.seasons where is_current
  )
  -- Ao vivo (Sportmonks): jogo em andamento ou começando nos próximos 5 minutos.
  select 'live', null::bigint
  from season s
  where s.data_source = 'sportmonks'
    and exists (
      select 1 from public.matches m
      where m.season_id = s.id
        and (m.status = 'live' or (m.status = 'scheduled' and m.kickoff_at between now() - interval '3 hours' and now() + interval '5 minutes'))
    )
  union all
  -- Replay: algum jogo já "começou" e ainda não terminou.
  select 'replay_tick', null::bigint
  from season s
  where s.data_source = 'replay'
    and exists (
      select 1 from public.matches m
      where m.season_id = s.id and m.status in ('scheduled', 'live') and m.kickoff_at <= now()
    )
  union all
  -- Consolidação: mercado fechado, todo jogo encerrado (ou adiado/cancelado) e a janela já passou.
  select 'consolidate', r.id
  from season s
  join public.rounds r on r.season_id = s.id
  where r.status = 'market_closed'
    and exists (select 1 from public.matches m where m.round_id = r.id)
    and not exists (
      select 1 from public.matches m
      where m.round_id = r.id and m.status in ('scheduled', 'live')
    )
    and exists (select 1 from public.matches m where m.round_id = r.id and m.stats_status = 'partial')
    and private.round_consolidate_at(r.id) <= now()
  union all
  -- Status dos jogadores (provável, reserva, machucado, suspenso): a cada 15 minutos com o mercado aberto.
  select 'availability', r.id
  from season s
  join public.rounds r on r.season_id = s.id
  where r.status = 'market_open'
    and (r.availability_updated_at is null or r.availability_updated_at <= now() - interval '14 minutes 30 seconds');
$$;

revoke all on function private.due_scoring_jobs() from public, anon, authenticated;
