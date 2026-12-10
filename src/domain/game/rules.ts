// Leitura da tabela scoring_rules (seção 6). Os valores vêm SEMPRE do banco; aqui só validamos o formato.

import { OUTFIELD_POSITIONS, type OutfieldPosition } from '../formations.ts';
import { SCOUT_CODES, type ScoringRule, type ScoutCode } from './scouts.ts';

export interface ScoringRuleRow {
  code: string;
  points: number | string; // numeric chega como string pelo PostgREST
  applies_to: readonly string[];
  enabled: boolean;
}

const isScoutCode = (code: string): code is ScoutCode => (SCOUT_CODES as readonly string[]).includes(code);
const isOutfield = (p: string): p is OutfieldPosition => (OUTFIELD_POSITIONS as readonly string[]).includes(p);

export function parseScoringRules(rows: readonly ScoringRuleRow[]): ScoringRule[] {
  return rows.map((row) => {
    if (!isScoutCode(row.code)) throw new Error(`Scout desconhecido em scoring_rules: ${row.code}`);
    const points = Number(row.points);
    if (!Number.isFinite(points)) throw new Error(`Pontos inválidos para ${row.code}: ${row.points}`);
    return {
      code: row.code,
      points,
      appliesTo: row.applies_to.filter(isOutfield),
      enabled: row.enabled,
    };
  });
}
