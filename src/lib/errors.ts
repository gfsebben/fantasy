// Mensagem de erro para o usuário, em português.
// Erros de regra do banco (P0001) já vêm escritos para o usuário; o resto vira mensagem genérica.

type MaybeError = { code?: string; message?: string; hint?: string; name?: string; status?: number } | null;

export function friendlyError(error: unknown): string {
  const e = (typeof error === 'object' ? error : null) as MaybeError;
  if (e?.code === 'P0001' && e.message) return e.message;
  const msg = e?.message ?? '';
  if (/network|fetch|Failed to fetch|timed? ?out/i.test(msg)) {
    return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  }
  if (/Token has expired or is invalid|otp_expired|invalid.*otp/i.test(msg)) {
    return 'Código inválido ou vencido. Peça um novo código.';
  }
  if (/rate limit|too many|security purposes/i.test(msg)) {
    return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
  }
  if (/Invalid login credentials/i.test(msg)) {
    return 'Usuário ou senha incorretos.';
  }
  if (/invalid.*email|Unable to validate email/i.test(msg)) {
    return 'Confira o e-mail digitado.';
  }
  return 'Algo deu errado. Tente de novo em instantes.';
}

/** O banco recusou porque o mercado fechou (hint definido nas migrações). */
export function isMarketClosedError(error: unknown): boolean {
  const e = (typeof error === 'object' ? error : null) as MaybeError;
  return e?.hint === 'market_closed';
}
