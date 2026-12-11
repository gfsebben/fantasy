import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { colors, fonts } from '@/theme/theme';

// Logo: "Golaço" + selo "FG" amarelo inclinado + trajetória da bola sob o nome.
export function Logo({ size = 44, onBrand = true }: { size?: number; onBrand?: boolean }) {
  const ink = onBrand ? colors.textOnBrand : colors.brand;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Golaço FG" style={styles.wrap}>
      <View style={styles.row}>
        <Text style={[styles.word, { fontSize: size, lineHeight: size * 1.1, color: ink }]}>Golaço</Text>
        <View style={[styles.seal, { transform: [{ rotate: '-8deg' }] }]}>
          <Text style={[styles.sealText, { fontSize: size * 0.36 }]}>FG</Text>
        </View>
      </View>
      <Svg width={size * 4} height={size * 0.35} viewBox="0 0 200 18">
        <Path d="M4 14 C 60 2, 130 2, 186 10" stroke={colors.accent} strokeWidth={3} fill="none" strokeLinecap="round" />
        <Circle cx={190} cy={11} r={5} fill="#FFFFFF" stroke={colors.brandDark} strokeWidth={1.5} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  word: { fontFamily: fonts.display, letterSpacing: -1 },
  seal: { backgroundColor: colors.accent, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, marginTop: 4 },
  sealText: { fontFamily: fonts.bodyBlack, color: colors.text },
});
