-- Golaço FG · escudos dos clubes e fotos dos jogadores (decisão do Gabriel em 13/12/2026).
--
-- Antes: só sigla + cor (CLAUDE.md, seção 1). Agora o app mostra o escudo e a foto que a Sportmonks
-- fornece (image_path), aceitando o risco de direito de imagem: se houver notificação, o Gabriel
-- negocia a licença ou voltamos ao genérico. Para voltar ao genérico sem publicar o app de novo:
--   update public.app_settings set show_official_images = false where id;
-- (ou pelo app, em Perfil › Admin › Imagens). Sem imagem, o app mostra a sigla + cor de sempre.

alter table public.clubs add column logo_url text;
alter table public.players add column photo_url text;

comment on column public.clubs.logo_url is 'Escudo (image_path da Sportmonks). Nulo = sigla + cor.';
comment on column public.players.photo_url is 'Foto do jogador/técnico (image_path da Sportmonks, sem o placeholder). Nulo = sigla + cor.';

-- Configurações gerais do app: uma linha só.
create table public.app_settings (
  id boolean primary key default true check (id),
  show_official_images boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id) values (true);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to authenticated;
create policy "Leitura para usuários logados" on public.app_settings for select to authenticated using (true);

create or replace function public.admin_set_official_images(p_enabled boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Só administradores podem mudar essa configuração.' using errcode = 'P0001';
  end if;
  update public.app_settings set show_official_images = coalesce(p_enabled, false), updated_at = now() where id;
end;
$$;
revoke all on function public.admin_set_official_images(boolean) from public, anon;
grant execute on function public.admin_set_official_images(boolean) to authenticated;

-- Mercado com foto e escudo (colunas novas no fim, como o "create or replace view" exige).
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
  s.average,
  pa.status as availability,
  pa.source as availability_source,
  pa.reason as availability_reason,
  pa.expected_return as availability_return,
  p.photo_url as player_photo_url,
  c.logo_url as club_logo_url
from public.player_prices pp
join public.players p on p.id = pp.player_id and p.is_active and p.position is not null
left join public.clubs c on c.id = p.club_id
join public.rounds r on r.id = pp.round_id
left join public.player_availability pa on pa.round_id = pp.round_id and pa.player_id = p.id
left join lateral (
  select count(*)::integer as games, round(avg(prs.points), 2) as average
  from public.player_round_scores prs
  join public.rounds r2 on r2.id = prs.round_id
  where prs.player_id = p.id and prs.played and prs.status = 'final'
    and r2.season_id = r.season_id and r2.number < r.number
) s on true;

grant select on public.market_players to authenticated;

-- O estado do jogo leva a chave das imagens (o app decide escudo/foto ou sigla + cor).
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
    ) end,
    'settings', jsonb_build_object(
      'show_official_images', coalesce((select a.show_official_images from public.app_settings a), true)
    )
  );
end;
$$;

revoke all on function public.get_game_state() from public, anon;
grant execute on function public.get_game_state() to authenticated;
