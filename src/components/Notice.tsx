import { StyleSheet, Text, View } from 'react-native';

import { colors, radii, spacing, typography } from '@/theme/theme';

// Aviso em linha: erro, informação ou destaque (ouro).
export function Notice({ text, tone = 'info' }: { text: string; tone?: 'info' | 'error' | 'highlight' }) {
  const palette =
    tone === 'error'
      ? { bg: '#FBE9E7', fg: colors.danger, border: '#F2C4BF' }
      : tone === 'highlight'
        ? { bg: colors.surfaceHighlight, fg: colors.text, border: '#F1DE96' }
        : { bg: colors.brandSoft, fg: colors.brandDark, border: '#C9DDD0' };
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.box, { backgroundColor: palette.bg, borderColor: palette.border }]}
    >
      <Text style={[styles.text, { color: palette.fg }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radii.md, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2 },
  text: { ...typography.body, fontSize: 14, lineHeight: 20 },
});
