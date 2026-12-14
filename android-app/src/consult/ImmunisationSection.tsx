import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import type { ImmunisationRecord, Patient } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import Card, { cardStyles } from '../patient/Card';
import { immunisationCard } from '../patient/immunisation-view';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import type { DraftStore } from './draft-store';

interface Props {
  d: DraftStore;
  readOnly: boolean;
  patient: Pick<Patient, 'id' | 'sex' | 'dateOfBirth'>;
  initial: ImmunisationRecord[];
  /** The visit day, YYYY-MM-DD. */
  date: string;
}

/**
 * DIG-120: paediatrics. What is overdue or due today, and a button to record doses; doses given
 * at this visit are tied to it, so they lock when the visit is signed.
 */
export default function ImmunisationConsultCard({ d, readOnly, patient, initial, date }: Props) {
  const router = useRouter();
  const [records, setRecords] = useState(initial);
  useFocusEffect(
    useCallback(() => {
      api
        .immunisations(patient.id)
        .then(setRecords)
        .catch(() => undefined);
    }, [patient.id]),
  );
  const card = immunisationCard(patient, records, date);

  async function open() {
    if (!readOnly && !(await d.ensureSaved())) {
      Alert.alert(
        'Not saved yet',
        'Doses given today are tied to this visit. Try again when you are online.',
      );
      return;
    }
    router.push({
      pathname: '/immunisation',
      params: readOnly ? { patientId: patient.id } : { patientId: patient.id, visitId: d.state.visitId },
    });
  }

  return (
    <Card id="immunisation" title="Immunisation">
      {card.line ? (
        <Text style={cardStyles.lineText}>{card.line}</Text>
      ) : (
        <Text style={cardStyles.empty}>Add the date of birth to see the IAP schedule.</Text>
      )}
      {card.overdue.map((r) => (
        <Text key={r.dose.id} style={[cardStyles.lineText, { color: colors.warning }]}>
          Overdue: {r.dose.label}
        </Text>
      ))}
      {patient.dateOfBirth ? (
        <Pressable style={styles.button} onPress={() => void open()} accessibilityRole="button">
          <Text style={styles.buttonText}>{readOnly ? 'View doses' : 'Record doses'}</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'flex-start',
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  buttonText: { ...type.label, color: colors.primary },
});
