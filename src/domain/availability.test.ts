import { describe, expect, it } from 'vitest';

import { availabilityBadge, availabilityRank, lineupAvailabilityAlert } from './availability';

describe('availabilityBadge', () => {
  it('sem informação não mostra selo', () => {
    expect(availabilityBadge(null)).toBeNull();
  });
  it('provável e titular confirmado', () => {
    expect(availabilityBadge('probable', 'expected_lineup')?.label).toBe('Provável');
    expect(availabilityBadge('probable', 'official_lineup')?.label).toBe('Titular');
  });
  it('reserva fora da lista mostra o motivo', () => {
    expect(availabilityBadge('reserve', 'predicted_lineup', 'fora da lista')).toEqual({
      label: 'Reserva',
      tone: 'neutral',
      description: 'Deve começar no banco (fora da lista)',
    });
  });
  it('machucado e suspenso', () => {
    expect(availabilityBadge('injured', 'sidelined', 'volta prevista 15/02')?.description).toBe('Machucado (volta prevista 15/02)');
    expect(availabilityBadge('suspended', 'sidelined', 'cartão vermelho')).toMatchObject({ label: 'Suspenso', tone: 'warning' });
  });
});

describe('lineupAvailabilityAlert', () => {
  it('lista machucados e suspensos', () => {
    expect(
      lineupAvailabilityAlert([
        { name: 'Ana', availability: 'injured' },
        { name: 'Bia', availability: 'probable' },
        { name: 'Caio', availability: 'suspended' },
        { name: 'Davi', availability: 'injured' },
      ]),
    ).toBe('Atenção: Ana está machucado, Caio está suspenso e Davi está machucado.');
  });
  it('sem problema, sem aviso', () => {
    expect(lineupAvailabilityAlert([{ name: 'Bia', availability: 'reserve' }, { name: 'Eva', availability: null }])).toBeNull();
  });
});

describe('dúvida', () => {
  it('selo próprio', () => {
    expect(availabilityBadge('doubtful', 'sidelined')).toEqual({ label: 'Dúvida', tone: 'caution', description: 'Em dúvida para o jogo' });
  });
});

describe('availabilityRank', () => {
  it('titular, provável, dúvida, reserva, machucado, suspenso, sem informação', () => {
    const list = [
      { s: null, src: null },
      { s: 'suspended', src: 'sidelined' },
      { s: 'reserve', src: 'expected_lineup' },
      { s: 'probable', src: 'expected_lineup' },
      { s: 'injured', src: 'sidelined' },
      { s: 'doubtful', src: 'sidelined' },
      { s: 'probable', src: 'official_lineup' },
    ] as const;
    const sorted = [...list].sort((a, b) => availabilityRank(a.s, a.src) - availabilityRank(b.s, b.src));
    expect(sorted.map((x) => `${x.s}:${x.src}`)).toEqual([
      'probable:official_lineup',
      'probable:expected_lineup',
      'doubtful:sidelined',
      'reserve:expected_lineup',
      'injured:sidelined',
      'suspended:sidelined',
      'null:null',
    ]);
  });
});
