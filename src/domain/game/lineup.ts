// Escalação: validação e pontuação do time do usuário na rodada (CLAUDE.md, seção 5).

import { formationSlots, OUTFIELD_POSITIONS, type Formation, type OutfieldPosition } from '../formations.ts';
import { fromCents, toCents } from './points.ts';
import type { PlayerRoundResult } from './round.ts';

export type PlayerId = number;

export interface LineupPick {
  playerId: PlayerId;
  position: OutfieldPosition;
}

export interface Lineup {
  formation: Formation;
  starters: readonly LineupPick[];
  coachId: PlayerId;
  /** No máximo 1 reserva por posição. */
  bench: readonly LineupPick[];
  captainId: PlayerId;
  luxuryReserveId: PlayerId | null;
}

/** Regras da escalação que vêm da configuração da temporada, não do código. */
export interface LineupRules {
  /** Multiplicador do capitão. Aprovado: 1,5. */
  captainMultiplier: number;
  /**
   * Se o capitão não entrou em campo e o reserva entrou no lugar dele, o reserva herda o ×1,5?
   * Não definido no CLAUDE.md: decisão do Gabriel.
   */
  captainPassesToSubstitute: boolean;
  /**
   * Quando a reserva de luxo pode entrar:
   * - 'position_starters_played': todos os titulares da posição dela jogaram;
   * - 'all_starters_played': todos os 11 titulares jogaram.
   * O CLAUDE.md diz "se todos os titulares jogaram": decisão do Gabriel.
   */
  luxuryReserveRequires: 'position_starters_played' | 'all_starters_played';
}

export type LineupError =
  | { code: 'wrong_starter_count'; position: OutfieldPosition; expected: number; actual: number }
  | { code: 'duplicate_player'; playerId: PlayerId }
  | { code: 'duplicate_bench_position'; position: OutfieldPosition }
  | { code: 'captain_not_starter' }
  | { code: 'luxury_not_on_bench' }
  | { code: 'over_budget'; cost: number; balance: number }
  | { code: 'missing_price'; playerId: PlayerId };

/**
 * Confere a escalação contra a formação, o banco, o capitão, a reserva de luxo e o saldo.
 * O banco carimba posição e preço e faz a mesma checagem; esta função serve ao app e aos testes.
 * O saldo paga os 11 titulares, o técnico e os reservas (banco pago: decisão do Gabriel, 10/12/2026).
 */
export function validateLineup(
  lineup: Lineup,
  budget?: { balance: number; prices: ReadonlyMap<PlayerId, number> },
): LineupError[] {
  const errors: LineupError[] = [];
  const slots = formationSlots(lineup.formation);

  for (const position of OUTFIELD_POSITIONS) {
    const actual = lineup.starters.filter((p) => p.position === position).length;
    if (actual !== slots[position]) {
      errors.push({ code: 'wrong_starter_count', position, expected: slots[position], actual });
    }
  }

  const seen = new Set<PlayerId>();
  for (const id of [...lineup.starters.map((p) => p.playerId), lineup.coachId, ...lineup.bench.map((p) => p.playerId)]) {
    if (seen.has(id)) errors.push({ code: 'duplicate_player', playerId: id });
    seen.add(id);
  }

  const benchPositions = new Set<OutfieldPosition>();
  for (const pick of lineup.bench) {
    if (benchPositions.has(pick.position)) errors.push({ code: 'duplicate_bench_position', position: pick.position });
    benchPositions.add(pick.position);
  }

  if (!lineup.starters.some((p) => p.playerId === lineup.captainId)) errors.push({ code: 'captain_not_starter' });
  if (lineup.luxuryReserveId !== null && !lineup.bench.some((p) => p.playerId === lineup.luxuryReserveId)) {
    errors.push({ code: 'luxury_not_on_bench' });
  }

  if (budget) {
    let costCents = 0;
    for (const id of [...lineup.starters.map((p) => p.playerId), lineup.coachId, ...lineup.bench.map((p) => p.playerId)]) {
      const price = budget.prices.get(id);
      if (price === undefined) errors.push({ code: 'missing_price', playerId: id });
      else costCents += toCents(price);
    }
    if (costCents > toCents(budget.balance)) {
      errors.push({ code: 'over_budget', cost: fromCents(costCents), balance: budget.balance });
    }
  }

  return errors;
}

export type EntryRole = 'starter' | 'substitute' | 'luxury_reserve' | 'coach';

export interface LineupScoreEntry {
  playerId: PlayerId;
  position: OutfieldPosition | 'TEC';
  role: EntryRole;
  /** Titular que saiu para este jogador entrar. */
  replacedPlayerId?: PlayerId;
  isCaptain: boolean;
  basePoints: number;
  points: number;
}

export interface LineupScore {
  total: number;
  /** Os 12 que pontuaram (11 + técnico), já com as trocas do banco. */
  entries: LineupScoreEntry[];
}

const NO_RESULT: PlayerRoundResult = { status: 'did_not_play', points: 0 };

/**
 * Pontua a escalação de um usuário na rodada.
 *
 * 1. Banco: o reserva entra no lugar do titular da mesma posição que não entrou em campo
 *    ('did_not_play', inclusive jogo adiado ou cancelado). Reserva que também não jogou não entra.
 * 2. Reserva de luxo: se não entrou pelo passo 1 e a condição de "todos jogaram" vale,
 *    entra no lugar do titular de menor pontuação da mesma posição, desde que tenha
 *    pontuado MAIS que ele (empate não troca).
 * 3. Capitão ×multiplicador. Técnico pontua o que veio de coachRoundResult.
 */
export function scoreLineup(
  lineup: Lineup,
  results: ReadonlyMap<PlayerId, PlayerRoundResult>,
  rules: LineupRules,
): LineupScore {
  const resultOf = (id: PlayerId) => results.get(id) ?? NO_RESULT;

  type Slot = { pick: LineupPick; role: EntryRole; replaced?: PlayerId; captain: boolean };
  const slots: Slot[] = lineup.starters.map((pick) => ({
    pick,
    role: 'starter',
    captain: pick.playerId === lineup.captainId,
  }));

  const usedBench = new Set<PlayerId>();

  // 1. Banco por posição.
  for (const reserve of lineup.bench) {
    if (resultOf(reserve.playerId).status !== 'played') continue;
    const candidates = slots.filter(
      (s) => s.role === 'starter' && s.pick.position === reserve.position && resultOf(s.pick.playerId).status === 'did_not_play',
    );
    if (candidates.length === 0) continue;
    // Se a braçadeira passa ao reserva, ele cobre o capitão primeiro; senão tanto faz (todos têm 0).
    const target =
      (rules.captainPassesToSubstitute ? candidates.find((s) => s.captain) : undefined) ?? candidates[0]!;
    target.replaced = target.pick.playerId;
    target.pick = reserve;
    target.role = 'substitute';
    target.captain = target.captain && rules.captainPassesToSubstitute;
    usedBench.add(reserve.playerId);
  }

  // 2. Reserva de luxo.
  const luxury = lineup.bench.find((p) => p.playerId === lineup.luxuryReserveId);
  if (luxury && !usedBench.has(luxury.playerId) && resultOf(luxury.playerId).status === 'played') {
    const relevantStarters = lineup.starters.filter(
      (p) => rules.luxuryReserveRequires === 'all_starters_played' || p.position === luxury.position,
    );
    const allPlayed = relevantStarters.every((p) => resultOf(p.playerId).status === 'played');
    if (allPlayed) {
      let lowest: Slot | undefined;
      for (const slot of slots) {
        if (slot.role !== 'starter' || slot.pick.position !== luxury.position) continue;
        if (!lowest || resultOf(slot.pick.playerId).points < resultOf(lowest.pick.playerId).points) lowest = slot;
      }
      if (lowest && resultOf(luxury.playerId).points > resultOf(lowest.pick.playerId).points) {
        lowest.replaced = lowest.pick.playerId;
        lowest.pick = luxury;
        lowest.role = 'luxury_reserve';
        lowest.captain = lowest.captain && rules.captainPassesToSubstitute;
      }
    }
  }

  // 3. Pontos.
  const multiplierCents = toCents(rules.captainMultiplier);
  const entries: LineupScoreEntry[] = slots.map((slot) => {
    const basePoints = resultOf(slot.pick.playerId).points;
    const points = slot.captain ? fromCents(Math.round((toCents(basePoints) * multiplierCents) / 100)) : basePoints;
    const entry: LineupScoreEntry = {
      playerId: slot.pick.playerId,
      position: slot.pick.position,
      role: slot.role,
      isCaptain: slot.captain,
      basePoints,
      points,
    };
    if (slot.replaced !== undefined) entry.replacedPlayerId = slot.replaced;
    return entry;
  });

  const coachPoints = resultOf(lineup.coachId).points;
  entries.push({
    playerId: lineup.coachId,
    position: 'TEC',
    role: 'coach',
    isCaptain: false,
    basePoints: coachPoints,
    points: coachPoints,
  });

  let totalCents = 0;
  for (const entry of entries) totalCents += toCents(entry.points);
  return { total: fromCents(totalCents), entries };
}
