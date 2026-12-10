-- Golaço FG · funções que o app chama: estado do jogo e exclusão de conta.
-- Seção 3: o horário que vale é o do servidor. Seção 10: exclusão de conta pelo app (Apple/LGPD).

-- ---------------------------------------------------------------------------
-- Rodada "da vez" para o app: a que está com mercado aberto, fechado (em jogo) ou,
-- fora disso, a próxima agendada; no fim da temporada, a última consolidada.
-- ---------------------------------------------------------------------------
create or replace function private.current_round_id(p_season_id bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select r.id from public.rounds r
      where r.season_id = p_season_id and r.status in ('market_open', 'market_closed')
      order by r.number limit 1),
    (select r.id from public.rounds r
      where r.season_id = p_season_id and r.status = 'scheduled'
      order by r.number limit 1),
    (select r.id from public.rounds r
      where r.season_id = p_season_id
      order by r.number desc limit 1)
  );
$$;

revoke all on function private.current_round_id(bigint) from public;
grant execute on function private.current_round_id(bigint) to authenticated, service_role;

-- Tudo que a tela inicial precisa numa chamada, com o relógio do servidor
-- (o app usa server_now para a contagem regressiva do fechamento do mercado).
create or replace function public.get_game_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_season public.seasons%rowtype;
  v_round public.rounds%rowtype;
  v_team public.teams%rowtype;
  v_profile public.profiles%rowtype;
begin
  select * into v_season from public.seasons s where s.is_current;
  if found then
    select * into v_round from public.rounds r where r.id = private.current_round_id(v_season.id);
  end if;
  if v_user is not null then
    select * into v_profile from public.profiles p where p.id = v_user;
    if v_season.id is not null then
      select * into v_team from public.teams t where t.owner_id = v_user and t.season_id = v_season.id;
    end if;
  end if;

  return jsonb_build_object(
    'server_now', now(),
    'season', case when v_season.id is null then null else jsonb_build_object(
      'id', v_season.id,
      'year', v_season.year,
      'name', v_season.name,
      'initial_balance', v_season.initial_balance
    ) end,
    'round', case when v_round.id is null then null else jsonb_build_object(
      'id', v_round.id,
      'number', v_round.number,
      'status', v_round.status,
      'market_opens_at', v_round.market_opens_at,
      'market_closes_at', v_round.market_closes_at,
      'market_open', private.is_market_open(v_round.id)
    ) end,
    'profile', case when v_profile.id is null then null else jsonb_build_object(
      'display_name', v_profile.display_name,
      'favorite_club_id', v_profile.favorite_club_id
    ) end,
    'team', case when v_team.id is null then null else jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name,
      'balance', v_team.balance
    ) end
  );
end;
$$;

revoke all on function public.get_game_state() from public, anon;
grant execute on function public.get_game_state() to authenticated;

-- ---------------------------------------------------------------------------
-- Exclusão de conta pelo próprio usuário.
-- Apaga auth.users; o resto vai em cascata (perfil, time, escalações, pontuações, tokens).
-- Ligas: se o dono sai, a liga passa para o membro mais antigo; sem outros membros, é apagada.
-- ---------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_league record;
  v_heir uuid;
begin
  if v_user is null then
    raise exception 'Faça login para excluir a conta.' using errcode = 'P0001';
  end if;

  for v_league in select l.id from public.leagues l where l.owner_id = v_user for update loop
    select m.user_id into v_heir
    from public.league_members m
    where m.league_id = v_league.id and m.user_id <> v_user
    order by m.joined_at, m.user_id
    limit 1;

    if v_heir is null then
      delete from public.leagues where id = v_league.id;
    else
      update public.leagues set owner_id = v_heir where id = v_league.id;
      update public.league_members set role = 'owner' where league_id = v_league.id and user_id = v_heir;
      -- Os convites criados pelo dono antigo somem em cascata; o novo dono ganha um link novo.
      insert into public.league_invites (league_id, created_by) values (v_league.id, v_heir);
    end if;
  end loop;

  -- A conta some mesmo com o mercado fechado: daqui em diante, age como rotina do servidor
  -- (a trava de mercado vale para o app, não para a exclusão de conta).
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'service_role')::text, true);

  delete from auth.users where id = v_user;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
