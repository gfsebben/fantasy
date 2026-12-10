// Passa a temporada 2026 inteira pelo mesmo pipeline das Edge Functions (ingest -> pontuação ->
// preços), num banco em memória. Serve para conferir o motor ligado ao banco com dados reais.
//
//   npm run replay -- --data <pasta 648_26763>
//
// Usa só <pasta>/fixtures/*.json. Clubes, rodadas e jogadores saem dos próprios jogos; todos os
// jogadores entram como ativos e com preço inicial G$ 10 (sem elencos, o preço real não importa aqui).
// A tabela de pontuação é a de 2027 (migrações), como na simulação.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadSeedScoringRules } from '../src/domain/game/seed-rules.ts';
import { INITIAL_PRICE_CONFIG, VALUATION_CONFIG } from '../src/domain/game/season-rules.ts';
import { ingestFixture } from '../supabase/functions/_shared/scoring/ingest.ts';
import { updatePrices } from '../supabase/functions/_shared/scoring/prices.ts';
import { scoreRound } from '../supabase/functions/_shared/scoring/round.ts';
import { importSeason } from '../supabase/functions/_shared/sportmonks/importer.ts';
import { MemoryDb } from '../supabase/functions/_shared/sportmonks/memory-db.ts';
import type { SmFixture, SmRound, SmTeam } from '../supabase/functions/_shared/sportmonks/types.ts';

async function main() {
  const args = process.argv.slice(2);
  const dataFlag = args.indexOf('--data');
  if (dataFlag < 0) throw new Error('Informe --data <pasta com fixtures/>');
  const dir = join(args[dataFlag + 1]!, 'fixtures');
  const fixtures: (SmFixture & { round?: SmRound; participants?: SmTeam[] })[] = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')).data);

  const rounds = new Map<number, SmRound>();
  const teams = new Map<number, SmTeam>();
  for (const f of fixtures) {
    if (f.round) rounds.set(f.round.id, { id: f.round.id, name: f.round.name });
    for (const p of f.participants ?? []) teams.set(p.id, { id: p.id, name: p.name, short_code: p.short_code });
  }

  const started = Date.now();
  const db = new MemoryDb();
  await importSeason(
    db,
    { season: { id: fixtures[0]!.season_id, league_id: 648, name: '2026', rounds: [...rounds.values()] }, teams: [...teams.values()], squads: {}, fixtures },
    { today: '2026-12-31', syncRosters: false },
  );
  for (const p of db.rows('players')) p.is_active = true;
  const season = db.rows('seasons')[0]!;
  season.valuation_config = { valuation: VALUATION_CONFIG, initialPrice: INITIAL_PRICE_CONFIG };
  await db.upsert(
    'scoring_rules',
    loadSeedScoringRules().map((r, i) => ({ id: i + 1, season_id: season.id, code: r.code, points: r.points, applies_to: r.appliesTo, enabled: r.enabled })),
    'season_id,code',
  );

  for (const f of fixtures) await ingestFixture(db, f, { final: true });
  const ordered = db.rows('rounds').sort((a, b) => Number(a.number) - Number(b.number));
  const market = db.rows('players').filter((p) => p.position != null);
  await db.upsert('player_prices', market.map((p) => ({ player_id: p.id, round_id: ordered[0]!.id, price: 10 })), 'player_id,round_id');

  let finalRounds = 0;
  let withoutPosition = 0;
  for (const r of ordered) {
    const s = await scoreRound(db, Number(r.id));
    withoutPosition += s.players_without_position;
    if (s.status === 'final') {
      finalRounds++;
      await updatePrices(db, Number(r.id));
    }
  }

  const position = new Map(db.rows('players').map((p) => [p.id, String(p.position)]));
  const byPosition: Record<string, number[]> = {};
  for (const s of db.rows('player_round_scores')) if (s.played) (byPosition[position.get(s.player_id)!] ??= []).push(Number(s.points));
  const avg = (v: number[]) => (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2);
  const outfield = Object.entries(byPosition).filter(([k]) => k !== 'TEC').flatMap(([, v]) => v);
  const last = ordered.at(-1)!.id;
  const prices = db.rows('player_prices').filter((p) => p.round_id === last).map((p) => Number(p.price)).sort((a, b) => a - b);

  console.log(`Jogos: ${fixtures.length} · rodadas finais: ${finalRounds}/${ordered.length} · ${Date.now() - started} ms`);
  console.log(`Scouts gravados: ${db.rows('match_player_stats').length} · pontuações: ${db.rows('player_round_scores').length} · preços: ${db.rows('player_prices').length}`);
  console.log(`Participações sem posição (ficam sem pontuação até um admin definir): ${withoutPosition}`);
  for (const [k, v] of Object.entries(byPosition)) console.log(`${k}: ${v.length} participações, média ${avg(v)}`);
  console.log(`Média geral (sem técnico): ${avg(outfield)}`);
  console.log(`Preço na última rodada: mín ${prices[0]} · mediana ${prices[Math.floor(prices.length / 2)]} · máx ${prices.at(-1)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
