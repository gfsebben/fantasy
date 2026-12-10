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
5. Preços (proposta, ainda não decidida): preço inicial = 1 + 1,4 × média de 2026, entre 2 e 18. Um time "mediano" custa ~76 e o 4-3-3 dos sonhos ~150, então o saldo de 100 obriga a escolher. Valorização = 0,25 × (pontos − média das últimas 5 rodadas), alta máx. 2, queda máx. 1,5, mínimo 1.

Para testar outra tabela sem mexer no banco: `npm run simulate -- --data <pasta> --rules "IN=0.5,GP=off"`.

Abaixo, o relatório completo com a **tabela atual**.

---


Dados: 380 jogos lidos de `C:\Fantasy\data\sportmonks\648_26763\fixtures` (380 arquivos, 0 com erro), rodadas 1 a 38.
Situação: 380 finalizados, 0 adiados, 0 cancelados, 0 sem resultado.
Jogadores: 894 (posição pela escalação: 634; pelo cadastro: 254; defensor sem detalhe tratado como ZAG: 6; sem posição: 0).
Parâmetros: SG com no mínimo 1 min em campo; PD desconta assistência: sim.

## 1. Pontuação por posição

Por participação (jogador que entrou em campo). "60+ min" = só quem jogou pelo menos 60 minutos, o perfil típico de titular escalado.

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

## 6. Preços iniciais e valorização (fórmula proposta)

Preço inicial = 1 + 1.4 × média, entre 2 e 18; menos de 5 jogos = 3.
Valorização = 0.25 × (pontos − média das últimas 5 rodadas jogadas), alta máx. 2, queda máx. 1.5, preço mín. 1.

Os preços iniciais aqui usam a média da própria temporada simulada (em 2027 virão da média de 2026), então servem para ver a escala, não para prever.

| Posição | Jogadores (5+ jogos) | Mín | P25 | Mediana | P75 | Máx |
| --- | --- | --- | --- | --- | --- | --- |
| GOL | 33 | 3,59 | 6,03 | 6,92 | 8,28 | 11,16 |
| LAT | 87 | 2,80 | 6,54 | 8,16 | 9,46 | 13,40 |
| ZAG | 104 | 2,61 | 5,84 | 7,30 | 8,37 | 11,57 |
| MEI | 274 | 2,00 | 4,16 | 5,59 | 7,46 | 16,79 |
| ATA | 101 | 2,00 | 3,26 | 4,87 | 6,94 | 12,73 |
| TEC | 20 | 5,96 | 6,54 | 7,00 | 7,31 | 8,22 |

Custo de um 4-3-3 com as maiores médias de cada posição + o técnico mais caro: **150,21** (saldo inicial: 100). Time "mediano" (mediana de cada posição): **76,23**.

| Variações (jogador que jogou) | Valor |
| --- | --- |
| Quantidade | 12025 |
| Variação média absoluta | 0,74 |
| P90 da variação absoluta | 1,50 |
| Batendo no teto de alta | 4,9% |
| Batendo no limite de queda | 5,2% |
| No preço mínimo depois da rodada | 0,2% |

Maiores altas na temporada: Michel Araújo (MEI) 4,69 → 10,93; Gabriel Brazão (GOL) 5,85 → 11,96; Agustín Giay (LAT) 10,27 → 16,11; William (LAT) 8,86 → 13,66; Matheus Bahia (MEI) 8,17 → 12,42.

Maiores quedas: Alef Manga (MEI) 7,32 → 2,00; Vitor Bueno (MEI) 7,17 → 1,99; Arthur Cabral (ATA) 7,28 → 2,31; Victor Hugo (MEI) 7,51 → 2,63; Newton (ZAG) 5,70 → 1,00.
