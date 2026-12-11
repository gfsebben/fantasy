import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radii, spacing, typography } from '@/theme/theme';

export type Feedback = { text: string; tone?: 'error' | 'ok'; action?: { label: string; onPress: () => void } };

/** Barra de aviso que aparece por cima da lista (erro ao escalar, confirmação etc.). */
export function FeedbackBar({ feedback, onClose }: { feedback: Feedback | null; onClose: () => void }) {
  if (!feedback) return null;
  const error = feedback.tone === 'error';
  return (
    <View
      accessibilityRole={error ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.bar, { backgroundColor: error ? colors.text : colors.brandDark }]}
    >
      <Text style={styles.text}>{feedback.text}</Text>
      {feedback.action ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            feedback.action?.onPress();
            onClose();
          }}
          hitSlop={8}
        >
          <Text style={styles.action}>{feedback.action.label}</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Fechar aviso" onPress={onClose} hitSlop={10}>
        <Text style={styles.close}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  text: { ...typography.body, fontSize: 14, lineHeight: 19, color: colors.textOnBrand, flex: 1 },
  action: { fontFamily: fonts.bodyBlack, fontSize: 14, color: colors.accent },
  close: { color: colors.textOnBrand, fontSize: 16, opacity: 0.8 },
});
