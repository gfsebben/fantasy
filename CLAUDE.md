# Golaço FG — Fantasy Game do Brasileirão

Diretrizes do projeto para o Claude Code. Leia este arquivo inteiro antes de qualquer tarefa.

## 1. O que estamos construindo

Um fantasy game da Série A do Brasileirão para receber os cartoleiros órfãos do Cartola FC, que a Globo encerra após a temporada 2026.

- **Nome:** Golaço FG ("FG" = Fantasy Game). Nas lojas: "Golaço FG: Fantasy Game do Brasileirão".
- **Prazo que não pode escorregar:** app no ar e jogável na **1ª rodada do Brasileirão 2027, em 27/01/2027**.
- **Lançamento:** divulgação regional (Paraná), depois nacional. O produto em si é nacional desde o início.
- **Sem dinheiro no lançamento:** nada de inscrição paga, prêmio ou aposta. Ver seção 9 (ligas pagas no futuro).
- **Marca própria:** nunca usar "Cartola", "cartoletas", Gato Mestre nem nada da identidade da Globo, inclusive em código, textos, ícones e assets.
- **Imagens:** o app mostra os escudos dos clubes e as fotos dos jogadores da Sportmonks (`clubs.logo_url`, `players.photo_url`), decisão do Gabriel em 13/12/2026 aceitando o risco de direito de imagem: se houver notificação, ele negocia a licença ou voltamos ao genérico. A chave `app_settings.show_official_images` (Perfil › Administração) desliga tudo na hora; sem imagem ou com a chave desligada, o app usa sigla + cor do clube.

### Escopo do MVP (obrigatório para 27/01)

1. Cadastro e login (Google e e-mail)
2. Mercado de jogadores com preços e moeda virtual
3. Escalação: formação, 11 jogadores + técnico e capitão
4. Banco de reservas e reserva de luxo
5. Mercado abre e fecha sozinho a cada rodada
6. Parciais ao vivo durante os jogos e pontuação final consolidada depois
7. Valorização dos jogadores a cada rodada
8. **Ligas privadas com convite por link** (é o recurso mais importante: tratar com prioridade e capricho)
9. Ranking geral e ranking por liga
10. Notificações push (mercado fechando, capitão pontuou, resultado da rodada)

### Depois do lançamento

Ligas mata-mata, plano pago com extras e gestão das ligas pagas (seção 9).

### Fora do escopo

Brasileirão Feminino, Série B e Estaduais. Jogos dos Estaduais (a partir de 10/01/2027) serão usados **só internamente** para testar o recebimento de scouts ao vivo e as parciais. Nunca abrir ao público.

## 2. Stack

| Camada | Escolha |
|---|---|
| App | Expo (React Native) + Expo Router, TypeScript estrito. Um código gera iPhone, Android e web |
| Backend | Supabase: Postgres, Auth, Edge Functions, Storage, `pg_cron` |
| Dados esportivos | API Sportmonks v3 (Football), plano com estatísticas por jogador ao vivo |
| Push | Expo Push Notifications |
| Testes | Vitest para regras de jogo. Testes de integração contra um banco Supabase local |
| Builds e lojas | EAS Build e EAS Submit. Contas Apple e Google em nome do CNPJ |

Não trocar peças da stack sem discutir antes.

## 3. Arquitetura

```
Sportmonks ──(polling)──> Importador (Edge Function/worker) ──> Postgres
                                                              │
                         Rotinas (pg_cron): abrir/fechar mercado,
                         calcular parciais, consolidar, valorizar
                                                              │
                                     App Expo <── leitura via Supabase (RLS)
```

- **Só o servidor fala com a Sportmonks.** A chave da API nunca vai para o app nem para o repositório (usar secrets do Supabase).
- **Polling:** a Sportmonks não manda os dados; nós buscamos. Durante os jogos, consultar `livescores/inplay` com `lineups.details` a cada 30–60 s. Fora dos jogos, sincronizar calendário, elencos e preços em intervalos longos.
- **Parcial × final:** a pontuação ao vivo é **parcial** e pode mudar. Depois do apito, aguardar a consolidação do fornecedor, recalcular e marcar como **final**. Só a final entra em ranking oficial e valorização. A rodada consolida **8 horas depois do fim do último jogo** (`seasons.consolidation_delay`, decidido em 10/12/2026); um admin pode fixar outro horário por rodada (`rounds.consolidate_at_override`), porque o calendário muda.
- **Importador idempotente:** reprocessar o mesmo jogo nunca duplica scouts. Guardar o payload bruto de cada jogo para auditoria e reprocessamento.
- **Pico de acesso:** todo mundo escala perto do fechamento do mercado. O fechamento usa horário do servidor. Escalações salvas depois do fechamento são rejeitadas no banco, não só na tela. Leituras pesadas, como ranking, ficam em tabelas/visões pré-calculadas.

## 4. Posições e formações

Posições: goleiro (GOL), lateral (LAT), zagueiro (ZAG), meia (MEI), atacante (ATA), técnico (TEC).

A Sportmonks traz `position` (goleiro, defensor, meio-campo, atacante) e `detailed_position` (lateral-esquerdo, zagueiro central etc.). Use `detailed_position` para separar LAT de ZAG. Quando vier vazio, a posição pode ser definida manualmente por um admin.

Formações permitidas: 3-4-3, 3-5-2, 4-3-3, 4-4-2, 4-5-1, 5-3-2, 5-4-1. Com 4 ou 5 defensores, são 2 laterais e o resto zagueiros. Com 3 defensores, são 3 zagueiros.

## 5. Regras do jogo

- **Escalação:** 11 jogadores na formação escolhida + 1 técnico, respeitando o saldo de moeda virtual.
- **Capitão:** 1 jogador de linha ou goleiro, que pontua **×1,5**. Se ele não entrar em campo, o reserva que entra no lugar dele herda a braçadeira (×1,5).
- **Banco de reservas:** 1 reserva por posição (GOL, LAT, ZAG, MEI, ATA). Entra automaticamente no lugar do titular da mesma posição que **não entrou em campo**. O banco é **pago**: os reservas custam gingas como os titulares e também oscilam de preço (decidido em 10/12/2026).
- **Reserva de luxo:** o usuário marca 1 reserva como "de luxo". Se todos os titulares da posição dele jogaram, ele entra no lugar do titular de **menor pontuação da mesma posição**, desde que tenha pontuado mais que ele (titulares de outras posições não importam). Exemplo: os 3 atacantes titulares jogaram, o pior fez 3 pontos, a reserva de luxo atacante fez 4: ela assume a vaga. Se um titular da posição não entrou, a reserva de luxo entra como reserva comum. Se a reserva de luxo assume a vaga do capitão, herda a braçadeira (×1,5) (decidido em 10/12/2026).
- **Técnico:** pontua a **média da pontuação de todos os jogadores do clube dele que entraram em campo** na partida (todos os que jogaram, não só os escalados no app).
- **Entrada em liga:** quem entra numa liga entra **zerado** (decidido em 10/12/2026). Na liga contam só as rodadas cujo mercado fecha depois da entrada: entrou com o mercado aberto, a rodada atual já conta; entrou com o mercado fechado, conta a partir da próxima. O ranking geral soma a temporada toda.
- **Jogo adiado ou cancelado:** o jogo fica fora da rodada. Os jogadores escalados dele contam como se não tivessem entrado em campo: ficam com 0 e o reserva da posição entra, se houver (decidido em 10/12/2026). O técnico de um jogo adiado fica com 0.

## 6. Tabela de pontuação (aprovada)

Os valores ficam numa tabela do banco (`scoring_rules`), versionados por temporada. **Nunca colocar valores fixos no código.**

### Scouts herdados do padrão que o cartoleiro conhece

| Scout | Sigla | Pontos | Origem na Sportmonks |
|---|---|---|---|
| Gol | G | +8,0 | Goals |
| Assistência | A | +5,0 | Assists |
| Defesa de pênalti | DP | +7,0 | Penalties saved |
| Jogo sem sofrer gol (GOL, LAT, ZAG) | SG | +5,0 | Calculado: basta entrar em campo e o time não sofrer gol |
| Finalização na trave | FT | +3,0 | Hit woodwork (type 64, confirmado no Brasileirão 2026) |
| Finalização defendida | FD | +1,2 | Calculado: chutes no alvo − gols |
| Desarme | DS | +1,2 | Tackles |
| Defesa (só GOL) | DE | +1,3 | Saves (type 57, confirmado) |
| Pênalti sofrido | PS | +1,0 | Penalties won |
| Finalização para fora | FF | +0,8 | Shots off target |
| Falta sofrida | FS | +0,5 | Fouls drawn |
| Passe incompleto (não vale para GOL) | PI | −0,1 | Calculado: passes − passes certos |
| Impedimento | IM | −0,1 | Offsides (type 51, confirmado) |
| Falta cometida | FC | −0,3 | Fouls |
| Cartão amarelo | CA | −1,0 | Yellow cards |
| Gol sofrido (só GOL) | GS | −1,0 | Calculado: gols do adversário com ele em campo |
| Pênalti cometido | PC | −1,0 | Penalties committed |
| Gol contra | GC | −3,0 | Eventos do jogo (own goal) |
| Cartão vermelho | CV | −3,0 | Red cards |
| Pênalti perdido | PP | −4,0 | Penalties missed |

### Scouts novos do Golaço FG

| Scout | Sigla | Pontos | Origem na Sportmonks | Regra |
|---|---|---|---|---|
| Interceptação | IN | +0,6 | Interceptions | |
| Passe decisivo | PD | +0,8 | Key passes | Só conta se o lance **não** virou assistência (não contar duas vezes) |
| Drible certo | DR | +0,5 | Successful dribbles | |
| Corte | CT | +0,2 | Clearances | Valor baixo de propósito |
| Grande chance perdida | GP | −0,8 | Big chances missed | Opcional: pode ser desligado em `scoring_rules` |

Os valores dos scouts novos são iniciais. Antes do lançamento, rodar a **temporada 2026 inteira simulada** com dados da Sportmonks e comparar a pontuação média por posição. Se algum setor ficar desequilibrado, propor ajuste com os números. Calibração aprovada em 10/12/2026 com a simulação de 2026: IN 0,8 → 0,6 e DE 1,0 → 1,3 (`docs/simulacao-2026.md`).

## 7. Mercado e valorização

- Moeda virtual: **Ginga**, símbolo **G$** (plural "gingas"; ex.: "G$ 18,40"). Nunca "cartoletas". Saldo inicial: **G$ 125** (`seasons.initial_balance`; era G$ 100 e subiu para compensar o banco pago, decidido em 10/12/2026 com a simulação de 2026: time mediano G$ 70,57 + banco barato ~G$ 23).
- **Patrimônio:** `teams.balance` é o patrimônio do time. A escalação inteira (11 titulares, técnico e 5 reservas) custa no máximo o patrimônio. Depois de cada rodada consolidada, o patrimônio soma a variação de preço de todos os escalados (preço da rodada seguinte − preço de compra), como o cartoleiro conhece (decidido em 10/12/2026).
- O mercado **fecha 30 minutos antes do primeiro jogo da rodada** (`seasons.market_close_minutes_before`, decidido em 10/12/2026) e **abre** depois da consolidação da rodada anterior. Um admin pode ajustar o fechamento de uma rodada que ainda não fechou (`rounds.market_closes_at_override`, pela tela de admin).
- **Valorização:** fórmula própria e configurável, com o mesmo comportamento que o cartoleiro conhece (pedido do Gabriel em 10/12/2026): cada jogador tem um **mínimo para valorizar** (ligado ao preço e às últimas pontuações) e a variação é proporcional a (pontos − mínimo). Começo de temporada mexe menos. Preços iniciais = média de 2026 do jogador convertida em preço. **Aprovado em 10/12/2026**, parâmetros em `seasons.valuation_config`: mínimo para valorizar = 50% × preço × 0,65 + 50% × média das últimas 5 rodadas jogadas; variação = 0,30 × (pontos − mínimo), com fator 0,5/0,6/0,7/0,8/0,9 nas rodadas 1 a 5; sem teto por rodada; preço mínimo G$ 1; preço inicial = média de 2026 ÷ 0,65, entre G$ 2 e G$ 25 (menos de 5 jogos: G$ 3).
- Jogador sem jogo na rodada mantém o preço.

## 8. Modelo de dados (núcleo)

`seasons`, `rounds`, `clubs`, `players`, `matches`, `match_player_stats` (scouts brutos e calculados por jogador e jogo, com flag parcial/final), `raw_payloads`, `scoring_rules`, `player_round_scores`, `player_prices`, `users`/`profiles`, `teams` (time do usuário), `lineups` (por rodada: formação, titulares, banco, capitão, reserva de luxo), `team_round_scores`, `leagues`, `league_members`, `league_invites`, `push_tokens`.

Row Level Security ligado em todas as tabelas. O usuário só edita o próprio time e a própria escalação, e só com o mercado aberto.

## 9. Futuro: ligas pagas (não construir agora, só não bloquear)

Opção futura: o dono da liga define uma inscrição, os participantes pagam no app, o prêmio é repassado aos vencedores e o Golaço FG cobra uma taxa de administração sobre o montante.

- Deixar o modelo preparado: `leagues.entry_fee` (nulo = grátis), `leagues.payout_rules`, `league_payments` (não usada no MVP).
- O app **nunca guarda o dinheiro**: usar um parceiro de pagamentos com split (por exemplo Asaas, Pagar.me ou Mercado Pago).
- **Não ativar nada disso sem parecer de advogado** (Lei 14.790/2023 e regras do Banco Central).

## 10. Regras de trabalho

- Código, nomes de tabelas e variáveis em **inglês**. Todo texto visível ao usuário em **português do Brasil**.
- Toda regra de pontuação, banco, reserva de luxo, capitão, técnico e valorização tem **teste unitário**, incluindo casos de borda (jogador expulso, gol contra, jogo adiado, reserva que não jogou).
- Nenhum segredo no repositório. `.env` no `.gitignore`.
- Migrações do banco versionadas (Supabase CLI). Nunca alterar o banco de produção na mão.
- LGPD: coletar só o necessário (nome, e-mail, time do coração opcional), com política de privacidade e exclusão de conta pelo app (exigência da Apple).
- Antes de mudar regra de jogo, perguntar ao Gabriel. Regra de jogo é decisão de produto, não de código.

## 11. Roteiro até 27/01/2027

1. **Fundação (dez):** contas Apple e Google (CNPJ), checar a marca "Golaço FG" no INPI e o domínio, conta de teste na Sportmonks, script comparando scouts de jogos de 2026 com o esperado, confirmar FT/DE/IM.
2. **Base (dez):** repositório, projeto Expo, Supabase, esquema do banco, importador de calendário, clubes e jogadores.
3. **Regras (dez):** motor de pontuação com testes, simulação da temporada 2026, calibração dos scouts novos e da valorização.
4. **App (dez–jan):** login, mercado, escalação, banco, capitão, ligas, rankings, push. **Primeira versão enviada à revisão da Apple no início de janeiro.**
5. **Testes internos (jan):** parciais ao vivo com jogos dos Estaduais (a partir de 10/01), teste de carga no fechamento do mercado.
6. **Lançamento (27/01/2027):** 1ª rodada do Brasileirão.

## 12. Decisões ainda pendentes

- Nenhuma no momento.
