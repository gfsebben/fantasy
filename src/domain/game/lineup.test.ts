import { describe, expect, it } from 'vitest';

import { scoreLineup, validateLineup, type Lineup, type LineupRules, type PlayerId } from './lineup';
import { playerRoundResult, type PlayerRoundResult } from './round';
import { LINEUP_RULES, SCOUT_CONFIG } from './season-rules';
import { loadSeedScoringRules } from './seed-rules';

const rules: LineupRules = {
  captainMultiplier: 1.5,
  captainPassesToSubstitute: false,
  luxuryReserveRequires: 'position_starters_played',
};

// 4-3-3: GOL 1 · LAT 2,3 · ZAG 4,5 · MEI 6,7,8 · ATA 9,10,11 · TEC 50
// Banco: GOL 21 · LAT 22 · ZAG 24 · MEI 26 · ATA 29
const base: Lineup = {
  formation: '4-3-3',
  starters: [
    { playerId: 1, position: 'GOL' },
    { playerId: 2, position: 'LAT' },
    { playerId: 3, position: 'LAT' },
    { playerId: 4, position: 'ZAG' },
    { playerId: 5, position: 'ZAG' },
    { playerId: 6, position: 'MEI' },
    { playerId: 7, position: 'MEI' },
    { playerId: 8, position: 'MEI' },
    { playerId: 9, position: 'ATA' },
    { playerId: 10, position: 'ATA' },
    { playerId: 11, position: 'ATA' },
  ],
  coachId: 50,
  bench: [
    { playerId: 21, position: 'GOL' },
    { playerId: 22, position: 'LAT' },
    { playerId: 24, position: 'ZAG' },
    { playerId: 26, position: 'MEI' },
    { playerId: 29, position: 'ATA' },
  ],
  captainId: 9,
  luxuryReserveId: null,
};

/** Todo mundo jogou e fez 2 pontos; o técnico fez 3. */
function results(overrides: Record<number, PlayerRoundResult> = {}): Map<PlayerId, PlayerRoundResult> {
  const map = new Map<PlayerId, PlayerRoundResult>();
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 22, 24, 26, 29]) map.set(id, { status: 'played', points: 2 });
  map.set(50, { status: 'played', points: 3 });
  for (const [id, r] of Object.entries(overrides)) map.set(Number(id), r);
  return map;
}
const played = (points: number): PlayerRoundResult => ({ status: 'played', points });
const dnp: PlayerRoundResult = { status: 'did_not_play', points: 0 };
// Jogador de jogo adiado, calculado pelo motor (não montado à mão).
const postponed: PlayerRoundResult = playerRoundResult(
  { position: 'MEI', matchStatus: 'postponed', stats: null, context: { teamGoalsConceded: 0 } },
  loadSeedScoringRules(),
  SCOUT_CONFIG,
);
const ids = (score: ReturnType<typeof scoreLineup>) => score.entries.map((e) => e.playerId);

describe('validateLineup', () => {
  it('escalação correta não tem erro', () => {
    expect(validateLineup(base)).toEqual([]);
  });

  it('formação com jogadores na posição errada', () => {
    const wrong = { ...base, starters: base.starters.map((p) => (p.playerId === 11 ? { ...p, position: 'MEI' as const } : p)) };
    expect(validateLineup(wrong)).toEqual([
      { code: 'wrong_starter_count', position: 'MEI', expected: 3, actual: 4 },
      { code: 'wrong_starter_count', position: 'ATA', expected: 3, actual: 2 },
    ]);
  });

  it('capitão fora dos titulares, luxo fora do banco, dois reservas na mesma posição, jogador repetido', () => {
    const bad: Lineup = {
      ...base,
      captainId: 50,
      luxuryReserveId: 9,
      bench: [...base.bench.filter((p) => p.playerId !== 29), { playerId: 30, position: 'MEI' }, { playerId: 2, position: 'ATA' }],
    };
    const codes = validateLineup(bad).map((e) => e.code);
    expect(codes).toEqual(expect.arrayContaining(['captain_not_starter', 'luxury_not_on_bench', 'duplicate_bench_position', 'duplicate_player']));
  });

  it('saldo: soma titulares, técnico e reservas (banco pago)', () => {
    const prices = new Map<PlayerId, number>();
    for (const p of base.starters) prices.set(p.playerId, 8.33);
    for (const p of base.bench) prices.set(p.playerId, 4);
    prices.set(50, 8.37);
    expect(validateLineup(base, { balance: 120, prices })).toEqual([]); // 11 × 8,33 + 8,37 + 5 × 4 = 120,00
    expect(validateLineup(base, { balance: 119.99, prices })).toEqual([{ code: 'over_budget', cost: 120, balance: 119.99 }]);
    prices.delete(29);
    expect(validateLineup(base, { balance: 200, prices }).map((e) => e.code)).toContain('missing_price');
    prices.set(29, 4);
    prices.delete(50);
    expect(validateLineup(base, { balance: 100, prices }).map((e) => e.code)).toContain('missing_price');
  });
});

describe('regras decididas (LINEUP_RULES)', () => {
  it('reserva de luxo que entra no lugar do capitão (que jogou e foi o pior) herda a braçadeira', () => {
    // Decisão do Gabriel, 10/12/2026: o capitão 9 fez 1, a reserva de luxo 29 fez 4 e assume com ×1,5.
    const lux = { ...base, luxuryReserveId: 29 };
    const score = scoreLineup(lux, results({ 9: played(1), 29: played(4) }), LINEUP_RULES);
    expect(score.entries.find((e) => e.playerId === 29)).toMatchObject({ role: 'luxury_reserve', replacedPlayerId: 9, isCaptain: true, points: 6 });
    expect(score.entries.filter((e) => e.isCaptain)).toHaveLength(1);
  });

  it('capitão com jogo adiado: o reserva entra e herda a braçadeira', () => {
    const r = results({ 29: played(6) });
    r.set(9, postponed);
    expect(scoreLineup(base, r, LINEUP_RULES).entries.find((e) => e.playerId === 29)).toMatchObject({ isCaptain: true, points: 9 });
  });

  it('capitão que não entrou: o reserva herda a braçadeira', () => {
    const score = scoreLineup(base, results({ 9: dnp, 29: played(6) }), LINEUP_RULES);
    expect(score.entries.find((e) => e.playerId === 29)).toMatchObject({ isCaptain: true, points: 9 });
  });

  it('exemplo do Gabriel: 3 atacantes jogaram, o pior fez 3, a reserva de luxo fez 4 e entra', () => {
    const lineup = { ...base, captainId: 1, luxuryReserveId: 29 };
    const score = scoreLineup(lineup, results({ 9: played(8), 10: played(5), 11: played(3), 29: played(4) }), LINEUP_RULES);
    expect(score.entries.find((e) => e.playerId === 29)).toMatchObject({ role: 'luxury_reserve', replacedPlayerId: 11, points: 4 });
    expect(score.entries.map((e) => e.playerId)).not.toContain(11);
  });

  it('titular de outra posição sem jogar não impede a reserva de luxo', () => {
    const lineup = { ...base, captainId: 1, luxuryReserveId: 29 };
    const score = scoreLineup(lineup, results({ 6: dnp, 26: dnp, 11: played(3), 29: played(4) }), LINEUP_RULES);
    expect(score.entries.map((e) => e.playerId)).toContain(29);
  });
});

describe('scoreLineup', () => {
  it('soma os 11, capitão ×1,5 e técnico', () => {
    const score = scoreLineup(base, results({ 9: played(10) }), rules);
    // 10 titulares × 2 + capitão 10 × 1,5 + técnico 3
    expect(score.total).toBe(20 + 15 + 3);
    expect(score.entries.find((e) => e.playerId === 9)).toMatchObject({ isCaptain: true, basePoints: 10, points: 15 });
  });

  it('capitão negativo também é multiplicado', () => {
    expect(scoreLineup(base, results({ 9: played(-3.3) }), rules).entries.find((e) => e.isCaptain)!.points).toBe(-4.95);
  });

  it('banco entra no lugar do titular da mesma posição que não entrou', () => {
    const score = scoreLineup(base, results({ 6: dnp, 26: played(7) }), rules);
    expect(ids(score)).not.toContain(6);
    expect(score.entries.find((e) => e.playerId === 26)).toMatchObject({ role: 'substitute', replacedPlayerId: 6, points: 7 });
    expect(score.total).toBe(9 * 2 + 3 + 7 + 3); // 9 titulares + capitão 3 + reserva 7 + técnico 3
  });

  it('jogo adiado: o titular conta como se não tivesse entrado e o reserva da posição entra', () => {
    const score = scoreLineup(base, results({ 6: postponed, 26: played(7) }), rules);
    expect(ids(score)).not.toContain(6);
    expect(score.entries.find((e) => e.playerId === 26)).toMatchObject({ role: 'substitute', replacedPlayerId: 6, points: 7 });
  });

  it('jogo adiado sem reserva na posição: o titular fica com 0', () => {
    const noMeiBench = { ...base, bench: base.bench.filter((p) => p.position !== 'MEI') };
    expect(scoreLineup(noMeiBench, results({ 6: postponed }), rules).entries.find((e) => e.playerId === 6)!.points).toBe(0);
  });

  it('reserva que também não jogou não entra', () => {
    const score = scoreLineup(base, results({ 6: dnp, 26: dnp }), rules);
    expect(ids(score)).toContain(6);
    expect(score.entries.find((e) => e.playerId === 6)!.points).toBe(0);
  });

  it('reserva de jogo adiado não entra', () => {
    expect(ids(scoreLineup(base, results({ 6: dnp, 26: postponed }), rules))).toContain(6);
  });

  it('dois titulares da mesma posição sem jogar: o único reserva cobre só um', () => {
    const score = scoreLineup(base, results({ 6: dnp, 7: dnp, 26: played(4) }), rules);
    expect(score.entries.filter((e) => e.role === 'substitute')).toHaveLength(1);
    expect(score.entries.filter((e) => e.position === 'MEI').map((e) => e.points).sort()).toEqual([0, 2, 4]);
  });

  it('técnico não tem reserva: técnico sem jogo fica com 0', () => {
    const r = results();
    r.set(50, postponed);
    expect(scoreLineup(base, r, rules).entries.find((e) => e.role === 'coach')!.points).toBe(0);
  });

  describe('capitão que não jogou', () => {
    it('regra padrão: o reserva entra sem a braçadeira', () => {
      const score = scoreLineup(base, results({ 9: dnp, 29: played(6) }), rules);
      expect(score.entries.find((e) => e.playerId === 29)).toMatchObject({ isCaptain: false, points: 6 });
      expect(score.entries.some((e) => e.isCaptain)).toBe(false);
    });

    it('com captainPassesToSubstitute, o reserva herda o ×1,5', () => {
      const score = scoreLineup(base, results({ 9: dnp, 10: dnp, 29: played(6) }), { ...rules, captainPassesToSubstitute: true });
      expect(score.entries.find((e) => e.playerId === 29)).toMatchObject({ isCaptain: true, replacedPlayerId: 9, points: 9 });
    });
  });

  describe('reserva de luxo', () => {
    const luxury = { ...base, luxuryReserveId: 26 };

    it('todos jogaram: entra no lugar do titular de menor pontuação da posição se pontuou mais', () => {
      const score = scoreLineup(luxury, results({ 6: played(5), 7: played(-1), 8: played(3), 26: played(4) }), rules);
      expect(ids(score)).not.toContain(7);
      expect(score.entries.find((e) => e.playerId === 26)).toMatchObject({ role: 'luxury_reserve', replacedPlayerId: 7, points: 4 });
    });

    it('empate não troca', () => {
      expect(ids(scoreLineup(luxury, results({ 7: played(1), 26: played(1) }), rules))).toContain(7);
    });

    it('pontuou menos que o pior titular: não entra', () => {
      expect(ids(scoreLineup(luxury, results({ 26: played(1) }), rules))).not.toContain(26);
    });

    it('reserva de luxo que não jogou não entra, mesmo se o titular ficou negativo', () => {
      expect(ids(scoreLineup(luxury, results({ 7: played(-3), 26: dnp }), rules))).toContain(7);
    });

    it('titular da posição não jogou: a reserva de luxo entra como reserva comum', () => {
      const score = scoreLineup(luxury, results({ 7: dnp, 6: played(-5), 26: played(1) }), rules);
      expect(score.entries.find((e) => e.playerId === 26)).toMatchObject({ role: 'substitute', replacedPlayerId: 7 });
      expect(ids(score)).toContain(6);
    });

    it('titular de outra posição não jogou: depende da regra configurada', () => {
      const r = results({ 2: dnp, 22: dnp, 7: played(-1), 26: played(4) });
      expect(ids(scoreLineup(luxury, r, rules))).toContain(26);
      expect(ids(scoreLineup(luxury, r, { ...rules, luxuryReserveRequires: 'all_starters_played' }))).not.toContain(26);
    });

    it('titular da posição com jogo adiado: a reserva de luxo entra no lugar dele como reserva comum', () => {
      const score = scoreLineup(luxury, results({ 6: postponed, 7: played(-1), 26: played(4) }), rules);
      expect(score.entries.find((e) => e.playerId === 26)).toMatchObject({ role: 'substitute', replacedPlayerId: 6 });
      expect(ids(score)).toContain(7);
    });

    it('luxo no lugar do capitão: braçadeira segue a regra configurada', () => {
      const lux = { ...base, luxuryReserveId: 29 };
      const r = results({ 9: played(1), 29: played(4) });
      expect(scoreLineup(lux, r, rules).entries.find((e) => e.playerId === 29)).toMatchObject({ isCaptain: false, points: 4 });
      expect(scoreLineup(lux, r, { ...rules, captainPassesToSubstitute: true }).entries.find((e) => e.playerId === 29))
        .toMatchObject({ isCaptain: true, points: 6 });
    });
  });
});
