// Pontos e preços têm 2 casas decimais (numeric(_, 2) no banco).
// Toda soma é feita em centésimos inteiros para não acumular erro de ponto flutuante.

/** Converte para centésimos inteiros (arredondando metade para longe do zero). */
export function toCents(value: number): number {
  const scaled = Math.abs(value) * 100;
  // Corrige representações como 1.005 * 100 = 100.49999...
  const rounded = Math.round(scaled + 1e-9);
  return value < 0 ? -rounded : rounded;
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** Arredonda para 2 casas decimais. */
export function round2(value: number): number {
  return fromCents(toCents(value));
}

/** Soma valores com 2 casas sem erro de ponto flutuante. */
export function sum2(values: readonly number[]): number {
  let cents = 0;
  for (const value of values) cents += toCents(value);
  return fromCents(cents);
}

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let total = 0;
  for (const value of values) total += value;
  return total / values.length;
}
