import { describe, expect, it } from 'vitest';

import { isServiceRoleRequest, jwtRole } from './service-role.ts';

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload: object) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.assinatura`;
const req = (auth?: string) => new Request('https://x.supabase.co/functions/v1/send-push', {
  method: 'POST',
  headers: auth ? { Authorization: auth } : {},
});

describe('chamada interna das Edge Functions', () => {
  it('lê a role do JWT', () => {
    expect(jwtRole(jwt({ role: 'service_role', iss: 'supabase' }))).toBe('service_role');
    expect(jwtRole(jwt({ role: 'anon' }))).toBe('anon');
    expect(jwtRole('sb_secret_abc')).toBeNull();
    expect(jwtRole('a.%%%.c')).toBeNull();
  });

  it('aceita a chave do ambiente ou o JWT da service_role (projeto novo com chave secreta nova)', () => {
    expect(isServiceRoleRequest(req('Bearer sb_secret_abc'), 'sb_secret_abc')).toBe(true);
    expect(isServiceRoleRequest(req(`Bearer ${jwt({ role: 'service_role' })}`), 'sb_secret_abc')).toBe(true);
  });

  it('recusa anon, usuário logado, sem cabeçalho ou chave errada', () => {
    expect(isServiceRoleRequest(req(`Bearer ${jwt({ role: 'anon' })}`), 'k')).toBe(false);
    expect(isServiceRoleRequest(req(`Bearer ${jwt({ role: 'authenticated', sub: 'u1' })}`), 'k')).toBe(false);
    expect(isServiceRoleRequest(req(), 'k')).toBe(false);
    expect(isServiceRoleRequest(req('Bearer outra'), 'k')).toBe(false);
    expect(isServiceRoleRequest(req('Basic k'), 'k')).toBe(false);
  });
});
