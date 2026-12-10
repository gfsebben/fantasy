import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { FORMATIONS } from './formations';

const migrationsDir = join(__dirname, '../../supabase/migrations');
const allMigrations = readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.sql'))
  .map((file) => readFileSync(join(migrationsDir, file), 'utf8'))
  .join('\n');

describe('banco e código usam as mesmas regras', () => {
  it('a constraint de lineups.formation tem exatamente as formações do código', () => {
    const match = allMigrations.match(/formation text not null check \(formation in \(([^)]*)\)\)/);
    expect(match).not.toBeNull();
    const inDatabase = [...match![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(inDatabase).toEqual([...FORMATIONS]);
  });
});
