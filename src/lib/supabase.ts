import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

// Só a URL e a chave pública (publishable/anon) vão para o app. A segurança vem do RLS.
// Nunca coloque a service_role nem a chave da Sportmonks aqui.
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Defina EXPO_PUBLIC_SUPABASE_URL e EXPO_PUBLIC_SUPABASE_KEY no arquivo .env (veja .env.example).',
  );
}

// Na exportação estática da web (`web.output: "static"`), as páginas são geradas no Node, sem
// `window` nem armazenamento: ali o cliente não guarda sessão. No navegador e no celular, guarda.
const isServerRender = Platform.OS === 'web' && typeof window === 'undefined';

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    ...(isServerRender ? {} : { storage: AsyncStorage }),
    autoRefreshToken: !isServerRender,
    persistSession: !isServerRender,
    // PKCE: o login com Google volta ao app com um código que é trocado pela sessão.
    flowType: 'pkce',
    // Na web, o retorno do Google cai na própria página; no celular, tratamos o link à mão.
    detectSessionInUrl: Platform.OS === 'web',
  },
});

// No celular, só renova o token com o app em primeiro plano (recomendação do Supabase).
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      void supabase.auth.startAutoRefresh();
    } else {
      void supabase.auth.stopAutoRefresh();
    }
  });
}
