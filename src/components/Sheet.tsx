import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

export type SheetAction = { label: string; onPress: () => void; tone?: 'default' | 'danger' | 'accent'; selected?: boolean };

/** Folha de ações que sobe da base da tela. */
export function Sheet({
  visible,
  title,
  subtitle,
  actions,
  onClose,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  actions: SheetAction[];
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Fechar" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
        <View style={styles.handle} />
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        {actions.map((a) => (
          <Pressable
            key={a.label}
            accessibilityRole="button"
            accessibilityState={a.selected !== undefined ? { selected: a.selected } : undefined}
            onPress={() => {
              onClose();
              a.onPress();
            }}
            style={({ pressed }) => [styles.action, pressed && { backgroundColor: colors.background }]}
          >
            <Text
              style={[
                styles.actionText,
                a.tone === 'danger' && { color: colors.danger },
                a.selected && { color: colors.brand },
              ]}
            >
              {a.selected ? '✓ ' : ''}
              {a.label}
            </Text>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.action}>
          <Text style={[styles.actionText, { color: colors.textMuted }]}>Cancelar</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(16,32,26,0.45)' },
  sheet: {
    // Na web, no computador, acompanha a largura do app (520, ver src/app/_layout.tsx).
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.md },
  title: { ...typography.titleS, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textMuted, marginTop: 2, marginBottom: spacing.sm },
  action: { minHeight: 48, justifyContent: 'center', borderTopWidth: 1, borderTopColor: colors.border },
  actionText: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.text },
});
