import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { isFormation } from '@/domain/formations';
import {
  addStarter,
  changeFormation,
  DEFAULT_LINEUP_CONFIG,
  emptyDraft,
  removePlayer,
  sellAll,
  setBench,
  setCaptain,
  toggleLuxury,
  toSaveLineupArgs,
  validateDraft,
  withinBudget,
  type Draft,
  type DraftPlayer,
  type DraftResult,
  type LineupConfig,
} from '@/domain/lineup-draft';
import type { Formation } from '@/domain/formations';

import { useGameState } from './game-state';
import { supabase } from './supabase';
import type { MarketPlayer, SavedLineup } from './types';

export type LineupPlayer = DraftPlayer & { market: MarketPlayer };

type LineupStoreValue = {
  loading: boolean;
  error: unknown;
  /** Jogadores com preço na rodada da vez, por id. */
  players: ReadonlyMap<number, LineupPlayer>;
  marketList: MarketPlayer[];
  draft: Draft;
  config: LineupConfig;
  /** Escalação salva no servidor difere do rascunho? */
  dirty: boolean;
  /** O usuário salvou a escalação desta rodada (a cópia automática da rodada anterior não conta). */
  hasSaved: boolean;
  /** A rodada começou com a cópia automática do time anterior e o usuário ainda não salvou. */
  carriedOver: boolean;
  issues: string[];
  reload: () => Promise<void>;
  /** As ações retornam a mensagem de erro, ou null se deu certo. */
  addStarter: (playerId: number) => string | null;
  setBench: (playerId: number) => string | null;
  remove: (playerId: number) => void;
  /** Vende o time inteiro (só no rascunho: a escalação salva vale até salvar outra). */
  sellAll: () => void;
  setCaptain: (playerId: number) => string | null;
  toggleLuxury: (playerId: number) => string | null;
  changeFormation: (formation: Formation) => LineupPlayer[];
  save: () => Promise<void>;
  discard: () => void;
};

const LineupStoreContext = createContext<LineupStoreValue | null>(null);

function sameDraft(a: Draft, b: Draft) {
  const sorted = (x: number[]) => [...x].sort((m, n) => m - n).join(',');
  return (
    a.formation === b.formation &&
    a.captainId === b.captainId &&
    a.luxuryId === b.luxuryId &&
    sorted(a.starters) === sorted(b.starters) &&
    sorted(a.bench) === sorted(b.bench)
  );
}

function fromSaved(saved: SavedLineup): Draft {
  return {
    formation: isFormation(saved.formation) ? saved.formation : '4-3-3',
    starters: saved.lineup_players.filter((p) => p.slot === 'starter').map((p) => p.player_id),
    bench: saved.lineup_players.filter((p) => p.slot === 'bench').map((p) => p.player_id),
    captainId: saved.captain_player_id,
    luxuryId: saved.luxury_reserve_player_id,
  };
}

const LINEUP_SELECT = 'id, round_id, formation, carried_over, captain_player_id, luxury_reserve_player_id, lineup_players(player_id, slot)';

export function LineupStoreProvider({ children }: { children: ReactNode }) {
  const { state, refresh: refreshGame } = useGameState();
  const roundId = state?.round?.id ?? null;
  const teamId = state?.team?.id ?? null;
  const seasonId = state?.season?.id ?? null;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [marketList, setMarketList] = useState<MarketPlayer[]>([]);
  const [config, setConfig] = useState<LineupConfig>(DEFAULT_LINEUP_CONFIG);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [carriedOver, setCarriedOver] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft());

  const reload = useCallback(async () => {
    if (!roundId || !teamId || !seasonId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const [market, season, current, previous] = await Promise.all([
      supabase.from('market_players').select('*').eq('round_id', roundId).order('price', { ascending: false }).range(0, 1999),
      supabase.from('seasons').select('lineup_config').eq('id', seasonId).single(),
      supabase.from('lineups').select(LINEUP_SELECT).eq('team_id', teamId).eq('round_id', roundId).maybeSingle(),
      // Sem escalação nesta rodada: começa da última que o time salvou.
      supabase
        .from('lineups')
        .select(LINEUP_SELECT)
        .eq('team_id', teamId)
        .lt('round_id', roundId)
        .order('round_id', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    const firstError = market.error ?? season.error ?? current.error;
    if (firstError) {
      setError(firstError);
      setLoading(false);
      return;
    }
    setError(null);
    setMarketList((market.data ?? []) as MarketPlayer[]);
    const cfg = (season.data?.lineup_config ?? {}) as { bench_costs?: boolean; bench_price_cap?: boolean };
    setConfig({
      benchCosts: cfg.bench_costs ?? DEFAULT_LINEUP_CONFIG.benchCosts,
      benchPriceCap: cfg.bench_price_cap ?? DEFAULT_LINEUP_CONFIG.benchPriceCap,
    });
    const currentLineup = (current.data ?? null) as unknown as SavedLineup | null;
    const currentDraft = currentLineup ? fromSaved(currentLineup) : null;
    setSaved(currentDraft);
    setCarriedOver(currentLineup?.carried_over === true);
    const start =
      currentDraft ?? (previous.data ? fromSaved(previous.data as unknown as SavedLineup) : emptyDraft());
    setDraft(start);
    setLoading(false);
  }, [roundId, teamId, seasonId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const players = useMemo(() => {
    const map = new Map<number, LineupPlayer>();
    for (const m of marketList) {
      map.set(m.player_id, {
        id: m.player_id,
        name: m.display_name,
        position: m.position,
        price: Number(m.price),
        clubCode: m.club_code,
        market: m,
      });
    }
    return map;
  }, [marketList]);

  // Rascunho vindo da rodada anterior pode ter jogador sem preço agora: tira ao montar.
  useEffect(() => {
    if (loading || players.size === 0) return;
    setDraft((d) => {
      const gone = [...d.starters, ...d.bench].filter((id) => !players.has(id));
      return gone.length ? gone.reduce((acc, id) => removePlayer(acc, id), d) : d;
    });
  }, [loading, players]);

  const apply = useCallback(
    (fn: (d: Draft) => DraftResult): string | null => {
      const result = fn(draft);
      if (!result.ok) return result.error;
      setDraft(result.draft);
      return null;
    },
    [draft],
  );

  const balance = Number(state?.team?.balance ?? 0);
  const issues = useMemo(() => validateDraft(draft, players, balance, config), [draft, players, balance, config]);

  const value: LineupStoreValue = {
    loading,
    error,
    players,
    marketList,
    draft,
    config,
    dirty: saved ? !sameDraft(saved, draft) : draft.starters.length > 0,
    hasSaved: saved !== null && !carriedOver,
    carriedOver: saved !== null && carriedOver,
    issues,
    reload,
    // Não deixa contratar além do patrimônio: melhor avisar na hora do que no fim da escalação.
    addStarter: (id) => {
      const p = players.get(id);
      return p
        ? apply((d) => withinBudget(d, addStarter(d, p, players), p, players, balance, config))
        : 'Jogador indisponível nesta rodada.';
    },
    setBench: (id) => {
      const p = players.get(id);
      return p
        ? apply((d) => withinBudget(d, setBench(d, p, players), p, players, balance, config))
        : 'Jogador indisponível nesta rodada.';
    },
    remove: (id) => setDraft((d) => removePlayer(d, id)),
    sellAll: () => setDraft((d) => sellAll(d)),
    setCaptain: (id) => {
      const p = players.get(id);
      return p ? apply((d) => setCaptain(d, p)) : 'Jogador indisponível nesta rodada.';
    },
    toggleLuxury: (id) => apply((d) => toggleLuxury(d, id)),
    changeFormation: (formation) => {
      const { draft: next, removed } = changeFormation(draft, formation, players);
      setDraft(next);
      return removed.map((p) => players.get(p.id)).filter((p): p is LineupPlayer => p !== undefined);
    },
    save: async () => {
      if (!roundId) throw new Error('Sem rodada aberta.');
      const { error: rpcError } = await supabase.rpc('save_lineup', toSaveLineupArgs(draft, roundId));
      if (rpcError) throw rpcError;
      setSaved(draft);
      setCarriedOver(false);
      void refreshGame();
    },
    discard: () => setDraft(saved ?? emptyDraft(draft.formation)),
  };

  return <LineupStoreContext.Provider value={value}>{children}</LineupStoreContext.Provider>;
}

export function useLineupStore(): LineupStoreValue {
  const ctx = useContext(LineupStoreContext);
  if (!ctx) throw new Error('useLineupStore fora do LineupStoreProvider');
  return ctx;
}
