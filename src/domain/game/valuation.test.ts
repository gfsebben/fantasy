import { describe, expect, it } from 'vitest';

import { initialPrice, minimumToGain, nextPrice, type InitialPriceConfig, type ValuationConfig } from './valuation';

const config: ValuationConfig = {
  pointsPerCoin: 0.45,
  recentWeight: 0.5,
  recentWindow: 5,
  coinsPerPoint: 0.5,
  earlyRoundFactors: [0.5, 0.75],
  maxRise: null,
  maxFall: null,
  minPrice: 1,
};
const at = (round: number, price: number, points: number, previousPoints: number[] = [], played = true) =>
  nextPrice({ price, played, points, previousPoints, round }, config);

describe('minimumToGain (mínimo para valorizar)', () => {
  it('sem histórico depende só do preço', () => {
    expect(minimumToGain(10, [], config)).toBe(4.5);
    expect(minimumToGain(20, [], config)).toBe(9);
  });

  it('com histórico mistura preço e média recente: quem vem pontuando bem precisa de mais', () => {
    expect(minimumToGain(10, [9.5], config)).toBe(7); // 0,5 × 4,5 + 0,5 × 9,5
    expect(minimumToGain(10, [-0.5], config)).toBe(2);
  });

  it('a média recente usa só as últimas N rodadas jogadas', () => {
    expect(minimumToGain(10, [100, 4.5, 4.5, 4.5, 4.5, 4.5], config)).toBe(4.5);
  });
});

describe('nextPrice', () => {
  it('pontuou acima do mínimo: sobe proporcional à diferença', () => {
    expect(at(10, 10, 6.5)).toMatchObject({ price: 11, variation: 1, minimumToGain: 4.5 });
  });

  it('pontuou abaixo do mínimo: cai', () => {
    expect(at(10, 10, 0.5)).toMatchObject({ price: 8, variation: -2 });
  });

  it('pontuou exatamente o mínimo: mantém', () => {
    expect(at(10, 10, 4.5).variation).toBe(0);
  });

  it('primeiras rodadas mexem menos no preço', () => {
    expect(at(1, 10, 6.5).variation).toBe(0.5);
    expect(at(2, 10, 6.5).variation).toBe(0.75);
    expect(at(3, 10, 6.5).variation).toBe(1);
  });

  it('não entrou em campo (inclusive jogo adiado): mantém o preço', () => {
    expect(at(10, 10, 0, [8], false)).toMatchObject({ price: 10, variation: 0, capped: false });
  });

  it('limites de alta e de queda, quando configurados', () => {
    const capped = { ...config, maxRise: 2, maxFall: 1.5 };
    expect(nextPrice({ price: 10, played: true, points: 30, previousPoints: [], round: 10 }, capped)).toMatchObject({ price: 12, capped: true });
    expect(nextPrice({ price: 10, played: true, points: -10, previousPoints: [], round: 10 }, capped)).toMatchObject({ price: 8.5, capped: true });
  });

  it('nunca fica abaixo do preço mínimo', () => {
    expect(at(10, 1.5, -8)).toMatchObject({ price: 1, variation: -0.5, capped: true });
  });

  it('quem pontua sempre a mesma coisa converge para o preço justo (média ÷ pontos por moeda)', () => {
    let price = 4;
    const history: number[] = [];
    for (let round = 1; round <= 38; round++) {
      price = at(round, price, 9, history).price;
      history.push(9);
    }
    expect(price).toBeCloseTo(9 / 0.45, 0);
  });

  it('preço sempre com 2 casas', () => {
    const { price } = at(7, 7.77, 1.13, [0.3, 2.21]);
    expect(Math.round(price * 100) / 100).toBe(price);
  });
});

describe('initialPrice', () => {
  const init: InitialPriceConfig = { pointsPerCoin: 0.45, min: 2, max: 25, minGames: 5, defaultPrice: 3 };

  it('é o preço justo pela média de 2026', () => {
    expect(initialPrice(4.5, 20, init)).toBe(10);
  });

  it('limitado ao mínimo e ao máximo', () => {
    expect(initialPrice(-3, 20, init)).toBe(2);
    expect(initialPrice(40, 20, init)).toBe(25);
  });

  it('poucos jogos ou sem histórico: preço padrão', () => {
    expect(initialPrice(9, 4, init)).toBe(3);
    expect(initialPrice(null, 0, init)).toBe(3);
  });
});
