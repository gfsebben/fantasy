import { describe, expect, it } from 'vitest';

import { monthChip, monthLabel, periodNote, periodRowSub, type PeriodRow, withLivePoints } from './ranking-periods';

const base: PeriodRow = { points: 80, rounds_scored: 2, live_points: null, from_round_number: 1, round_number: null, round_live: false };

describe('ranking da liga por período', () => {
  it('nomeia os meses em português', () => {
    expect(monthLabel('2027-02-01')).toBe('fevereiro');
    expect(monthLabel('2027-03-01', true)).toBe('março de 2027');
    expect(monthChip('2027-01-01')).toBe('Jan');
  });

  it('mostra a parcial ao vivo ao lado do total', () => {
    expect(periodRowSub({ ...base, round_live: true, live_points: 12.3 }, 'season')).toBe('parcial +12,30');
    expect(periodRowSub({ ...base, round_live: true, live_points: -1.5 }, 'first_half')).toBe('parcial −1,50');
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

describe('withLivePoints', () => {
  const row = (team: number, points: number | null, live: number | null, rank: number) => ({
    team: String(team),
    points,
    rounds_scored: 1,
    live_points: live,
    from_round_number: 1,
    round_number: null,
    round_live: live !== null,
    rank,
  });

  it('soma a parcial e reordena durante a rodada', () => {
    const out = withLivePoints([row(1, 50, 2, 1), row(2, 40, 20, 2), row(3, 0, null, 3)], 'season');
    expect(out.map((r) => [r.team, r.shown_points, r.rank])).toEqual([
      ['2', 60, 1],
      ['1', 52, 2],
      ['3', 0, 3],
    ]);
  });

  it('empate divide a posição', () => {
    const out = withLivePoints([row(1, 10, 5, 1), row(2, 15, 0, 2)], 'season');
    expect(out.map((r) => r.rank)).toEqual([1, 1]);
  });

  it('sem rodada ao vivo ou na Última rodada, nada muda', () => {
    const rows = [row(1, 50, null, 1), row(2, 40, null, 2)];
    expect(withLivePoints(rows, 'season').map((r) => r.shown_points)).toEqual([50, 40]);
    const roundRows = [row(1, 7, 7, 1)];
    expect(withLivePoints(roundRows, 'round')[0]!.shown_points).toBe(7);
  });
});
