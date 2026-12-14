import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  BODY_SIDE_LABEL,
  BODY_SIDES,
  EYE_SIDES,
  SIDE_TAGS,
  taggedLines,
  type SideStyle,
} from '@swasthyaiq/shared';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import Chip, { Chips, chipStyles } from './Chip';

/** A row of joined buttons; one choice. */
export function Toggle<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (v: T) => void;
  disabled: boolean;
}) {
  return (
    <View style={styles.toggle}>
      {options.map(([v, label]) => (
        <Pressable
          key={v}
          onPress={() => onChange(v)}
          disabled={disabled}
          style={[styles.toggleItem, value === v && styles.toggleOn]}
          accessibilityRole="button"
          accessibilityState={{ selected: value === v, disabled }}
        >
          <Text style={[styles.toggleText, value === v && { color: colors.onPrimaryContainer }]}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const SIDE_OPTIONS: Record<SideStyle, readonly (readonly [string, string])[]> = {
  eye: EYE_SIDES.map((e) => [e, e] as const),
  body: BODY_SIDES.map((s) => [s, BODY_SIDE_LABEL[s]] as const),
};

/**
 * DIG-124: the one side control. Eye shows OD / OS / OU, orthopaedics and pain show
 * Left / Right / Both (`SPECIALTY[…].sides`). Tapping the chosen side again clears it.
 */
export function SideToggle({
  sideStyle,
  value,
  onChange,
  disabled,
}: {
  sideStyle: SideStyle;
  value: string | null;
  onChange: (v: string | null) => void;
  disabled: boolean;
}) {
  return (
    <Toggle
      options={SIDE_OPTIONS[sideStyle]}
      value={value}
      disabled={disabled}
      onChange={(v) => onChange(v === value ? null : v)}
    />
  );
}

/**
 * Side chips above a text box (DIG-101 for eye complaints; DIG-124 for procedures): each tap
 * starts a line tagged with the side ("OD: ", "Right: ") or goes to the one already there.
 */
export function SideTagChips({
  sideStyle,
  label,
  text,
  onTag,
  readOnly,
}: {
  sideStyle: SideStyle;
  label: string;
  /** The box's text, so a side that already has a line shows as selected. */
  text: string;
  onTag: (tag: string) => void;
  readOnly: boolean;
}) {
  const tags = SIDE_TAGS[sideStyle];
  const tagged = taggedLines(text, tags);
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={chipStyles.chipLabel}>{label}</Text>
      <Chips>
        {tags.map((t) => (
          <Chip key={t} label={t} selected={tagged.has(t)} disabled={readOnly} onPress={() => onTag(t)} />
        ))}
      </Chips>
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  toggleItem: { minHeight: MIN_TAP, paddingHorizontal: spacing.sm + 2, justifyContent: 'center' },
  toggleOn: { backgroundColor: colors.primaryContainer },
  toggleText: { ...type.label, color: colors.onSurface },
});
