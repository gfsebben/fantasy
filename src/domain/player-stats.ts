// Consulta de jogadores (aba Jogadores, pedido do Gabriel, 14/12/2026): ordenação e resumo de scouts.

import type { Position } from './formations';
import { scoreScouts, type ScoreBreakdownItem, type ScoringRule, type ScoutCode, type ScoutCounts } from './game/scouts';

export type PlayerStatRow = {
  player_id: number;
  position: Position;
  price: number;
  variation: number;
  games: number;
  points: number;
  average: number | null;
  last_points: number | null;
  scouts: ScoutCounts;
};

export type StatSort = 'average' | 'points' | 'games' | 'price' | 'variation' | 'last' | ScoutCode;

export const BASE_SORTS: { key: StatSort; label: string }[] = [
  { key: 'average', label: 'Maior média' },
  { key: 'points', label: 'Mais pontos' },
  { key: 'last', label: 'Última rodada' },
  { key: 'games', label: 'Mais jogos' },
  { key: 'price', label: 'Maior preço' },
  { key: 'variation', label: 'Mais valorizados' },
];

/** Valor usado para ordenar; jogador sem dado vai para o fim. */
export function sortValue(row: PlayerStatRow, sort: StatSort): number {
  switch (sort) {
    case 'average':
      return row.average ?? -Infinity;
    case 'points':
      return row.points;
    case 'games':
      return row.games;
    case 'price':
      return row.price;
    case 'variation':
      return row.variation;
    case 'last':
      return row.last_points ?? -Infinity;
    default:
      return row.scouts[sort] ?? 0;
  }
}

export function sortPlayers<T extends PlayerStatRow>(rows: readonly T[], sort: StatSort): T[] {
  return [...rows].sort((a, b) => sortValue(b, sort) - sortValue(a, sort) || b.price - a.price);
}

/**
 * Scouts da temporada que pontuaram para a posição, dos que mais deram pontos (positivos ou negativos)
 * para os que menos deram. Técnico não tem scouts.
 */
export function topScouts(scouts: ScoutCounts, position: Position, rules: readonly ScoringRule[], limit = 4): ScoreBreakdownItem[] {
  if (position === 'TEC') return [];
  return scoreScouts(scouts, position, rules)
    .breakdown.sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
    .slice(0, limit);
}
