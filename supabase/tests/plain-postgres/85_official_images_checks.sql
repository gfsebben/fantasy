-- Verificações de escudos e fotos (logo_url, photo_url) e da chave app_settings.show_official_images.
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

insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
insert into public.app_admins (user_id) values ('22222222-2222-2222-2222-222222222222');
update public.seasons set is_current = true where year = 2027;
insert into public.rounds (season_id, number, status) select id, 1, 'market_open' from public.seasons where year = 2027;
insert into public.clubs (name, short_name, code, logo_url) values ('Clube A', 'A', 'AAA', 'https://cdn.example/a.png');
insert into public.players (name, display_name, position, sportmonks_player_id, club_id, photo_url)
values ('Ana', 'Ana', 'ATA', 1, 1, 'https://cdn.example/ana.png'), ('Bia', 'Bia', 'MEI', 2, 1, null);
insert into public.player_prices (player_id, round_id, price) values (1, 1, 10), (2, 1, 8);

begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(
  (select player_photo_url = 'https://cdn.example/ana.png' and club_logo_url = 'https://cdn.example/a.png' from public.market_players where player_id = 1),
  'market_players traz foto e escudo');
select pg_temp.check((select player_photo_url is null from public.market_players where player_id = 2), 'sem foto = nulo');
select pg_temp.check((public.get_game_state() -> 'settings' ->> 'show_official_images')::boolean, 'chave ligada por padrão');
commit;
reset role;

-- Usuário comum não desliga a chave nem grava em app_settings.
do $$ begin
  perform pg_temp.as_user('11111111-1111-1111-1111-111111111111');
  perform public.admin_set_official_images(false);
  raise exception 'FALHOU: usuário comum mudou a chave';
exception when sqlstate 'P0001' then raise notice 'ok: usuário comum não muda a chave';
end $$;
reset role;
do $$ begin
  perform pg_temp.as_user('11111111-1111-1111-1111-111111111111');
  update public.app_settings set show_official_images = false where id;
  raise exception 'FALHOU: usuário comum gravou em app_settings';
exception when insufficient_privilege then raise notice 'ok: app_settings só leitura';
end $$;
reset role;

-- Admin desliga e todos passam a receber a chave desligada.
begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.admin_set_official_images(false);
commit;
reset role;
begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(not (public.get_game_state() -> 'settings' ->> 'show_official_images')::boolean, 'admin desligou para todos');
commit;
reset role;
