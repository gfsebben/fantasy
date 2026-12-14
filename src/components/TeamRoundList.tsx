import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PlayerAvatar } from '@/components/ClubBadge';
import { opponentShort } from '@/domain/fixtures';
import { formatDateTimeShortBR, formatPoints } from '@/domain/format';
import { formatScoutLine, isDimmed, PLAY_STATE_LABEL } from '@/domain/player-round';
import { POSITION_NAMES } from '@/domain/lineup-draft';
import type { RoundPlayer, TeamRound } from '@/lib/team-round';
import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

// Lista do time na rodada: pontos com o porquê (scouts), quem já jogou, quem está em campo e,
// apagado, quem ainda falta jogar ou não entrou (pedido do Gabriel, 14/12/2026).

function statusText(p: RoundPlayer): string {
  const m = p.match;
  if (p.state === 'waiting') {
    if (m?.status === 'live') return 'no banco do clube';
    return m?.kickoff_at ? `joga ${formatDateTimeShortBR(m.kickoff_at)}` : PLAY_STATE_LABEL.waiting;
  }
  if (m?.status === 'postponed') return 'jogo adiado';
  if (m?.status === 'cancelled') return 'jogo cancelado';
  if (!m) return 'sem jogo na rodada';
  return PLAY_STATE_LABEL[p.state];
}

function roleText(p: RoundPlayer, names: Map<number, string>): string | null {
  if (p.role === 'substitute') return `entrou no lugar de ${names.get(p.replacedPlayerId ?? -1) ?? 'um titular'}`;
  if (p.role === 'luxury_reserve') return `reserva de luxo no lugar de ${names.get(p.replacedPlayerId ?? -1) ?? 'um titular'}`;
  if (p.role === 'bench' && p.replacedBy) return `substituído por ${names.get(p.replacedBy) ?? 'um reserva'}`;
  if (p.role === 'bench' && p.isLuxury) return 'reserva de luxo';
  return null;
}

export function TeamRoundRow({ p, names, onPress }: { p: RoundPlayer; names: Map<number, string>; onPress?: () => void }) {
  const dim = isDimmed(p.state);
  const scouts = p.position === 'TEC' ? (p.points !== null ? 'média de quem jogou pelo clube' : '') : formatScoutLine(p.scouts);
  const role = roleText(p, names);
  const fixture = p.match && p.clubId
    ? opponentShort({ match: p.match, isHome: p.match.home_club_id === p.clubId, opponentCode: (p.match.home_club_id === p.clubId ? p.match.away?.code : p.match.home?.code) ?? '—' })
    : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${p.name}, ${POSITION_NAMES[p.position].one}, ${statusText(p)}, ${p.points === null ? 'sem pontos' : `${formatPoints(p.points)} pontos`}`}
      onPress={onPress ?? (() => router.push({ pathname: '/jogador/[id]', params: { id: String(p.playerId) } }))}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.background }]}
    >
      <View style={[{ opacity: dim ? 0.4 : 1 }]}>
        <PlayerAvatar
          photoUrl={p.photoUrl}
          code={p.clubCode}
          primary={p.primaryColor}
          secondary={p.secondaryColor}
          logoUrl={p.logoUrl}
          size={36}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, opacity: dim ? 0.55 : 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {p.name}
          {p.isCaptain ? '  ©' : ''}
        </Text>
        <View style={styles.metaRow}>
          {p.state === 'playing' ? <View style={styles.liveDot} /> : null}
          <Text style={[styles.meta, p.state === 'playing' && { color: colors.live }]} numberOfLines={1}>
            {p.position}
            {fixture ? ` ${fixture}` : ''} · {statusText(p)}
            {p.isCaptain ? ' · capitão ×1,5' : ''}
          </Text>
        </View>
        {role ? (
          <Text style={[styles.meta, { color: colors.brand }]} numberOfLines={1}>
            {role}
          </Text>
        ) : null}
        {scouts ? (
          <Text style={styles.scouts} numberOfLines={2}>
            {scouts}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.points, dim && styles.pointsDim, (p.points ?? 0) < 0 && { color: colors.priceDown }]}>
        {p.points === null || (p.state === 'waiting' && p.points === 0) ? '—' : formatPoints(p.points)}
      </Text>
    </Pressable>
  );
}

export function TeamRoundList({ team }: { team: TeamRound }) {
  const names = new Map([...team.lineup, ...team.bench].map((p) => [p.playerId, p.name]));
  const playing = team.lineup.filter((p) => p.state === 'playing').length;
  const waiting = team.lineup.filter((p) => p.state === 'waiting').length;
  return (
    <View style={{ gap: spacing.md }}>
      <View style={styles.legend}>
        <Text style={styles.legendText}>
          {playing > 0 ? `${playing} em campo agora · ` : ''}
          {waiting > 0 ? `${waiting} ainda vão jogar (apagados)` : 'Todos os jogos do time já começaram'}
        </Text>
      </View>
      <View style={styles.card}>
        {team.lineup.length === 0 ? (
          <Text style={styles.meta}>Sem escalação nesta rodada.</Text>
        ) : (
          team.lineup.map((p) => <TeamRoundRow key={`${p.playerId}-${p.role}`} p={p} names={names} />)
        )}
      </View>
      {team.bench.length > 0 ? (
        <>
          <Text style={styles.overline}>Banco</Text>
          <View style={styles.card}>
            {team.bench.map((p) => (
              <TeamRoundRow key={`b-${p.playerId}`} p={p} names={names} />
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  name: { ...typography.bodyStrong, color: colors.text },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { ...typography.caption, color: colors.textMuted, paddingVertical: 1 },
  scouts: { fontFamily: fonts.bodyBold, fontSize: 12, lineHeight: 16, color: colors.brand, fontVariant: ['tabular-nums'] },
  points: { fontFamily: fonts.bodyBlack, fontSize: 16, color: colors.text, fontVariant: ['tabular-nums'], minWidth: 52, textAlign: 'right' },
  pointsDim: { color: colors.textMuted },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.live },
  overline: { ...typography.overline, color: colors.textMuted },
  legend: { flexDirection: 'row', alignItems: 'center' },
  legendText: { ...typography.caption, color: colors.textMuted },
});
