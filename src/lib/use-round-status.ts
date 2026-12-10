import { formatCountdown, formatDateTimeBR } from '@/domain/format';

import { useGameState, useServerNow } from './game-state';

export type RoundStatusView = {
  /** Selo curto para o cabeçalho: "Fecha em 2d 04h", "Mercado fechado". */
  chip: string;
  /** Frase completa para cartões. */
  detail: string;
  marketOpen: boolean;
};

/** Situação da rodada da vez pelo relógio do servidor. */
export function useRoundStatus(): RoundStatusView | null {
  const { state } = useGameState();
  const now = useServerNow(15_000);
  const round = state?.round;
  if (!round) return null;

  const closesAt = round.market_closes_at ? new Date(round.market_closes_at).getTime() : null;
  const open = round.status === 'market_open' && closesAt !== null && now < closesAt;

  if (open && closesAt !== null && round.market_closes_at) {
    const left = formatCountdown(closesAt - now) ?? 'agora';
    return {
      chip: `Fecha em ${left}`,
      detail: `Mercado aberto até ${formatDateTimeBR(round.market_closes_at)} (horário de Brasília).`,
      marketOpen: true,
    };
  }
  if (round.status === 'market_open' || round.status === 'market_closed') {
    return {
      chip: 'Mercado fechado',
      detail: `Rodada ${round.number} em andamento. A pontuação ao vivo é parcial até a consolidação.`,
      marketOpen: false,
    };
  }
  if (round.status === 'consolidated') {
    return { chip: 'Rodada encerrada', detail: `Rodada ${round.number} consolidada.`, marketOpen: false };
  }
  return {
    chip: 'Em breve',
    detail: round.market_opens_at
      ? `O mercado da rodada ${round.number} abre ${formatDateTimeBR(round.market_opens_at)}.`
      : `O mercado da rodada ${round.number} abre em breve.`,
    marketOpen: false,
  };
}
