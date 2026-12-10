// Regras de jogo decididas pelo Gabriel (10/12/2026). Mudar só com aprovação dele.
// Os pontos de cada scout NÃO ficam aqui: vêm de scoring_rules no banco.

import type { LineupRules } from './lineup.ts';
import type { ScoutConfig } from './scouts.ts';
import type { InitialPriceConfig, ValuationConfig } from './valuation.ts';

export const LINEUP_RULES: LineupRules = {
  captainMultiplier: 1.5,
  // Se o capitão não entrar em campo, o reserva que entra no lugar dele herda a braçadeira.
  captainPassesToSubstitute: true,
  // A reserva de luxo entra se pontuou mais que o titular de menor pontuação da posição dela
  // (titulares das outras posições não importam).
  luxuryReserveRequires: 'position_starters_played',
};

export const SCOUT_CONFIG: ScoutConfig = {
  // SG: basta entrar em campo e o time não sofrer gol.
  cleanSheetMinMinutes: 1,
  // Na Sportmonks o passe decisivo inclui o que virou assistência; PD desconta a assistência.
  keyPassesIncludeAssists: true,
};

/**
 * Preço e valorização de 2027 (aprovado em 10/12/2026). Espelha seasons.valuation_config
 * (migração 20261210231000); um teste garante que os dois não divergem.
 */
export const VALUATION_CONFIG: ValuationConfig = {
  // 0,65 = 0,45 ponto por moeda do padrão conhecido × 1,45, porque a tabela do Golaço FG
  // dá em média 1,45 vez os pontos da tabela herdada (docs/simulacao-2026.md).
  pointsPerCoin: 0.65,
  recentWeight: 0.5,
  recentWindow: 5,
  coinsPerPoint: 0.3,
  earlyRoundFactors: [0.5, 0.6, 0.7, 0.8, 0.9],
  maxRise: null,
  maxFall: null,
  minPrice: 1,
};

export const INITIAL_PRICE_CONFIG: InitialPriceConfig = {
  pointsPerCoin: VALUATION_CONFIG.pointsPerCoin,
  min: 2,
  max: 25,
  minGames: 5,
  defaultPrice: 3,
};
