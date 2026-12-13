import { supabase } from './supabase';
import type { RankingPeriod } from '@/domain/ranking-periods';

export type LeagueRankingRow = {
  league_id: number;
  team_id: number;
  team_name: string;
  user_id: string;
  display_name: string | null;
  /** Primeira rodada que conta para o membro nesta liga (quem entra começa zerado). */
  from_round_number: number | null;
  total_points: number;
  last_round_points: number | null;
  rounds_scored: number;
  rank: number;
};

export type MyLeague = {
  id: number;
  name: string;
  owner_id: string;
  members: number;
  myRank: number | null;
};

/** Ligas de que o usuário participa, com nº de membros e a posição dele. */
export async function fetchMyLeagues(userId: string): Promise<MyLeague[]> {
  const [leagues, ranks] = await Promise.all([
    supabase.from('leagues').select('id, name, owner_id, league_members(count)').order('created_at', { ascending: false }),
    supabase.from('league_ranking').select('league_id, rank').eq('user_id', userId),
  ]);
  if (leagues.error) throw leagues.error;
  const rankBy = new Map((ranks.data ?? []).map((r) => [r.league_id as number, Number(r.rank)]));
  return (leagues.data ?? []).map((l) => ({
    id: l.id as number,
    name: l.name as string,
    owner_id: l.owner_id as string,
    members: ((l.league_members as unknown as { count: number }[])[0]?.count ?? 0) as number,
    myRank: rankBy.get(l.id as number) ?? null,
  }));
}

/** Iniciais para o selo da liga: "Resenha do Bairro" → "RB". */
export function leagueInitials(name: string): string {
  const words = name
    .split(/\s+/)
    .filter((w) => w.length > 2 || /^[A-ZÀ-Ú]/.test(w))
    .filter(Boolean);
  const letters = (words.length ? words : [name]).map((w) => w[0]!.toUpperCase());
  return letters.slice(0, 2).join('') || '?';
}

/** Linha do ranking da liga num período (função league_ranking_period). */
export type LeaguePeriodRow = {
  team_id: number;
  team_name: string;
  user_id: string;
  display_name: string | null;
  from_round_number: number | null;
  /** Pontos no período. Na "Última rodada", nulo = o time não pontuou nela. */
  points: number | null;
  rounds_scored: number;
  /** Parcial da rodada em andamento (nulo sem rodada ao vivo). */
  live_points: number | null;
  rank: number;
  round_number: number | null;
  round_live: boolean;
};

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function fetchLeagueRanking(leagueId: number, period: RankingPeriod, month: string | null): Promise<LeaguePeriodRow[]> {
  const { data, error } = await supabase.rpc('league_ranking_period', {
    p_league_id: leagueId,
    p_period: period,
    p_month: period === 'month' ? month : null,
  });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    team_id: Number(r.team_id),
    team_name: String(r.team_name),
    user_id: String(r.user_id),
    display_name: (r.display_name as string | null) ?? null,
    from_round_number: num(r.from_round_number),
    points: num(r.points),
    rounds_scored: Number(r.rounds_scored ?? 0),
    live_points: num(r.live_points),
    rank: Number(r.rank),
    round_number: num(r.round_number),
    round_live: Boolean(r.round_live),
  }));
}

/** Meses com rodada consolidada na temporada da liga ("2027-02-01"), mais recente primeiro. */
export async function fetchLeagueMonths(leagueId: number): Promise<string[]> {
  const { data, error } = await supabase.rpc('league_ranking_months', { p_league_id: leagueId });
  if (error) throw error;
  return ((data ?? []) as unknown[]).map((m) => String(m).slice(0, 10));
}
