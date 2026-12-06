import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { VisitSummary } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import { shortDate } from '../patient/summary-view';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import type { DraftStore } from './draft-store';
import { loadMedicines } from './rx/RxSection';
import {
  applyTemplate,
  copyFromVisit,
  patchSummary,
  templatesFor,
  type ConsultTemplate,
  type NotePatch,
  type NoteNow,
} from './templates';

const newId = () => Crypto.randomUUID();

/** Hands a patch to the draft store: every value becomes an ordinary typed edit (autosaved). */
function apply(d: DraftStore, p: NotePatch): void {
  for (const [k, v] of Object.entries(p.fields)) d.setField(k, v);
  if (p.diagnoses) d.setDiagnoses(p.diagnoses);
  if (p.investigations) d.setInvestigations(p.investigations);
  if (p.rxLines) d.setRxLines(p.rxLines);
  if (p.followUp) d.setFollowUp(p.followUp);
}

const nowOf = (d: DraftStore): NoteNow => ({
  value: (k) => d.value(k),
  diagnoses: d.state.diagnoses,
  investigations: d.state.investigations,
  rxLines: d.state.rxLines,
  followUp: d.state.followUp,
});

/**
 * DIG-54: "Start from" a template or the doctor's own last visit for this patient. Only empty
 * fields are filled; nothing typed is overwritten; everything stays editable (source Typed).
 */
export default function StartFrom({
  d,
  username,
  lastVisit,
}: {
  d: DraftStore;
  username: string;
  /** This doctor's last signed visit for the patient, if any. */
  lastVisit: VisitSummary | null;
}) {
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const templates = templatesFor(username);

  async function useTemplate(t: ConsultTemplate) {
    setPicking(false);
    setBusy(true);
    try {
      const catalogue = await loadMedicines().catch(() => []);
      const p = applyTemplate(nowOf(d), t, catalogue, new Date(), newId);
      const before = nowOf(d);
      apply(d, p);
      Alert.alert(t.name, patchSummary(p, before));
    } finally {
      setBusy(false);
    }
  }

  async function copyLast() {
    if (!lastVisit) return;
    setBusy(true);
    try {
      const v = await api.visit(lastVisit.id);
      const before = nowOf(d);
      const p = copyFromVisit(before, v, new Date(), newId);
      apply(d, p);
      Alert.alert(`Copied from ${shortDate(lastVisit.visitDate, true)}`, patchSummary(p, before));
    } catch {
      Alert.alert('Not copied', 'Could not open the last visit. Try again when you are online.');
    } finally {
      setBusy(false);
    }
  }

  if (!templates.length && !lastVisit) return null;
  return (
    <View style={styles.bar}>
      <Text style={styles.label}>Start from</Text>
      {busy ? <ActivityIndicator color={colors.primary} /> : null}
      {templates.length ? (
        <Pressable
          style={styles.button}
          onPress={() => setPicking(true)}
          disabled={busy}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText} numberOfLines={1}>
            Template ▾
          </Text>
        </Pressable>
      ) : null}
      {lastVisit ? (
        <Pressable
          style={styles.button}
          onPress={() => void copyLast()}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Copy history, medicines and diagnoses from your visit of ${shortDate(lastVisit.visitDate, true)}`}
        >
          <Text style={styles.buttonText} numberOfLines={1}>
            Last visit · {shortDate(lastVisit.visitDate)}
          </Text>
        </Pressable>
      ) : null}
      <Modal visible={picking} transparent animationType="slide" onRequestClose={() => setPicking(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title} accessibilityRole="header">
              Templates
            </Text>
            <Text style={styles.note}>
              Fills only what is empty. Check and edit everything before signing.
            </Text>
            <ScrollView style={{ maxHeight: 420 }}>
              {templates.map((t) => (
                <Pressable
                  key={t.id}
                  style={styles.item}
                  onPress={() => void useTemplate(t)}
                  accessibilityRole="button"
                >
                  <Text style={styles.itemTitle}>{t.name}</Text>
                  <Text style={styles.note}>{t.description}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable style={styles.cancel} onPress={() => setPicking(false)} accessibilityRole="button">
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // One line on a phone: label and both buttons, the buttons sharing what is left.
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { ...type.label, color: colors.onSurfaceVariant },
  button: {
    flexShrink: 1,
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    paddingHorizontal: 12,
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  buttonText: { ...type.label, color: colors.primary },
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
  item: {
    minHeight: MIN_TAP,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.outlineVariant,
    gap: 2,
  },
  itemTitle: { ...type.bodyStrong, color: colors.onSurface },
  cancel: { minHeight: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  cancelText: { ...type.labelLarge, color: colors.primary },
});
