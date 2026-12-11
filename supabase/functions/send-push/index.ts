// Avisos push (CLAUDE.md, seção 1, item 10): mercado fechando, capitão pontuou, resultado da rodada.
//
// POST {}  (sem corpo)
//   Pega a fila do banco com claim_push_outbox() (marca como enviado na mesma transação, então
//   cada aviso sai no máximo uma vez), envia pelo Expo Push e apaga tokens de aparelhos que saíram.
//
// Chamada pelo pg_cron a cada 5 minutos, com a service role. Ver docs/push.md.
// Segredo opcional: EXPO_ACCESS_TOKEN (se o "Enhanced Security for Push" estiver ligado no Expo).

import { createClient } from 'npm:@supabase/supabase-js@2';

import { isServiceRoleRequest } from '../_shared/auth/service-role.ts';
import { sendExpoPush, type OutboxRow } from '../_shared/push/expo.ts';

Deno.serve(async (request) => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (!isServiceRoleRequest(request, serviceKey)) {
    return Response.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });

  const { data, error } = await supabase.rpc('claim_push_outbox', { p_limit: 5000 });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const rows = (data ?? []) as OutboxRow[];
  if (rows.length === 0) return Response.json({ sent: 0, failed: 0, removed_tokens: 0 });

  const result = await sendExpoPush(rows, { accessToken: Deno.env.get('EXPO_ACCESS_TOKEN') ?? undefined });
  if (result.invalidTokens.length) {
    await supabase.from('push_tokens').delete().in('token', result.invalidTokens);
  }
  return Response.json({ sent: result.sent, failed: result.failed, removed_tokens: result.invalidTokens.length });
});
