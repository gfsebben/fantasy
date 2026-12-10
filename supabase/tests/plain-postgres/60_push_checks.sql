-- Verificações dos avisos push: registro de token, fila e deduplicação.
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

insert into auth.users (id, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', '{"full_name":"Ana"}'),
  ('22222222-2222-2222-2222-222222222222', '{"name":"Bia"}'),
  ('33333333-3333-3333-3333-333333333333', '{"name":"Caio"}');
insert into public.clubs (name, short_name, code) values ('Clube A', 'A', 'AAA'), ('Clube B', 'B', 'BBB');
insert into public.players (name, display_name, position, position_source, club_id) values ('Atacante', 'Ribeiro', 'ATA', 'admin', 1);
insert into public.teams (owner_id, season_id, name) values
  ('11111111-1111-1111-1111-111111111111', 1, 'Time da Ana'),
  ('22222222-2222-2222-2222-222222222222', 1, 'Time da Bia'),
  ('33333333-3333-3333-3333-333333333333', 1, 'Time do Caio');
insert into public.rounds (season_id, number, status, market_opens_at, market_closes_at) values
  (1, 1, 'market_open', now() - interval '1 day', now() + interval '30 minutes');

-- Registro de token: Ana e Bia ativam; Caio não. O mesmo aparelho trocando de conta muda de dono.
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.register_push_token('ExponentPushToken[aaa]', 'ios');
select public.register_push_token('ExponentPushToken[compartilhado]', 'android');
commit;
reset role;
begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.register_push_token('ExponentPushToken[compartilhado]', 'android');
commit;
reset role;
select pg_temp.check((select user_id = '22222222-2222-2222-2222-222222222222' from public.push_tokens where token = 'ExponentPushToken[compartilhado]'),
  'aparelho que trocou de conta passa para a conta atual');
do $$ begin
  perform pg_temp.as_user('11111111-1111-1111-1111-111111111111');
  perform public.register_push_token('qualquer coisa', 'ios');
  raise exception 'devia recusar token inválido';
exception when others then
  if sqlerrm not like '%Token de notificação inválido%' then raise; end if;
end $$;
reset role;

-- Ana já escalou; Bia não.
insert into public.lineups (team_id, round_id, formation, captain_player_id) values (1, 1, '4-3-3', 1);

-- Mercado fecha em 30 min (janela padrão de 1 hora): aviso para quem tem aparelho.
select pg_temp.check((select count(*) = 2 from private.push_outbox() where kind = 'market_closing'), 'aviso de mercado fechando para quem tem aparelho');
select pg_temp.check((select body like '%ainda não escalou%' from private.push_outbox() where user_id = '22222222-2222-2222-2222-222222222222'),
  'texto diferente para quem não escalou');
select pg_temp.check((select count(*) = 2 from public.claim_push_outbox()), 'fila entregue com os tokens (Ana 1 aparelho, Bia 1)');
select pg_temp.check((select count(*) = 0 from public.claim_push_outbox()), 'cada aviso sai uma vez só');

-- Mercado fecha, capitão da Ana faz 2 gols e 1 assistência: 3 avisos; mais um gol depois: só 1 novo.
update public.rounds set status = 'market_closed', market_closes_at = now() - interval '1 minute' where id = 1;
insert into public.matches (season_id, round_id, home_club_id, away_club_id, status) values (1, 1, 1, 2, 'live');
insert into public.match_player_stats (match_id, player_id, club_id, scouts) values (1, 1, 1, '{"G": 2, "A": 1}');
select pg_temp.check((select count(*) = 3 from public.claim_push_outbox() where kind = 'captain_scored'), 'gols e assistência do capitão');
update public.match_player_stats set scouts = '{"G": 3, "A": 1}';
select pg_temp.check((select count(*) = 1 from public.claim_push_outbox()), 'só o gol novo do capitão');

-- Rodada consolidada: resultado para quem tem aparelho e pontuação final.
update public.rounds set status = 'consolidated' where id = 1;
insert into public.team_round_scores (team_id, round_id, points, status) values (1, 1, 74.32, 'final'), (2, 1, 61.5, 'final'), (3, 1, 50, 'final');
select pg_temp.check((select body like '%74,32 pontos%' from private.push_outbox() where user_id = '11111111-1111-1111-1111-111111111111'),
  'resultado da rodada com os pontos');
select pg_temp.check((select count(*) = 2 from public.claim_push_outbox() where kind = 'round_result'), 'resultado só para quem tem aparelho');

-- O app não lê a fila nem o registro.
do $$ begin
  perform pg_temp.as_user('11111111-1111-1111-1111-111111111111');
  perform public.claim_push_outbox();
  raise exception 'app não pode pegar a fila';
exception when insufficient_privilege then null;
end $$;
reset role;
