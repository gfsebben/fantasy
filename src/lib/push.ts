import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { supabase } from './supabase';

// Avisos push pelo Expo: mercado fechando, capitão pontuou, resultado da rodada.
// O servidor (Edge Function send-push) decide o que mandar; o app só registra o aparelho e abre
// a tela certa quando a pessoa toca no aviso.

if (Platform.OS !== 'web') {
  // Com o app aberto, mostra o aviso em cima da tela.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export type PushStatus = 'unsupported' | 'denied' | 'undetermined' | 'granted';

export function pushSupported(): boolean {
  return Platform.OS !== 'web' && Device.isDevice;
}

export async function getPushStatus(): Promise<PushStatus> {
  if (!pushSupported()) return 'unsupported';
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
}

let lastToken: string | null = null;

/**
 * Pede permissão (se ainda não pediu) e registra o aparelho no servidor.
 * Retorna o status final. Sem projeto EAS configurado, não há token: retorna 'unsupported'.
 */
export async function enablePush(): Promise<PushStatus> {
  if (!pushSupported()) return 'unsupported';

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('avisos', {
      name: 'Avisos do jogo',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') {
    ({ status } = await Notifications.requestPermissionsAsync());
  }
  if (status !== 'granted') return status === 'denied' ? 'denied' : 'undetermined';

  const projectId =
    (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return 'unsupported';

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  const { error } = await supabase.rpc('register_push_token', {
    p_token: token,
    p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
  });
  if (error) throw error;
  lastToken = token;
  return 'granted';
}

/** Ao sair da conta: o aparelho para de receber avisos dela. */
export async function forgetPushToken() {
  if (!lastToken) return;
  await supabase.from('push_tokens').delete().eq('token', lastToken);
  lastToken = null;
}

/**
 * Com a pessoa logada e com time: renova o registro se a permissão já foi dada (o token pode mudar)
 * e abre a tela do aviso tocado.
 */
export function usePushNotifications(ready: boolean) {
  useEffect(() => {
    if (!ready || !pushSupported()) return;
    void getPushStatus().then((status) => {
      if (status === 'granted') void enablePush().catch(() => undefined);
    });

    const open = (response: Notifications.NotificationResponse | null) => {
      const url = response?.notification.request.content.data?.url;
      if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
    };
    // Aviso tocado com o app fechado (abre o app) e com o app aberto.
    open(Notifications.getLastNotificationResponse());
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [ready]);
}
