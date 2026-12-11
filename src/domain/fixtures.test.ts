import { describe, expect, it } from 'vitest';

import { fixtureLabel, fixturesByClub, opponentShort, type RoundMatch } from './fixtures';

const match = (id: number, home: [number, string], away: [number, string], kickoff: string | null, extra: Partial<RoundMatch> = {}): RoundMatch => ({
  id,
  status: 'scheduled',
  kickoff_at: kickoff,
  home_club_id: home[0],
  away_club_id: away[0],
  home_score: null,
  away_score: null,
  home: { code: home[1], short_name: null },
  away: { code: away[1], short_name: null },
  ...extra,
});

describe('próximo jogo por clube', () => {
  const ms = [
    match(1, [1, 'PAL'], [2, 'FLA'], '2026-12-12T22:00:00Z'),
    match(2, [3, 'CAP'], [4, 'CFC'], '2026-12-12T22:15:00Z', { status: 'postponed' }),
  ];
  const byClub = fixturesByClub(ms);

  it('mostra mandante x visitante e o horário de Brasília', () => {
    expect(fixtureLabel(byClub.get(1))).toBe('PAL x FLA · sáb, 12/12 às 19h00');
    expect(fixtureLabel(byClub.get(2))).toBe('PAL x FLA · sáb, 12/12 às 19h00');
  });

  it('jogo adiado, ao vivo e clube sem jogo', () => {
    expect(fixtureLabel(byClub.get(3))).toBe('CAP x CFC · adiado');
    const live = fixturesByClub([match(3, [1, 'PAL'], [2, 'FLA'], null, { status: 'live', home_score: 1, away_score: 0 })]);
    expect(fixtureLabel(live.get(2))).toBe('PAL 1 x 0 FLA · ao vivo');
    expect(fixtureLabel(byClub.get(99))).toBe('sem jogo na rodada');
  });

  it('versão curta para o campinho', () => {
    expect(opponentShort(byClub.get(1))).toBe('x FLA');
    expect(opponentShort(byClub.get(2))).toBe('@ PAL');
    expect(opponentShort(undefined)).toBe('sem jogo');
  });
});
