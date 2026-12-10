import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Notice } from '@/components/Notice';
import { TextField } from '@/components/TextField';
import { formatPoints } from '@/domain/format';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { parseInviteInput } from '@/lib/invite-link';
import { fetchMyLeagues, leagueInitials, type MyLeague } from '@/lib/leagues';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radii, shadows, spacing, typography } from '@/theme/theme';

type Overall = { rank: number; total_points: number; total: number } | null;

export default function LeaguesScreen() {
  const { session } = useAuth();
  const { state } = useGameState();
  const [leagues, setLeagues] = useState<MyLeague[] | null>(null);
  const [overall, setOverall] = useState<Overall>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  const userId = session?.user.id;
  const teamId = state?.team?.id;
  const seasonId = state?.season?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setLeagues(await fetchMyLeagues(userId));
      setError(null);
    } catch (e) {
      setError(friendlyError(e));
    }
    if (teamId && seasonId) {
      const [mine, count] = await Promise.all([
        supabase.from('season_ranking').select('rank, total_points').eq('team_id', teamId).maybeSingle(),
        supabase.from('season_ranking').select('team_id', { count: 'exact', head: true }).eq('season_id', seasonId),
      ]);
      setOverall(
        mine.data ? { rank: Number(mine.data.rank), total_points: Number(mine.data.total_points), total: count.count ?? 0 } : null,
      );
    }
  }, [userId, teamId, seasonId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function openCode() {
    const parsed = parseInviteInput(code);
    if (!parsed) {
      setCodeError('Cole o link do convite ou o código que a turma mandou.');
      return;
    }
    setCodeError(null);
    setCode('');
    router.push({ pathname: '/convite/[codigo]', params: { codigo: parsed } });
  }

  return (
    <View style={styles.flex}>
      <BrandHeader title="Ligas" subtitle="Dispute com a turma. Liga privada, só entra quem tem o link." />
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
      >
        <Button
          title="Criar liga"
          variant="accent"
          icon={<Icon name="plus" size={20} color={colors.text} />}
          onPress={() => router.push('/liga/nova')}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Ver ranking geral"
          onPress={() => router.push('/ranking')}
          style={[styles.card, styles.rowCard]}
        >
          <View style={[styles.seal, { backgroundColor: colors.brand }]}>
            <Icon name="trophy" size={24} color={colors.accent} />
          </View>
          <View style={styles.grow}>
            <Text style={styles.cardTitle}>Ranking geral</Text>
            <Text style={styles.cardSub}>
              {overall
                ? `Você está em ${overall.rank}º de ${overall.total} · ${formatPoints(overall.total_points)} pts`
                : 'Todos os times do Golaço FG'}
            </Text>
          </View>
          <Icon name="chevron" size={20} color={colors.textMuted} />
        </Pressable>

        <Text style={styles.overline}>Minhas ligas</Text>
        {error ? <Notice tone="error" text={error} /> : null}
        {leagues && leagues.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Nenhuma liga ainda</Text>
            <Text style={styles.cardSub}>
              Crie uma liga e mande o link no grupo da turma, ou entre com o link que te mandaram.
            </Text>
          </View>
        ) : null}
        {leagues?.map((l) => (
          <Pressable
            key={l.id}
            accessibilityRole="button"
            accessibilityLabel={`Liga ${l.name}, ${l.members} participantes${l.myRank ? `, você em ${l.myRank}º` : ''}`}
            onPress={() => router.push({ pathname: '/liga/[id]', params: { id: String(l.id) } })}
            style={[styles.card, styles.rowCard]}
          >
            <View style={styles.seal}>
              <Text style={styles.sealText}>{leagueInitials(l.name)}</Text>
            </View>
            <View style={styles.grow}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {l.name}
              </Text>
              <Text style={styles.cardSub}>
                {l.members} {l.members === 1 ? 'participante' : 'participantes'}
                {l.owner_id === userId ? ' · você criou' : ''}
              </Text>
            </View>
            {l.myRank ? <Text style={styles.rank}>{l.myRank}º</Text> : null}
            <Icon name="chevron" size={20} color={colors.textMuted} />
          </Pressable>
        ))}

        <View style={[styles.card, { gap: spacing.md }]}>
          <Text style={styles.cardTitle}>Recebeu um convite?</Text>
          <TextField
            label="Link ou código do convite"
            value={code}
            onChangeText={setCode}
            placeholder="Cole aqui o link"
            autoCapitalize="none"
            autoCorrect={false}
            error={codeError}
            onSubmitEditing={openCode}
            returnKeyType="go"
          />
          <Button title="Ver convite" variant="outline" onPress={openCode} disabled={!code.trim()} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl * 2 },
  overline: { ...typography.overline, color: colors.textMuted, marginTop: spacing.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md + 2,
    ...shadows.card,
  },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 72 },
  grow: { flex: 1, minWidth: 0 },
  seal: {
    width: 48,
    height: 48,
    borderRadius: radii.lg,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sealText: { fontFamily: fonts.display, fontSize: 20, color: colors.brand },
  cardTitle: { ...typography.bodyStrong, fontSize: 16, color: colors.text },
  cardSub: { ...typography.caption, fontSize: 13, color: colors.textMuted, marginTop: 2 },
  rank: { ...typography.numberL, color: colors.brand },
});
