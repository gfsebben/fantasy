// Preço e valorização dos jogadores (CLAUDE.md, seção 7). Fórmula própria, configurável.
//
// Segue o comportamento que o cartoleiro já conhece (descrito pela comunidade, sem fórmula oficial):
// - cada jogador tem um "mínimo para valorizar" (MPV), que depende sobretudo do preço
//   (≈ 0,45 ponto por moeda) e também das últimas pontuações dele;
// - variação = moedas por ponto × (pontos na rodada − MPV): pontuou acima do MPV, sobe; abaixo, cai;
// - nas primeiras rodadas o efeito é menor;
// - o preço tende ao "preço justo" = média de pontos ÷ pontos por moeda.
// Jogador que não entrou em campo (inclusive jogo adiado) mantém o preço.

import { fromCents, mean, toCents } from './points.ts';

export interface ValuationConfig {
  /** Pontos esperados por moeda de preço. Um jogador de G$ 10 precisa fazer ~10 × isto para valorizar. */
  pointsPerCoin: number;
  /** Peso (0 a 1) da média recente do jogador no MPV. 0 = MPV só pelo preço. */
  recentWeight: number;
  /** Quantas rodadas jogadas entram na média recente. */
  recentWindow: number;
  /** Moedas de variação por ponto acima/abaixo do MPV. */
  coinsPerPoint: number;
  /** Fator sobre coinsPerPoint nas primeiras rodadas (posição 0 = rodada 1). Depois, 1. */
  earlyRoundFactors: readonly number[];
  /** Limites por rodada, em moedas (null = sem limite). */
  maxRise: number | null;
  maxFall: number | null;
  minPrice: number;
}

export interface InitialPriceConfig {
  /** Mesmo pointsPerCoin da valorização: preço inicial = média de 2026 ÷ pointsPerCoin. */
  pointsPerCoin: number;
  min: number;
  max: number;
  /** Com menos jogos que isso em 2026, o jogador recebe o preço padrão. */
  minGames: number;
  defaultPrice: number;
}

/** Mínimo para valorizar: quantos pontos o jogador precisa fazer na rodada para o preço subir. */
export function minimumToGain(price: number, previousPoints: readonly number[], config: ValuationConfig): number {
  const byPrice = price * config.pointsPerCoin;
  const recent = mean(previousPoints.slice(-config.recentWindow));
  const mpv = recent === null ? byPrice : (1 - config.recentWeight) * byPrice + config.recentWeight * recent;
  return fromCents(toCents(mpv));
}

export interface PriceUpdateInput {
  price: number;
  /** Só rodada em que ele entrou em campo e a pontuação é final. */
  played: boolean;
  points: number;
  /** Pontos das rodadas anteriores em que jogou, da mais antiga para a mais recente. */
  previousPoints: readonly number[];
  /** Número da rodada (1 = primeira da temporada). */
  round: number;
}

export interface PriceUpdate {
  price: number;
  variation: number;
  minimumToGain: number;
  /** A variação bateu num limite (alta, queda ou preço mínimo). */
  capped: boolean;
}

export function nextPrice(input: PriceUpdateInput, config: ValuationConfig): PriceUpdate {
  const mpv = minimumToGain(input.price, input.previousPoints, config);
  if (!input.played) return { price: input.price, variation: 0, minimumToGain: mpv, capped: false };

  const factor = config.earlyRoundFactors[input.round - 1] ?? 1;
  const raw = factor * config.coinsPerPoint * (input.points - mpv);
  let bounded = raw;
  if (config.maxRise !== null) bounded = Math.min(config.maxRise, bounded);
  if (config.maxFall !== null) bounded = Math.max(-config.maxFall, bounded);

  const minCents = toCents(config.minPrice);
  const wanted = toCents(input.price) + toCents(bounded);
  const priceCents = Math.max(minCents, wanted);
  return {
    price: fromCents(priceCents),
    variation: fromCents(priceCents - toCents(input.price)),
    minimumToGain: mpv,
    capped: bounded !== raw || wanted < minCents,
  };
}

export function initialPrice(average: number | null, games: number, config: InitialPriceConfig): number {
  if (average === null || games < config.minGames) return config.defaultPrice;
  const raw = average / config.pointsPerCoin;
  return fromCents(toCents(Math.min(config.max, Math.max(config.min, raw))));
}
