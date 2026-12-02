import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Pdf from 'react-native-pdf';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LAB_LINE_LIMITS, type LabFlag, type LabHistory, type PatientReport } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import {
  CHECK_LABELS,
  confirmErrorMessage,
  confirmLabel,
  editLine,
  lineTone,
  linesFromReport,
  newLine,
  problem,
  sparkPoints,
  testLabel,
  toInput,
  type ConfirmLine,
  type LineTone,
} from '../reports/confirm-model';
import { saveReportFile } from '../reports/report-files';
import TextBlocks from '../reports/TextBlocks';
import { notifyReportsChanged } from '../reports/reports';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

type Load =
  | { status: 'loading' }
  | { status: 'error'; offline: boolean }
  | { status: 'ready'; report: PatientReport; uri: string; isPdf: boolean; history: LabHistory[] };

/**
 * DIG-67: the doctor checks the values read from a lab report against the report itself, edits
 * or rejects any line, adds a missed one, and confirms. Only then do the values join the patient
 * summary, trends and the visit record. Red: outside the range; amber: a reading to check.
 */
export default function LabConfirmScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { height } = useWindowDimensions();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [lines, setLines] = useState<ConfirmLine[]>([]);
  const [reportDate, setReportDate] = useState('');
  const [labName, setLabName] = useState('');
  const [showReport, setShowReport] = useState(true);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(0);

  const start = useCallback(async () => {
    if (!id) return;
    setLoad({ status: 'loading' });
    try {
      const [report, bytes, history] = await Promise.all([
        api.report(id),
        api.reportFile(id),
        api.labHistory(id),
      ]);
      const file = await saveReportFile(bytes, id);
      setLines(linesFromReport(report));
      setReportDate(report.lab?.reportDate ?? '');
      setLabName(report.lab?.labName ?? '');
      setLoad({ status: 'ready', report, history, ...file });
    } catch (e) {
      setLoad({ status: 'error', offline: e instanceof ApiError && e.code === 'network' });
    }
  }, [id]);

  useEffect(() => {
    void start();
  }, [start]);

  const update = (key: string, fn: (l: ConfirmLine) => ConfirmLine) =>
    setLines((ls) => ls.map((l) => (l.key === key ? fn(l) : l)));

  async function confirm() {
    if (load.status !== 'ready' || !id) return;
    const why = problem(lines, reportDate.trim());
    if (why) {
      Alert.alert('Not confirmed yet', why);
      return;
    }
    setSaving(true);
    try {
      await api.confirmLab(id, toInput(lines, reportDate.trim(), labName));
      notifyReportsChanged(load.report.patientId);
      router.back();
    } catch (e) {
      Alert.alert(
        'Not confirmed',
        e instanceof ApiError && e.code === 'network'
          ? 'No connection. Try again when connected.'
          : confirmErrorMessage((e as Error).message, lines),
      );
    } finally {
      setSaving(false);
    }
  }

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
            Confirm lab values
          </Text>
          <Text style={styles.sub}>
            Check each line against the report. Nothing joins the record until confirmed.
          </Text>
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
          <Pressable
            style={styles.toggle}
            onPress={() => setShowReport(!showReport)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showReport }}
          >
            <Text style={styles.outlineText}>{showReport ? 'Hide the report' : 'Show the report'}</Text>
          </Pressable>
          {showReport ? (
            <View style={{ height: height * 0.36 }}>
              {load.isPdf ? (
                <Pdf source={{ uri: load.uri, cache: false }} style={styles.file} trustAllCerts={false} />
              ) : (
                <ScrollView style={styles.file} maximumZoomScale={4} contentContainerStyle={{ flexGrow: 1 }}>
                  <Image
                    source={{ uri: load.uri }}
                    style={styles.image}
                    resizeMode="contain"
                    accessibilityLabel="Report"
                  />
                </ScrollView>
              )}
            </View>
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.meta}>
              <Field
                label="Report date"
                value={reportDate}
                onChange={setReportDate}
                placeholder="YYYY-MM-DD"
                flex={1}
              />
              <Field label="Lab" value={labName} onChange={setLabName} placeholder="Lab name" flex={1.6} />
            </View>
            {lines.map((l) => (
              <Line
                key={l.key}
                l={l}
                history={load.history}
                onEdit={(patch) => update(l.key, (x) => editLine(x, patch))}
                onFlag={(flag) => update(l.key, (x) => ({ ...x, flag }))}
                onReject={() => update(l.key, (x) => ({ ...x, rejected: !x.rejected }))}
              />
            ))}
            {/* Tables kept as text, e.g. antibiotic sensitivity: shown as printed, nothing to confirm line by line. */}
            <TextBlocks blocks={load.report.lab?.textBlocks ?? []} />
            <Pressable
              style={[styles.outline, { alignSelf: 'flex-start' }]}
              onPress={() => {
                setLines((ls) => [...ls, newLine(`added-${added}`)]);
                setAdded(added + 1);
              }}
              accessibilityRole="button"
            >
              <Text style={styles.outlineText}>+ Add a missed line</Text>
            </Pressable>
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              style={[styles.primary, saving && { opacity: 0.6 }]}
              disabled={saving}
              onPress={() => void confirm()}
              accessibilityRole="button"
            >
              <Text style={styles.primaryText}>{saving ? 'Confirming…' : confirmLabel(lines)}</Text>
            </Pressable>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const TONE_COLOR: Record<LineTone, string> = {
  normal: colors.outlineVariant,
  abnormal: colors.error,
  review: colors.warning,
  rejected: colors.outline,
};

function Line({
  l,
  history,
  onEdit,
  onFlag,
  onReject,
}: {
  l: ConfirmLine;
  history: LabHistory[];
  onEdit: (patch: Partial<Pick<ConfirmLine, 'printedName' | 'value' | 'unit' | 'refRange'>>) => void;
  onFlag: (flag: LabFlag | null) => void;
  onReject: () => void;
}) {
  const tone = lineTone(l);
  const label = testLabel(l.code);
  const spark = sparkPoints(history, l);
  return (
    <View style={[styles.line, { borderLeftColor: TONE_COLOR[tone] }, l.rejected && styles.rejected]}>
      <View style={styles.lineTop}>
        <View style={{ flex: 1 }}>
          <TextInput
            style={[styles.name, l.rejected && styles.strike]}
            value={l.printedName}
            onChangeText={(t) => onEdit({ printedName: t })}
            editable={!l.rejected}
            // Long names wrap onto more lines instead of scrolling sideways; Enter still closes.
            multiline
            scrollEnabled={false}
            submitBehavior="blurAndSubmit"
            returnKeyType="done"
            placeholder="Test name as printed"
            maxLength={LAB_LINE_LIMITS.printedName}
            placeholderTextColor={colors.onSurfaceVariant}
            accessibilityLabel="Test name"
          />
          <Text style={styles.code}>
            {label ? `Matched to ${label}` : 'Not a listed test: kept as written'}
          </Text>
        </View>
        {spark.length ? <Sparkline points={spark} /> : null}
      </View>
      {!l.rejected ? (
        <>
          {/* The result gets the full width: results like "Positive, speckled pattern, 1:320" stay readable. */}
          <Field
            label="Result"
            maxLength={LAB_LINE_LIMITS.value}
            value={l.value}
            onChange={(t) => onEdit({ value: t })}
            flex={1}
            strong
            color={tone === 'abnormal' ? colors.error : undefined}
          />
          <View style={styles.inputs}>
            <Field
              label="Unit"
              value={l.unit}
              onChange={(t) => onEdit({ unit: t })}
              flex={1}
              maxLength={LAB_LINE_LIMITS.unit}
            />
            <Field
              label="Range"
              value={l.refRange}
              onChange={(t) => onEdit({ refRange: t })}
              flex={1.6}
              maxLength={LAB_LINE_LIMITS.refRange}
            />
          </View>
          <View style={styles.flags}>
            {(['H', 'L', null] as const).map((f) => (
              <Pressable
                key={f ?? 'none'}
                style={[styles.chip, l.flag === f && styles.chipOn]}
                onPress={() => onFlag(f)}
                accessibilityRole="radio"
                accessibilityState={{ selected: l.flag === f }}
              >
                <Text style={[styles.chipText, l.flag === f && styles.chipTextOn]}>
                  {f === 'H' ? 'High' : f === 'L' ? 'Low' : 'No flag'}
                </Text>
              </Pressable>
            ))}
          </View>
          {tone === 'review' && l.checks.length ? (
            <Text style={styles.review}>Check: {l.checks.map((c) => CHECK_LABELS[c] ?? c).join(' · ')}</Text>
          ) : null}
        </>
      ) : (
        <Text style={styles.code}>Rejected: left out of the record</Text>
      )}
      <Pressable style={styles.reject} onPress={onReject} accessibilityRole="button">
        <Text style={styles.outlineText}>{l.rejected ? 'Keep this line' : 'Reject'}</Text>
      </Pressable>
    </View>
  );
}

/** Earlier results, then this value (last bar, outlined). Red bars: outside the range. */
function Sparkline({ points }: { points: { value: number; flag: LabFlag | null; current: boolean }[] }) {
  const max = Math.max(...points.map((p) => p.value), 1);
  return (
    <View
      style={styles.spark}
      accessible
      accessibilityLabel={`Earlier results: ${points
        .filter((p) => !p.current)
        .map((p) => p.value)
        .join(', ')}`}
    >
      {points.map((p, i) => (
        <View
          key={i}
          style={[
            styles.bar,
            {
              height: Math.max(3, (p.value / max) * 32),
              backgroundColor: p.flag ? colors.error : colors.primary,
            },
            p.current && styles.barNow,
          ]}
        />
      ))}
    </View>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  flex,
  strong,
  color,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  placeholder?: string;
  flex: number;
  strong?: boolean;
  color?: string;
  maxLength?: number;
}) {
  return (
    <View style={{ flex }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={[styles.input, strong && styles.inputStrong, color ? { color } : null]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.onSurfaceVariant}
        accessibilityLabel={label}
        maxLength={maxLength}
        // Wraps long text and grows with it; Enter closes the keyboard instead of adding a line.
        multiline
        scrollEnabled={false}
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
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
  toggle: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  file: { flex: 1, backgroundColor: colors.surfaceContainer },
  image: { flex: 1, width: '100%', minHeight: 300 },
  content: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xl },
  meta: { flexDirection: 'row', gap: spacing.sm },
  line: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderLeftWidth: 5,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  rejected: { opacity: 0.7 },
  strike: { textDecorationLine: 'line-through' },
  lineTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  name: { ...type.bodyStrong, color: colors.onSurface, minHeight: MIN_TAP, paddingVertical: spacing.xs },
  code: { ...type.label, color: colors.onSurfaceVariant },
  inputs: { flexDirection: 'row', gap: spacing.sm },
  fieldLabel: { ...type.label, color: colors.onSurfaceVariant },
  input: {
    ...type.body,
    color: colors.onSurface,
    minHeight: MIN_TAP,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    textAlignVertical: 'center',
  },
  inputStrong: { ...type.bodyStrong },
  flags: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  chipOn: { backgroundColor: colors.primaryContainer, borderColor: colors.primary },
  chipText: { ...type.labelLarge, color: colors.onSurfaceVariant },
  chipTextOn: { color: colors.onPrimaryContainer },
  review: { ...type.label, color: colors.warning },
  reject: {
    minHeight: MIN_TAP,
    alignSelf: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  spark: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 36, paddingTop: spacing.xs },
  bar: { width: 7, borderRadius: 2 },
  barNow: { borderWidth: 1.5, borderColor: colors.onSurface },
  outline: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  outlineText: { ...type.labelLarge, color: colors.primary },
  footer: {
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.outlineVariant,
  },
  primary: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { ...type.labelLarge, color: colors.onPrimary },
});
