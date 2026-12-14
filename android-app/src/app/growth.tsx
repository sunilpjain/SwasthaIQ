import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { followUpDate, IAP_SOURCE, WHO_SOURCE, type PatientDetail } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import Chip, { Chips } from '../consult/Chip';
import Card, { cardStyles } from '../patient/Card';
import { CHART_MEASURES, chartLayout, growthChart, type ChartMeasure } from '../patient/growth-view';
import { shortDate } from '../patient/summary-view';
import { colors, MIN_TAP, spacing, type } from '../theme/tokens';

const CHART_W = 280;
const CHART_H = 220;
const DOT = 10;

/**
 * DIG-119: a child's growth chart, centile lines (WHO to 5 years, IAP 2015 after) with the
 * child's readings from signed visits. Paediatrics opens it from the Growth card.
 */
export default function GrowthScreen() {
  const { patientId } = useLocalSearchParams<{ patientId: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<PatientDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [measure, setMeasure] = useState<ChartMeasure>('weight');

  useEffect(() => {
    if (!patientId) return;
    api
      .patient(patientId)
      .then(setDetail)
      .catch(() => setFailed(true));
  }, [patientId]);

  const today = followUpDate(0, new Date());
  const chart = detail ? growthChart(measure, detail.growth, detail.patient, today) : null;
  const layout = chart ? chartLayout(chart, CHART_W, CHART_H) : null;
  const options = detail
    ? CHART_MEASURES.filter((m) => growthChart(m.measure, detail.growth, detail.patient, today))
    : [];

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
          Growth chart
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {failed ? (
          <Text style={cardStyles.empty}>Could not load the chart. Go back and try again.</Text>
        ) : null}
        {!detail && !failed ? <ActivityIndicator color={colors.primary} /> : null}
        {detail && !detail.patient.dateOfBirth ? (
          <Text style={cardStyles.empty}>Add the date of birth to see the growth chart.</Text>
        ) : null}
        {options.length ? (
          <Chips>
            {options.map((o) => (
              <Chip
                key={o.measure}
                label={o.label}
                selected={o.measure === measure}
                onPress={() => setMeasure(o.measure)}
              />
            ))}
          </Chips>
        ) : null}
        {chart && layout ? (
          <Card title={`${CHART_MEASURES.find((m) => m.measure === measure)?.label} (${chart.unit})`}>
            <Text style={styles.sub}>{chart.source === 'WHO' ? WHO_SOURCE : IAP_SOURCE}</Text>
            <View style={styles.frame}>
              <View
                style={styles.plot}
                accessible
                accessibilityLabel={`Growth chart, ${chart.points.length} readings`}
              >
                {layout.yTicks.map((t) => (
                  <Text key={t.key} style={[styles.yTick, { top: t.top - 8 }]}>
                    {t.text}
                  </Text>
                ))}
                {layout.segments.map((s) => (
                  <View
                    key={s.key}
                    style={[
                      styles.segment,
                      s.middle && styles.middle,
                      { left: s.left, top: s.top, width: s.width, transform: [{ rotate: `${s.angle}deg` }] },
                    ]}
                  />
                ))}
                {layout.labels.map((l) => (
                  <Text key={l.key} style={[styles.lineLabel, { top: l.top - 7 }]}>
                    {l.text}
                  </Text>
                ))}
                {layout.dots.map((d) => (
                  <View key={d.key} style={[styles.dot, { left: d.left - DOT / 2, top: d.top - DOT / 2 }]} />
                ))}
                {layout.xTicks.map((t) => (
                  <Text key={t.key} style={[styles.xTick, { left: t.left - 10 }]}>
                    {t.text}
                  </Text>
                ))}
              </View>
            </View>
            {chart.points.length === 0 ? (
              <Text style={cardStyles.empty}>No readings on this chart yet.</Text>
            ) : null}
            {chart.points
              .slice()
              .reverse()
              .map((p) => (
                <View key={p.date} style={cardStyles.line}>
                  <Text style={cardStyles.lineText}>
                    {shortDate(p.date, true)}: {Math.round(p.y * 10) / 10} {chart.unit}
                  </Text>
                </View>
              ))}
          </Card>
        ) : null}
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
    backgroundColor: colors.primary,
    padding: spacing.sm,
  },
  back: { width: MIN_TAP, height: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 26, color: colors.onPrimary },
  title: { ...type.titleLarge, color: colors.onPrimary },
  content: { padding: spacing.md, gap: spacing.md },
  sub: { ...type.label, color: colors.onSurfaceVariant },
  frame: { paddingLeft: 28, paddingRight: 44, paddingTop: spacing.md, paddingBottom: 24 },
  plot: {
    width: CHART_W,
    height: CHART_H,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.outline,
  },
  segment: { position: 'absolute', height: 1, backgroundColor: colors.outline },
  middle: { height: 2, backgroundColor: colors.onSurfaceVariant },
  lineLabel: { position: 'absolute', left: CHART_W + 4, ...type.caption, color: colors.onSurfaceVariant },
  yTick: {
    position: 'absolute',
    left: -28,
    width: 24,
    textAlign: 'right',
    ...type.caption,
    color: colors.onSurfaceVariant,
  },
  xTick: { position: 'absolute', top: CHART_H + 4, ...type.caption, color: colors.onSurfaceVariant },
  dot: {
    position: 'absolute',
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.onPrimary,
  },
});
