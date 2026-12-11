# Golaço FG

Fantasy game do Brasileirão. Plano, regras e roteiro em [CLAUDE.md](CLAUDE.md).

## Requisitos

- Node 22+
- Docker (para o Supabase local)

## Primeiros passos

```bash
npm install
cp .env.example .env          # preencha com os dados do `npm run db:start`
npm run db:start              # sobe o Supabase local e aplica as migrações
npm start                     # app (Expo)
```

## Comandos

| Comando | O que faz |
|---|---|
| `npm run typecheck` | TypeScript estrito |
| `npm test` | Vitest (regras de jogo e código puro) |
| `npm run db:reset` | Recria o banco local a partir das migrações |
| `npm run test-env:replay -- --data <pasta> [--dry-run] [--reset]` | Monta o ambiente de testes com 2026 reproduzido em ritmo acelerado (ver `docs/ambiente-de-testes.md`) |
| `npm run replay -- --data <pasta>` | Passa a temporada 2026 inteira pelo pipeline do banco (scouts → pontuação → preços) em memória |
| `npm run simulate -- --data <pasta>` | Roda a temporada inteira com os JSONs de jogos da Sportmonks (`<pasta>/fixtures/*.json`) e gera o relatório de calibração (`--out relatorio.md`, `--sg-min-minutes N`) |
| `npm run deploy:test` | Sobe o ambiente de testes (Supabase + versão web pública no EAS Hosting). Ver `docs/deploy-testes.md` |
| `npm run db:test:plain` | Aplica as migrações num Postgres comum (sem Docker) e roda as verificações de RLS e da trava de mercado. Use `DATABASE_URL=...` |

## Estrutura

```
src/app/            telas (Expo Router): entrar, código, criar time, abas Início/Mercado/Escalação/Perfil
src/components/     peças visuais (cabeçalho, distintivo de clube, botões, folha de ações)
src/lib/            Supabase, login, estado do jogo, rascunho da escalação
src/theme/          tokens de design (Direção A · Arquibancada)
src/domain/         regras de jogo puras, com testes
src/domain/game/    motor de pontuação: scouts, capitão, banco, reserva de luxo, técnico, valorização
scripts/            simulação da temporada (calibração da tabela e da valorização)
supabase/migrations esquema do banco (núcleo da seção 8 + RLS + pontuação 2027)
supabase/functions  Edge Functions: import-sportmonks (calendário, clubes, jogadores) e score-round (parciais, consolidação, preços)
```

## Segredos

Nada de segredo no repositório. `.env` está no `.gitignore`. A chave da Sportmonks e a
`service_role` só existem no servidor (`supabase secrets set`), nunca no app.

## Ao criar tabelas novas

O Supabase dá permissão total a `anon` e `authenticated` em tabelas novas do schema `public`.
Toda migração que cria tabela deve ligar o RLS e ajustar os `grant`s de coluna, como em
`supabase/migrations/20261210190100_security.sql`.
