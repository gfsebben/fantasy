// Formatos que o app lê do banco (Supabase). Espelham as migrações em supabase/migrations.

import type { Availability, AvailabilitySource } from '@/domain/availability';
import type { Formation, Position } from '@/domain/formations';

export type RoundStatus = 'scheduled' | 'market_open' | 'market_closed' | 'consolidated';

/** Retorno de public.get_game_state(). */
export type GameState = {
  server_now: string;
  season: { id: number; year: number; name: string; initial_balance: number } | null;
  round: {
    id: number;
    number: number;
    status: RoundStatus;
    market_opens_at: string | null;
    market_closes_at: string | null;
    market_open: boolean;
  } | null;
  profile: { display_name: string; favorite_club_id: number | null } | null;
  team: { id: number; name: string; balance: number } | null;
  /** Ausente em bancos sem a migração 20261213100000_official_images. */
  settings?: { show_official_images: boolean };
};

export type Club = {
  id: number;
  code: string;
  name: string;
  short_name: string;
  primary_color: string | null;
  secondary_color: string | null;
  logo_url?: string | null;
};

/** Linha da visão public.market_players. */
export type MarketPlayer = {
  round_id: number;
  player_id: number;
  display_name: string;
  name: string;
  position: Position;
  club_id: number | null;
  club_code: string | null;
  club_short_name: string | null;
  club_primary_color: string | null;
  club_secondary_color: string | null;
  price: number;
  variation: number;
  games: number;
  average: number | null;
  /** Provável, reserva, machucado ou suspenso; nulo = sem informação. */
  availability: Availability | null;
  availability_source: AvailabilitySource | null;
  availability_reason: string | null;
  availability_return: string | null;
  /** Foto e escudo da Sportmonks; nulos = sigla + cor. */
  player_photo_url?: string | null;
  club_logo_url?: string | null;
};

export type SavedLineup = {
  id: number;
  round_id: number;
  formation: Formation;
  captain_player_id: number | null;
  luxury_reserve_player_id: number | null;
  /** Copiada da rodada anterior pelo servidor e ainda não salva pelo usuário. */
  carried_over?: boolean;
  lineup_players: { player_id: number; slot: 'starter' | 'bench' }[];
};
