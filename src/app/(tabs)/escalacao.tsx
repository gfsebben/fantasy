import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { PlayerAvatar } from '@/components/ClubBadge';
import { FeedbackBar, type Feedback } from '@/components/FeedbackBar';
import { Icon } from '@/components/Icon';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { Sheet, type SheetAction } from '@/components/Sheet';
import { lineupAvailabilityAlert } from '@/domain/availability';
import { formatGinga, formatPoints } from '@/domain/format';
import { FORMATIONS, formationSlots, OUTFIELD_POSITIONS, type Position } from '@/domain/formations';
import { benchByPosition, draftCost, POSITION_NAMES, startersByPosition } from '@/domain/lineup-draft';
import { friendlyError } from '@/lib/errors';
import { opponentShort, type ClubFixture } from '@/domain/fixtures';
import { useGameState } from '@/lib/game-state';
import { useRoundMatches } from '@/lib/use-round-matches';
import { useLineupStore, type LineupPlayer } from '@/lib/lineup-store';
import { enablePush, getPushStatus } from '@/lib/push';
import { useLiveRefresh } from '@/lib/use-live-refresh';
import { fetchTeamRound, useScoutNames, type RoundPlayer } from '@/lib/team-round';
import { formatScoutDetail, isDimmed, PLAY_STATE_LABEL } from '@/domain/player-round';
import { useRoundStatus } from '@/lib/use-round-status';
import { colors, fonts, radii, sizes, spacing, typography } from '@/theme/theme';

type Slot = { position: Position; player: LineupPlayer | null; key: string };
type SheetState = { title: string; subtitle?: string; actions: SheetAction[] } | null;

export default function LineupScreen() {
  const { state, refresh } = useGameState();
  const { byClub } = useRoundMatches(state?.round?.id);
  const fixtureOf = (clubId: number | null | undefined) => (clubId ? byClub.get(clubId) : undefined);
  const store = useLineupStore();
  const status = useRoundStatus();
  const [sheet, setSheet] = useState<SheetState>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [saving, setSaving] = useState(false);
  const [round, setRound] = useState<Map<number, RoundPlayer>>(new Map());

  const marketOpen = status?.marketOpen ?? false;
  const balance = Number(state?.team?.balance ?? 0);
  const cost = draftCost(store.draft, store.players, store.config);
  const roundId = state?.round?.id;
  const teamId = state?.team?.id;
  const scoutNames = useScoutNames(state?.season?.id);

  // Mercado fechado: pontos (parcial ou final), scouts e situação de cada escalado.
  const loadPoints = useCallback(async () => {
    if (marketOpen || !roundId || !teamId) return;
    const team = await fetchTeamRound(teamId, roundId);
    setRound(new Map([...team.bench, ...team.lineup].map((p) => [p.playerId, p])));
  }, [marketOpen, roundId, teamId]);

  // Rodada em andamento: os pontos de cada escalado atualizam sozinhos a cada 30 s (e puxando a tela).
  const roundLive = !marketOpen && state?.round?.status === 'market_closed';
  const live = useLiveRefresh(loadPoints, roundLive);

  if (store.loading && store.players.size === 0) return <Loading label="Carregando sua escalação" />;

  const by = startersByPosition(store.draft, store.players);
  const bench = benchByPosition(store.draft, store.players);
  const availabilityAlert = lineupAvailabilityAlert(
    [...store.draft.starters, ...store.draft.bench].flatMap((id) => {
      const p = store.players.get(id);
      return p ? [{ name: p.name, availability: p.market.availability }] : [];
    }),
  );
  const slots = formationSlots(store.draft.formation);
  const captain = store.draft.captainId ? store.players.get(store.draft.captainId) : undefined;

  function line(pos: Position[]): Slot[] {
    const out: Slot[] = [];
    for (const p of pos) {
      for (let i = 0; i < slots[p]; i++) out.push({ position: p, player: by[p][i] ?? null, key: `${p}${i}` });
    }
    return out;
  }
  // Defesa: lateral, zagueiros, lateral.
  const defense = line(['ZAG']);
  if (slots.LAT === 2) {
    defense.unshift({ position: 'LAT', player: by.LAT[0] ?? null, key: 'LAT0' });
    defense.push({ position: 'LAT', player: by.LAT[1] ?? null, key: 'LAT1' });
  }
  const rows: Slot[][] = [line(['ATA']), line(['MEI']), defense, line(['GOL'])];

  function goMarket(position: Position, destino: 'titular' | 'banco') {
    router.navigate({ pathname: '/mercado', params: { posicao: position, destino } });
  }

  // Mercado fechado: tocar no jogador mostra o porquê da pontuação.
  function openScore(playerId: number) {
    const r = round.get(playerId);
    const p = store.players.get(playerId);
    if (!r && !p) return;
    const name = r?.name ?? p?.name ?? '';
    const lines = r?.scouts.map((i) => formatScoutDetail(i, scoutNames.get(i.code))) ?? [];
    const head = r
      ? `${r.points === null ? 'Sem pontos ainda' : `${formatPoints(r.points)} pts${r.isCaptain ? ' (capitão ×1,5)' : ''}`} · ${PLAY_STATE_LABEL[r.state]}`
      : 'Sem pontos ainda';
    const body =
      r?.position === 'TEC'
        ? 'Técnico pontua a média de quem jogou pelo clube.'
        : lines.length
          ? lines.join('\n')
          : r && isDimmed(r.state)
            ? 'Ainda sem scouts.'
            : 'Nenhum scout que pontue.';
    setSheet({
      title: name,
      subtitle: `${head}\n\n${body}`,
      actions: [{ label: 'Ver estatísticas do jogador', onPress: () => router.push({ pathname: '/jogador/[id]', params: { id: String(playerId) } }) }],
    });
  }

  function openStarter(slot: Slot) {
    if (!marketOpen) return slot.player ? openScore(slot.player.id) : undefined;
    if (!slot.player) return goMarket(slot.position, 'titular');
    const p = slot.player;
    const actions: SheetAction[] = [];
    if (p.position !== 'TEC') {
      actions.push({
        label: store.draft.captainId === p.id ? 'Capitão (×1,5)' : 'Fazer capitão (×1,5)',
        selected: store.draft.captainId === p.id,
        onPress: () => {
          const err = store.setCaptain(p.id);
          if (err) setFeedback({ text: err, tone: 'error' });
        },
      });
    }
    actions.push({ label: `Trocar por outro ${POSITION_NAMES[p.position].one}`, onPress: () => {
      store.remove(p.id);
      goMarket(p.position, 'titular');
    } });
    actions.push({ label: 'Tirar do time', tone: 'danger', onPress: () => store.remove(p.id) });
    setSheet({ title: p.name, subtitle: `${POSITION_NAMES[p.position].one} · ${p.clubCode ?? '—'} · ${formatGinga(p.price)}`, actions });
  }

  function openBench(position: Exclude<Position, 'TEC'>) {
    const p = bench[position];
    if (!marketOpen) return p ? openScore(p.id) : undefined;
    if (!p) return goMarket(position, 'banco');
    setSheet({
      title: p.name,
      subtitle: `Reserva · ${POSITION_NAMES[position].one} · ${formatGinga(p.price)}`,
      actions: [
        {
          label: store.draft.luxuryId === p.id ? 'Reserva de luxo' : 'Marcar como reserva de luxo',
          selected: store.draft.luxuryId === p.id,
          onPress: () => {
            const err = store.toggleLuxury(p.id);
            if (err) setFeedback({ text: err, tone: 'error' });
          },
        },
        { label: 'Trocar reserva', onPress: () => goMarket(position, 'banco') },
        { label: 'Tirar do banco', tone: 'danger', onPress: () => store.remove(p.id) },
      ],
    });
  }

  function chooseFormation() {
    setSheet({
      title: 'Formação',
      subtitle: 'Quem não couber na nova formação sai do time.',
      actions: FORMATIONS.map((f) => ({
        label: f,
        selected: f === store.draft.formation,
        onPress: () => {
          const removed = store.changeFormation(f);
          if (removed.length) {
            setFeedback({ text: `Saíram para caber na ${f}: ${removed.map((p) => p.name).join(', ')}.`, tone: 'ok' });
          }
        },
      })),
    });
  }

  // Antes de salvar: capitão é obrigatório; sem reserva de luxo (ou sem banco) pede confirmação.
  function trySave() {
    const draft = store.draft;
    const captainMissing = draft.captainId === null || !draft.starters.includes(draft.captainId);
    const others = store.issues.filter((i) => !i.startsWith('Escolha o capitão'));
    if (others.length) return setFeedback({ text: others.join(' '), tone: 'error' });
    if (captainMissing) {
      const starters = draft.starters
        .map((id) => store.players.get(id))
        .filter((p): p is NonNullable<typeof p> => !!p && p.position !== 'TEC');
      return setSheet({
        title: 'Falta o capitão',
        subtitle: 'O capitão pontua ×1,5. Escolha um dos titulares:',
        actions: starters.map((p) => ({
          label: `${p.name} (${p.position})`,
          onPress: () => {
            const err = store.setCaptain(p.id);
            setFeedback(err ? { text: err, tone: 'error' } : { text: `${p.name} é o capitão. Agora é só salvar.`, tone: 'ok' });
          },
        })),
      });
    }
    if (draft.luxuryId === null || !draft.bench.includes(draft.luxuryId)) {
      const reserves = draft.bench.map((id) => store.players.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
      if (reserves.length === 0) {
        return setSheet({
          title: 'Banco vazio',
          subtitle: 'Sem reservas, ninguém entra no lugar de um titular que não jogar, e você fica sem reserva de luxo.',
          actions: [
            { label: 'Salvar mesmo assim', onPress: () => void save() },
            { label: 'Voltar e escolher reservas', tone: 'accent', onPress: () => undefined },
          ],
        });
      }
      return setSheet({
        title: 'Sem reserva de luxo',
        subtitle:
          'A reserva de luxo entra no lugar do pior titular da posição dela se pontuar mais que ele. Escolha uma:',
        actions: [
          ...reserves.map((p) => ({
            label: `${p.name} (${p.position})`,
            onPress: () => {
              const err = store.toggleLuxury(p.id);
              setFeedback(
                err ? { text: err, tone: 'error' as const } : { text: `${p.name} é a reserva de luxo. Agora é só salvar.`, tone: 'ok' as const },
              );
            },
          })),
          { label: 'Salvar sem reserva de luxo', onPress: () => void save() },
        ],
      });
    }
    void save();
  }

  async function save() {
    setSaving(true);
    try {
      await store.save();
      // Depois de salvar é a hora certa de oferecer os avisos (mercado fechando, capitão).
      const push = await getPushStatus().catch(() => 'unsupported' as const);
      setFeedback(
        push === 'undetermined'
          ? {
              text: 'Escalação salva! Quer aviso antes de o mercado fechar?',
              tone: 'ok',
              action: { label: 'Quero', onPress: () => void enablePush().catch(() => undefined) },
            }
          : { text: 'Escalação salva. Boa rodada!', tone: 'ok' },
      );
    } catch (e) {
      setFeedback({ text: friendlyError(e), tone: 'error' });
      void refresh();
    } finally {
      setSaving(false);
    }
  }

  function confirmSell() {
    setSheet({
      title: 'Vender o time inteiro?',
      subtitle: `Saem titulares, técnico e banco, e ${formatGinga(cost)} voltam ao saldo, pelos preços desta rodada. A escalação salva continua valendo até você salvar a nova.`,
      actions: [
        {
          label: 'Vender time',
          tone: 'danger',
          onPress: () => {
            store.sellAll();
            setFeedback({ text: `Time vendido: ${formatGinga(cost)} de volta ao saldo.`, tone: 'ok' });
          },
        },
      ],
    });
  }

  const formationButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Formação ${store.draft.formation}. Trocar formação`}
      disabled={!marketOpen}
      onPress={chooseFormation}
      style={[styles.formation, !marketOpen && { opacity: 0.7 }]}
    >
      <Text style={styles.formationText}>{store.draft.formation}</Text>
      {marketOpen ? <Text style={styles.formationText}>▾</Text> : null}
    </Pressable>
  );

  const tec = by.TEC[0] ?? null;
  // O botão fica ativo com o time em edição; trySave explica o que falta (capitão, luxo, vagas).
  const canSave = marketOpen && store.draft.starters.length > 0 && (store.dirty || !store.hasSaved);

  return (
    <View style={styles.flex}>
      <BrandHeader
        title="Escalação"
        right={formationButton}
        stats={[
          { label: 'Custo', value: formatGinga(cost) },
          { label: 'Saldo', value: formatGinga(balance - cost) },
          { label: 'Capitão', value: captain?.name ?? '—' },
        ]}
      />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          !marketOpen ? (
            <RefreshControl
              refreshing={live.refreshing}
              onRefresh={async () => {
                await Promise.all([live.onRefresh(), store.reload()]);
              }}
              tintColor={colors.brand}
            />
          ) : undefined
        }
      >
        {!marketOpen && status ? (
          <>
            <Notice text={status.detail} />
            {state?.round && state.round.status !== 'scheduled' ? (
              <Button title="Acompanhar a rodada ao vivo" variant="accent" onPress={() => router.push('/rodada')} />
            ) : null}
          </>
        ) : null}
        {store.error ? <Notice tone="error" text={friendlyError(store.error)} /> : null}
        {marketOpen && store.carriedOver ? (
          <Notice
            tone="highlight"
            text="Você ainda não escalou nesta rodada. Este é o time da rodada anterior: se não salvar outro, ele joga assim."
          />
        ) : null}
        {marketOpen && availabilityAlert ? <Notice tone="highlight" text={availabilityAlert} /> : null}

        <View style={styles.pitch}>
          <PitchLines />
          {marketOpen && store.draft.starters.length + store.draft.bench.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Vender o time inteiro"
              hitSlop={8}
              onPress={confirmSell}
              style={styles.sell}
            >
              <Icon name="sell" size={16} color={colors.text} />
              <Text style={styles.sellText}>Vender time</Text>
            </Pressable>
          ) : null}
          {rows.map((row, i) => (
            <View key={i} style={styles.pitchRow}>
              {row.map((slot) => (
                <PlayerChip
                  key={slot.key}
                  slot={slot}
                  captain={slot.player?.id === store.draft.captainId}
                  score={slot.player ? round.get(slot.player.id) : undefined}
                  fixture={fixtureOf(slot.player?.market.club_id)}
                  editable={marketOpen}
                  onPress={() => openStarter(slot)}
                />
              ))}
            </View>
          ))}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tec ? `Técnico ${tec.name}` : 'Escolher técnico'}
          onPress={() => openStarter({ position: 'TEC', player: tec, key: 'TEC0' })}
          style={[styles.coach, tec && round.has(tec.id) && isDimmed(round.get(tec.id)!.state) && { opacity: 0.5 }]}
        >
          {tec ? (
            <PlayerAvatar
              photoUrl={tec.market.player_photo_url}
              code={tec.clubCode}
              primary={tec.market.club_primary_color}
              secondary={tec.market.club_secondary_color}
              logoUrl={tec.market.club_logo_url}
            />
          ) : (
            <View style={styles.emptyBadge}>
              <Icon name="plus" size={18} color={colors.brand} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.overline}>Técnico</Text>
            <Text style={styles.coachName}>{tec ? tec.name : 'Escolher técnico'}</Text>
          </View>
          <Text style={styles.coachPrice}>
            {tec ? (round.get(tec.id)?.points != null ? `${formatPoints(round.get(tec.id)!.points!)} pts` : marketOpen ? formatGinga(tec.price) : '—') : ''}
          </Text>
        </Pressable>

        <View>
          <Text style={[styles.overline, { marginBottom: spacing.sm }]}>Banco de reservas</Text>
          <View style={styles.bench}>
            {OUTFIELD_POSITIONS.map((pos) => {
              const p = bench[pos];
              const luxury = p && p.id === store.draft.luxuryId;
              const r = p ? round.get(p.id) : undefined;
              return (
                <Pressable
                  key={pos}
                  accessibilityRole="button"
                  accessibilityLabel={p ? `Reserva ${POSITION_NAMES[pos].one}: ${p.name}${luxury ? ', reserva de luxo' : ''}` : `Escolher reserva ${POSITION_NAMES[pos].one}`}
                  onPress={() => openBench(pos)}
                  style={[styles.benchCell, r && isDimmed(r.state) && { opacity: 0.45 }]}
                >
                  <View>
                    {p ? (
                      <PlayerAvatar
                        photoUrl={p.market.player_photo_url}
                        code={p.clubCode}
                        primary={p.market.club_primary_color}
                        secondary={p.market.club_secondary_color}
                        logoUrl={p.market.club_logo_url}
                        size={sizes.clubBadgeBench}
                      />
                    ) : (
                      <View style={[styles.emptyBadge, { width: sizes.clubBadgeBench, height: sizes.clubBadgeBench }]}>
                        <Icon name="plus" size={16} color={colors.brand} />
                      </View>
                    )}
                    {luxury ? (
                      <View style={styles.luxury}>
                        <Text style={styles.luxuryText}>LUXO</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.benchName} numberOfLines={1}>
                    {p ? p.name : pos}
                  </Text>
                  <Text style={styles.benchPos}>
                    {p ? (r?.points != null ? formatPoints(r.points) : `${pos} · ${opponentShort(fixtureOf(p.market.club_id))}`) : 'vazio'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.help}>
            O reserva entra se o titular da posição não jogar. A reserva de luxo também entra no lugar do
            titular de pior pontuação da posição dela, se pontuar mais que ele.
          </Text>
        </View>

        {marketOpen && store.issues.length > 0 && store.draft.starters.length > 0 ? (
          <View style={styles.issues}>
            {store.issues.map((i) => (
              <Text key={i} style={styles.issue}>
                • {i}
              </Text>
            ))}
          </View>
        ) : null}

        {marketOpen ? (
          <View style={styles.actions}>
            <Button
              title={store.hasSaved && !store.dirty ? 'Escalação salva' : 'Salvar escalação'}
              loading={saving}
              disabled={!canSave}
              onPress={trySave}
            />
            {store.dirty && store.hasSaved ? (
              <Button title="Desfazer mudanças" variant="ghost" onPress={store.discard} />
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      <Sheet visible={sheet !== null} title={sheet?.title ?? ''} subtitle={sheet?.subtitle} actions={sheet?.actions ?? []} onClose={() => setSheet(null)} />
      <FeedbackBar feedback={feedback} onClose={() => setFeedback(null)} />
    </View>
  );
}

function PitchLines() {
  return (
    <Svg style={StyleSheet.absoluteFill} viewBox="0 0 358 392" preserveAspectRatio="none" pointerEvents="none">
      {[0, 2, 4, 6].map((i) => (
        <Rect key={i} x={0} y={i * 49} width={358} height={49} fill={colors.brand} fillOpacity={0.35} />
      ))}
      <Rect x={12} y={12} width={334} height={368} stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={2} fill="none" />
      <Path d="M12 196 H346" stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={2} />
      <Circle cx={179} cy={196} r={40} stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={2} fill="none" />
      <Rect x={99} y={318} width={160} height={62} stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={2} fill="none" />
      <Rect x={99} y={12} width={160} height={62} stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={2} fill="none" />
    </Svg>
  );
}

function PlayerChip({
  slot,
  captain,
  score,
  fixture,
  editable,
  onPress,
}: {
  slot: Slot;
  captain: boolean;
  score?: RoundPlayer;
  fixture?: ClubFixture;
  editable: boolean;
  onPress: () => void;
}) {
  const p = slot.player;
  // Quem ainda vai jogar mostra o adversário, não um 0,00.
  const points = score && !(score.state === 'waiting' && !score.points) ? (score.points ?? undefined) : undefined;
  const dim = score ? isDimmed(score.state) : false;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        p ? `${POSITION_NAMES[slot.position].one} ${p.name}${captain ? ', capitão' : ''}` : `Escalar ${POSITION_NAMES[slot.position].one}`
      }
      disabled={!editable && !p}
      onPress={onPress}
      style={[styles.chip, dim && { opacity: 0.5 }]}
    >
      <View>
        {score?.state === 'playing' ? <View style={styles.liveDot} accessibilityLabel="em campo" /> : null}
        {p ? (
          <PlayerAvatar
            photoUrl={p.market.player_photo_url}
            code={p.clubCode}
            primary={p.market.club_primary_color}
            secondary={p.market.club_secondary_color}
            logoUrl={p.market.club_logo_url}
            size={sizes.clubBadgeLineup}
          />
        ) : (
          <View style={[styles.emptySlot]}>
            <Icon name="plus" size={18} color={colors.textOnBrand} />
          </View>
        )}
        {captain ? (
          <View style={styles.captain} accessibilityElementsHidden>
            <Text style={styles.captainText}>C</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.chipLabel}>
        <Text style={styles.chipName} numberOfLines={1}>
          {p ? p.name : slot.position}
        </Text>
        {p && points === undefined ? (
          <Text style={styles.chipFixture} numberOfLines={1}>
            {opponentShort(fixture)}
          </Text>
        ) : null}
      </View>
      {points !== undefined ? <Text style={styles.chipPoints}>{formatPoints(points)}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: 120 },
  formation: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
  },
  formationText: { fontFamily: fonts.bodyBlack, fontSize: 14, color: colors.text },
  pitch: {
    height: 380,
    borderRadius: radii.xl,
    backgroundColor: colors.pitch,
    overflow: 'hidden',
    justifyContent: 'space-around',
    paddingVertical: spacing.sm,
  },
  pitchRow: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'flex-start' },
  chip: { width: 72, alignItems: 'center', gap: 3 },
  emptySlot: {
    width: sizes.clubBadgeLineup,
    height: sizes.clubBadgeLineup,
    borderRadius: sizes.clubBadgeLineup / 2,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipLabel: { backgroundColor: 'rgba(8,46,28,0.85)', borderRadius: radii.sm, paddingHorizontal: 6, paddingVertical: 2, maxWidth: 72 },
  chipName: { fontFamily: fonts.bodyBold, fontSize: 11, color: colors.textOnBrand },
  chipFixture: { fontFamily: fonts.bodyMedium, fontSize: 10, color: 'rgba(255,255,255,0.8)', textAlign: 'center' },
  chipPoints: { fontFamily: fonts.bodyBlack, fontSize: 12, color: colors.accent, fontVariant: ['tabular-nums'] },
  captain: {
    position: 'absolute',
    top: -4,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captainText: { fontFamily: fonts.bodyBlack, fontSize: 11, color: colors.text },
  coach: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 56,
  },
  emptyBadge: {
    width: sizes.clubBadge,
    height: sizes.clubBadge,
    borderRadius: 999,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overline: { ...typography.overline, color: colors.textMuted },
  coachName: { ...typography.bodyStrong, color: colors.text },
  coachPrice: { ...typography.number, color: colors.text },
  bench: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  benchCell: { alignItems: 'center', gap: 4, width: 60 },
  benchName: { fontFamily: fonts.bodyBold, fontSize: 11, color: colors.text },
  benchPos: { fontSize: 10, fontFamily: fonts.bodyMedium, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  luxury: {
    position: 'absolute',
    top: -6,
    right: -10,
    backgroundColor: colors.accent,
    borderRadius: radii.sm,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  luxuryText: { fontFamily: fonts.bodyBlack, fontSize: 9, color: colors.text, letterSpacing: 0.3 },
  help: { ...typography.caption, color: colors.textMuted, marginTop: spacing.sm },
  issues: { backgroundColor: colors.surfaceHighlight, borderRadius: radii.md, padding: spacing.md, gap: 4 },
  issue: { ...typography.caption, fontSize: 13, color: colors.text },
  actions: { gap: spacing.xs },
  sell: {
    position: 'absolute',
    bottom: spacing.md,
    right: spacing.md,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
  },
  sellText: { fontFamily: fonts.bodyBlack, fontSize: 12, color: colors.text },
  liveDot: {
    position: 'absolute',
    top: -2,
    left: -4,
    zIndex: 2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.live,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
});
