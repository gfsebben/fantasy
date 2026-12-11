/** Extrai o código de um link de convite colado (ou aceita o código puro). */
export function parseInviteInput(input: string): string | null {
  const text = input.trim();
  const fromLink = text.match(/convite\/([A-Za-z0-9_-]+)/);
  if (fromLink?.[1]) return fromLink[1];
  return /^[A-Za-z0-9_-]{4,64}$/.test(text) ? text : null;
}
