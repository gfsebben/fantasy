// Status do jogador no mercado (provável, reserva, dúvida, machucado, suspenso): textos e filtros.
// Os dados vêm da view market_players (supabase/migrations/20261211100000_player_availability.sql).

export type Availability = 'probable' | 'reserve' | 'doubtful' | 'injured' | 'suspended';
export type AvailabilitySource = 'official_lineup' | 'expected_lineup' | 'predicted_lineup' | 'sidelined' | 'replay' | 'admin';

export type AvailabilityTone = 'ok' | 'neutral' | 'caution' | 'danger' | 'warning';

export const AVAILABILITY_FILTERS: { key: Availability; label: string; many: string }[] = [
  { key: 'probable', label: 'Prováveis', many: 'prováveis titulares' },
  { key: 'reserve', label: 'Reservas', many: 'reservas' },
  { key: 'doubtful', label: 'Dúvidas', many: 'jogadores em dúvida' },
  { key: 'injured', label: 'Machucados', many: 'machucados' },
  { key: 'suspended', label: 'Suspensos', many: 'suspensos' },
];

export interface AvailabilityBadge {
  label: string;
  tone: AvailabilityTone;
  /** Frase completa para leitor de tela e detalhe. */
  description: string;
}

/** Selo do jogador. Nulo quando não há informação. */
export function availabilityBadge(
  status: Availability | null | undefined,
  source?: AvailabilitySource | null,
  reason?: string | null,
): AvailabilityBadge | null {
  if (!status) return null;
  const official = source === 'official_lineup';
  const detail = reason ? ` (${reason})` : '';
  switch (status) {
    case 'probable':
      return official
        ? { label: 'Titular', tone: 'ok', description: 'Titular confirmado na escalação oficial' }
        : { label: 'Provável', tone: 'ok', description: 'Provável titular' };
    case 'reserve':
      return official
        ? { label: 'Banco', tone: 'neutral', description: `Começa no banco na escalação oficial${detail}` }
        : { label: 'Reserva', tone: 'neutral', description: `Deve começar no banco${detail}` };
    case 'doubtful':
      return { label: 'Dúvida', tone: 'caution', description: `Em dúvida para o jogo${detail}` };
    case 'injured':
      return { label: 'Machucado', tone: 'danger', description: `Machucado${detail}` };
    case 'suspended':
      return { label: 'Suspenso', tone: 'warning', description: `Suspenso${detail}` };
  }
}

/**
 * Aviso da escalação: titulares e reservas machucados ou suspensos.
 * Ex.: "Atenção: Fulano está machucado e Beltrano está suspenso."
 */
export function lineupAvailabilityAlert(players: { name: string; availability: Availability | null | undefined }[]): string | null {
  const out = players.filter((p) => p.availability === 'injured' || p.availability === 'suspended');
  if (!out.length) return null;
  const parts = out.map((p) => `${p.name} está ${p.availability === 'injured' ? 'machucado' : 'suspenso'}`);
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`;
  return `Atenção: ${list}.`;
}

const STATUS_ORDER: Record<Availability, number> = { probable: 1, doubtful: 2, reserve: 3, injured: 4, suspended: 5 };

/** Ordem "por status": titular confirmado, provável, dúvida, reserva, machucado, suspenso, sem informação. */
export function availabilityRank(status: Availability | null | undefined, source?: AvailabilitySource | null): number {
  if (!status) return 9;
  return status === 'probable' && source === 'official_lineup' ? 0 : STATUS_ORDER[status];
}
