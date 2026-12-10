// Mapeamento Sportmonks v3 -> Golaço FG.
// Código puro (sem APIs do Deno) para rodar tanto na Edge Function quanto no Vitest.
//
// Os type_ids vêm da documentação da Sportmonks (estatísticas por jogador) e do
// script tools/sportmonks_scout_check.py, conferidos com payloads reais do Brasileirão 2026
// (tools/sportmonks_scout_check.py e dump da temporada; FT, DE e IM vêm preenchidos).

export type ScoutCode =
  | 'G' | 'A' | 'DP' | 'SG' | 'FT' | 'FD' | 'DS' | 'DE' | 'PS' | 'FF' | 'FS' | 'PI' | 'IM'
  | 'FC' | 'CA' | 'GS' | 'PC' | 'GC' | 'CV' | 'PP' | 'IN' | 'PD' | 'DR' | 'CT' | 'GP';

/** type_ids usados nos scouts (developer_name da Sportmonks -> id). */
export const SPORTMONKS_TYPE_IDS = {
  GOALS: 52,
  ASSISTS: 79,
  PENALTIES: 47, // traz o detalhamento won/scored/committed/saved/missed
  // Pênaltis por jogador (vistos em lineups.details do Brasileirão e da Superliga, dez/2026).
  PENALTIES_MISSES: 112,
  PENALTIES_SAVED: 113,
  PENALTIES_COMMITTED: 114,
  PENALTIES_WON: 115,
  HIT_WOODWORK: 64,
  SHOTS_ON_TARGET: 86,
  SHOTS_OFF_TARGET: 41,
  TACKLES: 78,
  SAVES: 57,
  PLAYER_FOULS_DRAWN: 96,
  PASSES: 80,
  ACCURATE_PASSES: 116,
  OFFSIDES: 51,
  FOULS: 56,
  YELLOWCARDS: 84,
  REDCARDS: 83,
  YELLOWRED_CARDS: 85,
  GOALKEEPER_GOALS_CONCEDED: 1535,
  OWN_GOALS: 324,
  INTERCEPTIONS: 100,
  KEY_PASSES: 117,
  SUCCESSFUL_DRIBBLES: 109,
  CLEARANCES: 101,
  BIG_CHANCES_MISSED: 581,
  MINUTES_PLAYED: 119,
} as const;

/**
 * Scouts que saem direto de uma estatística da Sportmonks (um type_id).
 * Os calculados (SG, FD, PI, GS) e os de pênalti (DP, PS, PC, PP, a partir de PENALTIES)
 * ficam para o motor de pontuação (roteiro, item 3), que conhece o contexto do jogo.
 */
export const DIRECT_SCOUT_TYPE_IDS: Partial<Record<ScoutCode, number>> = {
  G: SPORTMONKS_TYPE_IDS.GOALS,
  A: SPORTMONKS_TYPE_IDS.ASSISTS,
  FT: SPORTMONKS_TYPE_IDS.HIT_WOODWORK,
  DS: SPORTMONKS_TYPE_IDS.TACKLES,
  DE: SPORTMONKS_TYPE_IDS.SAVES,
  FF: SPORTMONKS_TYPE_IDS.SHOTS_OFF_TARGET,
  FS: SPORTMONKS_TYPE_IDS.PLAYER_FOULS_DRAWN,
  IM: SPORTMONKS_TYPE_IDS.OFFSIDES,
  FC: SPORTMONKS_TYPE_IDS.FOULS,
  CA: SPORTMONKS_TYPE_IDS.YELLOWCARDS,
  GC: SPORTMONKS_TYPE_IDS.OWN_GOALS,
  IN: SPORTMONKS_TYPE_IDS.INTERCEPTIONS,
  PD: SPORTMONKS_TYPE_IDS.KEY_PASSES,
  DR: SPORTMONKS_TYPE_IDS.SUCCESSFUL_DRIBBLES,
  CT: SPORTMONKS_TYPE_IDS.CLEARANCES,
  GP: SPORTMONKS_TYPE_IDS.BIG_CHANCES_MISSED,
};

/** Um item de lineups.details da Sportmonks. */
export interface SportmonksLineupDetail {
  type_id: number;
  data?: { value?: unknown } | null;
}

/**
 * Converte lineups.details em { type_id: valor } para gravar em match_player_stats.raw_stats.
 * Valores não numéricos (ex.: o detalhamento de PENALTIES) são guardados como vieram.
 */
export function extractRawStats(details: readonly SportmonksLineupDetail[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const detail of details) {
    const value = detail.data?.value;
    if (value === undefined || value === null) continue;
    out[String(detail.type_id)] = value;
  }
  return out;
}

/** Posição genérica da Sportmonks (position_id). Conferido em /core/types (model_type "position"). */
export const SPORTMONKS_POSITION_IDS = {
  GOALKEEPER: 24,
  DEFENDER: 25,
  MIDFIELDER: 26,
  ATTACKER: 27,
} as const;

/** detailed_position_id da Sportmonks (conferido em /core/types). */
export const SPORTMONKS_DETAILED_POSITION_IDS = {
  CENTRE_BACK: 148,
  DEFENSIVE_MIDFIELD: 149,
  ATTACKING_MIDFIELD: 150,
  CENTRE_FORWARD: 151,
  LEFT_WING: 152,
  CENTRAL_MIDFIELD: 153,
  RIGHT_BACK: 154,
  LEFT_BACK: 155,
  RIGHT_WING: 156,
  LEFT_MIDFIELD: 157,
  RIGHT_MIDFIELD: 158,
  SECONDARY_STRIKER: 163,
} as const;

/** position_id do técnico principal em team.coaches. */
export const SPORTMONKS_HEAD_COACH_POSITION_ID = 221;

const DETAILED_POSITION_NAMES: Record<number, string> = {
  148: 'Centre Back',
  154: 'Right Back',
  155: 'Left Back',
};

export type PlayerPosition = 'GOL' | 'LAT' | 'ZAG' | 'MEI' | 'ATA';

/**
 * Seção 4: usa detailed_position para separar LAT de ZAG.
 * Aceita o id (como vem no jogador) ou o nome (como vem no include detailedPosition).
 * Retorna null quando não dá para decidir; um admin define a posição depois.
 */
export function mapPosition(
  positionId: number | null | undefined,
  detailedPosition: string | number | null | undefined,
): PlayerPosition | null {
  switch (positionId) {
    case SPORTMONKS_POSITION_IDS.GOALKEEPER:
      return 'GOL';
    case SPORTMONKS_POSITION_IDS.MIDFIELDER:
      return 'MEI';
    case SPORTMONKS_POSITION_IDS.ATTACKER:
      return 'ATA';
    case SPORTMONKS_POSITION_IDS.DEFENDER: {
      const raw = typeof detailedPosition === 'number' ? DETAILED_POSITION_NAMES[detailedPosition] : detailedPosition;
      const name = (raw ?? '').toLowerCase();
      if (name.includes('centre') || name.includes('center')) return 'ZAG';
      if (name.includes('back')) return 'LAT';
      return null;
    }
    default:
      return null;
  }
}
