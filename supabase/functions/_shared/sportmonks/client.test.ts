import { describe, expect, it } from 'vitest';

import { SportmonksClient } from './client';

function fakeFetch(pages: Record<string, unknown>) {
  const calls: { url: string; auth: string }[] = [];
  const fn = async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, auth: init.headers.Authorization! });
    const u = new URL(url);
    const key = `${u.pathname}#${u.searchParams.get('page') ?? ''}`;
    const body = pages[key] ?? { message: 'not found' };
    return { ok: true, status: 200, json: async () => body };
  };
  return { fn, calls };
}

describe('SportmonksClient', () => {
  it('pagina até has_more = false e manda o token só no header', async () => {
    const { fn, calls } = fakeFetch({
      '/v3/football/fixtures#1': { data: [{ id: 1 }], pagination: { has_more: true } },
      '/v3/football/fixtures#2': { data: [{ id: 2 }], pagination: { has_more: false } },
    });
    const api = new SportmonksClient('segredo', fn);
    expect(await api.getAll('/football/fixtures')).toEqual([{ id: 1 }, { id: 2 }]);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.auth === 'segredo' && !c.url.includes('segredo'))).toBe(true);
    expect(api.responses).toHaveLength(2);
  });

  it('200 sem "data" (liga fora do plano) vira erro, não lista vazia', async () => {
    const { fn } = fakeFetch({ '/v3/football/seasons/1#': { message: "You don't have access" } });
    const api = new SportmonksClient('t', fn);
    await expect(api.get('/football/seasons/1')).rejects.toThrow(/sem 'data'/);
  });
});
