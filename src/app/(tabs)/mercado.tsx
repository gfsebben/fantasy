import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';

import { AvailabilityBadge } from '@/components/AvailabilityBadge';
import { BrandHeader } from '@/components/BrandHeader';
import { Chip } from '@/components/Chip';
import { PlayerAvatar } from '@/components/ClubBadge';
import { FeedbackBar, type Feedback } from '@/components/FeedbackBar';
import { Icon } from '@/components/Icon';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { RoundMatches } from '@/components/RoundMatches';
import { Sheet } from '@/components/Sheet';
import { AVAILABILITY_FILTERS, availabilityRank, type Availability } from '@/domain/availability';
import { fixtureLabel, type ClubFixture } from '@/domain/fixtures';
import { formatGinga, formatNumber, formatVariation } from '@/domain/format';
import { POSITIONS, type Position } from '@/domain/formations';
import { draftCost, openSlots, POSITION_NAMES } from '@/domain/lineup-draft';
import { friendlyError } from '@/lib/errors';
import { useGameState } from '@/lib/game-state';
import { useLineupStore } from '@/lib/lineup-store';
import type { MarketPlayer } from '@/lib/types';
import { useRoundMatches } from '@/lib/use-round-matches';
import { useRoundStatus } from '@/lib/use-round-status';
import { colors, fonts, radii, sizes, spacing, typography } from '@/theme/theme';

type Sort = 'price_desc' | 'price_asc' | 'average' | 'variation' | 'status';
const SORTS: { key: Sort; label: string }[] = [
  { key: 'price_desc', label: 'maior preço' },
  { key: 'price_asc', label: 'menor preço' },
  { key: 'average', label: 'maior média' },
  { key: 'variation', label: 'mais valorizados' },
  { key: 'status', label: 'status' },
];

function normalize(text: string) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export default function MarketScreen() {
  const params = useLocalSearchParams<{ posicao?: string; destino?: string }>();
  const { state } = useGameState();
  const store = useLineupStore();
  const status = useRoundStatus();
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState<Position | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [sort, setSort] = useState<Sort>('price_desc');
  const [toBench, setToBench] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showMatches, setShowMatches] = useState(false);
  const [confirmSell, setConfirmSell] = useState(false);
  const roundMatches = useRoundMatches(state?.round?.id);

  // Vindo da escalação (vaga vazia): filtra a posição e escolhe titular ou banco.
  useEffect(() => {
    const p = params.posicao?.toUpperCase();
    setPosition(p && (POSITIONS as readonly string[]).includes(p) ? (p as Position) : null);
    setToBench(params.destino === 'banco');
  }, [params.posicao, params.destino]);

  const balance = Number(state?.team?.balance ?? 0);
  const cost = draftCost(store.draft, store.players, store.config);
  const marketOpen = status?.marketOpen ?? false;

  const list = useMemo(() => {
    const q = normalize(query.trim());
    const filtered = store.marketList.filter(
      (m) =>
        (!position || m.position === position) &&
        (!availability || m.availability === availability) &&
        (!q || normalize(`${m.display_name} ${m.name} ${m.club_short_name ?? ''} ${m.club_code ?? ''}`).includes(q)),
    );
    const by: Record<Sort, (a: MarketPlayer, b: MarketPlayer) => number> = {
      price_desc: (a, b) => b.price - a.price,
      price_asc: (a, b) => a.price - b.price,
      average: (a, b) => (b.average ?? -99) - (a.average ?? -99),
      variation: (a, b) => b.variation - a.variation,
      // Mesmo status: mais caro primeiro.
      status: (a, b) =>
        availabilityRank(a.availability, a.availability_source) - availabilityRank(b.availability, b.availability_source) ||
        b.price - a.price,
    };
    return [...filtered].sort(by[sort]);
  }, [store.marketList, query, position, availability, sort]);
  // Os filtros de status só aparecem quando a rodada já tem alguma informação.
  const hasAvailability = useMemo(() => store.marketList.some((m) => m.availability != null), [store.marketList]);

  // Veio do campinho: depois de preencher a vaga (ou todas as vagas da posição), volta para a escalação.
  const fromLineup = Boolean(params.posicao);
  function backToLineup() {
    router.setParams({ posicao: undefined, destino: undefined });
    setPosition(null);
    setToBench(false);
    setFeedback(null);
    router.navigate('/escalacao');
  }

  function hire(m: MarketPlayer) {
    const name = m.display_name;
    if (toBench) {
      const err = store.setBench(m.player_id);
      if (!err && fromLineup) return backToLineup();
      setFeedback(err ? { text: err, tone: 'error' } : { text: `${name} foi para o banco.`, tone: 'ok' });
      return;
    }
    const lastSlot = openSlots(store.draft, store.players)[m.position] === 1;
    const err = store.addStarter(m.player_id);
    if (!err) {
      if (fromLineup && lastSlot) return backToLineup();
      const left = openSlots(store.draft, store.players)[m.position] - 1;
      setFeedback({
        text: fromLineup && left > 0 ? `${name} escalado. Falta${left > 1 ? 'm' : ''} ${left}.` : `${name} escalado.`,
        tone: 'ok',
      });
      return;
    }
    // Sem vaga de titular: oferece o banco (técnico não tem banco).
    setFeedback({
      text: err,
      tone: 'error',
      action:
        m.position === 'TEC'
          ? undefined
          : {
              label: 'Pôr no banco',
              onPress: () => {
                const benchErr = store.setBench(m.player_id);
                if (benchErr) setTimeout(() => setFeedback({ text: benchErr, tone: 'error' }), 0);
              },
            },
    });
  }

  const ownedCount = store.draft.starters.length + store.draft.bench.length;

  function sellTeam() {
    const refund = cost;
    store.sellAll();
    setFeedback({
      text: `Time vendido: ${formatGinga(refund)} de volta ao saldo. Monte o novo time e salve na escalação.`,
      tone: 'ok',
    });
  }

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([store.reload(), roundMatches.reload()]);
    setRefreshing(false);
  }

  // "status" só entra no ciclo de ordenação quando a rodada tem alguma informação.
  const sorts = hasAvailability ? SORTS : SORTS.filter((s) => s.key !== 'status');
  const sortLabel = SORTS.find((s) => s.key === sort)?.label ?? '';

  return (
    <View style={styles.flex}>
      <BrandHeader
        title="Mercado"
        right={status ? <Chip label={status.chip} tone="accent" /> : undefined}
        stats={[
          { label: 'Saldo', value: formatGinga(balance - cost) },
          { label: 'Patrimônio', value: formatGinga(balance) },
          { label: 'Rodada', value: state?.round ? String(state.round.number) : '—' },
        ]}
      />

      <View style={styles.controls}>
        <View style={styles.search}>
          <Icon name="search" size={18} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar jogador ou clube"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Buscar jogador ou clube"
            style={styles.searchInput}
            autoCorrect={false}
            returnKeyType="search"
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
        {hasAvailability ? (
          <FlatList
            horizontal
            data={[null, ...AVAILABILITY_FILTERS.map((f) => f.key)] as (Availability | null)[]}
            keyExtractor={(a) => a ?? 'todos-status'}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pills}
            renderItem={({ item }) => {
              const filter = AVAILABILITY_FILTERS.find((f) => f.key === item);
              return (
                <Chip
                  label={filter?.label ?? 'Qualquer status'}
                  accessibilityLabel={filter ? `Só ${filter.many}` : 'Jogadores com qualquer status'}
                  selected={availability === item}
                  onPress={() => setAvailability(item)}
                />
              );
            }}
          />
        ) : null}
        <View style={styles.meta}>
          <Text style={styles.metaText}>
            {list.length} {list.length === 1 ? 'jogador' : 'jogadores'}
            {toBench ? ' · escolhendo reserva' : ''}
          </Text>
          {marketOpen && ownedCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Vender o time inteiro: ${ownedCount} jogadores, ${formatGinga(cost)}`}
              hitSlop={10}
              onPress={() => setConfirmSell(true)}
            >
              <Text style={styles.sellAll}>Vender time</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Ordenar: ${sortLabel}. Toque para mudar.`}
            hitSlop={10}
            onPress={() => setSort(sorts[(sorts.findIndex((s) => s.key === sort) + 1) % sorts.length]!.key)}
          >
            <Text style={styles.sort}>Ordenar: {sortLabel}</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showMatches }}
          onPress={() => setShowMatches((v) => !v)}
          style={styles.matchesToggle}
        >
          <Text style={styles.matchesToggleText}>
            {showMatches ? 'Esconder os jogos da rodada' : `Ver os jogos da rodada (${roundMatches.matches.length})`}
          </Text>
          <Icon name={showMatches ? 'chevron-up' : 'chevron-down'} size={18} color={colors.brand} />
        </Pressable>
        {showMatches ? <RoundMatches matches={roundMatches.matches} /> : null}
        {!marketOpen && status ? <Notice text="Mercado fechado. Você pode ver os preços, mas não escalar." /> : null}
        {toBench ? (
          <Pressable onPress={() => setToBench(false)} accessibilityRole="button">
            <Notice tone="highlight" text="Escolhendo reserva para o banco. Toque aqui para escalar titulares." />
          </Pressable>
        ) : null}
      </View>

      {store.loading && store.marketList.length === 0 ? (
        <Loading label="Carregando o mercado" />
      ) : store.error ? (
        <View style={styles.pad}>
          <Notice tone="error" text={friendlyError(store.error)} />
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(m) => String(m.player_id)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
          contentContainerStyle={{ paddingBottom: 96 }}
          initialNumToRender={20}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {store.marketList.length === 0
                ? 'Os preços desta rodada ainda não foram publicados.'
                : 'Nenhum jogador encontrado com esse filtro.'}
            </Text>
          }
          renderItem={({ item }) => (
            <PlayerRow
              player={item}
              fixture={item.club_id ? roundMatches.byClub.get(item.club_id) : undefined}
              owned={store.draft.starters.includes(item.player_id) || store.draft.bench.includes(item.player_id)}
              onBench={store.draft.bench.includes(item.player_id)}
              disabled={!marketOpen}
              onHire={() => hire(item)}
              onSell={() => {
                store.remove(item.player_id);
                setFeedback({ text: `${item.display_name} saiu do time.`, tone: 'ok' });
              }}
            />
          )}
        />
      )}
      <Sheet
        visible={confirmSell}
        title="Vender o time inteiro?"
        subtitle={`Saem os ${ownedCount} jogadores (titulares, técnico e banco) e ${formatGinga(cost)} voltam ao saldo, pelos preços desta rodada. A escalação salva continua valendo até você salvar a nova.`}
        actions={[
          { label: 'Vender time', tone: 'danger', onPress: sellTeam },
          { label: 'Cancelar', onPress: () => {} },
        ]}
        onClose={() => setConfirmSell(false)}
      />
      <FeedbackBar feedback={feedback} onClose={() => setFeedback(null)} />
    </View>
  );
}

function PlayerRow({
  player,
  fixture,
  owned,
  onBench,
  disabled,
  onHire,
  onSell,
}: {
  player: MarketPlayer;
  fixture: ClubFixture | undefined;
  owned: boolean;
  onBench: boolean;
  disabled: boolean;
  onHire: () => void;
  onSell: () => void;
}) {
  const variation = Number(player.variation);
  const up = variation >= 0;
  const avg = player.average === null ? 'sem média' : `média ${formatNumber(Number(player.average), 1)}`;
  return (
    <View style={styles.row}>
      <PlayerAvatar
        photoUrl={player.player_photo_url}
        code={player.club_code}
        primary={player.club_primary_color}
        secondary={player.club_secondary_color}
        logoUrl={player.club_logo_url}
      />
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {player.display_name}
          </Text>
          <AvailabilityBadge status={player.availability} source={player.availability_source} reason={player.availability_reason} />
        </View>
        <Text style={styles.sub} numberOfLines={1}>
          {player.position} · {avg}
          {onBench ? ' · no banco' : ''}
          {player.availability_reason && player.availability !== 'probable' && player.availability !== 'reserve'
            ? ` · ${player.availability_reason}`
            : ''}
        </Text>
        <Text style={styles.fixture} numberOfLines={1}>
          {fixtureLabel(fixture)}
        </Text>
      </View>
      <View style={styles.priceBox}>
        <Text style={styles.price}>{formatGinga(Number(player.price))}</Text>
        <Text style={[styles.variation, { color: up ? colors.priceUp : colors.priceDown }]}>
          {variation === 0 ? '' : up ? '▲ ' : '▼ '}
          {formatVariation(variation)}
        </Text>
      </View>
      {owned ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Vender ${player.display_name}`}
          disabled={disabled}
          onPress={onSell}
          style={[styles.action, styles.sell, disabled && styles.disabled]}
        >
          <Icon name="minus" size={20} color={colors.brand} />
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Contratar ${player.display_name} por ${formatGinga(Number(player.price))}`}
          disabled={disabled}
          onPress={onHire}
          style={[styles.action, styles.buy, disabled && styles.disabled]}
        >
          <Icon name="plus" size={22} color={colors.text} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  controls: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.sm + 2 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    height: sizes.inputHeight,
  },
  searchInput: { flex: 1, fontFamily: fonts.body, fontSize: 15, color: colors.text, height: '100%' },
  pills: { gap: 6 },
  meta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metaText: { ...typography.caption, color: colors.textMuted },
  matchesToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  matchesToggleText: { ...typography.caption, fontFamily: fonts.bodySemi, color: colors.brand },
  fixture: { ...typography.caption, color: colors.text },
  sort: { ...typography.caption, fontFamily: fonts.bodyBold, color: colors.brand },
  sellAll: { ...typography.caption, fontFamily: fonts.bodyBold, color: colors.priceDown },
  pad: { padding: spacing.lg },
  empty: { ...typography.body, color: colors.textMuted, textAlign: 'center', padding: spacing.xxl },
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
  info: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  name: { ...typography.bodyStrong, color: colors.text, flexShrink: 1 },
  sub: { ...typography.caption, color: colors.textMuted },
  priceBox: { alignItems: 'flex-end' },
  price: { ...typography.number, color: colors.text },
  variation: { ...typography.caption, fontFamily: fonts.bodySemi, fontVariant: ['tabular-nums'] },
  action: { width: 44, height: 44, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
  buy: { backgroundColor: colors.accent },
  sell: { borderWidth: 1.5, borderColor: colors.brand },
  disabled: { opacity: 0.35 },
});
