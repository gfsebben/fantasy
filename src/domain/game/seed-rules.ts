// Lê a tabela de pontuação aprovada direto da migração de seed, para testes e simulação
// usarem exatamente os valores do banco (nunca uma cópia no código). Só Node.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseScoringRules, type ScoringRuleRow } from './rules';
import type { ScoringRule } from './scouts';

const MIGRATIONS_DIR = join(__dirname, '../../../supabase/migrations');

export function loadSeedScoringRules(seasonYear = 2027): ScoringRule[] {
  const file = readdirSync(MIGRATIONS_DIR).find((f) => f.endsWith(`_seed_season_${seasonYear}_scoring.sql`));
  if (!file) throw new Error(`Migração de seed da temporada ${seasonYear} não encontrada`);
  const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');

  const rows: ScoringRuleRow[] = [];
  // ( 1, 'G',  'Gol',  8.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
  const line = /\(\s*\d+,\s*'([A-Z]{1,3})',\s*'[^']*',\s*(-?\d+(?:\.\d+)?),\s*'\{([A-Z,]+)\}'/g;
  for (const match of sql.matchAll(line)) {
    rows.push({ code: match[1]!, points: match[2]!, applies_to: match[3]!.split(','), enabled: true });
  }
  return parseScoringRules(rows);
}
