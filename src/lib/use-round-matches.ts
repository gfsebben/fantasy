import { useCallback, useEffect, useMemo, useState } from 'react';

import { fixturesByClub, type RoundMatch } from '@/domain/fixtures';

import { supabase } from './supabase';

const SELECT =
  'id, status, kickoff_at, home_club_id, away_club_id, home_score, away_score, ' +
  'home:clubs!matches_home_club_id_fkey(code, short_name, logo_url), away:clubs!matches_away_club_id_fkey(code, short_name, logo_url)';

/** Jogos de uma rodada, em ordem de horário, e o jogo de cada clube. */
export function useRoundMatches(roundId: number | null | undefined) {
  const [matches, setMatches] = useState<RoundMatch[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!roundId) return setMatches([]);
    setLoading(true);
    const { data } = await supabase.from('matches').select(SELECT).eq('round_id', roundId).order('kickoff_at');
    setMatches((data ?? []) as unknown as RoundMatch[]);
    setLoading(false);
  }, [roundId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const byClub = useMemo(() => fixturesByClub(matches), [matches]);
  return { matches, byClub, loading, reload };
}
