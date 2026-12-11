-- Verificações da posição definida por admin.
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
insert into public.app_admins (user_id) values ('11111111-1111-1111-1111-111111111111');
insert into public.clubs (name, short_name, code) values ('Clube A', 'A', 'AAA');
insert into public.players (name, display_name, position, position_source, sportmonks_player_id, club_id)
values ('Sem posição', 'X', null, 'sportmonks', 99, 1);

-- Quem não é admin não muda
do $$ begin
  perform pg_temp.as_user('22222222-2222-2222-2222-222222222222');
  perform public.admin_set_player_position(1, 'LAT');
  raise exception 'devia recusar';
exception when others then
  if sqlerrm not like '%Só administradores%' then raise; end if;
end $$;
reset role;
select pg_temp.check((select position is null from public.players where id = 1), 'não admin não muda a posição');

begin;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check(not public.am_i_admin(), 'Bia não é admin');
commit;
reset role;
do $$ begin
  perform pg_temp.as_user('22222222-2222-2222-2222-222222222222');
  perform count(*) from public.app_admins;
  raise exception 'app não pode ler a lista de admins';
exception when insufficient_privilege then null;
end $$;
reset role;

begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(public.am_i_admin(), 'Ana é admin');
select public.admin_set_player_position(1, 'LAT');
commit;
reset role;
select pg_temp.check((select position = 'LAT' and position_source = 'admin' from public.players where id = 1), 'admin define a posição e marca a origem');

-- Lista de participantes: só admin
update auth.users set email = 'ana@exemplo.com' where id = '11111111-1111-1111-1111-111111111111';
do $$ begin
  perform pg_temp.as_user('22222222-2222-2222-2222-222222222222');
  perform count(*) from public.admin_list_users();
  raise exception 'devia recusar';
exception when others then
  if sqlerrm not like '%Só administradores%' then raise; end if;
end $$;
reset role;

begin;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select count(*) = 2 from public.admin_list_users()), 'admin vê todos os cadastrados');
select pg_temp.check(
  (select email = 'ana@exemplo.com' and team_id is null and lineup_formation is null and lineup_starters = 0
   from public.admin_list_users() where user_id = '11111111-1111-1111-1111-111111111111'),
  'cadastrado sem time aparece sem escalação');
commit;
reset role;
