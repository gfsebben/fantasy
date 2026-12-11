# Status dos jogadores no mercado

Selos, filtros e ordenação ("Ordenar: status") no mercado: **Provável** (ou **Titular**, com a escalação oficial), **Reserva**
(ou **Banco**), **Dúvida**, **Machucado** e **Suspenso**. Na escalação, um aviso lista os escalados
machucados ou suspensos.

## De onde vem (Sportmonks v3, consultado em 11/12/2026)

| Dado | Include | Plano | Uso |
|---|---|---|---|
| Escalação oficial | `lineups` (type 11 titular, 12 banco) | Todos | ~1 h antes do jogo. Vale sobre tudo |
| Escalação esperada (analistas) | `expectedLineups` (77614 titular, 77615 banco) | Growth ou acima **+ add-on Premium Expected Lineups (€199/mês)** | Dias/horas antes do jogo |
| Escalação prevista (automática) | `predictedLineups` | Starter ou acima, ligas de categoria 1 e 2 (a confirmar para o Brasileirão) | Quando não há a esperada |
| Machucados e suspensos | `sidelined.sideline;sidelined.type` | Todos | `sideline.category` = injury/suspension, datas de início e volta |

O dump de 2026 (`fixtures/<id>.json`) já traz `sidelined` em 300 dos 380 jogos, só com `type_id`
(sem categoria). Suspensões: 1608 vermelho, 1611 amarelos, 1610, 1616, 1692, 1615, 561. O resto
do catálogo `injury_suspension` é lesão, doença ou outro motivo (tratado como machucado).

Conferido na API em 11/12/2026 (plano Starter, teste até 24/12, sem add-ons; jogo 19621709):
`lineups` e `sidelined.sideline;sidelined.type` liberados; `expectedLineups` recusado (403);
`predictedLineups` aceito, mas vazio em jogo encerrado (confirmar quando houver jogo de 2027;
a temporada 2027 é a 29792 e ainda não tem jogos). No Brasileirão, `sideline.category` vem
`injury` ou **`suspended`** (a doc diz `suspension`; o código aceita os dois). O tipo 1682
"Doubtful" vem com category `injury` e vira **Dúvida**. Metadata 572 `{confirmed: true}` marca a
escalação oficial confirmada. No endpoint de clube, o include é `sidelined.type` (lá não existe
`sidelined.sideline`).

Para conferir o que o plano libera: `python tools/sportmonks_availability_check.py` no PC do
Gabriel (com `SPORTMONKS_API_TOKEN` na sessão).

## Regras (`supabase/functions/_shared/availability/derive.ts`)

1. Escalação oficial completa (11 titulares) vale sobre tudo.
2. Sem oficial: quem está em `sidelined` ativo na data do jogo é machucado, suspenso ou dúvida,
   mesmo se a escalação esperada o traz. Com dois registros, vale suspensão > lesão > dúvida.
3. Depois, a esperada; sem ela, a prevista.
4. Clube com alguma escalação: quem não aparece nela é reserva ("fora da lista").
5. Clube sem escalação nenhuma: quem não está em `sidelined` fica sem informação (sem selo).

Se o plano recusar `expectedLineups` ou `predictedLineups`, a rotina tira o include e segue.

## Rotina

`private.due_scoring_jobs()` agenda `{ "job": "availability", "round_id": N }` na Edge Function
`score-round` a cada 15 minutos enquanto o mercado da rodada está aberto
(`rounds.availability_updated_at`). Grava `player_availability` (uma linha por jogador da rodada) e
o payload bruto em `raw_payloads` (entity `fixture_prematch`). A view `market_players` expõe
`availability`, `availability_source`, `availability_reason` e `availability_return`.

No ambiente de testes (replay), a fonte é o próprio jogo de 2026: a escalação real vira a
"esperada" (source `replay`) e o `sidelined` do jogo dá os machucados e suspensos.

Rodar na mão: `POST /functions/v1/score-round { "job": "availability", "round_id": <id> }` com a
service role.
