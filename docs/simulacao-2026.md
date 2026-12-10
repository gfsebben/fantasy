# Simulação do Brasileirão 2026 com a tabela do Golaço FG

Gerado por `npm run simulate -- --data C:\Fantasy\data\sportmonks\648_26763` em 10/12/2026, com os 380 jogos da Sportmonks (season 26763). Regenerar sempre que a tabela ou a fórmula mudar.

## Resumo e proposta (para o Gabriel decidir)

**Média por participação de 60+ min**, tabela aprovada × proposta:

| Posição | Só scouts herdados | Tabela aprovada | Proposta (IN 0,6 · DE 1,3) |
|---|---|---|---|
| GOL | 3,37 | **3,63** | 4,60 |
| LAT | 4,17 | **6,72** | 6,50 |
| ZAG | 2,88 | 5,17 | 4,93 |
| MEI | 3,71 | 5,73 | 5,58 |
| ATA | 4,95 | 6,07 | 6,03 |
| TEC (média do clube) | – | 4,31 | 4,25 |

1. **Os scouts novos fazem o que deviam para a defesa**: zagueiro sai de 2,88 para 5,17 e deixa de ser o pior setor. Efeito por posição: LAT +2,55, ZAG +2,29, MEI +2,03, ATA +1,12, GOL +0,26.
2. **Desequilíbrio 1, lateral virou o setor mais forte** (6,72), acima do atacante. Vem de IN (0,88), PD (0,81) e CT (0,56) somados ao DS. Proposta: **IN de 0,8 para 0,6** → LAT 6,50, ZAG 4,93.
3. **Desequilíbrio 2, goleiro fica muito atrás** (3,63 contra 5,2 a 6,7). Isso já vem da tabela herdada (3,37) e os scouts novos quase não ajudam o goleiro. Proposta: **DE de 1,0 para 1,3** → GOL 4,60. É um scout herdado, então muda o "padrão que o cartoleiro conhece": decisão sua.
4. **CT (0,2), PD (0,8), DR (0,5) e GP (−0,8) ficam como estão**: CT já é o que segura o zagueiro (1,07 por jogo), PD e DR pesam igual para LAT, MEI e ATA, e GP tira só 0,27 do atacante.
5. **SG × minutos mínimos (pendente)**: exigir 60 min tira só 0,33 do lateral e 0,21 do zagueiro na média geral; 90 min tira 0,54 e 0,30. A escolha é mais de regra que de equilíbrio.
6. **Preços e valorização** (parâmetros novos no simulador): preço inicial = 1 + 1,4 × média de 2026, entre 2 e 18. Um time "mediano" custa ~77 e o 4-3-3 dos sonhos ~151, então o saldo de 100 obriga a escolher. Valorização = 0,25 × (pontos − média das últimas 5 rodadas), alta máx. 2, queda máx. 1,5, mínimo 1: variação média de 0,75 por rodada, cerca de 5% das variações batem no limite.

Para testar outra tabela sem mexer no banco: `npm run simulate -- --data <pasta> --rules "IN=0.6,DE=1.3,GP=off"`.

Abaixo, o relatório completo com a **tabela aprovada**.

---


Dados: 380 jogos lidos de `C:\Fantasy\data\sportmonks\648_26763\fixtures` (380 arquivos, 0 com erro), rodadas 1 a 38.
Situação: 380 finalizados, 0 adiados, 0 cancelados, 0 sem resultado.
Jogadores: 894 (posição pela escalação: 634; pelo cadastro: 254; defensor sem detalhe tratado como ZAG: 6; sem posição: 0).
Parâmetros: SG com no mínimo 1 min em campo; PD desconta assistência: sim.

## 1. Pontuação por posição

Por participação (jogador que entrou em campo). "60+ min" = só quem jogou pelo menos 60 minutos, o perfil típico de titular escalado.

| Posição | Particip. | Média | Média 60+ min | Só scouts herdados (60+) | Efeito dos scouts novos (60+) | P10 | Mediana | P90 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GOL | 772 | 3,58 | 3,63 | 3,37 | 0,26 | -0,80 | 3,00 | 9,06 |
| LAT | 1716 | 5,49 | 6,72 | 4,17 | 2,55 | 1,80 | 6,05 | 12,33 |
| ZAG | 1956 | 4,70 | 5,17 | 2,88 | 2,29 | 0,90 | 4,50 | 10,20 |
| MEI | 5694 | 4,04 | 5,73 | 3,71 | 2,03 | 1,30 | 4,70 | 11,80 |
| ATA | 1887 | 3,87 | 6,07 | 4,95 | 1,12 | 0,80 | 4,60 | 13,17 |
| TEC | 760 | 4,31 | – | – | – | 2,63 | 4,17 | 6,25 |

## 2. O que os melhores de cada posição fazem por rodada

Média, por rodada, dos 5 melhores da posição (com e sem scouts novos). Mostra qual setor decide a rodada.

| Posição | Top 5 da rodada (todos os scouts) | Top 5 (só herdados) |
| --- | --- | --- |
| GOL | 8,73 | 8,41 |
| LAT | 13,87 | 10,80 |
| ZAG | 12,30 | 9,73 |
| MEI | 17,04 | 14,67 |
| ATA | 14,22 | 12,96 |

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
| DE | 3,25 | 0,00 | 0,00 | 0,00 | 0,00 |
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
| **IN** (novo) | 0,01 | 0,88 | 0,94 | 0,63 | 0,17 |
| **PD** (novo) | 0,02 | 0,81 | 0,22 | 0,87 | 0,75 |
| **DR** (novo) | 0,01 | 0,33 | 0,10 | 0,39 | 0,35 |
| **CT** (novo) | 0,22 | 0,56 | 1,07 | 0,21 | 0,13 |
| **GP** (novo) | 0,00 | -0,04 | -0,04 | -0,08 | -0,27 |

## 4. SG conforme os minutos mínimos em campo (decisão pendente)

| SG exige | GOL (média geral) | LAT | ZAG |
| --- | --- | --- | --- |
| 1 min | 3,58 | 5,49 | 4,70 |
| 30 min | 3,57 | 5,25 | 4,54 |
| 45 min | 3,57 | 5,21 | 4,52 |
| 60 min | 3,57 | 5,16 | 4,49 |
| 90 min | 3,56 | 4,95 | 4,40 |

## 5. Maiores médias da temporada (mínimo de 10 jogos com 60+ min)

- **GOL**: Ronaldo (BAH) 5,09 em 29 j; Carlos Miguel (PAL) 5,03 em 35 j; Weverton (GRE) 4,74 em 35 j; Lucas Arcanjo (VTO) 4,45 em 34 j; Diógenes (STS) 4,31 em 14 j
- **LAT**: Marlon (GRE) 9,04 em 18 j; Cuiabano (VAG) 8,94 em 28 j; Igor Formiga (MIR) 8,78 em 34 j; Luciano Juba (BAH) 8,64 em 34 j; Juninho Capixaba (BRA) 8,14 em 34 j
- **ZAG**: Lucas Esquivel (APR) 7,69 em 28 j; Wallace (GRE) 7,28 em 15 j; Bruno Gomes (INL) 7,14 em 36 j; Alexander Barboza (BOT) 6,51 em 25 j; Gustavo Gómez (PAL) 6,39 em 31 j
- **MEI**: Neymar (STS) 11,31 em 19 j; Samuel Lino (FLA) 9,99 em 37 j; Matheus Pereira (CRZ) 9,34 em 34 j; Kaio César (CTH) 9,12 em 25 j; Andrés Gómez (VAG) 8,18 em 32 j
- **ATA**: Pedro (FLA) 8,44 em 38 j; Kevin Viveros (APR) 8,39 em 32 j; José Manuel López (PAL) 8,02 em 33 j; Kaio Jorge (CRZ) 7,72 em 30 j; Renê (VTO) 7,31 em 30 j
- **TEC** (por clube): FLA 5,21; PAL 5,08; CRZ 4,69; VAG 4,68; STS 4,61 … pior: REM 3,79; MIR 3,70; ACF 3,57

## 6. Preços iniciais e valorização (fórmula proposta)

Preço inicial = 1 + 1.4 × média, entre 2 e 18; menos de 5 jogos = 3.
Valorização = 0.25 × (pontos − média das últimas 5 rodadas jogadas), alta máx. 2, queda máx. 1.5, preço mín. 1.

Os preços iniciais aqui usam a média da própria temporada simulada (em 2027 virão da média de 2026), então servem para ver a escala, não para prever.

| Posição | Jogadores (5+ jogos) | Mín | P25 | Mediana | P75 | Máx |
| --- | --- | --- | --- | --- | --- | --- |
| GOL | 33 | 2,47 | 4,78 | 5,73 | 6,94 | 9,06 |
| LAT | 87 | 2,91 | 6,67 | 8,45 | 9,81 | 13,66 |
| ZAG | 104 | 2,80 | 6,06 | 7,62 | 8,70 | 11,77 |
| MEI | 274 | 2,00 | 4,28 | 5,78 | 7,61 | 16,83 |
| ATA | 101 | 2,00 | 3,26 | 4,91 | 7,01 | 12,82 |
| TEC | 20 | 6,00 | 6,63 | 7,07 | 7,38 | 8,30 |

Custo de um 4-3-3 com as maiores médias de cada posição + o técnico mais caro: **150,26** (saldo inicial: 100). Time "mediano" (mediana de cada posição): **77,00**.

| Variações (jogador que jogou) | Valor |
| --- | --- |
| Quantidade | 12025 |
| Variação média absoluta | 0,75 |
| P90 da variação absoluta | 1,50 |
| Batendo no teto de alta | 4,9% |
| Batendo no limite de queda | 5,3% |
| No preço mínimo depois da rodada | 0,2% |

Maiores altas na temporada: Michel Araújo (MEI) 4,74 → 11,00; Agustín Giay (LAT) 10,48 → 16,50; William (LAT) 9,19 → 14,37; Gabriel Brazão (GOL) 4,68 → 9,83; Matheus Bahia (MEI) 8,46 → 12,69.

Maiores quedas: Alef Manga (MEI) 7,39 → 2,05; Vitor Bueno (MEI) 7,22 → 2,05; Victor Hugo (MEI) 7,62 → 2,57; Arthur Cabral (ATA) 7,30 → 2,34; Newton (ZAG) 5,96 → 1,24.
