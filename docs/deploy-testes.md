# Ambiente de testes: Supabase + versão web pública

Um comando sobe tudo num projeto Supabase de **testes** e publica a versão web num link do Expo
(EAS Hosting), para testar no navegador do celular sem instalar nada.

```bash
cp .env.deploy.example .env.deploy   # preencha SUPABASE_ACCESS_TOKEN e SUPABASE_PROJECT_REF
npm run deploy:test -- --replay-data <pasta 648_26763>
```

Nunca aponte isto para a produção.

## O que você precisa (uma vez)

1. **Supabase** (supabase.com, plano grátis): criar o projeto de testes (região São Paulo).
   - `SUPABASE_PROJECT_REF`: Project Settings > General > Project ID.
   - `SUPABASE_ACCESS_TOKEN`: Account > Access Tokens > Generate new token.
   - Se a CLI pedir a senha do banco, preencha também `SUPABASE_DB_PASSWORD`.
2. **Expo** (expo.dev, plano grátis): criar a conta e rodar `npx eas-cli login` uma vez
   (ou colocar `EXPO_TOKEN` no `.env.deploy`).
3. Node 20 ou mais novo. Não precisa de Docker.

## O que o script faz

| Passo | Como |
|---|---|
| Liga o repositório ao projeto | `supabase link` |
| Migrações | `supabase db push --remote` |
| Edge Functions (todas: importador, score-round, send-push) | `supabase functions deploy --use-api` (sem Docker) |
| Segredos das funções (opcionais) | `SPORTMONKS_API_TOKEN`, `EXPO_ACCESS_TOKEN` via `supabase secrets set` |
| Vault (`project_url`, `service_role_key`) | SQL pela CLI; as chaves são lidas do projeto, você não copia nada |
| Rotinas pg_cron (mercado, parciais, consolidação, avisos) | roda `supabase/setup/cron.sql` |
| Login por código de 6 dígitos | API de gestão: modelo de e-mail `supabase/templates/email-code.html`, site e redirecionamentos |
| Temporada de testes (replay de 2026) | `npm run test-env:replay` com `--replay-data` (opcional: `--replay-start <ISO>`, `--replay-reset`). Ver `docs/ambiente-de-testes.md` |
| Versão web | `expo export --platform web` com a URL e a chave pública do projeto, depois `eas deploy --prod` |

Na primeira vez, o script cria o projeto no Expo e grava o `projectId` no `app.json`:
faça commit dessa mudança (os avisos push no celular também usam esse id).

O link fica em `https://golaco-fg-testes.expo.app` (troque com `EAS_DEV_DOMAIN`). Os convites de liga
saem com esse endereço.

### Opções

- `--only supabase` ou `--only web`: só uma das partes (por exemplo, republicar a web depois de mudar telas).
- `--test-user <usuario ou e-mail>` (com `TEST_USER_PASSWORD` no ambiente): cria ou atualiza uma conta com senha, já admin. A versão web de testes mostra "Entrar com senha" (`EXPO_PUBLIC_TEST_LOGIN=1`); a de produção não.
- `--admin voce@exemplo.com`: dá acesso às telas de admin. A conta precisa existir: entre no app uma vez antes.
- Pode rodar quantas vezes quiser: tudo é idempotente.

## O que continua manual

- **Login com Google e Apple**: chaves nos consoles do Google e da Apple, depois no painel do Supabase
  (passo a passo em `docs/app-login-e-contas.md`). Sem isso, o login por código de e-mail já funciona.
- **E-mails (código de 6 dígitos)**: no plano grátis o Supabase só deixa trocar o modelo de e-mail com
  um SMTP próprio (Authentication > SMTP Settings; o Resend tem plano grátis). Sem isso, o script avisa e
  segue: o e-mail sai com o modelo padrão (link) e com limite baixo por hora. Depois de configurar o SMTP,
  rode `npm run deploy:test -- --only supabase` de novo.
- **Avisos push na web**: não existem; teste push só no app instalado (EAS Build).

## Por que `web.output: "server"`

Com `single`, o link `/convite/<código>` daria 404 ao abrir direto. Com `server`, o EAS Hosting
entende as rotas dinâmicas (`/convite/[codigo]`, `/liga/[id]`). Na exportação, as páginas são
pré-geradas no Node; por isso `src/lib/supabase.ts` não guarda sessão quando não há `window`.
