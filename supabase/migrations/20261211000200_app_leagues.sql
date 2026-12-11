-- Golaço FG · ligas privadas com convite por link (CLAUDE.md, seção 1, item 8).
-- O link leva um código; quem abre vê a prévia da liga e entra com join_league().

-- Um convite "vivo" por liga: o link que o app compartilha.
create or replace function private.active_invite_code(p_league_id bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select i.code from public.league_invites i
  where i.league_id = p_league_id
    and i.revoked_at is null
    and (i.expires_at is null or i.expires_at > now())
    and (i.max_uses is null or i.uses < i.max_uses)
  order by i.created_at desc, i.id desc
  limit 1;
$$;

revoke all on function private.active_invite_code(bigint) from public;
grant execute on function private.active_invite_code(bigint) to authenticated, service_role;

-- Cria a liga na temporada atual, já com o link de convite.
create or replace function public.create_league(p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_season_id bigint;
  v_name text := btrim(coalesce(p_name, ''));
  v_league_id bigint;
  v_code text;
begin
  if v_user is null then
    raise exception 'Faça login para criar uma liga.' using errcode = 'P0001';
  end if;
  if char_length(v_name) not between 3 and 40 then
    raise exception 'O nome da liga precisa ter de 3 a 40 letras.' using errcode = 'P0001';
  end if;
  select id into v_season_id from public.seasons where is_current;
  if v_season_id is null then
    raise exception 'Nenhuma temporada aberta.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.leagues where owner_id = v_user and season_id = v_season_id) >= 20 then
    raise exception 'Você já criou o máximo de 20 ligas nesta temporada.' using errcode = 'P0001';
  end if;

  insert into public.leagues (season_id, owner_id, name)
  values (v_season_id, v_user, v_name)
  returning id into v_league_id;

  insert into public.league_invites (league_id, created_by)
  values (v_league_id, v_user)
  returning code into v_code;

  return jsonb_build_object('league_id', v_league_id, 'code', v_code);
end;
$$;

revoke all on function public.create_league(text) from public, anon;
grant execute on function public.create_league(text) to authenticated;

-- Dono troca o link (o antigo deixa de funcionar). Retorna o código novo.
create or replace function public.reset_league_invite(p_league_id bigint)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not private.is_league_owner(p_league_id) then
    raise exception 'Só quem criou a liga pode trocar o link.' using errcode = 'P0001';
  end if;
  update public.league_invites set revoked_at = now()
  where league_id = p_league_id and revoked_at is null;
  insert into public.league_invites (league_id, created_by)
  values (p_league_id, auth.uid())
  returning code into v_code;
  return v_code;
end;
$$;

revoke all on function public.reset_league_invite(bigint) from public, anon;
grant execute on function public.reset_league_invite(bigint) to authenticated;

-- Link da liga para os membros compartilharem (qualquer membro pode chamar a turma).
create or replace function public.league_invite_code(p_league_id bigint)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_league_member(p_league_id) then
    raise exception 'Você não participa desta liga.' using errcode = 'P0001';
  end if;
  return private.active_invite_code(p_league_id);
end;
$$;

revoke all on function public.league_invite_code(bigint) from public, anon;
grant execute on function public.league_invite_code(bigint) to authenticated;

-- Prévia do convite: o que aparece antes de entrar (nome, dono, quantos jogam).
-- Não expõe nada além disso. Convite inválido = nulo.
create or replace function public.invite_preview(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'league_id', l.id,
    'name', l.name,
    'owner_name', nullif(o.display_name, ''),
    'members', (select count(*) from public.league_members m where m.league_id = l.id),
    'is_member', exists (
      select 1 from public.league_members m where m.league_id = l.id and m.user_id = (select auth.uid())
    )
  )
  from public.league_invites i
  join public.leagues l on l.id = i.league_id
  left join public.profiles o on o.id = l.owner_id
  where i.code = p_code
    and i.revoked_at is null
    and (i.expires_at is null or i.expires_at > now())
    and (i.max_uses is null or i.uses < i.max_uses);
$$;

revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;
