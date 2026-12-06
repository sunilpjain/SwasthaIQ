import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { cardLabel, useAccordion } from '../ui/accordion';

/**
 * White card with a title and an optional text action on the right ("Edit", "Timeline"). Inside
 * an <Accordion>, a card with an `id` folds (DIG-103): closed, it shows its one-line summary and a
 * ✓ (filled) or a warning dot (needs attention).
 */
export default function Card({
  title,
  action,
  onAction,
  id,
  children,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  /** Accordion id; without one the card is always open. */
  id?: string;
  children: ReactNode;
}) {
  const accordion = useAccordion();
  const foldable = !!(accordion && id);
  const open = !foldable || accordion!.isOpen(id!);
  const info = foldable ? accordion!.info(id!) : undefined;
  const filled = !!info?.summary && info.filled !== false;

  const actionButton =
    action && onAction && open ? (
      <Pressable
        onPress={onAction}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel={`${action}: ${title}`}
      >
        <Text style={styles.actionText}>{action}</Text>
      </Pressable>
    ) : null;

  return (
    <View style={[styles.card, !open && styles.closed]}>
      {foldable ? (
        <View style={styles.titleRow}>
          <Pressable
            style={styles.toggle}
            onPress={() => accordion!.toggle(id!)}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={cardLabel(title, info, open)}
          >
            <Text style={styles.chevron}>{open ? '▾' : '▸'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.title} accessibilityRole="header">
                {title}
                {info?.attention ? (
                  <Text style={styles.warn}> ●</Text>
                ) : filled ? (
                  <Text style={styles.done}> ✓</Text>
                ) : null}
              </Text>
              {!open ? (
                <Text style={styles.summary} numberOfLines={2}>
                  {info?.summary ?? 'Not filled'}
                </Text>
              ) : null}
            </View>
          </Pressable>
          {actionButton}
        </View>
      ) : (
        <View style={styles.titleRow}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {actionButton}
        </View>
      )}
      {open ? children : null}
    </View>
  );
}

export const cardStyles = StyleSheet.create({
  empty: { ...type.body, color: colors.onSurfaceVariant },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.xs },
  lineText: { ...type.body, color: colors.onSurface, flex: 1 },
  lineSide: { ...type.label, color: colors.onSurfaceVariant, paddingTop: 2 },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    padding: spacing.md,
    gap: spacing.sm,
  },
  closed: { paddingVertical: spacing.sm },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: MIN_TAP,
  },
  toggle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: MIN_TAP },
  chevron: { fontSize: 18, color: colors.onSurfaceVariant, width: 18 },
  title: { ...type.sectionTitle, color: colors.onSurface },
  summary: { ...type.label, color: colors.onSurfaceVariant },
  done: { ...type.sectionTitle, color: colors.success },
  warn: { ...type.sectionTitle, color: colors.warning },
  action: { minHeight: MIN_TAP, minWidth: MIN_TAP, alignItems: 'flex-end', justifyContent: 'center' },
  actionText: { ...type.labelLarge, color: colors.primary },
});
