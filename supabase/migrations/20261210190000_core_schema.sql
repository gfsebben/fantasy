-- Golaço FG · esquema núcleo (CLAUDE.md, seção 8)
-- Nomes em inglês; textos visíveis ao usuário em pt-BR.

create extension if not exists pgcrypto with schema extensions;

-- Funções auxiliares que não devem ficar expostas pela API.
create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.position_code as enum ('GOL', 'LAT', 'ZAG', 'MEI', 'ATA', 'TEC');
create type public.round_status as enum ('scheduled', 'market_open', 'market_closed', 'consolidated');
create type public.match_status as enum ('scheduled', 'live', 'finished', 'postponed', 'cancelled');
create type public.score_status as enum ('partial', 'final');
create type public.lineup_slot as enum ('starter', 'bench');
create type public.position_source as enum ('sportmonks', 'admin');
create type public.league_role as enum ('owner', 'member');

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Dados esportivos (escritos só pelo servidor)
-- ---------------------------------------------------------------------------
create table public.seasons (
  id bigint generated always as identity primary key,
  year smallint not null unique,
  name text not null,
  sportmonks_season_id bigint unique,
  is_current boolean not null default false,
  -- Seção 7: saldo inicial de moeda virtual.
  initial_balance numeric(8, 2) not null default 100,
  -- Seção 12: decisão pendente. Nulo até o Gabriel definir.
  market_close_minutes_before integer check (market_close_minutes_before >= 0),
  -- Seção 3: janela de consolidação "configurável, padrão de algumas horas". Nulo até definir.
  consolidation_delay interval,
  created_at timestamptz not null default now()
);
create unique index seasons_single_current on public.seasons (is_current) where is_current;

create table public.rounds (
  id bigint generated always as identity primary key,
  season_id bigint not null references public.seasons (id),
  number smallint not null check (number between 1 and 38),
  sportmonks_round_id bigint unique,
  status public.round_status not null default 'scheduled',
  market_opens_at timestamptz,
  market_closes_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (season_id, number),
  check (market_opens_at is null or market_closes_at is null or market_opens_at < market_closes_at)
);
create trigger rounds_updated_at before update on public.rounds
  for each row execute function private.set_updated_at();

create table public.clubs (
  id bigint generated always as identity primary key,
  sportmonks_team_id bigint unique,
  name text not null,
  short_name text not null,
  -- Sigla de 3 letras usada nos distintivos (sem escudos oficiais).
  code text not null unique check (code ~ '^[A-Z]{3}$'),
  primary_color text check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  secondary_color text check (secondary_color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger clubs_updated_at before update on public.clubs
  for each row execute function private.set_updated_at();

-- Jogadores e técnicos. Técnico = position 'TEC', vem de outro endpoint da Sportmonks (coaches).
create table public.players (
  id bigint generated always as identity primary key,
  sportmonks_player_id bigint unique,
  sportmonks_coach_id bigint unique,
  club_id bigint references public.clubs (id),
  name text not null,
  display_name text not null,
  -- Seção 4: nula quando a Sportmonks não traz detailed_position; um admin define.
  position public.position_code,
  position_source public.position_source not null default 'sportmonks',
  sportmonks_position_id bigint,
  sportmonks_detailed_position_id bigint,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (sportmonks_player_id is not null or sportmonks_coach_id is not null or position_source = 'admin')
);
create index players_club_idx on public.players (club_id);
create trigger players_updated_at before update on public.players
  for each row execute function private.set_updated_at();

create table public.matches (
  id bigint generated always as identity primary key,
  season_id bigint not null references public.seasons (id),
  round_id bigint references public.rounds (id),
  sportmonks_fixture_id bigint unique,
  home_club_id bigint not null references public.clubs (id),
  away_club_id bigint not null references public.clubs (id),
  kickoff_at timestamptz,
  status public.match_status not null default 'scheduled',
  home_score smallint check (home_score >= 0),
  away_score smallint check (away_score >= 0),
  -- Parcial durante e logo após o jogo; final depois da consolidação (seção 3).
  stats_status public.score_status not null default 'partial',
  finished_at timestamptz,
  consolidated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (home_club_id <> away_club_id)
);
create index matches_round_idx on public.matches (round_id);
create index matches_kickoff_idx on public.matches (kickoff_at);
create trigger matches_updated_at before update on public.matches
  for each row execute function private.set_updated_at();

-- Payload bruto de cada consulta, para auditoria e reprocessamento.
-- O hash garante que o mesmo payload não é gravado duas vezes.
create table public.raw_payloads (
  id bigint generated always as identity primary key,
  source text not null default 'sportmonks',
  entity text not null,          -- ex.: 'fixture', 'squad', 'livescores_inplay'
  external_id bigint,            -- ex.: fixture id da Sportmonks
  match_id bigint references public.matches (id),
  payload jsonb not null,
  payload_sha256 text not null,
  fetched_at timestamptz not null default now(),
  unique (source, entity, external_id, payload_sha256)
);
create index raw_payloads_match_idx on public.raw_payloads (match_id);

-- Scouts por jogador e jogo. Chave (match_id, player_id) torna o importador idempotente (upsert).
create table public.match_player_stats (
  match_id bigint not null references public.matches (id) on delete cascade,
  player_id bigint not null references public.players (id),
  club_id bigint not null references public.clubs (id),
  started boolean not null default false,
  minutes_played smallint not null default 0 check (minutes_played >= 0),
  -- Estatísticas brutas da Sportmonks: { "<type_id>": valor }.
  raw_stats jsonb not null default '{}'::jsonb,
  -- Scouts já convertidos: { "G": 1, "DS": 3, ... }.
  scouts jsonb not null default '{}'::jsonb,
  status public.score_status not null default 'partial',
  updated_at timestamptz not null default now(),
  primary key (match_id, player_id)
);
create index match_player_stats_player_idx on public.match_player_stats (player_id);
create trigger match_player_stats_updated_at before update on public.match_player_stats
  for each row execute function private.set_updated_at();

-- Tabela de pontuação versionada por temporada (seção 6). Nunca fixar valores no código.
create table public.scoring_rules (
  id bigint generated always as identity primary key,
  season_id bigint not null references public.seasons (id),
  code text not null check (code ~ '^[A-Z]{1,3}$'),
  name text not null,
  points numeric(5, 2) not null,
  -- Posições às quais o scout se aplica.
  applies_to public.position_code[] not null,
  enabled boolean not null default true,
  sort_order smallint not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (season_id, code)
);
create trigger scoring_rules_updated_at before update on public.scoring_rules
  for each row execute function private.set_updated_at();

create table public.player_round_scores (
  player_id bigint not null references public.players (id),
  round_id bigint not null references public.rounds (id),
  match_id bigint references public.matches (id),
  points numeric(6, 2) not null default 0,
  played boolean not null default false,
  status public.score_status not null default 'partial',
  computed_at timestamptz not null default now(),
  primary key (player_id, round_id)
);
create index player_round_scores_round_idx on public.player_round_scores (round_id);

-- Preço do jogador em cada rodada (o preço vale durante o mercado daquela rodada).
create table public.player_prices (
  player_id bigint not null references public.players (id),
  round_id bigint not null references public.rounds (id),
  price numeric(6, 2) not null check (price > 0),
  variation numeric(6, 2) not null default 0,
  computed_at timestamptz not null default now(),
  primary key (player_id, round_id)
);
create index player_prices_round_idx on public.player_prices (round_id);

-- ---------------------------------------------------------------------------
-- Usuários, times e escalações
-- ---------------------------------------------------------------------------
-- LGPD: só o necessário. O e-mail fica em auth.users, não é copiado aqui.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  favorite_club_id bigint references public.clubs (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

create table public.teams (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  season_id bigint not null references public.seasons (id),
  name text not null check (char_length(name) between 3 and 30),
  -- Preenchido pelo servidor (seasons.initial_balance); o app não escreve.
  balance numeric(8, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, season_id)
);
create trigger teams_updated_at before update on public.teams
  for each row execute function private.set_updated_at();

create table public.lineups (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams (id) on delete cascade,
  round_id bigint not null references public.rounds (id),
  formation text not null check (formation in ('3-4-3', '3-5-2', '4-3-3', '4-4-2', '4-5-1', '5-3-2', '5-4-1')),
  captain_player_id bigint references public.players (id),
  luxury_reserve_player_id bigint references public.players (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, round_id)
);
create index lineups_round_idx on public.lineups (round_id);
create trigger lineups_updated_at before update on public.lineups
  for each row execute function private.set_updated_at();

-- Titulares (11 + técnico) e banco (1 por posição).
create table public.lineup_players (
  lineup_id bigint not null references public.lineups (id) on delete cascade,
  player_id bigint not null references public.players (id),
  slot public.lineup_slot not null,
  position public.position_code not null,
  -- Preço pago, carimbado pelo servidor a partir de player_prices.
  purchase_price numeric(6, 2) not null default 0,
  primary key (lineup_id, player_id),
  check (not (slot = 'bench' and position = 'TEC'))
);
create unique index lineup_players_one_bench_per_position
  on public.lineup_players (lineup_id, position) where slot = 'bench';

create table public.team_round_scores (
  team_id bigint not null references public.teams (id) on delete cascade,
  round_id bigint not null references public.rounds (id),
  points numeric(7, 2) not null default 0,
  status public.score_status not null default 'partial',
  computed_at timestamptz not null default now(),
  primary key (team_id, round_id)
);
create index team_round_scores_round_points_idx on public.team_round_scores (round_id, points desc);

-- ---------------------------------------------------------------------------
-- Ligas
-- ---------------------------------------------------------------------------
create table public.leagues (
  id bigint generated always as identity primary key,
  season_id bigint not null references public.seasons (id),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 3 and 40),
  -- Seção 9 (futuro): ligas pagas. Nulo = grátis. Bloqueado por constraint até o parecer jurídico.
  entry_fee numeric(10, 2) constraint leagues_paid_leagues_disabled check (entry_fee is null),
  payout_rules jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger leagues_updated_at before update on public.leagues
  for each row execute function private.set_updated_at();

create table public.league_members (
  league_id bigint not null references public.leagues (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.league_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);
create index league_members_user_idx on public.league_members (user_id);

create table public.league_invites (
  id bigint generated always as identity primary key,
  league_id bigint not null references public.leagues (id) on delete cascade,
  code text not null unique default encode(extensions.gen_random_bytes(6), 'hex'),
  created_by uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz,
  max_uses integer check (max_uses > 0),
  uses integer not null default 0,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index league_invites_league_idx on public.league_invites (league_id);

-- Seção 9 (futuro): não usada no MVP. Sem políticas de RLS = ninguém pelo app lê ou escreve.
create table public.league_payments (
  id bigint generated always as identity primary key,
  league_id bigint not null references public.leagues (id),
  user_id uuid not null references public.profiles (id),
  amount numeric(10, 2) not null,
  provider text,
  provider_reference text,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Push
-- ---------------------------------------------------------------------------
create table public.push_tokens (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('ios', 'android', 'web')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);
