import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  devChecklist,
  devField,
  devMarkValue,
  devRows,
  parseDevMark,
  type DevelopmentEntry,
  type Patient,
} from '@swasthyaiq/shared';
import Card, { cardStyles } from '../patient/Card';
import { ageMonthsOn, devRowText } from '../patient/development-view';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import Chip, { Chips } from './Chip';
import type { DraftStore } from './draft-store';

interface Props {
  d: DraftStore;
  readOnly: boolean;
  patient: Pick<Patient, 'dateOfBirth'>;
  /** Marks from signed visits: achieved milestones are not asked again. */
  entries: DevelopmentEntry[];
  /** The visit day, YYYY-MM-DD. */
  date: string;
}

/**
 * DIG-121: paediatrics. The milestones for the child's age: mark each achieved (with the age, if
 * it was earlier), not yet, or leave it not assessed. "Possible delay" is amber and only warns.
 */
export default function DevelopmentCard({ d, readOnly, patient, entries, date }: Props) {
  const [all, setAll] = useState(false);
  const age = ageMonthsOn(patient.dateOfBirth, date);
  if (age === null || !patient.dateOfBirth) {
    return (
      <Card id="development" title="Development">
        <Text style={cardStyles.empty}>Add the date of birth to see the milestones for this age.</Text>
      </Card>
    );
  }
  const rows = devRows(patient.dateOfBirth, entries, date);
  const list = devChecklist(rows, age, all);
  const hidden = devChecklist(rows, age, true).length - list.length;

  return (
    <Card id="development" title="Development">
      <Text style={styles.age}>Age {age} months</Text>
      {list.length === 0 ? <Text style={cardStyles.empty}>Nothing to ask at this age.</Text> : null}
      {list.map((r) => {
        const key = devField(r.milestone.id);
        const value = d.value(key);
        const mark = parseDevMark(value);
        const info = devRowText(r);
        return (
          <View key={r.milestone.id} style={styles.item}>
            <Text style={styles.label}>{r.milestone.label}</Text>
            <Text style={[styles.status, info.amber && styles.amber]}>{info.text}</Text>
            <Chips>
              <Chip
                label="Achieved"
                selected={!!mark?.achieved}
                disabled={readOnly}
                onPress={() => d.setField(key, mark?.achieved ? '' : 'yes')}
              />
              <Chip
                label="Not yet"
                selected={mark?.achieved === false}
                disabled={readOnly}
                onPress={() => d.setField(key, mark?.achieved === false ? '' : 'no')}
              />
            </Chips>
            {mark?.achieved ? (
              <TextInput
                style={styles.input}
                value={mark.ageMonths === null ? '' : String(mark.ageMonths)}
                onChangeText={(t) => {
                  const n = t.replace(/\D/g, '').slice(0, 3);
                  d.setField(key, devMarkValue({ achieved: true, ageMonths: n ? Number(n) : null }));
                }}
                placeholder={`Age achieved, months (blank = ${age})`}
                placeholderTextColor={colors.onSurfaceVariant}
                keyboardType="number-pad"
                maxLength={3}
                editable={!readOnly}
                accessibilityLabel={`Age achieved in months: ${r.milestone.label}`}
              />
            ) : null}
          </View>
        );
      })}
      {hidden > 0 || all ? (
        <Pressable onPress={() => setAll(!all)} style={styles.link} accessibilityRole="button">
          <Text style={styles.linkText}>{all ? 'Show fewer' : `Show earlier milestones (${hidden})`}</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  age: { ...type.labelLarge, color: colors.onSurface },
  item: { gap: spacing.xs, paddingVertical: spacing.sm },
  label: { ...type.body, color: colors.onSurface },
  status: { ...type.label, color: colors.onSurfaceVariant },
  amber: { color: colors.warning },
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
  link: { minHeight: MIN_TAP, justifyContent: 'center' },
  linkText: { ...type.labelLarge, color: colors.primary },
});
