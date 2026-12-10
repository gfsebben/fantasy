import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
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
            <RootNavigator />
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
