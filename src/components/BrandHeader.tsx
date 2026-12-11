import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { colors, fonts, spacing, typography } from '@/theme/theme';

import { Icon } from './Icon';

export type HeaderStat = { label: string; value: string };

// Cabeçalho verde-gramado com as linhas do campo ao fundo (Direção A · Arquibancada).
export function BrandHeader({
  title,
  subtitle,
  right,
  stats,
  back = false,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  stats?: HeaderStat[];
  back?: boolean;
  children?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + spacing.lg }]}>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 390 160" preserveAspectRatio="none" pointerEvents="none">
        <Circle cx={330} cy={80} r={60} stroke="#FFFFFF" strokeOpacity={0.08} strokeWidth={2} fill="none" />
        <Path d="M330 0 V160" stroke="#FFFFFF" strokeOpacity={0.08} strokeWidth={2} />
        <Path d="M0 140 C 120 100, 260 100, 390 130" stroke={colors.accent} strokeOpacity={0.35} strokeWidth={2} fill="none" />
      </Svg>
      {back ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          hitSlop={12}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={styles.back}
        >
          <Icon name="back" size={18} color={colors.textOnBrand} />
          <Text style={styles.backText}>Voltar</Text>
        </Pressable>
      ) : null}
      <View style={styles.row}>
        <View style={styles.titleWrap}>
          <Text style={styles.title} accessibilityRole="header" numberOfLines={2}>
            {title}
          </Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
      {stats?.length ? (
        <View style={styles.stats}>
          {stats.map((s) => (
            <View key={s.label} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
              <Text style={styles.statLabel}>{s.label}</Text>
              <Text style={styles.statValue}>{s.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
    overflow: 'hidden',
  },
  back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm, minHeight: 32 },
  backText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.textOnBrand, opacity: 0.9 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  titleWrap: { flex: 1 },
  title: { ...typography.displayL, color: colors.textOnBrand },
  subtitle: { ...typography.caption, fontSize: 13, color: colors.textOnBrand, opacity: 0.9, marginTop: 2 },
  stats: { flexDirection: 'row', gap: spacing.xxl, marginTop: spacing.md },
  statLabel: { ...typography.overline, fontFamily: fonts.bodyMedium, color: colors.textOnBrand, opacity: 0.85 },
  statValue: { ...typography.numberL, color: colors.textOnBrand },
});
