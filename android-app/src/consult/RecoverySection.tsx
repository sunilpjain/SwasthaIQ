import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  BODY_SIDE_LABEL,
  BODY_SIDES,
  milestoneField,
  RECOVERY_FIELD,
  RECOVERY_TEMPLATE_IDS,
  RECOVERY_TEMPLATES,
  romWarning,
  shortDate,
  WEIGHT_BEARING,
  type BodySide,
  type RecoveryProgress,
  type RecoveryTemplateId,
} from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import Card from '../patient/Card';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import Chip, { Chips, chipStyles } from './Chip';
import type { DraftStore } from './draft-store';
import { isoFromTyped, milestoneStatus, typedDate } from './recovery-view';
import { Toggle } from './SideControls';

interface Props {
  d: DraftStore;
  readOnly: boolean;
  patientId: string;
  progress: RecoveryProgress | null;
  /** ISO date of this visit: a milestone marked here is reached on this date. */
  visitDate: string;
  onPlanChanged: (p: RecoveryProgress | null) => void;
}

/**
 * DIG-124: recovery after surgery or injury (orthopaedics). Start a plan from a template; at each
 * visit tick what is reached and record range of movement and weight-bearing. A milestone past
 * its week and not reached shows amber. It only warns.
 */
export default function RecoveryCard({ d, readOnly, patientId, progress, visitDate, onPlanChanged }: Props) {
  if (!progress) {
    return (
      <Card id="recovery" title="Recovery">
        <StartPlan patientId={patientId} readOnly={readOnly} onStarted={onPlanChanged} />
      </Card>
    );
  }
  const plan = progress.plan;
  const rom = d.value(RECOVERY_FIELD.rom);
  const wb = d.value(RECOVERY_FIELD.weightBearing);
  const warning = romWarning(rom);

  /** Every recovery field names the plan, so the summary can tie the visit to it. */
  const set = (key: string, value: string) => {
    if (d.value(RECOVERY_FIELD.plan) !== plan.id) d.setField(RECOVERY_FIELD.plan, plan.id);
    d.setField(key, value);
  };

  function closePlan() {
    Alert.alert(
      'Close this recovery plan?',
      `${plan.title} stays in the record. You can start a new plan after.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Close plan',
          onPress: async () => {
            try {
              await api.closeRecovery(patientId, plan.id);
              onPlanChanged(null);
            } catch {
              Alert.alert('Plan not closed', 'Try again when you are online.');
            }
          },
        },
      ],
    );
  }

  return (
    <Card id="recovery" title="Recovery">
      <Text style={styles.title}>
        {plan.title} · {shortDate(plan.startDate)} · week {progress.week}
      </Text>
      {progress.milestones.map((m) => {
        const key = milestoneField(m.id);
        const here = !!d.value(key);
        const s = milestoneStatus(m, here);
        return (
          <View key={m.id} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{m.label}</Text>
              <Text style={[styles.status, s.tone === 'behind' && styles.behind]}>{s.text}</Text>
            </View>
            {!m.reachedOn ? (
              <Chip
                label="Reached"
                selected={here}
                disabled={readOnly}
                onPress={() => set(key, here ? '' : visitDate)}
              />
            ) : null}
          </View>
        );
      })}

      <Text style={chipStyles.chipLabel}>Range of movement (degrees)</Text>
      <TextInput
        style={[styles.input, warning && { borderColor: colors.warning }]}
        value={rom}
        onChangeText={(t) => set(RECOVERY_FIELD.rom, t)}
        placeholder={progress.rom ?? '0–90'}
        placeholderTextColor={colors.onSurfaceVariant}
        keyboardType="numbers-and-punctuation"
        maxLength={12}
        editable={!readOnly}
        accessibilityLabel="Range of movement in degrees"
      />
      {warning ? <Text style={styles.behind}>{warning}</Text> : null}

      <Text style={chipStyles.chipLabel}>Weight-bearing</Text>
      <Chips>
        {WEIGHT_BEARING.map((w) => (
          <Chip
            key={w}
            label={w}
            selected={wb === w}
            disabled={readOnly}
            onPress={() => set(RECOVERY_FIELD.weightBearing, wb === w ? '' : w)}
          />
        ))}
      </Chips>

      {!readOnly ? (
        <Pressable onPress={closePlan} style={styles.link} accessibilityRole="button">
          <Text style={styles.linkText}>Close plan</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

function StartPlan({
  patientId,
  readOnly,
  onStarted,
}: {
  patientId: string;
  readOnly: boolean;
  onStarted: (p: RecoveryProgress) => void;
}) {
  const [template, setTemplate] = useState<RecoveryTemplateId | null>(null);
  const [side, setSide] = useState<BodySide | null>(null);
  const [date, setDate] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const iso = isoFromTyped(date);
  const ready = !!template && !!iso && (template !== 'other' || !!title.trim());

  if (readOnly) return <Text style={styles.status}>No recovery plan.</Text>;

  async function start() {
    if (!template || !iso) return;
    setBusy(true);
    try {
      onStarted(
        await api.startRecovery(patientId, {
          template,
          side,
          startDate: iso,
          ...(template === 'other' ? { title: title.trim() } : {}),
        }),
      );
    } catch {
      Alert.alert(
        'Plan not started',
        'Check the date (not in the future) and try again when you are online.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={styles.status}>Start a plan after surgery or injury to track recovery milestones.</Text>
      <Chips>
        {RECOVERY_TEMPLATE_IDS.map((t) => (
          <Chip
            key={t}
            label={RECOVERY_TEMPLATES[t].label}
            selected={template === t}
            onPress={() => setTemplate(t)}
          />
        ))}
      </Chips>
      <Text style={chipStyles.chipLabel}>Side</Text>
      <Toggle
        options={BODY_SIDES.map((s) => [s, BODY_SIDE_LABEL[s]] as const)}
        value={side}
        disabled={false}
        onChange={(s) => setSide(side === s ? null : s)}
      />
      {template === 'other' ? (
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="What it is for, e.g. Right shoulder dislocation"
          placeholderTextColor={colors.onSurfaceVariant}
          maxLength={80}
          accessibilityLabel="Plan title"
        />
      ) : null}
      <Text style={chipStyles.chipLabel}>Date of operation or injury</Text>
      <TextInput
        style={styles.input}
        value={date}
        onChangeText={(t) => setDate(typedDate(t))}
        placeholder="DD/MM/YYYY"
        placeholderTextColor={colors.onSurfaceVariant}
        keyboardType="number-pad"
        maxLength={10}
        accessibilityLabel="Date of operation or injury, DD/MM/YYYY"
      />
      <Pressable
        style={[styles.button, (!ready || busy) && { opacity: 0.5 }]}
        disabled={!ready || busy}
        onPress={() => void start()}
        accessibilityRole="button"
      >
        <Text style={styles.linkText}>Start plan</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { ...type.labelLarge, color: colors.onSurface },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: MIN_TAP },
  label: { ...type.body, color: colors.onSurface },
  status: { ...type.label, color: colors.onSurfaceVariant },
  behind: { ...type.label, color: colors.warning },
  input: {
    ...type.body,
    minHeight: MIN_TAP,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    color: colors.onSurface,
  },
  link: { minHeight: MIN_TAP, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { ...type.labelLarge, color: colors.primary },
  button: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    alignSelf: 'flex-start',
  },
});
