import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { FeedbackBar, type Feedback } from '@/components/FeedbackBar';
import { Icon } from '@/components/Icon';
import { Loading } from '@/components/Loading';
import { Notice } from '@/components/Notice';
import { RankRow } from '@/components/RankRow';
import { Sheet, type SheetAction } from '@/components/Sheet';
import { TextField } from '@/components/TextField';
import { monthChip, monthLabel, periodNote, periodRowSub, RANKING_PERIODS, type RankingPeriod, withLivePoints } from '@/domain/ranking-periods';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { inviteUrl, shareInvite } from '@/lib/invite-link';
import { fetchLeagueMonths, fetchLeagueRanking, leagueInitials, type LeaguePeriodRow } from '@/lib/leagues';
import { supabase } from '@/lib/supabase';
import { updatedLabel, useLiveRefresh } from '@/lib/use-live-refresh';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

type League = { id: number; name: string; owner_id: string };
export default function LeagueScreen() {
  const { id, nova } = useLocalSearchParams<{ id: string; nova?: string }>();
  const leagueId = Number(id);
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const userId = session?.user.id;

  const [league, setLeague] = useState<League | null>(null);
  const [ownerName, setOwnerName] = useState<string | null>(null);
  const [rows, setRows] = useState<LeaguePeriodRow[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [period, setPeriod] = useState<RankingPeriod>('season');
  const [months, setMonths] = useState<string[]>([]);
  const [month, setMonth] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ title: string; subtitle?: string; actions: SheetAction[] } | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const sharedOnce = useRef(false);

  const isOwner = league !== null && league.owner_id === userId;

  const load = useCallback(async () => {
    const [l, c, m] = await Promise.all([
      supabase.from('leagues').select('id, name, owner_id, profiles!leagues_owner_id_fkey(display_name)').eq('id', leagueId).maybeSingle(),
      supabase.rpc('league_invite_code', { p_league_id: leagueId }),
      fetchLeagueMonths(leagueId).catch(() => [] as string[]),
    ]);
    if (l.error || !l.data) {
      setError(l.error ? friendlyError(l.error) : 'Liga não encontrada ou você não participa mais dela.');
      setLoading(false);
      return;
    }
    // Mês: o escolhido, se ainda existir; senão o mais recente com rodada consolidada.
    const chosenMonth = month && m.includes(month) ? month : (m[0] ?? null);
    setMonths(m);
    if (chosenMonth !== month) setMonth(chosenMonth);
    try {
      // Sem rodada consolidada ainda, o mês corrente mostra todo mundo zerado.
      setRows(await fetchLeagueRanking(leagueId, period, chosenMonth ?? new Date().toISOString().slice(0, 8) + '01'));
      setError(null);
    } catch (e) {
      setError(friendlyError(e));
    }
    setLeague({ id: l.data.id as number, name: l.data.name as string, owner_id: l.data.owner_id as string });
    const owner = l.data.profiles as unknown as { display_name: string } | null;
    setOwnerName(owner?.display_name || null);
    setCode((c.data as string | null) ?? null);
    setLoading(false);
  }, [leagueId, period, month]);

  // Rodada ao vivo: recarrega sozinho a cada 30 s com a tela aberta.
  const live = rows.some((r) => r.round_live);
  const { refreshing, onRefresh, updatedAt, refresh } = useLiveRefresh(load, live);

  // Liga recém-criada: já abre o compartilhamento para mandar no grupo.
  useEffect(() => {
    if (nova === '1' && league && code && !sharedOnce.current) {
      sharedOnce.current = true;
      setFeedback({ text: 'Liga criada! Agora mande o link para a turma.', tone: 'ok' });
    }
  }, [nova, league, code]);

  async function onShare() {
    if (!league || !code) return;
    const ok = await shareInvite(league.name, code);
    if (!ok) await onCopy();
  }

  async function onCopy() {
    if (!code) return;
    await Clipboard.setStringAsync(inviteUrl(code));
    setFeedback({ text: 'Link copiado. Cole no grupo da turma.', tone: 'ok' });
  }

  async function run(fn: () => PromiseLike<{ error: unknown }>, ok: string, after?: () => void) {
    const { error: e } = await fn();
    if (e) return setFeedback({ text: friendlyError(e), tone: 'error' });
    setFeedback({ text: ok, tone: 'ok' });
    after ? after() : void refresh();
  }

  function openMenu() {
    if (!league) return;
    const actions: SheetAction[] = [];
    if (isOwner) {
      actions.push({ label: 'Renomear liga', onPress: () => setRenaming(league.name) });
      actions.push({
        label: 'Trocar o link de convite',
        onPress: () =>
          void run(
            () => supabase.rpc('reset_league_invite', { p_league_id: league.id }),
            'Link trocado. O antigo não funciona mais.',
          ),
      });
      actions.push({
        label: 'Excluir liga',
        tone: 'danger',
        onPress: () =>
          setSheet({
            title: `Excluir "${league.name}"?`,
            subtitle: 'A liga some para todos. Os times e pontos de cada um continuam.',
            actions: [
              {
                label: 'Sim, excluir a liga',
                tone: 'danger',
                onPress: () =>
                  void run(() => supabase.from('leagues').delete().eq('id', league.id), 'Liga excluída.', () => router.back()),
              },
            ],
          }),
      });
    } else {
      actions.push({
        label: 'Sair da liga',
        tone: 'danger',
        onPress: () =>
          void run(
            () => supabase.from('league_members').delete().eq('league_id', league.id).eq('user_id', userId ?? ''),
            'Você saiu da liga.',
            () => router.back(),
          ),
      });
    }
    setSheet({ title: league.name, actions });
  }

  function openTeam(row: LeaguePeriodRow) {
    router.push({ pathname: '/time/[id]', params: { id: String(row.team_id), nome: row.team_name } });
  }

  // Tocar num time abre a escalação dele; o dono da liga também pode remover o participante.
  function openMember(row: LeaguePeriodRow) {
    if (!isOwner || row.user_id === userId || !league) return openTeam(row);
    setSheet({
      title: row.team_name,
      subtitle: row.display_name ?? undefined,
      actions: [
        { label: 'Ver o time', onPress: () => openTeam(row) },
        {
          label: 'Remover da liga',
          tone: 'danger',
          onPress: () =>
            void run(
              () => supabase.from('league_members').delete().eq('league_id', league.id).eq('user_id', row.user_id),
              `${row.team_name} saiu da liga.`,
            ),
        },
      ],
    });
  }

  async function saveName() {
    if (!league || renaming === null) return;
    const value = renaming.trim();
    if (value.length < 3 || value.length > 40) return setFeedback({ text: 'O nome precisa ter de 3 a 40 letras.', tone: 'error' });
    await run(() => supabase.from('leagues').update({ name: value }).eq('id', league.id), 'Nome trocado.');
    setRenaming(null);
  }

  if (loading) return <Loading label="Carregando a liga" />;

  const shown = withLivePoints(rows, period);
  const roundNumber = rows.find((r) => r.round_number !== null)?.round_number ?? null;
  const note = period === 'month' && months.length === 0
    ? 'Nenhuma rodada consolidada ainda. O ranking do mês aparece depois da primeira.'
    : periodNote(period, live, roundNumber);
  const updated = updatedLabel(updatedAt, live);

  const header = (
    <View>
      <View style={[styles.head, { paddingTop: insets.top + spacing.lg }]}>
        <Svg style={StyleSheet.absoluteFill} viewBox="0 0 390 150" preserveAspectRatio="none" pointerEvents="none">
          <Path d="M0 130 C 120 90, 260 90, 390 120" stroke={colors.accent} strokeOpacity={0.35} strokeWidth={2} fill="none" />
        </Svg>
        <View style={styles.headTop}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={() => router.back()} style={styles.back}>
            <Icon name="back" size={18} color={colors.textOnBrand} />
            <Text style={styles.backText}>Ligas</Text>
          </Pressable>
          {league ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Opções da liga" hitSlop={12} onPress={openMenu}>
              <Text style={styles.menu}>•••</Text>
            </Pressable>
          ) : null}
        </View>
        {league ? (
          <View style={styles.identity}>
            <View style={styles.seal}>
              <Text style={styles.sealText}>{leagueInitials(league.name)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title} accessibilityRole="header" numberOfLines={2}>
                {league.name}
              </Text>
              <Text style={styles.sub}>
                Liga privada · grátis · criada por {isOwner ? 'você' : ownerName ?? 'um participante'}
              </Text>
            </View>
          </View>
        ) : null}
      </View>

      {error ? (
        <View style={{ padding: spacing.lg }}>
          <Notice tone="error" text={error} />
        </View>
      ) : null}

      {code && league ? (
        <View style={styles.invite}>
          <View style={styles.inviteTop}>
            <Text style={styles.inviteTitle}>Chame a turma</Text>
            <Text style={styles.inviteCount}>
              {rows.length} {rows.length === 1 ? 'time' : 'times'}
            </Text>
          </View>
          <View style={styles.inviteRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Copiar link do convite" onPress={onCopy} style={styles.link}>
              <Text style={styles.linkText} numberOfLines={1}>
                {inviteUrl(code).replace(/^https?:\/\//, '')}
              </Text>
              <Icon name="copy" size={16} color={colors.textMuted} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Compartilhar convite" onPress={onShare} style={styles.share}>
              <Icon name="share" size={18} color={colors.text} />
              <Text style={styles.shareText}>Enviar</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
        {RANKING_PERIODS.map((p) => (
          <Chip key={p.id} label={p.label} selected={period === p.id} onPress={() => setPeriod(p.id)} />
        ))}
      </ScrollView>
      {period === 'month' && months.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
          {months.map((m) => (
            <Chip
              key={m}
              label={monthChip(m)}
              accessibilityLabel={monthLabel(m, true)}
              selected={month === m}
              onPress={() => setMonth(m)}
            />
          ))}
        </ScrollView>
      ) : null}
      {note ? (
        <View style={styles.note}>
          {live ? <View style={styles.liveDot} /> : null}
          <Text style={styles.noteText}>{note}</Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.flex}>
      <FlatList
        data={shown}
        keyExtractor={(r) => String(r.team_id)}
        ListHeaderComponent={header}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
          />
        }
        ListEmptyComponent={
          error ? undefined : (
            <Text style={styles.empty}>Ninguém com time nesta liga ainda. Mande o link!</Text>
          )
        }
        ListFooterComponent={updated ? <Text style={styles.updated}>{updated}</Text> : undefined}
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
        renderItem={({ item }) => (
          <RankRow
            row={item}
            me={item.user_id === userId}
            points={item.shown_points}
            sub={periodRowSub(item, period)}
            onPress={() => openMember(item)}
          />
        )}
      />
      <Sheet visible={sheet !== null} title={sheet?.title ?? ''} subtitle={sheet?.subtitle} actions={sheet?.actions ?? []} onClose={() => setSheet(null)} />
      {renaming !== null ? (
        <View style={[styles.rename, { paddingBottom: insets.bottom + spacing.lg }]}>
          <TextField label="Novo nome da liga" value={renaming} onChangeText={setRenaming} maxLength={40} autoFocus />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title="Cancelar" variant="ghost" onPress={() => setRenaming(null)} style={{ flex: 1 }} />
            <Button title="Salvar" onPress={saveName} style={{ flex: 1 }} />
          </View>
        </View>
      ) : null}
      <FeedbackBar feedback={feedback} onClose={() => setFeedback(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  head: { backgroundColor: colors.brand, paddingHorizontal: spacing.xl, paddingBottom: spacing.lg + 2, overflow: 'hidden' },
  headTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 32 },
  backText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.textOnBrand, opacity: 0.9 },
  menu: { color: colors.textOnBrand, fontSize: 18, letterSpacing: 1, paddingHorizontal: spacing.sm },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm + 2 },
  seal: { width: 52, height: 52, borderRadius: radii.lg, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  sealText: { fontFamily: fonts.display, fontSize: 22, color: colors.brand },
  title: { ...typography.displayM, fontSize: 24, lineHeight: 28, color: colors.textOnBrand },
  sub: { ...typography.caption, fontSize: 13, color: colors.textOnBrand, opacity: 0.9 },
  invite: {
    margin: spacing.lg,
    marginBottom: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.md + 2,
    gap: spacing.sm + 2,
  },
  inviteTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inviteTitle: { ...typography.titleS, color: colors.text },
  inviteCount: { ...typography.caption, color: colors.textMuted },
  inviteRow: { flexDirection: 'row', gap: spacing.sm },
  link: {
    flex: 1,
    minWidth: 0,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
  },
  linkText: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text },
  share: {
    height: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  shareText: { fontFamily: fonts.bodyBlack, fontSize: 14, color: colors.text },
  tabs: { flexDirection: 'row', gap: 6, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live },
  noteText: { ...typography.caption, color: colors.textMuted, flex: 1 },
  updated: { ...typography.caption, color: colors.textMuted, textAlign: 'center', padding: spacing.lg },
  empty: { ...typography.body, color: colors.textMuted, textAlign: 'center', padding: spacing.xxl },
  rename: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.md,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
});
