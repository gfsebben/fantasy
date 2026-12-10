// Regras de jogo decididas pelo Gabriel (10/12/2026). Mudar só com aprovação dele.
// Os pontos de cada scout NÃO ficam aqui: vêm de scoring_rules no banco.

import type { LineupRules } from './lineup';
import type { ScoutConfig } from './scouts';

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
