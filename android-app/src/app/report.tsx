import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Pdf from 'react-native-pdf';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { PatientReport } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import { saveReportFile } from '../reports/report-files';
import { reportLine } from '../reports/report-status';
import TextBlocks from '../reports/TextBlocks';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

type Load =
  | { status: 'loading' }
  | { status: 'error'; offline: boolean }
  /** report is null for scanned pages (DIG-62): only the file is shown. */
  | { status: 'ready'; report: PatientReport | null; uri: string; isPdf: boolean };

/**
 * DIG-65: one uploaded report: the file as stored, with what was read from it. Lab values are
 * shown as read and are not part of the record until the doctor confirms them (DIG-67); `own`
 * (the patient's own doctor) shows the button to confirm or correct them. `scan` opens a visit's
 * scanned pages (DIG-62), which have the file only.
 */
export default function ReportScreen() {
  const { id, own, scan } = useLocalSearchParams<{ id: string; own?: string; scan?: string }>();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [showValues, setShowValues] = useState(false);

  const start = useCallback(async () => {
    if (!id) return;
    setLoad({ status: 'loading' });
    try {
      const [report, bytes] = await Promise.all([
        scan === '1' ? Promise.resolve(null) : api.report(id),
        api.reportFile(id),
      ]);
      const file = await saveReportFile(bytes, id);
      setLoad({ status: 'ready', report, ...file });
    } catch (e) {
      setLoad({ status: 'error', offline: e instanceof ApiError && e.code === 'network' });
    }
  }, [id, scan]);

  useEffect(() => {
    void start();
  }, [start]);

  const report = load.status === 'ready' ? load.report : null;
  const s = report ? reportLine(report) : null;
  const values = report?.lab?.values ?? [];
  const blocks = report?.lab?.textBlocks ?? [];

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
        <View style={{ flex: 1 }}>
          <Text style={styles.title} accessibilityRole="header">
            {s?.title ?? (scan === '1' ? 'Scanned pages' : 'Report')}
          </Text>
          {s ? <Text style={styles.sub}>{s.line}</Text> : null}
        </View>
      </View>

      {load.status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : load.status === 'error' ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>
            {load.offline ? 'No connection' : 'Could not open the report'}
          </Text>
          <Pressable style={styles.outline} onPress={() => void start()} accessibilityRole="button">
            <Text style={styles.outlineText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {own === '1' && report?.kind === 'lab_report' && report.lab ? (
            <Pressable
              style={styles.confirm}
              onPress={() => router.replace({ pathname: '/lab-confirm', params: { id: report.id } })}
              accessibilityRole="button"
            >
              <Text style={styles.confirmText}>
                {report.lab.confirmed ? 'Correct the values' : 'Confirm the values'}
              </Text>
            </Pressable>
          ) : null}
          {values.length || blocks.length ? (
            <View style={styles.panel}>
              <Pressable
                style={styles.toggle}
                onPress={() => setShowValues(!showValues)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showValues }}
              >
                <Text style={styles.outlineText}>
                  {showValues ? 'Hide' : 'Show'}{' '}
                  {values.length ? `the ${values.length} values read` : 'what was read'}
                </Text>
              </Pressable>
              {showValues ? (
                <ScrollView style={styles.values}>
                  {!report?.lab?.confirmed ? (
                    <Text style={styles.note}>
                      As read from the report; not in the record until confirmed.
                    </Text>
                  ) : null}
                  {values.map((v) => (
                    <View key={v.id} style={styles.valueRow}>
                      <Text style={styles.valueName}>{v.printedName}</Text>
                      <Text style={[styles.value, v.abnormal && { color: colors.error }]}>
                        {v.value} {v.unit ?? ''}
                        {v.flag ? ` ${v.flag === 'H' ? '▲' : '▼'}` : ''}
                      </Text>
                      <Text style={styles.ref}>{v.refRange ?? ''}</Text>
                    </View>
                  ))}
                  <TextBlocks blocks={blocks} />
                </ScrollView>
              ) : null}
            </View>
          ) : null}
          {load.isPdf ? (
            <Pdf
              source={{ uri: load.uri, cache: false }}
              style={styles.file}
              trustAllCerts={false}
              onError={() => setLoad({ status: 'error', offline: false })}
            />
          ) : (
            <ScrollView style={styles.file} contentContainerStyle={{ flexGrow: 1 }} maximumZoomScale={4}>
              <Image
                source={{ uri: load.uri }}
                style={styles.image}
                resizeMode="contain"
                accessibilityLabel="Report photo"
              />
            </ScrollView>
          )}
        </>
      )}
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
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
  },
  back: { minWidth: MIN_TAP, minHeight: MIN_TAP, justifyContent: 'center' },
  backText: { fontSize: 24, color: colors.onSurface },
  title: { ...type.title, color: colors.onSurface },
  sub: { ...type.label, color: colors.onSurfaceVariant },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  errorTitle: { ...type.title, color: colors.onSurface },
  outline: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  outlineText: { ...type.labelLarge, color: colors.primary },
  confirm: {
    minHeight: MIN_TAP,
    margin: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: { ...type.labelLarge, color: colors.onPrimary },
  panel: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant },
  toggle: { minHeight: MIN_TAP, justifyContent: 'center', paddingHorizontal: spacing.md },
  values: { maxHeight: 260, paddingHorizontal: spacing.md },
  note: { ...type.label, color: colors.warning, paddingBottom: spacing.xs },
  valueRow: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.xs },
  valueName: { ...type.body, color: colors.onSurface, flex: 1.4 },
  value: { ...type.bodyStrong, color: colors.onSurface, flex: 1 },
  ref: { ...type.label, color: colors.onSurfaceVariant, flex: 1, paddingTop: 3 },
  file: { flex: 1, backgroundColor: colors.surfaceContainer },
  image: { flex: 1, width: '100%', minHeight: 500 },
});
