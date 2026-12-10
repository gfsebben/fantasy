import { supabase } from './supabase';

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
