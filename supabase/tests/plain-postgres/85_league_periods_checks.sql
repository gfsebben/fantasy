-- Verificações do ranking da liga por período (migração 20261213110000):
-- Geral, Turno, Returno, Mês e Última rodada, liga zerada para quem entra depois e parcial ao vivo.
\set ON_ERROR_STOP 1

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FALHOU: %', label; end if;
  raise notice 'ok: %', label;
end $$;

-- Resumo "Time:pontos:posição" na ordem do ranking, para comparar de uma vez.
create function pg_temp.summary(p_period text, p_month date default null) returns text language sql as $$
  select string_agg(team_name || ':' || coalesce(points::numeric(7, 2)::text, '-') || ':' || rank, ' ' order by rank, team_name)
  from public.league_ranking_period(1, p_period, p_month);
$$;

insert into auth.users (id, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', '{"full_name":"Ana"}'),
  ('22222222-2222-2222-2222-222222222222', '{"name":"Bia"}'),
  ('33333333-3333-3333-3333-333333333333', '{"name":"Caio"}');
insert into public.clubs (name, short_name, code) values ('Clube A', 'A', 'AAA'), ('Clube B', 'B', 'BBB');

-- 4 rodadas: turno = 1 e 2, returno = 3 e 4. Rodadas 1 e 2 em janeiro, 3 e 4 em fevereiro.
-- Rodada 1 teve o fechamento do mercado em fevereiro de propósito: o mês vem do primeiro jogo.
insert into public.rounds (season_id, number, status, market_opens_at, market_closes_at) values
  (1, 1, 'consolidated', now() - interval '35 days', now() - interval '30 days'),
  (1, 2, 'consolidated', now() - interval '25 days', now() - interval '20 days'),
  (1, 3, 'consolidated', now() - interval '15 days', now() - interval '10 days'),
  (1, 4, 'market_closed', now() - interval '5 days', now() - interval '1 day');
insert into public.matches (season_id, round_id, home_club_id, away_club_id, kickoff_at) values
  (1, 1, 1, 2, '2027-01-27 22:00-03'),
  (1, 1, 2, 1, '2027-01-28 19:00-03'),
  (1, 2, 1, 2, '2027-01-31 23:30-03'), -- 31/01 em Brasília (já 01/02 em UTC): conta em janeiro
  (1, 3, 2, 1, '2027-02-07 16:00-03'),
  (1, 4, 1, 2, '2027-02-14 16:00-03');

begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into public.teams (season_id, name) values (1, 'Time da Ana');
select public.create_league('Resenha do Bairro');
commit;
reset role;
update public.league_invites set code = 'resenha' where league_id = 1;

begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.teams (season_id, name) values (1, 'Time da Bia');
select public.join_league('resenha');
commit;
reset role;
begin;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
insert into public.teams (season_id, name) values (1, 'Time do Caio');
commit;
reset role;

-- Ana está desde antes da rodada 1; Bia entrou com a rodada 1 já fechada (conta a partir da 2).
update public.league_members set joined_at = now() - interval '40 days' where user_id = '11111111-1111-1111-1111-111111111111';
update public.league_members set joined_at = now() - interval '25 days' where user_id = '22222222-2222-2222-2222-222222222222';

-- Ana: 50, 40, 30 e parcial 10. Bia: 70 (não conta na liga), 60, 20 e parcial 25.
insert into public.team_round_scores (team_id, round_id, points, status) values
  (1, 1, 50, 'final'), (1, 2, 40, 'final'), (1, 3, 30, 'final'), (1, 4, 10, 'partial'),
  (2, 1, 70, 'final'), (2, 2, 60, 'final'), (2, 3, 20, 'final'), (2, 4, 25, 'partial'),
  (3, 1, 99, 'final');

begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check(pg_temp.summary('season') = 'Time da Ana:120.00:1 Time da Bia:80.00:2',
  'geral: só rodadas finais, Bia sem a rodada 1 (entrou zerada)');
select pg_temp.check(pg_temp.summary('first_half') = 'Time da Ana:90.00:1 Time da Bia:60.00:2', 'turno: rodadas 1 e 2');
select pg_temp.check(pg_temp.summary('second_half') = 'Time da Ana:30.00:1 Time da Bia:20.00:2', 'returno: só finais (rodada 4 é parcial)');
select pg_temp.check(pg_temp.summary('month', '2027-01-01') = 'Time da Ana:90.00:1 Time da Bia:60.00:2',
  'mês de janeiro pelo horário de Brasília do primeiro jogo');
select pg_temp.check(pg_temp.summary('month', '2027-02-15') = 'Time da Ana:30.00:1 Time da Bia:20.00:2', 'mês de fevereiro (qualquer dia do mês serve)');
select pg_temp.check(pg_temp.summary('round') = 'Time da Bia:25.00:1 Time da Ana:10.00:2', 'última rodada = a rodada ao vivo, com a parcial');
select pg_temp.check((select bool_and(round_live and round_number = 4) from public.league_ranking_period(1, 'round')), 'última rodada marcada ao vivo');
select pg_temp.check((select string_agg(team_name || ':' || live_points, ' ' order by team_name) = 'Time da Ana:10.00 Time da Bia:25.00'
  from public.league_ranking_period(1, 'season')), 'geral traz a parcial ao lado');
select pg_temp.check((select bool_and(round_live) from public.league_ranking_period(1, 'season')), 'geral sabe que há rodada ao vivo');
select pg_temp.check((select from_round_number = 2 and rounds_scored = 2 from public.league_ranking_period(1, 'season') where team_name = 'Time da Bia'),
  'Bia conta desde a rodada 2, com 2 rodadas finais');
select pg_temp.check((select string_agg(m::text, ',') = '2027-02-01,2027-01-01' from public.league_ranking_months(1) m), 'meses com rodada final, mais recente primeiro');
commit;
reset role;

-- Quem não é da liga não vê nada.
begin;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.check((select count(*) = 0 from public.league_ranking_period(1, 'season')), 'quem não é da liga não vê o ranking');
select pg_temp.check((select count(*) = 0 from public.league_ranking_months(1)), 'quem não é da liga não vê os meses');
commit;
reset role;

-- Rodada 4 consolidada: a última rodada passa a ser final e entra no geral e no returno.
update public.team_round_scores set status = 'final' where round_id = 4;
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(pg_temp.summary('round') = 'Time da Bia:25.00:1 Time da Ana:10.00:2', 'última rodada final');
select pg_temp.check((select bool_and(not round_live and live_points is null) from public.league_ranking_period(1, 'round')), 'sem rodada ao vivo');
select pg_temp.check(pg_temp.summary('season') = 'Time da Ana:130.00:1 Time da Bia:105.00:2', 'geral com a rodada 4');
select pg_temp.check(pg_temp.summary('second_half') = 'Time da Bia:45.00:1 Time da Ana:40.00:2', 'returno vira a favor da Bia');
commit;
reset role;

-- Membro sem pontuação na última rodada fica sem pontos (—) e no fim da lista.
delete from public.team_round_scores where team_id = 1 and round_id = 4;
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(pg_temp.summary('round') = 'Time da Bia:25.00:1 Time da Ana:-:2', 'sem pontuação na rodada fica por último');
commit;
reset role;

-- Período inválido é recusado.
do $$
begin
  perform public.league_ranking_period(1, 'semana');
  raise exception 'FALHOU: aceitou período inválido';
exception when invalid_parameter_value then
  raise notice 'ok: período inválido recusado';
end $$;
