import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  customFromList,
  PICK_LIST_LABEL,
  PICK_OPTION_MAX,
  PICK_OWN_MAX,
  pickOptionProblem,
  type PickListId,
  type PickOption,
} from '@swasthyaiq/shared';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { moveOption } from './edit-list';
import { phraseStats, pickListStore, useSuggestions } from './pick-lists';

/**
 * DIG-107: the doctor edits one tap-to-add list: remove, add, move up / down, restore the
 * built-ins. Saved on the phone at once and on the server when there is a connection.
 */
export default function PickListEditor({
  list,
  defaults,
  current,
  onClose,
}: {
  list: PickListId;
  defaults: readonly PickOption[];
  current: PickOption[];
  onClose: () => void;
}) {
  const [items, setItems] = useState<PickOption[]>(current);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const builtIn = new Set(defaults.map((d) => d.label.toLowerCase()));
  const own = items.filter((o) => !builtIn.has(o.label.toLowerCase())).length;
  // Phrases the doctor types often that aren't in the list being edited (DIG-107).
  const often = useSuggestions(list, items);

  function add() {
    const problem =
      pickOptionProblem(
        draft,
        items.map((o) => o.label),
      ) ?? (own >= PICK_OWN_MAX ? `At most ${PICK_OWN_MAX} of your own options` : null);
    if (problem) return setError(problem);
    const t = draft.trim();
    // A built-in brought back keeps its own phrase.
    const back = defaults.find((d) => d.label.toLowerCase() === t.toLowerCase());
    setItems([...items, back ?? { label: t, phrase: t }]);
    setDraft('');
    setError(null);
  }

  async function save() {
    const c = customFromList(list, defaults, items, new Date().toISOString());
    await pickListStore.set(list, { hidden: c.hidden, added: c.added, order: c.order });
    onClose();
  }

  function restore() {
    Alert.alert('Restore the built-in list?', 'Your own options for this list are removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restore',
        style: 'destructive',
        onPress: () => {
          void pickListStore.set(list, { hidden: [], added: [], order: [] }).then(onClose);
        },
      },
    ]);
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Edit: {PICK_LIST_LABEL[list]}</Text>
          <Text style={styles.hint}>
            Only your list changes. Notes already written stay as they are. Please don&apos;t put patient
            names or details in an option.
          </Text>
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {items.length === 0 ? <Text style={styles.hint}>No options. Add one below.</Text> : null}
            {items.map((o, i) => (
              <View key={o.label} style={styles.row}>
                <Text style={styles.label} numberOfLines={2}>
                  {o.label}
                  {builtIn.has(o.label.toLowerCase()) ? '' : '  ·  yours'}
                </Text>
                <IconButton
                  label="↑"
                  a11y={`Move ${o.label} up`}
                  disabled={i === 0}
                  onPress={() => setItems(moveOption(items, i, -1))}
                />
                <IconButton
                  label="↓"
                  a11y={`Move ${o.label} down`}
                  disabled={i === items.length - 1}
                  onPress={() => setItems(moveOption(items, i, 1))}
                />
                <IconButton
                  label="✕"
                  a11y={`Remove ${o.label}`}
                  onPress={() => setItems(items.filter((_, j) => j !== i))}
                />
              </View>
            ))}
          </ScrollView>
          {often.length ? (
            <View style={styles.often}>
              <Text style={styles.oftenTitle}>Phrases you type often</Text>
              {often.map((p) => (
                <View key={p} style={styles.row}>
                  <Text style={styles.label} numberOfLines={2}>
                    {p}
                  </Text>
                  <Pressable
                    style={styles.small}
                    onPress={() => {
                      if (own >= PICK_OWN_MAX) return setError(`At most ${PICK_OWN_MAX} of your own options`);
                      setItems([...items, { label: p, phrase: p }]);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${p}`}
                  >
                    <Text style={styles.buttonText}>Add</Text>
                  </Pressable>
                  <Pressable
                    style={styles.small}
                    onPress={() => phraseStats.dismiss(list, p)}
                    accessibilityRole="button"
                    accessibilityLabel={`Not now: ${p}`}
                  >
                    <Text style={styles.notNowText}>Not now</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.addRow}>
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={(t) => {
                setDraft(t);
                setError(null);
              }}
              placeholder="Add an option"
              maxLength={PICK_OPTION_MAX}
              onSubmitEditing={add}
              returnKeyType="done"
              accessibilityLabel="New option"
            />
            <Pressable style={styles.button} onPress={add} accessibilityRole="button">
              <Text style={styles.buttonText}>Add</Text>
            </Pressable>
          </View>
          {error ? (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <Pressable style={styles.link} onPress={restore} accessibilityRole="button">
              <Text style={styles.linkText}>Restore built-in list</Text>
            </Pressable>
            <View style={styles.end}>
              <Pressable style={styles.button} onPress={onClose} accessibilityRole="button">
                <Text style={styles.buttonText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.button, styles.primary]}
                onPress={() => void save()}
                accessibilityRole="button"
              >
                <Text style={styles.primaryText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function IconButton({
  label,
  a11y,
  disabled,
  onPress,
}: {
  label: string;
  a11y: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.icon, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
    >
      <Text style={styles.iconText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { ...type.sectionTitle, color: colors.onSurface },
  hint: { ...type.label, color: colors.onSurfaceVariant },
  list: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
    minHeight: MIN_TAP,
  },
  label: { ...type.body, color: colors.onSurface, flex: 1 },
  icon: { width: MIN_TAP, height: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 20, color: colors.primary },
  disabled: { opacity: 0.3 },
  addRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  often: { gap: spacing.xs },
  oftenTitle: { ...type.labelLarge, color: colors.onSurface },
  small: { minHeight: MIN_TAP, paddingHorizontal: spacing.sm, justifyContent: 'center' },
  notNowText: { ...type.label, color: colors.onSurfaceVariant },
  input: {
    ...type.body,
    flex: 1,
    minHeight: MIN_TAP,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    color: colors.onSurface,
  },
  error: { ...type.body, color: colors.error },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  end: { flexDirection: 'row', gap: spacing.sm },
  link: { minHeight: MIN_TAP, justifyContent: 'center' },
  linkText: { ...type.labelLarge, color: colors.primary },
  button: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { ...type.labelLarge, color: colors.primary },
  primary: { backgroundColor: colors.primary, borderColor: colors.primary },
  primaryText: { ...type.labelLarge, color: colors.onPrimary },
});
