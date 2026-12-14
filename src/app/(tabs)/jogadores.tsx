import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';

import { BrandHeader } from '@/components/BrandHeader';
import { Chip } from '@/components/Chip';
import { PlayerAvatar } from '@/components/ClubBadge';
import { Icon } from '@/components/Icon';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { Sheet } from '@/components/Sheet';
import { formatGinga, formatNumber, formatPoints } from '@/domain/format';
import { POSITIONS, type Position } from '@/domain/formations';
import type { ScoringRule, ScoutCode, ScoutCounts } from '@/domain/game/scouts';
import { POSITION_NAMES } from '@/domain/lineup-draft';
import { formatScoutLine } from '@/domain/player-round';
import { BASE_SORTS, sortPlayers, sortValue, topScouts, type PlayerStatRow, type StatSort } from '@/domain/player-stats';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { useLineupStore } from '@/lib/lineup-store';
import { supabase } from '@/lib/supabase';
import { fetchScoringRules, useScoutNames } from '@/lib/team-round';
import type { MarketPlayer } from '@/lib/types';
import { colors, fonts, radii, sizes, spacing, typography } from '@/theme/theme';

// Aba Jogadores: consulta de todos os jogadores com média, jogos, pontos e scouts da temporada
// (pedido do Gabriel, 14/12/2026). Só leitura; escalar continua no Mercado.

type Row = PlayerStatRow & { market: MarketPlayer };

function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export default function PlayersScreen() {
  const { state } = useGameState();
  const store = useLineupStore();
  const seasonId = state?.season?.id;
  const scoutNames = useScoutNames(seasonId);
  const [stats, setStats] = useState<Map<number, { games: number; points: number; average: number | null; last_points: number | null; scouts: ScoutCounts }> | null>(null);
  const [rules, setRules] = useState<ScoringRule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState<Position | null>(null);
  const [sort, setSort] = useState<StatSort>('average');
  const [choosing, setChoosing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!seasonId) return;
    const [res, r] = await Promise.all([
      supabase.rpc('player_season_stats', { p_season_id: seasonId }),
      fetchScoringRules(seasonId).catch(() => [] as ScoringRule[]),
    ]);
    if (res.error) setError(friendlyError(res.error));
    setRules(r);
    setStats(
      new Map(
        ((res.data ?? []) as Record<string, unknown>[]).map((s) => [
          Number(s.player_id),
          {
            games: Number(s.games),
            points: Number(s.points),
            average: s.average === null ? null : Number(s.average),
            last_points: s.last_points === null ? null : Number(s.last_points),
            scouts: (s.scouts ?? {}) as ScoutCounts,
          },
        ]),
      ),
    );
  }, [seasonId]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows: Row[] = useMemo(
    () =>
      store.marketList.map((m) => {
        const s = stats?.get(m.player_id);
        return {
          player_id: m.player_id,
          position: m.position,
          price: m.price,
          variation: m.variation,
          games: s?.games ?? 0,
          points: s?.points ?? 0,
          average: s?.average ?? null,
          last_points: s?.last_points ?? null,
          scouts: s?.scouts ?? {},
          market: m,
        };
      }),
    [store.marketList, stats],
  );

  const list = useMemo(() => {
    const q = normalize(query.trim());
    return sortPlayers(
      rows.filter(
        (r) =>
          (!position || r.position === position) &&
          (!q || normalize(`${r.market.display_name} ${r.market.name} ${r.market.club_short_name ?? ''} ${r.market.club_code ?? ''}`).includes(q)),
      ),
      sort,
    );
  }, [rows, query, position, sort]);

  const scoutSort = !BASE_SORTS.some((s) => s.key === sort);
  const sortLabel = scoutSort ? `Mais ${scoutNames.get(sort)?.toLowerCase() ?? sort} (${sort})` : BASE_SORTS.find((s) => s.key === sort)!.label;

  if (stats === null && !error) return <Loading label="Carregando os jogadores" />;

  return (
    <View style={styles.flex}>
      <BrandHeader title="Jogadores" subtitle="Estatísticas da temporada · só rodadas consolidadas" />
      <View style={styles.filters}>
        <View style={styles.search}>
          <Icon name="search" size={18} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar jogador ou clube"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            accessibilityLabel="Buscar jogador ou clube"
          />
        </View>
        <FlatList
          horizontal
          data={[null, ...POSITIONS] as (Position | null)[]}
          keyExtractor={(p) => p ?? 'todos'}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pills}
          renderItem={({ item }) => (
            <Chip
              label={item ?? 'Todos'}
              accessibilityLabel={item ? POSITION_NAMES[item].many : 'Todas as posições'}
              selected={position === item}
              onPress={() => setPosition(item)}
            />
          )}
        />
        <View style={styles.meta}>
          <Text style={styles.metaText}>
            {list.length} {list.length === 1 ? 'jogador' : 'jogadores'}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Ordenar: ${sortLabel}. Toque para mudar.`} hitSlop={10} onPress={() => setChoosing(true)}>
            <Text style={styles.sort}>Ordenar: {sortLabel} ▾</Text>
          </Pressable>
        </View>
        {error ? <Notice tone="error" text={error} /> : null}
      </View>

      <FlatList
        data={list}
        keyExtractor={(r) => String(r.player_id)}
        initialNumToRender={20}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([load(), store.reload()]);
              setRefreshing(false);
            }}
            tintColor={colors.brand}
          />
        }
        ListEmptyComponent={<Text style={styles.empty}>Nenhum jogador com esse filtro.</Text>}
        contentContainerStyle={{ paddingBottom: spacing.xxxl * 2 }}
        renderItem={({ item }) => {
          const m = item.market;
          const scouts = formatScoutLine(topScouts(item.scouts, item.position, rules));
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${m.display_name}, ${POSITION_NAMES[item.position].one}, média ${item.average === null ? 'sem jogos' : formatPoints(item.average)}`}
              onPress={() => router.push({ pathname: '/jogador/[id]', params: { id: String(item.player_id) } })}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.background }]}
            >
              <PlayerAvatar
                photoUrl={m.player_photo_url}
                code={m.club_code}
                primary={m.club_primary_color}
                secondary={m.club_secondary_color}
                logoUrl={m.club_logo_url}
                size={sizes.clubBadge}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {m.display_name}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {item.position} · {m.club_code ?? '—'} · {item.games} {item.games === 1 ? 'jogo' : 'jogos'} · {formatGinga(item.price)}
                </Text>
                {scouts ? (
                  <Text style={styles.scouts} numberOfLines={1}>
                    {scouts}
                  </Text>
                ) : null}
              </View>
              <View style={styles.right}>
                <Text style={styles.big}>
                  {scoutSort
                    ? formatNumber(sortValue(item, sort), 0)
                    : sort === 'points'
                      ? formatPoints(item.points)
                      : sort === 'games'
                        ? String(item.games)
                        : sort === 'price'
                          ? formatNumber(item.price)
                          : sort === 'variation'
                            ? formatNumber(item.variation)
                            : sort === 'last'
                              ? item.last_points === null ? '—' : formatPoints(item.last_points)
                              : item.average === null ? '—' : formatPoints(item.average)}
                </Text>
                <Text style={styles.sub}>
                  {scoutSort ? sort : sort === 'average' ? 'média' : sort === 'points' ? 'pontos' : sort === 'games' ? 'jogos' : sort === 'price' ? 'G$' : sort === 'variation' ? 'variação' : 'última'}
                </Text>
              </View>
            </Pressable>
          );
        }}
      />
      <Sheet
        visible={choosing}
        title="Ordenar por"
        actions={[
          ...BASE_SORTS.map((s) => ({ label: s.label, selected: sort === s.key, onPress: () => setSort(s.key) })),
          ...rules
            .filter((r) => r.enabled)
            .map((r) => ({
              label: `${scoutNames.get(r.code) ?? r.code} (${r.code})`,
              selected: sort === r.code,
              onPress: () => setSort(r.code as ScoutCode),
            })),
        ]}
        onClose={() => setChoosing(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  filters: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    height: 44,
  },
  input: { flex: 1, fontFamily: fonts.body, fontSize: 15, color: colors.text },
  pills: { gap: 6 },
  meta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: spacing.xs },
  metaText: { ...typography.caption, color: colors.textMuted },
  sort: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.brand },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  name: { ...typography.bodyStrong, color: colors.text },
  sub: { ...typography.caption, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  scouts: { fontFamily: fonts.bodyBold, fontSize: 12, lineHeight: 16, color: colors.brand },
  right: { alignItems: 'flex-end', minWidth: 56 },
  big: { fontFamily: fonts.bodyBlack, fontSize: 17, color: colors.text, fontVariant: ['tabular-nums'] },
  empty: { ...typography.body, color: colors.textMuted, textAlign: 'center', padding: spacing.xxl },
});
