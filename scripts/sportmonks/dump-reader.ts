// Lê o dump bruto gerado por tools/sportmonks_dump.py e monta o SeasonBundle do importador.
// Formato do dump: docs/sportmonks-data.md.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { SeasonBundle, SmFixture, SmSeason, SmSquadEntry, SmTeam } from '../../supabase/functions/_shared/sportmonks/types.ts';

export const DEFAULT_DUMP_DIR = process.env.SPORTMONKS_DUMP_DIR ?? 'C:\\Fantasy\\data\\sportmonks\\648_26763';

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

export function dumpExists(dir: string = DEFAULT_DUMP_DIR): boolean {
  return existsSync(join(dir, 'meta', 'season.json')) && existsSync(join(dir, 'fixtures'));
}

/** Lista de jogos com o payload completo de cada um (lineups.details, eventos etc.). */
export function readFixtures(dir: string = DEFAULT_DUMP_DIR): SmFixture[] {
  const folder = join(dir, 'fixtures');
  return readdirSync(folder)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson<{ data: SmFixture }>(join(folder, f)).data)
    .sort((a, b) => (a.starting_at ?? '').localeCompare(b.starting_at ?? '') || a.id - b.id);
}

export function readSeasonBundle(dir: string = DEFAULT_DUMP_DIR): SeasonBundle {
  const season = readJson<{ data: SmSeason }>(join(dir, 'meta', 'season.json')).data;
  const teams = readJson<SmTeam[]>(join(dir, 'teams', 'teams.json'));
  const squads: Record<string, SmSquadEntry[]> = {};
  for (const team of teams) {
    const path = join(dir, 'squads', `${team.id}.json`);
    squads[String(team.id)] = existsSync(path) ? (readJson<{ data: SmSquadEntry[] }>(path).data ?? []) : [];
  }
  return { season, teams, squads, fixtures: readFixtures(dir) };
}

/**
 * Bundle montado só com os jogos (quando a pasta tem só fixtures/, como a cópia na nuvem).
 * Clubes e rodadas saem dos próprios jogos; jogadores, das escalações; sem elencos e sem técnicos.
 */
export function bundleFromFixtures(dir: string): SeasonBundle {
  const fixtures = readFixtures(dir) as (SmFixture & { round?: { id: number; name: string } | null; participants?: SmTeam[] })[];
  if (!fixtures.length) throw new Error(`Nenhum jogo em ${join(dir, 'fixtures')}`);
  const rounds = new Map<number, { id: number; name: string }>();
  const teams = new Map<number, SmTeam>();
  for (const f of fixtures) {
    if (f.round) rounds.set(f.round.id, { id: f.round.id, name: f.round.name });
    for (const p of f.participants ?? []) teams.set(p.id, { id: p.id, name: p.name, short_code: p.short_code, image_path: p.image_path });
  }
  return {
    season: { id: fixtures[0]!.season_id, league_id: 648, name: '2026', rounds: [...rounds.values()] },
    teams: [...teams.values()],
    squads: {},
    fixtures,
  };
}
