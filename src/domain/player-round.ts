// Como cada jogador escalado está na rodada (pedido do Gabriel, 14/12/2026):
// - quem ainda não jogou (jogo por começar ou no banco do clube) fica "apagado";
// - quem está em campo aparece como jogando; quem já jogou, normal;
// - os pontos vêm com o porquê: "1 G · 2 FT · 3 DS".
// Nada aqui muda regra de jogo: só lê o que o motor gravou.

import type { OutfieldPosition, Position } from './formations';
import { formatNumber } from './format';
import { scoreScouts, type ScoreBreakdownItem, type ScoringRule, type ScoutCounts } from './game/scouts';

export type MatchStatus = 'scheduled' | 'live' | 'finished' | 'postponed' | 'cancelled';

/**
 * - waiting: o jogo do clube não começou, ou começou e o jogador ainda não entrou;
 * - playing: em campo agora (ou já entrou e o jogo segue);
 * - played: o jogo acabou e ele jogou;
 * - did_not_play: jogo acabou sem ele, adiado, cancelado ou clube sem jogo.
 */
export type PlayState = 'waiting' | 'playing' | 'played' | 'did_not_play';

export function playState(matchStatus: MatchStatus | null | undefined, played: boolean, isCoach = false): PlayState {
  if (!matchStatus || matchStatus === 'postponed' || matchStatus === 'cancelled') return 'did_not_play';
  if (matchStatus === 'scheduled') return 'waiting';
  // Técnico "joga" junto com o clube (pontua a média de quem entrou).
  if (matchStatus === 'live') return played || isCoach ? 'playing' : 'waiting';
  return played || isCoach ? 'played' : 'did_not_play';
}

/** Quem ainda não entrou em campo (ou não vai entrar) aparece apagado. */
export function isDimmed(state: PlayState): boolean {
  return state === 'waiting' || state === 'did_not_play';
}

export const PLAY_STATE_LABEL: Record<PlayState, string> = {
  waiting: 'ainda não jogou',
  playing: 'em campo',
  played: 'jogou',
  did_not_play: 'não entrou em campo',
};

/** Scouts que pontuaram para a posição, na ordem da tabela. Técnico não tem scouts. */
export function scoutBreakdown(
  scouts: ScoutCounts | null | undefined,
  position: Position,
  rules: readonly ScoringRule[],
): ScoreBreakdownItem[] {
  if (!scouts || position === 'TEC') return [];
  return scoreScouts(scouts, position as OutfieldPosition, rules).breakdown;
}

/** "1 G · 2 FT · 3 DS"; vazio sem scouts. */
export function formatScoutLine(items: readonly ScoreBreakdownItem[]): string {
  return items.map((i) => `${i.count} ${i.code}`).join(' · ');
}

/** "2 FT  +6,00" para a folha de detalhes. */
export function formatScoutDetail(item: ScoreBreakdownItem, name?: string): string {
  const sign = item.points > 0 ? '+' : '';
  return `${item.count} ${item.code}${name ? ` (${name})` : ''}  ${sign}${formatNumber(item.points)}`;
}

/** Soma de scouts (ex.: temporada inteira) a partir das contagens por jogo. */
export function sumScouts(list: readonly (ScoutCounts | null | undefined)[]): ScoutCounts {
  const out: Record<string, number> = {};
  for (const s of list) for (const [k, v] of Object.entries(s ?? {})) out[k] = (out[k] ?? 0) + Number(v);
  return out as ScoutCounts;
}
