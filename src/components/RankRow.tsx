import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatPoints } from '@/domain/format';
import { colors, fonts, spacing, typography } from '@/theme/theme';

const MEDALS: Record<number, string> = { 1: colors.medalGold, 2: colors.medalSilver, 3: colors.medalBronze };

/** Linha de ranking (liga ou geral): medalha no pódio, destaque no próprio time. */
export function RankRow({
  row,
  me,
  points,
  sub,
  onPress,
}: {
  row: { rank: number; team_name: string; display_name?: string | null };
  me: boolean;
  points: number | null;
  sub: string;
  onPress?: () => void;
}) {
  const medal = MEDALS[row.rank];
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityLabel={`${row.rank}º lugar, ${row.team_name}${me ? ', seu time' : ''}, ${points === null ? 'sem pontos' : `${formatPoints(points)} pontos`}`}
      style={[styles.row, me && { backgroundColor: colors.surfaceHighlight }]}
    >
      {medal ? (
        <View style={[styles.medal, { backgroundColor: medal }]}>
          <Text style={styles.medalText}>{row.rank}</Text>
        </View>
      ) : (
        <Text style={styles.pos}>{row.rank}</Text>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.team} numberOfLines={1}>
          {row.team_name}
        </Text>
        <Text style={styles.owner} numberOfLines={1}>
          {me ? 'Você' : row.display_name || ' '}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.points}>{points === null ? '—' : formatPoints(points)}</Text>
        <Text style={styles.owner}>{sub}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
    minHeight: 60,
  },
  medal: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  medalText: { fontFamily: fonts.bodyBlack, fontSize: 14, color: colors.text },
  pos: { width: 30, textAlign: 'center', fontFamily: fonts.bodyBlack, fontSize: 14, color: colors.textMuted },
  team: { ...typography.bodyStrong, color: colors.text },
  owner: { ...typography.caption, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  points: { fontFamily: fonts.bodyBlack, fontSize: 16, color: colors.text, fontVariant: ['tabular-nums'] },
});
