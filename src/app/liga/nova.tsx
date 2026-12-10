import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { TextField } from '@/components/TextField';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, spacing, typography } from '@/theme/theme';

export default function NewLeagueScreen() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    const value = name.trim();
    if (value.length < 3) return setError('O nome da liga precisa ter de 3 a 40 letras.');
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('create_league', { p_name: value });
    if (rpcError) {
      setError(friendlyError(rpcError));
      setBusy(false);
      return;
    }
    const { league_id } = data as { league_id: number; code: string };
    router.replace({ pathname: '/liga/[id]', params: { id: String(league_id), nova: '1' } });
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BrandHeader title="Nova liga" subtitle="Privada e grátis. Você ganha um link para chamar a turma." back />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {error ? <Notice tone="error" text={error} /> : null}
        <TextField
          label="Nome da liga"
          value={name}
          onChangeText={setName}
          maxLength={40}
          placeholder="Ex.: Resenha do Bairro"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={create}
          hint={`${name.trim().length}/40`}
        />
        <Button title="Criar liga" variant="accent" loading={busy} onPress={create} />
        <Text style={styles.small}>
          A pontuação da liga é a soma das rodadas do Brasileirão, igual ao ranking geral. Quem entra depois
          leva os pontos das rodadas que já jogou.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.xl, gap: spacing.md },
  small: { ...typography.caption, color: colors.textMuted },
});
