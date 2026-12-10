// Pontuação da rodada enquanto os jogos acontecem (parcial) e depois deles (final).
// CLAUDE.md, seção 3: a parcial pode mudar; só a final vale para ranking e valorização.
//
// O motor (round.ts, lineup.ts) só conhece "jogou" e "não jogou". Durante a rodada existe um
// terceiro estado: o jogo do clube ainda não começou ou está em andamento sem o jogador ter
// entrado. Este módulo decide como cada caso entra na conta, sem mudar nenhuma regra:
// - jogo adiado, cancelado ou clube sem jogo: não jogou (regra decidida em 10/12/2026);
// - jogo encerrado: jogou se tem minutos, senão não jogou;
// - jogo por começar ou ao vivo sem o jogador em campo: "pendente". Na parcial, titular pendente
//   fica no time (com 0) e reserva pendente não entra ainda. A reserva de luxo só é avaliada quando
//   ela e os titulares da posição dela já entraram em campo (a parcial mostra "se acabasse agora").
// Quando todos os jogos acabam, não sobra pendente e a conta é exatamente a do motor.

import type { OutfieldPosition } from '../formations.ts';
import type { Lineup, PlayerId } from './lineup.ts';
import { mean, round2 } from './points.ts';
import type { PlayerRoundResult } from './round.ts';
import { scoreScouts, type ScoringRule, type ScoutCounts } from './scouts.ts';

/** Mesmos valores do enum match_status do banco. */
export type LiveMatchStatus = 'scheduled' | 'live' | 'finished' | 'postponed' | 'cancelled';

export type LiveState = 'played' | 'did_not_play' | 'pending';

export interface LivePlayerResult {
  state: LiveState;
  points: number;
}

export interface LivePlayerInput {
  position: OutfieldPosition;
  /** null = clube sem jogo na rodada. */
  matchStatus: LiveMatchStatus | null;
  /** Minutos em campo até agora (0 ou ausente = não entrou). */
  minutes: number;
  /** Scouts já derivados (match_player_stats.scouts). */
  scouts: ScoutCounts;
}

export function livePlayerResult(input: LivePlayerInput, rules: readonly ScoringRule[]): LivePlayerResult {
  const { matchStatus } = input;
  if (matchStatus === null || matchStatus === 'postponed' || matchStatus === 'cancelled') {
    return { state: 'did_not_play', points: 0 };
  }
  if (matchStatus === 'scheduled') return { state: 'pending', points: 0 };
  if (!(input.minutes > 0)) return { state: matchStatus === 'finished' ? 'did_not_play' : 'pending', points: 0 };
  return { state: 'played', points: scoreScouts(input.scouts, input.position, rules).points };
}

/**
 * Técnico: média de quem do clube entrou em campo (seção 5). Ao vivo, a média de quem já entrou.
 * Jogo adiado/cancelado ou sem jogo = 0.
 */
export function liveCoachResult(matchStatus: LiveMatchStatus | null, clubPlayers: readonly LivePlayerResult[]): LivePlayerResult {
  if (matchStatus === null || matchStatus === 'postponed' || matchStatus === 'cancelled') {
    return { state: 'did_not_play', points: 0 };
  }
  const average = mean(clubPlayers.filter((p) => p.state === 'played').map((p) => p.points));
  if (average === null) return { state: matchStatus === 'finished' ? 'did_not_play' : 'pending', points: 0 };
  return { state: matchStatus === 'finished' ? 'played' : 'pending', points: round2(average) };
}

/**
 * Prepara a escalação e os resultados para o scoreLineup durante a rodada.
 * Devolve a escalação (sem reserva de luxo se ainda não dá para avaliar) e os resultados
 * com os pendentes resolvidos: titular pendente conta como "jogou" (fica com o que fez até agora),
 * reserva pendente conta como "não jogou" (não entra ainda).
 */
export function lineupForPartial(
  lineup: Lineup,
  live: ReadonlyMap<PlayerId, LivePlayerResult>,
): { lineup: Lineup; results: Map<PlayerId, PlayerRoundResult>; pending: boolean } {
  const stateOf = (id: PlayerId): LiveState => live.get(id)?.state ?? 'did_not_play';
  const pointsOf = (id: PlayerId): number => live.get(id)?.points ?? 0;
  const results = new Map<PlayerId, PlayerRoundResult>();
  let pending = false;

  for (const pick of lineup.starters) {
    const state = stateOf(pick.playerId);
    if (state === 'pending') pending = true;
    results.set(pick.playerId, { status: state === 'did_not_play' ? 'did_not_play' : 'played', points: pointsOf(pick.playerId) });
  }
  for (const pick of lineup.bench) {
    const state = stateOf(pick.playerId);
    if (state === 'pending') pending = true;
    results.set(pick.playerId, { status: state === 'played' ? 'played' : 'did_not_play', points: pointsOf(pick.playerId) });
  }
  const coachState = stateOf(lineup.coachId);
  if (coachState === 'pending') pending = true;
  results.set(lineup.coachId, { status: coachState === 'did_not_play' ? 'did_not_play' : 'played', points: pointsOf(lineup.coachId) });

  let luxuryReserveId = lineup.luxuryReserveId;
  const luxury = lineup.bench.find((p) => p.playerId === luxuryReserveId);
  if (luxury) {
    const samePosition = lineup.starters.filter((p) => p.position === luxury.position).map((p) => p.playerId);
    if ([luxury.playerId, ...samePosition].some((id) => stateOf(id) === 'pending')) luxuryReserveId = null;
  }

  return { lineup: { ...lineup, luxuryReserveId }, results, pending };
}
