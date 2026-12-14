import { describe, expect, it } from 'vitest';

import { loadSeedScoringRules } from './game/seed-rules';
import { formatScoutDetail, formatScoutLine, isDimmed, playState, scoutBreakdown, sumScouts } from './player-round';

const rules = loadSeedScoringRules(2027);

describe('estado do jogador na rodada', () => {
  it('jogo por começar ou no banco do clube: apagado', () => {
    expect(playState('scheduled', false)).toBe('waiting');
    expect(playState('live', false)).toBe('waiting');
    expect(isDimmed('waiting')).toBe(true);
  });

  it('em campo e já jogou: aceso', () => {
    expect(playState('live', true)).toBe('playing');
    expect(playState('finished', true)).toBe('played');
    expect(isDimmed('playing')).toBe(false);
    expect(isDimmed('played')).toBe(false);
  });

  it('não entrou, jogo adiado ou sem jogo: apagado', () => {
    expect(playState('finished', false)).toBe('did_not_play');
    expect(playState('postponed', true)).toBe('did_not_play');
    expect(playState('cancelled', false)).toBe('did_not_play');
    expect(playState(null, false)).toBe('did_not_play');
    expect(isDimmed('did_not_play')).toBe(true);
  });

  it('técnico acompanha o jogo do clube', () => {
    expect(playState('live', false, true)).toBe('playing');
    expect(playState('finished', false, true)).toBe('played');
    expect(playState('scheduled', false, true)).toBe('waiting');
  });
});

describe('o porquê da pontuação', () => {
  it('lista os scouts que pontuaram, na ordem da tabela', () => {
    const items = scoutBreakdown({ FT: 2, G: 1, DS: 3 }, 'ATA', rules);
    expect(formatScoutLine(items)).toBe('1 G · 2 FT · 3 DS');
    expect(items.find((i) => i.code === 'FT')!.points).toBe(6);
  });

  it('scout que não vale para a posição não aparece (PI do goleiro, DE do atacante)', () => {
    expect(formatScoutLine(scoutBreakdown({ PI: 4, DE: 3 }, 'GOL', rules))).toBe('3 DE');
    expect(formatScoutLine(scoutBreakdown({ DE: 3 }, 'ATA', rules))).toBe('');
  });

  it('técnico e jogador sem scouts não têm linha', () => {
    expect(scoutBreakdown({ G: 1 }, 'TEC', rules)).toEqual([]);
    expect(scoutBreakdown(null, 'MEI', rules)).toEqual([]);
  });

  it('detalhe com sinal e nome', () => {
    expect(formatScoutDetail({ code: 'CA', count: 1, points: -1 }, 'Cartão amarelo')).toBe('1 CA (Cartão amarelo)  −1,00');
    expect(formatScoutDetail({ code: 'G', count: 2, points: 16 })).toBe('2 G  +16,00');
  });

  it('soma scouts de vários jogos', () => {
    expect(sumScouts([{ G: 1, DS: 2 }, null, { DS: 1, FT: 1 }])).toEqual({ G: 1, DS: 3, FT: 1 });
  });
});
