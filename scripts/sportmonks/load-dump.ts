// Carrega o dump da Sportmonks (temporada 2026) no banco, com o mesmo importador da Edge Function.
//
//   node scripts/sportmonks/load-dump.ts --dry-run            # só confere, em memória
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/sportmonks/load-dump.ts [--dir C:\Fantasy\data\sportmonks\648_26763]
//
// Use contra o banco local (supabase start). Nunca contra produção sem migração/aprovação.
// A temporada antiga entra com syncRosters = false para não mexer nos elencos do mercado atual.

import { createClient } from '@supabase/supabase-js';

import { importSeason } from '../../supabase/functions/_shared/sportmonks/importer.ts';
import { MemoryDb } from '../../supabase/functions/_shared/sportmonks/memory-db.ts';
import { supabaseImportDb } from '../../supabase/functions/_shared/sportmonks/supabase-db.ts';
import { DEFAULT_DUMP_DIR, readSeasonBundle } from './dump-reader.ts';

const args = process.argv.slice(2);
const dirFlag = args.indexOf('--dir');
const dir = dirFlag >= 0 ? args[dirFlag + 1]! : DEFAULT_DUMP_DIR;
const dryRun = args.includes('--dry-run');

const bundle = readSeasonBundle(dir);
const opts = { today: bundle.season.ending_at ?? new Date().toISOString().slice(0, 10), syncRosters: false };

if (dryRun) {
  const db = new MemoryDb();
  console.log(await importSeason(db, bundle, opts));
} else {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (banco local).');
  const client = createClient(url, key, { auth: { persistSession: false } });
  const db = supabaseImportDb(client as unknown as Parameters<typeof supabaseImportDb>[0]);
  console.log(await importSeason(db, bundle, opts));
}
