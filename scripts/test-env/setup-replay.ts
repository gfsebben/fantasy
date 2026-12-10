// Monta (ou remonta) o ambiente de testes com o Brasileirão 2026 reproduzido em ritmo acelerado.
//
//   # conferir sem banco (em memória):
//   npm run test-env:replay -- --dry-run --data C:\Fantasy\data\sportmonks\648_26763
//
//   # no projeto Supabase de testes (nunca em produção):
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     npm run test-env:replay -- --data C:\Fantasy\data\sportmonks\648_26763 \
//       --start 2026-12-14T19:00:00-03:00 --round-every-hours 24 --match-minutes 20 [--reset]
//
// Opções (padrão entre parênteses):
//   --start               início do 1º jogo da rodada 1 (próxima hora cheia + 2 h)
//   --round-every-hours   intervalo entre rodadas (24)
//   --match-gap-minutes   intervalo entre jogos da mesma rodada (15)
//   --match-minutes       duração real de cada jogo (20)
//   --close-minutes       mercado fecha N min antes do 1º jogo (30, igual a 2027)
//   --consolidation-minutes  espera para consolidar depois do último jogo (15)
//   --reset               apaga escalações, pontuações, preços e scouts da temporada antes de remontar
//
// Pasta sem meta/, teams/ e squads/ (só fixtures/): clubes e jogadores saem dos jogos e técnicos ficam
// de fora. Use a pasta completa do PC para ter técnicos e elencos.

import { createHash } from 'node:crypto';

import { createClient } from '@supabase/supabase-js';

import { loadSeedScoringRules } from '../../src/domain/game/seed-rules.ts';
import { INITIAL_PRICE_CONFIG, VALUATION_CONFIG } from '../../src/domain/game/season-rules.ts';
import { MemoryDb } from '../../supabase/functions/_shared/sportmonks/memory-db.ts';
import { supabaseImportDb } from '../../supabase/functions/_shared/sportmonks/supabase-db.ts';
import { bundleFromFixtures, DEFAULT_DUMP_DIR, dumpExists, readSeasonBundle } from '../sportmonks/dump-reader.ts';
import { setupReplaySeason } from './replay-setup.ts';

function flag(name: string): string | undefined {
  const args = process.argv.slice(2);
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(`--${name}`);
const numberFlag = (name: string, fallback: number) => {
  const v = flag(name);
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${name} inválido: ${v}`);
  return n;
};

async function main() {
  const dir = flag('data') ?? DEFAULT_DUMP_DIR;
  const bundle = dumpExists(dir) ? readSeasonBundle(dir) : bundleFromFixtures(dir);
  const nextHour = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 2 * 3_600_000);
  const start = flag('start') ? new Date(flag('start')!) : nextHour;
  if (Number.isNaN(start.getTime())) throw new Error(`--start inválido: ${flag('start')}`);

  const opts = {
    start,
    roundEveryHours: numberFlag('round-every-hours', 24),
    matchGapMinutes: numberFlag('match-gap-minutes', 15),
    matchMinutes: numberFlag('match-minutes', 20),
    closeMinutes: numberFlag('close-minutes', 30),
    consolidationDelayMinutes: numberFlag('consolidation-minutes', 15),
    templateYear: 2027,
    sha256: async (text: string) => createHash('sha256').update(text).digest('hex'),
  };

  if (has('dry-run')) {
    const db = new MemoryDb();
    // Modelo 2027 como nas migrações.
    await db.upsert('seasons', [{ year: 2027, name: '2027', initial_balance: 125, valuation_config: { valuation: VALUATION_CONFIG, initialPrice: INITIAL_PRICE_CONFIG } }], 'year');
    const s2027 = db.rows('seasons')[0]!.id;
    await db.upsert(
      'scoring_rules',
      loadSeedScoringRules().map((r, i) => ({ id: i + 1, season_id: s2027, code: r.code, name: r.code, points: r.points, applies_to: r.appliesTo, enabled: r.enabled, sort_order: i, notes: null })),
      'season_id,code',
    );
    console.log(await setupReplaySeason(db, bundle, opts));
    console.log('Simulação em memória: nada foi gravado.', db.rpcCalls);
    return;
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do projeto de TESTES.');
  const client = createClient(url, key, { auth: { persistSession: false } });
  const db = supabaseImportDb(client as unknown as Parameters<typeof supabaseImportDb>[0]);

  if (has('reset')) await resetSeason(client, bundle.season.id);
  console.log(await setupReplaySeason(db, bundle, opts));
}

/** Apaga o que foi jogado na temporada de replay (escalações, pontuações, preços, scouts, ranking). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- cliente sem tipos gerados do banco
async function resetSeason(client: any, sportmonksSeasonId: number) {
  const ok = <T extends { error: { message: string } | null; data: unknown }>(r: T, what: string) => {
    if (r.error) throw new Error(`${what}: ${r.error.message}`);
    return r;
  };
  const season = ok(await client.from('seasons').select('id').eq('sportmonks_season_id', sportmonksSeasonId).maybeSingle(), 'temporada');
  const seasonId = (season.data as { id: number } | null)?.id;
  if (!seasonId) return;
  const rounds = ok(await client.from('rounds').select('id').eq('season_id', seasonId), 'rodadas').data as { id: number }[];
  const matches = ok(await client.from('matches').select('id').eq('season_id', seasonId), 'jogos').data as { id: number }[];
  const roundIds = rounds.map((r) => r.id);
  const matchIds = matches.map((m) => m.id);
  for (const table of ['team_round_scores', 'lineups', 'player_round_scores', 'player_prices']) {
    ok(await client.from(table).delete().in('round_id', roundIds), `limpar ${table}`);
  }
  for (let i = 0; i < matchIds.length; i += 100) {
    ok(await client.from('match_player_stats').delete().in('match_id', matchIds.slice(i, i + 100)), 'limpar scouts');
  }
  ok(await client.from('team_season_scores').delete().eq('season_id', seasonId), 'limpar ranking');
  ok(await client.rpc('apply_team_balances', { p_season_id: seasonId }), 'zerar patrimônio');
  console.log(`Temporada ${seasonId} limpa.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
