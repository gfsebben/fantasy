import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, radii, spacing, typography } from '@/theme/theme';

// Tela provisória: confirma que roteamento, fontes e tokens estão funcionando.
export default function HomeScreen() {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.hero}>
        <Text style={styles.overline}>Brasileirão 2027</Text>
        <Text style={styles.title}>Golaço FG</Text>
        <Text style={styles.subtitle}>O fantasy game do Brasileirão. Em breve.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  hero: {
    margin: spacing.lg,
    padding: spacing.xxl,
    borderRadius: radii.xl,
    backgroundColor: colors.brand,
    gap: spacing.sm,
  },
  overline: {
    ...typography.overline,
    color: colors.accent,
  },
  title: {
    ...typography.displayXL,
    color: colors.textOnBrand,
  },
  subtitle: {
    ...typography.body,
    color: colors.textOnBrand,
  },
});
