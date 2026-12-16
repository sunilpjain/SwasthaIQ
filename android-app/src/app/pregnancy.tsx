import { useEffect, useState } from 'react';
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
  followUpDate,
  gplaWarnings,
  OUTCOME_LABEL,
  PREGNANCY_OUTCOMES,
  PREGNANCY_RISKS,
  suggestedRisks,
  type Pregnancy,
  type PregnancyOutcome,
} from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import Chip, { Chips, chipStyles } from '../consult/Chip';
import { isoFromTyped, typedDate } from '../consult/recovery-view';
import Card from '../patient/Card';
import {
  COUNT_FIELDS,
  datingPreview,
  emptyForm,
  formFrom,
  inputFrom,
  type PregnancyForm,
} from '../patient/pregnancy-view';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

/**
 * DIG-125: record, correct or end a pregnancy (gynaecology). EDD and weeks are worked out as the
 * dates are typed, by fixed code. Count checks warn only; the doctor decides.
 */
export default function PregnancyScreen() {
  const { patientId, mode } = useLocalSearchParams<{ patientId: string; mode?: 'record' | 'edit' | 'end' }>();
  const router = useRouter();
  const today = followUpDate(0, new Date());
  const [current, setCurrent] = useState<Pregnancy | null | 'loading'>(mode === 'record' ? null : 'loading');
  const [form, setForm] = useState<PregnancyForm>(emptyForm());
  const [outcome, setOutcome] = useState<PregnancyOutcome | null>(null);
  const [endedOn, setEndedOn] = useState(
    typedDate(`${today.slice(8, 10)}${today.slice(5, 7)}${today.slice(0, 4)}`),
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!patientId || mode === 'record') return;
    api
      .patient(patientId)
      .then((d) => {
        const p = d.pregnancy?.state === 'pregnant' ? d.pregnancy.pregnancy : null;
        setCurrent(p);
        if (p) setForm(formFrom(p));
      })
      .catch(() => setCurrent(null));
  }, [patientId, mode]);

  const set = (patch: Partial<PregnancyForm>) => setForm((f) => ({ ...f, ...patch }));
  const parsed = inputFrom(form);
  const warnings = 'input' in parsed ? gplaWarnings(parsed.input) : [];
  const offered = 'input' in parsed ? suggestedRisks(parsed.input) : [];
  const preview = datingPreview(form, today);

  async function save() {
    if (!patientId) return;
    setBusy(true);
    try {
      if (mode === 'end') {
        const date = isoFromTyped(endedOn);
        if (!outcome || !date || current === 'loading' || !current) return;
        await api.endPregnancy(patientId, current.id, { outcome, endedOn: date });
      } else {
        if (!('input' in parsed)) return;
        if (mode === 'edit' && current && current !== 'loading') {
          await api.updatePregnancy(patientId, current.id, parsed.input);
        } else {
          await api.recordPregnancy(patientId, parsed.input);
        }
      }
      router.back();
    } catch {
      Alert.alert(
        'Not saved',
        'Check the dates (LMP within 45 weeks, nothing in the future) and try again online.',
      );
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'end' ? 'End pregnancy' : mode === 'edit' ? 'Edit pregnancy' : 'Record pregnancy';
  const ready =
    mode === 'end'
      ? !!outcome && !!isoFromTyped(endedOn) && !!current && current !== 'loading'
      : 'input' in parsed;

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
          {title}
        </Text>
      </View>
      {current === 'loading' ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {mode === 'end' ? (
            <Card id="end" title="Outcome">
              <Chips>
                {PREGNANCY_OUTCOMES.map((o) => (
                  <Chip
                    key={o}
                    label={OUTCOME_LABEL[o]}
                    selected={outcome === o}
                    onPress={() => setOutcome(o)}
                  />
                ))}
              </Chips>
              {dateBox('Date', endedOn, setEndedOn)}
              {outcome === 'delivered' ? (
                <Text style={styles.note}>
                  The patient will show as breastfeeding for 6 months. You can end it sooner.
                </Text>
              ) : null}
            </Card>
          ) : (
            <>
              <Card id="dating" title="Dating">
                {dateBox('LMP', form.lmp, (v) => set({ lmp: v }))}
                {dateBox('EDD from dating scan (optional, used instead of the LMP)', form.scanEdd, (v) =>
                  set({ scanEdd: v }),
                )}
                {preview ? <Text style={styles.preview}>{preview}</Text> : null}
              </Card>
              <Card id="obstetric" title="Obstetric history">
                <View style={styles.counts}>
                  {COUNT_FIELDS.map(([k, label]) => countBox(label, form[k], (v) => set({ [k]: v })))}
                </View>
                <View style={styles.counts}>
                  {countBox('Normal deliveries', form.normalDeliveries, (v) => set({ normalDeliveries: v }))}
                  {countBox('Caesarean', form.caesareanDeliveries, (v) => set({ caesareanDeliveries: v }))}
                </View>
                {warnings.map((w) => (
                  <Text key={w} style={styles.warning}>
                    {w}
                  </Text>
                ))}
              </Card>
              <Card id="risks" title="Risk flags">
                <Chips>
                  {PREGNANCY_RISKS.map((r) => (
                    <Chip
                      key={r}
                      label={offered.includes(r) ? `+ ${r}` : r}
                      selected={form.riskFlags.includes(r)}
                      onPress={() =>
                        set({
                          riskFlags: form.riskFlags.includes(r)
                            ? form.riskFlags.filter((x) => x !== r)
                            : [...form.riskFlags, r],
                        })
                      }
                    />
                  ))}
                </Chips>
                {form.riskFlags.includes('Other') ? (
                  <TextInput
                    style={styles.input}
                    value={form.riskOther}
                    onChangeText={(v) => set({ riskOther: v })}
                    placeholder="Other risk"
                    placeholderTextColor={colors.onSurfaceVariant}
                    maxLength={200}
                    accessibilityLabel="Other risk"
                  />
                ) : null}
              </Card>
              {'problem' in parsed ? <Text style={styles.note}>{parsed.problem}</Text> : null}
            </>
          )}
          <Pressable
            style={[styles.save, (!ready || busy) && { opacity: 0.5 }]}
            disabled={!ready || busy}
            onPress={() => void save()}
            accessibilityRole="button"
          >
            <Text style={styles.saveText}>{mode === 'end' ? 'End pregnancy' : 'Save'}</Text>
          </Pressable>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function dateBox(label: string, value: string, onChange: (v: string) => void) {
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={chipStyles.chipLabel}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={(t) => onChange(typedDate(t))}
        placeholder="DD/MM/YYYY"
        placeholderTextColor={colors.onSurfaceVariant}
        keyboardType="number-pad"
        maxLength={10}
        accessibilityLabel={`${label}, DD/MM/YYYY`}
      />
    </View>
  );
}

function countBox(label: string, value: string, onChange: (v: string) => void) {
  return (
    <View key={label} style={styles.count}>
      <Text style={chipStyles.chipLabel}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 2))}
        keyboardType="number-pad"
        maxLength={2}
        accessibilityLabel={label}
      />
    </View>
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
  content: { padding: spacing.md, gap: spacing.md },
  counts: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  count: { flexGrow: 1, minWidth: 64, gap: spacing.xs },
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
  preview: { ...type.bodyStrong, color: colors.onSurface },
  warning: { ...type.label, color: colors.warning },
  note: { ...type.body, color: colors.onSurfaceVariant },
  save: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { ...type.labelLarge, color: colors.onPrimary },
});
