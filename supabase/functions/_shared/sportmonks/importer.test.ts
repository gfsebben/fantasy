import { describe, expect, it } from 'vitest';

import { importSeason, storeRawPayloads } from './importer';
import { MemoryDb } from './memory-db';
import type { SeasonBundle, SmFixture, SmSquadEntry } from './types';

// Bundle pequeno no formato real da Sportmonks (campos conferidos nos payloads do Brasileirão 2026).
function squadEntry(playerId: number, teamId: number, positionId: number, detailedId: number | null, name: string): SmSquadEntry {
  return {
    player_id: playerId,
    team_id: teamId,
    position_id: positionId,
    player: { id: playerId, name, display_name: name.split(' ')[0], position_id: positionId, detailed_position_id: detailedId },
  };
}

function fixture(id: number, roundId: number, home: number, away: number, stateId: number, score?: [number, number]): SmFixture {
  return {
    id,
    season_id: 26763,
    round_id: roundId,
    state_id: stateId,
    starting_at: '2026-02-04 23:00:00',
    starting_at_timestamp: 1770246000,
    participants: [
      { id: away, meta: { location: 'away' } },
      { id: home, meta: { location: 'home' } },
    ],
    scores: score
      ? [
          { participant_id: home, description: '1ST_HALF', score: { goals: 0 } },
          { participant_id: home, description: 'CURRENT', score: { goals: score[0] } },
          { participant_id: away, description: 'CURRENT', score: { goals: score[1] } },
        ]
      : [],
  };
}

function bundle(): SeasonBundle {
  return {
    season: {
      id: 26763,
      league_id: 648,
      name: '2026',
      rounds: [
        { id: 396720, name: '1' },
        { id: 396721, name: '2' },
      ],
    },
    teams: [
      {
        id: 1024,
        name: 'Flamengo',
        short_code: 'FLA',
        coaches: [
          { coach_id: 9001, team_id: 1024, position_id: 221, active: true, start: '2026-01-01', end: '2026-12-31', coach: { id: 9001, name: 'Técnico Um', display_name: 'Técnico Um' } },
          { coach_id: 9009, team_id: 1024, position_id: 226, active: true, start: '2026-01-01', end: null },
        ],
      },
      { id: 3422, name: 'Palmeiras', short_code: 'PAL', coaches: [] },
      { id: 3427, name: 'Atlético Mineiro', short_code: 'AMN' },
    ],
    squads: {
      '1024': [
        squadEntry(1, 1024, 24, null, 'Goleiro Um'),
        squadEntry(2, 1024, 25, 148, 'Zagueiro Um'),
        squadEntry(3, 1024, 25, 155, 'Lateral Um'),
        squadEntry(4, 1024, 25, null, 'Defensor Sem Detalhe'),
      ],
      '3422': [squadEntry(5, 3422, 26, 153, 'Meia Um'), squadEntry(6, 3422, 27, 151, 'Atacante Um')],
      '3427': [],
    },
    fixtures: [
      {
        ...fixture(100, 396720, 1024, 3422, 5, [2, 1]),
        periods: [{ ended: 1770249000 }, { ended: 1770252600 }],
        lineups: [
          // Jogou e não está em elenco nenhum (saiu do clube no meio da temporada).
          { player_id: 77, team_id: 3427, player_name: 'Ex Jogador', position_id: 26, player: { id: 77, name: 'Ex Jogador', position_id: 26 } },
          { player_id: 2, team_id: 1024, player_name: 'Zagueiro Um' },
        ],
      },
      fixture(101, 396721, 3422, 3427, 1),
      fixture(102, 396721, 3427, 1024, 10),
    ],
  };
}

const OPTS = { today: '2026-06-01', syncRosters: true };

describe('importSeason', () => {
  it('grava temporada, rodadas, clubes, jogadores, técnico e jogos', async () => {
    const db = new MemoryDb();
    const summary = await importSeason(db, bundle(), OPTS);

    expect(summary).toMatchObject({ rounds: 2, clubs: 3, players: 7, coaches: 1, matches: 3, players_without_position: 1 });
    expect(db.rows('seasons')).toEqual([expect.objectContaining({ year: 2026, sportmonks_season_id: 26763 })]);
    expect(db.rows('clubs').map((c) => c.code)).toEqual(['FLA', 'PAL', 'AMN']);

    const bySm = (id: number) => db.rows('players').find((p) => p.sportmonks_player_id === id)!;
    expect(bySm(1).position).toBe('GOL');
    expect(bySm(2).position).toBe('ZAG');
    expect(bySm(3).position).toBe('LAT');
    expect(bySm(4).position).toBeNull(); // admin define
    expect(bySm(5).position).toBe('MEI');
    expect(bySm(6).position).toBe('ATA');
    expect(bySm(77)).toMatchObject({ position: 'MEI', is_active: false });

    const coach = db.rows('players').find((p) => p.sportmonks_coach_id === 9001)!;
    expect(coach).toMatchObject({ position: 'TEC', is_active: true });
    expect(db.rows('players').some((p) => p.sportmonks_coach_id === 9009)).toBe(false); // auxiliar

    const match = (id: number) => db.rows('matches').find((m) => m.sportmonks_fixture_id === id)!;
    const clubId = (sm: number) => db.rows('clubs').find((c) => c.sportmonks_team_id === sm)!.id;
    expect(match(100)).toMatchObject({
      status: 'finished',
      home_club_id: clubId(1024),
      away_club_id: clubId(3422),
      home_score: 2,
      away_score: 1,
      kickoff_at: '2026-02-04T23:00:00.000Z',
      finished_at: '2026-02-05T00:50:00.000Z',
    });
    expect(match(101)).toMatchObject({ status: 'scheduled', home_score: null, away_score: null, finished_at: null });
    expect(match(102).status).toBe('postponed');
    const round2 = db.rows('rounds').find((r) => r.number === 2)!;
    expect(match(101).round_id).toBe(round2.id);
  });

  it('é idempotente: rodar de novo não duplica nem muda nada', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(), OPTS);
    const snapshot = JSON.stringify(db.tables);
    await importSeason(db, bundle(), OPTS);
    expect(JSON.stringify(db.tables)).toBe(snapshot);
  });

  it('atualiza placar e status quando o jogo termina', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(), OPTS);
    const later = bundle();
    later.fixtures[1] = fixture(101, 396721, 3422, 3427, 5, [0, 0]);
    await importSeason(db, later, OPTS);
    const m = db.rows('matches').filter((x) => x.sportmonks_fixture_id === 101);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ status: 'finished', home_score: 0, away_score: 0 });
  });

  it('não sobrescreve posição definida pelo admin nem a sigla do clube', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(), OPTS);
    const p4 = db.rows('players').find((p) => p.sportmonks_player_id === 4)!;
    Object.assign(p4, { position: 'LAT', position_source: 'admin' });
    const fla = db.rows('clubs').find((c) => c.sportmonks_team_id === 1024)!;
    fla.code = 'FLM';
    await importSeason(db, bundle(), OPTS);
    expect(p4).toMatchObject({ position: 'LAT', position_source: 'admin' });
    expect(fla.code).toBe('FLM');
  });

  it('não mexe em rodada já consolidada nem no status das estatísticas', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(), OPTS);
    const m = db.rows('matches').find((x) => x.sportmonks_fixture_id === 100)!;
    Object.assign(m, { stats_status: 'final', consolidated_at: '2026-02-05T03:00:00Z' });
    const r = db.rows('rounds').find((x) => x.number === 1)!;
    r.status = 'consolidated';
    await importSeason(db, bundle(), OPTS);
    expect(m).toMatchObject({ stats_status: 'final', consolidated_at: '2026-02-05T03:00:00Z' });
    expect(r.status).toBe('consolidated');
  });

  it('jogador que muda de clube: segue o elenco só com syncRosters', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(), OPTS);
    const moved = bundle();
    moved.squads['1024'] = moved.squads['1024']!.filter((e) => e.player_id !== 3);
    moved.squads['3422']!.push(squadEntry(3, 3422, 25, 155, 'Lateral Um'));
    const palmeiras = db.rows('clubs').find((c) => c.sportmonks_team_id === 3422)!.id;
    const flamengo = db.rows('clubs').find((c) => c.sportmonks_team_id === 1024)!.id;

    await importSeason(db, moved, { ...OPTS, syncRosters: false });
    const p3 = () => db.rows('players').find((p) => p.sportmonks_player_id === 3)!;
    expect(p3().club_id).toBe(flamengo);

    await importSeason(db, moved, OPTS);
    expect(p3().club_id).toBe(palmeiras);
  });

  it('inativa quem saiu do elenco e o técnico substituído', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(), OPTS);
    const next = bundle();
    next.squads['3422'] = next.squads['3422']!.filter((e) => e.player_id !== 6);
    next.teams[0]!.coaches = [
      { coach_id: 9002, team_id: 1024, position_id: 221, active: true, start: '2026-05-01', end: null, coach: { id: 9002, name: 'Técnico Dois' } },
    ];
    await importSeason(db, next, OPTS);
    expect(db.rows('players').find((p) => p.sportmonks_player_id === 6)!.is_active).toBe(false);
    expect(db.rows('players').find((p) => p.sportmonks_coach_id === 9001)!.is_active).toBe(false);
    expect(db.rows('players').find((p) => p.sportmonks_coach_id === 9002)!.is_active).toBe(true);
  });

  it('usa a temporada já criada pelo seed (mesmo ano) em vez de criar outra', async () => {
    const db = new MemoryDb();
    await db.upsert('seasons', [{ year: 2026, name: 'Nome do seed', is_current: true }], 'year');
    await importSeason(db, bundle(), OPTS);
    expect(db.rows('seasons')).toEqual([
      expect.objectContaining({ year: 2026, name: 'Nome do seed', sportmonks_season_id: 26763, is_current: true }),
    ]);
  });
});

describe('storeRawPayloads', () => {
  it('não grava o mesmo payload duas vezes', async () => {
    const db = new MemoryDb();
    const item = { entity: 'fixture', external_id: 100, payload: { data: {} }, sha256: 'abc' };
    await storeRawPayloads(db, [item]);
    await storeRawPayloads(db, [item, { ...item, sha256: 'def' }]);
    expect(db.rows('raw_payloads')).toHaveLength(2);
  });
});
