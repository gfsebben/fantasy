-- Verificações das funções do app: estado do jogo, escalação, ligas e exclusão de conta.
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

-- Dados: Ana, Bia e Caio; 1 clube; jogadores de todas as posições com preço na rodada 1.
insert into auth.users (id, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', '{"full_name":"Ana"}'),
  ('22222222-2222-2222-2222-222222222222', '{"name":"Bia"}'),
  ('33333333-3333-3333-3333-333333333333', '{}');
insert into public.clubs (name, short_name, code) values ('Clube A', 'A', 'AAA');
-- Saldo inicial fixo no teste (a temporada real usa G$ 125, migração do motor).
update public.seasons set initial_balance = 100 where id = 1;

-- ids 1..17: GOL 1,2 | LAT 3,4,5 | ZAG 6,7,8 | MEI 9,10,11,12 | ATA 13,14,15,16 | TEC 17
insert into public.players (name, display_name, position, position_source, club_id)
select 'J' || n, 'J' || n,
  (case when n <= 2 then 'GOL' when n <= 5 then 'LAT' when n <= 8 then 'ZAG'
        when n <= 12 then 'MEI' when n <= 16 then 'ATA' else 'TEC' end)::public.position_code,
  'admin', 1
from generate_series(1, 17) n;
insert into public.players (name, display_name, position, position_source, club_id, is_active)
values ('Inativo', 'Inativo', 'ATA', 'admin', 1, false), -- id 18
       ('Técnico 2', 'Tec2', 'TEC', 'admin', 1, true);     -- id 19

insert into public.rounds (season_id, number, status, market_opens_at, market_closes_at) values
  (1, 1, 'market_open', now() - interval '1 day', now() + interval '1 day'),
  (1, 2, 'scheduled', null, null);
-- Titulares a G$ 8; reservas (2, 5, 8, 12, 16) a G$ 5, exceto o ATA 16 a G$ 9.
insert into public.player_prices (player_id, round_id, price)
select n, 1, case when n in (2, 5, 8, 12) then 5 when n = 16 then 9 else 8 end
from generate_series(1, 19) n;

-- Estado do jogo
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select (public.get_game_state() -> 'round' ->> 'number')::int = 1), 'rodada da vez é a do mercado aberto');
select pg_temp.check((select (public.get_game_state() -> 'round' ->> 'market_open')::boolean), 'mercado aberto no estado');
select pg_temp.check((select public.get_game_state() -> 'team' = 'null'::jsonb), 'sem time ainda');
insert into public.teams (season_id, name) values (1, 'Time da Ana');
select pg_temp.check((select (public.get_game_state() -> 'team' ->> 'balance')::numeric = 100), 'time com G$ 100');
commit;
reset role;
update public.teams set balance = 200 where id = 1;

-- Escalação válida 4-3-3: 1 GOL, 2 LAT, 2 ZAG, 3 MEI, 3 ATA, 1 TEC = 12 × G$ 8 = G$ 96
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[2,5,8,12], 13, 12) = 1,
  'salva escalação válida');
-- Salvar de novo substitui (mesma escalação, outra formação)
select pg_temp.check(public.save_lineup(1, '3-4-3', array[1,6,7,8,9,10,11,12,13,14,15,17], array[2,5], 9, null) = 1,
  'salvar de novo substitui a escalação');
commit;
reset role;
select pg_temp.check((select count(*) = 14 from public.lineup_players where lineup_id = 1), '12 titulares + 2 reservas gravados');
select pg_temp.check((select formation = '3-3-4' is not true and formation = '3-4-3' and captain_player_id = 9 from public.lineups where id = 1), 'formação e capitão atualizados');

-- Regras violadas
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15], '{}', 13)$$,
  '11111111-1111-1111-1111-111111111111', 'Escale 11 jogadores e 1 técnico');
select pg_temp.expect_error($$select public.save_lineup(1, '4-4-2', array[1,3,4,6,7,9,10,11,13,14,15,17], '{}', 13)$$,
  '11111111-1111-1111-1111-111111111111', 'não bate com a formação');
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], '{}', 17)$$,
  '11111111-1111-1111-1111-111111111111', 'capitão');
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], '{}', null)$$,
  '11111111-1111-1111-1111-111111111111', 'capitão');
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[2], 13, 12)$$,
  '11111111-1111-1111-1111-111111111111', 'reserva de luxo');
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,18,17], '{}', 13)$$,
  '11111111-1111-1111-1111-111111111111', 'indisponível');
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[1], 13)$$,
  '11111111-1111-1111-1111-111111111111', 'titular e reserva');
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[12,11], 13)$$,
  '11111111-1111-1111-1111-111111111111', 'titular e reserva');
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[19], 13)$$,
  '11111111-1111-1111-1111-111111111111', 'Técnico não vai para o banco');
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], '{}', 13)$$,
  '22222222-2222-2222-2222-222222222222', 'Crie seu time');

-- Orçamento: patrimônio menor que o custo. Padrão de 2027 (decisão do Gabriel): banco paga como titular.
update public.teams set balance = 90 where id = 1;
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], '{}', 13)$$,
  '11111111-1111-1111-1111-111111111111', 'Gingas insuficientes');
update public.teams set balance = 100 where id = 1;
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[2], 13)$$,
  '11111111-1111-1111-1111-111111111111', 'G$ 101,00');
select pg_temp.check((select lineup_config = '{"bench_costs": true, "bench_price_cap": false}'::jsonb from public.seasons where id = 1),
  'banco paga como titular e sem teto (padrão)');

-- Outra configuração possível: banco grátis, com teto de preço pelo titular mais barato.
update public.seasons set lineup_config = '{"bench_costs": false, "bench_price_cap": true}' where id = 1;
update public.teams set balance = 96 where id = 1;
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[16], 13)$$,
  '11111111-1111-1111-1111-111111111111', 'titular mais barato');
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[2,5,8,12], 13, 12) = 1,
  'banco grátis quando a temporada manda');
commit;
reset role;
update public.seasons set lineup_config = '{"bench_costs": true, "bench_price_cap": false}' where id = 1;
update public.teams set balance = 200 where id = 1;
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], array[16], 13, 16) = 1,
  'reserva mais caro que o titular é aceito sem teto');
commit;
reset role;

-- Mercado
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select count(*) = 18 from public.market_players where round_id = 1), 'mercado sem jogador inativo');
select pg_temp.check((select club_code = 'AAA' and price = 8 and games = 0 from public.market_players where player_id = 1), 'mercado com clube e preço');
commit;
reset role;

-- Mercado fechado: save_lineup recusa
update public.rounds set market_closes_at = now() - interval '1 second' where id = 1;
select pg_temp.expect_error($$select public.save_lineup(1, '4-3-3', array[1,3,4,6,7,9,10,11,13,14,15,17], '{}', 13)$$,
  '11111111-1111-1111-1111-111111111111', 'Mercado fechado');

-- Abertura da rodada 2: escalação copiada; jogador sem preço fica de fora; capitão sem preço vira nulo.
update public.rounds set status = 'consolidated' where id = 1;
update public.rounds set status = 'market_open', market_opens_at = now() - interval '1 hour', market_closes_at = now() + interval '1 day' where id = 2;
insert into public.player_prices (player_id, round_id, price) select n, 2, 8 from generate_series(1, 17) n where n <> 13;
select pg_temp.check(private.carry_over_lineups(2) = 1, 'escalação copiada para a rodada 2');
select pg_temp.check((select count(*) = 12 from public.lineup_players lp join public.lineups l on l.id = lp.lineup_id where l.round_id = 2),
  'jogador sem preço fica de fora da cópia');
select pg_temp.check((select captain_player_id is null and luxury_reserve_player_id = 16 from public.lineups where round_id = 2), 'capitão sem preço vira nulo');
select pg_temp.check(private.carry_over_lineups(2) = 0, 'cópia é idempotente');
select pg_temp.check((select carried_over from public.lineups where round_id = 2), 'cópia marcada como não escalada pelo usuário');
select pg_temp.check((select not carried_over from public.lineups where round_id = 1), 'escalação salva pelo usuário não é cópia');
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(public.save_lineup(2, '4-3-3', array[1,3,4,6,7,9,10,11,14,15,16,17], '{}', 9) is not null,
  'salva por cima da cópia');
commit;
reset role;
select pg_temp.check((select not carried_over from public.lineups where round_id = 2), 'salvar tira a marca de cópia');

-- Ligas
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_league('Resenha do Bairro');
commit;
reset role;
update public.league_invites set code = 'resenha' where league_id = 1;
select pg_temp.expect_error($$select public.create_league('ab')$$, '11111111-1111-1111-1111-111111111111', '3 a 40');

begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select public.invite_preview('resenha') ->> 'name' = 'Resenha do Bairro'), 'prévia do convite mostra o nome');
select pg_temp.check((select public.invite_preview('resenha') ->> 'owner_name' = 'Ana'), 'prévia mostra quem criou');
select pg_temp.check((select (public.invite_preview('resenha') ->> 'is_member')::boolean = false), 'prévia: ainda não é membro');
select pg_temp.check((select public.invite_preview('nao-existe') is null), 'convite inválido = nulo');
select public.join_league('resenha');
select pg_temp.check((select public.league_invite_code(1) = 'resenha'), 'membro pega o link para chamar a turma');
commit;
reset role;
select pg_temp.expect_error($$select public.reset_league_invite(1)$$, '22222222-2222-2222-2222-222222222222', 'Só quem criou');
select pg_temp.expect_error($$select public.league_invite_code(1)$$, '33333333-3333-3333-3333-333333333333', 'não participa');

begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select public.reset_league_invite(1) <> 'resenha'), 'dono troca o link');
commit;
reset role;
select pg_temp.check((select public.invite_preview('resenha') is null), 'link antigo deixa de valer');
select pg_temp.expect_error($$select public.join_league('resenha')$$, '33333333-3333-3333-3333-333333333333', 'Convite inválido');

-- Exclusão de conta: dono sai, liga passa para a Bia (mesmo com o mercado fechado)
update public.rounds set market_closes_at = now() - interval '1 second' where id = 2;
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.delete_my_account();
commit;
reset role;
select pg_temp.check((select count(*) = 0 from public.profiles where id = '11111111-1111-1111-1111-111111111111'), 'perfil apagado');
select pg_temp.check((select count(*) = 0 from public.teams), 'time e escalações apagados');
select pg_temp.check((select owner_id = '22222222-2222-2222-2222-222222222222' from public.leagues where id = 1), 'liga passa para o membro mais antigo');
select pg_temp.check((select role = 'owner' from public.league_members where league_id = 1 and user_id = '22222222-2222-2222-2222-222222222222'), 'novo dono com papel de dono');
select pg_temp.check((select private.active_invite_code(1) is not null), 'liga continua com link de convite');

-- Bia sozinha exclui a conta: a liga some
begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.delete_my_account();
commit;
reset role;
select pg_temp.check((select count(*) = 0 from public.leagues), 'liga sem membros é apagada');
select pg_temp.expect_error($$select public.delete_my_account()$$, '', 'Faça login');
