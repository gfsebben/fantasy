// Envio pelo Expo Push (https://exp.host/--/api/v2/push/send). Funções puras + um envio com fetch
// injetável, para testar sem rede. Usado pela Edge Function send-push.

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** O Expo aceita até 100 mensagens por requisição. */
export const EXPO_BATCH = 100;

export type OutboxRow = {
  user_id: string;
  token: string;
  kind: string;
  title: string;
  body: string;
  url: string | null;
};

export type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  priority: 'high' | 'default';
  channelId: string;
  data: { url: string | null; kind: string };
};

type ExpoTicket = { status: 'ok'; id: string } | { status: 'error'; message: string; details?: { error?: string } };

export function toExpoMessage(row: OutboxRow): ExpoMessage {
  return {
    to: row.token,
    title: row.title,
    body: row.body,
    sound: 'default',
    // Mercado fechando e capitão são urgentes; resultado pode esperar.
    priority: row.kind === 'round_result' ? 'default' : 'high',
    channelId: 'avisos',
    data: { url: row.url, kind: row.kind },
  };
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type SendResult = { sent: number; failed: number; invalidTokens: string[] };

/** Envia em lotes de 100. Tokens com DeviceNotRegistered voltam em invalidTokens para apagar. */
export async function sendExpoPush(
  rows: readonly OutboxRow[],
  options: { accessToken?: string; fetchImpl?: typeof fetch } = {},
): Promise<SendResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const result: SendResult = { sent: 0, failed: 0, invalidTokens: [] };
  for (const batch of chunk(rows.map(toExpoMessage), EXPO_BATCH)) {
    const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
    if (options.accessToken) headers.authorization = `Bearer ${options.accessToken}`;
    let tickets: ExpoTicket[] = [];
    try {
      const response = await doFetch(EXPO_PUSH_URL, { method: 'POST', headers, body: JSON.stringify(batch) });
      const json = (await response.json()) as { data?: ExpoTicket[] };
      tickets = response.ok && Array.isArray(json.data) ? json.data : [];
    } catch {
      tickets = [];
    }
    batch.forEach((message, i) => {
      const ticket = tickets[i];
      if (ticket?.status === 'ok') {
        result.sent += 1;
        return;
      }
      result.failed += 1;
      if (ticket?.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
        result.invalidTokens.push(message.to);
      }
    });
  }
  return result;
}
