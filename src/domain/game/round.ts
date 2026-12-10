// Pontuação de jogadores e técnicos numa rodada (CLAUDE.md, seção 5).

import type { OutfieldPosition } from '../formations.ts';
import { mean, round2 } from './points.ts';
import { deriveScouts, scoreScouts, type MatchContext, type ScoringRule, type ScoutConfig, type StatLine } from './scouts.ts';

/**
 * - played: entrou em campo e pontua normalmente.
 * - did_not_play: não entrou em campo, fica com 0 e aciona o banco da posição. Vale também para
 *   jogo adiado ou cancelado e clube sem jogo na rodada: o jogo fica fora da rodada e o jogador
 *   conta como se não tivesse ido a campo (decisão do Gabriel, 10/12/2026).
 */
export type PlayerRoundStatus = 'played' | 'did_not_play';

export type MatchStatus = 'finished' | 'postponed' | 'cancelled';

export interface PlayerRoundResult {
  status: PlayerRoundStatus;
  points: number;
}

export interface PlayerMatchInput {
  position: OutfieldPosition;
  matchStatus: MatchStatus | null; // null = clube sem jogo na rodada
  stats: StatLine | null; // null = sem estatística (reserva não utilizado)
  context: MatchContext;
}

export function playerRoundResult(
  input: PlayerMatchInput,
  rules: readonly ScoringRule[],
  config: ScoutConfig,
): PlayerRoundResult {
  if (input.matchStatus !== 'finished') return { status: 'did_not_play', points: 0 };
  if (!input.stats || !((input.stats.minutes ?? 0) > 0)) return { status: 'did_not_play', points: 0 };
  const scouts = deriveScouts(input.stats, input.context, config);
  return { status: 'played', points: scoreScouts(scouts, input.position, rules).points };
}

/**
 * Técnico: média da pontuação de todos os jogadores do clube que entraram em campo na partida
 * (não só os escalados no app). Jogo adiado/cancelado ou ninguém em campo = 0 (técnico não tem reserva).
 */
export function coachRoundResult(
  matchStatus: MatchStatus | null,
  clubPlayers: readonly PlayerRoundResult[],
): PlayerRoundResult {
  if (matchStatus !== 'finished') return { status: 'did_not_play', points: 0 };
  const played = clubPlayers.filter((p) => p.status === 'played').map((p) => p.points);
  const average = mean(played);
  if (average === null) return { status: 'did_not_play', points: 0 };
  return { status: 'played', points: round2(average) };
}
