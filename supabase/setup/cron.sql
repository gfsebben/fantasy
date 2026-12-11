-- Golaço FG · agendamentos do pg_cron (CLAUDE.md, seção 3). Rodar uma vez por projeto Supabase,
-- depois das migrações, como postgres (SQL editor ou psql). NÃO é migração: tem segredos do projeto.
--
-- Antes, grave no Vault (troque os valores; nunca commitar):
--   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
--   select vault.create_secret('<service role key>', 'service_role_key');
-- O script de deploy pode fazer isso com variáveis de ambiente.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Reagendar é idempotente: remove antes de criar.
select cron.unschedule(jobname) from cron.job where jobname in ('golaco-scoring-tick', 'golaco-send-push');

-- A cada minuto: fecha mercados vencidos, parciais ao vivo (ou replay) e consolidação após a janela.
select cron.schedule('golaco-scoring-tick', '* * * * *', $$select private.scoring_tick()$$);

-- A cada 5 minutos: avisos push (Edge Function send-push, da thread do app). Só se ela existir no projeto.
select cron.schedule(
  'golaco-send-push',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
    ),
    body := '{}'::jsonb
  )
  $$
);
