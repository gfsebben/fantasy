import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect } from 'react';

// Convite aberto antes do login (ou antes de criar o time): guardado no aparelho e
// retomado assim que a pessoa estiver pronta para entrar na liga.
const KEY = 'golaco:pending-invite';

export async function savePendingInvite(code: string) {
  await AsyncStorage.setItem(KEY, code);
}

export async function takePendingInvite(): Promise<string | null> {
  const code = await AsyncStorage.getItem(KEY);
  if (code) await AsyncStorage.removeItem(KEY);
  return code;
}

export async function clearPendingInvite() {
  await AsyncStorage.removeItem(KEY);
}

/** Quando ready vira true (logado e com time), abre o convite guardado, se houver. */
export function usePendingInviteRedirect(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void takePendingInvite().then((code) => {
      if (code && !cancelled) router.push({ pathname: '/convite/[codigo]', params: { codigo: code } });
    });
    return () => {
      cancelled = true;
    };
  }, [ready]);
}
