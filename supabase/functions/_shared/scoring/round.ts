// Pontuação da rodada no banco: player_round_scores e team_round_scores (CLAUDE.md, seções 3 e 5).
// Lê o que o ingest gravou (match_player_stats) e as escalações, aplica o motor (src/domain/game)
// e grava com upsert. Pode rodar quantas vezes quiser: a cada parcial e na consolidação.

import { isFormation, type OutfieldPosition } from '../../../../src/domain/formations.ts';
import { scoreLineup, type Lineup, type LineupPick, type PlayerId } from '../../../../src/domain/game/lineup.ts';
import {
  lineupForPartial,
  liveCoachResult,
  livePlayerResult,
  type LiveMatchStatus,
  type LivePlayerResult,
} from '../../../../src/domain/game/live.ts';
import { parseScoringRules, type ScoringRuleRow } from '../../../../src/domain/game/rules.ts';
import type { ScoutCounts } from '../../../../src/domain/game/scouts.ts';
import { LINEUP_RULES } from '../../../../src/domain/game/season-rules.ts';
import type { Row, ScoringDb } from '../sportmonks/importer.ts';

export interface RoundScoreSummary {
  round_id: number;
  status: 'partial' | 'final';
  matches: number;
  player_scores: number;
  team_scores: number;
  /** Jogadores com scouts mas sem posição (um admin precisa definir; seção 4). Ficam sem pontuação. */
  players_without_position: number;
}

const num = (v: unknown): number => Number(v);
const OUTFIELD = new Set(['GOL', 'LAT', 'ZAG', 'MEI', 'ATA']);

interface RoundMatch {
  id: number;
  status: LiveMatchStatus;
  final: boolean;
  clubs: [number, number];
}

/** A rodada está consolidada quando todo jogo acabou com scouts finais ou ficou fora (adiado/cancelado). */
export function isRoundFinal(matches: readonly { status: LiveMatchStatus; final: boolean }[]): boolean {
  return (
    matches.length > 0 &&
    matches.every((m) => m.status === 'postponed' || m.status === 'cancelled' || (m.status === 'finished' && m.final))
  );
}

export async function loadRound(db: ScoringDb, roundId: number) {
  const round = (await db.selectIn('rounds', 'id', [roundId], 'id,season_id,number,status'))[0];
  if (!round) throw new Error(`Rodada ${roundId} não existe`);
  const matches: RoundMatch[] = (
    await db.selectEq('matches', 'round_id', roundId, 'id,status,stats_status,home_club_id,away_club_id', 'id')
  ).map((m) => ({
    id: num(m.id),
    status: m.status as LiveMatchStatus,
    final: m.stats_status === 'final',
    clubs: [num(m.home_club_id), num(m.away_club_id)],
  }));
  return { id: num(round.id), seasonId: num(round.season_id), number: num(round.number), matches };
}

export async function scoreRound(db: ScoringDb, roundId: number): Promise<RoundScoreSummary> {
  const round = await loadRound(db, roundId);
  const roundFinal = isRoundFinal(round.matches);
  const status = roundFinal ? 'final' : 'partial';

  const rules = parseScoringRules(
    (await db.selectEq('scoring_rules', 'season_id', round.seasonId, 'code,points,applies_to,enabled', 'id')) as unknown as ScoringRuleRow[],
  );
  if (!rules.length) throw new Error(`Temporada ${round.seasonId} sem scoring_rules`);

  // Clube -> jogo da rodada.
  const matchOfClub = new Map<number, RoundMatch>();
  for (const m of round.matches) for (const c of m.clubs) matchOfClub.set(c, m);
  const matchById = new Map(round.matches.map((m) => [m.id, m]));

  const stats = await db.selectIn(
    'match_player_stats',
    'match_id',
    round.matches.map((m) => m.id),
    'match_id,player_id,club_id,minutes_played,scouts',
  );

  const lineups = await db.selectEq('lineups', 'round_id', roundId, 'id,team_id,formation,captain_player_id,luxury_reserve_player_id', 'id');
  const picks = lineups.length
    ? await db.selectIn('lineup_players', 'lineup_id', lineups.map((l) => num(l.id)), 'lineup_id,player_id,slot,position')
    : [];

  const playerIds = new Set<number>([...stats.map((s) => num(s.player_id)), ...picks.map((p) => num(p.player_id))]);
  // Técnicos dos clubes da rodada, mesmo que ninguém os tenha escalado (o app mostra a pontuação).
  const clubIds = [...matchOfClub.keys()];
  const clubPeople = clubIds.length ? await db.selectIn('players', 'club_id', clubIds, 'id,position,is_active') : [];
  for (const p of clubPeople) if (p.position === 'TEC' && p.is_active === true) playerIds.add(num(p.id));
  const players = await db.selectIn('players', 'id', [...playerIds], 'id,position,club_id');
  const playerById = new Map(players.map((p) => [num(p.id), p]));

  // 1. Jogadores de linha e goleiros.
  const live = new Map<PlayerId, LivePlayerResult>();
  const rows: Row[] = [];
  const byClubMatch = new Map<string, LivePlayerResult[]>();
  let withoutPosition = 0;
  const rowStatus = (m: RoundMatch | undefined) => (roundFinal || (m?.final && m.status === 'finished') ? 'final' : 'partial');

  for (const s of stats) {
    const playerId = num(s.player_id);
    const position = playerById.get(playerId)?.position;
    const match = matchById.get(num(s.match_id))!;
    const minutes = num(s.minutes_played);
    if (typeof position !== 'string' || !OUTFIELD.has(position)) {
      if (minutes > 0 && position !== 'TEC') withoutPosition++;
      continue;
    }
    const result = livePlayerResult(
      { position: position as OutfieldPosition, matchStatus: match.status, minutes, scouts: (s.scouts ?? {}) as ScoutCounts },
      rules,
    );
    live.set(playerId, result);
    const key = `${match.id}:${num(s.club_id)}`;
    (byClubMatch.get(key) ?? byClubMatch.set(key, []).get(key)!).push(result);
    rows.push({ player_id: playerId, round_id: roundId, match_id: match.id, points: result.points, played: result.state === 'played', status: rowStatus(match) });
  }

  // 2. Técnicos: média do clube no jogo (seção 5).
  for (const id of playerIds) {
    const p = playerById.get(id);
    if (p?.position !== 'TEC') continue;
    const match = p.club_id == null ? undefined : matchOfClub.get(num(p.club_id));
    const result = liveCoachResult(match?.status ?? null, match ? (byClubMatch.get(`${match.id}:${num(p.club_id)}`) ?? []) : []);
    live.set(id, result);
    if (match) {
      rows.push({ player_id: id, round_id: roundId, match_id: match.id, points: result.points, played: result.state === 'played', status: rowStatus(match) });
    }
  }

  // 3. Escalados sem scouts: o estado vem do jogo do clube (sem jogo/adiado = não jogou; por começar = pendente).
  for (const pick of picks) {
    const id = num(pick.player_id);
    if (live.has(id)) continue;
    const clubId = playerById.get(id)?.club_id;
    const match = clubId == null ? undefined : matchOfClub.get(num(clubId));
    const pending = match && (match.status === 'scheduled' || match.status === 'live');
    live.set(id, { state: pending ? 'pending' : 'did_not_play', points: 0 });
  }

  // Um jogador por rodada (chave do banco). Clube com dois jogos na rodada não deveria acontecer;
  // se acontecer, vale o último lido, para o upsert em lote não colidir.
  const uniqueRows = [...new Map(rows.map((r) => [r.player_id, r])).values()];
  if (uniqueRows.length) await db.upsert('player_round_scores', uniqueRows, 'player_id,round_id');

  // 4. Times.
  const picksByLineup = new Map<number, Row[]>();
  for (const p of picks) {
    const key = num(p.lineup_id);
    (picksByLineup.get(key) ?? picksByLineup.set(key, []).get(key)!).push(p);
  }
  const teamRows: Row[] = [];
  for (const l of lineups) {
    const formation = String(l.formation);
    if (!isFormation(formation)) continue;
    const mine = picksByLineup.get(num(l.id)) ?? [];
    const pick = (p: Row): LineupPick => ({ playerId: num(p.player_id), position: p.position as OutfieldPosition });
    const lineup: Lineup = {
      formation,
      starters: mine.filter((p) => p.slot === 'starter' && p.position !== 'TEC').map(pick),
      coachId: num(mine.find((p) => p.position === 'TEC')?.player_id ?? -1),
      bench: mine.filter((p) => p.slot === 'bench').map(pick),
      captainId: num(l.captain_player_id ?? -1),
      luxuryReserveId: l.luxury_reserve_player_id == null ? null : num(l.luxury_reserve_player_id),
    };
    const prepared = lineupForPartial(lineup, live);
    const score = scoreLineup(prepared.lineup, prepared.results, LINEUP_RULES);
    teamRows.push({
      team_id: l.team_id,
      round_id: roundId,
      points: score.total,
      status,
      computed_at: new Date().toISOString(),
      entries: score.entries.map((e) => ({
        player_id: e.playerId,
        position: e.position,
        role: e.role,
        replaced_player_id: e.replacedPlayerId ?? null,
        is_captain: e.isCaptain,
        base_points: e.basePoints,
        points: e.points,
      })),
    });
  }
  if (teamRows.length) await db.upsert('team_round_scores', teamRows, 'team_id,round_id');

  // 5. Ranking geral pré-calculado (só rodadas finais entram).
  if (roundFinal) await db.rpc('refresh_season_ranking', { p_season_id: round.seasonId });

  return {
    round_id: roundId,
    status,
    matches: round.matches.length,
    player_scores: uniqueRows.length,
    team_scores: teamRows.length,
    players_without_position: withoutPosition,
  };
}
