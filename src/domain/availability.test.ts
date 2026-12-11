import { describe, expect, it } from 'vitest';

import { availabilityBadge, lineupAvailabilityAlert } from './availability';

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
