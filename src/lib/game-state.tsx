import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from './auth';
import { supabase } from './supabase';
import type { GameState } from './types';

type GameStateValue = {
  state: GameState | null;
  loading: boolean;
  error: unknown;
  refresh: () => Promise<void>;
  /** Diferença (ms) entre o relógio do servidor e o do aparelho. Somar a Date.now(). */
  clockOffsetMs: number;
};

const GameStateContext = createContext<GameStateValue>({
  state: null,
  loading: true,
  error: null,
  refresh: async () => {},
  clockOffsetMs: 0,
});

export function GameStateProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<GameState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  const refresh = useCallback(async () => {
    if (!userId) {
      setState(null);
      setLoading(false);
      return;
    }
    const sentAt = Date.now();
    const { data, error: rpcError } = await supabase.rpc('get_game_state');
    if (rpcError) {
      setError(rpcError);
    } else {
      const next = data as GameState;
      const receivedAt = Date.now();
      setClockOffsetMs(new Date(next.server_now).getTime() - (sentAt + receivedAt) / 2);
      setState(next);
      setError(null);
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ state, loading, error, refresh, clockOffsetMs }),
    [state, loading, error, refresh, clockOffsetMs],
  );
  return <GameStateContext.Provider value={value}>{children}</GameStateContext.Provider>;
}

export function useGameState() {
  return useContext(GameStateContext);
}

/** Agora, no relógio do servidor. */
export function useServerNow(intervalMs = 15_000): number {
  const { clockOffsetMs } = useGameState();
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);
  useEffect(() => {
    setNow(Date.now() + clockOffsetMs);
    const id = setInterval(() => setNow(Date.now() + clockOffsetMs), intervalMs);
    return () => clearInterval(id);
  }, [clockOffsetMs, intervalMs]);
  return now;
}
