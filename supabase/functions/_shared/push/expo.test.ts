import { describe, expect, it } from 'vitest';

import { chunk, sendExpoPush, toExpoMessage, type OutboxRow } from './expo.ts';

const row = (i: number, kind = 'market_closing'): OutboxRow => ({
  user_id: `u${i}`,
  token: `ExponentPushToken[${i}]`,
  kind,
  title: 'Mercado fecha em breve',
  body: 'Rodada 1: última chance.',
  url: '/escalacao',
});

describe('envio pelo Expo Push', () => {
  it('monta a mensagem com o link para o app e prioridade', () => {
    expect(toExpoMessage(row(1))).toMatchObject({
      to: 'ExponentPushToken[1]',
      priority: 'high',
      channelId: 'avisos',
      data: { url: '/escalacao', kind: 'market_closing' },
    });
    expect(toExpoMessage(row(1, 'round_result')).priority).toBe('default');
  });

  it('divide em lotes de 100', () => {
    expect(chunk(Array.from({ length: 250 }, (_, i) => i), 100).map((c) => c.length)).toEqual([100, 100, 50]);
  });

  it('conta enviados e separa tokens de aparelhos que saíram', async () => {
    const calls: number[] = [];
    const fakeFetch = (async (_url: string, init: { body: string }) => {
      const batch = JSON.parse(init.body) as unknown[];
      calls.push(batch.length);
      const data = batch.map((_, i) =>
        i === 0
          ? { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } }
          : { status: 'ok', id: String(i) },
      );
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;
    const rows = Array.from({ length: 150 }, (_, i) => row(i));
    const result = await sendExpoPush(rows, { fetchImpl: fakeFetch, accessToken: 'x' });
    expect(calls).toEqual([100, 50]);
    expect(result.sent).toBe(148);
    expect(result.failed).toBe(2);
    expect(result.invalidTokens).toEqual(['ExponentPushToken[0]', 'ExponentPushToken[100]']);
  });

  it('falha de rede conta como não enviado, sem apagar token', async () => {
    const failing = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const result = await sendExpoPush([row(1)], { fetchImpl: failing });
    expect(result).toEqual({ sent: 0, failed: 1, invalidTokens: [] });
  });
});
