-- Golaço FG · admin: quem se cadastrou e quem já escalou na rodada (pedido do Gabriel, 11/12/2026).
-- Só administradores (public.app_admins). O e-mail aparece só aqui, para o admin.

create or replace function public.admin_list_users(p_round_id bigint default null)
returns table (
  user_id uuid,
  email text,
  display_name text,
  signed_up_at timestamptz,
  last_sign_in_at timestamptz,
  team_id bigint,
  team_name text,
  balance numeric,
  lineup_formation text,
  lineup_updated_at timestamptz,
  lineup_starters integer,
  lineup_bench integer,
  lineup_cost numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Só administradores podem ver a lista de participantes.' using errcode = 'P0001';
  end if;
  return query
  select
    u.id,
    u.email::text,
    coalesce(p.display_name, ''),
    u.created_at,
    u.last_sign_in_at,
    t.id,
    t.name,
    t.balance,
    l.formation,
    l.updated_at,
    coalesce(lp.starters, 0)::integer,
    coalesce(lp.bench, 0)::integer,
    coalesce(lp.cost, 0)
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join public.teams t
    on t.owner_id = u.id
   and t.season_id = (select s.id from public.seasons s where s.is_current)
  left join public.lineups l on l.team_id = t.id and l.round_id = p_round_id
  left join lateral (
    select
      count(*) filter (where x.slot <> 'bench') as starters,
      count(*) filter (where x.slot = 'bench') as bench,
      sum(x.purchase_price) as cost
    from public.lineup_players x
    where x.lineup_id = l.id
  ) lp on true
  order by u.created_at desc;
end;
$$;
revoke all on function public.admin_list_users(bigint) from public, anon;
grant execute on function public.admin_list_users(bigint) to authenticated;
