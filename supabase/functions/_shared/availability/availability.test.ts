import { describe, expect, it } from 'vitest';

import { SportmonksClient } from '../sportmonks/client.ts';
import { MemoryDb } from '../sportmonks/memory-db.ts';
import { REPLAY_ENTITY } from '../scoring/replay.ts';
import {
  deriveFixtureAvailability,
  roundAvailability,
  sidelinedOn,
  type SmLineupEntry,
  type SmPrematchFixture,
  type SmSidelined,
} from './derive.ts';
import { replayPrematchSource, runAvailability, sportmonksPrematchSource } from './job.ts';

const HOME = 100;
const AWAY = 200;

/** 11 titulares (ids base+1..base+11) e 3 no banco (base+12..base+14). */
function lineup(team: number, base: number, starter: number, bench: number): SmLineupEntry[] {
  return Array.from({ length: 14 }, (_, i) => ({
    player_id: base + i + 1,
    team_id: team,
    type_id: i < 11 ? starter : bench,
    formation_field: i < 11 ? `${i}:1` : null,
  }));
}

function fixture(extra: Partial<SmPrematchFixture> = {}): SmPrematchFixture {
  return {
    id: 1,
    starting_at: '2027-01-27 22:00:00',
    participants: [{ id: HOME }, { id: AWAY }],
    ...extra,
  };
}

const statusOf = (f: SmPrematchFixture, playerId: number, opts = {}) =>
  deriveFixtureAvailability(f, opts).players.find((p) => p.sportmonks_player_id === playerId);

describe('sidelinedOn', () => {
  const entry = (sideline: SmSidelined['sideline']): SmSidelined => ({ player_id: 1, sideline });
  it('sem detalhes, o registro é do próprio jogo', () => {
    expect(sidelinedOn({ player_id: 1, type_id: 1608 }, '2027-01-27')).toBe(true);
  });
  it('volta antes do jogo não conta', () => {
    expect(sidelinedOn(entry({ start_date: '2027-01-01', end_date: '2027-01-20', completed: true }), '2027-01-27')).toBe(false);
  });
  it('volta depois do jogo conta, mesmo marcado como encerrado', () => {
    expect(sidelinedOn(entry({ start_date: '2027-01-01', end_date: '2027-02-10', completed: true }), '2027-01-27')).toBe(true);
  });
  it('sem data de volta e em aberto segue fora', () => {
    expect(sidelinedOn(entry({ start_date: '2027-01-01', end_date: null, completed: false }), '2027-01-27')).toBe(true);
  });
  it('lesão que começa depois do jogo não conta', () => {
    expect(sidelinedOn(entry({ start_date: '2027-02-01', end_date: null, completed: false }), '2027-01-27')).toBe(false);
  });
});

describe('deriveFixtureAvailability', () => {
  it('escalação oficial: titular provável, banco reserva', () => {
    const f = fixture({ lineups: [...lineup(HOME, 0, 11, 12), ...lineup(AWAY, 100, 11, 12)] });
    expect(statusOf(f, 1)).toMatchObject({ status: 'probable', source: 'official_lineup' });
    expect(statusOf(f, 12)).toMatchObject({ status: 'reserve', source: 'official_lineup' });
    expect(deriveFixtureAvailability(f).teamsWithLineup).toHaveLength(2);
  });

  it('escalação oficial incompleta (menos de 11) é ignorada', () => {
    const f = fixture({ lineups: lineup(HOME, 0, 11, 12).slice(0, 5) });
    expect(statusOf(f, 1)).toBeUndefined();
  });

  it('escalação esperada (add-on) quando não há oficial', () => {
    const f = fixture({ expectedLineups: lineup(HOME, 0, 77614, 77615) });
    expect(statusOf(f, 3)).toMatchObject({ status: 'probable', source: 'expected_lineup' });
    expect(statusOf(f, 13)).toMatchObject({ status: 'reserve', source: 'expected_lineup' });
  });

  it('oficial vale sobre esperada e esperada sobre prevista', () => {
    const f = fixture({
      lineups: lineup(HOME, 0, 11, 12),
      expectedLineups: lineup(HOME, 0, 77615, 77615),
      predictedLineups: lineup(AWAY, 100, 111384, 111384),
    });
    expect(statusOf(f, 1)?.source).toBe('official_lineup');
    expect(statusOf(f, 101)).toMatchObject({ status: 'probable', source: 'predicted_lineup' });
    expect(statusOf(f, 112)).toMatchObject({ status: 'reserve', source: 'predicted_lineup' });
  });

  it('suspenso por cartão vermelho (tipo 1608), com motivo', () => {
    const f = fixture({ sidelined: [{ player_id: 50, participant_id: HOME, type_id: 1608 }] });
    expect(statusOf(f, 50)).toMatchObject({ status: 'suspended', source: 'sidelined', reason: 'cartão vermelho' });
  });

  it('suspenso por amarelos (tipo 1611)', () => {
    const f = fixture({ sidelined: [{ player_id: 50, participant_id: AWAY, type_id: 1611 }] });
    expect(statusOf(f, 50)).toMatchObject({ status: 'suspended', sportmonks_team_id: AWAY, reason: 'cartões amarelos' });
  });

  it('machucado com volta prevista', () => {
    const f = fixture({
      sidelined: [
        { player_id: 51, participant_id: HOME, type_id: 587, sideline: { category: 'injury', start_date: '2027-01-10', end_date: '2027-02-15', completed: false } },
      ],
    });
    expect(statusOf(f, 51)).toMatchObject({ status: 'injured', reason: 'volta prevista 15/02', expected_return: '2027-02-15' });
  });

  it('Brasileirão real: category "suspended" (jogo 19621709, 11/12/2026)', () => {
    const f = fixture({
      sidelined: [
        { player_id: 70, participant_id: HOME, type_id: 1611, sideline: { category: 'suspended', start_date: '2027-01-20', end_date: '2027-01-28', completed: false } },
      ],
    });
    expect(statusOf(f, 70)).toMatchObject({ status: 'suspended', reason: 'cartões amarelos', expected_return: null });
  });

  it('"Doubtful" (tipo 1682) é dúvida, não machucado', () => {
    const f = fixture({
      sidelined: [{ player_id: 71, participant_id: HOME, type_id: 1682, sideline: { category: 'injury', start_date: '2027-01-25', end_date: null, completed: false } }],
    });
    expect(statusOf(f, 71)).toMatchObject({ status: 'doubtful', source: 'sidelined', reason: null });
  });

  it('lesão vale sobre dúvida quando há os dois registros', () => {
    const f = fixture({
      sidelined: [
        { player_id: 72, participant_id: HOME, type_id: 1682 },
        { player_id: 72, participant_id: HOME, type_id: 587 },
      ],
    });
    expect(statusOf(f, 72)?.status).toBe('injured');
  });

  it('category da Sportmonks vale sobre o tipo', () => {
    const f = fixture({ sidelined: [{ player_id: 52, participant_id: HOME, type_id: 587, sideline: { category: 'suspension', completed: false } }] });
    expect(statusOf(f, 52)?.status).toBe('suspended');
  });

  it('machucado na escalação esperada fica machucado', () => {
    const f = fixture({
      expectedLineups: lineup(HOME, 0, 77614, 77615),
      sidelined: [{ player_id: 1, participant_id: HOME, type_id: 587 }],
    });
    expect(statusOf(f, 1)?.status).toBe('injured');
  });

  it('escalado na oficial joga, mesmo com registro de lesão', () => {
    const f = fixture({
      lineups: lineup(HOME, 0, 11, 12),
      sidelined: [{ player_id: 1, participant_id: HOME, type_id: 587 }],
    });
    expect(statusOf(f, 1)).toMatchObject({ status: 'probable', source: 'official_lineup' });
  });

  it('suspensão vale sobre lesão quando há os dois', () => {
    const f = fixture({
      sidelined: [
        { player_id: 9, participant_id: HOME, type_id: 1611 },
        { player_id: 9, participant_id: HOME, type_id: 587 },
      ],
    });
    expect(statusOf(f, 9)?.status).toBe('suspended');
  });

  it('replay usa a escalação real como fonte "replay"', () => {
    const f = fixture({ lineups: lineup(HOME, 0, 11, 12) });
    expect(statusOf(f, 1, { replay: true })).toMatchObject({ status: 'probable', source: 'replay' });
  });
});

describe('roundAvailability', () => {
  it('quem não aparece fica reserva (clube com escalação) ou sem informação', () => {
    const f = deriveFixtureAvailability(fixture({ expectedLineups: lineup(HOME, 0, 77614, 77615) }));
    const rows = roundAvailability(
      [f],
      [
        { player_id: 1001, sportmonks_player_id: 1, sportmonks_team_id: HOME },
        { player_id: 1099, sportmonks_player_id: 99, sportmonks_team_id: HOME },
        { player_id: 2001, sportmonks_player_id: 500, sportmonks_team_id: AWAY },
      ],
    );
    expect(rows).toEqual([
      { player_id: 1001, status: 'probable', source: 'expected_lineup', reason: null, expected_return: null },
      { player_id: 1099, status: 'reserve', source: 'expected_lineup', reason: 'fora da lista', expected_return: null },
      { player_id: 2001, status: null, source: null, reason: null, expected_return: null },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// Rotina com banco em memória.

function seedDb(): MemoryDb {
  const db = new MemoryDb();
  db.rows('seasons').push({ id: 1, year: 2027, is_current: true, data_source: 'replay' });
  db.rows('rounds').push({ id: 10, season_id: 1, number: 1, status: 'market_open' });
  db.rows('clubs').push({ id: 1, sportmonks_team_id: HOME }, { id: 2, sportmonks_team_id: AWAY });
  db.rows('matches').push({ id: 5, round_id: 10, sportmonks_fixture_id: 777, status: 'scheduled', home_club_id: 1, away_club_id: 2 });
  const players = [
    { id: 1, sportmonks_player_id: 1, club_id: 1, is_active: true, position: 'ATA' }, // titular
    { id: 2, sportmonks_player_id: 12, club_id: 1, is_active: true, position: 'MEI' }, // banco
    { id: 3, sportmonks_player_id: 60, club_id: 1, is_active: true, position: 'ZAG' }, // suspenso
    { id: 4, sportmonks_player_id: 61, club_id: 2, is_active: true, position: 'GOL' }, // machucado
    { id: 5, sportmonks_player_id: 62, club_id: 2, is_active: true, position: 'LAT' }, // sem informação
    { id: 6, sportmonks_coach_id: 9, club_id: 1, is_active: true, position: 'TEC' }, // técnico: sem status
    { id: 7, sportmonks_player_id: 63, club_id: 1, is_active: false, position: 'ATA' }, // inativo
  ];
  db.rows('players').push(...players);
  return db;
}

const replayFixture: SmPrematchFixture = fixture({
  id: 777,
  lineups: lineup(HOME, 0, 11, 12),
  sidelined: [
    { player_id: 60, participant_id: HOME, type_id: 1608 },
    { player_id: 61, participant_id: AWAY, type_id: 587 },
  ],
});

describe('runAvailability', () => {
  it('replay: grava o status de cada jogador da rodada', async () => {
    const db = seedDb();
    db.rows('raw_payloads').push({ id: 900, entity: REPLAY_ENTITY, external_id: 777, payload: { data: replayFixture } });
    const now = new Date('2027-01-27T12:00:00Z');
    const summary = await runAvailability(db, replayPrematchSource(db), 10, { replay: true, now });

    expect(summary).toMatchObject({ fixtures: 1, players: 5, errors: [] });
    const byPlayer = Object.fromEntries(db.rows('player_availability').map((r) => [r.player_id, r]));
    expect(byPlayer[1]).toMatchObject({ round_id: 10, status: 'probable', source: 'replay' });
    expect(byPlayer[2]).toMatchObject({ status: 'reserve', source: 'replay' });
    expect(byPlayer[3]).toMatchObject({ status: 'suspended', reason: 'cartão vermelho' });
    expect(byPlayer[4]).toMatchObject({ status: 'injured', source: 'sidelined' });
    expect(byPlayer[5]).toMatchObject({ status: null });
    expect(byPlayer[6]).toBeUndefined();
    expect(byPlayer[7]).toBeUndefined();
    expect(db.rows('rounds')[0]!.availability_updated_at).toBe(now.toISOString());
  });

  it('é idempotente e limpa status que sumiu', async () => {
    const db = seedDb();
    const payloads = [replayFixture, fixture({ id: 777 })];
    let call = 0;
    const source = async () => payloads[call++]!;
    await runAvailability(db, source, 10);
    await runAvailability(db, source, 10);
    expect(db.rows('player_availability')).toHaveLength(5);
    expect(db.rows('player_availability').every((r) => r.status === null)).toBe(true);
  });

  it('jogo com erro não derruba a rodada', async () => {
    const db = seedDb();
    const summary = await runAvailability(db, async () => { throw new Error('fora do ar'); }, 10);
    expect(summary.errors).toEqual(['777: fora do ar']);
    expect(db.rows('player_availability')).toHaveLength(0);
  });

  it('ignora jogo adiado', async () => {
    const db = seedDb();
    db.rows('matches')[0]!.status = 'postponed';
    const summary = await runAvailability(db, async () => replayFixture, 10);
    expect(summary.fixtures).toBe(0);
  });

  it('Sportmonks: tira o include recusado pelo plano e tenta de novo', async () => {
    const urls: string[] = [];
    const api = new SportmonksClient('t', async (url) => {
      urls.push(decodeURIComponent(url));
      const refused = url.includes('expectedLineups') || url.includes('predictedLineups');
      return {
        ok: true,
        status: 200,
        json: async () => (refused ? { message: 'no access via your current subscription' } : { data: replayFixture }),
      };
    });
    const refusedSet = new Set<string>();
    const source = sportmonksPrematchSource(api, refusedSet);
    expect((await source(777)).id).toBe(777);
    expect(urls).toHaveLength(3);
    expect(urls[2]).toContain('include=participants;lineups;sidelined.sideline;sidelined.type');
    expect(urls[2]).not.toContain('Lineups');
    // Na chamada seguinte já não pede o que foi recusado.
    await source(777);
    expect(urls).toHaveLength(4);
    expect([...refusedSet]).toEqual(['expectedLineups', 'predictedLineups']);
  });
});
