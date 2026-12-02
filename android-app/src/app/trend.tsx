import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { Trend, TrendOption } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import Chip, { Chips } from '../consult/Chip';
import Card, { cardStyles } from '../patient/Card';
import { shortDate } from '../patient/summary-view';
import { refLine, trendBars } from '../patient/visit-record';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

const CHART_H = 160;

/**
 * Lab and IOP trends (DIG-49), e.g. Imran's ALT, Nilesh's HbA1c, Bhavesh's IOP (OD and OS).
 * A simple bar chart with the range's upper limit, then every value with its date.
 */
export default function TrendScreen() {
  const { patientId, code: first } = useLocalSearchParams<{ patientId: string; code?: string }>();
  const router = useRouter();
  const [options, setOptions] = useState<TrendOption[] | null>(null);
  const [code, setCode] = useState<string | null>(first ?? null);
  const [trend, setTrend] = useState<Trend | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!patientId) return;
    api
      .trends(patientId)
      .then((o) => {
        setOptions(o);
        setCode((c) => c ?? o[0]?.code ?? null);
      })
      .catch(() => setFailed(true));
  }, [patientId]);

  const load = useCallback(async () => {
    if (!patientId || !code) return;
    setTrend(null);
    try {
      setTrend(await api.trend(patientId, code));
    } catch {
      setFailed(true);
    }
  }, [patientId, code]);

  useEffect(() => {
    void load();
  }, [load]);

  const bars = trend ? trendBars(trend) : [];
  const ref = trend ? refLine(trend) : null;
  const series = [...new Set(bars.map((b) => b.series))];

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
          Trends
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {options && options.length === 0 ? (
          <Text style={cardStyles.empty}>No values over time yet.</Text>
        ) : null}
        {options ? (
          <Chips>
            {options.map((o) => (
              <Chip
                key={o.code}
                label={`${o.name} (${o.count})`}
                selected={o.code === code}
                onPress={() => setCode(o.code)}
              />
            ))}
          </Chips>
        ) : null}
        {failed ? (
          <Text style={cardStyles.empty}>Could not load the trend. Go back and try again.</Text>
        ) : null}
        {!trend && !failed && code ? <ActivityIndicator color={colors.primary} /> : null}
        {trend ? (
          <Card title={trend.name}>
            <Text style={styles.sub}>
              {[trend.unit, trend.refRange ? `normal ${trend.refRange}` : null].filter(Boolean).join(' · ')}
            </Text>
            <View
              style={styles.chart}
              accessible
              accessibilityLabel={`${trend.name} chart, ${bars.length} values`}
            >
              {ref !== null ? <View style={[styles.ref, { bottom: ref * CHART_H }]} /> : null}
              {bars.map((b) => (
                <View key={b.key} style={styles.barCol}>
                  <Text style={styles.barValue}>{b.text}</Text>
                  <View
                    style={[
                      styles.bar,
                      { height: (b.height ?? 0) * CHART_H },
                      b.series === 'OS' && { backgroundColor: colors.secondary },
                      b.high && styles.barHigh,
                    ]}
                  />
                  <Text style={styles.barDate}>
                    {b.date}
                    {series.length > 1 ? `\n${b.series}` : ''}
                  </Text>
                </View>
              ))}
            </View>
            {ref !== null ? <Text style={styles.sub}>Dashed line: upper limit of normal.</Text> : null}
            {trend.points
              .slice()
              .reverse()
              .map((p, i) => (
                <View key={`${p.date}-${p.series}-${i}`} style={cardStyles.line}>
                  <Text style={cardStyles.lineText}>
                    {shortDate(p.date, true)}
                    {series.length > 1 ? ` · ${p.series}` : ''}: {p.text}
                    {trend.unit ? ` ${trend.unit}` : ''}
                  </Text>
                  <Text style={[styles.flag, p.flag && { color: colors.error }]}>
                    {p.flag === 'H' ? '▲ High' : p.flag === 'L' ? '▼ Low' : 'Normal'}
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
  chart: {
    height: CHART_H + 60,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingTop: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.outline,
  },
  ref: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.error,
    marginBottom: 36,
  },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  bar: {
    width: '70%',
    backgroundColor: colors.primary,
    borderTopLeftRadius: radius.sm,
    borderTopRightRadius: radius.sm,
  },
  barHigh: { borderWidth: 2, borderColor: colors.error },
  barValue: { ...type.label, color: colors.onSurface },
  barDate: { ...type.caption, color: colors.onSurfaceVariant, textAlign: 'center', minHeight: 32 },
  flag: { ...type.label, color: colors.onSurfaceVariant },
});
