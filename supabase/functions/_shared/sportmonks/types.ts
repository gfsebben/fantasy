// Formato dos payloads da Sportmonks v3 que o importador usa.
// Conferido com os payloads reais do Brasileirão 2026 (liga 648, temporada 26763).
// Só os campos lidos aqui; o payload completo fica em raw_payloads e no dump em disco.

export interface SmRound {
  id: number;
  name: string; // número da rodada como texto: "1" ... "38"
  starting_at?: string | null;
  ending_at?: string | null;
}

export interface SmSeason {
  id: number;
  league_id: number;
  name: string; // "2026"
  is_current?: boolean;
  starting_at?: string | null;
  ending_at?: string | null;
  rounds?: SmRound[];
}

export interface SmTeamCoach {
  coach_id: number;
  team_id: number;
  position_id: number; // 221 = Coach (técnico principal)
  active: boolean;
  start?: string | null;
  end?: string | null;
  coach?: SmPerson | null;
}

export interface SmTeam {
  id: number;
  name: string;
  short_code?: string | null;
  /** Escudo no CDN da Sportmonks. */
  image_path?: string | null;
  coaches?: SmTeamCoach[];
}

export interface SmPerson {
  id: number;
  name?: string | null;
  display_name?: string | null;
  common_name?: string | null;
  position_id?: number | null;
  detailed_position_id?: number | null;
  /** Foto no CDN da Sportmonks (ou o placeholder genérico, quando não há foto). */
  image_path?: string | null;
}

/** Item de /football/squads/seasons/{season}/teams/{team}. */
export interface SmSquadEntry {
  player_id: number;
  team_id: number;
  position_id?: number | null; // posição na temporada
  jersey_number?: number | null;
  player?: SmPerson | null;
}

export interface SmParticipant {
  id: number;
  name?: string;
  short_code?: string | null;
  image_path?: string | null;
  meta?: { location?: 'home' | 'away' | null } | null;
}

export interface SmScore {
  participant_id: number;
  description: string; // "CURRENT" = placar atual/final
  score?: { goals?: number | null } | null;
}

export interface SmLineup {
  player_id: number;
  team_id: number;
  type_id?: number | null; // 11 = titular, 12 = banco
  player_name?: string | null;
  position_id?: number | null;
  player?: SmPerson | null;
  details?: { type_id: number; data?: { value?: unknown } | null }[];
}

export interface SmFixture {
  id: number;
  season_id: number;
  round_id: number | null;
  state_id: number;
  name?: string;
  starting_at?: string | null; // UTC, "2026-02-04 23:00:00"
  starting_at_timestamp?: number | null;
  participants?: SmParticipant[];
  scores?: SmScore[];
  lineups?: SmLineup[];
  periods?: { ended?: number | null }[];
}

/** Tudo que o importador precisa de uma temporada, venha da API ou do dump em disco. */
export interface SeasonBundle {
  season: SmSeason;
  teams: SmTeam[];
  squads: Record<string, SmSquadEntry[]>; // chave: team_id
  fixtures: SmFixture[];
}
