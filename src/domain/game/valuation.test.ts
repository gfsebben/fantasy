import { describe, expect, it } from 'vitest';

import { initialPrice, nextPrice, type InitialPriceConfig, type ValuationConfig } from './valuation';

const config: ValuationConfig = { sensitivity: 0.5, recentWindow: 3, maxRise: 3, maxFall: 2, minPrice: 1 };

describe('nextPrice', () => {
  it('sobe proporcional à diferença para a média recente', () => {
    expect(nextPrice({ price: 10, played: true, points: 6, previousPoints: [2, 4, 3], baseline: 0 }, config))
      .toEqual({ price: 11.5, variation: 1.5, capped: false });
  });

  it('cai quando pontua abaixo da média', () => {
    expect(nextPrice({ price: 10, played: true, points: 1, previousPoints: [3], baseline: 0 }, config))
      .toEqual({ price: 9, variation: -1, capped: false });
  });

  it('usa só as últimas N rodadas jogadas', () => {
    // média das 3 últimas = 2, não 10
    expect(nextPrice({ price: 10, played: true, points: 2, previousPoints: [50, 2, 2, 2], baseline: 0 }, config).variation).toBe(0);
  });

  it('sem histórico usa a referência (média de 2026)', () => {
    expect(nextPrice({ price: 10, played: true, points: 5, previousPoints: [], baseline: 3 }, config).variation).toBe(1);
  });

  it('respeita os limites de alta e de queda', () => {
    expect(nextPrice({ price: 10, played: true, points: 30, previousPoints: [2], baseline: 0 }, config))
      .toEqual({ price: 13, variation: 3, capped: true });
    expect(nextPrice({ price: 10, played: true, points: -10, previousPoints: [5], baseline: 0 }, config))
      .toEqual({ price: 8, variation: -2, capped: true });
  });

  it('nunca fica abaixo do preço mínimo', () => {
    expect(nextPrice({ price: 1.5, played: true, points: -5, previousPoints: [5], baseline: 0 }, config))
      .toEqual({ price: 1, variation: -0.5, capped: true });
  });

  it('jogador sem jogo na rodada mantém o preço', () => {
    expect(nextPrice({ price: 10, played: false, points: 0, previousPoints: [8], baseline: 0 }, config))
      .toEqual({ price: 10, variation: 0, capped: false });
  });

  it('preço sempre com 2 casas', () => {
    const { price } = nextPrice({ price: 7.77, played: true, points: 1.13, previousPoints: [0.3], baseline: 0 }, { ...config, sensitivity: 0.37 });
    expect(Math.round(price * 100) / 100).toBe(price);
  });
});

describe('initialPrice', () => {
  const init: InitialPriceConfig = { base: 2, perPoint: 1.5, min: 1, max: 25, minGames: 5, defaultPrice: 3 };

  it('vem da média de 2026', () => {
    expect(initialPrice(4, 20, init)).toBe(8);
  });

  it('limitado ao mínimo e ao máximo', () => {
    expect(initialPrice(-3, 20, init)).toBe(1);
    expect(initialPrice(40, 20, init)).toBe(25);
  });

  it('poucos jogos ou sem histórico: preço padrão', () => {
    expect(initialPrice(9, 4, init)).toBe(3);
    expect(initialPrice(null, 0, init)).toBe(3);
  });
});
