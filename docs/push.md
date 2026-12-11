# Avisos push

Três avisos no MVP (CLAUDE.md, seção 1, item 10):

| Aviso | Quando | Abre |
|---|---|---|
| Mercado fecha em breve | 1 hora antes do fechamento (`seasons.push_config.market_closing_before`). Texto diferente para quem ainda não escalou | Escalação |
| Gol/assistência do seu capitão | a cada gol e assistência do capitão durante a rodada (parcial) | Escalação |
| Rodada encerrada | quando a rodada é consolidada e o time tem pontuação final | Ligas |

## Como funciona

1. O app pede permissão depois que a pessoa salva a escalação pela primeira vez (ou em Perfil › Avisos) e registra o aparelho com `register_push_token()`. Se o aparelho trocar de conta, o token passa para a conta nova. Ao sair da conta, o token é apagado.
2. O banco monta a fila em `private.push_outbox()`: só avisos devidos agora, só para quem tem aparelho, sem repetir o que está em `push_log`.
3. A Edge Function `send-push` chama `claim_push_outbox()`, que marca como enviado e devolve as mensagens com os tokens na mesma transação (cada aviso sai no máximo uma vez), envia pelo Expo Push em lotes de 100 e apaga tokens de aparelhos que desinstalaram o app.

## O que configurar

- **Projeto EAS**: `npx eas-cli init` grava `extra.eas.projectId` no `app.json`. Sem ele o app não gera token (Perfil mostra que os avisos não estão disponíveis).
- **iPhone**: no primeiro `eas build`, deixar o EAS criar a chave de push da Apple (APNs) na conta de desenvolvedor.
- **Android**: criar o app no Firebase, baixar o `google-services.json` e subir a chave FCM v1 no EAS (`eas credentials`).
- **Agendamento** (pg_cron + pg_net, no SQL Editor do Supabase, uma vez):

```sql
-- Guarde a URL do projeto e a service role no Vault antes:
-- select vault.create_secret('https://<projeto>.supabase.co', 'project_url');
-- select vault.create_secret('<service_role_key>', 'service_role_key');
select cron.schedule('golaco-send-push', '*/5 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
    ),
    body := '{}'::jsonb
  );
$$);
```

Durante os jogos dá para baixar para 1 minuto, para o aviso do capitão chegar mais rápido.
