import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { SummaryDocument } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { sameSections, toggleSection } from './sections';

/**
 * DIG-104: tick the consultation sections to print. Vitals (when recorded), the medication order
 * and the plan are always printed. "Use for this print" changes only this printout; "Save as my
 * default" keeps the choice for every printout.
 */
export default function SectionsSheet({
  visible,
  visitId,
  hidden,
  onClose,
  onApply,
}: {
  visible: boolean;
  visitId: string;
  /** Sections hidden right now. */
  hidden: string[];
  onClose: () => void;
  /** `saved`: the choice is now the default (print with the default); else this print only. */
  onApply: (hidden: string[], saved: boolean) => void;
}) {
  const [doc, setDoc] = useState<SummaryDocument | null>(null);
  const [defaults, setDefaults] = useState<string[]>([]);
  const [choice, setChoice] = useState<string[]>(hidden);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setChoice(hidden);
    setFailed(false);
    Promise.all([api.summary(visitId), api.printSections()])
      .then(([d, p]) => {
        setDoc(d);
        setDefaults(p.hidden);
      })
      .catch(() => setFailed(true));
  }, [visible, visitId, hidden]);

  async function saveDefault() {
    setBusy(true);
    try {
      await api.savePrintSections(choice);
      onApply(choice, true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title} accessibilityRole="header">
            Sections to print
          </Text>
          <Text style={styles.note}>
            Untick what the patient doesn’t need. The consultation record is not changed.
          </Text>
          {!doc ? (
            failed ? (
              <Text style={styles.note}>Could not load the sections. Try again.</Text>
            ) : (
              <ActivityIndicator color={colors.primary} />
            )
          ) : (
            <ScrollView style={{ maxHeight: 380 }}>
              {doc.sections.map((s) => {
                const on = s.required || !choice.includes(s.id);
                return (
                  <Pressable
                    key={s.id}
                    style={styles.row}
                    disabled={s.required}
                    onPress={() => setChoice(toggleSection(choice, s.id))}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: !!s.required }}
                  >
                    <Text style={[styles.box, on && styles.boxOn]}>{on ? '✓' : ''}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowText}>{s.title}</Text>
                      {s.required ? <Text style={styles.rowSub}>Always printed</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          {failed && doc ? <Text style={styles.warn}>Not saved. Try again.</Text> : null}
          <View style={styles.actions}>
            <Pressable style={[styles.outline, { flex: 1 }]} onPress={onClose} accessibilityRole="button">
              <Text style={styles.outlineText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.outline, { flex: 1.3 }, (!doc || busy) && { opacity: 0.5 }]}
              disabled={!doc || busy}
              onPress={() => void saveDefault()}
              accessibilityRole="button"
            >
              <Text style={styles.outlineText}>Save as my default</Text>
            </Pressable>
          </View>
          <Pressable
            style={[styles.primary, !doc && { opacity: 0.5 }]}
            disabled={!doc}
            onPress={() => onApply(choice, sameSections(choice, defaults))}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>Use for this print</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  title: { ...type.titleLarge, color: colors.onSurface },
  note: { ...type.label, color: colors.onSurfaceVariant },
  warn: { ...type.label, color: colors.error },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: MIN_TAP },
  box: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.outline,
    textAlign: 'center',
    color: colors.onPrimary,
    fontSize: 16,
  },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  rowText: { ...type.body, color: colors.onSurface },
  rowSub: { ...type.label, color: colors.onSurfaceVariant },
  actions: { flexDirection: 'row', gap: spacing.sm },
  outline: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  outlineText: { ...type.labelLarge, color: colors.primary },
  primary: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { ...type.labelLarge, color: colors.onPrimary },
});
