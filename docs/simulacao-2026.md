# Simulação do Brasileirão 2026 com a tabela do Golaço FG

Gerado por `npm run simulate -- --data C:\Fantasy\data\sportmonks\648_26763` em 10/12/2026, com os 380 jogos da Sportmonks (season 26763). Regenerar sempre que a tabela ou a fórmula mudar.

## Resumo

**Calibração aprovada pelo Gabriel em 10/12/2026:** IN 0,8 → 0,6 e DE 1,0 → 1,3 (migração `20261210220000_scoring_2027_calibration.sql`). Regras decididas no mesmo dia: SG basta entrar em campo; capitão que não jogou passa a braçadeira ao reserva; reserva de luxo depende só dos titulares da posição dela.

**Média por participação de 60+ min:**

| Posição | Só scouts herdados | Tabela inicial | Tabela atual (calibrada) |
|---|---|---|---|
| GOL | 3,37 | 3,63 | **4,60** |
| LAT | 4,17 | 6,72 | **6,50** |
| ZAG | 2,88 | 5,17 | **4,93** |
| MEI | 3,71 | 5,73 | **5,58** |
| ATA | 4,95 | 6,07 | **6,03** |
| TEC (média do clube) | – | 4,31 | **4,25** |

1. Os scouts novos tiram o zagueiro do último lugar (2,88 → 4,93).
2. Com IN 0,6 o lateral segue forte, mas menos (6,72 → 6,50).
3. Com DE 1,3 o goleiro sobe de 3,63 para 4,60. A diferença que sobra já vinha da tabela herdada.
4. CT, PD, DR e GP ficam como estavam.
5. Preços e valorização: ver a seção abaixo (aprovado em 10/12/2026, `seasons.valuation_config`).

## Preços e valorização: aprovado pelo Gabriel em 10/12/2026

O Gabriel pediu que preço e valorização sigam a mesma lógica que o cartoleiro já conhece. A fórmula oficial do jogo antigo nunca foi publicada, então montamos uma versão própria com o comportamento que a comunidade descreve:

- **Mínimo para valorizar (MPV):** cada jogador precisa fazer um mínimo de pontos para o preço subir. Esse mínimo depende principalmente do preço (cerca de 0,45 ponto por moeda na tabela antiga) e também das últimas pontuações dele (quem vem pontuando bem precisa de mais).
- **Variação = moedas por ponto × (pontos − MPV).** Pontuou acima do mínimo, sobe; abaixo, cai.
- **Começo da temporada mexe menos** no preço.
- **Não jogou** (inclusive jogo adiado): mantém o preço.
- Com o tempo, o preço tende ao "preço justo" (média ÷ pontos por moeda). Por isso o preço inicial de 2027 = média de 2026 ÷ pontos por moeda.

**Escala:** a nossa tabela, com os scouts novos, dá em média 1,45 vez os pontos da tabela herdada (4,25 contra 2,93 por participação). Para um jogador de G$ 10 precisar do mesmo esforço de antes, o fator vira 0,45 × 1,45 ≈ **0,65 ponto por moeda**.

| | Proposta anterior | **Proposta nova** |
|---|---|---|
| Referência da variação | Média recente do próprio jogador | **MPV**: preço (50%) + média recente (50%) |
| Preço inicial | 1 + 1,4 × média | média ÷ 0,65 (preço justo) |
| Time mediano / dos sonhos | 76 / 150 | **71 / 152** |
| Variação média por rodada | 0,75 | **0,89** |
| P90 da variação | 1,50 | **1,90** |
| Teto por rodada | +2 / −1,5 | **sem teto** (maior alta vista: +8,07; maior queda: −4,24) |
| Jogador que pontua sempre igual | Fica parado no preço que tiver | **Converge para o preço justo** |
| Mostra ao usuário quanto precisa pontuar | Não | **Sim (MPV)** |

Parâmetros: 0,65 ponto por moeda, 0,30 moeda por ponto, peso 50% da média das últimas 5 rodadas no MPV, fator 0,5 a 0,9 nas rodadas 1 a 5, preço entre 2 e 25 no início e mínimo de 1. A tabela "Calibragem" no fim mostra outras combinações. Teto por rodada é opcional na fórmula, caso prefira evitar saltos grandes.

Para testar outra calibragem: `npm run simulate -- --data <pasta> --points-per-coin 0.55 --coins-per-point 0.4 --recent-weight 0.3`.

Para testar outra tabela sem mexer no banco: `npm run simulate -- --data <pasta> --rules "IN=0.5,GP=off"`.

Abaixo, o relatório completo com a **tabela atual**.

---


Dados: 380 jogos lidos de `C:\Fantasy\data\sportmonks\648_26763\fixtures` (380 arquivos, 0 com erro), rodadas 1 a 38.
Situação: 380 finalizados, 0 adiados, 0 cancelados, 0 sem resultado.
Jogadores: 894 (posição pela escalação: 634; pelo cadastro: 254; defensor sem detalhe tratado como ZAG: 6; sem posição: 0).
Parâmetros: SG com no mínimo 1 min em campo; PD desconta assistência: sim.

## 1. Pontuação por posição

Por participação (jogador que entrou em campo). "60+ min" = só quem jogou pelo menos 60 minutos, o perfil típico de titular escalado.

Média geral por participação: **4,25** (só scouts herdados: 2,93; razão 1,45).

| Posição | Particip. | Média | Média 60+ min | Só scouts herdados (60+) | Efeito dos scouts novos (60+) | P10 | Mediana | P90 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GOL | 772 | 4,54 | 4,60 | 4,34 | 0,26 | -0,30 | 4,10 | 10,40 |
| LAT | 1716 | 5,32 | 6,50 | 4,17 | 2,33 | 1,70 | 5,85 | 12,00 |
| ZAG | 1956 | 4,49 | 4,93 | 2,88 | 2,05 | 0,80 | 4,20 | 10,00 |
| MEI | 5694 | 3,94 | 5,58 | 3,71 | 1,87 | 1,20 | 4,50 | 11,76 |
| ATA | 1887 | 3,83 | 6,03 | 4,95 | 1,08 | 0,73 | 4,50 | 13,10 |
| TEC | 760 | 4,25 | – | – | – | 2,57 | 4,11 | 6,18 |

## 2. O que os melhores de cada posição fazem por rodada

Média, por rodada, dos 5 melhores da posição (com e sem scouts novos). Mostra qual setor decide a rodada.

| Posição | Top 5 da rodada (todos os scouts) | Top 5 (só herdados) |
| --- | --- | --- |
| GOL | 10,08 | 9,76 |
| LAT | 13,59 | 10,80 |
| ZAG | 12,01 | 9,73 |
| MEI | 16,90 | 14,67 |
| ATA | 14,17 | 12,96 |

## 3. Pontos por scout, por participação de 60+ min

| Scout | GOL | LAT | ZAG | MEI | ATA |
| --- | --- | --- | --- | --- | --- |
| G | 0,02 | 0,44 | 0,40 | 0,96 | 2,36 |
| A | 0,03 | 0,50 | 0,12 | 0,48 | 0,50 |
| DP | 0,11 | 0,00 | 0,00 | 0,00 | 0,00 |
| SG | 1,21 | 1,27 | 1,25 | 0,00 | 0,00 |
| FT | 0,00 | 0,06 | 0,05 | 0,11 | 0,16 |
| FD | 0,00 | 0,21 | 0,14 | 0,42 | 0,71 |
| DS | 0,03 | 2,18 | 1,57 | 1,73 | 0,70 |
| DE | 4,23 | 0,00 | 0,00 | 0,00 | 0,00 |
| PS | 0,00 | 0,00 | 0,00 | 0,01 | 0,03 |
| FF | 0,00 | 0,29 | 0,25 | 0,44 | 0,68 |
| FS | 0,09 | 0,47 | 0,26 | 0,66 | 0,73 |
| PI | 0,00 | -0,65 | -0,58 | -0,53 | -0,37 |
| IM | 0,00 | -0,01 | -0,00 | -0,01 | -0,04 |
| FC | -0,00 | -0,34 | -0,31 | -0,36 | -0,34 |
| CA | -0,06 | -0,18 | -0,20 | -0,18 | -0,11 |
| GS | -1,30 | 0,00 | 0,00 | 0,00 | 0,00 |
| PC | -0,01 | -0,01 | -0,02 | -0,01 | -0,00 |
| GC | -0,01 | -0,02 | -0,04 | -0,00 | -0,00 |
| CV | -0,00 | -0,02 | -0,03 | -0,01 | -0,02 |
| PP | 0,00 | -0,01 | 0,00 | -0,00 | -0,04 |
| **IN** (novo) | 0,01 | 0,66 | 0,71 | 0,47 | 0,13 |
| **PD** (novo) | 0,02 | 0,81 | 0,22 | 0,87 | 0,75 |
| **DR** (novo) | 0,01 | 0,33 | 0,10 | 0,39 | 0,35 |
| **CT** (novo) | 0,22 | 0,56 | 1,07 | 0,21 | 0,13 |
| **GP** (novo) | 0,00 | -0,04 | -0,04 | -0,08 | -0,27 |

## 4. SG conforme os minutos mínimos em campo (decidido: basta entrar)

| SG exige | GOL (média geral) | LAT | ZAG |
| --- | --- | --- | --- |
| 1 min | 4,54 | 5,32 | 4,49 |
| 30 min | 4,53 | 5,08 | 4,33 |
| 45 min | 4,53 | 5,04 | 4,31 |
| 60 min | 4,53 | 4,98 | 4,28 |
| 90 min | 4,52 | 4,77 | 4,19 |

## 5. Maiores médias da temporada (mínimo de 10 jogos com 60+ min)

- **GOL**: Ronaldo (BAH) 6,33 em 29 j; Carlos Miguel (PAL) 5,99 em 35 j; Weverton (GRE) 5,78 em 35 j; Lucas Arcanjo (VTO) 5,56 em 34 j; Diógenes (STS) 5,32 em 14 j
- **LAT**: Marlon (GRE) 8,86 em 18 j; Cuiabano (VAG) 8,65 em 28 j; Luciano Juba (BAH) 8,46 em 34 j; Igor Formiga (MIR) 8,43 em 34 j; Juninho Capixaba (BRA) 7,83 em 34 j
- **ZAG**: Lucas Esquivel (APR) 7,55 em 28 j; Wallace (GRE) 7,00 em 15 j; Bruno Gomes (INL) 6,99 em 36 j; Alexander Barboza (BOT) 6,21 em 25 j; Gustavo Gómez (PAL) 6,16 em 31 j
- **MEI**: Neymar (STS) 11,28 em 19 j; Samuel Lino (FLA) 9,91 em 37 j; Matheus Pereira (CRZ) 9,28 em 34 j; Kaio César (CTH) 9,06 em 25 j; Andrés Gómez (VAG) 8,08 em 32 j
- **ATA**: Pedro (FLA) 8,38 em 38 j; Kevin Viveros (APR) 8,37 em 32 j; José Manuel López (PAL) 7,97 em 33 j; Kaio Jorge (CRZ) 7,69 em 30 j; Gabriel Barbosa (STS) 7,28 em 30 j
- **TEC** (por clube): FLA 5,16; PAL 5,03; CRZ 4,63; VAG 4,59; STS 4,54 … pior: REM 3,73; MIR 3,65; ACF 3,54

## 6. Preços iniciais e valorização

**Mínimo para valorizar (MPV)** = 0,50 × (preço × 0,65) + 0,50 × média das últimas 5 rodadas jogadas (sem histórico, só o preço).
**Variação** = 0,30 × (pontos − MPV), com fator 0,5 / 0,6 / 0,7 / 0,8 / 0,9 nas rodadas 1 a 5; preço mínimo 1,00, sem teto por rodada. Não jogou = mantém o preço.
**Preço inicial** = média de 2026 ÷ 0,65 (o "preço justo"), entre 2 e 25; menos de 5 jogos = 3.

Os preços iniciais aqui usam a média da própria temporada simulada (em 2027 virão da média de 2026), então servem para ver a escala, não para prever.

Preço inicial por posição:

| Posição | Jogadores (5+ jogos) | Mín | P25 | Mediana | P75 | Máx |
| --- | --- | --- | --- | --- | --- | --- |
| GOL | 33 | 2,85 | 5,53 | 6,50 | 8,00 | 11,17 |
| LAT | 87 | 2,00 | 6,09 | 7,86 | 9,29 | 13,62 |
| ZAG | 104 | 2,00 | 5,31 | 6,94 | 8,10 | 11,62 |
| MEI | 274 | 2,00 | 3,47 | 5,05 | 7,11 | 17,35 |
| ATA | 101 | 2,00 | 2,48 | 4,25 | 6,52 | 12,89 |
| TEC | 20 | 5,45 | 6,08 | 6,58 | 6,94 | 7,93 |

Custo de um 4-3-3 com as maiores médias de cada posição + o técnico mais caro: **151,89** (saldo inicial: 100). Time "mediano" (mediana de cada posição): **70,57**.

Com o banco pago (5 reservas, 1 por posição): time dos sonhos + os próximos melhores no banco = **210,64**; time mediano + banco mediano = **101,17**; time mediano + banco barato (25% mais baratos de cada posição) = **93,46**. Com isso o Gabriel fixou o saldo inicial de 2027 em **G$ 125** (10/12/2026): com banco barato, sobra para os titulares a mesma folga de antes.

| Valorização ao longo da temporada (jogador que jogou) | Valor |
| --- | --- |
| Variações calculadas | 12025 |
| Variação média absoluta | 0,89 |
| P90 da variação absoluta | 1,90 |
| Maior alta / maior queda numa rodada | 8,07 / -4,24 |
| No preço mínimo depois da rodada | 0,3% |
| Preço médio dos regulares (10+ jogos): início → fim | 6,50 → 6,46 |

Maiores altas na temporada: Kaio César (MEI) 13,93 → 20,71; Everton (MEI) 8,78 → 15,34; Kaio Jorge (ATA) 11,84 → 17,74; Wallace Yan (MEI) 9,95 → 15,68; Keny Arroyo (MEI) 9,52 → 15,08.

Maiores quedas: Kevin Viveros (ATA) 12,88 → 7,60; Lucas Arcanjo (GOL) 8,56 → 4,80; Alef Manga (MEI) 6,94 → 3,64; Vitor Bueno (MEI) 6,77 → 3,57; Gonzalo Escobar (LAT) 9,22 → 6,07.

### Calibragem: outras combinações

Mesma fórmula, mudando pontos por moeda (escala dos preços) e moedas por ponto (quanto o preço mexe).

| Pontos por moeda | Moedas por ponto | Time mediano | Time dos sonhos | Variação média | P90 | Maior alta / queda |
| --- | --- | --- | --- | --- | --- | --- |
| 0,45 | 0,30 | 101,95 | 219,33 | 0,88 | 1,87 | 7,98 / -4,11 |
| 0,45 | 0,40 | 101,95 | 219,33 | 1,18 | 2,52 | 10,73 / -5,60 |
| 0,45 | 0,50 | 101,95 | 219,33 | 1,49 | 3,19 | 13,53 / -7,16 |
| 0,55 | 0,30 | 83,37 | 179,51 | 0,89 | 1,88 | 8,03 / -4,17 |
| 0,55 | 0,40 | 83,37 | 179,51 | 1,19 | 2,54 | 10,81 / -5,71 |
| 0,55 | 0,50 | 83,37 | 179,51 | 1,50 | 3,22 | 13,63 / -7,31 |
| 0,65 | 0,30 | 70,57 | 151,89 | 0,89 | 1,90 | 8,07 / -4,24 |
| 0,65 | 0,40 | 70,57 | 151,89 | 1,20 | 2,56 | 10,88 / -5,81 |
| 0,65 | 0,50 | 70,57 | 151,89 | 1,51 | 3,25 | 13,73 / -7,44 |
