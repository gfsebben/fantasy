// Estatísticas de um jogador num jogo -> scouts do Golaço FG (CLAUDE.md, seção 6).
//
// A entrada é neutra (StatLine): o adaptador da Sportmonks preenche esses campos a partir
// dos type_ids. Aqui ficam só as regras: quais scouts são diretos e como os calculados
// (SG, FD, PI, GS, PD) saem das estatísticas e do placar.

import type { OutfieldPosition } from '../formations.ts';

export const SCOUT_CODES = [
  'G', 'A', 'DP', 'SG', 'FT', 'FD', 'DS', 'DE', 'PS', 'FF', 'FS', 'PI', 'IM',
  'FC', 'CA', 'GS', 'PC', 'GC', 'CV', 'PP', 'IN', 'PD', 'DR', 'CT', 'GP',
] as const;

export type ScoutCode = (typeof SCOUT_CODES)[number];
export type ScoutCounts = Partial<Record<ScoutCode, number>>;

/**
 * Estatísticas de um jogador numa partida. Campo ausente = 0
 * (a Sportmonks omite estatística com valor zero).
 */
export interface StatLine {
  minutes?: number;
  goals?: number;
  assists?: number;
  penaltiesSaved?: number;
  penaltiesWon?: number;
  penaltiesCommitted?: number;
  penaltiesMissed?: number;
  hitWoodwork?: number;
  shotsOnTarget?: number;
  shotsOffTarget?: number;
  tackles?: number;
  saves?: number;
  foulsDrawn?: number;
  passes?: number;
  accuratePasses?: number;
  offsides?: number;
  fouls?: number;
  yellowCards?: number;
  /** Vermelho direto + segundo amarelo. */
  redCards?: number;
  /** Gols sofridos com o jogador em campo (a Sportmonks só traz para goleiro). */
  goalsConcededOnField?: number;
  ownGoals?: number;
  interceptions?: number;
  keyPasses?: number;
  successfulDribbles?: number;
  clearances?: number;
  bigChancesMissed?: number;
}

/** Contexto da partida que os scouts calculados precisam. */
export interface MatchContext {
  /** Gols que o time do jogador sofreu no placar final (inclui gol contra a favor do adversário). */
  teamGoalsConceded: number;
}

/**
 * Parâmetros das regras de scout que ainda dependem de decisão de produto (seção 12)
 * ou de como a Sportmonks conta o dado. Nada aqui tem valor padrão escondido: quem chama decide.
 */
export interface ScoutConfig {
  /**
   * Minutos mínimos em campo para ganhar SG. Decisão pendente (seção 12).
   * 1 = basta ter entrado em campo.
   */
  cleanSheetMinMinutes: number;
  /**
   * true se o "key passes" da Sportmonks já inclui o passe que virou assistência.
   * Nesse caso PD = passes decisivos - assistências, para não contar o lance duas vezes.
   */
  keyPassesIncludeAssists: boolean;
}

const n = (value: number | undefined): number => (value && value > 0 ? value : 0);

/**
 * Converte as estatísticas em scouts. Não olha posição: o filtro "só GOL", "não vale para GOL"
 * etc. é feito pela tabela scoring_rules (applies_to) na hora de pontuar.
 * Jogador que não entrou em campo não tem scout nenhum.
 */
export function deriveScouts(stats: StatLine, context: MatchContext, config: ScoutConfig): ScoutCounts {
  const minutes = n(stats.minutes);
  if (minutes === 0) return {};

  const goals = n(stats.goals);
  const assists = n(stats.assists);

  const scouts: ScoutCounts = {
    G: goals,
    A: assists,
    DP: n(stats.penaltiesSaved),
    SG: context.teamGoalsConceded === 0 && minutes >= config.cleanSheetMinMinutes ? 1 : 0,
    FT: n(stats.hitWoodwork),
    // Chutes no alvo incluem os que viraram gol.
    FD: Math.max(0, n(stats.shotsOnTarget) - goals),
    DS: n(stats.tackles),
    DE: n(stats.saves),
    PS: n(stats.penaltiesWon),
    FF: n(stats.shotsOffTarget),
    FS: n(stats.foulsDrawn),
    PI: Math.max(0, n(stats.passes) - n(stats.accuratePasses)),
    IM: n(stats.offsides),
    FC: n(stats.fouls),
    CA: n(stats.yellowCards),
    GS: n(stats.goalsConcededOnField),
    PC: n(stats.penaltiesCommitted),
    GC: n(stats.ownGoals),
    CV: n(stats.redCards),
    PP: n(stats.penaltiesMissed),
    IN: n(stats.interceptions),
    PD: config.keyPassesIncludeAssists
      ? Math.max(0, n(stats.keyPasses) - assists)
      : n(stats.keyPasses),
    DR: n(stats.successfulDribbles),
    CT: n(stats.clearances),
    GP: n(stats.bigChancesMissed),
  };

  for (const code of SCOUT_CODES) if (scouts[code] === 0) delete scouts[code];
  return scouts;
}

/** Uma linha de scoring_rules. */
export interface ScoringRule {
  code: ScoutCode;
  points: number;
  appliesTo: readonly OutfieldPosition[];
  enabled: boolean;
}

export interface ScoreBreakdownItem {
  code: ScoutCode;
  count: number;
  points: number;
}

/**
 * Pontua os scouts de um jogador pela tabela da temporada.
 * Scout sem regra, regra desligada ou que não vale para a posição não pontua.
 */
export function scoreScouts(
  scouts: ScoutCounts,
  position: OutfieldPosition,
  rules: readonly ScoringRule[],
): { points: number; breakdown: ScoreBreakdownItem[] } {
  let cents = 0;
  const breakdown: ScoreBreakdownItem[] = [];
  for (const rule of rules) {
    if (!rule.enabled || !rule.appliesTo.includes(position)) continue;
    const count = scouts[rule.code] ?? 0;
    if (count === 0) continue;
    const ruleCents = Math.round(count * Math.round(rule.points * 100));
    cents += ruleCents;
    breakdown.push({ code: rule.code, count, points: ruleCents / 100 });
  }
  return { points: cents / 100, breakdown };
}
