-- Golaço FG · ranking da liga por período (pedido do Gabriel, 13/12/2026):
-- Geral, Turno, Returno, Mês e Última rodada, com a parcial da rodada em andamento ao lado.
--
-- Regras:
--   * Quem entra numa liga entra zerado (decisão de 10/12/2026): para o membro, só contam as rodadas cujo
--     mercado fecha depois da entrada dele (mesma regra da visão league_ranking).
--   * Geral, Turno, Returno e Mês somam só pontuação FINAL (seção 3 do CLAUDE.md: parcial não entra em
--     ranking oficial). A parcial da rodada em andamento vem à parte, em live_points.
--   * Turno = primeira metade das rodadas da temporada (1 a 19 no Brasileirão); Returno = o resto.
--   * Mês de uma rodada = mês (horário de Brasília) do primeiro jogo dela; sem jogos, o do fechamento do mercado.
--   * Última rodada = a rodada mais recente com alguma pontuação, parcial ou final. Durante os jogos, é a
--     rodada ao vivo (status 'partial'); depois da consolidação, a final.
-- security invoker: o RLS de leagues/league_members/profiles vale (só quem é da liga vê).

create or replace function public.league_round_calendar(p_season_id bigint)
returns table (round_id bigint, round_number smallint, round_month date, is_first_half boolean)
language sql
stable
set search_path = ''
as $$
  with r as (
    select
      r.id,
      r.number,
      (date_trunc('month', coalesce(
        (select min(m.kickoff_at) from public.matches m where m.round_id = r.id),
        r.market_closes_at
      ) at time zone 'America/Sao_Paulo'))::date as month,
      max(r.number) over () as last_number
    from public.rounds r
    where r.season_id = p_season_id
  )
  select id, number, month, number <= ceil(last_number / 2.0) from r;
$$;
revoke all on function public.league_round_calendar(bigint) from public, anon;
grant execute on function public.league_round_calendar(bigint) to authenticated;

create or replace function public.league_ranking_period(
  p_league_id bigint,
  p_period text default 'season',
  p_month date default null
)
returns table (
  team_id bigint,
  team_name text,
  user_id uuid,
  display_name text,
  from_round_number smallint,
  points numeric,
  rounds_scored integer,
  live_points numeric,
  rank bigint,
  round_number smallint,
  round_live boolean
)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_season bigint;
  v_live_round bigint;
  v_last_round bigint;
  v_last_number smallint;
  v_last_live boolean;
begin
  if p_period not in ('season', 'first_half', 'second_half', 'month', 'round') then
    raise exception 'Período inválido: %', p_period using errcode = '22023';
  end if;
  if p_period = 'month' and p_month is null then
    raise exception 'Escolha o mês.' using errcode = '22023';
  end if;

  select l.season_id into v_season from public.leagues l where l.id = p_league_id;
  if v_season is null then
    return; -- liga não existe ou o usuário não participa (RLS)
  end if;

  -- Rodada em andamento: a mais recente com pontuação parcial.
  select r.id into v_live_round
  from public.rounds r
  where r.season_id = v_season
    and exists (select 1 from public.team_round_scores s where s.round_id = r.id and s.status = 'partial')
  order by r.number desc
  limit 1;

  -- Última rodada com alguma pontuação (parcial ou final).
  select r.id, r.number, exists (select 1 from public.team_round_scores s where s.round_id = r.id and s.status = 'partial')
    into v_last_round, v_last_number, v_last_live
  from public.rounds r
  where r.season_id = v_season
    and exists (select 1 from public.team_round_scores s where s.round_id = r.id)
  order by r.number desc
  limit 1;

  return query
  with members as (
    select m.user_id, m.joined_at, t.id as team_id, t.name as team_name, p.display_name
    from public.league_members m
    join public.teams t on t.owner_id = m.user_id and t.season_id = v_season
    left join public.profiles p on p.id = m.user_id
    where m.league_id = p_league_id
  ),
  cal as (
    select c.*, r.market_closes_at
    from public.league_round_calendar(v_season) c
    join public.rounds r on r.id = c.round_id
  ),
  -- Rodadas que contam para cada membro (entrou antes de o mercado fechar).
  eligible as (
    select mb.team_id, c.round_id, c.round_number, c.round_month, c.is_first_half
    from members mb
    join cal c on c.market_closes_at is null or c.market_closes_at > mb.joined_at
  ),
  totals as (
    select
      e.team_id,
      case when p_period = 'round' then max(s.points) filter (where e.round_id = v_last_round)
           else sum(s.points) filter (where s.status = 'final' and (
                  p_period = 'season'
                  or (p_period = 'first_half' and e.is_first_half)
                  or (p_period = 'second_half' and not e.is_first_half)
                  or (p_period = 'month' and e.round_month = date_trunc('month', p_month)::date)))
      end as points,
      count(*) filter (where s.status = 'final' and (
                  p_period = 'season'
                  or (p_period = 'first_half' and e.is_first_half)
                  or (p_period = 'second_half' and not e.is_first_half)
                  or (p_period = 'month' and e.round_month = date_trunc('month', p_month)::date)
                  or (p_period = 'round' and e.round_id = v_last_round)))::integer as rounds_scored,
      max(s.points) filter (where e.round_id = v_live_round and s.status = 'partial') as live_points
    from eligible e
    left join public.team_round_scores s on s.team_id = e.team_id and s.round_id = e.round_id
    group by e.team_id
  )
  select
    mb.team_id,
    mb.team_name,
    mb.user_id,
    mb.display_name,
    (select min(e.round_number) from eligible e where e.team_id = mb.team_id),
    case when p_period = 'round' then x.points else coalesce(x.points, 0) end,
    coalesce(x.rounds_scored, 0),
    x.live_points,
    rank() over (order by case when p_period = 'round' then x.points else coalesce(x.points, 0) end desc nulls last),
    case when p_period = 'round' then v_last_number end,
    case when p_period = 'round' then coalesce(v_last_live, false) else v_live_round is not null end
  from members mb
  left join totals x on x.team_id = mb.team_id
  order by 9, mb.team_name;
end;
$$;
revoke all on function public.league_ranking_period(bigint, text, date) from public, anon;
grant execute on function public.league_ranking_period(bigint, text, date) to authenticated;

-- Meses com rodada já pontuada (final) na temporada da liga, para o filtro "Mês". Mais recente primeiro.
create or replace function public.league_ranking_months(p_league_id bigint)
returns setof date
language sql
stable
set search_path = ''
as $$
  select distinct c.round_month
  from public.leagues l
  cross join lateral public.league_round_calendar(l.season_id) c
  where l.id = p_league_id
    and c.round_month is not null
    and exists (select 1 from public.team_round_scores s where s.round_id = c.round_id and s.status = 'final')
  order by 1 desc;
$$;
revoke all on function public.league_ranking_months(bigint) from public, anon;
grant execute on function public.league_ranking_months(bigint) to authenticated;
