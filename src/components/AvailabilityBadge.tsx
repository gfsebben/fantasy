import { StyleSheet, Text, View } from 'react-native';

import { availabilityBadge, type Availability, type AvailabilitySource, type AvailabilityTone } from '@/domain/availability';
import { colors, fonts, radii } from '@/theme/theme';

const TONES: Record<AvailabilityTone, { bg: string; fg: string }> = {
  ok: { bg: colors.brandSoft, fg: colors.priceUp },
  neutral: { bg: colors.border, fg: colors.textMuted },
  caution: { bg: colors.surfaceHighlight, fg: colors.text },
  danger: { bg: colors.danger, fg: colors.textOnBrand },
  warning: { bg: colors.accent, fg: colors.textOnAccent },
};

/** Selo de status do jogador (Provável, Reserva, Dúvida, Machucado, Suspenso). Nada quando não há informação. */
export function AvailabilityBadge({
  status,
  source,
  reason,
}: {
  status: Availability | null | undefined;
  source?: AvailabilitySource | null;
  reason?: string | null;
}) {
  const badge = availabilityBadge(status, source, reason);
  if (!badge) return null;
  const tone = TONES[badge.tone];
  return (
    <View accessible accessibilityLabel={badge.description} style={[styles.badge, { backgroundColor: tone.bg }]}>
      <Text style={[styles.text, { color: tone.fg }]}>{badge.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { borderRadius: radii.pill, paddingHorizontal: 7, paddingVertical: 1, alignSelf: 'center' },
  text: { fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 0.2 },
});
