import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, radii, sizes, spacing } from '@/theme/theme';

/** Pílula de filtro (selecionável) ou selo informativo (sem onPress). */
export function Chip({
  label,
  selected = false,
  onPress,
  tone = 'default',
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  tone?: 'default' | 'accent';
  accessibilityLabel?: string;
}) {
  const bg = tone === 'accent' ? colors.accent : selected ? colors.brand : colors.surface;
  const fg = tone === 'accent' ? colors.textOnAccent : selected ? colors.textOnBrand : colors.textMuted;
  const border = tone === 'accent' ? colors.accent : selected ? colors.brand : colors.border;
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={onPress ? { selected } : undefined}
      hitSlop={4}
      style={[styles.chip, { backgroundColor: bg, borderColor: border }]}
    >
      <Text style={[styles.text, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: sizes.chipHeight,
    paddingHorizontal: spacing.md + 1,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { fontFamily: fonts.bodyBold, fontSize: 13 },
});
