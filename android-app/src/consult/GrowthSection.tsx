import { StyleSheet, Text, TextInput, View } from 'react-native';
import {
  GROWTH_FIELD,
  growthLines,
  growthNumber,
  growthWarning,
  statureField,
  wantsHead,
  type Patient,
} from '@swasthyaiq/shared';
import Card, { cardStyles } from '../patient/Card';
import { consultGrowth, growthLineText } from '../patient/growth-view';
import { colors, radius, spacing, type } from '../theme/tokens';
import type { DraftStore } from './draft-store';

interface Props {
  d: DraftStore;
  readOnly: boolean;
  patient: Pick<Patient, 'sex' | 'dateOfBirth' | 'ageYears'>;
  /** The visit day, YYYY-MM-DD. */
  date: string;
}

/**
 * DIG-119: paediatrics. Length (lying, under 2) or height (standing, 2 and over) and head
 * circumference (under 3), then this visit's readings with their centiles. Weight is in Vitals.
 * Centiles only warn; nothing blocks saving or signing.
 */
export default function GrowthCard({ d, readOnly, patient, date }: Props) {
  const stature = statureField(patient, patient.ageYears, date);
  const fields = [
    stature === 'length'
      ? { key: GROWTH_FIELD.length, label: 'Length (lying)' }
      : { key: GROWTH_FIELD.height, label: 'Height (standing)' },
    ...(wantsHead(patient, patient.ageYears, date) ? [{ key: GROWTH_FIELD.head, label: 'Head circ.' }] : []),
  ];
  // A value already recorded the other way (e.g. a length after the 2nd birthday) still shows.
  const other = stature === 'length' ? GROWTH_FIELD.height : GROWTH_FIELD.length;
  if (d.value(other))
    fields.push({ key: other, label: stature === 'length' ? 'Height (standing)' : 'Length (lying)' });
  if (!fields.some((f) => f.key === GROWTH_FIELD.head) && d.value(GROWTH_FIELD.head)) {
    fields.push({ key: GROWTH_FIELD.head, label: 'Head circ.' });
  }
  const lines = growthLines(
    consultGrowth((k) => d.value(k), GROWTH_FIELD, growthNumber, date),
    patient,
  );

  return (
    <Card id="growth" title="Growth">
      <View style={styles.row}>
        {fields.map((f) => {
          const value = d.value(f.key);
          const warning = growthWarning(f.key, value);
          return (
            <View key={f.key} style={[styles.box, warning && { borderColor: colors.warning }]}>
              <Text style={styles.label}>
                {f.label} <Text style={styles.unit}>cm</Text>
              </Text>
              <TextInput
                style={styles.input}
                value={value}
                onChangeText={(t) => d.setField(f.key, t)}
                keyboardType="decimal-pad"
                maxLength={5}
                placeholder="—"
                placeholderTextColor={colors.onSurfaceVariant}
                editable={!readOnly}
                accessibilityLabel={`${f.label} in cm`}
              />
              {warning ? <Text style={styles.warning}>{warning}</Text> : null}
            </View>
          );
        })}
      </View>
      {lines.length === 0 ? (
        <Text style={cardStyles.empty}>Enter weight, length or height for centiles.</Text>
      ) : null}
      {lines.map((l) => (
        <Text key={l.measure} style={[cardStyles.lineText, l.warn ? { color: colors.warning } : null]}>
          {growthLineText(l)}
          {l.warn ? ` · ${l.warn}` : ''}
        </Text>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  box: {
    minWidth: 130,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  label: { ...type.label, color: colors.onSurfaceVariant },
  unit: { ...type.caption, color: colors.onSurfaceVariant },
  input: { ...type.title, color: colors.onSurface, minHeight: 40, padding: 0 },
  warning: { ...type.caption, color: colors.warning },
});
