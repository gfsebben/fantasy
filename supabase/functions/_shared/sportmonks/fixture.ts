// Jogo da Sportmonks (GET /fixtures/{id} com participants;scores;state;round;events;
// lineups.details;lineups.player;lineups.detailedposition) -> dados neutros para o motor de pontuação.
// Código puro: usado pelo simulador da temporada e, depois, pelo importador.

import type { MatchStatus } from '../../../../src/domain/game/round.ts';
import type { StatLine } from '../../../../src/domain/game/scouts.ts';
import { mapPosition, SPORTMONKS_TYPE_IDS as T, type PlayerPosition } from './mapping.ts';

/** Lineup type_id: 11 = titular, 12 = banco. */
const LINEUP_STARTER = 11;

const FINISHED_STATES = new Set(['FT', 'AET', 'FT_PEN', 'AWARDED']);
const POSTPONED_STATES = new Set(['POSTPONED', 'TBA', 'DELAYED', 'SUSPENDED', 'INTERRUPTED']);
const CANCELLED_STATES = new Set(['CANCELLED', 'ABANDONED', 'WO', 'DELETED']);

export interface FixtureTeam {
  id: number;
  name: string;
  shortCode: string | null;
  goals: number;
}

export interface FixturePlayer {
  playerId: number;
  name: string;
  teamId: number;
  started: boolean;
  /** position_id genérico da Sportmonks (24 GOL, 25 DEF, 26 MEI, 27 ATA). */
  positionId: number | null;
  /** Posição sugerida pela escalação deste jogo (detailed_position), ou null. */
  lineupPosition: PlayerPosition | null;
  /** Posição sugerida pelo cadastro do jogador (player.detailed_position_id / position_id). */
  profilePosition: PlayerPosition | null;
  stats: StatLine;
  hasStats: boolean;
}

export interface ParsedFixture {
  fixtureId: number;
  roundId: number | null;
  roundName: string | null;
  startingAt: string | null;
  stateCode: string | null;
  /** null = ainda não acabou (ao vivo, não começou etc.). */
  status: MatchStatus | null;
  home: FixtureTeam;
  away: FixtureTeam;
  players: FixturePlayer[];
}

export function matchStatusFromState(code: string | null | undefined): MatchStatus | null {
  if (!code) return null;
  if (FINISHED_STATES.has(code)) return 'finished';
  if (POSTPONED_STATES.has(code)) return 'postponed';
  if (CANCELLED_STATES.has(code)) return 'cancelled';
  return null;
}

/** IDs de detailed_position vistos no Brasileirão 2026 (zagueiro × lateral). */
const DETAILED_POSITION_IDS: Record<number, string> = {
  148: 'Centre Back',
  154: 'Right Back',
  155: 'Left Back',
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v.filter((x) => obj(x)) as Json[]) : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** lineups.details -> StatLine. Estatística ausente = 0 (a Sportmonks omite zeros). */
export function statLineFromDetails(details: readonly Json[]): StatLine {
  const values = new Map<number, number>();
  for (const detail of details) {
    const typeId = num(detail.type_id);
    const value = num(obj(detail.data)?.value);
    if (typeId !== null && value !== null) values.set(typeId, value);
  }
  const v = (id: number) => values.get(id) ?? 0;
  return {
    minutes: v(T.MINUTES_PLAYED),
    goals: v(T.GOALS),
    assists: v(T.ASSISTS),
    penaltiesSaved: v(T.PENALTIES_SAVED),
    penaltiesWon: v(T.PENALTIES_WON),
    penaltiesCommitted: v(T.PENALTIES_COMMITTED),
    penaltiesMissed: v(T.PENALTIES_MISSES),
    hitWoodwork: v(T.HIT_WOODWORK),
    shotsOnTarget: v(T.SHOTS_ON_TARGET),
    shotsOffTarget: v(T.SHOTS_OFF_TARGET),
    tackles: v(T.TACKLES),
    saves: v(T.SAVES),
    foulsDrawn: v(T.PLAYER_FOULS_DRAWN),
    passes: v(T.PASSES),
    accuratePasses: v(T.ACCURATE_PASSES),
    offsides: v(T.OFFSIDES),
    fouls: v(T.FOULS),
    yellowCards: v(T.YELLOWCARDS),
    redCards: v(T.REDCARDS) + v(T.YELLOWRED_CARDS),
    goalsConcededOnField: v(T.GOALKEEPER_GOALS_CONCEDED),
    ownGoals: v(T.OWN_GOALS),
    interceptions: v(T.INTERCEPTIONS),
    keyPasses: v(T.KEY_PASSES),
    successfulDribbles: v(T.SUCCESSFUL_DRIBBLES),
    clearances: v(T.CLEARANCES),
    bigChancesMissed: v(T.BIG_CHANCES_MISSED),
  };
}

export function parseFixture(payload: unknown): ParsedFixture {
  const root = obj(payload);
  const f = obj(root?.data) ?? root;
  if (!f || num(f.id) === null) throw new Error('Payload de jogo sem "id"');

  const stateCode = str(obj(f.state)?.developer_name) ?? str(obj(f.state)?.state);

  // Placar: scores com description CURRENT (o placar final depois do apito).
  const goalsBy = new Map<number, number>();
  for (const score of arr(f.scores)) {
    if (score.description !== 'CURRENT') continue;
    const teamId = num(score.participant_id);
    const goals = num(obj(score.score)?.goals);
    if (teamId !== null && goals !== null) goalsBy.set(teamId, goals);
  }

  const teams = arr(f.participants).map((p) => ({
    id: num(p.id)!,
    name: str(p.name) ?? String(p.id),
    shortCode: str(p.short_code),
    location: str(obj(p.meta)?.location),
  }));
  const homeRaw = teams.find((t) => t.location === 'home') ?? teams[0];
  const awayRaw = teams.find((t) => t.location === 'away') ?? teams[1];
  if (!homeRaw || !awayRaw) throw new Error(`Jogo ${String(f.id)} sem os dois participantes`);
  const team = (t: typeof homeRaw): FixtureTeam => ({ id: t.id, name: t.name, shortCode: t.shortCode, goals: goalsBy.get(t.id) ?? 0 });

  // O dump de 2026 tem entradas de escalação sem player_id (jogador não identificado): ficam de fora.
  const players: FixturePlayer[] = arr(f.lineups).filter((lineup) => num(lineup.player_id) !== null && num(lineup.team_id) !== null).map((lineup) => {
    const details = arr(lineup.details);
    const player = obj(lineup.player);
    const detailed = obj(lineup.detailedposition) ?? obj(lineup.detailedPosition);
    const profileDetailedId = num(player?.detailed_position_id);
    return {
      playerId: num(lineup.player_id)!,
      name: str(player?.display_name) ?? str(lineup.player_name) ?? String(lineup.player_id),
      teamId: num(lineup.team_id)!,
      started: num(lineup.type_id) === LINEUP_STARTER,
      positionId: num(player?.position_id) ?? num(lineup.position_id),
      lineupPosition: detailed ? mapPosition(num(lineup.position_id), str(detailed.name)) : null,
      profilePosition: mapPosition(
        num(player?.position_id) ?? num(lineup.position_id),
        profileDetailedId !== null ? (DETAILED_POSITION_IDS[profileDetailedId] ?? null) : null,
      ),
      stats: statLineFromDetails(details),
      hasStats: details.length > 0,
    };
  });

  return {
    fixtureId: num(f.id)!,
    roundId: num(f.round_id),
    roundName: str(obj(f.round)?.name),
    startingAt: str(f.starting_at),
    stateCode,
    status: matchStatusFromState(stateCode),
    home: team(homeRaw),
    away: team(awayRaw),
    players,
  };
}
