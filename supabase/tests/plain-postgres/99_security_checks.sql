-- Verificações de RLS e da trava de mercado. Falha com exceção se algo estiver errado.
\set ON_ERROR_STOP 1

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.expect_error(sql text, uid text, fragment text) returns void language plpgsql as $$
begin
  begin
    perform pg_temp.as_user(uid);
    execute sql;
  exception when others then
    reset role;
    if position(fragment in sqlerrm) = 0 then
      raise exception 'Esperava erro contendo "%", veio "%" em: %', fragment, sqlerrm, sql;
    end if;
    raise notice 'ok: bloqueado (%): %', fragment, left(sql, 70);
    return;
  end;
  raise exception 'Esperava erro "%" mas o comando passou: %', fragment, sql;
end $$;

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FALHOU: %', label; end if;
  raise notice 'ok: %', label;
end $$;

-- Dados de teste
insert into auth.users (id, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', '{"full_name":"Ana"}'),
  ('22222222-2222-2222-2222-222222222222', '{"name":"Bia"}');
insert into public.clubs (name, short_name, code) values ('Clube A', 'A', 'AAA');
insert into public.players (name, display_name, position, position_source, club_id) values
  ('Goleiro', 'Gol', 'GOL', 'admin', 1), ('Atacante', 'Ata', 'ATA', 'admin', 1), ('Sem posição', 'X', null, 'admin', 1);
insert into public.rounds (season_id, number, status, market_opens_at, market_closes_at) values
  (1, 1, 'market_open', now() - interval '1 day', now() + interval '1 day'),
  (1, 2, 'market_open', now() - interval '2 day', now() - interval '1 minute');
insert into public.player_prices (player_id, round_id, price) values (1, 1, 10), (2, 1, 12.5), (1, 2, 10);

select pg_temp.check((select count(*) = 25 from public.scoring_rules), 'tabela de pontuação com 25 scouts');
select pg_temp.check((select display_name = 'Ana' from public.profiles where id = '11111111-1111-1111-1111-111111111111'), 'perfil criado no cadastro');

-- Ana monta time, escalação e liga com o mercado aberto
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into public.teams (season_id, name) values (1, 'Time da Ana');
insert into public.lineups (team_id, round_id, formation) values (1, 1, '4-3-3');
insert into public.lineup_players (lineup_id, player_id, slot) values (1, 1, 'starter'), (1, 2, 'starter');
insert into public.leagues (season_id, name) values (1, 'Liga dos Amigos');
insert into public.league_invites (league_id) values (1);
commit;

reset role;
update public.league_invites set code = 'convite-teste' where league_id = 1;
select pg_temp.check((select balance = 125 from public.teams where id = 1), 'saldo inicial vem da temporada (G$ 125 em 2027)');
select pg_temp.check((select purchase_price = 12.5 and position = 'ATA' from public.lineup_players where player_id = 2), 'preço e posição carimbados pelo servidor');
select pg_temp.check((select role = 'owner' from public.league_members where league_id = 1), 'dono entra na própria liga');

select pg_temp.expect_error($$insert into public.lineups (team_id, round_id, formation) values (1, 2, '4-3-3')$$,
  '11111111-1111-1111-1111-111111111111', 'Mercado fechado');
select pg_temp.expect_error($$update public.teams set balance = 999 where id = 1$$,
  '11111111-1111-1111-1111-111111111111', 'permission denied');
select pg_temp.expect_error($$insert into public.lineup_players (lineup_id, player_id, slot) values (1, 3, 'bench')$$,
  '11111111-1111-1111-1111-111111111111', 'sem posição');
select pg_temp.expect_error($$insert into public.leagues (season_id, owner_id, name, entry_fee) values (1, '11111111-1111-1111-1111-111111111111', 'Paga', 10)$$,
  '11111111-1111-1111-1111-111111111111', 'permission denied');
select pg_temp.expect_error($$select count(*) from public.raw_payloads$$,
  '22222222-2222-2222-2222-222222222222', 'permission denied');

-- Bia não vê nem altera a escalação da Ana com o mercado aberto; entra na liga pelo convite
begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select count(*) = 0 from public.lineups), 'escalação alheia oculta com mercado aberto');
select pg_temp.check((select count(*) = 0 from public.leagues), 'liga oculta antes de entrar');
update public.lineups set formation = '3-5-2' where id = 1;
select pg_temp.check(public.join_league('convite-teste') = 1, 'entrar na liga pelo convite');
select pg_temp.check((select count(*) = 1 from public.leagues), 'liga visível depois de entrar');
select pg_temp.check((select count(*) = 2 from public.profiles), 'perfis da mesma liga visíveis');
delete from public.league_members where role = 'owner';
commit;
reset role;
select pg_temp.check((select formation = '4-3-3' from public.lineups where id = 1), 'outro usuário não altera a escalação');
select pg_temp.check((select count(*) = 1 from public.league_members where role = 'owner'), 'membro não remove o dono');
select pg_temp.check((select uses = 1 from public.league_invites where code = 'convite-teste'), 'uso do convite contado');

-- Mercado fecha: Ana não altera mais; Bia passa a ver a escalação
update public.rounds set status = 'market_closed' where id = 1;
select pg_temp.expect_error($$update public.lineups set formation = '3-5-2' where id = 1$$,
  '11111111-1111-1111-1111-111111111111', 'Mercado fechado');
select pg_temp.expect_error($$delete from public.lineup_players where lineup_id = 1$$,
  '11111111-1111-1111-1111-111111111111', 'Mercado fechado');
begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select count(*) = 1 from public.lineups), 'escalação visível depois do fechamento');
commit;
reset role;

-- Ranking pré-calculado (migração 20261210240000): só rodada final conta; liga só para membros
insert into auth.users (id, raw_user_meta_data) values ('33333333-3333-3333-3333-333333333333', '{"name":"Caio"}');
begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.teams (season_id, name) values (1, 'Time da Bia');
commit;
reset role;
insert into public.team_round_scores (team_id, round_id, points, status)
  select id, 1, case when name = 'Time da Bia' then 70 else 50 end, 'final' from public.teams;
insert into public.team_round_scores (team_id, round_id, points, status)
  select id, 2, 99, 'partial' from public.teams where name = 'Time da Ana';
select pg_temp.check(public.refresh_season_ranking(1) = 2, 'ranking geral recalculado');
select pg_temp.check((select total_points = 70 and rank = 1 from public.team_season_scores s join public.teams t on t.id = s.team_id where t.name = 'Time da Bia'), 'Bia lidera o ranking geral');
select pg_temp.check((select total_points = 50 and rank = 2 and rounds_scored = 1 and last_round_points = 50 from public.team_season_scores s join public.teams t on t.id = s.team_id where t.name = 'Time da Ana'), 'parcial não entra no ranking');
begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select count(*) = 2 from public.season_ranking where season_id = 1), 'membro vê o ranking geral');
select pg_temp.check((select string_agg(team_name || ':' || rank, ',' order by rank) = 'Time da Bia:1,Time da Ana:2' from public.league_ranking where league_id = 1), 'ranking da liga para membro');
commit;
reset role;
begin;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.check((select count(*) = 0 from public.league_ranking), 'quem não é da liga não vê o ranking dela');
commit;
reset role;
update public.team_round_scores set patrimony_variation = 3.5 where round_id = 1;
update public.team_round_scores set patrimony_variation = 99 where round_id = 2;
select pg_temp.check(public.apply_team_balances(1) = 2, 'patrimônio recalculado');
select pg_temp.check((select bool_and(balance = 128.5) from public.teams), 'patrimônio = saldo inicial + variações das rodadas finais');
select pg_temp.check(public.apply_team_balances(1) = 2 and (select bool_and(balance = 128.5) from public.teams), 'recalcular não duplica');
-- Liga: quem entra zerado. Rodada 2 fechou antes de a Bia entrar; a Ana (dona) entrou antes.
update public.league_members set joined_at = now() - interval '3 days' where role = 'owner';
update public.team_round_scores set status = 'final', points = 99 where round_id = 2;
insert into public.team_round_scores (team_id, round_id, points, status)
  select id, 2, 10, 'final' from public.teams where name = 'Time da Bia';
select public.refresh_season_ranking(1);
select pg_temp.check((select total_points = 149 and rank = 1 from public.season_ranking s where team_name = 'Time da Ana'), 'ranking geral soma a temporada toda');
select pg_temp.check((select total_points = 80 from public.season_ranking where team_name = 'Time da Bia'), 'ranking geral da Bia com as duas rodadas');
begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select total_points = 70 and from_round_number = 1 and rounds_scored = 1 from public.league_ranking where team_name = 'Time da Bia'),
  'na liga, a Bia conta só a rodada com mercado aberto quando entrou (rodada 1)');
select pg_temp.check((select total_points = 149 and from_round_number = 1 and rank = 1 from public.league_ranking where team_name = 'Time da Ana'), 'dona conta desde a rodada 1');
commit;
reset role;
update public.league_members set joined_at = now() - interval '12 hours' where role = 'member';
update public.rounds set market_closes_at = now() - interval '18 hours', market_opens_at = now() - interval '2 days' where number = 1 and season_id = 1;
update public.rounds set market_closes_at = now() + interval '1 day', market_opens_at = now() - interval '1 hour' where number = 2 and season_id = 1;
select pg_temp.check((select total_points = 10 and from_round_number = 2 from public.league_ranking where team_name = 'Time da Bia'),
  'quem entra com o mercado fechado conta a partir da rodada seguinte');
update public.team_round_scores set status = 'partial', points = 99 where round_id = 2;
delete from public.team_round_scores where round_id = 2 and team_id = (select id from public.teams where name = 'Time da Bia');
select public.refresh_season_ranking(1);

select pg_temp.expect_error($$select public.apply_team_balances(1)$$,
  '22222222-2222-2222-2222-222222222222', 'permission denied');
select pg_temp.expect_error($$select public.refresh_season_ranking(1)$$,
  '22222222-2222-2222-2222-222222222222', 'permission denied');
select pg_temp.expect_error($$insert into public.team_season_scores (season_id, team_id, rank) values (1, 1, 1)$$,
  '22222222-2222-2222-2222-222222222222', 'permission denied');
select pg_temp.expect_error($$update public.player_prices set min_to_value = 0$$,
  '22222222-2222-2222-2222-222222222222', 'permission denied');

-- Exclusão de conta pelo servidor funciona mesmo com o mercado fechado (LGPD/Apple)
delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select count(*) = 0 from public.teams where name = 'Time da Ana'), 'conta excluída apaga o time');
select pg_temp.check((select count(*) = 1 from public.team_season_scores), 'conta excluída sai do ranking');

-- Configuração da temporada 2027 (decisões do Gabriel)
select pg_temp.check((select market_close_minutes_before = 30 from public.seasons where year = 2027), 'mercado de 2027 fecha 30 min antes');
select pg_temp.check((select points = 0.6 from public.scoring_rules where code = 'IN'), 'IN calibrado em 0,6');
select pg_temp.check((select points = 1.3 from public.scoring_rules where code = 'DE'), 'DE calibrado em 1,3');
select pg_temp.check((select (valuation_config->'valuation'->>'pointsPerCoin')::numeric = 0.65 from public.seasons where year = 2027), 'valorização de 2027 configurada');
