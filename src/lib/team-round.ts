// Time de um usuário numa rodada, do jeito que a tela mostra: quem conta, quem ficou no banco,
// pontos de cada um, o porquê (scouts) e se já jogou, está jogando ou ainda falta jogar.
// Serve para o próprio time (rodada ao vivo, escalação) e para o time dos outros na liga.
// O RLS só deixa ver a escalação dos outros com o mercado da rodada fechado.

import { useEffect, useState } from 'react';

import type { RoundMatch } from '@/domain/fixtures';
import type { Formation, Position } from '@/domain/formations';
import { round2 } from '@/domain/game/points';
import { parseScoringRules, type ScoringRuleRow } from '@/domain/game/rules';
import type { ScoreBreakdownItem, ScoringRule, ScoutCounts } from '@/domain/game/scouts';
import { playState, scoutBreakdown, type MatchStatus, type PlayState } from '@/domain/player-round';

import { supabase } from './supabase';

export type RoundRole = 'starter' | 'substitute' | 'luxury_reserve' | 'coach' | 'bench';

export type RoundPlayer = {
  playerId: number;
  name: string;
  position: Position;
  clubId: number | null;
  clubCode: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  logoUrl: string | null;
  photoUrl: string | null;
  role: RoundRole;
  /** Quem ele substituiu (reserva que entrou) ou por quem foi substituído (titular que não jogou). */
  replacedPlayerId: number | null;
  replacedBy: number | null;
  isCaptain: boolean;
  isLuxury: boolean;
  /** Pontos que contam para o time (com o ×1,5 do capitão); nulo = ainda sem pontuação. */
  points: number | null;
  basePoints: number | null;
  state: PlayState;
  scouts: ScoreBreakdownItem[];
  match: RoundMatch | null;
};

export type TeamRound = {
  teamId: number;
  roundId: number;
  roundNumber: number;
  formation: Formation | null;
  status: 'partial' | 'final' | null;
  total: number | null;
  /** Titulares que contam (com os reservas que entraram), na ordem GOL, LAT, ZAG, MEI, ATA, TEC. */
  lineup: RoundPlayer[];
  /** Reservas que não entraram e titulares que saíram. */
  bench: RoundPlayer[];
  matches: RoundMatch[];
  hasLineup: boolean;
};

type Entry = {
  player_id: number;
  position: Position;
  role: RoundRole;
  replaced_player_id: number | null;
  is_captain: boolean;
  base_points: number | string;
  points: number | string;
};

const ORDER: Position[] = ['GOL', 'LAT', 'ZAG', 'MEI', 'ATA', 'TEC'];
const MATCH_SELECT =
  'id, status, kickoff_at, home_club_id, away_club_id, home_score, away_score, ' +
  'home:clubs!matches_home_club_id_fkey(code, short_name, logo_url), away:clubs!matches_away_club_id_fkey(code, short_name, logo_url)';

const rulesCache = new Map<number, ScoringRule[]>();

export async function fetchScoringRules(seasonId: number): Promise<ScoringRule[]> {
  const cached = rulesCache.get(seasonId);
  if (cached) return cached;
  const { data, error } = await supabase
    .from('scoring_rules')
    .select('code, points, applies_to, enabled')
    .eq('season_id', seasonId)
    .order('sort_order');
  if (error) throw error;
  const rules = parseScoringRules((data ?? []) as ScoringRuleRow[]);
  rulesCache.set(seasonId, rules);
  return rules;
}

/** Nomes dos scouts ("G" → "Gol"), para as folhas de detalhe. */
export function useScoutNames(seasonId: number | null | undefined): Map<string, string> {
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!seasonId) return;
    void supabase
      .from('scoring_rules')
      .select('code, name')
      .eq('season_id', seasonId)
      .then(({ data }) => setNames(new Map((data ?? []).map((r) => [r.code as string, r.name as string]))));
  }, [seasonId]);
  return names;
}

export async function fetchTeamRound(teamId: number, roundId: number): Promise<TeamRound> {
  const [roundRes, scoreRes, lineupRes, matchRes] = await Promise.all([
    supabase.from('rounds').select('id, number, season_id').eq('id', roundId).single(),
    supabase.from('team_round_scores').select('points, status, entries').eq('team_id', teamId).eq('round_id', roundId).maybeSingle(),
    supabase
      .from('lineups')
      .select('formation, captain_player_id, luxury_reserve_player_id, lineup_players(player_id, slot, position)')
      .eq('team_id', teamId)
      .eq('round_id', roundId)
      .maybeSingle(),
    supabase.from('matches').select(MATCH_SELECT).eq('round_id', roundId).order('kickoff_at'),
  ]);
  if (roundRes.error) throw roundRes.error;
  const seasonId = Number(roundRes.data.season_id);
  const matches = (matchRes.data ?? []) as unknown as RoundMatch[];
  const lineup = lineupRes.data as {
    formation: Formation;
    captain_player_id: number | null;
    luxury_reserve_player_id: number | null;
    lineup_players: { player_id: number; slot: 'starter' | 'bench'; position: Position }[];
  } | null;
  const entries = ((scoreRes.data?.entries ?? []) as Entry[]).map((e) => ({
    ...e,
    points: Number(e.points),
    base_points: Number(e.base_points),
  }));

  const picks = lineup?.lineup_players ?? [];
  const ids = [...new Set([...picks.map((p) => p.player_id), ...entries.map((e) => e.player_id)])];
  const matchIds = matches.map((m) => m.id);

  const [playersRes, scoresRes, statsRes, rules] = await Promise.all([
    ids.length
      ? supabase
          .from('players')
          .select('id, display_name, position, club_id, photo_url, clubs(code, primary_color, secondary_color, logo_url)')
          .in('id', ids)
      : Promise.resolve({ data: [] as unknown[] }),
    ids.length
      ? supabase.from('player_round_scores').select('player_id, points, played').eq('round_id', roundId).in('player_id', ids)
      : Promise.resolve({ data: [] as unknown[] }),
    ids.length && matchIds.length
      ? supabase.from('match_player_stats').select('player_id, minutes_played, scouts').in('match_id', matchIds).in('player_id', ids)
      : Promise.resolve({ data: [] as unknown[] }),
    fetchScoringRules(seasonId).catch(() => [] as ScoringRule[]),
  ]);

  type PlayerRow = {
    id: number;
    display_name: string;
    position: Position | null;
    club_id: number | null;
    photo_url: string | null;
    clubs: { code: string; primary_color: string | null; secondary_color: string | null; logo_url: string | null } | null;
  };
  const players = new Map(((playersRes.data ?? []) as PlayerRow[]).map((p) => [p.id, p]));
  const scores = new Map(
    ((scoresRes.data ?? []) as { player_id: number; points: number | string; played: boolean }[]).map((s) => [
      s.player_id,
      { points: Number(s.points), played: s.played },
    ]),
  );
  const stats = new Map(
    ((statsRes.data ?? []) as { player_id: number; minutes_played: number; scouts: ScoutCounts }[]).map((s) => [s.player_id, s]),
  );
  const matchOfClub = new Map<number, RoundMatch>();
  for (const m of matches) {
    if (!matchOfClub.has(m.home_club_id)) matchOfClub.set(m.home_club_id, m);
    if (!matchOfClub.has(m.away_club_id)) matchOfClub.set(m.away_club_id, m);
  }
  const pickPosition = new Map(picks.map((p) => [p.player_id, p.position]));

  function build(id: number, role: RoundRole, extra: Partial<RoundPlayer> = {}): RoundPlayer {
    const p = players.get(id);
    const position = (pickPosition.get(id) ?? p?.position ?? 'MEI') as Position;
    const match = p?.club_id != null ? (matchOfClub.get(p.club_id) ?? null) : null;
    const score = scores.get(id);
    const stat = stats.get(id);
    const played = score?.played ?? (stat ? stat.minutes_played > 0 : false);
    return {
      playerId: id,
      name: p?.display_name ?? `Jogador ${id}`,
      position,
      clubId: p?.club_id ?? null,
      clubCode: p?.clubs?.code ?? null,
      primaryColor: p?.clubs?.primary_color ?? null,
      secondaryColor: p?.clubs?.secondary_color ?? null,
      logoUrl: p?.clubs?.logo_url ?? null,
      photoUrl: p?.photo_url ?? null,
      role,
      replacedPlayerId: null,
      replacedBy: null,
      isCaptain: false,
      isLuxury: lineup?.luxury_reserve_player_id === id,
      points: score ? score.points : null,
      basePoints: score ? score.points : null,
      state: playState(match?.status as MatchStatus | undefined, played, position === 'TEC'),
      scouts: scoutBreakdown(stat?.scouts, position, rules),
      match,
      ...extra,
    };
  }

  const byOrder = (a: RoundPlayer, b: RoundPlayer) => ORDER.indexOf(a.position) - ORDER.indexOf(b.position);
  let team: RoundPlayer[];
  let bench: RoundPlayer[];

  if (entries.length) {
    // Rodada já pontuada: o motor diz quem conta (e quem entrou no lugar de quem).
    const counted = new Set(entries.map((e) => e.player_id));
    const replacedBy = new Map(entries.filter((e) => e.replaced_player_id).map((e) => [e.replaced_player_id!, e.player_id]));
    team = entries.map((e) =>
      build(e.player_id, e.role, {
        position: e.position,
        replacedPlayerId: e.replaced_player_id,
        isCaptain: e.is_captain,
        points: e.points,
        basePoints: e.base_points,
      }),
    );
    bench = picks
      .filter((p) => !counted.has(p.player_id))
      .map((p) => build(p.player_id, 'bench', { replacedBy: replacedBy.get(p.player_id) ?? null }));
  } else {
    // Ainda sem pontuação (mercado fechou, jogos não começaram): a escalação como foi salva.
    team = picks
      .filter((p) => p.slot === 'starter')
      .map((p) => {
        const isCaptain = lineup?.captain_player_id === p.player_id;
        const r = build(p.player_id, p.position === 'TEC' ? 'coach' : 'starter', { isCaptain });
        return isCaptain && r.points !== null ? { ...r, points: round2(r.points * 1.5) } : r;
      });
    bench = picks.filter((p) => p.slot === 'bench').map((p) => build(p.player_id, 'bench'));
  }
  team.sort(byOrder);
  bench.sort(byOrder);

  const total = scoreRes.data ? Number(scoreRes.data.points) : null;
  return {
    teamId,
    roundId,
    roundNumber: Number(roundRes.data.number),
    formation: lineup?.formation ?? null,
    status: (scoreRes.data?.status as 'partial' | 'final' | undefined) ?? null,
    total,
    lineup: team,
    bench,
    matches,
    hasLineup: picks.length > 0 || entries.length > 0,
  };
}

/**
 * Rodadas em que dá para ver o time: as que têm escalação visível (o RLS esconde a dos outros com o
 * mercado aberto). Mais recente primeiro. Com `skipRoundId`, pula a rodada do mercado aberto (o
 * próprio rascunho não é "time da rodada").
 */
export async function fetchTeamRounds(teamId: number, skipRoundId?: number | null): Promise<{ id: number; number: number }[]> {
  const { data, error } = await supabase
    .from('lineups')
    .select('round_id, rounds(number)')
    .eq('team_id', teamId);
  if (error) throw error;
  return ((data ?? []) as unknown as { round_id: number; rounds: { number: number } | null }[])
    .filter((l) => l.round_id !== skipRoundId)
    .map((l) => ({ id: l.round_id, number: Number(l.rounds?.number ?? 0) }))
    .sort((a, b) => b.number - a.number);
}
