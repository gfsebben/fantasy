import { describe, expect, it } from 'vitest';

import { coachRoundResult, playerRoundResult } from './round';
import type { ScoutConfig } from './scouts';
import { loadSeedScoringRules } from './seed-rules';

const rules = loadSeedScoringRules();
const config: ScoutConfig = { cleanSheetMinMinutes: 1, keyPassesIncludeAssists: true };
const ctx = { teamGoalsConceded: 1 };
const pts = (code: string) => rules.find((r) => r.code === code)!.points;

describe('playerRoundResult', () => {
  it('jogo adiado ou cancelado: conta como se não tivesse entrado em campo (aciona o banco)', () => {
    for (const matchStatus of ['postponed', 'cancelled'] as const) {
      expect(playerRoundResult({ position: 'ATA', matchStatus, stats: { minutes: 90, goals: 2 }, context: ctx }, rules, config))
        .toEqual({ status: 'did_not_play', points: 0 });
    }
  });

  it('clube sem jogo na rodada: did_not_play', () => {
    expect(playerRoundResult({ position: 'ATA', matchStatus: null, stats: null, context: ctx }, rules, config).status).toBe('did_not_play');
  });

  it('reserva que não entrou: did_not_play com 0', () => {
    expect(playerRoundResult({ position: 'MEI', matchStatus: 'finished', stats: null, context: ctx }, rules, config))
      .toEqual({ status: 'did_not_play', points: 0 });
    expect(playerRoundResult({ position: 'MEI', matchStatus: 'finished', stats: { minutes: 0 }, context: ctx }, rules, config).status)
      .toBe('did_not_play');
  });

  it('jogou e não fez nada: played com 0 (diferente de não ter jogado)', () => {
    expect(playerRoundResult({ position: 'MEI', matchStatus: 'finished', stats: { minutes: 3 }, context: ctx }, rules, config))
      .toEqual({ status: 'played', points: 0 });
  });

  it('jogou: pontua os scouts', () => {
    expect(playerRoundResult({ position: 'ATA', matchStatus: 'finished', stats: { minutes: 90, goals: 1 }, context: ctx }, rules, config))
      .toEqual({ status: 'played', points: pts('G') });
  });
});

describe('coachRoundResult', () => {
  it('média de todos os jogadores do clube que entraram em campo', () => {
    const result = coachRoundResult('finished', [
      { status: 'played', points: 10 },
      { status: 'played', points: -2 },
      { status: 'played', points: 1.1 },
      { status: 'did_not_play', points: 0 }, // não entra na média
    ]);
    expect(result).toEqual({ status: 'played', points: 3.03 }); // 9,1 / 3 = 3,0333
  });

  it('expulso conta na média com a pontuação negativa', () => {
    expect(coachRoundResult('finished', [{ status: 'played', points: -4.3 }, { status: 'played', points: 2.3 }]).points).toBe(-1);
  });

  it('jogo adiado: técnico fica com 0 (técnico não tem reserva)', () => {
    expect(coachRoundResult('postponed', [{ status: 'did_not_play', points: 0 }])).toEqual({ status: 'did_not_play', points: 0 });
  });
});
