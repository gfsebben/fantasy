// ImportDb sobre supabase-js (service role). Usado pela Edge Function e pelo script de carga do dump.

import type { ImportDb, Row } from './importer.ts';

// Tipagem mínima do cliente para não depender da versão do supabase-js aqui.
interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}
interface MinimalSupabase {
  from(table: string): {
    select(columns: string): PromiseLike<QueryResult> & {
      in(column: string, values: readonly (string | number)[]): PromiseLike<QueryResult>;
      range(from: number, to: number): PromiseLike<QueryResult>;
    };
    upsert(rows: readonly Row[], opts: { onConflict: string; ignoreDuplicates?: boolean }): PromiseLike<QueryResult>;
  };
}

const IN_CHUNK = 200; // ids por consulta, para a URL do PostgREST não estourar
const PAGE = 1000;

function check(result: QueryResult, what: string): Row[] {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return (result.data as Row[] | null) ?? [];
}

export function supabaseImportDb(client: MinimalSupabase): ImportDb {
  return {
    async selectIn(table, column, values, columns) {
      const out: Row[] = [];
      for (let i = 0; i < values.length; i += IN_CHUNK) {
        const chunk = values.slice(i, i + IN_CHUNK);
        out.push(...check(await client.from(table).select(columns).in(column, chunk), `select ${table}`));
      }
      return out;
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
