import { describe, expect, it } from 'vitest';

import {
  formatCountdown,
  formatDateTimeBR,
  formatDateTimeInputBR,
  formatGinga,
  formatNumber,
  formatPoints,
  formatVariation,
  parseDateTimeBR,
} from './format';

describe('format', () => {
  it('formata gingas no padrão brasileiro', () => {
    expect(formatGinga(18.4)).toBe('G$ 18,40');
    expect(formatGinga(100)).toBe('G$ 100,00');
    expect(formatGinga(1234.5)).toBe('G$ 1.234,50');
    expect(formatGinga(0)).toBe('G$ 0,00');
  });

  it('variação com sinal e menos tipográfico', () => {
    expect(formatVariation(1.22)).toBe('+1,22');
    expect(formatVariation(-0.48)).toBe('−0,48');
    expect(formatVariation(0)).toBe('0,00');
    expect(formatVariation(-0.001)).toBe('0,00');
  });

  it('pontos e números', () => {
    expect(formatPoints(74.32)).toBe('74,32');
    expect(formatNumber(-3, 1)).toBe('−3,0');
    expect(formatNumber(5.25, 1)).toBe('5,3');
  });

  it('contagem regressiva curta', () => {
    const min = 60_000;
    expect(formatCountdown(0)).toBeNull();
    expect(formatCountdown(30_000)).toBe('menos de 1min');
    expect(formatCountdown(12 * min)).toBe('12min');
    expect(formatCountdown(195 * min)).toBe('3h 15min');
    expect(formatCountdown((2 * 1440 + 4 * 60 + 30) * min)).toBe('2d 04h');
  });

  it('data e hora em Brasília', () => {
    // 27/01/2027 é quarta-feira; 22h30 UTC = 19h30 em Brasília.
    expect(formatDateTimeBR('2027-01-27T22:30:00Z')).toBe('qua, 27/01 às 19h30');
    // Meia-noite UTC ainda é o dia anterior em Brasília.
    expect(formatDateTimeBR('2027-01-28T01:00:00Z')).toBe('qua, 27/01 às 22h00');
  });
});

describe('datas editáveis (Brasília)', () => {
  it('formata para o campo', () => {
    expect(formatDateTimeInputBR('2027-01-27T22:30:00Z')).toBe('27/01/2027 19:30');
    expect(formatDateTimeInputBR('2027-02-01T02:15:00Z')).toBe('31/01/2027 23:15');
  });

  it('lê com e sem ano, com ":" ou "h"', () => {
    expect(parseDateTimeBR('27/01/2027 19:30', '2026-12-10T00:00:00Z')).toBe('2027-01-27T22:30:00.000Z');
    expect(parseDateTimeBR('27/01 19h30', '2027-01-20T12:00:00Z')).toBe('2027-01-27T22:30:00.000Z');
    expect(parseDateTimeBR(' 31/01/2027 23:15 ', '2027-01-01T00:00:00Z')).toBe('2027-02-01T02:15:00.000Z');
  });

  it('volta o mesmo valor que formatou', () => {
    const iso = '2027-03-05T00:05:00.000Z';
    expect(parseDateTimeBR(formatDateTimeInputBR(iso), iso)).toBe(iso);
  });

  it('recusa datas inválidas', () => {
    expect(parseDateTimeBR('31/02/2027 10:00', '2027-01-01T00:00:00Z')).toBeNull();
    expect(parseDateTimeBR('27/01/2027 24:00', '2027-01-01T00:00:00Z')).toBeNull();
    expect(parseDateTimeBR('amanhã', '2027-01-01T00:00:00Z')).toBeNull();
  });
});
