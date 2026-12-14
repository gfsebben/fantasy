import { useFonts } from 'expo-font';
import { router, Stack, usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Loading } from '@/components/Loading';
import { AuthProvider, useAuth } from '@/lib/auth';
import { GameStateProvider, useGameState } from '@/lib/game-state';
import { LineupStoreProvider } from '@/lib/lineup-store';
import { usePendingInviteRedirect } from '@/lib/pending-invite';
import { usePushNotifications } from '@/lib/push';
import { colors, fontAssets } from '@/theme/theme';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);

  // Segura a primeira tela até as fontes da marca carregarem (ou falharem).
  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <GameStateProvider>
          <LineupStoreProvider>
            <StatusBar style="light" />
            <View style={styles.page}>
              <View style={styles.frame}>
                <RootNavigator />
              </View>
            </View>
          </LineupStoreProvider>
        </GameStateProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const { session, initializing } = useAuth();
  const { state, loading } = useGameState();
  const signedIn = session !== null;
  const hasTeam = Boolean(state?.team);

  // Convite aberto antes do login ou antes de criar o time: retoma quando estiver pronto.
  usePendingInviteRedirect(signedIn && hasTeam);

  // Link aberto direto numa tela logada (ex.: /liga/12) com o app ainda carregando a sessão:
  // as telas protegidas só montam depois, então voltamos ao endereço pedido quando dá.
  const pathname = usePathname();
  const initialPath = useRef<string | null>(null);
  if (initialPath.current === null) initialPath.current = pathname;
  const ready = !initializing && !(signedIn && loading && !state);
  usePushNotifications(ready && signedIn && hasTeam);
  useEffect(() => {
    const target = initialPath.current;
    if (!ready || !signedIn || !hasTeam || !target) return;
    initialPath.current = '';
    if (target !== '/' && !target.startsWith('/entrar') && !target.startsWith('/codigo') && target !== pathname) {
      router.replace(target as never);
    }
  }, [ready, signedIn, hasTeam, pathname]);

  if (initializing || (signedIn && loading && !state)) {
    return <Loading />;
  }

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      {/* Sem login: entrar com Google, Apple ou código por e-mail */}
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="entrar" />
        <Stack.Screen name="codigo" />
      </Stack.Protected>

      {/* Logado, sem time na temporada */}
      <Stack.Protected guard={signedIn && !hasTeam}>
        <Stack.Screen name="criar-time" />
      </Stack.Protected>

      {/* Logado e com time */}
      <Stack.Protected guard={signedIn && hasTeam}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="liga/[id]" />
        <Stack.Screen name="liga/nova" options={{ presentation: 'modal' }} />
        <Stack.Screen name="ranking" />
        <Stack.Screen name="rodada" />
        <Stack.Screen name="time/[id]" />
        <Stack.Screen name="jogador/[id]" />
        <Stack.Screen name="admin/posicoes" />
        <Stack.Screen name="admin/rodadas" />
        <Stack.Screen name="admin/participantes" />
        <Stack.Screen name="regras" />
      </Stack.Protected>

      {/* Abertas: link de convite e política de privacidade (a loja exige acesso sem login) */}
      <Stack.Screen name="convite/[codigo]" />
      <Stack.Screen name="privacidade" />
    </Stack>
  );
}

// No computador, a versão web fica na largura de um celular, centralizada (o app é desenhado para celular).
const WEB_MAX_WIDTH = 520;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Platform.OS === 'web' ? colors.brand : colors.background },
  frame:
    Platform.OS === 'web'
      ? { flex: 1, width: '100%', maxWidth: WEB_MAX_WIDTH, alignSelf: 'center', backgroundColor: colors.background }
      : { flex: 1 },
});
