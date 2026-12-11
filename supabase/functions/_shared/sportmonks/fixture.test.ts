import { describe, expect, it } from 'vitest';

import { matchStatusFromState, parseFixture } from './fixture';

// Recorte do formato real (Brasileirão 2026, GET /fixtures/{id}).
const payload = {
  data: {
    id: 19622040,
    round_id: 396719,
    starting_at: '2026-02-25 22:00:00',
    state: { id: 5, developer_name: 'FT' },
    round: { id: 396719, name: '4' },
    participants: [
      { id: 2696, name: 'Internacional', short_code: 'INL', meta: { location: 'away' } },
      { id: 11550, name: 'Remo', short_code: 'REM', meta: { location: 'home' } },
    ],
    scores: [
      { participant_id: 2696, description: '1ST_HALF', score: { goals: 1, participant: 'away' } },
      { participant_id: 2696, description: 'CURRENT', score: { goals: 1, participant: 'away' } },
      { participant_id: 11550, description: 'CURRENT', score: { goals: 2, participant: 'home' } },
    ],
    lineups: [
      {
        player_id: 25333, team_id: 2696, position_id: 24, type_id: 11, player_name: 'Sergio Rochet',
        detailedposition: { id: 24, name: 'Goalkeeper' },
        player: { position_id: 24, detailed_position_id: 24, display_name: 'Rochet' },
        details: [
          { type_id: 119, data: { value: 90 } },
          { type_id: 1535, data: { value: 2 } },
          { type_id: 57, data: { value: 4 } },
          { type_id: 118, data: { value: 6.79 } },
        ],
      },
      {
        player_id: 1, team_id: 11550, position_id: 25, type_id: 11, player_name: 'Lateral',
        detailedposition: { id: 155, name: 'Left Back' },
        player: { position_id: 25, detailed_position_id: 155 },
        details: [{ type_id: 119, data: { value: 90 } }, { type_id: 84, data: { value: 1 } }, { type_id: 85, data: { value: 1 } }],
      },
      {
        // Reserva: a escalação não traz detailedposition; usa o cadastro do jogador.
        player_id: 2, team_id: 11550, position_id: 25, type_id: 12, player_name: 'Zagueiro',
        player: { position_id: 25, detailed_position_id: 148 },
        details: [],
      },
    ],
  },
};

describe('parseFixture', () => {
  const fixture = parseFixture(payload);

  it('lê placar final, mandante/visitante, rodada e situação', () => {
    expect(fixture).toMatchObject({
      fixtureId: 19622040,
      roundName: '4',
      status: 'finished',
      home: { id: 11550, goals: 2 },
      away: { id: 2696, goals: 1 },
    });
  });

  it('converte lineups.details em estatísticas (ausente = 0)', () => {
    const gk = fixture.players.find((p) => p.playerId === 25333)!;
    expect(gk).toMatchObject({ started: true, lineupPosition: 'GOL', hasStats: true });
    expect(gk.stats).toMatchObject({ minutes: 90, goalsConcededOnField: 2, saves: 4, goals: 0 });
  });

  it('ignora entrada de escalação sem player_id (existe no dump de 2026)', () => {
    const withGhost = { data: { ...payload.data, lineups: [...payload.data.lineups, { player_id: null, team_id: 2696, type_id: 12, details: [] }] } };
    const parsed = parseFixture(withGhost);
    expect(parsed.players).toHaveLength(payload.data.lineups.length);
    expect(parsed.players.every((p) => Number.isInteger(p.playerId))).toBe(true);
  });

  it('segundo amarelo conta como vermelho', () => {
    expect(fixture.players.find((p) => p.playerId === 1)!.stats).toMatchObject({ yellowCards: 1, redCards: 1 });
  });

  it('posição: escalação do jogo quando houver, senão o cadastro', () => {
    expect(fixture.players.find((p) => p.playerId === 1)).toMatchObject({ lineupPosition: 'LAT', profilePosition: 'LAT' });
    expect(fixture.players.find((p) => p.playerId === 2)).toMatchObject({ lineupPosition: null, profilePosition: 'ZAG', started: false, hasStats: false });
  });
});

describe('matchStatusFromState', () => {
  it('separa finalizado, adiado e cancelado', () => {
    expect(matchStatusFromState('FT')).toBe('finished');
    expect(matchStatusFromState('POSTPONED')).toBe('postponed');
    expect(matchStatusFromState('CANCELLED')).toBe('cancelled');
    expect(matchStatusFromState('INPLAY_2ND_HALF')).toBeNull();
  });
});
