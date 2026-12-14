import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Loading } from '@/components/Loading';
import { RankRow } from '@/components/RankRow';
import { formatPoints } from '@/domain/format';
import { useGameState } from '@/lib/game-state';
import { supabase } from '@/lib/supabase';
import { colors, spacing, typography } from '@/theme/theme';

type Row = {
  team_id: number;
  team_name: string;
  total_points: number;
  last_round_points: number | null;
  rank: number;
};

const TOP = 100;

export default function OverallRankingScreen() {
  const { state } = useGameState();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [mine, setMine] = useState<Row | null>(null);
  const [total, setTotal] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const seasonId = state?.season?.id;
  const teamId = state?.team?.id;

  const load = useCallback(async () => {
    if (!seasonId) return;
    const cols = 'team_id, team_name, total_points, last_round_points, rank';
    const [top, me] = await Promise.all([
      supabase.from('season_ranking').select(cols, { count: 'exact' }).eq('season_id', seasonId).order('rank').order('team_id').limit(TOP),
      teamId ? supabase.from('season_ranking').select(cols).eq('team_id', teamId).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const norm = (r: Row): Row => ({ ...r, total_points: Number(r.total_points), last_round_points: r.last_round_points === null ? null : Number(r.last_round_points), rank: Number(r.rank) });
    setRows(((top.data ?? []) as Row[]).map(norm));
    setTotal(top.count ?? 0);
    setMine(me.data ? norm(me.data as Row) : null);
  }, [seasonId, teamId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (rows === null) return <Loading label="Carregando o ranking" />;

  const mineOutsideTop = mine !== null && !rows.some((r) => r.team_id === mine.team_id);

  return (
    <View style={styles.flex}>
      <BrandHeader
        title="Ranking geral"
        subtitle={total ? `${total.toLocaleString('pt-BR')} times · só rodadas consolidadas` : 'Só rodadas consolidadas'}
        back
        stats={mine ? [{ label: 'Sua posição', value: `${mine.rank}º` }, { label: 'Pontos', value: formatPoints(mine.total_points) }] : undefined}
      />
      <FlatList
        data={rows}
        keyExtractor={(r) => String(r.team_id)}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
            tintColor={colors.brand}
          />
        }
        ListEmptyComponent={<Text style={styles.empty}>O ranking aparece depois da primeira rodada consolidada.</Text>}
        renderItem={({ item }) => (
          <RankRow
            row={item}
            me={item.team_id === teamId}
            points={item.total_points}
            sub={item.last_round_points === null ? 'sem rodada' : `rodada ${formatPoints(item.last_round_points)}`}
            onPress={() => router.push({ pathname: '/time/[id]', params: { id: String(item.team_id), nome: item.team_name } })}
          />
        )}
        ListFooterComponent={
          mineOutsideTop && mine ? (
            <View style={styles.footer}>
              <Text style={styles.gap}>⋯</Text>
              <RankRow
                row={mine}
                me
                points={mine.total_points}
                sub={mine.last_round_points === null ? 'sem rodada' : `rodada ${formatPoints(mine.last_round_points)}`}
              />
            </View>
          ) : undefined
        }
        contentContainerStyle={{ paddingBottom: spacing.xxxl * 2 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  empty: { ...typography.body, color: colors.textMuted, textAlign: 'center', padding: spacing.xxl },
  footer: { marginTop: spacing.sm },
  gap: { textAlign: 'center', color: colors.textMuted, paddingVertical: spacing.xs },
});
