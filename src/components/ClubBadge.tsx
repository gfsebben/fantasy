import { StyleSheet, Text, View } from 'react-native';

import { clubColors, colors, fonts, sizes } from '@/theme/theme';

// Distintivo de sigla + cor do clube. Nada de escudo oficial (CLAUDE.md, seção 1).
export function ClubBadge({
  code,
  primary,
  secondary,
  size = sizes.clubBadge,
}: {
  code: string | null | undefined;
  primary?: string | null;
  secondary?: string | null;
  size?: number;
}) {
  const known = code ? clubColors[code] : undefined;
  const bg = known?.bg ?? primary ?? colors.brand;
  const fg = known?.fg ?? secondary ?? colors.textOnBrand;
  const light = bg.toUpperCase() === '#FFFFFF';
  return (
    <View
      accessibilityLabel={code ? `Clube ${code}` : 'Sem clube'}
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: bg,
          borderWidth: light || known?.border ? 1 : 0,
          borderColor: known?.border ?? colors.borderStrong,
        },
      ]}
    >
      <Text style={[styles.text, { color: fg, fontSize: Math.round(size * 0.29) }]} numberOfLines={1}>
        {code ?? '—'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center' },
  text: { fontFamily: fonts.bodyBlack, letterSpacing: 0.4 },
});
