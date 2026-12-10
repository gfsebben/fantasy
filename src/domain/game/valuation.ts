// Valorização dos jogadores (CLAUDE.md, seção 7). Fórmula própria e configurável.
//
// variação = sensibilidade × (pontos na rodada − média recente do jogador),
// limitada a [−quedaMáxima, +altaMáxima] e respeitando o preço mínimo.
// Jogador sem jogo na rodada (não entrou, ou jogo adiado) mantém o preço.

import { fromCents, mean, toCents } from './points';

export interface ValuationConfig {
  /** Moedas de variação por ponto acima/abaixo da média recente. */
  sensitivity: number;
  /** Quantas rodadas jogadas entram na média recente. */
  recentWindow: number;
  /** Alta máxima por rodada (em moedas). */
  maxRise: number;
  /** Queda máxima por rodada (em moedas, valor positivo). */
  maxFall: number;
  minPrice: number;
}

export interface InitialPriceConfig {
  /** preço = base + porPonto × média de 2026, limitado a [min, max]. */
  base: number;
  perPoint: number;
  min: number;
  max: number;
  /** Com menos jogos que isso em 2026, o jogador recebe o preço padrão. */
  minGames: number;
  defaultPrice: number;
}

export interface PriceUpdateInput {
  price: number;
  /** Só rodada em que ele entrou em campo e a pontuação é final. */
  played: boolean;
  points: number;
  /** Pontos das rodadas anteriores em que jogou, da mais antiga para a mais recente. */
  previousPoints: readonly number[];
  /** Referência quando ainda não há histórico na temporada (ex.: média de 2026). */
  baseline: number;
}

export interface PriceUpdate {
  price: number;
  variation: number;
  /** A variação bateu no limite de alta ou de queda. */
  capped: boolean;
}

export function nextPrice(input: PriceUpdateInput, config: ValuationConfig): PriceUpdate {
  if (!input.played) return { price: input.price, variation: 0, capped: false };

  const recent = input.previousPoints.slice(-config.recentWindow);
  const reference = mean(recent) ?? input.baseline;
  const raw = config.sensitivity * (input.points - reference);
  const bounded = Math.min(config.maxRise, Math.max(-config.maxFall, raw));
  const capped = bounded !== raw;

  const priceCents = Math.max(toCents(config.minPrice), toCents(input.price) + toCents(bounded));
  const price = fromCents(priceCents);
  return { price, variation: fromCents(priceCents - toCents(input.price)), capped };
}

export function initialPrice(average: number | null, games: number, config: InitialPriceConfig): number {
  if (average === null || games < config.minGames) return config.defaultPrice;
  const raw = config.base + config.perPoint * average;
  return fromCents(toCents(Math.min(config.max, Math.max(config.min, raw))));
}
