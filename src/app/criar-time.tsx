import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { ClubBadge } from '@/components/ClubBadge';
import { Notice } from '@/components/Notice';
import { TextField } from '@/components/TextField';
import { formatGinga } from '@/domain/format';
import { signOut } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { supabase } from '@/lib/supabase';
import type { Club } from '@/lib/types';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

export default function CreateTeamScreen() {
  const { state, refresh } = useGameState();
  const [displayName, setDisplayName] = useState(state?.profile?.display_name ?? '');
  const [teamName, setTeamName] = useState('');
  const [clubId, setClubId] = useState<number | null>(state?.profile?.favorite_club_id ?? null);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void supabase
      .from('clubs')
      .select('id, code, name, short_name, primary_color, secondary_color, logo_url')
      .order('short_name')
      .then(({ data }) => setClubs((data ?? []) as Club[]));
  }, []);

  const season = state?.season;

  async function create() {
    const name = teamName.trim();
    const person = displayName.trim();
    if (person.length < 2) return setError('Diga como você quer ser chamado (2 letras ou mais).');
    if (name.length < 3 || name.length > 30) return setError('O nome do time precisa ter de 3 a 30 letras.');
    if (!season) return setError('A temporada ainda não foi aberta. Volte mais tarde.');
    setError(null);
    setBusy(true);
    try {
      const userId = (await supabase.auth.getUser()).data.user?.id;
      if (!userId) throw new Error('Sessão expirada.');
      const profile = await supabase
        .from('profiles')
        .update({ display_name: person.slice(0, 40), favorite_club_id: clubId })
        .eq('id', userId);
      if (profile.error) throw profile.error;
      const team = await supabase.from('teams').insert({ season_id: season.id, name });
      if (team.error) {
        if (team.error.code === '23505') throw { code: 'P0001', message: 'Você já tem um time nesta temporada.' };
        throw team.error;
      }
      await refresh();
      router.replace('/escalacao');
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BrandHeader
        title="Crie seu time"
        subtitle={
          season
            ? `${season.name} · você começa com ${formatGinga(Number(season.initial_balance))}`
            : 'Falta pouco para começar'
        }
      />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {error ? <Notice tone="error" text={error} /> : null}
        <TextField
          label="Seu nome ou apelido"
          value={displayName}
          onChangeText={setDisplayName}
          maxLength={40}
          autoComplete="name"
          hint="Aparece para quem está nas suas ligas."
        />
        <TextField
          label="Nome do time"
          value={teamName}
          onChangeText={setTeamName}
          maxLength={30}
          placeholder="Ex.: Esquadrão do Bairro"
          hint={`${teamName.trim().length}/30`}
        />

        <Text style={styles.label}>Time do coração (opcional)</Text>
        <View style={styles.clubs} accessibilityRole="radiogroup">
          {clubs.map((c) => {
            const selected = c.id === clubId;
            return (
              <Pressable
                key={c.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={c.short_name}
                onPress={() => setClubId(selected ? null : c.id)}
                style={[styles.club, selected && styles.clubSelected]}
              >
                <ClubBadge code={c.code} primary={c.primary_color} secondary={c.secondary_color} logoUrl={c.logo_url} size={34} />
                <Text style={styles.clubName} numberOfLines={1}>
                  {c.short_name}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Button title="Criar time" variant="accent" loading={busy} onPress={create} />
        <Button title="Sair desta conta" variant="ghost" onPress={() => void signOut()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xxxl * 2 },
  label: { ...typography.caption, fontFamily: fonts.bodySemi, color: colors.text, marginTop: spacing.sm },
  clubs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  club: {
    width: 76,
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  clubSelected: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  clubName: { ...typography.caption, fontSize: 11, color: colors.text },
});
