// Jogo da Sportmonks (com lineups.details) -> matches + match_player_stats.
// CLAUDE.md, seção 3: idempotente (upsert por match_id + player_id), parcial durante o jogo e
// final depois da consolidação. O payload bruto é gravado pelo chamador em raw_payloads.

import { deriveScouts } from '../../../../src/domain/game/scouts.ts';
import { SCOUT_CONFIG } from '../../../../src/domain/game/season-rules.ts';
import { parseFixture } from '../sportmonks/fixture.ts';
import type { Row, ScoringDb } from '../sportmonks/importer.ts';
import { extractRawStats } from '../sportmonks/mapping.ts';
import { mapMatchStatus, playersFromLineups } from '../sportmonks/transform.ts';
import type { SmFixture } from '../sportmonks/types.ts';

export interface IngestOptions {
  /** true = consolidação: grava como final. Depois de final, só outra consolidação regrava. */
  final: boolean;
}

export type IngestResult =
  | { fixture_id: number; skipped: 'unknown_match' | 'already_final' }
  | {
      fixture_id: number;
      match_id: number;
      round_id: number | null;
      status: string;
      players: number;
      new_players: number;
      players_without_position: number;
    };

const num = (v: unknown): number => Number(v);

export async function ingestFixture(db: ScoringDb, fixture: SmFixture, opts: IngestOptions): Promise<IngestResult> {
  const parsed = parseFixture(fixture);
  const match = (
    await db.selectIn('matches', 'sportmonks_fixture_id', [parsed.fixtureId], 'id,season_id,round_id,home_club_id,away_club_id,stats_status,finished_at')
  )[0];
  if (!match) return { fixture_id: parsed.fixtureId, skipped: 'unknown_match' };
  if (match.stats_status === 'final' && !opts.final) return { fixture_id: parsed.fixtureId, skipped: 'already_final' };

  const status = mapMatchStatus(fixture.state_id);
  const hasScore = status === 'live' || status === 'finished';

  // Clubes (o calendário já foi importado; o jogo só existe se os dois clubes existem).
  const clubs = await db.selectIn('clubs', 'sportmonks_team_id', [parsed.home.id, parsed.away.id], 'id,sportmonks_team_id');
  const clubBySm = new Map(clubs.map((c) => [num(c.sportmonks_team_id), num(c.id)]));

  // Jogadores: quem não existe ainda (estreia, contratação depois da sincronização) é criado.
  const smIds = [...new Set(parsed.players.map((p) => p.playerId))];
  const known = await db.selectIn('players', 'sportmonks_player_id', smIds, 'id,sportmonks_player_id,position');
  const knownSm = new Set(known.map((p) => num(p.sportmonks_player_id)));
  const fresh = playersFromLineups([fixture]).filter((p) => !knownSm.has(p.sportmonks_player_id) && clubBySm.has(p.sportmonks_team_id));
  if (fresh.length) {
    await db.upsert(
      'players',
      fresh.map((p) => ({
        sportmonks_player_id: p.sportmonks_player_id,
        name: p.name,
        display_name: p.display_name,
        position: p.position,
        position_source: 'sportmonks',
        sportmonks_position_id: p.sportmonks_position_id,
        sportmonks_detailed_position_id: p.sportmonks_detailed_position_id,
        club_id: clubBySm.get(p.sportmonks_team_id),
        is_active: true,
      })),
      'sportmonks_player_id',
    );
  }
  const players = fresh.length
    ? await db.selectIn('players', 'sportmonks_player_id', smIds, 'id,sportmonks_player_id,position')
    : known;
  const playerBySm = new Map(players.map((p) => [num(p.sportmonks_player_id), p]));

  // Detalhes brutos por jogador ({ type_id: valor }) para auditoria.
  const detailsBySm = new Map((fixture.lineups ?? []).map((l) => [l.player_id, l.details ?? []]));
  const scoreStatus = opts.final ? 'final' : 'partial';
  const goalsAgainst = (teamId: number) => (teamId === parsed.home.id ? parsed.away.goals : parsed.home.goals);

  const statRows: Row[] = [];
  let withoutPosition = 0;
  for (const p of parsed.players) {
    const player = playerBySm.get(p.playerId);
    const clubId = clubBySm.get(p.teamId);
    if (!player || clubId === undefined) continue;
    if (player.position == null) withoutPosition++;
    const minutes = Math.max(0, Math.round(p.stats.minutes ?? 0));
    const scouts = hasScore && minutes > 0 ? deriveScouts(p.stats, { teamGoalsConceded: goalsAgainst(p.teamId) }, SCOUT_CONFIG) : {};
    statRows.push({
      match_id: match.id,
      player_id: player.id,
      club_id: clubId,
      started: p.started,
      minutes_played: minutes,
      raw_stats: extractRawStats(detailsBySm.get(p.playerId) ?? []),
      scouts,
      status: scoreStatus,
    });
  }

  // Todas as colunas obrigatórias vão junto: o Postgres confere NOT NULL antes do ON CONFLICT.
  await db.upsert(
    'matches',
    [
      {
        sportmonks_fixture_id: parsed.fixtureId,
        season_id: match.season_id,
        home_club_id: match.home_club_id,
        away_club_id: match.away_club_id,
        status,
        home_score: hasScore ? parsed.home.goals : null,
        away_score: hasScore ? parsed.away.goals : null,
        stats_status: scoreStatus,
        // Primeiro apito final visto: base da janela de consolidação. Nunca é sobrescrito.
        finished_at: status === 'finished' ? (match.finished_at ?? new Date().toISOString()) : null,
        consolidated_at: opts.final ? new Date().toISOString() : null,
      },
    ],
    'sportmonks_fixture_id',
  );
  if (statRows.length) await db.upsert('match_player_stats', statRows, 'match_id,player_id');

  return {
    fixture_id: parsed.fixtureId,
    match_id: num(match.id),
    round_id: match.round_id == null ? null : num(match.round_id),
    status,
    players: statRows.length,
    new_players: fresh.length,
    players_without_position: withoutPosition,
  };
}
