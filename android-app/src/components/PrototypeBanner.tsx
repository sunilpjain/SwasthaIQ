import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import { PROTOTYPE_BANNER } from '@swasthyaiq/shared';
import { env } from '../config/env';
import FeedbackSheet from '../feedback/FeedbackSheet';
import { colors, spacing, type } from '../theme/tokens';

/**
 * Shown on every screen (spec: "Clearly a prototype"). Also says which backend the build uses and,
 * once signed in, holds the Feedback button (DIG-78).
 */
export default function PrototypeBanner({ feedback = false }: { feedback?: boolean }) {
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.text}>
        {PROTOTYPE_BANNER}
        {env.appEnv === 'dev' ? '  ·  DEV' : ''}
      </Text>
      {feedback ? <FeedbackButton /> : null}
    </View>
  );
}

function FeedbackButton() {
  const [open, setOpen] = useState(false);
  const screen = usePathname() || '/';
  return (
    <>
      <Pressable
        style={styles.feedback}
        onPress={() => setOpen(true)}
        hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel="Send feedback about this screen"
      >
        <Text style={styles.feedbackText}>Feedback</Text>
      </Pressable>
      {open ? <FeedbackSheet screen={screen} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.banner,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { ...type.caption, color: colors.onBanner, textAlign: 'center', flexShrink: 1 },
  feedback: {
    position: 'absolute',
    right: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing['2xs'],
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.onBanner,
  },
  feedbackText: { ...type.caption, color: colors.onBanner },
});
