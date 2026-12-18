// Preenche escudos (clubs.logo_url) e fotos (players.photo_url) num banco já montado, a partir
// do dump da Sportmonks. Não mexe em mais nada (calendário, preços e elencos ficam como estão),
// então serve para o ambiente de testes que está no ar.
//
//   npm run images:backfill -- --dir C:\Fantasy\data\sportmonks\648_26763 --dry-run
//   (com SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente)
//   npm run images:backfill -- --dir C:\Fantasy\data\sportmonks\648_26763
//
// Daqui em diante o importador (Edge Function import-sportmonks) já grava as imagens sozinho.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { createClient } from '@supabase/supabase-js';

import { bundleFromFixtures, DEFAULT_DUMP_DIR, readSeasonBundle } from './dump-reader.ts';
import { imageUpdates } from './images.ts';

// Sem top-level await: o tsx roda este arquivo como CommonJS.
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dirFlag = args.indexOf('--dir');
  const dir = dirFlag >= 0 ? args[dirFlag + 1]! : DEFAULT_DUMP_DIR;
  const dryRun = args.includes('--dry-run');

  const bundle = existsSync(join(dir, 'teams', 'teams.json')) ? readSeasonBundle(dir) : bundleFromFixtures(dir);
  const updates = imageUpdates(bundle);
  console.log(`No dump: ${updates.clubs.size} escudos, ${updates.players.size} fotos de jogadores, ${updates.coaches.size} fotos de técnicos.`);
  if (dryRun) return;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.');
  const client = createClient(url, key, { auth: { persistSession: false } });

  type Job = { table: 'clubs' | 'players'; set: Record<string, string>; column: string; id: number };
  const jobs: Job[] = [
    ...[...updates.clubs].map(([id, logo]) => ({ table: 'clubs' as const, set: { logo_url: logo }, column: 'sportmonks_team_id', id })),
    ...[...updates.players].map(([id, photo]) => ({ table: 'players' as const, set: { photo_url: photo }, column: 'sportmonks_player_id', id })),
    ...[...updates.coaches].map(([id, photo]) => ({ table: 'players' as const, set: { photo_url: photo }, column: 'sportmonks_coach_id', id })),
  ];

  let updated = 0;
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      const { data, error } = await client.from(job.table).update(job.set).eq(job.column, job.id).select('id');
      if (error) throw new Error(`${job.table} ${job.column}=${job.id}: ${error.message}`);
      updated += data?.length ?? 0;
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  console.log(`Gravado: ${updated} linhas com imagem (de ${jobs.length} no dump; o resto não está no banco).`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
