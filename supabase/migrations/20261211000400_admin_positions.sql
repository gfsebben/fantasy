-- Golaço FG · administração mínima pelo app (CLAUDE.md, seção 4): quando a Sportmonks não traz
-- detailed_position, um admin define a posição do jogador.
-- app_admins, is_admin() e am_i_admin() são idênticos aos da migração 20261210260000_admin_rounds.sql
-- (motor); aqui ficam idempotentes para funcionar em qualquer ordem.
-- Quem é admin: linha em app_admins, inserida à mão no SQL Editor (nunca pelo app):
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

-- Define (ou corrige) a posição de um jogador. Fica marcada como 'admin': o importador não sobrescreve.
create or replace function public.admin_set_player_position(p_player_id bigint, p_position public.position_code)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Só administradores podem mudar a posição de um jogador.' using errcode = 'P0001';
  end if;
  update public.players
  set position = p_position, position_source = 'admin'
  where id = p_player_id;
  if not found then
    raise exception 'Jogador não encontrado.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function public.admin_set_player_position(bigint, public.position_code) from public, anon;
grant execute on function public.admin_set_player_position(bigint, public.position_code) to authenticated;

-- O estado do jogo passa a dizer se a pessoa é admin (o app mostra o atalho no Perfil).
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
