import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { formatGinga, formatPoints } from '@/domain/format';
import { useGameState } from '@/lib/game-state';
import { useLineupStore } from '@/lib/lineup-store';
import { supabase } from '@/lib/supabase';
import { useRoundStatus } from '@/lib/use-round-status';
import { colors, fonts, radii, shadows, spacing, typography } from '@/theme/theme';

type RoundScore = { points: number; status: 'partial' | 'final' };

export default function HomeScreen() {
  const { state, refresh } = useGameState();
  const lineup = useLineupStore();
  const status = useRoundStatus();
  const [score, setScore] = useState<RoundScore | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const teamId = state?.team?.id;
  const roundId = state?.round?.id;

  const loadScore = useCallback(async () => {
    if (!teamId || !roundId) return;
    const { data } = await supabase
      .from('team_round_scores')
      .select('points, status')
      .eq('team_id', teamId)
      .eq('round_id', roundId)
      .maybeSingle();
    setScore(data ? { points: Number(data.points), status: data.status as RoundScore['status'] } : null);
  }, [teamId, roundId]);

  useFocusEffect(
    useCallback(() => {
      void loadScore();
    }, [loadScore]),
  );

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([refresh(), lineup.reload(), loadScore()]);
    setRefreshing(false);
  }

  const firstName = (state?.profile?.display_name ?? '').split(' ')[0] || 'cartoleiro';
  const round = state?.round;

  return (
    <View style={styles.flex}>
      <BrandHeader
        title={`Olá, ${firstName}`}
        subtitle={state?.team?.name}
        right={status ? <Chip label={status.chip} tone="accent" /> : undefined}
        stats={[
          { label: 'Patrimônio', value: formatGinga(Number(state?.team?.balance ?? 0)) },
          { label: 'Rodada', value: round ? String(round.number) : '—' },
        ]}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
      >
        <View style={styles.card}>
          <Text style={styles.overline}>{round ? `Rodada ${round.number}` : 'Temporada'}</Text>
          {!round ? (
            <Text style={styles.text}>O calendário do Brasileirão 2027 ainda não foi carregado.</Text>
          ) : status?.marketOpen ? (
            <>
              <Text style={styles.title}>
                {lineup.hasSaved && !lineup.dirty ? 'Time escalado' : 'Escale seu time'}
              </Text>
              <Text style={styles.text}>{status.detail}</Text>
              {lineup.hasSaved && lineup.dirty ? (
                <Text style={[styles.text, styles.warn]}>Há mudanças não salvas na escalação.</Text>
              ) : null}
              <Button
                title={lineup.hasSaved ? 'Ver escalação' : 'Escalar time'}
                variant="accent"
                onPress={() => router.navigate('/escalacao')}
              />
            </>
          ) : (
            <>
              <Text style={styles.title}>
                {score ? `${formatPoints(score.points)} pts` : status?.chip ?? 'Aguardando'}
              </Text>
              {score ? (
                <Text style={styles.text}>
                  {score.status === 'final' ? 'Pontuação final da rodada.' : 'Parcial: muda até a consolidação.'}
                </Text>
              ) : null}
              <Text style={styles.text}>{status?.detail}</Text>
              <Button title="Ver escalação" variant="outline" onPress={() => router.navigate('/escalacao')} />
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.lg, gap: spacing.lg },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
    ...shadows.card,
  },
  overline: { ...typography.overline, color: colors.textMuted },
  title: { ...typography.displayM, color: colors.text },
  text: { ...typography.body, color: colors.textMuted },
  warn: { color: colors.danger, fontFamily: fonts.bodySemi },
});
