-- Golaço FG · consulta de jogadores e estatísticas (pedido do Gabriel, 14/12/2026).
-- Para cada jogador da temporada: jogos, pontos, média, última pontuação e a soma dos scouts.
-- Só jogos com pontuação FINAL (a parcial da rodada em andamento fica de fora, como no mercado).
-- Leitura pré-calculada não é necessária agora (uma linha por jogador, ~800 linhas); se pesar no pico,
-- virar visão materializada atualizada na consolidação.

create or replace function public.player_season_stats(p_season_id bigint)
returns table (
  player_id bigint,
  games integer,
  points numeric,
  average numeric,
  last_points numeric,
  last_round_number smallint,
  scouts jsonb
)
language sql
stable
set search_path = ''
as $$
  with scores as (
    select prs.player_id, prs.points, r.number
    from public.player_round_scores prs
    join public.rounds r on r.id = prs.round_id
    where r.season_id = p_season_id and prs.played and prs.status = 'final'
  ),
  agg as (
    select
      s.player_id,
      count(*)::integer as games,
      sum(s.points) as points,
      round(avg(s.points), 2) as average,
      (array_agg(s.points order by s.number desc))[1] as last_points,
      max(s.number) as last_round_number
    from scores s
    group by s.player_id
  ),
  scout_totals as (
    select t.player_id, jsonb_object_agg(t.code, t.total) as scouts
    from (
      select mps.player_id, e.key as code, sum(e.value::numeric) as total
      from public.match_player_stats mps
      join public.matches m on m.id = mps.match_id
      cross join lateral jsonb_each_text(mps.scouts) e
      where m.season_id = p_season_id and mps.status = 'final' and mps.minutes_played > 0
      group by mps.player_id, e.key
    ) t
    group by t.player_id
  )
  select a.player_id, a.games, a.points, a.average, a.last_points, a.last_round_number,
         coalesce(st.scouts, '{}'::jsonb)
  from agg a
  left join scout_totals st on st.player_id = a.player_id;
$$;
revoke all on function public.player_season_stats(bigint) from public, anon;
grant execute on function public.player_season_stats(bigint) to authenticated;
