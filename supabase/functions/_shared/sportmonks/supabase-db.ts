// ImportDb sobre supabase-js (service role). Usado pela Edge Function e pelo script de carga do dump.

import type { Row, ScoringDb } from './importer.ts';

// Tipagem mínima do cliente para não depender da versão do supabase-js aqui.
interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}
interface Ranged {
  range(from: number, to: number): PromiseLike<QueryResult>;
}
interface MinimalSupabase {
  from(table: string): {
    select(columns: string): PromiseLike<QueryResult> & {
      in(column: string, values: readonly (string | number)[]): PromiseLike<QueryResult>;
      range(from: number, to: number): PromiseLike<QueryResult>;
      eq(column: string, value: string | number): { order(column: string, opts: { ascending: boolean }): Ranged };
    };
    upsert(rows: readonly Row[], opts: { onConflict: string; ignoreDuplicates?: boolean }): PromiseLike<QueryResult>;
  };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<QueryResult>;
}

const IN_CHUNK = 200; // ids por consulta, para a URL do PostgREST não estourar
const PAGE = 1000; // limite padrão de linhas por resposta do PostgREST (max_rows)

/** Filtros em que um id traz muitas linhas (escalação: 17 jogadores; jogo: ~40; clube: ~60). */
const MULTI_ROW_CHUNK: Record<string, number> = {
  'lineup_players.lineup_id': 50,
  'match_player_stats.match_id': 20,
  'players.club_id': 10,
};

function check(result: QueryResult, what: string): Row[] {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return (result.data as Row[] | null) ?? [];
}

export function supabaseImportDb(client: MinimalSupabase): ScoringDb {
  return {
    async selectIn(table, column, values, columns) {
      const out: Row[] = [];
      // Lotes menores quando cada id traz várias linhas, para não bater no limite de linhas.
      const chunkSize = MULTI_ROW_CHUNK[`${table}.${column}`] ?? IN_CHUNK;
      for (let i = 0; i < values.length; i += chunkSize) {
        const chunk = values.slice(i, i + chunkSize);
        const rows = check(await client.from(table).select(columns).in(column, chunk), `select ${table}`);
        // Resposta cheia = possivelmente cortada pelo PostgREST: melhor falhar do que pontuar pela metade.
        if (rows.length >= PAGE) throw new Error(`select ${table}: resposta com ${rows.length} linhas pode estar truncada`);
        out.push(...rows);
      }
      return out;
    },
    async selectEq(table, column, value, columns, orderBy) {
      const out: Row[] = [];
      for (let from = 0; ; from += PAGE) {
        const rows = check(
          await client.from(table).select(columns).eq(column, value).order(orderBy, { ascending: true }).range(from, from + PAGE - 1),
          `select ${table}`,
        );
        out.push(...rows);
        if (rows.length < PAGE) return out;
      }
    },
    async rpc(fn, args) {
      const result = await client.rpc(fn, args);
      if (result.error) throw new Error(`rpc ${fn}: ${result.error.message}`);
      return result.data;
    },
    async selectAll(table, columns) {
      const out: Row[] = [];
      for (let from = 0; ; from += PAGE) {
        const rows = check(await client.from(table).select(columns).range(from, from + PAGE - 1), `select ${table}`);
        out.push(...rows);
        if (rows.length < PAGE) return out;
      }
    },
    async upsert(table, rows, onConflict, opts) {
      for (let i = 0; i < rows.length; i += 500) {
        check(
          await client.from(table).upsert(rows.slice(i, i + 500), { onConflict, ignoreDuplicates: opts?.ignoreDuplicates }),
          `upsert ${table}`,
        );
      }
    },
  };
}
