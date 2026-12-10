-- Golaço FG · motor de pontuação ligado ao banco (CLAUDE.md, seções 3, 5, 7 e 8).
-- Quem escreve: a Edge Function score-round (service role). O app só lê.

-- Mínimo para valorizar do jogador no mercado da rodada (seção 7). Nulo quando não se aplica.
alter table public.player_prices add column min_to_value numeric(6, 2);

-- Detalhe da pontuação do time: quem pontuou, quem entrou pelo banco, capitão.
-- Formato: [{ "player_id", "position", "role", "replaced_player_id", "is_captain", "base_points", "points" }]
alter table public.team_round_scores add column entries jsonb not null default '[]'::jsonb;

-- ---------------------------------------------------------------------------
-- Ranking geral pré-calculado (seção 3: leituras pesadas em tabelas pré-calculadas).
-- Só rodadas com pontuação final entram. Recalculado na consolidação de cada rodada.
-- ---------------------------------------------------------------------------
create table public.team_season_scores (
  season_id bigint not null references public.seasons (id),
  team_id bigint not null references public.teams (id) on delete cascade,
  total_points numeric(8, 2) not null default 0,
  last_round_points numeric(7, 2),
  rounds_scored smallint not null default 0,
  rank integer not null,
  updated_at timestamptz not null default now(),
  primary key (season_id, team_id)
);
create index team_season_scores_rank_idx on public.team_season_scores (season_id, rank);

alter table public.team_season_scores enable row level security;
revoke all on public.team_season_scores from anon, authenticated;
grant select on public.team_season_scores to authenticated;
create policy "Leitura para usuários logados" on public.team_season_scores for select to authenticated using (true);

create or replace function public.refresh_season_ranking(p_season_id bigint)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_last_round bigint;
  v_count integer;
begin
  select r.id into v_last_round
  from public.rounds r
  where r.season_id = p_season_id
    and exists (select 1 from public.team_round_scores s where s.round_id = r.id and s.status = 'final')
  order by r.number desc
  limit 1;

  delete from public.team_season_scores where season_id = p_season_id;

  insert into public.team_season_scores (season_id, team_id, total_points, last_round_points, rounds_scored, rank)
  select
    p_season_id,
    t.id,
    coalesce(sum(s.points) filter (where s.status = 'final'), 0),
    max(s.points) filter (where s.status = 'final' and s.round_id = v_last_round),
    count(s.round_id) filter (where s.status = 'final'),
    rank() over (order by coalesce(sum(s.points) filter (where s.status = 'final'), 0) desc)
  from public.teams t
  left join public.team_round_scores s
    on s.team_id = t.id
   and s.round_id in (select id from public.rounds where season_id = p_season_id)
  where t.season_id = p_season_id
  group by t.id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.refresh_season_ranking(bigint) from public, anon, authenticated;
grant execute on function public.refresh_season_ranking(bigint) to service_role;

-- Ranking geral: o app busca o top N (order by rank) e a linha do próprio time (team_id).
create view public.season_ranking
with (security_invoker = on)
as
select
  s.season_id,
  s.team_id,
  t.name as team_name,
  s.total_points,
  s.last_round_points,
  s.rounds_scored,
  s.rank
from public.team_season_scores s
join public.teams t on t.id = s.team_id;

-- Ranking da liga: quem entra numa liga entra zerado (decisão do Gabriel, 10/12/2026).
-- Conta para o membro cada rodada cujo mercado fecha DEPOIS da entrada dele (league_members.joined_at):
-- entrou com o mercado aberto, a rodada atual já conta; entrou com o mercado fechado (jogos rolando),
-- conta a partir da próxima. Rodada sem horário de fechamento definido ainda conta (é futura).
-- from_round_number = primeira rodada que conta para o membro. Só rodadas com pontuação final.
-- security_invoker faz o RLS de leagues/league_members/profiles valer (só quem é da liga vê).
create view public.league_ranking
with (security_invoker = on)
as
select
  m.league_id,
  t.id as team_id,
  t.name as team_name,
  m.user_id,
  p.display_name,
  m.joined_at,
  f.from_round_number,
  coalesce(x.total_points, 0) as total_points,
  x.last_round_points,
  coalesce(x.rounds_scored, 0) as rounds_scored,
  rank() over (partition by m.league_id order by coalesce(x.total_points, 0) desc) as rank
from public.league_members m
join public.leagues l on l.id = m.league_id
join public.teams t on t.owner_id = m.user_id and t.season_id = l.season_id
left join public.profiles p on p.id = m.user_id
left join lateral (
  select min(r.number) as from_round_number
  from public.rounds r
  where r.season_id = l.season_id and (r.market_closes_at is null or r.market_closes_at > m.joined_at)
) f on true
left join lateral (
  select
    sum(s.points) as total_points,
    count(*) as rounds_scored,
    max(s.points) filter (where r.number = (
      select max(r2.number) from public.rounds r2
      where r2.season_id = l.season_id
        and exists (select 1 from public.team_round_scores s2 where s2.round_id = r2.id and s2.status = 'final')
    )) as last_round_points
  from public.team_round_scores s
  join public.rounds r on r.id = s.round_id
  where s.team_id = t.id and s.status = 'final' and r.season_id = l.season_id
    and (r.market_closes_at is null or r.market_closes_at > m.joined_at)
) x on true;

revoke all on public.season_ranking, public.league_ranking from anon, authenticated;
grant select on public.season_ranking, public.league_ranking to authenticated;

-- ---------------------------------------------------------------------------
-- Patrimônio (decisão do Gabriel, 10/12/2026): depois da rodada consolidada, o saldo do time soma a
-- variação de preço de todos os escalados (titulares, técnico e reservas, já que o banco é pago).
-- Variação de cada um = preço da rodada seguinte − preço de compra carimbado na escalação.
-- O saldo é sempre recalculado do zero (saldo inicial + soma das variações): rodar de novo não duplica.
-- ---------------------------------------------------------------------------
alter table public.team_round_scores add column patrimony_variation numeric(7, 2) not null default 0;

create or replace function public.apply_team_balances(p_season_id bigint)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.teams t
  set balance = s.initial_balance + coalesce((
    select sum(r.patrimony_variation)
    from public.team_round_scores r
    join public.rounds rd on rd.id = r.round_id
    where r.team_id = t.id and rd.season_id = p_season_id and r.status = 'final'
  ), 0)
  from public.seasons s
  where s.id = p_season_id and t.season_id = p_season_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.apply_team_balances(bigint) from public, anon, authenticated;
grant execute on function public.apply_team_balances(bigint) to service_role;

-- Saldo inicial de 2027: G$ 125 (decisão do Gabriel, 10/12/2026). O banco passou a ser pago; na
-- simulação de 2026, um banco barato custa ~G$ 23, então os titulares mantêm a folga de antes.
update public.seasons set initial_balance = 125 where year = 2027;
