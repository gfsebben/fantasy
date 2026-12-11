import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

// Na versão web com `web.output: "server"`, as páginas também são montadas no servidor (Node na
// exportação, worker do EAS Hosting a cada acesso), sem `window` nem armazenamento. Ali as variáveis
// EXPO_PUBLIC_* não são embutidas e o cliente nunca faz chamadas: usa valores neutros e não guarda sessão.
const isServerRender = Platform.OS === 'web' && typeof window === 'undefined';

// Só a URL e a chave pública (publishable/anon) vão para o app. A segurança vem do RLS.
// Nunca coloque a service_role nem a chave da Sportmonks aqui.
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || (isServerRender ? 'http://localhost' : undefined);
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_KEY || (isServerRender ? 'server-render' : undefined);

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Defina EXPO_PUBLIC_SUPABASE_URL e EXPO_PUBLIC_SUPABASE_KEY no arquivo .env (veja .env.example).',
  );
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
<<<<<<< HEAD
    ...(isServerRender ? {} : { storage: AsyncStorage }),
    autoRefreshToken: !isServerRender,
    persistSession: !isServerRender,
    // PKCE: o login com Google volta ao app com um código que é trocado pela sessão.
    flowType: 'pkce',
=======
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    // Celular: PKCE (o login com Google volta ao app com um código trocado pela sessão).
    // Web: implícito, para o link do e-mail funcionar aberto em outro aparelho ou depois de um novo
    // pedido (no PKCE, cada pedido troca o segredo guardado no navegador e o link antigo deixa de valer).
    flowType: Platform.OS === 'web' ? 'implicit' : 'pkce',
>>>>>>> claude/project-thread-32lxl6-push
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
