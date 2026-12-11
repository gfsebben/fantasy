import type { Session } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { forgetPushToken } from './push';
import { supabase } from './supabase';

// Fecha a janela do navegador quando o Google devolve o usuário para o app (web).
WebBrowser.maybeCompleteAuthSession();

type AuthContextValue = {
  session: Session | null;
  /** true até sabermos se há sessão salva no aparelho. */
  initializing: boolean;
};

const AuthContext = createContext<AuthContextValue>({ session: null, initializing: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) setSession(data.session);
      })
      .finally(() => {
        if (mounted) setInitializing(false);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(() => ({ session, initializing }), [session, initializing]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

// ---------------------------------------------------------------------------
// Ações de login
// ---------------------------------------------------------------------------

/** Login com Google pelo navegador (funciona no Expo Go, nos builds e na web). */
export async function signInWithGoogle(): Promise<'ok' | 'cancelled'> {
  if (Platform.OS === 'web') {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) throw error;
    return 'ok'; // a página sai para o Google e volta com a sessão
  }

  const redirectTo = Linking.createURL('/entrar');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return 'cancelled';

  const { queryParams } = Linking.parse(result.url);
  const code = typeof queryParams?.code === 'string' ? queryParams.code : null;
  if (!code) {
    const description = queryParams?.error_description;
    throw new Error(typeof description === 'string' ? description : 'Login com Google não concluído.');
  }
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) throw exchangeError;
  return 'ok';
}

/** Entrar com Apple (só iPhone/iPad). Exigido pela Apple porque oferecemos Google. */
export async function signInWithApple(): Promise<'ok' | 'cancelled'> {
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return 'cancelled';
    throw e;
  }
  if (!credential.identityToken) throw new Error('A Apple não devolveu o token de login.');

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
    nonce: rawNonce,
  });
  if (error) throw error;

  // A Apple só manda o nome no primeiro login: guarda no perfil se ainda estiver vazio.
  const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ');
  if (name && data.user) {
    await supabase.from('profiles').update({ display_name: name.slice(0, 40) }).eq('id', data.user.id).eq('display_name', '');
  }
  return 'ok';
}

export async function isAppleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  return AppleAuthentication.isAvailableAsync();
}

/** Envia o código de 6 dígitos para o e-mail (cria a conta se for o primeiro acesso). */
export async function sendEmailCode(email: string) {
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: {
      shouldCreateUser: true,
      // Se o e-mail vier com link (sem o código), ele volta para este mesmo site.
      ...(Platform.OS === 'web' && typeof window !== 'undefined' ? { emailRedirectTo: window.location.origin } : {}),
    },
  });
  if (error) throw error;
}

// Só no ambiente de testes (EXPO_PUBLIC_TEST_LOGIN=1): login com usuário e senha, para quem administra
// testar sem depender de e-mail. Usuário sem "@" vira <usuario>@teste.golacofg (contas criadas à mão).
export const TEST_LOGIN_ENABLED = process.env.EXPO_PUBLIC_TEST_LOGIN === '1';
export const TEST_LOGIN_DOMAIN = 'teste.golacofg';

export async function signInWithTestPassword(user: string, password: string) {
  const login = user.trim().toLowerCase();
  const email = login.includes('@') ? login : `${login}@${TEST_LOGIN_DOMAIN}`;
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function verifyEmailCode(email: string, code: string) {
  const { error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code.trim(),
    type: 'email',
  });
  if (error) throw error;
}

export async function signOut() {
  await forgetPushToken().catch(() => undefined);
  await supabase.auth.signOut();
}

/** Exclui a conta e todos os dados (exigência da Apple e LGPD). */
export async function deleteAccount() {
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw error;
  // A sessão local fica inválida: limpa sem chamar o servidor.
  await supabase.auth.signOut({ scope: 'local' });
}
