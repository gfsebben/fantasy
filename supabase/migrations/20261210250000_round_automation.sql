-- Golaço FG · rotinas automáticas da rodada (CLAUDE.md, seção 3: "Rotinas (pg_cron)").
--
-- Um "tick" por minuto (agendado em supabase/setup/cron.sql) faz:
--   1. fecha no banco os mercados cujo horário passou (horário do servidor);
--   2. descobre o que a Edge Function score-round precisa rodar (private.due_scoring_jobs) e chama:
--      - live: há jogo ao vivo ou começando (temporada com dados da Sportmonks);
--      - replay_tick: temporada de testes que reproduz jogos já gravados, em ritmo acelerado;
--      - consolidate: rodada com todos os jogos encerrados e já no horário de consolidação
--        (rounds.consolidate_at_override, ou fim do último jogo + seasons.consolidation_delay: 8 h em 2027).
-- A consolidação grava pontuação final, ranking, preços e patrimônio, e abre o mercado da rodada
-- seguinte (public.open_round_market).

-- Fonte dos jogos da temporada: 'sportmonks' (real) ou 'replay' (testes com jogos de 2026 gravados).
alter table public.seasons
  add column data_source text not null default 'sportmonks' check (data_source in ('sportmonks', 'replay')),
  -- Só para replay: { "matchMinutes": 15 } = quanto tempo real dura cada jogo reproduzido.
  add column replay_config jsonb;

-- Janela de consolidação: 8 horas depois do fim do último jogo da rodada (decisão do Gabriel, 10/12/2026).
update public.seasons set consolidation_delay = interval '8 hours' where year = 2027;

-- Ajustes por rodada feitos pelo admin (o calendário muda): nulos = usar o padrão da temporada.
alter table public.rounds
  -- Fechamento do mercado fixado à mão (em vez de N minutos antes do 1º jogo).
  add column market_closes_at_override timestamptz,
  -- Horário de consolidação fixado à mão (em vez de fim do último jogo + seasons.consolidation_delay).
  add column consolidate_at_override timestamptz;

-- Fecha os mercados vencidos. Também roda no tick, mas a trava das escalações já usa o horário.
create or replace function private.close_due_markets()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.rounds
  set status = 'market_closed'
  where status = 'market_open' and market_closes_at is not null and market_closes_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Abre o mercado de uma rodada: fecha N minutos antes do primeiro jogo (seasons.market_close_minutes_before).
-- Copia a escalação anterior para quem não salvou (private.carry_over_lineups, se existir).
create or replace function public.open_round_market(p_round_id bigint)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_minutes integer;
  v_first_kickoff timestamptz;
  v_closes timestamptz;
begin
  select s.market_close_minutes_before into v_minutes
  from public.rounds r join public.seasons s on s.id = r.season_id
  where r.id = p_round_id;
  if v_minutes is null then
    raise exception 'Temporada sem market_close_minutes_before definido.' using errcode = 'P0001';
  end if;

  select min(m.kickoff_at) into v_first_kickoff
  from public.matches m
  where m.round_id = p_round_id and m.status = 'scheduled';
  if v_first_kickoff is null then
    raise exception 'Rodada % sem jogo agendado: mercado não abre.', p_round_id using errcode = 'P0001';
  end if;

  select coalesce(r.market_closes_at_override, v_first_kickoff - make_interval(mins => v_minutes)) into v_closes
  from public.rounds r where r.id = p_round_id;
  if v_closes <= now() then
    raise exception 'O mercado da rodada % fecharia no passado (%).', p_round_id, v_closes using errcode = 'P0001';
  end if;

  update public.rounds
  set status = 'market_open', market_opens_at = now(), market_closes_at = v_closes
  where id = p_round_id;

  if to_regprocedure('private.carry_over_lineups(bigint)') is not null then
    execute 'select private.carry_over_lineups($1)' using p_round_id;
  end if;
  return v_closes;
end;
$$;
revoke all on function public.open_round_market(bigint) from public, anon, authenticated;
grant execute on function public.open_round_market(bigint) to service_role;

-- Quando a rodada consolida: o horário fixado pelo admin ou fim do último jogo + janela da temporada.
-- Fim do jogo = primeiro apito final visto (finished_at); sem ele, início + 2 h. Nulo = ainda não dá para saber.
create or replace function private.round_consolidate_at(p_round_id bigint)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    r.consolidate_at_override,
    (
      select max(coalesce(m.finished_at, m.kickoff_at + interval '2 hours'))
      from public.matches m
      where m.round_id = r.id and m.status not in ('postponed', 'cancelled')
    ) + s.consolidation_delay
  )
  from public.rounds r join public.seasons s on s.id = r.season_id
  where r.id = p_round_id;
$$;

-- O que a Edge Function score-round precisa rodar agora. Só a temporada corrente.
create or replace function private.due_scoring_jobs()
returns table (job text, round_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with season as (
    select id, data_source, consolidation_delay from public.seasons where is_current
  )
  -- Ao vivo (Sportmonks): jogo em andamento ou começando nos próximos 5 minutos.
  select 'live', null::bigint
  from season s
  where s.data_source = 'sportmonks'
    and exists (
      select 1 from public.matches m
      where m.season_id = s.id
        and (m.status = 'live' or (m.status = 'scheduled' and m.kickoff_at between now() - interval '3 hours' and now() + interval '5 minutes'))
    )
  union all
  -- Replay: algum jogo já "começou" e ainda não terminou.
  select 'replay_tick', null::bigint
  from season s
  where s.data_source = 'replay'
    and exists (
      select 1 from public.matches m
      where m.season_id = s.id and m.status in ('scheduled', 'live') and m.kickoff_at <= now()
    )
  union all
  -- Consolidação: mercado fechado, todo jogo encerrado (ou adiado/cancelado) e a janela já passou.
  select 'consolidate', r.id
  from season s
  join public.rounds r on r.season_id = s.id
  where r.status = 'market_closed'
    and exists (select 1 from public.matches m where m.round_id = r.id)
    and not exists (
      select 1 from public.matches m
      where m.round_id = r.id and m.status in ('scheduled', 'live')
    )
    and exists (select 1 from public.matches m where m.round_id = r.id and m.stats_status = 'partial')
    and private.round_consolidate_at(r.id) <= now();
$$;

-- O tick: chamado pelo pg_cron. Lê a URL do projeto e a service role do Vault (supabase/setup/cron.sql).
create or replace function private.scoring_tick()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
  v_job record;
  v_calls integer := 0;
begin
  perform private.close_due_markets();

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_url is null or v_key is null then
    raise warning 'scoring_tick: segredos project_url/service_role_key ausentes no Vault';
    return 0;
  end if;

  for v_job in select * from private.due_scoring_jobs() loop
    perform net.http_post(
      url := v_url || '/functions/v1/score-round',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
      body := jsonb_build_object('job', v_job.job, 'round_id', v_job.round_id),
      timeout_milliseconds := 120000
    );
    v_calls := v_calls + 1;
  end loop;
  return v_calls;
end;
$$;

revoke all on function private.close_due_markets(), private.due_scoring_jobs(), private.scoring_tick(), private.round_consolidate_at(bigint) from public, anon, authenticated;
