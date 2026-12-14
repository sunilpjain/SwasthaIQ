import { StyleSheet, Text, View } from 'react-native';
import { followUpDate, pregnancyBanner, type PatientDetail } from '@swasthyaiq/shared';
import { colors, radius, spacing, type } from '../theme/tokens';

/**
 * DIG-125: "Pregnant · 24 w 3 d" or "Breastfeeding" next to the allergies, for every doctor
 * whatever their specialty, so treatment and prescribing take it into account.
 */
export default function PregnancyBadge({
  status,
  indent = 0,
}: {
  status: PatientDetail['pregnancy'];
  indent?: number;
}) {
  const text = pregnancyBanner(status, followUpDate(0, new Date()));
  if (!text) return null;
  return (
    <View style={[styles.badge, { marginLeft: indent }]} accessibilityRole="alert">
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.warningContainer,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  text: { ...type.bodyStrong, color: colors.onSurface },
});
