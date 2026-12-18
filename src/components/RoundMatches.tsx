import { StyleSheet, Text, View } from 'react-native';

import { ClubLogo } from '@/components/ClubBadge';
import type { RoundMatch } from '@/domain/fixtures';
import { formatDateTimeBR } from '@/domain/format';
import { colors, fonts, spacing, typography } from '@/theme/theme';

/** Lista dos jogos da rodada: "PAL  x  FLA   sáb, 12/12 às 19h00". */
export function RoundMatches({ matches }: { matches: readonly RoundMatch[] }) {
  if (matches.length === 0) return <Text style={styles.muted}>Os jogos da rodada ainda não foram publicados.</Text>;
  return (
    <View>
      {matches.map((m) => {
        const played = m.status === 'live' || m.status === 'finished';
        return (
          <View key={m.id} style={styles.row}>
            <Text style={[styles.club, styles.home]}>{m.home?.code ?? '—'}</Text>
            <ClubLogo url={m.home?.logo_url} />
            <Text style={styles.score}>{played ? `${m.home_score ?? 0} x ${m.away_score ?? 0}` : 'x'}</Text>
            <ClubLogo url={m.away?.logo_url} />
            <Text style={styles.club}>{m.away?.code ?? '—'}</Text>
            <Text style={[styles.when, m.status === 'live' && { color: colors.live }]} numberOfLines={1}>
              {m.status === 'live'
                ? '● ao vivo'
                : m.status === 'finished'
                  ? 'encerrado'
                  : m.status === 'postponed'
                    ? 'adiado'
                    : m.status === 'cancelled'
                      ? 'cancelado'
                      : m.kickoff_at
                        ? formatDateTimeBR(m.kickoff_at)
                        : 'a definir'}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  muted: { ...typography.caption, color: colors.textMuted },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.sm,
  },
  club: { ...typography.bodyStrong, fontFamily: fonts.bodyBold, color: colors.text, width: 40 },
  home: { textAlign: 'right' },
  score: { ...typography.bodyStrong, color: colors.textMuted, minWidth: 36, textAlign: 'center' },
  when: { ...typography.caption, color: colors.textMuted, flex: 1, textAlign: 'right' },
});
