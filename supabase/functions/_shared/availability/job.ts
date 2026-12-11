// Rotina "availability": grava o status de cada jogador da rodada com o mercado aberto
// (provável, reserva, machucado, suspenso). Chamada pela Edge Function score-round, agendada
// por private.due_scoring_jobs a cada 15 minutos enquanto o mercado da rodada está aberto.

import { SportmonksError, type SportmonksClient } from '../sportmonks/client.ts';
import { storeRawPayloads, type ScoringDb } from '../sportmonks/importer.ts';
import { storedFixture } from '../scoring/replay.ts';
import { deriveFixtureAvailability, roundAvailability, type FixtureAvailability, type RosterPlayer, type SmPrematchFixture } from './derive.ts';

const BASE_INCLUDES = ['participants', 'lineups', 'sidelined.sideline', 'sidelined.type'];
/** Escalações esperadas: dependem do plano/add-on. Recusadas, a rotina segue sem elas. */
export const OPTIONAL_INCLUDES = ['expectedLineups', 'predictedLineups'] as const;

export type PrematchSource = (fixtureId: number) => Promise<SmPrematchFixture>;

/**
 * Busca o jogo com as escalações que o plano liberar. Se a Sportmonks recusar um include opcional,
 * tenta de novo sem ele e lembra disso nas próximas chamadas (`refused`).
 */
export function sportmonksPrematchSource(api: SportmonksClient, refused: Set<string> = new Set()): PrematchSource {
  return async (fixtureId) => {
    for (;;) {
      const optional = OPTIONAL_INCLUDES.filter((i) => !refused.has(i));
      try {
        const res = await api.get<SmPrematchFixture>(`/football/fixtures/${fixtureId}`, { include: [...BASE_INCLUDES, ...optional].join(';') });
        return res.data;
      } catch (error) {
        const next = optional.at(0);
        if (!(error instanceof SportmonksError) || error.status !== 403 || !next) throw error;
        refused.add(next);
      }
    }
  };
}

export function replayPrematchSource(db: ScoringDb): PrematchSource {
  return async (id) => (await storedFixture(db, id)) as unknown as SmPrematchFixture;
}

export interface AvailabilitySummary {
  round_id: number;
  fixtures: number;
  players: number;
  by_status: Record<string, number>;
  by_source: Record<string, number>;
  errors: string[];
}

const num = (v: unknown): number => Number(v);

export async function runAvailability(
  db: ScoringDb,
  source: PrematchSource,
  roundId: number,
  opts: { replay?: boolean; sha256?: (text: string) => Promise<string>; now?: Date } = {},
): Promise<AvailabilitySummary> {
  const round = (await db.selectIn('rounds', 'id', [roundId], 'id,season_id,number'))[0];
  if (!round) throw new Error(`Rodada ${roundId} não existe`);
  const matches = (await db.selectEq('matches', 'round_id', roundId, 'id,sportmonks_fixture_id,status,home_club_id,away_club_id', 'id')).filter(
    (m) => m.status === 'scheduled' && m.sportmonks_fixture_id != null,
  );

  const fixtures: FixtureAvailability[] = [];
  const errors: string[] = [];
  const raw: { entity: string; external_id: number; match_id: number; payload: unknown; sha256: string }[] = [];
  for (const m of matches) {
    const fixtureId = num(m.sportmonks_fixture_id);
    try {
      const fixture = await source(fixtureId);
      fixtures.push(deriveFixtureAvailability(fixture, { replay: opts.replay }));
      if (opts.sha256) {
        raw.push({ entity: 'fixture_prematch', external_id: fixtureId, match_id: num(m.id), payload: fixture, sha256: await opts.sha256(JSON.stringify(fixture)) });
      }
    } catch (error) {
      // Um jogo com erro não derruba a rodada; os jogadores dele ficam com o status anterior.
      errors.push(`${fixtureId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (raw.length) await storeRawPayloads(db, raw);

  // Elenco ativo dos clubes que jogam (técnico não tem status).
  const okClubs = new Set<number>();
  const failed = new Set(errors.map((e) => num(e.split(':')[0])));
  for (const m of matches) {
    if (failed.has(num(m.sportmonks_fixture_id))) continue;
    okClubs.add(num(m.home_club_id));
    okClubs.add(num(m.away_club_id));
  }
  const clubs = okClubs.size ? await db.selectIn('clubs', 'id', [...okClubs], 'id,sportmonks_team_id') : [];
  const teamOf = new Map(clubs.map((c) => [num(c.id), num(c.sportmonks_team_id)]));
  const players = okClubs.size
    ? await db.selectIn('players', 'club_id', [...okClubs], 'id,sportmonks_player_id,club_id,is_active,position')
    : [];
  const roster: RosterPlayer[] = players
    .filter((p) => p.is_active === true && p.position != null && p.position !== 'TEC')
    .map((p) => ({
      player_id: num(p.id),
      sportmonks_player_id: p.sportmonks_player_id == null ? null : num(p.sportmonks_player_id),
      sportmonks_team_id: teamOf.get(num(p.club_id)) ?? -1,
    }));

  const rows = roundAvailability(fixtures, roster);
  const updatedAt = (opts.now ?? new Date()).toISOString();
  for (let i = 0; i < rows.length; i += 500) {
    await db.upsert(
      'player_availability',
      rows.slice(i, i + 500).map((r) => ({ round_id: roundId, ...r, updated_at: updatedAt })),
      'round_id,player_id',
    );
  }
  await db.upsert('rounds', [{ season_id: round.season_id, number: round.number, availability_updated_at: updatedAt }], 'season_id,number');

  const count = (key: (r: (typeof rows)[number]) => string) =>
    rows.reduce<Record<string, number>>((acc, r) => ((acc[key(r)] = (acc[key(r)] ?? 0) + 1), acc), {});
  return {
    round_id: roundId,
    fixtures: fixtures.length,
    players: rows.length,
    by_status: count((r) => r.status ?? 'unknown'),
    by_source: count((r) => r.source ?? 'none'),
    errors,
  };
}
