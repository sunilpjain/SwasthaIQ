import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Pdf from 'react-native-pdf';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  OCR_CONFIDENCE_REVIEW,
  OCR_ENGINE_LABEL,
  type PatientReport,
  type ScanReading,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import FillStatus, { STRUCTURE_POLL_MS, STRUCTURE_WAIT_MS } from '../consult/FillStatus';
import { saveReportFile } from '../reports/report-files';
import { engineSummary, linesByPage, reportLine } from '../reports/report-status';
import TextBlocks from '../reports/TextBlocks';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

type Load =
  | { status: 'loading' }
  | { status: 'error'; offline: boolean }
  /** report is null for scanned pages (DIG-62), which have their reading instead (DIG-63). */
  | {
      status: 'ready';
      report: PatientReport | null;
      reading: ScanReading | null;
      uri: string;
      isPdf: boolean;
    };

/**
 * DIG-65: one uploaded report: the file as stored, with what was read from it. Lab values are
 * shown as read and are not part of the record until the doctor confirms them (DIG-67); `own`
 * (the patient's own doctor) shows the button to confirm or correct them. `scan` opens a visit's
 * scanned pages (DIG-62) with the text read from them (DIG-63); lines that were hard to read are
 * marked for the doctor to check against the page. DIG-64: then the note is filled from them, shown
 * as for a dictation; `visitId` and `patientId` (from a draft consult) add "Review scanned values".
 */
export default function ReportScreen() {
  const { id, own, scan, visitId, patientId } = useLocalSearchParams<{
    id: string;
    own?: string;
    scan?: string;
    visitId?: string;
    patientId?: string;
  }>();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [showValues, setShowValues] = useState(false);

  const start = useCallback(async () => {
    if (!id) return;
    setLoad({ status: 'loading' });
    try {
      const isScan = scan === '1';
      const [report, reading, bytes] = await Promise.all([
        isScan ? Promise.resolve(null) : api.report(id),
        isScan ? api.scanReading(id).catch(() => null) : Promise.resolve(null),
        api.reportFile(id),
      ]);
      const file = await saveReportFile(bytes, id);
      setLoad({ status: 'ready', report, reading, ...file });
    } catch (e) {
      setLoad({ status: 'error', offline: e instanceof ApiError && e.code === 'network' });
    }
  }, [id, scan]);

  useEffect(() => {
    void start();
  }, [start]);

  // DIG-64: while the note is being filled from the scan, check again every few seconds (90 s at most).
  const fillingNow = load.status === 'ready' && load.reading?.structureStatus === 'pending';
  const waitStarted = useRef<number | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!fillingNow || !id) {
      waitStarted.current = null;
      return;
    }
    waitStarted.current ??= Date.now();
    const left = STRUCTURE_WAIT_MS - (Date.now() - waitStarted.current);
    if (left <= 0) {
      setGaveUp(true);
      return;
    }
    const t = setTimeout(
      () => {
        void api
          .scanReading(id)
          .then((reading) => setLoad((l) => (l.status === 'ready' ? { ...l, reading } : l)))
          .catch(() => undefined);
      },
      Math.min(STRUCTURE_POLL_MS, left),
    );
    return () => clearTimeout(t);
  }, [fillingNow, id, load]);

  const report = load.status === 'ready' ? load.report : null;
  const s = report ? reportLine(report) : null;
  const values = report?.lab?.values ?? [];
  const blocks = report?.lab?.textBlocks ?? [];
  const reading = load.status === 'ready' ? load.reading : null;
  const toCheck = reading ? reading.lines.filter((l) => l.confidence < OCR_CONFIDENCE_REVIEW).length : 0;
  const scanSub = !reading
    ? null
    : reading.status === 'processing'
      ? 'Reading the text…'
      : reading.status === 'failed'
        ? 'The text could not be read; the pages are saved.'
        : `${reading.lines.length} lines read${toCheck ? ` · ${toCheck} to check` : ''}`;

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
          {scanSub ? <Text style={styles.sub}>{scanSub}</Text> : null}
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
          {reading?.structureStatus ? (
            <View style={styles.fill}>
              <FillStatus
                source="scan"
                status={reading.structureStatus}
                gaveUp={gaveUp}
                onReview={
                  visitId && patientId
                    ? () => router.push({ pathname: '/proposals', params: { visitId, patientId } })
                    : undefined
                }
              />
            </View>
          ) : null}
          {reading && reading.lines.length ? (
            <View style={styles.panel}>
              <Pressable
                style={styles.toggle}
                onPress={() => setShowValues(!showValues)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showValues }}
              >
                <Text style={styles.outlineText}>
                  {showValues ? 'Hide' : 'Show'} the {reading.lines.length} lines read
                </Text>
              </Pressable>
              {showValues ? (
                <ScrollView style={styles.values}>
                  <Text style={styles.note}>
                    As read by {reading.engine ? OCR_ENGINE_LABEL[reading.engine] : 'OCR'}; check against the
                    pages.{toCheck ? ' Lines marked ⚠ were hard to read.' : ''}
                  </Text>
                  {linesByPage(reading).map((p) => (
                    <View key={p.page} style={styles.page}>
                      {reading.lines.some((l) => l.page !== 1) ? (
                        <Text style={styles.pageTitle}>Page {p.page}</Text>
                      ) : null}
                      {p.lines.map((l, i) => {
                        const unsure = l.confidence < OCR_CONFIDENCE_REVIEW;
                        return (
                          <Text
                            key={i}
                            style={[styles.line, unsure && styles.lineUnsure]}
                            accessibilityLabel={unsure ? `Hard to read: ${l.text}` : undefined}
                          >
                            {unsure ? '⚠ ' : ''}
                            {l.text}
                          </Text>
                        );
                      })}
                    </View>
                  ))}
                  <Text style={styles.engines}>{engineSummary(reading)}</Text>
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
  fill: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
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
  page: { paddingVertical: spacing.xs },
  pageTitle: { ...type.label, color: colors.onSurfaceVariant },
  line: { ...type.body, color: colors.onSurface, paddingVertical: 2 },
  lineUnsure: { color: colors.warning },
  engines: { ...type.label, color: colors.onSurfaceVariant, paddingVertical: spacing.sm },
  file: { flex: 1, backgroundColor: colors.surfaceContainer },
  image: { flex: 1, width: '100%', minHeight: 500 },
});
