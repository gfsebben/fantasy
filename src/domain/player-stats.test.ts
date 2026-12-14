import { describe, expect, it } from 'vitest';

import { loadSeedScoringRules } from './game/seed-rules';
import { sortPlayers, topScouts, type PlayerStatRow } from './player-stats';

const rules = loadSeedScoringRules(2027);
const row = (id: number, extra: Partial<PlayerStatRow>): PlayerStatRow => ({
  player_id: id,
  position: 'ATA',
  price: 10,
  variation: 0,
  games: 1,
  points: 0,
  average: null,
  last_points: null,
  scouts: {},
  ...extra,
});

describe('consulta de jogadores', () => {
  it('ordena por média com quem não jogou no fim', () => {
    const out = sortPlayers([row(1, { average: null }), row(2, { average: 5 }), row(3, { average: 9 })], 'average');
    expect(out.map((r) => r.player_id)).toEqual([3, 2, 1]);
  });

  it('ordena por um scout (gols) e desempata pelo preço', () => {
    const out = sortPlayers([row(1, { scouts: { G: 2 }, price: 5 }), row(2, { scouts: { G: 2 }, price: 8 }), row(3, { scouts: {} })], 'G');
    expect(out.map((r) => r.player_id)).toEqual([2, 1, 3]);
  });

  it('resume os scouts que mais pesaram para a posição', () => {
    const items = topScouts({ G: 3, DS: 2, PI: 10, DE: 4 }, 'ATA', rules, 2);
    expect(items.map((i) => `${i.count} ${i.code}`)).toEqual(['3 G', '2 DS']);
    expect(topScouts({ G: 3 }, 'TEC', rules)).toEqual([]);
  });
});
