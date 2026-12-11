// Formatação de números para o usuário (pt-BR), sem depender do Intl do aparelho.

/** Moeda virtual do jogo (CLAUDE.md, seção 7). */
export const currency = { name: 'Ginga', plural: 'gingas', symbol: 'G$' } as const;

const MINUS = '−'; // sinal de menos tipográfico, como no design

function toBR(value: number, decimals: number): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [int = '0', dec] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return dec ? `${grouped},${dec}` : grouped;
}

/** 1234.5 → "1.234,50"; -0.48 → "−0,48". */
export function formatNumber(value: number, decimals = 2): string {
  const body = toBR(value, decimals);
  return value < 0 && Number(body.replace(/\./g, '').replace(',', '.')) !== 0 ? `${MINUS}${body}` : body;
}

/** 18.4 → "G$ 18,40". */
export function formatGinga(value: number): string {
  return `${currency.symbol} ${formatNumber(value)}`;
}

/** Variação de preço com sinal: 1.22 → "+1,22"; -0.48 → "−0,48"; 0 → "0,00". */
export function formatVariation(value: number): string {
  const body = formatNumber(value);
  return value > 0 && body !== '0,00' ? `+${body}` : body;
}

/** Pontos: 74.32 → "74,32". */
export function formatPoints(value: number): string {
  return formatNumber(value);
}

/**
 * Tempo até o fechamento do mercado, curto: "2d 04h", "3h 15min", "12min", "menos de 1min".
 * Retorna null se o prazo já passou.
 */
export function formatCountdown(ms: number): string | null {
  if (ms <= 0) return null;
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'menos de 1min';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${String(hours).padStart(2, '0')}h`;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}min`;
  return `${mins}min`;
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Data e hora no fuso de Brasília: "sáb, 30/01 às 15h30". */
export function formatDateTimeBR(iso: string): string {
  // Brasília não tem horário de verão desde 2019: UTC−3 fixo.
  const d = new Date(new Date(iso).getTime() - 3 * 3600 * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return `${WEEKDAYS[d.getUTCDay()]}, ${dd}/${mm} às ${hh}h${mi}`;
}
