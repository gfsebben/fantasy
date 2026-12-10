-- Golaço FG · preço inicial e valorização (CLAUDE.md, seção 7). Aprovado pelo Gabriel em 10/12/2026.
-- Mínimo para valorizar (MPV) = (1 − recentWeight) × preço × pointsPerCoin + recentWeight × média das
-- últimas recentWindow rodadas jogadas. Variação = coinsPerPoint × (pontos − MPV), com earlyRoundFactors
-- nas primeiras rodadas. Preço inicial = média de 2026 ÷ pointsPerCoin, entre initialPrice.min e max.
-- As chaves seguem src/domain/game/valuation.ts (ValuationConfig e InitialPriceConfig).

alter table public.seasons add column valuation_config jsonb;

update public.seasons set valuation_config = '{
  "valuation": {
    "pointsPerCoin": 0.65,
    "recentWeight": 0.5,
    "recentWindow": 5,
    "coinsPerPoint": 0.3,
    "earlyRoundFactors": [0.5, 0.6, 0.7, 0.8, 0.9],
    "maxRise": null,
    "maxFall": null,
    "minPrice": 1
  },
  "initialPrice": {
    "pointsPerCoin": 0.65,
    "min": 2,
    "max": 25,
    "minGames": 5,
    "defaultPrice": 3
  }
}'::jsonb
where year = 2027;
