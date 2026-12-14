import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  doseRows,
  followUpDate,
  IAP_SCHEDULE_SOURCE,
  type DoseRow,
  type ImmunisationRecord,
  type PatientDetail,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import Chip, { Chips } from '../consult/Chip';
import { isoFromTyped, typedDate } from '../consult/recovery-view';
import Card, { cardStyles } from '../patient/Card';
import { doseDetail, sortedRows } from '../patient/immunisation-view';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

type Mode = 'record' | 'edit' | 'correct';

interface Form {
  doseId: string;
  mode: Mode;
  date: string;
  elsewhere: boolean;
  brand: string;
  batch: string;
  reason: string;
  removed: boolean;
}

const typed = (iso: string) => typedDate(`${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(0, 4)}`);

/**
 * DIG-120: the child's IAP schedule. Tap a dose to record it (given here today, or elsewhere with
 * an approximate date), to edit it while its visit is a draft, or to correct it once signed.
 * Opened from the consult, doses given here are tied to that visit.
 */
export default function ImmunisationScreen() {
  const { patientId, visitId } = useLocalSearchParams<{ patientId: string; visitId?: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<PatientDetail | null>(null);
  const [records, setRecords] = useState<ImmunisationRecord[]>([]);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const today = followUpDate(0, new Date());

  const load = useCallback(async () => {
    if (!patientId) return;
    try {
      const [d, r] = await Promise.all([api.patient(patientId), api.immunisations(patientId)]);
      setDetail(d);
      setRecords(r);
    } catch {
      setFailed(true);
    }
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const p = detail?.patient;
  const rows = p?.dateOfBirth
    ? sortedRows(doseRows({ sex: p.sex, dateOfBirth: p.dateOfBirth }, records, today))
    : [];

  function start(r: DoseRow) {
    const rec = r.record;
    if (rec && rec.locked) {
      setForm({ ...blank(r.dose.id, 'correct'), date: typed(rec.givenOn) });
    } else if (rec) {
      setForm({
        ...blank(r.dose.id, 'edit'),
        date: typed(rec.givenOn),
        elsewhere: rec.elsewhere,
        brand: rec.brand ?? '',
        batch: rec.batch ?? '',
      });
    } else {
      setForm(blank(r.dose.id, 'record'));
    }
  }

  const blank = (doseId: string, mode: Mode): Form => ({
    doseId,
    mode,
    date: typed(today),
    elsewhere: false,
    brand: '',
    batch: '',
    reason: '',
    removed: false,
  });

  async function save(r: DoseRow) {
    if (!form || !patientId) return;
    const date = isoFromTyped(form.date);
    if (!form.removed && (!date || date > today)) {
      Alert.alert('Check the date', 'Use DD/MM/YYYY, not in the future.');
      return;
    }
    if (form.mode === 'correct' && !form.reason.trim()) {
      Alert.alert('Reason needed', 'Say why the signed record is being corrected.');
      return;
    }
    setSaving(true);
    try {
      const input = {
        doseId: form.doseId,
        givenOn: date!,
        elsewhere: form.elsewhere,
        brand: form.brand.trim() || null,
        batch: form.batch.trim() || null,
        // Only a dose given here today belongs to the open visit.
        visitId: visitId && !form.elsewhere ? visitId : null,
      };
      if (form.mode === 'record') await api.recordImmunisation(patientId, input);
      else if (form.mode === 'edit') await api.updateImmunisation(patientId, r.record!.id, input);
      else {
        await api.correctImmunisation(patientId, r.record!.id, {
          reason: form.reason.trim(),
          removed: form.removed,
          givenOn: form.removed ? undefined : date!,
          brand: input.brand,
          batch: input.batch,
        });
      }
      setForm(null);
      setRecords(await api.immunisations(patientId));
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      Alert.alert(
        'Not saved',
        code === 'immunisation_locked'
          ? 'This dose is in a signed visit. Correct it instead.'
          : code === 'network'
            ? 'You are offline. Try again when you are online.'
            : 'Something went wrong. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  function remove(r: DoseRow) {
    if (!patientId || !r.record) return;
    const id = r.record.id;
    Alert.alert('Delete this record?', `${r.dose.label} will show as not given.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void api
            .deleteImmunisation(patientId, id)
            .then(async () => {
              setForm(null);
              setRecords(await api.immunisations(patientId));
            })
            .catch(() => Alert.alert('Not deleted', 'Try again when you are online.'));
        },
      },
    ]);
  }

  const field = (label: string, value: string, onChange: (v: string) => void, max: number) => (
    <TextInput
      style={styles.input}
      value={value}
      onChangeText={onChange}
      placeholder={label}
      placeholderTextColor={colors.onSurfaceVariant}
      maxLength={max}
      accessibilityLabel={label}
    />
  );

  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Text style={styles.backText}>←</Text>
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">
          Immunisation
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {failed ? <Text style={cardStyles.empty}>Could not load. Go back and try again.</Text> : null}
        {!detail && !failed ? <ActivityIndicator color={colors.primary} /> : null}
        {p && !p.dateOfBirth ? (
          <Text style={cardStyles.empty}>Add the date of birth to see the IAP schedule.</Text>
        ) : null}
        {rows.length ? <Text style={styles.note}>{IAP_SCHEDULE_SOURCE}</Text> : null}
        {rows.map((r) => {
          const open = form?.doseId === r.dose.id;
          const amber = r.status === 'overdue';
          return (
            <Card
              key={r.dose.id}
              title={r.dose.label}
              action={open ? 'Close' : !r.record ? 'Mark given' : r.record.locked ? 'Correct' : 'Edit'}
              onAction={() => (open ? setForm(null) : start(r))}
            >
              <Text style={[cardStyles.lineText, amber && { color: colors.warning }]}>{doseDetail(r)}</Text>
              {r.dose.optional ? <Text style={styles.note}>{r.dose.optional}</Text> : null}
              {r.dose.note ? <Text style={styles.note}>{r.dose.note}</Text> : null}
              {r.record?.locked ? (
                <Text style={styles.note}>In a signed visit: correct it instead of editing.</Text>
              ) : null}

              {open && form ? (
                <View style={styles.form}>
                  {form.mode === 'correct' ? (
                    <>
                      {field(
                        'Reason for the correction',
                        form.reason,
                        (v) => setForm({ ...form, reason: v }),
                        200,
                      )}
                      <Chips>
                        <Chip
                          label="Wrong details"
                          selected={!form.removed}
                          onPress={() => setForm({ ...form, removed: false })}
                        />
                        <Chip
                          label="Not given"
                          selected={form.removed}
                          onPress={() => setForm({ ...form, removed: true })}
                        />
                      </Chips>
                    </>
                  ) : (
                    <Chips>
                      <Chip
                        label="Given here"
                        selected={!form.elsewhere}
                        onPress={() => setForm({ ...form, elsewhere: false })}
                      />
                      <Chip
                        label="Given elsewhere"
                        selected={form.elsewhere}
                        onPress={() => setForm({ ...form, elsewhere: true })}
                      />
                    </Chips>
                  )}
                  {!form.removed ? (
                    <>
                      <Text style={styles.label}>
                        {form.elsewhere ? 'Date given (approximate is fine)' : 'Date given'} (DD/MM/YYYY)
                      </Text>
                      <TextInput
                        style={styles.input}
                        value={form.date}
                        onChangeText={(v) => setForm({ ...form, date: typedDate(v) })}
                        keyboardType="number-pad"
                        maxLength={10}
                        accessibilityLabel="Date given"
                      />
                      {field('Brand (optional)', form.brand, (v) => setForm({ ...form, brand: v }), 80)}
                      {field('Batch (optional)', form.batch, (v) => setForm({ ...form, batch: v }), 40)}
                    </>
                  ) : null}
                  <Pressable
                    style={[styles.save, saving && { opacity: 0.5 }]}
                    disabled={saving}
                    onPress={() => void save(r)}
                    accessibilityRole="button"
                  >
                    <Text style={styles.saveText}>
                      {form.mode === 'record'
                        ? 'Mark given'
                        : form.mode === 'edit'
                          ? 'Save'
                          : 'Save correction'}
                    </Text>
                  </Pressable>
                  {form.mode === 'edit' ? (
                    <Pressable style={styles.delete} onPress={() => remove(r)} accessibilityRole="button">
                      <Text style={styles.deleteText}>Delete record</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceContainer },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.primary,
  },
  back: { minWidth: MIN_TAP, minHeight: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  backText: { ...type.titleLarge, color: colors.onPrimary },
  title: { ...type.title, color: colors.onPrimary },
  content: { padding: spacing.md, gap: spacing.sm },
  note: { ...type.caption, color: colors.onSurfaceVariant },
  label: { ...type.label, color: colors.onSurfaceVariant },
  form: { gap: spacing.sm, marginTop: spacing.sm },
  input: {
    ...type.body,
    minHeight: MIN_TAP,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    color: colors.onSurface,
    backgroundColor: colors.surface,
  },
  save: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { ...type.labelLarge, color: colors.onPrimary },
  delete: { minHeight: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  deleteText: { ...type.label, color: colors.error },
});
