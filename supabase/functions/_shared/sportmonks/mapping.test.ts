import { describe, expect, it } from 'vitest';

import { DIRECT_SCOUT_TYPE_IDS, extractRawStats, mapPosition, SPORTMONKS_POSITION_IDS } from './mapping';

describe('mapPosition', () => {
  it('goleiro, meia e atacante vêm da posição genérica', () => {
    expect(mapPosition(SPORTMONKS_POSITION_IDS.GOALKEEPER, null)).toBe('GOL');
    expect(mapPosition(SPORTMONKS_POSITION_IDS.MIDFIELDER, null)).toBe('MEI');
    expect(mapPosition(SPORTMONKS_POSITION_IDS.ATTACKER, null)).toBe('ATA');
  });

  it('defensor usa detailed_position para separar LAT de ZAG', () => {
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, 'Centre Back')).toBe('ZAG');
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, 'Left Back')).toBe('LAT');
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, 'Right Back')).toBe('LAT');
  });

  it('aceita o detailed_position_id numérico como vem no cadastro do jogador', () => {
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, 148)).toBe('ZAG');
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, 154)).toBe('LAT');
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, 155)).toBe('LAT');
    // Defensor marcado como volante: não dá para decidir sozinho.
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, 149)).toBeNull();
  });

  it('defensor sem detailed_position fica para o admin', () => {
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, null)).toBeNull();
    expect(mapPosition(SPORTMONKS_POSITION_IDS.DEFENDER, '')).toBeNull();
    expect(mapPosition(null, null)).toBeNull();
  });
});

describe('extractRawStats', () => {
  it('guarda valor por type_id e ignora vazios', () => {
    expect(
      extractRawStats([
        { type_id: 52, data: { value: 1 } },
        { type_id: 78, data: { value: 3 } },
        { type_id: 64, data: null },
        { type_id: 47, data: { value: { scored: 1, missed: 0 } } },
      ]),
    ).toEqual({ '52': 1, '78': 3, '47': { scored: 1, missed: 0 } });
  });
});

describe('DIRECT_SCOUT_TYPE_IDS', () => {
  it('não repete type_id entre scouts', () => {
    const ids = Object.values(DIRECT_SCOUT_TYPE_IDS);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
