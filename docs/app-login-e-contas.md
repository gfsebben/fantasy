# Login, contas e exclusão (app)

O app entra de três jeitos, todos pelo Supabase Auth:

| Jeito | Onde aparece | Como funciona |
|---|---|---|
| Google | iPhone, Android e web | `signInWithOAuth` + navegador (`expo-web-browser`), fluxo PKCE; volta para `golacofg://entrar` |
| Apple | só iPhone/iPad | `expo-apple-authentication` + `signInWithIdToken`. **Obrigatório na App Store** porque oferecemos Google (diretriz 4.8) |
| E-mail | todos | código de 6 dígitos (`signInWithOtp` + `verifyOtp`), sem senha |

## O que configurar no painel do Supabase (produção)

1. **Authentication › URL Configuration**: Site URL = endereço da versão web; Redirect URLs inclui `golacofg://**` e o endereço web.
2. **Authentication › Providers › Google**: ligar, com o Client ID web e o segredo do Google Cloud (OAuth). Na tela de consentimento do Google, usar o nome "Golaço FG".
3. **Authentication › Providers › Apple**: ligar; em Client IDs, o bundle identifier do app iOS (quando for definido no `app.json`, chave `ios.bundleIdentifier`). Para o login nativo não precisa de segredo.
4. **Authentication › Email Templates**: nos modelos *Magic Link* e *Confirm signup*, usar o texto de `supabase/templates/email-code.html` (precisa ter `{{ .Token }}`; sem isso o e-mail chega com link em vez de código).
5. **SMTP próprio** (Authentication › SMTP): o envio padrão do Supabase tem limite baixo por hora; antes do lançamento, ligar um provedor de e-mail com o domínio do Golaço FG.

No ambiente local (`supabase/config.jsonc`) Google e Apple ficam desligados; o login por código funciona e os e-mails aparecem no Inbucket/Mailpit.

## Exclusão de conta

`Perfil › Excluir minha conta` chama `public.delete_my_account()`: apaga o usuário e, em cascata, perfil, time, escalações, pontuações e tokens de push. Ligas criadas pela pessoa passam para o membro mais antigo (com link de convite novo); liga sem outros membros é apagada. Funciona mesmo com o mercado fechado.

## Política de privacidade

Tela `/privacidade`, aberta sem login (as lojas pedem o link público). Antes de enviar à Apple, preencher razão social, CNPJ e e-mail de contato (marcados com `[ ]` em `src/app/privacidade.tsx`).
