import { describe, expect, it } from 'vitest';

import { deriveScouts, scoreScouts, type ScoringRule, type ScoutConfig } from './scouts';
import { SCOUT_CONFIG } from './season-rules';
import { loadSeedScoringRules } from './seed-rules';

const rules = loadSeedScoringRules();
const config: ScoutConfig = { cleanSheetMinMinutes: 1, keyPassesIncludeAssists: true };
const clean = { teamGoalsConceded: 0 };
const conceded = { teamGoalsConceded: 2 };
const pts = (code: string) => rules.find((r) => r.code === code)!.points;

describe('tabela de pontuação', () => {
  it('vem da migração aprovada, com os 25 scouts', () => {
    expect(rules).toHaveLength(25);
    expect(new Set(rules.map((r) => r.code)).size).toBe(25);
  });

  it('aplica os ajustes de migrações posteriores (calibração de 10/12/2026)', () => {
    expect(pts('IN')).toBe(0.6);
    expect(pts('DE')).toBe(1.3);
  });
});

describe('deriveScouts', () => {
  it('jogador que não entrou em campo não tem scout', () => {
    expect(deriveScouts({ minutes: 0, goals: 1 }, clean, config)).toEqual({});
    expect(deriveScouts({}, clean, config)).toEqual({});
  });

  it('FD = chutes no alvo − gols', () => {
    expect(deriveScouts({ minutes: 90, shotsOnTarget: 3, goals: 1 }, conceded, config)).toMatchObject({ FD: 2, G: 1 });
    expect(deriveScouts({ minutes: 90, shotsOnTarget: 1, goals: 1 }, conceded, config).FD).toBeUndefined();
  });

  it('PI = passes − passes certos', () => {
    expect(deriveScouts({ minutes: 90, passes: 40, accuratePasses: 33 }, conceded, config).PI).toBe(7);
  });

  it('PD não conta o lance que virou assistência', () => {
    expect(deriveScouts({ minutes: 90, keyPasses: 3, assists: 1 }, conceded, config)).toMatchObject({ PD: 2, A: 1 });
    expect(deriveScouts({ minutes: 90, keyPasses: 1, assists: 1 }, conceded, config).PD).toBeUndefined();
    // Se a fonte não incluir a assistência nos passes decisivos, não desconta.
    const noOverlap = { ...config, keyPassesIncludeAssists: false };
    expect(deriveScouts({ minutes: 90, keyPasses: 1, assists: 1 }, conceded, noOverlap).PD).toBe(1);
  });

  it('SG depende do placar e dos minutos mínimos configurados', () => {
    expect(deriveScouts({ minutes: 90 }, clean, config).SG).toBe(1);
    expect(deriveScouts({ minutes: 90 }, conceded, config).SG).toBeUndefined();
    const min45 = { ...config, cleanSheetMinMinutes: 45 };
    expect(deriveScouts({ minutes: 30 }, clean, min45).SG).toBeUndefined();
    expect(deriveScouts({ minutes: 45 }, clean, min45).SG).toBe(1);
  });

  it('regra decidida: basta entrar em campo e o time não sofrer gol', () => {
    expect(deriveScouts({ minutes: 1 }, clean, SCOUT_CONFIG).SG).toBe(1);
    expect(deriveScouts({ minutes: 1 }, { teamGoalsConceded: 1 }, SCOUT_CONFIG).SG).toBeUndefined();
  });

  it('GS e GC vêm direto das estatísticas', () => {
    expect(deriveScouts({ minutes: 90, goalsConcededOnField: 3, ownGoals: 1 }, conceded, config)).toMatchObject({ GS: 3, GC: 1 });
  });
});

describe('scoreScouts', () => {
  it('soma os scouts pela tabela, sem erro de arredondamento', () => {
    const scouts = deriveScouts({ minutes: 90, goals: 1, tackles: 2, passes: 30, accuratePasses: 27, fouls: 1 }, conceded, config);
    const expected = pts('G') + 2 * pts('DS') + 3 * pts('PI') + pts('FC');
    expect(scoreScouts(scouts, 'MEI', rules).points).toBeCloseTo(expected, 10);
    expect(scoreScouts(scouts, 'MEI', rules).points).toBe(Math.round(expected * 100) / 100);
  });

  it('PI não vale para goleiro; DE e GS só valem para goleiro', () => {
    const scouts = { PI: 10, DE: 4, GS: 2 };
    expect(scoreScouts(scouts, 'GOL', rules).points).toBeCloseTo(4 * pts('DE') + 2 * pts('GS'), 10);
    expect(scoreScouts(scouts, 'ZAG', rules).points).toBeCloseTo(10 * pts('PI'), 10);
  });

  it('SG não vale para meia nem atacante', () => {
    expect(scoreScouts({ SG: 1 }, 'LAT', rules).points).toBe(pts('SG'));
    expect(scoreScouts({ SG: 1 }, 'MEI', rules).points).toBe(0);
    expect(scoreScouts({ SG: 1 }, 'ATA', rules).points).toBe(0);
  });

  it('regra desligada (GP opcional) não pontua', () => {
    const off: ScoringRule[] = rules.map((r) => (r.code === 'GP' ? { ...r, enabled: false } : r));
    expect(scoreScouts({ GP: 2 }, 'ATA', rules).points).toBe(2 * pts('GP'));
    expect(scoreScouts({ GP: 2 }, 'ATA', off).points).toBe(0);
  });

  it('jogador expulso: amarelo + vermelho somam e a pontuação pode ficar negativa', () => {
    const scouts = deriveScouts({ minutes: 38, yellowCards: 1, redCards: 1, fouls: 2 }, conceded, config);
    const { points, breakdown } = scoreScouts(scouts, 'ZAG', rules);
    expect(points).toBeCloseTo(pts('CA') + pts('CV') + 2 * pts('FC'), 10);
    expect(points).toBeLessThan(0);
    expect(breakdown.map((b) => b.code).sort()).toEqual(['CA', 'CV', 'FC']);
  });

  it('gol contra desconta e não vira gol', () => {
    const scouts = deriveScouts({ minutes: 90, ownGoals: 1 }, conceded, config);
    expect(scouts.G).toBeUndefined();
    expect(scoreScouts(scouts, 'ZAG', rules).points).toBe(pts('GC'));
  });

  it('goleiro com defesa de pênalti, defesas e gols sofridos', () => {
    const scouts = deriveScouts({ minutes: 90, penaltiesSaved: 1, saves: 5, goalsConcededOnField: 1 }, { teamGoalsConceded: 1 }, config);
    expect(scoreScouts(scouts, 'GOL', rules).points).toBeCloseTo(pts('DP') + 5 * pts('DE') + pts('GS'), 10);
  });
});
