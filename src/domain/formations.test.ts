import { describe, expect, it } from 'vitest';

import { FORMATIONS, formationSlots, isFormation } from './formations';

describe('formationSlots', () => {
  it('toda formação permitida soma 11 jogadores mais 1 técnico', () => {
    for (const formation of FORMATIONS) {
      const slots = formationSlots(formation);
      const players = slots.GOL + slots.LAT + slots.ZAG + slots.MEI + slots.ATA;
      expect(players, formation).toBe(11);
      expect(slots.TEC, formation).toBe(1);
      expect(slots.GOL, formation).toBe(1);
    }
  });

  it('com 3 defensores são 3 zagueiros e nenhum lateral', () => {
    expect(formationSlots('3-4-3')).toMatchObject({ LAT: 0, ZAG: 3, MEI: 4, ATA: 3 });
    expect(formationSlots('3-5-2')).toMatchObject({ LAT: 0, ZAG: 3, MEI: 5, ATA: 2 });
  });

  it('com 4 defensores são 2 laterais e 2 zagueiros', () => {
    expect(formationSlots('4-3-3')).toMatchObject({ LAT: 2, ZAG: 2, MEI: 3, ATA: 3 });
    expect(formationSlots('4-4-2')).toMatchObject({ LAT: 2, ZAG: 2, MEI: 4, ATA: 2 });
    expect(formationSlots('4-5-1')).toMatchObject({ LAT: 2, ZAG: 2, MEI: 5, ATA: 1 });
  });

  it('com 5 defensores são 2 laterais e 3 zagueiros', () => {
    expect(formationSlots('5-3-2')).toMatchObject({ LAT: 2, ZAG: 3, MEI: 3, ATA: 2 });
    expect(formationSlots('5-4-1')).toMatchObject({ LAT: 2, ZAG: 3, MEI: 4, ATA: 1 });
  });
});

describe('isFormation', () => {
  it('aceita só as 7 formações da seção 4', () => {
    expect(FORMATIONS).toHaveLength(7);
    expect(isFormation('4-3-3')).toBe(true);
    expect(isFormation('4-2-4')).toBe(false);
    expect(isFormation('3-6-1')).toBe(false);
    expect(isFormation('')).toBe(false);
  });
});
