// Payload da Sportmonks -> linhas das tabelas do Golaço FG.
// Código puro (sem Deno, sem rede, sem banco) para rodar na Edge Function, no script
// de carga do dump e no Vitest.

import { mapPosition, type PlayerPosition, SPORTMONKS_HEAD_COACH_POSITION_ID } from './mapping.ts';
import type { SmFixture, SmPerson, SmRound, SmSeason, SmSquadEntry, SmTeam } from './types.ts';

export type MatchStatus = 'scheduled' | 'live' | 'finished' | 'postponed' | 'cancelled';

/** state_id da Sportmonks (GET /football/states) -> matches.status. */
const STATE_TO_STATUS: Record<number, MatchStatus> = {
  1: 'scheduled', // NS
  13: 'scheduled', // TBA
  16: 'scheduled', // DELAYED (ainda não começou)
  26: 'scheduled', // PENDING
  2: 'live', // INPLAY_1ST_HALF
  3: 'live', // HT
  4: 'live', // BREAK
  6: 'live', // INPLAY_ET
  9: 'live', // INPLAY_PENALTIES
  11: 'live', // SUSPENDED
  18: 'live', // INTERRUPTED
  19: 'live', // AWAITING_UPDATES (dados ainda chegando)
  21: 'live', // EXTRA_TIME_BREAK
  22: 'live', // INPLAY_2ND_HALF
  23: 'live', // INPLAY_ET_2ND_HALF
  25: 'live', // PEN_BREAK
  5: 'finished', // FT
  7: 'finished', // AET
  8: 'finished', // FT_PEN
  14: 'finished', // WO
  17: 'finished', // AWARDED
  10: 'postponed', // POSTPONED
  12: 'cancelled', // CANCELLED
  15: 'cancelled', // ABANDONED
  20: 'cancelled', // DELETED
};

export function mapMatchStatus(stateId: number): MatchStatus {
  return STATE_TO_STATUS[stateId] ?? 'scheduled';
}

export interface SeasonRow {
  year: number;
  name: string;
  sportmonks_season_id: number;
}

export function seasonRow(season: SmSeason): SeasonRow {
  const year = Number.parseInt(String(season.name).slice(0, 4), 10);
  if (!Number.isInteger(year)) throw new Error(`Temporada ${season.id} sem ano no nome: "${season.name}"`);
  return { year, name: `Brasileirão Série A ${year}`, sportmonks_season_id: season.id };
}

export interface RoundRow {
  number: number;
  sportmonks_round_id: number;
}

export function roundRows(rounds: readonly SmRound[]): RoundRow[] {
  return rounds
    .map((r) => ({ number: Number.parseInt(r.name, 10), sportmonks_round_id: r.id }))
    .filter((r) => Number.isInteger(r.number) && r.number >= 1 && r.number <= 38)
    .sort((a, b) => a.number - b.number);
}

export interface ClubRow {
  sportmonks_team_id: number;
  name: string;
  short_name: string;
  code: string;
  logo_url: string | null;
}

/**
 * URL de imagem da Sportmonks (image_path) que vale mostrar: https e não o placeholder genérico
 * (a Sportmonks devolve ".../placeholder.png" quando não tem a foto). Nulo = app usa sigla + cor.
 */
export function imageUrl(raw: string | null | undefined): string | null {
  const url = (raw ?? '').trim();
  if (!/^https:\/\/\S+$/i.test(url)) return null;
  if (/placeholder/i.test(url)) return null;
  return url;
}

/** Sigla de 3 letras maiúsculas sem acento (constraint clubs.code). */
export function normalizeCode(raw: string | null | undefined): string {
  return lettersOnly(raw).slice(0, 3);
}

function lettersOnly(raw: string | null | undefined): string {
  return (raw ?? '')
    .normalize('NFD')
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase();
}

/**
 * Escolhe uma sigla única: short_code da Sportmonks; se faltar ou colidir,
 * usa letras do nome. `taken` recebe as siglas já usadas e é atualizado.
 */
export function pickClubCode(team: SmTeam, taken: Set<string>): string {
  const letters = lettersOnly(team.name) + 'XXX';
  const candidates = [normalizeCode(team.short_code), letters.slice(0, 3)];
  for (let i = 3; i < letters.length; i++) candidates.push(letters.slice(0, 2) + letters[i]);
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') candidates.push(letters.slice(0, 2) + c);
  for (const code of candidates) {
    if (/^[A-Z]{3}$/.test(code) && !taken.has(code)) {
      taken.add(code);
      return code;
    }
  }
  throw new Error(`Sem sigla livre para o clube ${team.id} (${team.name})`);
}

export function clubFields(team: SmTeam): Omit<ClubRow, 'code'> {
  return { sportmonks_team_id: team.id, name: team.name, short_name: team.name, logo_url: imageUrl(team.image_path) };
}

export interface PlayerFields {
  sportmonks_player_id: number;
  sportmonks_team_id: number;
  name: string;
  display_name: string;
  position: PlayerPosition | null;
  sportmonks_position_id: number | null;
  sportmonks_detailed_position_id: number | null;
  photo_url: string | null;
}

function personNames(person: SmPerson | null | undefined, fallback: string): { name: string; display_name: string } {
  const name = person?.name || person?.common_name || person?.display_name || fallback;
  const display = person?.display_name || person?.common_name || name;
  return { name, display_name: display };
}

/**
 * Jogador do elenco. A posição vem do cadastro do jogador (position_id + detailed_position_id,
 * que andam juntos); se faltar, usa a posição do elenco na temporada.
 */
export function playerFromSquad(entry: SmSquadEntry): PlayerFields {
  const p = entry.player;
  const positionId = p?.position_id ?? entry.position_id ?? null;
  const detailedId = p?.detailed_position_id ?? null;
  return {
    sportmonks_player_id: entry.player_id,
    sportmonks_team_id: entry.team_id,
    ...personNames(p, `Jogador ${entry.player_id}`),
    position: mapPosition(positionId, detailedId),
    sportmonks_position_id: positionId,
    sportmonks_detailed_position_id: detailedId,
    photo_url: imageUrl(p?.image_path),
  };
}

/** Jogadores que entraram em súmula mas não estão em nenhum elenco (ex.: saíram no meio da temporada). */
export function playersFromLineups(fixtures: readonly SmFixture[]): PlayerFields[] {
  const byId = new Map<number, PlayerFields>();
  const ordered = [...fixtures].sort((a, b) => (a.starting_at ?? '').localeCompare(b.starting_at ?? ''));
  for (const f of ordered) {
    for (const lu of f.lineups ?? []) {
      if (!lu.player_id) continue;
      const p = lu.player;
      const positionId = p?.position_id ?? lu.position_id ?? null;
      const detailedId = p?.detailed_position_id ?? null;
      // O último jogo define o clube.
      byId.set(lu.player_id, {
        sportmonks_player_id: lu.player_id,
        sportmonks_team_id: lu.team_id,
        ...personNames(p, lu.player_name ?? `Jogador ${lu.player_id}`),
        position: mapPosition(positionId, detailedId),
        sportmonks_position_id: positionId,
        sportmonks_detailed_position_id: detailedId,
        photo_url: imageUrl(p?.image_path),
      });
    }
  }
  return [...byId.values()];
}

export interface CoachFields {
  sportmonks_coach_id: number;
  sportmonks_team_id: number;
  name: string;
  display_name: string;
  photo_url: string | null;
}

/** Técnico principal ativo de cada clube (team.coaches, position_id 221). */
export function headCoaches(teams: readonly SmTeam[], today: string): CoachFields[] {
  const out: CoachFields[] = [];
  for (const team of teams) {
    const current = (team.coaches ?? [])
      .filter((c) => c.position_id === SPORTMONKS_HEAD_COACH_POSITION_ID && c.active)
      .filter((c) => !c.end || c.end >= today.slice(0, 10))
      .sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
    const c = current[0];
    if (!c) continue;
    out.push({
      sportmonks_coach_id: c.coach_id,
      sportmonks_team_id: team.id,
      ...personNames(c.coach, `Técnico ${c.coach_id}`),
      photo_url: imageUrl(c.coach?.image_path),
    });
  }
  return out;
}

export interface MatchFields {
  sportmonks_fixture_id: number;
  sportmonks_round_id: number | null;
  home_team_id: number;
  away_team_id: number;
  kickoff_at: string | null;
  status: MatchStatus;
  home_score: number | null;
  away_score: number | null;
  /** Fim do último período (periods.ended), só para jogo encerrado. */
  finished_at: string | null;
}

function toIsoUtc(fixture: SmFixture): string | null {
  if (typeof fixture.starting_at_timestamp === 'number') {
    return new Date(fixture.starting_at_timestamp * 1000).toISOString();
  }
  if (fixture.starting_at) return new Date(fixture.starting_at.replace(' ', 'T') + 'Z').toISOString();
  return null;
}

export function matchFields(fixture: SmFixture): MatchFields {
  const parts = fixture.participants ?? [];
  const home = parts.find((p) => p.meta?.location === 'home');
  const away = parts.find((p) => p.meta?.location === 'away');
  if (!home || !away) throw new Error(`Jogo ${fixture.id} sem mandante/visitante em participants`);
  const status = mapMatchStatus(fixture.state_id);
  const goals = (teamId: number): number | null => {
    const s = (fixture.scores ?? []).find((x) => x.description === 'CURRENT' && x.participant_id === teamId);
    const g = s?.score?.goals;
    return typeof g === 'number' ? g : null;
  };
  const hasScore = status === 'live' || status === 'finished';
  const ends = (fixture.periods ?? []).map((p) => p.ended).filter((e): e is number => typeof e === 'number');
  return {
    sportmonks_fixture_id: fixture.id,
    sportmonks_round_id: fixture.round_id ?? null,
    home_team_id: home.id,
    away_team_id: away.id,
    kickoff_at: toIsoUtc(fixture),
    status,
    home_score: hasScore ? (goals(home.id) ?? 0) : null,
    away_score: hasScore ? (goals(away.id) ?? 0) : null,
    finished_at: status === 'finished' && ends.length ? new Date(Math.max(...ends) * 1000).toISOString() : null,
  };
}
