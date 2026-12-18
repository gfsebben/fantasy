import * as AppleAuthentication from 'expo-apple-authentication';
import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Button } from '@/components/Button';
import { Logo } from '@/components/Logo';
import { Notice } from '@/components/Notice';
import { TextField } from '@/components/TextField';
import {
  isAppleSignInAvailable,
  sendEmailCode,
  signInWithApple,
  signInWithGoogle,
  signInWithTestPassword,
  TEST_LOGIN_ENABLED,
} from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<'google' | 'apple' | 'email' | 'password' | null>(null);
  const [testUser, setTestUser] = useState('');
  const [testPassword, setTestPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    void isAppleSignInAvailable().then(setAppleAvailable);
  }, []);

  async function run(kind: 'google' | 'apple', fn: () => Promise<unknown>) {
    setError(null);
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function onTestPassword() {
    if (!testUser.trim() || !testPassword) return setError('Preencha usuário e senha.');
    setError(null);
    setBusy('password');
    try {
      await signInWithTestPassword(testUser, testPassword);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function onEmail() {
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setError('Digite um e-mail válido.');
      return;
    }
    setError(null);
    setBusy('email');
    try {
      await sendEmailCode(value);
      router.push({ pathname: '/codigo', params: { email: value } });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={[styles.hero, { paddingTop: insets.top + spacing.xxxl }]}>
          <Svg style={StyleSheet.absoluteFill} viewBox="0 0 390 320" preserveAspectRatio="none" pointerEvents="none">
            <Path d="M0 280 C 120 220, 260 220, 390 260" stroke={colors.accent} strokeOpacity={0.4} strokeWidth={2} fill="none" />
            <Path d="M195 0 V320" stroke="#FFFFFF" strokeOpacity={0.06} strokeWidth={2} />
          </Svg>
          <Logo size={48} />
          <Text style={styles.tagline}>O fantasy game do Brasileirão.</Text>
          <Text style={styles.pitch}>Monte seu time, chame a turma para uma liga e dispute rodada a rodada.</Text>
        </View>

        <View style={[styles.card, { paddingBottom: insets.bottom + spacing.xl }]}>
          <Text style={styles.heading} accessibilityRole="header">
            Entrar ou criar conta
          </Text>

          {error ? <Notice tone="error" text={error} /> : null}

          <Button
            title="Continuar com Google"
            variant="outline"
            loading={busy === 'google'}
            disabled={busy !== null}
            onPress={() => run('google', signInWithGoogle)}
          />
          {appleAvailable ? (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={radii.lg}
              style={styles.apple}
              onPress={() => run('apple', signInWithApple)}
            />
          ) : null}

          <View style={styles.divider}>
            <View style={styles.line} />
            <Text style={styles.or}>ou com e-mail</Text>
            <View style={styles.line} />
          </View>

          <TextField
            label="E-mail"
            value={email}
            onChangeText={setEmail}
            placeholder="voce@email.com"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={onEmail}
            hint="Enviamos um código de 6 dígitos. Sem senha para lembrar."
          />
          <Button
            title="Receber código"
            variant="accent"
            loading={busy === 'email'}
            disabled={busy !== null}
            onPress={onEmail}
          />

          {TEST_LOGIN_ENABLED ? (
            <>
              <View style={styles.divider}>
                <View style={styles.line} />
                <Text style={styles.or}>ambiente de testes</Text>
                <View style={styles.line} />
              </View>
              <TextField
                label="E-mail ou usuário"
                value={testUser}
                onChangeText={setTestUser}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
              />
              <TextField
                label="Senha"
                value={testPassword}
                onChangeText={setTestPassword}
                secureTextEntry
                autoComplete="current-password"
                returnKeyType="go"
                onSubmitEditing={onTestPassword}
              />
              <Button
                title="Entrar com senha"
                variant="outline"
                loading={busy === 'password'}
                disabled={busy !== null}
                onPress={onTestPassword}
              />
            </>
          ) : null}

          <Text style={styles.legal}>
            Ao entrar, você concorda com a{' '}
            <Link href="/privacidade" style={styles.link}>
              Política de privacidade
            </Link>
            . O Golaço FG é grátis e não envolve dinheiro.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.brand },
  scroll: { flexGrow: 1 },
  hero: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.xxl,
    paddingBottom: spacing.xxxl + spacing.lg,
    gap: spacing.sm,
    overflow: 'hidden',
  },
  tagline: { ...typography.displayM, color: colors.accent, marginTop: spacing.md },
  pitch: { ...typography.body, color: colors.textOnBrand, opacity: 0.9 },
  card: {
    flex: 1,
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    marginTop: -spacing.xxl,
    padding: spacing.xl,
    gap: spacing.md,
  },
  heading: { ...typography.titleS, color: colors.text, marginBottom: spacing.xs },
  apple: { height: 48, width: '100%' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginVertical: spacing.xs },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
  or: { ...typography.caption, color: colors.textMuted },
  legal: { ...typography.caption, color: colors.textMuted, textAlign: 'center', marginTop: spacing.sm },
  link: { color: colors.brand, fontFamily: fonts.bodyBold, textDecorationLine: 'underline' },
});
