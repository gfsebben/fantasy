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
select pg_temp.check((select balance = 100 from public.teams where id = 1), 'saldo inicial vem da temporada');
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

-- Exclusão de conta pelo servidor funciona mesmo com o mercado fechado (LGPD/Apple)
delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select count(*) = 0 from public.teams), 'conta excluída apaga o time');

-- Configuração da temporada 2027 (decisões do Gabriel)
select pg_temp.check((select market_close_minutes_before = 30 from public.seasons where year = 2027), 'mercado de 2027 fecha 30 min antes');
select pg_temp.check((select points = 0.6 from public.scoring_rules where code = 'IN'), 'IN calibrado em 0,6');
select pg_temp.check((select points = 1.3 from public.scoring_rules where code = 'DE'), 'DE calibrado em 1,3');
select pg_temp.check((select (valuation_config->'valuation'->>'pointsPerCoin')::numeric = 0.65 from public.seasons where year = 2027), 'valorização de 2027 configurada');
