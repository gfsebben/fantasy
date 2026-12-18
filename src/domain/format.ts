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

/** "27/01/2027 19:30" no horário de Brasília (para campos editáveis). */
export function formatDateTimeInputBR(iso: string): string {
  const d = new Date(new Date(iso).getTime() - 3 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/**
 * Lê "27/01/2027 19:30", "27/01 19:30" ou "27/01 19h30" (horário de Brasília) e devolve ISO em UTC.
 * Sem ano, usa o ano de `referenceIso`. Retorna null se a data não existir.
 */
export function parseDateTimeBR(input: string, referenceIso: string): string | null {
  const m = /^\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s+(\d{1,2})[:h](\d{2})\s*$/i.exec(input);
  if (!m) return null;
  const [, dd, mm, yyyy, hh, mi] = m;
  const year = yyyy ? Number(yyyy) : new Date(new Date(referenceIso).getTime() - 3 * 3600 * 1000).getUTCFullYear();
  const day = Number(dd);
  const month = Number(mm);
  const hour = Number(hh);
  const minute = Number(mi);
  if (month < 1 || month > 12 || hour > 23 || minute > 59) return null;
  const utc = Date.UTC(year, month - 1, day, hour + 3, minute);
  const check = new Date(utc - 3 * 3600 * 1000);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
  return new Date(utc).toISOString();
}

/** "qua 27/01 19h30" (Brasília), curto para caber embaixo do nome do jogador. */
export function formatDateTimeShortBR(iso: string): string {
  const d = new Date(new Date(iso).getTime() - 3 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${WEEKDAYS[d.getUTCDay()]} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}h${p(d.getUTCMinutes())}`;
}
