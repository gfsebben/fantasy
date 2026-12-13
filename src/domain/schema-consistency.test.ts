import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AVAILABILITY_FILTERS } from './availability';
import { FORMATIONS } from './formations';
import { INITIAL_PRICE_CONFIG, VALUATION_CONFIG } from './game/season-rules';
import { RANKING_PERIODS } from './ranking-periods';

const migrationsDir = join(__dirname, '../../supabase/migrations');
const allMigrations = readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.sql'))
  .map((file) => readFileSync(join(migrationsDir, file), 'utf8'))
  .join('\n');

describe('banco e código usam as mesmas regras', () => {
  it('os filtros do ranking da liga são os períodos aceitos por league_ranking_period', () => {
    const match = allMigrations.match(/if p_period not in \(([^)]*)\) then/);
    expect(match).not.toBeNull();
    const inDatabase = [...match![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(inDatabase).toEqual(RANKING_PERIODS.map((p) => p.id));
  });

  it('a constraint de lineups.formation tem exatamente as formações do código', () => {
    const match = allMigrations.match(/formation text not null check \(formation in \(([^)]*)\)\)/);
    expect(match).not.toBeNull();
    const inDatabase = [...match![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(inDatabase).toEqual([...FORMATIONS]);
  });

  it('seasons.valuation_config de 2027 é igual à configuração usada no código', () => {
    const match = allMigrations.match(/update public\.seasons set valuation_config = '([\s\S]*?)'::jsonb\s+where year = 2027/);
    expect(match).not.toBeNull();
    const stored = JSON.parse(match![1]!);
    expect(stored.valuation).toEqual(VALUATION_CONFIG);
    expect(stored.initialPrice).toEqual(INITIAL_PRICE_CONFIG);
  });

  it('os status de disponibilidade do banco são os filtros do mercado', () => {
    const match = allMigrations.match(/create type public\.availability_status as enum \(([^)]*)\)/);
    expect(match).not.toBeNull();
    const inDatabase = [...match![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(inDatabase).toEqual(AVAILABILITY_FILTERS.map((f) => f.key));
  });
});
