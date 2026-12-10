import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PickListId, PickOption } from '@swasthyaiq/shared';
import Chip, { Chips, chipStyles } from '../consult/Chip';
import { colors, spacing, type } from '../theme/tokens';
import PickListEditor from './PickListEditor';
import { addToMyList, phraseStats, usePickList, useSuggestions } from './pick-lists';
import { SUGGEST_MAX } from './phrase-stats';

/**
 * DIG-107: a row of tap-to-add chips from one of the doctor's own lists, with an Edit link.
 * `selected` and `onPick` decide what a tap does; the row only knows the options.
 */
export default function PickChips({
  list,
  defaults,
  label,
  readOnly,
  selected,
  onPick,
  hideWhenReadOnly = false,
}: {
  list: PickListId;
  defaults: readonly PickOption[];
  label: string;
  readOnly: boolean;
  selected: (o: PickOption) => boolean;
  onPick: (o: PickOption) => void;
  hideWhenReadOnly?: boolean;
}) {
  const options = usePickList(list, defaults);
  const suggestions = useSuggestions(list, options).slice(0, SUGGEST_MAX);
  const [editing, setEditing] = useState(false);
  if (readOnly && hideWhenReadOnly) return null;
  return (
    <View style={{ gap: 4 }}>
      <ChipsHeader label={label} onEdit={readOnly ? null : () => setEditing(true)} />
      <Chips>
        {options.map((o) => (
          <Chip
            key={o.label}
            label={o.label}
            selected={selected(o)}
            disabled={readOnly}
            onPress={() => onPick(o)}
          />
        ))}
      </Chips>
      {!readOnly && suggestions.length ? (
        <View style={styles.suggest}>
          <Text style={styles.suggestLabel}>Add to my list?</Text>
          {suggestions.map((p) => (
            <View key={p} style={styles.suggestion}>
              <Pressable
                style={styles.suggestChip}
                onPress={() => void addToMyList(list, defaults, options, p)}
                hitSlop={{ top: 8, bottom: 8 }}
                accessibilityRole="button"
                accessibilityLabel={`Add ${p} to my list`}
              >
                <Text style={styles.suggestText}>+ {p}</Text>
              </Pressable>
              <Pressable
                onPress={() => phraseStats.dismiss(list, p)}
                hitSlop={{ top: 14, bottom: 14, left: 6, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={`Not now: ${p}`}
              >
                <Text style={styles.notNow}>Not now</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {editing ? (
        <PickListEditor list={list} defaults={defaults} current={options} onClose={() => setEditing(false)} />
      ) : null}
    </View>
  );
}

function ChipsHeader({ label, onEdit }: { label: string; onEdit: (() => void) | null }): ReactNode {
  return (
    <View style={styles.header}>
      <Text style={chipStyles.chipLabel}>{label}</Text>
      {onEdit ? (
        <Pressable
          onPress={onEdit}
          hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel={`Edit the ${label} options`}
        >
          <Text style={styles.edit}>Edit</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  edit: { ...type.label, color: colors.primary },
  suggest: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  suggestLabel: { ...type.label, color: colors.onSurfaceVariant },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  suggestChip: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  suggestText: { ...type.label, color: colors.primary },
  notNow: { ...type.caption, color: colors.onSurfaceVariant, textDecorationLine: 'underline' },
});
