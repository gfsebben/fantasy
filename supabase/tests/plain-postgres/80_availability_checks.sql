-- Verificações do status dos jogadores no mercado (provável, reserva, machucado, suspenso).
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

insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111');
update public.seasons set is_current = true where year = 2027;
insert into public.rounds (season_id, number, status)
select id, 1, 'market_open' from public.seasons where year = 2027;
insert into public.clubs (name, short_name, code) values ('Clube A', 'A', 'AAA');
insert into public.players (name, display_name, position, sportmonks_player_id, club_id)
values ('Ana', 'Ana', 'ATA', 1, 1), ('Bia', 'Bia', 'MEI', 2, 1);
insert into public.player_prices (player_id, round_id, price) values (1, 1, 10), (2, 1, 8);
insert into public.player_availability (round_id, player_id, status, source, reason)
values (1, 1, 'injured', 'sidelined', 'volta prevista 15/02');

-- Mercado mostra o status; quem não tem linha fica sem informação.
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(
  (select availability = 'injured' and availability_reason = 'volta prevista 15/02' from public.market_players where player_id = 1),
  'market_players traz o status');
select pg_temp.check((select availability is null from public.market_players where player_id = 2), 'sem linha = sem informação');
select pg_temp.check((select count(*) = 1 from public.player_availability), 'usuário logado lê player_availability');
commit;
reset role;

-- Usuário não grava status.
do $$ begin
  perform pg_temp.as_user('11111111-1111-1111-1111-111111111111');
  update public.player_availability set status = 'probable';
  raise exception 'devia recusar';
exception when insufficient_privilege then null;
end $$;
reset role;
do $$ begin
  execute 'set local role anon';
  perform count(*) from public.player_availability;
  raise exception 'anon não pode ler';
exception when insufficient_privilege then null;
end $$;
reset role;

-- Rotina agendada: com o mercado aberto e sem atualização recente.
select pg_temp.check(
  exists (select 1 from private.due_scoring_jobs() where job = 'availability' and round_id = 1),
  'availability é agendada com o mercado aberto');
update public.rounds set availability_updated_at = now() - interval '5 minutes';
select pg_temp.check(
  not exists (select 1 from private.due_scoring_jobs() where job = 'availability'),
  'não repete antes de 15 minutos');
update public.rounds set availability_updated_at = now() - interval '20 minutes';
select pg_temp.check(
  exists (select 1 from private.due_scoring_jobs() where job = 'availability'),
  'repete depois de 15 minutos');
update public.rounds set status = 'market_closed';
select pg_temp.check(
  not exists (select 1 from private.due_scoring_jobs() where job = 'availability'),
  'mercado fechado não busca status');
