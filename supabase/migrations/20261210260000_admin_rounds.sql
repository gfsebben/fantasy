-- Golaço FG · administração das rodadas pelo app (decisão do Gabriel, 10/12/2026): o calendário muda,
-- então um admin ajusta por rodada o fechamento do mercado e o horário de consolidação.
-- Padrão: mercado fecha 30 min antes do 1º jogo; consolidação 8 h depois do fim do último jogo.
--
-- Papel de admin: mesma definição usada pela tela de admin (thread do app). Quem é admin é inserido à mão
-- no SQL Editor, nunca pelo app:
--   insert into public.app_admins (user_id) select id from auth.users where email = '<e-mail>';

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to authenticated, service_role;

create or replace function public.am_i_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin();
$$;
revoke all on function public.am_i_admin() from public, anon;
grant execute on function public.am_i_admin() to authenticated;

-- Rodadas da temporada (padrão: a corrente) com os horários efetivos e os ajustes do admin.
-- market_closes_at: o horário do mercado aberto/fechado; antes de abrir, o previsto.
create or replace function public.admin_list_rounds(p_season_id bigint default null)
returns table (
  id bigint,
  number smallint,
  status public.round_status,
  market_opens_at timestamptz,
  market_closes_at timestamptz,
  market_closes_at_override timestamptz,
  first_kickoff_at timestamptz,
  last_kickoff_at timestamptz,
  consolidate_at timestamptz,
  consolidate_at_override timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Só administradores podem ver o calendário das rodadas.' using errcode = 'P0001';
  end if;
  return query
  select
    r.id,
    r.number,
    r.status,
    r.market_opens_at,
    coalesce(
      r.market_closes_at,
      r.market_closes_at_override,
      k.first_kickoff - make_interval(mins => coalesce(s.market_close_minutes_before, 0))
    ),
    r.market_closes_at_override,
    k.first_kickoff,
    k.last_kickoff,
    private.round_consolidate_at(r.id),
    r.consolidate_at_override
  from public.rounds r
  join public.seasons s on s.id = r.season_id
  left join lateral (
    select min(m.kickoff_at) as first_kickoff, max(m.kickoff_at) as last_kickoff
    from public.matches m
    where m.round_id = r.id and m.status not in ('postponed', 'cancelled')
  ) k on true
  where r.season_id = coalesce(p_season_id, (select cur.id from public.seasons cur where cur.is_current))
  order by r.number;
end;
$$;
revoke all on function public.admin_list_rounds(bigint) from public, anon;
grant execute on function public.admin_list_rounds(bigint) to authenticated;

-- Ajusta a rodada. Parâmetro nulo = não mexe.
-- - p_market_closes_at: novo fechamento. Rodada ainda não aberta: vale quando abrir. Aberta: muda já.
--   Recusa rodada com mercado já fechado ou consolidada (as escalações já estão travadas).
-- - p_consolidate_at: horário fixo de consolidação. p_clear_consolidate_override volta ao padrão.
--   Recusa rodada já consolidada.
create or replace function public.admin_set_round_schedule(
  p_round_id bigint,
  p_market_closes_at timestamptz default null,
  p_consolidate_at timestamptz default null,
  p_clear_consolidate_override boolean default false
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status public.round_status;
begin
  if not private.is_admin() then
    raise exception 'Só administradores podem ajustar o calendário das rodadas.' using errcode = 'P0001';
  end if;
  select status into v_status from public.rounds where id = p_round_id for update;
  if v_status is null then
    raise exception 'Rodada não encontrada.' using errcode = 'P0001';
  end if;

  if p_market_closes_at is not null then
    if v_status in ('market_closed', 'consolidated') then
      raise exception 'O mercado desta rodada já fechou: não dá para mudar o fechamento.' using errcode = 'P0001';
    end if;
    if p_market_closes_at <= now() then
      raise exception 'O novo fechamento precisa ser no futuro.' using errcode = 'P0001';
    end if;
    update public.rounds
    set market_closes_at_override = p_market_closes_at,
        market_closes_at = case when v_status = 'market_open' then p_market_closes_at else market_closes_at end
    where id = p_round_id;
  end if;

  if p_consolidate_at is not null or p_clear_consolidate_override then
    if v_status = 'consolidated' then
      raise exception 'Rodada já consolidada.' using errcode = 'P0001';
    end if;
    update public.rounds
    set consolidate_at_override = case when p_clear_consolidate_override then null else p_consolidate_at end
    where id = p_round_id;
  end if;
end;
$$;
revoke all on function public.admin_set_round_schedule(bigint, timestamptz, timestamptz, boolean) from public, anon;
grant execute on function public.admin_set_round_schedule(bigint, timestamptz, timestamptz, boolean) to authenticated;
