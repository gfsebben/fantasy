import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { RoundMatches } from '@/components/RoundMatches';
import { Chip } from '@/components/Chip';
import { formatGinga, formatPoints } from '@/domain/format';
import { useAuth } from '@/lib/auth';
import { useGameState } from '@/lib/game-state';
import { fetchMyLeagues, type MyLeague } from '@/lib/leagues';
import { useLineupStore } from '@/lib/lineup-store';
import { supabase } from '@/lib/supabase';
import { useLiveRefresh } from '@/lib/use-live-refresh';
import { useRoundMatches } from '@/lib/use-round-matches';
import { useRoundStatus } from '@/lib/use-round-status';
import { colors, fonts, radii, shadows, spacing, typography } from '@/theme/theme';

type RoundScore = { points: number; status: 'partial' | 'final' };

export default function HomeScreen() {
  const { state, refresh } = useGameState();
  const lineup = useLineupStore();
  const status = useRoundStatus();
  const { session } = useAuth();
  const [score, setScore] = useState<RoundScore | null>(null);
  const [leagues, setLeagues] = useState<MyLeague[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const teamId = state?.team?.id;
  const roundId = state?.round?.id;
  const roundMatches = useRoundMatches(roundId);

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

  const userId = session?.user.id;
  const loadLeagues = useCallback(async () => {
    if (!userId) return;
    setLeagues(await fetchMyLeagues(userId).catch(() => null));
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void loadLeagues();
    }, [loadLeagues]),
  );
  // Parcial do time: atualiza sozinha a cada 30 s com a rodada em andamento.
  useLiveRefresh(loadScore, state?.round?.status === 'market_closed' && score?.status !== 'final');

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([refresh(), lineup.reload(), loadScore(), loadLeagues()]);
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
                {lineup.hasSaved && !lineup.dirty ? 'Time escalado' : lineup.carriedOver ? 'Não escalado' : 'Escale seu time'}
              </Text>
              <Text style={styles.text}>{status.detail}</Text>
              {lineup.carriedOver ? (
                <Text style={[styles.text, styles.warn]}>
                  Seu time da rodada anterior está carregado. Se você não salvar outro, ele joga assim nesta rodada.
                </Text>
              ) : null}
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
              <Button title="Acompanhar a rodada" variant="accent" onPress={() => router.push('/rodada')} />
              <Button title="Ver escalação" variant="ghost" onPress={() => router.navigate('/escalacao')} />
            </>
          )}
        </View>

        {round ? (
          <View style={styles.card}>
            <Text style={styles.overline}>Jogos da rodada {round.number}</Text>
            <RoundMatches matches={roundMatches.matches} />
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.overline}>Minhas ligas</Text>
          {leagues && leagues.length > 0 ? (
            leagues.slice(0, 3).map((l) => (
              <Pressable
                key={l.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/liga/[id]', params: { id: String(l.id) } })}
                style={styles.leagueRow}
              >
                <Text style={styles.leagueName} numberOfLines={1}>
                  {l.name}
                </Text>
                <Text style={styles.leagueRank}>{l.myRank ? `${l.myRank}º de ${l.members}` : `${l.members} times`}</Text>
              </Pressable>
            ))
          ) : (
            <Text style={styles.text}>Crie uma liga e mande o link no grupo da turma.</Text>
          )}
          <Button
            title={leagues && leagues.length > 0 ? 'Ver ligas' : 'Criar liga'}
            variant="outline"
            onPress={() => router.navigate(leagues && leagues.length > 0 ? '/ligas' : '/liga/nova')}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.overline}>Como jogar</Text>
          <Text style={styles.text}>Regras, pontos de cada scout e como os preços sobem e descem.</Text>
          <Button title="Ver as regras" variant="outline" onPress={() => router.push('/regras')} />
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
  leagueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 44,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  leagueName: { ...typography.bodyStrong, color: colors.text, flex: 1 },
  leagueRank: { ...typography.number, color: colors.brand },
});
