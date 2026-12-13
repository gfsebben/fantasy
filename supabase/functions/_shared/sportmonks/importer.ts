// Importador idempotente: temporada, rodadas, clubes, jogadores, técnicos e calendário.
// Recebe um SeasonBundle (da API ou do dump em disco) e grava no esquema do núcleo.
//
// Idempotência: cada tabela tem uma chave natural da Sportmonks (unique) e a gravação é
// upsert nela. Rodar duas vezes com o mesmo bundle deixa o banco igual.
// Campos editoriais não são sobrescritos depois do primeiro insert:
//   - clubs.code, short_name e cores (um admin pode ajustar a sigla);
//   - players.position quando position_source = 'admin' (seção 4);
//   - matches.stats_status, finished_at e consolidated_at (são da rotina de pontuação).
// Escudo e foto (logo_url, photo_url) acompanham a Sportmonks, mas uma resposta sem imagem
// não apaga a que já está gravada.

import {
  clubFields,
  headCoaches,
  matchFields,
  pickClubCode,
  playerFromSquad,
  playersFromLineups,
  roundRows,
  seasonRow,
  type PlayerFields,
} from './transform.ts';
import type { SeasonBundle } from './types.ts';

export type Row = Record<string, unknown>;

/** O mínimo de banco que o importador usa. Implementado sobre supabase-js e, nos testes, em memória. */
export interface ImportDb {
  selectIn(table: string, column: string, values: readonly (string | number)[], columns: string): Promise<Row[]>;
  selectAll(table: string, columns: string): Promise<Row[]>;
  /** INSERT ... ON CONFLICT (onConflict) DO UPDATE (ou DO NOTHING com ignoreDuplicates). */
  upsert(table: string, rows: readonly Row[], onConflict: string, opts?: { ignoreDuplicates?: boolean }): Promise<void>;
}

/** O que a rotina de pontuação usa além do importador. */
export interface ScoringDb extends ImportDb {
  /** Todas as linhas com column = value, paginadas por orderBy (coluna única ou chave). */
  selectEq(table: string, column: string, value: string | number, columns: string, orderBy: string): Promise<Row[]>;
  /** Chama uma função SQL exposta só para a service role. */
  rpc(fn: string, args: Record<string, unknown>): Promise<unknown>;
}

export interface ImportOptions {
  /** Data de hoje (YYYY-MM-DD) para escolher o técnico atual. */
  today: string;
  /**
   * Atualiza clube/ativo dos jogadores a partir dos elencos. Ligue só para a temporada
   * corrente: importar uma temporada antiga não deve mexer no mercado atual.
   */
  syncRosters: boolean;
}

export interface ImportSummary {
  season_id: number;
  rounds: number;
  clubs: number;
  players: number;
  coaches: number;
  matches: number;
  players_without_position: number;
}

const num = (v: unknown): number => Number(v);

async function idMap(db: ImportDb, table: string, column: string, values: readonly number[]): Promise<Map<number, number>> {
  const rows = values.length ? await db.selectIn(table, column, values, `id,${column}`) : [];
  return new Map(rows.map((r) => [num(r[column]), num(r.id)]));
}

export async function importSeason(db: ImportDb, bundle: SeasonBundle, opts: ImportOptions): Promise<ImportSummary> {
  // 1. Temporada (chave: year; a de 2027 já vem do seed sem id da Sportmonks).
  const season = seasonRow(bundle.season);
  const existingSeason = (await db.selectIn('seasons', 'year', [season.year], 'year,name'))[0];
  await db.upsert('seasons', [{ ...season, name: existingSeason?.name ?? season.name }], 'year');
  const seasonId = num((await db.selectIn('seasons', 'year', [season.year], 'id'))[0]?.id);

  // 2. Rodadas (chave: season_id + number, que também cobre rodadas criadas à mão).
  const rounds = roundRows(bundle.season.rounds ?? []).map((r) => ({ ...r, season_id: seasonId }));
  if (rounds.length) await db.upsert('rounds', rounds, 'season_id,number');

  // 3. Clubes (chave: sportmonks_team_id). Sigla só no primeiro insert.
  const existingClubs = await db.selectAll('clubs', 'sportmonks_team_id,code,short_name,logo_url');
  const clubBySm = new Map(existingClubs.map((c) => [num(c.sportmonks_team_id), c]));
  const taken = new Set(existingClubs.map((c) => String(c.code)));
  const clubRows = bundle.teams.map((team) => {
    const prev = clubBySm.get(team.id);
    const fields = clubFields(team);
    return prev
      ? { ...fields, code: prev.code, short_name: prev.short_name, logo_url: fields.logo_url ?? prev.logo_url ?? null }
      : { ...fields, code: pickClubCode(team, taken) };
  });
  if (clubRows.length) await db.upsert('clubs', clubRows, 'sportmonks_team_id');

  // Jogos podem citar clubes fora da lista de times (não deveria acontecer na Série A).
  const teamIds = new Set(bundle.teams.map((t) => t.id));
  const clubId = await idMap(db, 'clubs', 'sportmonks_team_id', [...teamIds]);

  // 4. Jogadores: elencos + quem jogou e não está em elenco nenhum.
  const fromSquads = Object.values(bundle.squads).flat().map(playerFromSquad);
  const inSquad = new Set(fromSquads.map((p) => p.sportmonks_player_id));
  const fromLineups = playersFromLineups(bundle.fixtures).filter((p) => !inSquad.has(p.sportmonks_player_id));
  const all = [...fromSquads, ...fromLineups].filter((p) => clubId.has(p.sportmonks_team_id));
  const unique = new Map<number, PlayerFields & { in_squad: boolean }>();
  for (const p of all) unique.set(p.sportmonks_player_id, { ...p, in_squad: inSquad.has(p.sportmonks_player_id) });

  const existingPlayers = await db.selectIn(
    'players',
    'sportmonks_player_id',
    [...unique.keys()],
    'sportmonks_player_id,club_id,is_active,position,position_source,photo_url',
  );
  const playerBySm = new Map(existingPlayers.map((p) => [num(p.sportmonks_player_id), p]));
  const playerRows: Row[] = [];
  for (const p of unique.values()) {
    const prev = playerBySm.get(p.sportmonks_player_id);
    const adminPosition = prev?.position_source === 'admin';
    const takeRoster = !prev || opts.syncRosters;
    playerRows.push({
      sportmonks_player_id: p.sportmonks_player_id,
      name: p.name,
      display_name: p.display_name,
      sportmonks_position_id: p.sportmonks_position_id,
      sportmonks_detailed_position_id: p.sportmonks_detailed_position_id,
      position: adminPosition ? prev.position : p.position,
      position_source: adminPosition ? 'admin' : 'sportmonks',
      club_id: takeRoster ? clubId.get(p.sportmonks_team_id) : prev.club_id,
      is_active: takeRoster ? p.in_squad : prev.is_active,
      photo_url: p.photo_url ?? prev?.photo_url ?? null,
    });
  }
  if (playerRows.length) await db.upsert('players', playerRows, 'sportmonks_player_id');

  // Quem era do clube e saiu do elenco fica inativo (só na temporada corrente).
  if (opts.syncRosters) {
    const ourClubs = [...clubId.values()];
    const current = ourClubs.length
      ? await db.selectIn('players', 'club_id', ourClubs, 'sportmonks_player_id,name,display_name,is_active')
      : [];
    const gone = current.filter(
      (p) => p.sportmonks_player_id != null && p.is_active === true && !inSquad.has(num(p.sportmonks_player_id)),
    );
    if (gone.length) {
      await db.upsert(
        'players',
        gone.map((p) => ({
          sportmonks_player_id: p.sportmonks_player_id,
          name: p.name,
          display_name: p.display_name,
          is_active: false,
        })),
        'sportmonks_player_id',
      );
    }
  }

  // 5. Técnicos (players com position TEC, chave sportmonks_coach_id).
  const coaches = headCoaches(bundle.teams, opts.today);
  const existingCoaches = await db.selectIn('players', 'sportmonks_coach_id', coaches.map((c) => c.sportmonks_coach_id), 'sportmonks_coach_id,club_id,is_active,photo_url');
  const coachBySm = new Map(existingCoaches.map((c) => [num(c.sportmonks_coach_id), c]));
  const coachRows = coaches
    .filter((c) => clubId.has(c.sportmonks_team_id))
    .map((c) => {
      const prev = coachBySm.get(c.sportmonks_coach_id);
      const takeRoster = !prev || opts.syncRosters;
      return {
        sportmonks_coach_id: c.sportmonks_coach_id,
        name: c.name,
        display_name: c.display_name,
        position: 'TEC',
        position_source: 'sportmonks',
        club_id: takeRoster ? clubId.get(c.sportmonks_team_id) : prev.club_id,
        is_active: takeRoster ? true : prev.is_active,
        photo_url: c.photo_url ?? prev?.photo_url ?? null,
      };
    });
  if (coachRows.length) await db.upsert('players', coachRows, 'sportmonks_coach_id');
  if (opts.syncRosters && clubId.size) {
    const currentCoachIds = new Set(coachRows.map((c) => c.sportmonks_coach_id));
    const listed = await db.selectIn('players', 'club_id', [...clubId.values()], 'sportmonks_coach_id,name,display_name,is_active');
    const replaced = listed.filter(
      (c) => c.sportmonks_coach_id != null && c.is_active === true && !currentCoachIds.has(num(c.sportmonks_coach_id)),
    );
    if (replaced.length) {
      await db.upsert(
        'players',
        replaced.map((c) => ({
          sportmonks_coach_id: c.sportmonks_coach_id,
          name: c.name,
          display_name: c.display_name,
          is_active: false,
        })),
        'sportmonks_coach_id',
      );
    }
  }

  // 6. Calendário (chave: sportmonks_fixture_id).
  const roundId = await idMap(db, 'rounds', 'sportmonks_round_id', rounds.map((r) => r.sportmonks_round_id));
  const matches = bundle.fixtures.map(matchFields).filter((m) => clubId.has(m.home_team_id) && clubId.has(m.away_team_id));
  const matchRows = matches.map((m) => ({
    sportmonks_fixture_id: m.sportmonks_fixture_id,
    season_id: seasonId,
    round_id: m.sportmonks_round_id == null ? null : (roundId.get(m.sportmonks_round_id) ?? null),
    home_club_id: clubId.get(m.home_team_id),
    away_club_id: clubId.get(m.away_team_id),
    kickoff_at: m.kickoff_at,
    status: m.status,
    home_score: m.home_score,
    away_score: m.away_score,
    // Só grava finished_at quando a Sportmonks informa; nunca apaga um valor já gravado.
    ...(m.finished_at ? { finished_at: m.finished_at } : {}),
  }));
  // Num upsert em lote, toda linha precisa das mesmas colunas (o supabase-js grava null na que faltar).
  const withEnd = matchRows.filter((r) => 'finished_at' in r);
  const withoutEnd = matchRows.filter((r) => !('finished_at' in r));
  for (const group of [withEnd, withoutEnd]) {
    if (group.length) await db.upsert('matches', group, 'sportmonks_fixture_id');
  }

  return {
    season_id: seasonId,
    rounds: rounds.length,
    clubs: clubRows.length,
    players: playerRows.length,
    coaches: coachRows.length,
    matches: matchRows.length,
    players_without_position: playerRows.filter((p) => p.position == null).length,
  };
}

/** Grava payloads brutos sem duplicar (unique source, entity, external_id, payload_sha256). */
export async function storeRawPayloads(
  db: ImportDb,
  items: readonly { entity: string; external_id: number | null; payload: unknown; sha256: string; match_id?: number | null }[],
): Promise<void> {
  if (!items.length) return;
  await db.upsert(
    'raw_payloads',
    items.map((i) => ({
      source: 'sportmonks',
      entity: i.entity,
      external_id: i.external_id,
      match_id: i.match_id ?? null,
      payload: i.payload,
      payload_sha256: i.sha256,
    })),
    'source,entity,external_id,payload_sha256',
    { ignoreDuplicates: true },
  );
}
