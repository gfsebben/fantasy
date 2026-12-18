import { describe, expect, it } from 'vitest';

import { VALUATION_CONFIG, INITIAL_PRICE_CONFIG } from './game/season-rules';
import {
  appliesToLabel,
  formatScoutPoints,
  formatShort,
  gameRulesSections,
  intervalToHours,
  valuationSections,
} from './rules-guide';

describe('regras do jogo (textos)', () => {
  it('usa os parâmetros da temporada', () => {
    const text = gameRulesSections({ initialBalance: 125, marketCloseMinutesBefore: 30, consolidationDelayHours: 8 })
      .flatMap((s) => s.body)
      .join('\n');
    expect(text).toContain('G$ 125,00');
    expect(text).toContain('30 minutos antes do primeiro jogo');
    expect(text).toContain('8 horas depois do fim do último jogo');
    expect(text).toContain('×1,5');
    expect(text).toContain('3-4-3, 3-5-2');
  });

  it('não inventa horário quando a temporada não definiu', () => {
    const text = gameRulesSections({ initialBalance: 100, marketCloseMinutesBefore: null, consolidationDelayHours: null })
      .flatMap((s) => s.body)
      .join('\n');
    expect(text).not.toMatch(/null|NaN|undefined/);
  });

  it('lê o interval do Postgres', () => {
    expect(intervalToHours('08:00:00')).toBe(8);
    expect(intervalToHours('8 hours')).toBe(8);
    expect(intervalToHours('1 day 02:30:00')).toBe(26.5);
    expect(intervalToHours(null)).toBeNull();
  });
});

describe('valorização (textos)', () => {
  it('mostra a fórmula e um exemplo calculado com a própria configuração', () => {
    const text = valuationSections(VALUATION_CONFIG, INITIAL_PRICE_CONFIG)
      .flatMap((s) => s.body)
      .join('\n');
    expect(text).toContain('50% × preço × 0,65 + 50% × média das últimas 5 rodadas');
    expect(text).toContain('Variação = 0,3 × (pontos na rodada − mínimo para valorizar)');
    expect(text).toContain('rodadas 1 a 5');
    expect(text).toContain('0,5, 0,6, 0,7, 0,8, 0,9');
    expect(text).toContain('Não há teto');
    expect(text).toContain('entre G$ 2,00 e G$ 25,00');
    // G$ 10, média 6: mínimo = 0,5×6,5 + 0,5×6 = 6,25; 10 pts → +0,3×3,75 = +1,13; 2 pts → −1,28
    expect(text).toContain('mínimo de 6,25');
    expect(text).toContain('vai para G$ 11,13');
    expect(text).toContain('cai para G$ 8,72');
  });
});

describe('tabela de scouts', () => {
  it('descreve as posições', () => {
    expect(appliesToLabel(['GOL', 'LAT', 'ZAG', 'MEI', 'ATA'])).toBeNull();
    expect(appliesToLabel(['GOL'])).toBe('Só goleiro');
    expect(appliesToLabel(['LAT', 'ZAG', 'MEI', 'ATA'])).toBe('Não vale para goleiro');
    expect(appliesToLabel(['GOL', 'LAT', 'ZAG'])).toBe('Goleiro, lateral e zagueiro');
  });

  it('formata pontos com sinal', () => {
    expect(formatScoutPoints(8)).toBe('+8,0');
    expect(formatScoutPoints(-0.1)).toBe('−0,1');
    expect(formatScoutPoints(1.25)).toBe('+1,25');
    expect(formatShort(1.5)).toBe('1,5');
    expect(formatShort(8)).toBe('8');
  });
});
