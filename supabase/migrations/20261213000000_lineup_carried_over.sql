-- Golaço FG · status "não escalado" com o time anterior carregado (pedido do Gabriel, 13/12/2026).
-- A regra do jogo não muda: ao abrir o mercado, quem não salvou continua com a escalação da
-- rodada anterior, e ela pontua (private.carry_over_lineups). O que muda é saber se a escalação
-- da rodada foi salva pelo usuário ou só copiada pelo servidor, para o app mostrar "Não escalado"
-- até ele salvar.

alter table public.lineups
  add column carried_over boolean not null default false;

comment on column public.lineups.carried_over is
  'Copiada da rodada anterior ao abrir o mercado e ainda não salva pelo usuário. save_lineup() zera.';

-- Usuário não muda a marca direto pela tabela: só o servidor marca, e save_lineup() desmarca.
revoke update (carried_over) on public.lineups from authenticated;

-- Igual à versão de 20261211000100_app_lineup.sql, mas zera carried_over ao salvar.
create or replace function public.save_lineup(
  p_round_id bigint,
  p_formation text,
  p_starters bigint[],
  p_bench bigint[] default '{}',
  p_captain bigint default null,
  p_luxury bigint default null
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_round public.rounds%rowtype;
  v_team public.teams%rowtype;
  v_config jsonb;
  v_bench bigint[] := coalesce(p_bench, '{}');
  v_missing integer;
  v_wrong text;
  v_cost numeric;
  v_lineup_id bigint;
begin
  if v_user is null then
    raise exception 'Faça login para escalar.' using errcode = 'P0001';
  end if;

  select * into v_round from public.rounds r where r.id = p_round_id;
  if not found then
    raise exception 'Rodada não encontrada.' using errcode = 'P0001';
  end if;
  if not private.is_market_open(p_round_id) then
    raise exception 'Mercado fechado: a escalação desta rodada não pode mais ser alterada.'
      using errcode = 'P0001', hint = 'market_closed';
  end if;

  select * into v_team from public.teams t where t.owner_id = v_user and t.season_id = v_round.season_id;
  if not found then
    raise exception 'Crie seu time antes de escalar.' using errcode = 'P0001';
  end if;
  select s.lineup_config into v_config from public.seasons s where s.id = v_round.season_id;

  if p_formation is null
     or p_formation not in ('3-4-3', '3-5-2', '4-3-3', '4-4-2', '4-5-1', '5-3-2', '5-4-1') then
    raise exception 'Formação inválida.' using errcode = 'P0001';
  end if;

  if coalesce(array_length(p_starters, 1), 0) <> 12
     or (select count(distinct x) from unnest(p_starters) x) <> 12 then
    raise exception 'Escale 11 jogadores e 1 técnico.' using errcode = 'P0001';
  end if;
  if (select count(distinct x) from unnest(v_bench) x) <> coalesce(array_length(v_bench, 1), 0) then
    raise exception 'Reserva repetido no banco.' using errcode = 'P0001';
  end if;
  if v_bench && p_starters then
    raise exception 'Um jogador não pode ser titular e reserva ao mesmo tempo.' using errcode = 'P0001';
  end if;

  -- Jogadores ativos, com posição e com preço nesta rodada.
  create temporary table if not exists pg_temp.save_lineup_picks (
    player_id bigint, slot public.lineup_slot, position public.position_code, price numeric
  ) on commit drop;
  truncate pg_temp.save_lineup_picks;

  insert into pg_temp.save_lineup_picks
  select x.id, x.slot, p.position, pp.price
  from (
    select unnest(p_starters) as id, 'starter'::public.lineup_slot as slot
    union all
    select unnest(v_bench), 'bench'::public.lineup_slot
  ) x
  left join public.players p on p.id = x.id and p.is_active
  left join public.player_prices pp on pp.player_id = x.id and pp.round_id = p_round_id;

  select count(*) into v_missing from pg_temp.save_lineup_picks where position is null or price is null;
  if v_missing > 0 then
    raise exception 'Há jogador indisponível nesta rodada. Troque e salve de novo.' using errcode = 'P0001';
  end if;

  -- Titulares batem com a formação (inclui 1 técnico).
  select string_agg(f.pos::text, ', ' order by f.pos) into v_wrong
  from private.formation_slots(p_formation) f
  where f.slots <> (select count(*) from pg_temp.save_lineup_picks k
                    where k.slot = 'starter' and k.position = f.pos);
  if v_wrong is not null then
    raise exception 'A escalação não bate com a formação % (confira: %).', p_formation, v_wrong
      using errcode = 'P0001';
  end if;

  -- Banco: no máximo 1 por posição, sem técnico.
  if exists (select 1 from pg_temp.save_lineup_picks where slot = 'bench' and position = 'TEC') then
    raise exception 'Técnico não vai para o banco.' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_temp.save_lineup_picks where slot = 'bench'
             group by position having count(*) > 1) then
    raise exception 'O banco tem no máximo 1 reserva por posição.' using errcode = 'P0001';
  end if;

  -- Banco: reserva não pode custar mais que o titular mais barato da posição.
  if coalesce((v_config ->> 'bench_price_cap')::boolean, false) then
    select string_agg(b.position::text, ', ' order by b.position) into v_wrong
    from pg_temp.save_lineup_picks b
    where b.slot = 'bench'
      and b.price > (select min(s.price) from pg_temp.save_lineup_picks s
                     where s.slot = 'starter' and s.position = b.position);
    if v_wrong is not null then
      raise exception 'O reserva precisa custar no máximo o titular mais barato da posição (confira: %).', v_wrong
        using errcode = 'P0001';
    end if;
  end if;

  -- Capitão: um titular de linha ou goleiro.
  if p_captain is null or not exists (
    select 1 from pg_temp.save_lineup_picks where player_id = p_captain and slot = 'starter' and position <> 'TEC'
  ) then
    raise exception 'Escolha o capitão entre os titulares (o técnico não pode ser capitão).' using errcode = 'P0001';
  end if;

  -- Reserva de luxo: um dos reservas.
  if p_luxury is not null and not (p_luxury = any (v_bench)) then
    raise exception 'A reserva de luxo precisa estar no banco.' using errcode = 'P0001';
  end if;

  -- Orçamento: teams.balance é o patrimônio do time em gingas.
  select coalesce(sum(price), 0) into v_cost
  from pg_temp.save_lineup_picks
  where slot = 'starter' or coalesce((v_config ->> 'bench_costs')::boolean, true);
  if v_cost > v_team.balance then
    raise exception 'Gingas insuficientes: o time custa G$ % e você tem G$ %.',
      replace(to_char(v_cost, 'FM999990.00'), '.', ','), replace(to_char(v_team.balance, 'FM999990.00'), '.', ',')
      using errcode = 'P0001', hint = 'insufficient_balance';
  end if;

  -- Grava. Os gatilhos continuam valendo (trava de mercado, carimbo de preço e posição).
  insert into public.lineups (team_id, round_id, formation, captain_player_id, luxury_reserve_player_id)
  values (v_team.id, p_round_id, p_formation, p_captain, p_luxury)
  on conflict (team_id, round_id) do update
    set formation = excluded.formation,
        captain_player_id = excluded.captain_player_id,
        luxury_reserve_player_id = excluded.luxury_reserve_player_id,
        carried_over = false
  returning id into v_lineup_id;

  delete from public.lineup_players where lineup_id = v_lineup_id;
  insert into public.lineup_players (lineup_id, player_id, slot)
  select v_lineup_id, player_id, slot from pg_temp.save_lineup_picks;

  return v_lineup_id;
end;
$$;

revoke all on function public.save_lineup(bigint, text, bigint[], bigint[], bigint, bigint) from public, anon;
grant execute on function public.save_lineup(bigint, text, bigint[], bigint[], bigint, bigint) to authenticated;

-- Igual à versão de 20261211000100_app_lineup.sql, mas marca a cópia com carried_over = true.
create or replace function private.carry_over_lineups(p_round_id bigint)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_round public.rounds%rowtype;
  v_prev_id bigint;
  v_count integer := 0;
  v_src record;
  v_new_id bigint;
begin
  select * into v_round from public.rounds where id = p_round_id;
  select r.id into v_prev_id from public.rounds r
  where r.season_id = v_round.season_id and r.number < v_round.number
  order by r.number desc limit 1;
  if v_prev_id is null then
    return 0;
  end if;

  for v_src in
    select l.* from public.lineups l
    where l.round_id = v_prev_id
      and not exists (select 1 from public.lineups n where n.team_id = l.team_id and n.round_id = p_round_id)
  loop
    insert into public.lineups (team_id, round_id, formation, captain_player_id, luxury_reserve_player_id, carried_over)
    values (v_src.team_id, p_round_id, v_src.formation, v_src.captain_player_id, v_src.luxury_reserve_player_id, true)
    returning id into v_new_id;

    insert into public.lineup_players (lineup_id, player_id, slot)
    select v_new_id, lp.player_id, lp.slot
    from public.lineup_players lp
    join public.players p on p.id = lp.player_id and p.is_active and p.position is not null
    join public.player_prices pp on pp.player_id = lp.player_id and pp.round_id = p_round_id
    where lp.lineup_id = v_src.id;

    update public.lineups l set
      captain_player_id = case when exists (
        select 1 from public.lineup_players x where x.lineup_id = v_new_id and x.player_id = l.captain_player_id
      ) then l.captain_player_id end,
      luxury_reserve_player_id = case when exists (
        select 1 from public.lineup_players x where x.lineup_id = v_new_id and x.player_id = l.luxury_reserve_player_id
      ) then l.luxury_reserve_player_id end
    where l.id = v_new_id;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function private.carry_over_lineups(bigint) from public, anon, authenticated;
grant execute on function private.carry_over_lineups(bigint) to service_role;
