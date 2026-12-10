-- Golaço FG · Row Level Security, permissões e travas de mercado.
-- Regra (seções 3 e 8): o usuário só edita o próprio time e a própria escalação,
-- e só com o mercado aberto. A trava vale no banco, não só na tela.

grant usage on schema private to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Funções auxiliares (schema private, fora da API)
-- ---------------------------------------------------------------------------

-- Mercado aberto = rodada em 'market_open' e horário do servidor antes do fechamento.
create or replace function private.is_market_open(p_round_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rounds r
    where r.id = p_round_id
      and r.status = 'market_open'
      and r.market_closes_at is not null
      and now() < r.market_closes_at
  );
$$;

create or replace function private.owns_team(p_team_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.teams t
    where t.id = p_team_id and t.owner_id = (select auth.uid())
  );
$$;

create or replace function private.owns_lineup(p_lineup_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.lineups l
    join public.teams t on t.id = l.team_id
    where l.id = p_lineup_id and t.owner_id = (select auth.uid())
  );
$$;

create or replace function private.lineup_round_id(p_lineup_id bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select l.round_id from public.lineups l where l.id = p_lineup_id;
$$;

create or replace function private.is_league_member(p_league_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.league_members m
    where m.league_id = p_league_id and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_league_owner(p_league_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.leagues l
    where l.id = p_league_id and l.owner_id = (select auth.uid())
  );
$$;

-- Dois usuários estão numa mesma liga (para mostrar o nome nos rankings da liga).
create or replace function private.shares_league(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.league_members a
    join public.league_members b on b.league_id = a.league_id
    where a.user_id = (select auth.uid()) and b.user_id = p_user_id
  );
$$;

-- Usuários do app (anon/authenticated) passam pela trava; rotinas do servidor
-- (service_role, postgres, auth admin) não, para poder corrigir e apagar contas.
-- Olha também o papel do JWT, para que uma função security definer chamada pelo
-- app (que roda como postgres) continue sujeita à trava.
create or replace function private.is_app_user()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user in ('anon', 'authenticated')
      or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
         in ('anon', 'authenticated');
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Gatilhos
-- ---------------------------------------------------------------------------

-- Cria o perfil quando a conta é criada no Supabase Auth.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 40)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Saldo inicial do time vem da temporada; o app não escolhe.
create or replace function private.set_team_initial_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select s.initial_balance into new.balance from public.seasons s where s.id = new.season_id;
  return new;
end;
$$;

create trigger teams_initial_balance
  before insert on public.teams
  for each row execute function private.set_team_initial_balance();

-- Rejeita qualquer mudança de escalação com o mercado fechado.
create or replace function private.enforce_lineup_market_open()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_app_user() then
    return coalesce(new, old);
  end if;

  if tg_op in ('UPDATE', 'DELETE') and not private.is_market_open(old.round_id) then
    raise exception 'Mercado fechado: a escalação desta rodada não pode mais ser alterada.'
      using errcode = 'P0001', hint = 'market_closed';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and not private.is_market_open(new.round_id) then
    raise exception 'Mercado fechado: a escalação desta rodada não pode mais ser alterada.'
      using errcode = 'P0001', hint = 'market_closed';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger lineups_market_open
  before insert or update or delete on public.lineups
  for each row execute function private.enforce_lineup_market_open();

create or replace function private.enforce_lineup_player_market_open()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_round_id bigint;
begin
  if not private.is_app_user() then
    return coalesce(new, old);
  end if;

  if tg_op in ('UPDATE', 'DELETE') then
    v_round_id := private.lineup_round_id(old.lineup_id);
    -- Escalação já apagada (cascade): a trava da própria escalação já foi checada.
    if v_round_id is not null and not private.is_market_open(v_round_id) then
      raise exception 'Mercado fechado: a escalação desta rodada não pode mais ser alterada.'
        using errcode = 'P0001', hint = 'market_closed';
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_round_id := private.lineup_round_id(new.lineup_id);
    if v_round_id is null or not private.is_market_open(v_round_id) then
      raise exception 'Mercado fechado: a escalação desta rodada não pode mais ser alterada.'
        using errcode = 'P0001', hint = 'market_closed';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger lineup_players_market_open
  before insert or update or delete on public.lineup_players
  for each row execute function private.enforce_lineup_player_market_open();

-- Posição e preço vêm do servidor, nunca do app.
create or replace function private.stamp_lineup_player()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round_id bigint;
  v_position public.position_code;
  v_price numeric(6, 2);
begin
  select l.round_id into v_round_id from public.lineups l where l.id = new.lineup_id;

  select p.position into v_position from public.players p where p.id = new.player_id and p.is_active;
  if v_position is null then
    raise exception 'Jogador indisponível ou sem posição definida.' using errcode = 'P0001';
  end if;

  select pp.price into v_price
  from public.player_prices pp
  where pp.player_id = new.player_id and pp.round_id = v_round_id;
  if v_price is null then
    raise exception 'Jogador sem preço nesta rodada.' using errcode = 'P0001';
  end if;

  new.position := v_position;
  new.purchase_price := v_price;
  return new;
end;
$$;

create trigger lineup_players_stamp
  before insert or update on public.lineup_players
  for each row execute function private.stamp_lineup_player();

-- O dono entra automaticamente como membro da liga que criou.
create or replace function private.add_league_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.league_members (league_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger leagues_add_owner
  after insert on public.leagues
  for each row execute function private.add_league_owner();

-- ---------------------------------------------------------------------------
-- Entrar numa liga pelo código do convite (link)
-- ---------------------------------------------------------------------------
create or replace function public.join_league(invite_code text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_invite public.league_invites%rowtype;
begin
  if v_user is null then
    raise exception 'Faça login para entrar na liga.' using errcode = 'P0001';
  end if;

  select * into v_invite from public.league_invites i where i.code = invite_code for update;
  if not found
     or v_invite.revoked_at is not null
     or (v_invite.expires_at is not null and v_invite.expires_at <= now())
     or (v_invite.max_uses is not null and v_invite.uses >= v_invite.max_uses) then
    raise exception 'Convite inválido ou expirado.' using errcode = 'P0001';
  end if;

  insert into public.league_members (league_id, user_id, role)
  values (v_invite.league_id, v_user, 'member')
  on conflict (league_id, user_id) do nothing;

  if found then
    update public.league_invites set uses = uses + 1 where id = v_invite.id;
  end if;

  return v_invite.league_id;
end;
$$;

revoke all on function public.join_league(text) from public, anon;
grant execute on function public.join_league(text) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS ligado em todas as tabelas
-- ---------------------------------------------------------------------------
alter table public.seasons enable row level security;
alter table public.rounds enable row level security;
alter table public.clubs enable row level security;
alter table public.players enable row level security;
alter table public.matches enable row level security;
alter table public.raw_payloads enable row level security;
alter table public.match_player_stats enable row level security;
alter table public.scoring_rules enable row level security;
alter table public.player_round_scores enable row level security;
alter table public.player_prices enable row level security;
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.lineups enable row level security;
alter table public.lineup_players enable row level security;
alter table public.team_round_scores enable row level security;
alter table public.leagues enable row level security;
alter table public.league_members enable row level security;
alter table public.league_invites enable row level security;
alter table public.league_payments enable row level security;
alter table public.push_tokens enable row level security;

-- Permissões de coluna: o app só escreve o que pode escrever.
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.raw_payloads, public.league_payments from authenticated;

grant update (display_name, favorite_club_id) on public.profiles to authenticated;
grant insert (season_id, name) on public.teams to authenticated;
grant update (name) on public.teams to authenticated;
grant insert (team_id, round_id, formation, captain_player_id, luxury_reserve_player_id) on public.lineups to authenticated;
grant update (formation, captain_player_id, luxury_reserve_player_id) on public.lineups to authenticated;
grant delete on public.lineups to authenticated;
grant insert (lineup_id, player_id, slot) on public.lineup_players to authenticated;
grant update (slot) on public.lineup_players to authenticated;
grant delete on public.lineup_players to authenticated;
grant insert (season_id, name) on public.leagues to authenticated;
grant update (name) on public.leagues to authenticated;
grant delete on public.leagues to authenticated;
grant delete on public.league_members to authenticated;
grant insert (league_id, expires_at, max_uses) on public.league_invites to authenticated;
grant update (revoked_at) on public.league_invites to authenticated;
grant insert (token, platform) on public.push_tokens to authenticated;
grant update (last_seen_at) on public.push_tokens to authenticated;
grant delete on public.push_tokens to authenticated;

alter table public.teams alter column owner_id set default auth.uid();
alter table public.leagues alter column owner_id set default auth.uid();
alter table public.league_invites alter column created_by set default auth.uid();
alter table public.push_tokens alter column user_id set default auth.uid();

-- Dados esportivos e de pontuação: leitura para quem está logado; escrita só pelo servidor.
create policy "Leitura para usuários logados" on public.seasons for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.rounds for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.clubs for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.players for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.matches for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.match_player_stats for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.scoring_rules for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.player_round_scores for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.player_prices for select to authenticated using (true);
create policy "Leitura para usuários logados" on public.team_round_scores for select to authenticated using (true);
-- raw_payloads e league_payments: sem políticas (só o servidor acessa).

-- Perfis: o próprio e os de quem está numa liga em comum.
create policy "Ver o próprio perfil e os da mesma liga" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_league(id));
create policy "Editar o próprio perfil" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Times: nome visível a todos (rankings); só o dono cria e renomeia.
create policy "Ver times" on public.teams for select to authenticated using (true);
create policy "Criar o próprio time" on public.teams
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Renomear o próprio time" on public.teams
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Escalações: o dono vê sempre; os outros só depois que o mercado fecha.
create policy "Ver escalações" on public.lineups
  for select to authenticated
  using (private.owns_team(team_id) or not private.is_market_open(round_id));
create policy "Criar a própria escalação" on public.lineups
  for insert to authenticated with check (private.owns_team(team_id));
create policy "Editar a própria escalação" on public.lineups
  for update to authenticated
  using (private.owns_team(team_id)) with check (private.owns_team(team_id));
create policy "Apagar a própria escalação" on public.lineups
  for delete to authenticated using (private.owns_team(team_id));

create policy "Ver jogadores das escalações" on public.lineup_players
  for select to authenticated
  using (
    private.owns_lineup(lineup_id)
    or not private.is_market_open(private.lineup_round_id(lineup_id))
  );
create policy "Adicionar jogador à própria escalação" on public.lineup_players
  for insert to authenticated with check (private.owns_lineup(lineup_id));
create policy "Editar jogador da própria escalação" on public.lineup_players
  for update to authenticated
  using (private.owns_lineup(lineup_id)) with check (private.owns_lineup(lineup_id));
create policy "Remover jogador da própria escalação" on public.lineup_players
  for delete to authenticated using (private.owns_lineup(lineup_id));

-- Ligas: membros veem; qualquer usuário logado cria; só o dono edita e apaga.
create policy "Membros veem a liga" on public.leagues
  for select to authenticated
  using (owner_id = (select auth.uid()) or private.is_league_member(id));
create policy "Criar liga" on public.leagues
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Dono edita a liga" on public.leagues
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Dono apaga a liga" on public.leagues
  for delete to authenticated using (owner_id = (select auth.uid()));

create policy "Membros veem os membros" on public.league_members
  for select to authenticated using (private.is_league_member(league_id));
-- Entrar só via join_league(). Sair: o próprio membro; remover: o dono. O dono não sai da própria liga.
create policy "Sair ou remover membro" on public.league_members
  for delete to authenticated
  using (role <> 'owner' and (user_id = (select auth.uid()) or private.is_league_owner(league_id)));

create policy "Membros veem os convites" on public.league_invites
  for select to authenticated using (private.is_league_member(league_id));
create policy "Dono cria convites" on public.league_invites
  for insert to authenticated
  with check (private.is_league_owner(league_id) and created_by = (select auth.uid()));
create policy "Dono revoga convites" on public.league_invites
  for update to authenticated
  using (private.is_league_owner(league_id)) with check (private.is_league_owner(league_id));

-- Push: cada um cuida dos próprios tokens.
create policy "Ver os próprios tokens" on public.push_tokens
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Registrar o próprio token" on public.push_tokens
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Atualizar o próprio token" on public.push_tokens
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Apagar o próprio token" on public.push_tokens
  for delete to authenticated using (user_id = (select auth.uid()));
