-- Golaço FG · mercado e escalação (CLAUDE.md, seções 4, 5 e 7).
-- A escalação é salva de uma vez por save_lineup(), que valida tudo no banco:
-- formação, posições, orçamento, capitão, banco e reserva de luxo. A trava de mercado
-- continua nos gatilhos de lineups/lineup_players (seção 3).

-- Regras de banco por temporada (decisão de produto; mudar aqui, não no código).
--   bench_costs:      os reservas entram no custo do time?
--   bench_price_cap:  o reserva precisa custar no máximo o titular mais barato da posição?
-- Decisão do Gabriel em 10/12/2026: o banco paga como titular (e oscila de preço), sem teto.
alter table public.seasons
  add column lineup_config jsonb not null default '{"bench_costs": true, "bench_price_cap": false}'::jsonb;

-- Vagas de titular por posição na formação (espelha src/domain/formations.ts).
create or replace function private.formation_slots(p_formation text)
returns table (pos public.position_code, slots integer)
language sql
immutable
set search_path = ''
as $$
  with parts as (
    select split_part(p_formation, '-', 1)::int as d,
           split_part(p_formation, '-', 2)::int as m,
           split_part(p_formation, '-', 3)::int as a
  )
  select x.pos, x.slots
  from parts,
  lateral (values
    ('GOL'::public.position_code, 1),
    ('LAT'::public.position_code, case when d >= 4 then 2 else 0 end),
    ('ZAG'::public.position_code, case when d >= 4 then d - 2 else d end),
    ('MEI'::public.position_code, m),
    ('ATA'::public.position_code, a),
    ('TEC'::public.position_code, 1)
  ) as x (pos, slots);
$$;

-- ---------------------------------------------------------------------------
-- save_lineup: grava a escalação da rodada (cria ou substitui).
--   p_starters: 11 jogadores + 1 técnico, na formação escolhida
--   p_bench:    até 5 reservas, no máximo 1 por posição (sem técnico)
--   p_captain:  um dos titulares (não o técnico)
--   p_luxury:   um dos reservas, ou nulo
-- Mensagens de erro em português: o app mostra direto ao usuário.
-- ---------------------------------------------------------------------------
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
        luxury_reserve_player_id = excluded.luxury_reserve_player_id
  returning id into v_lineup_id;

  delete from public.lineup_players where lineup_id = v_lineup_id;
  insert into public.lineup_players (lineup_id, player_id, slot)
  select v_lineup_id, player_id, slot from pg_temp.save_lineup_picks;

  return v_lineup_id;
end;
$$;

revoke all on function public.save_lineup(bigint, text, bigint[], bigint[], bigint, bigint) from public, anon;
grant execute on function public.save_lineup(bigint, text, bigint[], bigint[], bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Ao abrir o mercado: quem não mexeu no time continua com a escalação da rodada anterior.
-- Rotina do servidor (pg_cron/Edge Function). Jogador sem preço ou inativo fica de fora;
-- capitão ou reserva de luxo que saiu fica nulo. Retorna quantas escalações copiou.
-- ---------------------------------------------------------------------------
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
    insert into public.lineups (team_id, round_id, formation, captain_player_id, luxury_reserve_player_id)
    values (v_src.team_id, p_round_id, v_src.formation, v_src.captain_player_id, v_src.luxury_reserve_player_id)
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

-- ---------------------------------------------------------------------------
-- Mercado: jogadores com preço na rodada, clube e média da temporada (só pontuações final).
-- security_invoker: respeita o RLS de quem consulta.
-- ---------------------------------------------------------------------------
create or replace view public.market_players
with (security_invoker = on)
as
select
  pp.round_id,
  p.id as player_id,
  p.display_name,
  p.name,
  p.position,
  c.id as club_id,
  c.code as club_code,
  c.short_name as club_short_name,
  c.primary_color as club_primary_color,
  c.secondary_color as club_secondary_color,
  pp.price,
  pp.variation,
  coalesce(s.games, 0) as games,
  s.average
from public.player_prices pp
join public.players p on p.id = pp.player_id and p.is_active and p.position is not null
left join public.clubs c on c.id = p.club_id
join public.rounds r on r.id = pp.round_id
left join lateral (
  select count(*)::integer as games, round(avg(prs.points), 2) as average
  from public.player_round_scores prs
  join public.rounds r2 on r2.id = prs.round_id
  where prs.player_id = p.id and prs.played and prs.status = 'final'
    and r2.season_id = r.season_id and r2.number < r.number
) s on true;

grant select on public.market_players to authenticated;
