import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { formatDateTimeShortBR, formatGinga } from '@/domain/format';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

// Admin: quem se cadastrou, quem criou time e quem já escalou na rodada atual.

type Row = {
  user_id: string;
  email: string | null;
  display_name: string;
  signed_up_at: string;
  last_sign_in_at: string | null;
  team_id: number | null;
  team_name: string | null;
  balance: number | null;
  lineup_formation: string | null;
  lineup_updated_at: string | null;
  lineup_starters: number;
  lineup_bench: number;
  lineup_cost: number;
};

type Filter = 'todos' | 'escalados' | 'sem-escalacao' | 'sem-time';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'todos', label: 'Todos' },
  { key: 'escalados', label: 'Escalados' },
  { key: 'sem-escalacao', label: 'Sem escalação' },
  { key: 'sem-time', label: 'Sem time' },
];

function matches(r: Row, f: Filter): boolean {
  if (f === 'escalados') return r.lineup_formation !== null;
  if (f === 'sem-escalacao') return r.team_id !== null && r.lineup_formation === null;
  if (f === 'sem-time') return r.team_id === null;
  return true;
}

export default function AdminParticipantsScreen() {
  const { state } = useGameState();
  const round = state?.round ?? null;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('todos');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const admin = await supabase.rpc('am_i_admin');
    setAllowed(Boolean(admin.data));
    if (!admin.data) return;
    const { data, error: e } = await supabase.rpc('admin_list_users', { p_round_id: round?.id ?? null });
    if (e) setError(friendlyError(e));
    else setError(null);
    setRows(
      ((data ?? []) as Row[]).map((r) => ({
        ...r,
        balance: r.balance === null ? null : Number(r.balance),
        lineup_cost: Number(r.lineup_cost),
      })),
    );
  }, [round?.id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const counts = useMemo(() => {
    const all = rows ?? [];
    return {
      todos: all.length,
      escalados: all.filter((r) => matches(r, 'escalados')).length,
      'sem-escalacao': all.filter((r) => matches(r, 'sem-escalacao')).length,
      'sem-time': all.filter((r) => matches(r, 'sem-time')).length,
    } satisfies Record<Filter, number>;
  }, [rows]);

  if (allowed === null) return <Loading />;

  const visible = (rows ?? []).filter((r) => matches(r, filter));

  return (
    <View style={styles.flex}>
      <BrandHeader
        title="Participantes"
        subtitle={allowed ? (round ? `Escalações da rodada ${round.number}` : 'Sem rodada em andamento') : 'Área de administração'}
        back
        stats={
          allowed && rows
            ? [
                { label: 'Cadastros', value: String(counts.todos) },
                { label: 'Com time', value: String(counts.todos - counts['sem-time']) },
                { label: 'Escalados', value: String(counts.escalados) },
              ]
            : undefined
        }
      />
      {!allowed ? (
        <Text style={styles.empty}>Esta área é só para administradores do Golaço FG.</Text>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(r) => r.user_id}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: 96 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await load();
                setRefreshing(false);
              }}
            />
          }
          ListHeaderComponent={
            <View style={{ gap: spacing.md }}>
              {error ? <Notice tone="error" text={error} /> : null}
              <View style={styles.filters}>
                {FILTERS.map((f) => (
                  <Pressable
                    key={f.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: filter === f.key }}
                    onPress={() => setFilter(f.key)}
                    style={[styles.filter, filter === f.key ? styles.filterOn : null]}
                  >
                    <Text style={[styles.filterText, filter === f.key ? styles.filterTextOn : null]}>
                      {f.label} ({counts[f.key]})
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          }
          ListEmptyComponent={rows ? <Text style={styles.empty}>Ninguém nesta lista.</Text> : <Loading />}
          renderItem={({ item }) => <ParticipantCard row={item} />}
        />
      )}
    </View>
  );
}

function ParticipantCard({ row }: { row: Row }) {
  const status =
    row.team_id === null
      ? { text: 'Sem time', style: styles.badgeMuted }
      : row.lineup_formation
        ? { text: 'Escalado', style: styles.badgeOk }
        : { text: 'Sem escalação', style: styles.badgeWarn };
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            {row.team_name ?? (row.display_name || row.email || 'Sem nome')}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {[row.display_name, row.email].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text style={[styles.badge, status.style]}>{status.text}</Text>
      </View>
      {row.lineup_formation ? (
        <Text style={styles.line}>
          {row.lineup_formation} · {row.lineup_starters} titulares (com técnico) · {row.lineup_bench} reservas ·{' '}
          {formatGinga(row.lineup_cost)}
          {row.lineup_updated_at ? ` · salva ${formatDateTimeShortBR(row.lineup_updated_at)}` : ''}
        </Text>
      ) : null}
      <Text style={styles.meta}>
        Cadastro {formatDateTimeShortBR(row.signed_up_at)}
        {row.last_sign_in_at ? ` · último acesso ${formatDateTimeShortBR(row.last_sign_in_at)}` : ''}
        {row.balance !== null ? ` · patrimônio ${formatGinga(row.balance)}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  empty: { ...typography.body, color: colors.textMuted, textAlign: 'center', padding: spacing.xxl },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filter: {
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  filterText: { ...typography.caption, fontFamily: fonts.bodySemi, color: colors.text },
  filterTextOn: { color: colors.textOnBrand },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { ...typography.bodyStrong, fontFamily: fonts.display, fontSize: 17, color: colors.text },
  sub: { ...typography.caption, color: colors.textMuted },
  line: { ...typography.body, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
  badge: {
    ...typography.caption,
    fontFamily: fonts.bodyBold,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  badgeOk: { backgroundColor: colors.brandSoft, color: colors.brand },
  badgeWarn: { backgroundColor: colors.surfaceHighlight, color: colors.text },
  badgeMuted: { backgroundColor: colors.border, color: colors.textMuted },
});
