import { describe, expect, it } from 'vitest';

import { monthChip, monthLabel, periodNote, periodRowSub, type PeriodRow } from './ranking-periods';

const base: PeriodRow = { points: 80, rounds_scored: 2, live_points: null, from_round_number: 1, round_number: null, round_live: false };

describe('ranking da liga por período', () => {
  it('nomeia os meses em português', () => {
    expect(monthLabel('2027-02-01')).toBe('fevereiro');
    expect(monthLabel('2027-03-01', true)).toBe('março de 2027');
    expect(monthChip('2027-01-01')).toBe('Jan');
  });

  it('mostra a parcial ao vivo ao lado do total', () => {
    expect(periodRowSub({ ...base, round_live: true, live_points: 12.3 }, 'season')).toBe('ao vivo +12,30');
    expect(periodRowSub({ ...base, round_live: true, live_points: -1.5 }, 'first_half')).toBe('ao vivo −1,50');
  });

  it('sem jogo rolando, conta as rodadas e de quando o time entrou na liga', () => {
    expect(periodRowSub(base, 'season')).toBe('2 rodadas');
    expect(periodRowSub({ ...base, rounds_scored: 1, from_round_number: 3 }, 'season')).toBe('1 rodada · desde a 3ª');
    expect(periodRowSub({ ...base, from_round_number: 3 }, 'month')).toBe('2 rodadas');
  });

  it('última rodada: parcial ou não pontuou', () => {
    expect(periodRowSub({ ...base, round_number: 4, round_live: true }, 'round')).toBe('rodada 4 · parcial');
    expect(periodRowSub({ ...base, round_number: 4 }, 'round')).toBe('rodada 4');
    expect(periodRowSub({ ...base, points: null, round_number: 4 }, 'round')).toBe('rodada 4 · não pontuou');
    expect(periodRowSub({ ...base, round_number: null }, 'round')).toBe('sem rodada');
  });

  it('avisa quando a rodada está ao vivo', () => {
    expect(periodNote('round', true, 4)).toContain('Rodada 4 ao vivo');
    expect(periodNote('season', true, null)).toContain('parcial');
    expect(periodNote('season', false, null)).toBeNull();
  });
});
