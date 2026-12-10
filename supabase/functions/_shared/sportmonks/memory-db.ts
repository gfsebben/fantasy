// ImportDb em memória para testes: imita INSERT ... ON CONFLICT do Postgres
// (id gerado, defaults das colunas e unique das chaves usadas pelo importador).

import type { ImportDb, Row } from './importer.ts';

const DEFAULTS: Record<string, Row> = {
  players: { position_source: 'sportmonks', is_active: true, club_id: null, position: null },
  matches: { stats_status: 'partial', finished_at: null, consolidated_at: null },
  rounds: { status: 'scheduled' },
  clubs: { primary_color: null, secondary_color: null },
  seasons: { is_current: false, sportmonks_season_id: null },
};

/** Colunas unique de cada tabela (iguais às do esquema), checadas em todo insert/update. */
const UNIQUES: Record<string, string[][]> = {
  seasons: [['year'], ['sportmonks_season_id']],
  rounds: [['season_id', 'number'], ['sportmonks_round_id']],
  clubs: [['sportmonks_team_id'], ['code']],
  players: [['sportmonks_player_id'], ['sportmonks_coach_id']],
  matches: [['sportmonks_fixture_id']],
  raw_payloads: [['source', 'entity', 'external_id', 'payload_sha256']],
};

export class MemoryDb implements ImportDb {
  readonly tables: Record<string, Row[]> = {};
  private nextId = 1;
  writes = 0;

  rows(table: string): Row[] {
    return (this.tables[table] ??= []);
  }

  async selectIn(table: string, column: string, values: readonly (string | number)[], columns: string): Promise<Row[]> {
    const wanted = new Set(values.map(String));
    return this.rows(table)
      .filter((r) => r[column] != null && wanted.has(String(r[column])))
      .map((r) => project(r, columns));
  }

  async selectAll(table: string, columns: string): Promise<Row[]> {
    return this.rows(table).map((r) => project(r, columns));
  }

  async upsert(table: string, rows: readonly Row[], onConflict: string, opts?: { ignoreDuplicates?: boolean }): Promise<void> {
    const keys = onConflict.split(',');
    for (const row of rows) {
      this.writes++;
      const existing = this.rows(table).find((r) => keys.every((k) => r[k] != null && String(r[k]) === String(row[k])));
      if (existing) {
        if (opts?.ignoreDuplicates) continue;
        Object.assign(existing, row);
        this.checkUnique(table, existing);
      } else {
        const created = { id: this.nextId++, ...DEFAULTS[table], ...row };
        this.checkUnique(table, created);
        this.rows(table).push(created);
      }
    }
  }

  private checkUnique(table: string, row: Row): void {
    for (const cols of UNIQUES[table] ?? []) {
      if (cols.some((c) => row[c] == null)) continue;
      const clash = this.rows(table).find((r) => r !== row && cols.every((c) => String(r[c]) === String(row[c])));
      if (clash) throw new Error(`unique violado em ${table} (${cols.join(',')})`);
    }
  }
}

function project(row: Row, columns: string): Row {
  if (columns.trim() === '*') return { ...row };
  const out: Row = {};
  for (const c of columns.split(',')) out[c.trim()] = row[c.trim()] ?? null;
  return out;
}
