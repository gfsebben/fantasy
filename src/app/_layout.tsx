import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Loading } from '@/components/Loading';
import { AuthProvider, useAuth } from '@/lib/auth';
import { GameStateProvider, useGameState } from '@/lib/game-state';
import { LineupStoreProvider } from '@/lib/lineup-store';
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
      </Stack.Protected>

      {/* Aberta: política de privacidade (a loja exige acesso sem login) */}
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
