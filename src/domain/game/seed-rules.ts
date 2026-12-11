// Lê a tabela de pontuação aprovada direto das migrações (seed + ajustes posteriores), para testes
// e simulação usarem exatamente os valores do banco (nunca uma cópia no código). Só Node.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseScoringRules, type ScoringRuleRow } from './rules.ts';
import type { ScoringRule } from './scouts.ts';

const MIGRATIONS_DIR = join(__dirname, '../../../supabase/migrations');

export function loadSeedScoringRules(seasonYear = 2027): ScoringRule[] {
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  const seedIndex = files.findIndex((f) => f.endsWith(`_seed_season_${seasonYear}_scoring.sql`));
  if (seedIndex < 0) throw new Error(`Migração de seed da temporada ${seasonYear} não encontrada`);
  const sql = readFileSync(join(MIGRATIONS_DIR, files[seedIndex]!), 'utf8');

  const rows: ScoringRuleRow[] = [];
  // ( 1, 'G',  'Gol',  8.0, '{GOL,LAT,ZAG,MEI,ATA}', null),
  const line = /\(\s*\d+,\s*'([A-Z]{1,3})',\s*'[^']*',\s*(-?\d+(?:\.\d+)?),\s*'\{([A-Z,]+)\}'/g;
  for (const match of sql.matchAll(line)) {
    rows.push({ code: match[1]!, points: match[2]!, applies_to: match[3]!.split(','), enabled: true });
  }

  // Ajustes posteriores: update public.scoring_rules set points = X where code = 'C' and ... year = AAAA
  const update = /update public\.scoring_rules set (points = (-?\d+(?:\.\d+)?)|enabled = (true|false))\s+where code = '([A-Z]{1,3})' and season_id = \(select id from public\.seasons where year = (\d{4})\)/g;
  for (const file of files.slice(seedIndex + 1)) {
    for (const m of readFileSync(join(MIGRATIONS_DIR, file), 'utf8').matchAll(update)) {
      if (Number(m[5]) !== seasonYear) continue;
      const row = rows.find((r) => r.code === m[4]);
      if (!row) throw new Error(`${file}: scout ${m[4]} não existe na tabela`);
      if (m[2] !== undefined) row.points = m[2];
      if (m[3] !== undefined) row.enabled = m[3] === 'true';
    }
  }
  return parseScoringRules(rows);
}
