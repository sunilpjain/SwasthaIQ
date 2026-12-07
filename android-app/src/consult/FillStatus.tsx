import type { StructureStatus } from '@swasthyaiq/shared';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

/** How often, and for how long, to check whether a dictation or scan has been structured. */
export const STRUCTURE_POLL_MS = 2500;
export const STRUCTURE_WAIT_MS = 90_000;

/** What the note is being filled from: the words differ, the behaviour is the same. */
export type FillSource = 'dictation' | 'scan';

const WORDS: Record<FillSource, { filling: string; review: string; hint: string; failed: string }> = {
  dictation: {
    filling: 'Filling the note from this dictation…',
    review: 'Review dictated values',
    hint: 'Opens the dictated values to accept, edit or reject',
    failed: 'The note could not be filled automatically. Add the words yourself.',
  },
  scan: {
    filling: 'Filling the note from these pages…',
    review: 'Review scanned values',
    hint: 'Opens the scanned values to accept, edit or reject, with the page',
    failed: 'The note could not be filled automatically. Type what you need from the lines read.',
  },
};

/**
 * DIG-59 / DIG-64: under a dictation or a scan, the same three states: filling the note (spinner),
 * done ("Review … values", which opens the proposals screen) and failed (a note). Nothing while
 * not structured, or once the wait gave up.
 */
export default function FillStatus({
  source,
  status,
  gaveUp = false,
  onReview,
}: {
  source: FillSource;
  status: StructureStatus | null | undefined;
  /** Structuring is taking too long: stop showing the spinner. */
  gaveUp?: boolean;
  /** Only in a draft consult; elsewhere there is nothing to review. */
  onReview?: () => void;
}) {
  const w = WORDS[source];
  if (status === 'pending' && !gaveUp) {
    return (
      <View style={styles.filling} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.note}>{w.filling}</Text>
      </View>
    );
  }
  if (status === 'done' && onReview) {
    return (
      <Pressable style={styles.btn} onPress={onReview} accessibilityRole="button" accessibilityHint={w.hint}>
        <Text style={styles.btnText}>{w.review}</Text>
      </Pressable>
    );
  }
  if (status === 'failed') return <Text style={styles.note}>{w.failed}</Text>;
  return null;
}

/** True while something is still being structured and the wait has not given up. */
export const isFilling = (status: StructureStatus | null | undefined, gaveUp: boolean) =>
  status === 'pending' && !gaveUp;

const styles = StyleSheet.create({
  filling: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  note: { ...type.label, color: colors.onSurfaceVariant },
  btn: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.primary,
  },
  btnText: { ...type.labelLarge, color: colors.onPrimary },
});
