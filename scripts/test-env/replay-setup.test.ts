// Monta a temporada de replay em memória com os jogos reais de 2026 e joga a rodada 1 inteira
// (abre mercado, reproduz os jogos, consolida, preços da rodada 2). Pula sem os jogos nesta máquina:
// SPORTMONKS_DUMP_DIR (ou C:\Fantasy\data\sportmonks\648_26763) precisa ter fixtures/.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadSeedScoringRules } from '../../src/domain/game/seed-rules';
import { INITIAL_PRICE_CONFIG, VALUATION_CONFIG } from '../../src/domain/game/season-rules';
import { replaySource, runConsolidate, runReplayTick } from '../../supabase/functions/_shared/scoring/jobs';
import { MemoryDb } from '../../supabase/functions/_shared/sportmonks/memory-db';
import { bundleFromFixtures, DEFAULT_DUMP_DIR } from '../sportmonks/dump-reader';
import { setupReplaySeason } from './replay-setup';

const hasFixtures = existsSync(join(DEFAULT_DUMP_DIR, 'fixtures'));

describe.skipIf(!hasFixtures)('temporada de replay com os jogos de 2026', () => {
  it('rodada 1: mercado, jogos ao vivo acelerados, consolidação e preços da rodada 2', async () => {
    const db = new MemoryDb();
    await db.upsert('seasons', [{ year: 2027, name: '2027', initial_balance: 125, valuation_config: { valuation: VALUATION_CONFIG, initialPrice: INITIAL_PRICE_CONFIG } }], 'year');
    const template = db.rows('seasons')[0]!.id;
    await db.upsert(
      'scoring_rules',
      loadSeedScoringRules().map((r, i) => ({ id: i + 1, season_id: template, code: r.code, name: r.code, points: r.points, applies_to: r.appliesTo, enabled: r.enabled, sort_order: i, notes: null })),
      'season_id,code',
    );
    const start = new Date(Date.now() + 3 * 3_600_000);
    const summary = await setupReplaySeason(db, bundleFromFixtures(DEFAULT_DUMP_DIR), {
      start, roundEveryHours: 24, matchGapMinutes: 15, matchMinutes: 20, closeMinutes: 30, consolidationDelayMinutes: 15, templateYear: 2027,
      sha256: async (t) => String(t.length),
    });
    expect(summary).toMatchObject({ matches: 380, first_kickoff: start.toISOString() });
    expect(summary.priced_players).toBeGreaterThan(500);
    expect(db.rows('seasons').find((s) => s.id === summary.season_id)).toMatchObject({ is_current: true, data_source: 'replay', initial_balance: 125 });
    expect(db.rows('seasons').find((s) => s.id === template)!.is_current).toBe(false);

    const round1 = db.rows('rounds').find((r) => r.season_id === summary.season_id && r.number === 1)!;
    const at = (min: number) => new Date(start.getTime() + min * 60_000);
    const mid = await runReplayTick(db, at(10));
    expect(mid.rounds[0]).toMatchObject({ round_id: round1.id, status: 'partial' });
    expect(db.rows('matches').filter((m) => m.round_id === round1.id && m.status === 'live')).toHaveLength(1);

    await runReplayTick(db, at(10 * 15 + 30)); // depois do último jogo
    expect(db.rows('matches').filter((m) => m.round_id === round1.id).every((m) => m.status !== 'scheduled' && m.status !== 'live')).toBe(true);

    round1.status = 'market_closed';
    const result = await runConsolidate(db, replaySource(db), async () => 'x', round1.id as number);
    expect(result.consolidated).toBe(true);
    expect(result.prices?.players).toBe(summary.priced_players);
    expect(result.next_market?.round_id).toBe(db.rows('rounds').find((r) => r.season_id === summary.season_id && r.number === 2)!.id);
  }, 60_000);
});
