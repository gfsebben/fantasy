# Ambiente de testes: o Brasileirão 2026 jogado de novo

Para o Gabriel e os amigos testarem o Golaço FG com rodadas de verdade antes de 27/01/2027: escalar com o
mercado aberto, ver as parciais andarem, receber a pontuação final, ver preços e patrimônio mudarem e
disputar ligas. Os jogos são os de 2026 (dados reais da Sportmonks), reproduzidos em ritmo acelerado,
com as regras de 2027. **Usar só num projeto Supabase de testes, nunca no de produção.**

## Como funciona

- A temporada 2026 vira a temporada corrente com `seasons.data_source = 'replay'`.
- Cada rodada começa `--round-every-hours` depois da anterior (padrão: 1 por dia). Os jogos da rodada
  são espaçados de `--match-gap-minutes` (15) e cada um dura `--match-minutes` (20) minutos reais.
- Durante o jogo, as estatísticas aparecem proporcionalmente ao tempo jogado (não é o lance a lance
  real, mas as parciais andam). No apito final, o jogo tem os números reais de 2026.
- Tudo o mais é o fluxo de produção: o mercado fecha 30 min antes do 1º jogo, a rodada consolida
  `--consolidation-minutes` (15) depois do último jogo, os preços e o patrimônio mudam e o mercado da
  próxima rodada abre sozinho.
- Os preços iniciais são as médias de 2026 com a tabela de 2027 (no replay, quem escala "sabe o futuro"
  dos preços; para teste, tudo bem).

## Passo a passo (uma vez por projeto)

1. `supabase link --project-ref <ref>` e `supabase db push` (aplica as migrações).
2. Deploy das Edge Functions: `supabase functions deploy score-round` e `import-sportmonks` (e as do app).
   O replay não usa a Sportmonks; mesmo assim, para a produção a chave fica só em
   `supabase secrets set SPORTMONKS_API_TOKEN=...`.
3. No SQL editor (ou psql), gravar no Vault a URL e a service role e rodar `supabase/setup/cron.sql`:
   ```sql
   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
   select vault.create_secret('<service role key>', 'service_role_key');
   ```
4. Montar a temporada (no PC, com a pasta completa do dump, que tem elencos e técnicos):
   ```
   set SUPABASE_URL=https://<ref>.supabase.co
   set SUPABASE_SERVICE_ROLE_KEY=<service role key>
   npm run test-env:replay -- --data C:\Fantasy\data\sportmonks\648_26763 --start 2026-12-14T19:00:00-03:00
   ```
   Para conferir antes sem gravar nada: `--dry-run`. Para recomeçar do zero: `--reset`.

## Ritmos úteis

| Objetivo | Opções |
|---|---|
| Uma rodada por dia, jogos à noite (padrão) | `--round-every-hours 24 --match-minutes 20` |
| Teste rápido numa tarde | `--round-every-hours 3 --match-gap-minutes 5 --match-minutes 10 --close-minutes 15 --consolidation-minutes 5` |
