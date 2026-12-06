import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

/** Tap chip used across the consult form (exam phrases, tests, follow-up, eye options). */
export default function Chip(p: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={p.onPress}
      disabled={p.disabled}
      style={[chipStyles.chip, p.selected && chipStyles.chipSelected]}
      // A leaner box, but the tap area stays 48 dp tall.
      hitSlop={CHIP_SLOP}
      accessibilityRole="button"
      accessibilityState={{ selected: p.selected, disabled: !!p.disabled }}
    >
      <Text style={[chipStyles.chipText, p.selected && { color: colors.onPrimaryContainer }]}>
        {p.selected ? '✓ ' : ''}
        {p.label}
      </Text>
    </Pressable>
  );
}

const CHIP_HEIGHT = 36;
const CHIP_SLOP = { top: (MIN_TAP - CHIP_HEIGHT) / 2, bottom: (MIN_TAP - CHIP_HEIGHT) / 2 };

export function Chips({ children }: { children: ReactNode }) {
  return <View style={chipStyles.chips}>{children}</View>;
}

export const chipStyles = StyleSheet.create({
  chipLabel: { ...type.label, color: colors.onSurfaceVariant },
  // Rows 8 dp apart; the 6 dp slop above and below each chip overlaps, so taps stay unambiguous.
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6, rowGap: spacing.sm },
  chip: {
    minHeight: CHIP_HEIGHT,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.outline,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.primaryContainer, borderColor: colors.primary },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.onSurface },
});
