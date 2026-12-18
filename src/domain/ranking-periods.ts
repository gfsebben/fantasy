// Filtros do ranking da liga (pedido do Gabriel, 13/12/2026): Geral, Turno, Returno, Mês e Última rodada.
// Os pontos vêm da função league_ranking_period (migração 20261213110000).

import { formatPoints } from './format';

export type RankingPeriod = 'season' | 'first_half' | 'second_half' | 'month' | 'round';

export const RANKING_PERIODS: { id: RankingPeriod; label: string }[] = [
  { id: 'season', label: 'Geral' },
  { id: 'first_half', label: 'Turno' },
  { id: 'second_half', label: 'Returno' },
  { id: 'month', label: 'Mês' },
  { id: 'round', label: 'Última rodada' },
];

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "2027-02-01" → "fevereiro"; com o ano: "fevereiro de 2027". */
export function monthLabel(isoDate: string, withYear = false): string {
  const [y, m] = isoDate.split('-');
  const name = MONTHS[Number(m) - 1] ?? isoDate;
  return withYear ? `${name} de ${y}` : name;
}

/** "fevereiro" → "Fev", para os chips. */
export function monthChip(isoDate: string): string {
  const name = monthLabel(isoDate);
  return name.charAt(0).toUpperCase() + name.slice(1, 3);
}

export type PeriodRow = {
  points: number | null;
  rounds_scored: number;
  live_points: number | null;
  from_round_number: number | null;
  round_number: number | null;
  round_live: boolean;
};

/** Texto pequeno sob os pontos de cada time no ranking da liga. */
export function periodRowSub(row: PeriodRow, period: RankingPeriod): string {
  if (period === 'round') {
    if (row.round_number === null) return 'sem rodada';
    if (row.points === null) return `rodada ${row.round_number} · não pontuou`;
    return `rodada ${row.round_number}${row.round_live ? ' · parcial' : ''}`;
  }
  if (row.round_live && row.live_points !== null) return `ao vivo ${signed(row.live_points)}`;
  const rounds = row.rounds_scored === 1 ? '1 rodada' : `${row.rounds_scored} rodadas`;
  const since = period === 'season' && row.from_round_number && row.from_round_number > 1 ? ` · desde a ${row.from_round_number}ª` : '';
  return rounds + since;
}

function signed(points: number): string {
  const text = formatPoints(points);
  return points > 0 ? `+${text}` : text;
}

/** Aviso sobre o período escolhido, quando ajuda a entender os números. */
export function periodNote(period: RankingPeriod, live: boolean, roundNumber: number | null): string | null {
  if (period === 'round') {
    return live && roundNumber !== null
      ? `Rodada ${roundNumber} ao vivo: pontuação parcial, muda até a consolidação.`
      : null;
  }
  return live ? 'Ranking com rodadas consolidadas. A parcial da rodada em andamento aparece ao lado de cada time.' : null;
}
