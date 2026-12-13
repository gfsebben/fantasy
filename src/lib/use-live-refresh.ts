import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/** Intervalo da atualização automática durante a rodada. O servidor recalcula as parciais a cada minuto. */
export const LIVE_REFRESH_MS = 30_000;

/**
 * Carrega ao abrir a tela e, enquanto `live` for verdadeiro, recarrega sozinho a cada `intervalMs`
 * (só com a tela à vista e o app em primeiro plano). Ao voltar para o app, recarrega na hora.
 * Também entrega o "puxar para atualizar" (refreshing/onRefresh) e a hora da última atualização.
 */
export function useLiveRefresh(load: () => Promise<unknown>, live: boolean, intervalMs = LIVE_REFRESH_MS) {
  const [focused, setFocused] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const busy = useRef(false);

  const run = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await loadRef.current();
      setUpdatedAt(new Date());
    } finally {
      busy.current = false;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void run();
      return () => setFocused(false);
    }, [run, load]),
  );

  useEffect(() => {
    if (!focused || !live) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (!timer) timer = setInterval(() => void run(), intervalMs);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    if (AppState.currentState !== 'background') start();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        void run();
        start();
      } else {
        stop();
      }
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [focused, live, intervalMs, run]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await run().catch(() => undefined);
    setRefreshing(false);
  }, [run]);

  return { refreshing, onRefresh, updatedAt, refresh: run };
}

/** "Atualizado às 21h05 · atualiza sozinho a cada 30 s". */
export function updatedLabel(updatedAt: Date | null, live: boolean): string | null {
  if (!updatedAt) return null;
  const hh = String(updatedAt.getHours()).padStart(2, '0');
  const mm = String(updatedAt.getMinutes()).padStart(2, '0');
  return `Atualizado às ${hh}h${mm}${live ? ' · atualiza sozinho a cada 30 s' : ''}`;
}
