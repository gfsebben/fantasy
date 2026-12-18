import { describe, expect, it } from 'vitest';

import { headCoaches, mapMatchStatus, matchFields, normalizeCode, pickClubCode, roundRows, seasonRow } from './transform';

describe('seasonRow e roundRows', () => {
  it('tira o ano do nome da temporada', () => {
    expect(seasonRow({ id: 26763, league_id: 648, name: '2026' })).toEqual({
      year: 2026,
      name: 'Brasileirão Série A 2026',
      sportmonks_season_id: 26763,
    });
  });

  it('rodada vem do nome, ordenada, e ignora o que não é 1..38', () => {
    expect(roundRows([{ id: 3, name: '10' }, { id: 1, name: '2' }, { id: 9, name: 'Final' }])).toEqual([
      { number: 2, sportmonks_round_id: 1 },
      { number: 10, sportmonks_round_id: 3 },
    ]);
  });
});

describe('siglas dos clubes', () => {
  it('normaliza acento e tamanho', () => {
    expect(normalizeCode('grê')).toBe('GRE');
    expect(normalizeCode(null)).toBe('');
  });

  it('usa o short_code e desvia quando colide', () => {
    const taken = new Set(['FLA']);
    expect(pickClubCode({ id: 1, name: 'Fluminense', short_code: 'FLU' }, taken)).toBe('FLU');
    expect(pickClubCode({ id: 2, name: 'Flamengo', short_code: 'FLA' }, taken)).toBe('FLM');
    expect(pickClubCode({ id: 3, name: 'São Paulo', short_code: null }, taken)).toBe('SAO');
    expect(taken).toEqual(new Set(['FLA', 'FLU', 'FLM', 'SAO']));
  });
});

describe('mapMatchStatus', () => {
  it('cobre os estados da Sportmonks', () => {
    expect(mapMatchStatus(1)).toBe('scheduled');
    expect(mapMatchStatus(22)).toBe('live');
    expect(mapMatchStatus(5)).toBe('finished');
    expect(mapMatchStatus(8)).toBe('finished');
    expect(mapMatchStatus(10)).toBe('postponed');
    expect(mapMatchStatus(12)).toBe('cancelled');
    expect(mapMatchStatus(15)).toBe('cancelled');
    expect(mapMatchStatus(999)).toBe('scheduled');
  });
});

describe('matchFields', () => {
  it('sem participants com location é erro (não grava jogo pela metade)', () => {
    expect(() => matchFields({ id: 1, season_id: 1, round_id: 1, state_id: 1, participants: [] })).toThrow();
  });

  it('kickoff em UTC a partir do texto quando não há timestamp', () => {
    const m = matchFields({
      id: 1,
      season_id: 1,
      round_id: 1,
      state_id: 1,
      starting_at: '2026-12-03 00:30:00',
      participants: [
        { id: 10, meta: { location: 'home' } },
        { id: 20, meta: { location: 'away' } },
      ],
    });
    expect(m.kickoff_at).toBe('2026-12-03T00:30:00.000Z');
  });
});

describe('headCoaches', () => {
  it('pega o técnico principal ativo mais recente e ignora auxiliares e contratos vencidos', () => {
    const coaches = headCoaches(
      [
        {
          id: 1,
          name: 'A',
          coaches: [
            { coach_id: 10, team_id: 1, position_id: 221, active: true, start: '2025-01-01', end: '2025-12-31' },
            { coach_id: 11, team_id: 1, position_id: 221, active: true, start: '2026-03-01', end: null, coach: { id: 11, display_name: 'Novo' } },
            { coach_id: 12, team_id: 1, position_id: 226, active: true, start: '2026-04-01', end: null },
          ],
        },
      ],
      '2026-06-01',
    );
    expect(coaches).toEqual([{ sportmonks_coach_id: 11, sportmonks_team_id: 1, name: 'Novo', display_name: 'Novo', photo_url: null }]);
  });
});
