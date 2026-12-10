// Roda o importador sobre o dump real do Brasileirão 2026, se ele existir nesta máquina
// (C:\Fantasy\data\sportmonks\648_26763 ou SPORTMONKS_DUMP_DIR). Sem o dump, o teste é pulado.

import { describe, expect, it } from 'vitest';

import { importSeason } from '../../supabase/functions/_shared/sportmonks/importer';
import { MemoryDb } from '../../supabase/functions/_shared/sportmonks/memory-db';
import { dumpExists, readSeasonBundle } from './dump-reader';

describe.skipIf(!dumpExists())('dump real do Brasileirão 2026', () => {
  const bundle = dumpExists() ? readSeasonBundle() : (null as never);
  const opts = { today: '2026-12-03', syncRosters: false };

  it('tem o calendário completo: 20 clubes, 38 rodadas, 380 jogos com 19 em casa por clube', async () => {
    const db = new MemoryDb();
    const summary = await importSeason(db, bundle, opts);
    expect(summary).toMatchObject({ rounds: 38, clubs: 20, matches: 380 });
    expect(new Set(db.rows('clubs').map((c) => c.code)).size).toBe(20);

    const home = new Map<unknown, number>();
    for (const m of db.rows('matches')) {
      expect(m.round_id).not.toBeNull();
      expect(m.status).toBe('finished');
      expect(typeof m.home_score).toBe('number');
      home.set(m.home_club_id, (home.get(m.home_club_id) ?? 0) + 1);
    }
    expect([...home.values()].every((n) => n === 19)).toBe(true);
    const perRound = new Map<unknown, number>();
    for (const m of db.rows('matches')) perRound.set(m.round_id, (perRound.get(m.round_id) ?? 0) + 1);
    expect([...perRound.values()].every((n) => n === 10)).toBe(true);
  });

  it('separa LAT de ZAG e deixa poucos jogadores sem posição', async () => {
    const db = new MemoryDb();
    const summary = await importSeason(db, bundle, opts);
    const players = db.rows('players').filter((p) => p.sportmonks_player_id != null);
    const count = (pos: string) => players.filter((p) => p.position === pos).length;
    expect(count('LAT')).toBeGreaterThan(40);
    expect(count('ZAG')).toBeGreaterThan(40);
    expect(summary.players_without_position / summary.players).toBeLessThan(0.1);
    expect(summary.coaches).toBeGreaterThanOrEqual(18);
  });

  it('reimportar não muda nada', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle, opts);
    const snapshot = JSON.stringify(db.tables);
    await importSeason(db, bundle, opts);
    expect(JSON.stringify(db.tables)).toBe(snapshot);
  });
});
