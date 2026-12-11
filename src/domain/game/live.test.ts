import { describe, expect, it } from 'vitest';

import { lineupForPartial, liveCoachResult, livePlayerResult, type LivePlayerResult } from './live';
import { scoreLineup, type Lineup, type PlayerId } from './lineup';
import { LINEUP_RULES } from './season-rules';
import { loadSeedScoringRules } from './seed-rules';

const rules = loadSeedScoringRules();

describe('livePlayerResult', () => {
  const scouts = { G: 1, FC: 1 }; // 8 − 0,3
  it('jogo encerrado com minutos: pontua', () => {
    expect(livePlayerResult({ position: 'ATA', matchStatus: 'finished', minutes: 90, scouts }, rules)).toEqual({ state: 'played', points: 7.7 });
  });
  it('ao vivo e já em campo: pontua o que fez até agora', () => {
    expect(livePlayerResult({ position: 'ATA', matchStatus: 'live', minutes: 30, scouts }, rules)).toEqual({ state: 'played', points: 7.7 });
  });
  it('ao vivo sem ter entrado: pendente (ainda pode entrar)', () => {
    expect(livePlayerResult({ position: 'ATA', matchStatus: 'live', minutes: 0, scouts: {} }, rules).state).toBe('pending');
  });
  it('jogo por começar: pendente', () => {
    expect(livePlayerResult({ position: 'ATA', matchStatus: 'scheduled', minutes: 0, scouts: {} }, rules).state).toBe('pending');
  });
  it('jogo encerrado sem minutos (reserva não utilizado): não jogou', () => {
    expect(livePlayerResult({ position: 'ATA', matchStatus: 'finished', minutes: 0, scouts: {} }, rules)).toEqual({ state: 'did_not_play', points: 0 });
  });
  it.each(['postponed', 'cancelled', null] as const)('jogo %s ou clube sem jogo: não jogou com 0', (status) => {
    expect(livePlayerResult({ position: 'ATA', matchStatus: status, minutes: 90, scouts }, rules)).toEqual({ state: 'did_not_play', points: 0 });
  });
  it('expulso com gol contra pontua negativo', () => {
    const r = livePlayerResult({ position: 'ZAG', matchStatus: 'finished', minutes: 40, scouts: { CV: 1, GC: 1 } }, rules);
    expect(r).toEqual({ state: 'played', points: -6 });
  });
});

describe('liveCoachResult', () => {
  const p = (points: number): LivePlayerResult => ({ state: 'played', points });
  it('jogo encerrado: média de quem jogou, ignorando quem não entrou', () => {
    expect(liveCoachResult('finished', [p(4), p(2), { state: 'did_not_play', points: 0 }])).toEqual({ state: 'played', points: 3 });
  });
  it('ao vivo: média parcial, ainda pendente', () => {
    expect(liveCoachResult('live', [p(1), p(2)])).toEqual({ state: 'pending', points: 1.5 });
  });
  it('jogo adiado: 0', () => {
    expect(liveCoachResult('postponed', [p(5)])).toEqual({ state: 'did_not_play', points: 0 });
  });
});

// 4-3-3 com banco completo; capitão 9; luxo ATA 29.
const lineup: Lineup = {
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
  luxuryReserveId: 29,
};

function live(overrides: Record<number, LivePlayerResult> = {}): Map<PlayerId, LivePlayerResult> {
  const map = new Map<PlayerId, LivePlayerResult>();
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 22, 24, 26, 29, 50]) map.set(id, { state: 'played', points: 2 });
  for (const [id, r] of Object.entries(overrides)) map.set(Number(id), r);
  return map;
}
const pending = (points = 0): LivePlayerResult => ({ state: 'pending', points });
const score = (m: Map<PlayerId, LivePlayerResult>) => {
  const prepared = lineupForPartial(lineup, m);
  return { ...scoreLineup(prepared.lineup, prepared.results, LINEUP_RULES), pending: prepared.pending };
};

describe('lineupForPartial', () => {
  it('titular com jogo por começar fica no time e o reserva não entra ainda', () => {
    const s = score(live({ 6: pending(), 26: { state: 'played', points: 9 } }));
    expect(s.entries.map((e) => e.playerId)).toContain(6);
    expect(s.entries.map((e) => e.playerId)).not.toContain(26);
    expect(s.pending).toBe(true);
  });

  it('titular de jogo já encerrado que não entrou é trocado pelo reserva que jogou', () => {
    const s = score(live({ 6: { state: 'did_not_play', points: 0 }, 26: { state: 'played', points: 9 } }));
    const entry = s.entries.find((e) => e.playerId === 26);
    expect(entry).toMatchObject({ role: 'substitute', replacedPlayerId: 6 });
  });

  it('reserva com jogo por começar não entra no lugar de quem não jogou (ainda)', () => {
    const s = score(live({ 6: { state: 'did_not_play', points: 0 }, 26: pending() }));
    expect(s.entries.find((e) => e.playerId === 6)).toMatchObject({ role: 'starter', points: 0 });
  });

  it('reserva de luxo só é avaliada quando os jogos da posição acabaram', () => {
    const waiting = score(live({ 10: pending(1), 29: { state: 'played', points: 9 } }));
    expect(waiting.entries.find((e) => e.playerId === 29)).toBeUndefined();

    const done = score(live({ 10: { state: 'played', points: 1 }, 29: { state: 'played', points: 9 } }));
    expect(done.entries.find((e) => e.playerId === 29)).toMatchObject({ role: 'luxury_reserve', replacedPlayerId: 10 });
    expect(done.pending).toBe(false);
  });

  it('sem pendentes, dá o mesmo resultado do motor (pontuação final)', () => {
    const m = live({ 9: { state: 'did_not_play', points: 0 }, 29: { state: 'played', points: 6 } });
    const prepared = lineupForPartial(lineup, m);
    const s = scoreLineup(prepared.lineup, prepared.results, LINEUP_RULES);
    // Capitão 9 não jogou: o reserva 29 entra e herda a braçadeira (6 × 1,5 = 9).
    expect(s.entries.find((e) => e.playerId === 29)).toMatchObject({ isCaptain: true, points: 9 });
    expect(s.total).toBe(10 * 2 + 9 + 2);
  });

  it('técnico de jogo ao vivo entra com a média parcial', () => {
    const s = score(live({ 50: pending(3.5) }));
    expect(s.entries.find((e) => e.playerId === 50)?.points).toBe(3.5);
  });
});
