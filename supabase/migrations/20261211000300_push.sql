-- Golaço FG · notificações push (CLAUDE.md, seção 1, item 10): mercado fechando, capitão pontuou e
-- resultado da rodada. O banco monta a fila (private.push_outbox); a Edge Function send-push pega as
-- mensagens com claim_push_outbox() e entrega pelo Expo Push. Cada aviso sai no máximo uma vez.

-- Registro do que já foi enviado (por pessoa e chave de deduplicação). Só o servidor acessa.
create table public.push_log (
  user_id uuid not null references public.profiles (id) on delete cascade,
  dedupe_key text not null,
  kind text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, dedupe_key)
);
alter table public.push_log enable row level security;
revoke all on public.push_log from anon, authenticated;

-- Config dos avisos por temporada (mudar aqui, não no código).
alter table public.seasons
  add column push_config jsonb not null default '{"market_closing_before": "1 hour", "result_max_age": "2 days"}'::jsonb;

-- ---------------------------------------------------------------------------
-- O app registra o token do aparelho. Se o aparelho trocou de conta, o token passa para a conta atual.
-- ---------------------------------------------------------------------------
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Faça login para ativar os avisos.' using errcode = 'P0001';
  end if;
  if p_token is null or p_token !~ '^(Exponent|Expo)PushToken\[.+\]$' then
    raise exception 'Token de notificação inválido.' using errcode = 'P0001';
  end if;
  insert into public.push_tokens (user_id, token, platform)
  values (v_user, p_token, p_platform)
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, last_seen_at = now();
end;
$$;

revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Fila: avisos devidos agora e ainda não enviados, só para quem tem aparelho registrado.
-- ---------------------------------------------------------------------------
create or replace function private.push_outbox(p_now timestamptz default now())
returns table (user_id uuid, dedupe_key text, kind text, title text, body text, url text)
language sql
stable
security definer
set search_path = ''
as $$
  with season as (
    select s.id,
      coalesce((s.push_config ->> 'market_closing_before')::interval, interval '1 hour') as closing_before,
      coalesce((s.push_config ->> 'result_max_age')::interval, interval '2 days') as result_max_age
    from public.seasons s where s.is_current
  ),
  people as (
    select distinct t.owner_id as user_id, t.id as team_id
    from public.teams t
    join season on season.id = t.season_id
    where exists (select 1 from public.push_tokens pt where pt.user_id = t.owner_id)
  ),
  -- 1) Mercado fechando (uma vez por rodada).
  closing as (
    select p.user_id,
      'market_closing:' || r.id as dedupe_key,
      'market_closing' as kind,
      'Mercado fecha em breve' as title,
      case when exists (select 1 from public.lineups l where l.team_id = p.team_id and l.round_id = r.id)
        then 'Rodada ' || r.number || ': última chance de mexer no time e no capitão.'
        else 'Rodada ' || r.number || ': você ainda não escalou. Corre que dá tempo!'
      end as body,
      '/escalacao' as url
    from public.rounds r
    join season on season.id = r.season_id
    cross join people p
    where r.status = 'market_open'
      and r.market_closes_at > p_now
      and r.market_closes_at <= p_now + season.closing_before
  ),
  -- 2) Capitão pontuou: cada gol e cada assistência do capitão, durante a rodada.
  captain as (
    select p.user_id,
      'captain:' || l.round_id || ':' || l.captain_player_id || ':' || ev.code || ':' || n as dedupe_key,
      'captain_scored' as kind,
      case ev.code when 'G' then 'Gol do seu capitão!' else 'Assistência do seu capitão!' end as title,
      pl.display_name || case ev.code when 'G' then ' marcou' else ' deu assistência' end
        || ' e vale ×1,5 no seu time.' as body,
      '/escalacao' as url
    from people p
    join public.lineups l on l.team_id = p.team_id
    join public.rounds r on r.id = l.round_id and r.status = 'market_closed'
    join public.matches m on m.round_id = r.id
    join public.match_player_stats s on s.match_id = m.id and s.player_id = l.captain_player_id
    join public.players pl on pl.id = l.captain_player_id
    cross join lateral (values ('G'), ('A')) as ev (code)
    cross join lateral generate_series(1, least(coalesce((s.scouts ->> ev.code)::int, 0), 5)) as n
  ),
  -- 3) Resultado da rodada consolidada.
  result as (
    select p.user_id,
      'round_result:' || r.id as dedupe_key,
      'round_result' as kind,
      'Rodada ' || r.number || ' encerrada' as title,
      'Seu time fez ' || replace(to_char(trs.points, 'FM9990.00'), '.', ',') || ' pontos. Veja como ficou nas ligas.' as body,
      '/ligas' as url
    from people p
    join public.team_round_scores trs on trs.team_id = p.team_id and trs.status = 'final'
    join public.rounds r on r.id = trs.round_id and r.status = 'consolidated'
    join season on season.id = r.season_id
    where trs.computed_at > p_now - season.result_max_age
  )
  select o.* from (
    select * from closing
    union all select * from captain
    union all select * from result
  ) o
  where not exists (
    select 1 from public.push_log g where g.user_id = o.user_id and g.dedupe_key = o.dedupe_key
  );
$$;

revoke all on function private.push_outbox(timestamptz) from public, anon, authenticated;
grant execute on function private.push_outbox(timestamptz) to service_role;

-- Pega a fila e marca como enviada na mesma transação (no máximo uma vez), já com os tokens.
-- Chamada pela Edge Function send-push com a service role.
create or replace function public.claim_push_outbox(p_limit integer default 5000)
returns table (user_id uuid, token text, kind text, title text, body text, url text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select * from private.push_outbox(now()) limit p_limit
  ),
  logged as (
    insert into public.push_log (user_id, dedupe_key, kind)
    select d.user_id, d.dedupe_key, d.kind from due d
    on conflict do nothing
    returning push_log.user_id, push_log.dedupe_key
  )
  select d.user_id, pt.token, d.kind, d.title, d.body, d.url
  from due d
  join logged g on g.user_id = d.user_id and g.dedupe_key = d.dedupe_key
  join public.push_tokens pt on pt.user_id = d.user_id;
end;
$$;

revoke all on function public.claim_push_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_push_outbox(integer) to service_role;
