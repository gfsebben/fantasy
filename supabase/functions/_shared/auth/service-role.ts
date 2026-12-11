// Quem pode chamar as Edge Functions internas (send-push, score-round): só a service_role, que é como
// o pg_cron chama (pg_net, com a chave guardada no Vault).
//
// Projetos Supabase novos têm duas chaves de servidor: a service_role legada (JWT, a que fica no Vault
// e o gateway aceita) e a chave secreta nova (sb_secret_...), que pode ser o valor de
// SUPABASE_SERVICE_ROLE_KEY dentro da função. Por isso aceitamos:
//   1. o valor exato de SUPABASE_SERVICE_ROLE_KEY; ou
//   2. um JWT com role = service_role. A assinatura já foi conferida pelo gateway (verify_jwt ligado,
//      fixado em supabase/config.jsonc). Nunca publicar estas funções com --no-verify-jwt.

/** Lê a claim `role` de um JWT sem conferir a assinatura (o gateway já conferiu). */
export function jwtRole(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload: unknown = JSON.parse(atob(padded));
    if (payload && typeof payload === 'object' && 'role' in payload && typeof payload.role === 'string') {
      return payload.role;
    }
    return null;
  } catch {
    return null;
  }
}

export function isServiceRoleRequest(request: Request, serviceRoleKey: string | undefined): boolean {
  const header = request.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (!token) return false;
  if (serviceRoleKey && token === serviceRoleKey) return true;
  return jwtRole(token) === 'service_role';
}
