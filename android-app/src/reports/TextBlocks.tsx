import { StyleSheet, Text, View } from 'react-native';
import type { LabTextBlock } from '@swasthyaiq/shared';
import { colors, radius, spacing, type } from '../theme/tokens';

/**
 * Parts of a lab report kept as text, as printed (2 Dec feedback): e.g. a culture's antibiotic
 * sensitivity table, one line per antibiotic. Read-only; never turned into lab values.
 */
export default function TextBlocks({ blocks }: { blocks: LabTextBlock[] }) {
  if (!blocks.length) return null;
  return (
    <>
      {blocks.map((b, i) => (
        <View key={`${b.title}-${i}`} style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            {b.title}
          </Text>
          <Text style={styles.note}>As printed on the report</Text>
          <Text style={styles.text} selectable>
            {b.text}
          </Text>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    padding: spacing.md,
    gap: spacing.xs,
  },
  title: { ...type.bodyStrong, color: colors.onSurface },
  note: { ...type.label, color: colors.onSurfaceVariant },
  text: { ...type.body, color: colors.onSurface, fontFamily: 'monospace' },
});
