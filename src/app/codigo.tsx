import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { TextField } from '@/components/TextField';
import { sendEmailCode, verifyEmailCode } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { colors, spacing, typography } from '@/theme/theme';

const RESEND_SECONDS = 60;

export default function CodeScreen() {
  const { email = '' } = useLocalSearchParams<{ email: string }>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [wait, setWait] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  // Sem e-mail (ex.: link aberto direto ou redirecionamento ao sair da conta): volta ao início do login.
  if (!email) return <Redirect href="/entrar" />;

  async function verify(value = code) {
    const digits = value.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('O código tem 6 dígitos.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await verifyEmailCode(email, digits);
      // Com a sessão criada, o layout leva para "criar time" ou para o app.
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      await sendEmailCode(email);
      setInfo('Mandamos um código novo.');
      setWait(RESEND_SECONDS);
    } catch (e) {
      setError(friendlyError(e));
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BrandHeader title="Confira seu e-mail" subtitle={`Código enviado para ${email}`} back />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {error ? <Notice tone="error" text={error} /> : info ? <Notice text={info} /> : null}
        <TextField
          label="Código de 6 dígitos"
          value={code}
          onChangeText={(t) => {
            const digits = t.replace(/\D/g, '').slice(0, 6);
            setCode(digits);
            if (digits.length === 6) void verify(digits);
          }}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          autoFocus
          maxLength={6}
          style={styles.codeInput}
          hint="Não chegou? Olhe a caixa de spam ou promoções."
        />
        <Button title="Entrar" loading={busy} onPress={() => verify()} />
        <View style={styles.row}>
          <Button
            title={wait > 0 ? `Reenviar em ${wait}s` : 'Reenviar código'}
            variant="ghost"
            disabled={wait > 0}
            onPress={resend}
          />
          <Button title="Trocar e-mail" variant="ghost" onPress={() => router.back()} />
        </View>
        <Text style={styles.small}>O código vale por 1 hora.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.xl, gap: spacing.md },
  codeInput: { fontSize: 28, letterSpacing: 8, textAlign: 'center', minHeight: 56 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  small: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
});
